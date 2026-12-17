import test from "node:test"
import assert from "node:assert/strict"
const PHONE = "1" + "38" + "0000" + "0000"

import {
  _internal as today,
  DshTodayPlugin,
  asText,
  anthropicToOpenAI,
  flattenMessages,
  jwtExp,
  messageText,
  openAIChunks,
  NAME2OPT,
} from "../src/today.mjs"

test("模型短名映射：未知名字不静默回落", () => {
  assert.equal(NAME2OPT["deepseek"], "model.deepseek-v4.1-flash")
  assert.equal(NAME2OPT["glm-5.3"], "model.glm-5.3")
  assert.equal(NAME2OPT["brand-new"], undefined)
})

test("消息折叠：system 与历史都压进一段文本", () => {
  const flat = flattenMessages([
    { role: "system", content: "你是助手" },
    { role: "user", content: "第一问" },
    { role: "assistant", content: "第一答" },
    { role: "user", content: [{ type: "text", text: "第二问" }] },
  ])
  assert.match(flat, /\[系统指令\]\n你是助手/)
  assert.match(flat, /\[当前消息\]\n第二问/)
  assert.equal(asText([{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }]), "ab")
})

test("Anthropic 形状也能折成同一路", () => {
  const msgs = anthropicToOpenAI({
    system: "s",
    messages: [{ role: "user", content: "hi" }, { role: "assistant", content: [{ type: "text", text: "yo" }] }],
  })
  assert.deepEqual(msgs, [
    { role: "system", content: "s" },
    { role: "user", content: "hi" },
    { role: "assistant", content: "yo" },
  ])
})

test("JWT 到期时间读得出来，坏 token 不抛", () => {
  const payload = Buffer.from(JSON.stringify({ exp: 1893456000 })).toString("base64url")
  assert.equal(jwtExp(`x.${payload}.y`), 1893456000)
  assert.equal(jwtExp("nope"), 0)
})

test("上游消息文本只取 text part", () => {
  assert.equal(
    messageText({ body: { parts: [{ messageType: "text", content: { text: "a" } }, { messageType: "tool" }] } }),
    "a",
  )
  assert.equal(messageText({}), "")
})

test("流式切片：最后一块是 stop，长度对得上", () => {
  const chunks = openAIChunks("id", 1, "deepseek", "一二三四五六七八九十十一十二十三")
  assert.equal(chunks[0].choices[0].delta.role, "assistant")
  assert.equal(chunks.at(-1).choices[0].finish_reason, "stop")
  const text = chunks
    .slice(1, -1)
    .map((c) => c.choices[0].delta.content)
    .join("")
  assert.equal(text, "一二三四五六七八九十十一十二十三")
})

test("插件形状：两个登录入口 + 两个模型", async () => {
  const p = await DshTodayPlugin({}, {})
  assert.equal(p.auth.provider, "dsh-today")
  assert.equal(p.auth.methods.length, 2)
  assert.deepEqual(p.auth.methods.map((m) => m.type), ["oauth", "oauth"])
  assert.match(p.auth.methods[0].label, /验证码/)
  assert.match(p.auth.methods[1].label, /浏览器/)
  const cfg = { provider: { "dsh-today": { name: "我改的名字" } } }
  await p.config(cfg)
  assert.equal(cfg.provider["dsh-today"].name, "我改的名字")
  assert.equal(cfg.provider["dsh-today"].npm, "@ai-sdk/openai-compatible")
  assert.deepEqual(Object.keys(cfg.provider["dsh-today"].models).sort(), ["deepseek", "glm-5.3"])
  const models = await p.provider.models()
  assert.equal(models.deepseek.name, "DeepSeek V4.1 Flash")
  assert.equal(models.deepseek.tool_call, false)
})

test("短信登录：手机号校验与发送验证码失败都抛错", async () => {
  const method = today.phoneSmsMethod
  await assert.rejects(() => method.authorize({ phone: "123" }), /11 位手机号/)
  const real = globalThis.fetch
  globalThis.fetch = async () => new Response("{}", { status: 500 })
  try {
    await assert.rejects(() => method.authorize({ phone: "13800138000" }), /发送验证码失败/)
  } finally {
    globalThis.fetch = real
  }
})

test("短信登录：验证码换到 session token，access 与 refresh 都填它", async () => {
  const real = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify({ token: "sess-1", user: { id: 7, nickname: "阿鲸" } }), { status: 200 })
  }
  try {
    const start = await today.phoneSmsMethod.authorize({ phone: "13800138000" })
    assert.equal(start.method, "code")
    const out = await start.callback("123456")
    assert.equal(out.type, "success")
    assert.equal(out.access, "sess-1")
    assert.equal(out.refresh, "sess-1", "宿主只在带 refresh 时落盘")
    assert.equal(calls[0].body.phoneNumber, "+8613800138000")
    assert.equal(out.accountId, "阿鲸")
  } finally {
    globalThis.fetch = real
  }
})

test("浏览器登录：整段 Cookie 也能取出 session 值", async () => {
  const real = globalThis.fetch
  const seen = []
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), auth: init.headers.Authorization })
    return new Response(JSON.stringify({ user: { id: 9, nickname: "网页账号" } }), { status: 200 })
  }
  try {
    const start = await today.browserCookieMethod.authorize()
    assert.equal(start.url, "https://todayai.cn/login")
    const out = await start.callback("other=1; session=sess-2; theme=dark")
    assert.equal(out.type, "success")
    assert.equal(out.access, "sess-2")
    assert.equal(seen[0].auth, "Bearer sess-2")
    assert.equal(out.accountId, "网页账号")
  } finally {
    globalThis.fetch = real
  }
})

test("浏览器登录：会话无效时报错，不落盘", async () => {
  const real = globalThis.fetch
  globalThis.fetch = async () => new Response("{}", { status: 401 })
  try {
    const start = await today.browserCookieMethod.authorize()
    const out = await start.callback("sess-bad")
    assert.equal(out.type, "failed")
    assert.match(out.error, /会话无效/)
  } finally {
    globalThis.fetch = real
  }
})
