// 渠道模型目录：先问上游 /models，拿不到就用渠道自带的离线快照。
//
// 这一层只有 `fetch`，没有 node:* —— 插件要在 Magpie 的 Bun 里、在手机上跑。
// 目录里**不编造**：上游没给的窗口写 0（magpie 会当作未知），不拿一个猜的
// 数字冒充实测值（猜大了会让自动压缩失效，猜小了会把长上下文截断）。

const DEFAULT_TIMEOUT_MS = 10_000

/** 把渠道快照里的一条模型变成 magpie 接受的模型行。 */
export function modelEntry(providerId, base, npm, meta) {
  const input = { text: true, image: meta.image === true, audio: false, video: false, pdf: false }
  const output = { text: true, image: false, audio: false, video: false, pdf: false }
  return {
    id: meta.id,
    providerID: providerId,
    name: meta.name || meta.id,
    api: { id: meta.id, url: base, npm },
    status: "active",
    headers: {},
    options: {},
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: { context: meta.context > 0 ? meta.context : 0, output: meta.output > 0 ? meta.output : 0 },
    capabilities: {
      temperature: true,
      reasoning: meta.reasoning === true,
      attachment: input.image,
      toolcall: true,
      input,
      output,
      interleaved: false,
    },
    release_date: "",
    // 空对象 = 「不声明思考档位」；随便给几档会让用户以为能调，实际被上游忽略。
    variants: meta.variants && typeof meta.variants === "object" ? meta.variants : {},
  }
}

/** config 钩子用的精简形态（只留 magpie 在供应商编辑器里显示的字段）。 */
export function configEntry(meta) {
  return {
    name: meta.name || meta.id,
    limit: { context: meta.context > 0 ? meta.context : 0, output: meta.output > 0 ? meta.output : 0 },
  }
}

const asArray = (body) => {
  if (Array.isArray(body?.data)) return body.data
  if (Array.isArray(body?.models)) return body.models
  if (Array.isArray(body?.result)) return body.result
  return Array.isArray(body) ? body : []
}

const textOf = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined)
const numberOrZero = (v) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/**
 * 上游目录响应 → 渠道模型清单（数组，元素是 `modelEntry` 需要的 meta）。
 *
 * 字段名各家不一样：OpenAI 系用 `id`；Anthropic 系用 `id` + `display_name`；
 * 窗口有的给 `context_length`，有的给 `context_window`，Anthropic 给
 * `max_input_tokens` / `max_tokens`。全都试一遍，取不到就是 0。
 */
export function catalogModels(body, channel) {
  const out = []
  for (const raw of asArray(body)) {
    const id = textOf(raw?.id) ?? textOf(raw?.model) ?? textOf(raw?.name)
    if (!id) continue
    // 目录里会混进生图 / 向量模型；它们不是聊天模型，喂给代理只会 400。
    const kind = (textOf(raw?.type) ?? textOf(raw?.model_type) ?? "").toLowerCase()
    if (kind && !["chat", "llm", "language", "causal_lm"].includes(kind)) continue
    const snapshot = channel.snapshot?.[id]
    out.push({
      id,
      name: textOf(raw?.display_name) ?? textOf(raw?.displayName) ?? snapshot?.name ?? id,
      context: numberOrZero(
        raw?.context_length ?? raw?.context_window ?? raw?.max_input_tokens ?? raw?.context ?? snapshot?.context,
      ),
      output: numberOrZero(raw?.max_tokens ?? raw?.max_output_tokens ?? snapshot?.output),
      image: typeof raw?.supports_image === "boolean" ? raw.supports_image : snapshot?.image === true,
      reasoning: snapshot?.reasoning === true,
      variants: snapshot?.variants,
    })
  }
  return out
}

/** 渠道离线快照 → 模型清单（远端拉不到时的兜底，也用来补远端缺失的窗口）。 */
export function snapshotModels(channel) {
  return Object.entries(channel.snapshot ?? {}).map(([id, meta]) => ({
    id,
    name: meta.name || id,
    context: meta.context > 0 ? meta.context : 0,
    output: meta.output > 0 ? meta.output : 0,
    image: meta.image === true,
    reasoning: meta.reasoning === true,
    variants: meta.variants,
  }))
}

/** 用快照补远端目录里缺的窗口，顺序沿用远端（远端是权威，快照只补空）。 */
export function mergeModels(live, snapshot) {
  if (!live.length) return snapshot
  const byId = new Map(snapshot.map((m) => [m.id, m]))
  return live.map((m) => {
    const known = byId.get(m.id)
    if (!known) return m
    return {
      ...m,
      name: m.name || known.name,
      context: m.context || known.context,
      output: m.output || known.output,
      image: m.image || known.image,
      reasoning: m.reasoning || known.reasoning,
      variants: m.variants ?? known.variants,
    }
  })
}

const headersOf = (channel, key) => {
  const base = { accept: "application/json" }
  const style = channel.authStyle ?? "bearer"
  if (style === "x-api-key") {
    base["x-api-key"] = key
    if (channel.version) base["anthropic-version"] = channel.version
  } else {
    base.authorization = `Bearer ${key}`
  }
  return { ...base, ...(channel.catalogHeaders ?? {}) }
}

/**
 * 拉一次上游目录。任何失败都返回空数组，由调用方回落到快照 ——
 * 目录拉不到不该让供应商整条加载失败（手机上尤其常见：切网、飞行模式）。
 */
export async function fetchCatalog(channel, key, { fetch: fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (typeof fetchImpl !== "function") return []
  const url = channel.catalogUrl ?? `${channel.base}/models`
  let res
  try {
    res = await fetchImpl(url, {
      headers: headersOf(channel, key),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    })
  } catch {
    return []
  }
  if (!res?.ok) return []
  let body
  try {
    body = await res.json()
  } catch {
    return []
  }
  return catalogModels(body, channel)
}
