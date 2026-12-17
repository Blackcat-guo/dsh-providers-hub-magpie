import test from "node:test"
import assert from "node:assert/strict"
import * as entry from "../index.mjs"

const all = Object.entries(entry).filter(([, v]) => typeof v === "function")
const plugins = all.filter(([name]) => name.startsWith("Dsh"))
const hubPlugins = all.filter(([name]) => name.startsWith("Hub"))
const ids = ["dsh-modelscope", "dsh-modelscope-intl", "dsh-qiniu", "dsh-baizhi", "dsh-gemini", "dsh-today"]

test("自有渠道仍然是六个插件", () => {
  assert.deepEqual(plugins.map(([name]) => name).sort(), [
    "DshBaizhiPlugin",
    "DshGeminiPlugin",
    "DshModelscopeIntlPlugin",
    "DshModelscopePlugin",
    "DshQiniuPlugin",
    "DshTodayPlugin",
  ])
})

test("社区渠道十五条，provider id 互不重复", async () => {
  assert.equal(hubPlugins.length, 15)
  const seen = new Set()
  for (const [name, make] of hubPlugins) {
    const plugin = await make({ client: {} })
    const id = plugin?.auth?.provider
    assert.ok(id, `${name} 没声明 provider id`)
    assert.ok(!seen.has(id), `${name} 的 provider id 重复：${id}`)
    seen.add(id)
    assert.ok(plugin.auth.methods.length >= 1, `${name} 没有登录入口`)
    assert.ok(plugin.auth.methods[0].label)
  }
})

for (const [name, make] of plugins) {
  test(`${name}: 没有凭据时给出可照做的报错，而不是崩溃`, async () => {
    const plugin = await make({ magpie: true })
    assert.equal(typeof plugin.config, "function")
    assert.equal(typeof plugin.auth.loader, "function")
    if (["dsh-gemini", "dsh-today"].includes(plugin.auth.provider)) {
      // 浏览器登录渠道：没登录时 loader 仍可返回，真正发请求时才报「还没登录」。
      const out = await plugin.auth.loader(async () => undefined)
      assert.equal(typeof out, "object")
      return
    }
    await assert.rejects(() => plugin.auth.loader(async () => undefined), /API Key/)
  })

  test(`${name}: config 声明供应商，且不覆盖用户已改的字段`, async () => {
    const plugin = await make({ magpie: true })
    const config = { provider: { [plugin.auth.provider]: { name: "用户改过的名字", api: "https://proxy.example/v1" } } }
    await plugin.config(config)
    const p = config.provider[plugin.auth.provider]
    assert.equal(p.name, "用户改过的名字")
    assert.equal(p.api, "https://proxy.example/v1")
    assert.ok(p.npm, "npm 适配包必须声明，否则 magpie 不知道用哪种协议")
    assert.ok(Object.keys(p.models).length > 0, "启动时要有兜底模型，否则供应商显示为空")
  })
}

test("渠道 id 固定，Key 渠道是 api 入口，浏览器登录渠道是 oauth 入口", async () => {
  const seen = []
  for (const [, make] of plugins) {
    const plugin = await make({ magpie: true })
    seen.push(plugin.auth.provider)
    const methods = plugin.auth.methods
    assert.ok(methods.length >= 1)
    const keyOnly = ["dsh-modelscope", "dsh-modelscope-intl", "dsh-qiniu", "dsh-baizhi"]
    if (keyOnly.includes(plugin.auth.provider)) {
      assert.equal(methods.length, 1)
      assert.equal(methods[0].type, "api")
    } else {
      assert.equal(methods[0].type, "oauth")
    }
    assert.ok(methods[0].label)
  }
  assert.deepEqual(seen.slice().sort(), ids.slice().sort())
})

test("loader 把上游地址和 Key 交给宿主", async () => {
  const plugin = await entry.DshQiniuPlugin({ magpie: true })
  const out = await plugin.auth.loader(async () => ({ type: "api", key: "  sk-test  " }))
  assert.equal(out.baseURL, "https://api.qnaigc.com/v1")
  assert.equal(out.apiKey, "sk-test")
})

test("远端目录优先，快照补窗口", async () => {
  const plugin = await entry.DshQiniuPlugin(
    { magpie: true },
    {
      fetch: async (url) => {
        assert.match(String(url), /^https:\/\/api\.qnaigc\.com\/v1\/models$/)
        return new Response(JSON.stringify({ data: [{ id: "qwen/qwen3.8-max" }, { id: "brand-new-model" }] }), {
          headers: { "content-type": "application/json" },
        })
      },
    },
  )
  const models = await plugin.provider.models({ id: "dsh-qiniu", models: {} }, { auth: { type: "api", key: "sk-test" } })
  assert.deepEqual(Object.keys(models), ["qwen/qwen3.8-max", "brand-new-model"])
  assert.equal(models["qwen/qwen3.8-max"].limit.context, 1000000, "快照要补上远端缺的窗口")
  assert.equal(models["brand-new-model"].limit.context, 0, "没证据的窗口写 0，不要编")
})

test("上游目录拉不到时回落到快照，不抛错", async () => {
  const plugin = await entry.DshModelscopePlugin(
    { magpie: true },
    { fetch: async () => { throw new Error("offline") } },
  )
  const models = await plugin.provider.models({ id: "dsh-modelscope", models: {} }, { auth: { type: "api", key: "ms-x" } })
  assert.ok(Object.keys(models).length > 0)
  assert.ok(models["deepseek-ai/DeepSeek-V4.1-Flash-1017"])
})

test("没有凭据时 models 钩子不发请求，直接给快照", async () => {
  let called = false
  const plugin = await entry.DshBaizhiPlugin({ magpie: true }, { fetch: async () => { called = true; return new Response("{}") } })
  const models = await plugin.provider.models({ id: "dsh-baizhi", models: {} }, {})
  assert.equal(called, false)
  assert.ok(models["deepseek-v4-pro"])
  assert.equal(models["deepseek-v4-pro"].api.npm, "@ai-sdk/anthropic")
})

test("百智云按 Anthropic 约定：x-api-key + 目录请求带 anthropic-version", async () => {
  const headers = []
  const plugin = await entry.DshBaizhiPlugin(
    { magpie: true },
    {
      fetch: async (url, init) => {
        headers.push({ url: String(url), h: init.headers })
        return new Response(JSON.stringify({ data: [] }), { headers: { "content-type": "application/json" } })
      },
    },
  )
  await plugin.provider.models({ id: "dsh-baizhi", models: {} }, { auth: { type: "api", key: "sk-x" } })
  assert.equal(headers[0].url, "https://ai-models.app.baizhi.cloud/api/anthropic/v1/models")
  assert.equal(headers[0].h["x-api-key"], "sk-x")
  assert.equal(headers[0].h["anthropic-version"], "2023-06-01")
})
