// 渠道 → Magpie 插件函数的工厂。
//
// Magpie 的插件契约（OpenCode 1.x 同款）：
//   · 包里的**每个函数导出都是一个插件**，宿主对每个都调一次 `fn(input, options)`；
//   · 插件返回的对象里，`config` 声明供应商，`auth` 声明登录方式与凭据怎么用，
//     `provider.models` 给出可用模型。
//
// 这里只做「声明式渠道 + 一个薄工厂」：渠道自己的差异全在数据里
// （base URL、鉴权头、快照表），不为每个渠道抄一遍插件骨架。
// 三家渠道都是**只填 API Key** 的类型，所以在手机上不需要桌面浏览器，
// 这正是本二创相对 Cordis/DSH 版最实际的一点差别。

import { configEntry, fetchCatalog, mergeModels, modelEntry, snapshotModels } from "./catalog.mjs"

/** 凭据从哪来：magpie 的 `getAuth()`，或 models 钩子拿到的快照。 */
const keyOf = async (ctx, getAuth) => {
  const direct = ctx?.auth
  if (direct?.type === "api" && typeof direct.key === "string" && direct.key.trim()) return direct.key.trim()
  const read = typeof ctx?.getAuth === "function" ? ctx.getAuth : getAuth
  if (typeof read !== "function") return ""
  try {
    const auth = await read()
    return auth?.type === "api" && typeof auth.key === "string" ? auth.key.trim() : ""
  } catch {
    return ""
  }
}

/**
 * 造一个渠道的插件函数。
 *
 * @param {object} ch 渠道声明（见 src/modelscope.mjs 等）
 * @param {string} ch.id          Magpie 供应商 id（发布后不可改：模型名与登录态按它认领）
 * @param {string} ch.name        供应商显示名
 * @param {string} ch.base        上游 API 根（OpenAI 兼容写到 /v1；Anthropic 写到 /api/anthropic）
 * @param {string} ch.npm         magpie 网关用来讲该协议的适配包
 * @param {"bearer"|"x-api-key"} [ch.authStyle]
 * @param {string} [ch.version]   Anthropic 系的 anthropic-version
 * @param {object} [ch.snapshot]  离线模型快照 {id: {name, context, output, image, reasoning, variants}}
 */
export function makeChannelPlugin(ch) {
  return async (input, options) => {
    const o = { ...(options ?? {}) }
    const fetchImpl = o.fetch
    const snapshot = snapshotModels(ch)
    const keyLabel = ch.keyLabel ?? `${ch.name} API Key`
    const noKey = () => new Error(`还没有 ${ch.name} 的 API Key。在 Magpie 的供应商设置里填一次，或运行 \`magpie plugin login ${ch.id}\`。`)

    return {
      // 供应商的「静态」部分：名字、协议适配包、上游地址、启动时的模型表。
      // ⚠️ 只 `??=`：用户在供应商编辑器里改过的字段不能被每次启动覆盖回去。
      async config(config) {
        config.provider ??= {}
        const p = (config.provider[ch.id] ??= {})
        p.name ??= ch.name
        p.npm ??= ch.npm
        p.api ??= ch.base
        p.models = { ...Object.fromEntries(snapshot.map((m) => [m.id, configEntry(m)])), ...(p.models ?? {}) }
      },

      auth: {
        provider: ch.id,
        ...(ch.icon ? { icon: ch.icon } : {}),
        methods: [
          {
            type: "api",
            label: ch.keyLabel ?? `${ch.name} API Key`,
            ...(ch.keyPlaceholder ? { placeholder: ch.keyPlaceholder } : {}),
            ...(ch.keyHint ? { labels: { zh: ch.keyLabel ?? `${ch.name} API Key` } } : {}),
          },
        ],
        async loader(getAuth) {
          const key = await keyOf(undefined, getAuth)
          if (!key) throw noKey()
          // 直接把上游写给 magpie：OpenAI 兼容的三家不需要改写请求体，
          // 也就不需要自定义 fetch（少一层出错的地方）。
          return { baseURL: ch.base, apiKey: key }
        },
      },

      provider: {
        id: ch.id,
        // 目录：远端优先，快照兜底并补窗口。冷启动时凭据只在 auth 快照里，
        // 所以必须读 ctx.auth，否则会退化成 0 个模型。
        async models(provider, ctx = {}) {
          const key = await keyOf(ctx)
          const live = key ? await fetchCatalog(ch, key, { fetch: fetchImpl }) : []
          const merged = mergeModels(live, snapshot)
          const source = merged.length ? merged : snapshot
          return Object.fromEntries(source.map((m) => [m.id, modelEntry(ch.id, ch.base, ch.npm, m)]))
        },
      },
    }
  }
}
