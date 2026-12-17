import test from "node:test"
import assert from "node:assert/strict"
import {
  _internal as gemini,
  DshGeminiPlugin,
  GEMINI_MODELS,
} from "../src/gemini.mjs"

const collect = async (stream) => {
  const reader = stream.getReader()
  const dec = new TextDecoder()
  let out = ""
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    out += dec.decode(value, { stream: true })
  }
  return out
}

test("授权 URL 带客户端的 redirect_uri、state 与 scope", () => {
  const url = new URL(gemini.buildAuthUrl({ redirectUri: "http://localhost:4321/oauth-callback", state: "st" }))
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth")
  assert.equal(url.searchParams.get("client_id"), "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com")
  assert.equal(url.searchParams.get("redirect_uri"), "http://localhost:4321/oauth-callback")
  assert.equal(url.searchParams.get("state"), "st")
  assert.equal(url.searchParams.get("access_type"), "offline")
  assert.match(url.searchParams.get("scope"), /cloud-platform/)
})

test("模型名：裸名补档位后缀，已带后缀的原样发", () => {
  assert.equal(gemini.upstreamModel("gemini-3.8-flash", "high"), "gemini-3.8-flash-high")
  assert.equal(gemini.upstreamModel("gemini-3.8-flash", ""), "gemini-3.8-flash-medium")
  assert.equal(gemini.upstreamModel("gemini-3.8-flash-low", "high"), "gemini-3.8-flash-low")
  assert.equal(gemini.upstreamModel("models/gemini-3.8-flash", "low"), "gemini-3.8-flash-low")
})

test("从 Magpie 的路径里取模型名", () => {
  assert.equal(
    gemini.modelFromUrl("https://daily-cloudcode-pa.googleapis.com/models/gemini-3.8-flash:streamGenerateContent?alt=sse"),
    "gemini-3.8-flash",
  )
  assert.equal(gemini.modelFromUrl("https://x/models/a%2Fb:generateContent"), "a/b")
  assert.equal(gemini.modelFromUrl("https://x/nothing"), "")
})

test("sessionId：同对话稳定，换首条消息就换会话", () => {
  const a = gemini.sessionIdOf("p", { contents: [{ parts: [{ text: "你好" }] }] })
  const b = gemini.sessionIdOf("p", { contents: [{ parts: [{ text: "你好" }] }] })
  const c = gemini.sessionIdOf("p", { contents: [{ parts: [{ text: "另一个对话" }] }] })
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.match(a, /^\d+$/)
})

test("SSE 解包：信封帧拆成裸 Gemini 帧，其它帧原样", () => {
  const out = gemini.unwrapFrame(
    'event: message\ndata: {"response":{"candidates":[{"content":{"parts":[{"text":"hi"}]}}]}}\n',
  )
  assert.match(out, /"candidates"/)
  assert.ok(!out.includes('"response"'))
  const plain = gemini.unwrapFrame('data: {"candidates":[{"content":{"parts":[]}}]}\n')
  assert.match(plain, /"candidates"/)
  const done = gemini.unwrapFrame("data: [DONE]\n")
  assert.match(done, /data: \[DONE\]/)
})

test("SSE 流式解包：跨 chunk 的帧也能拼好", async () => {
  const enc = new TextEncoder()
  const frames = [
    'data: {"response":{"candidates":[{"content":{"parts":[{"text":"你"}]}}]}}\n\n',
    'data: {"response":{"candidates":[{"content":{"parts":[{"text":"好"}]}}]}}\n\n',
  ]
  const body = new ReadableStream({
    start(c) {
      const s = frames.join("")
      c.enqueue(enc.encode(s.slice(0, 10)))
      c.enqueue(enc.encode(s.slice(10)))
      c.close()
    },
  })
  const text = await collect(gemini.unwrapStream(body))
  assert.equal((text.match(/data: /g) ?? []).length, 2)
  assert.ok(!text.includes('"response"'))
  assert.match(text, /你/)
  assert.match(text, /好/)
})

test("换令牌：表单字段与错误原文都对", async () => {
  const calls = []
  const fake = async (url, init) => {
    calls.push({ url: String(url), body: String(init.body) })
    return new Response(JSON.stringify({ access_token: "at", refresh_token: "rt", expires_in: 3600 }), {
      headers: { "content-type": "application/json" },
    })
  }
  const grant = await gemini.exchangeCode(fake, "the-code", "http://localhost:1/oauth-callback")
  assert.equal(grant.access, "at")
  assert.equal(grant.refresh, "rt")
  const form = new URLSearchParams(calls[0].body)
  assert.equal(form.get("code"), "the-code")
  assert.equal(form.get("grant_type"), "authorization_code")
  assert.equal(form.get("redirect_uri"), "http://localhost:1/oauth-callback")
  assert.ok(form.get("client_secret"))

  const refused = async () =>
    new Response(JSON.stringify({ error: "invalid_grant", error_description: "Bad Request" }), { status: 400 })
  await assert.rejects(() => gemini.refreshToken(refused, "rt"), /Bad Request/)
})

test("项目号：探到就用，探不到回落 aicode-consumers", async () => {
  const ok = async () =>
    new Response(JSON.stringify({ cloudaicompanionProject: "proj-1" }), { status: 200 })
  assert.equal(await gemini.resolveProject(ok, "tok-1", "u1"), "proj-1")

  const empty = async () => new Response("{}", { status: 200 })
  assert.equal(await gemini.resolveProject(empty, "tok-2", "u2"), "aicode-consumers")
})

test("Gemini fetch：加信封发上游，回包拆信封", async () => {
  const seen = []
  const fake = async (url, init) => {
    seen.push({ url: String(url), body: init.body ? JSON.parse(String(init.body)) : null, headers: init.headers })
    if (String(url).includes("loadCodeAssist")) {
      return new Response(JSON.stringify({ cloudaicompanionProject: "proj-9" }), { status: 200 })
    }
    return new Response(
      'data: {"response":{"candidates":[{"content":{"parts":[{"text":"hi"}]}}]}}\n\n',
      { status: 200, headers: { "content-type": "text/event-stream" } },
    )
  }
  const f = gemini.makeGeminiFetch({
    getAuth: async () => ({ access: "at", uid: "u3" }),
    fetchImpl: fake,
  })
  const res = await f("https://daily-cloudcode-pa.googleapis.com/models/gemini-3.8-flash:streamGenerateContent?alt=sse", {
    method: "POST",
    headers: { "x-magpie-effort": "high" },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "hi" }] }] }),
  })
  assert.equal(res.status, 200)
  const text = await res.text()
  assert.match(text, /"candidates"/)
  assert.ok(!text.includes('"response"'))

  const infer = seen.find((s) => s.url.includes("streamGenerateContent"))
  assert.equal(infer.body.model, "gemini-3.8-flash-high")
  assert.equal(infer.body.project, "proj-9")
  assert.equal(infer.body.userAgent, "antigravity")
  assert.match(infer.url, /^https:\/\/daily-cloudcode-pa\.googleapis\.com\/v1internal:streamGenerateContent/)
  assert.equal(infer.headers.Authorization, "Bearer at")
  assert.ok(infer.body.request.contents.length > 0)
  assert.match(infer.body.request.sessionId, /^\d+$/)
})

test("Gemini fetch：未登录 / 上游报错都转成可读错误", async () => {
  const noAuth = gemini.makeGeminiFetch({ getAuth: async () => null, fetchImpl: async () => new Response("{}") })
  const r1 = await noAuth("https://x/models/gemini:streamGenerateContent", { method: "POST", body: "{}" })
  assert.equal(r1.status, 401)
  assert.match((await r1.json()).error.message, /浏览器登录/)

  const bad = gemini.makeGeminiFetch({
    getAuth: async () => ({ access: "at" }),
    fetchImpl: async (url) =>
      String(url).includes("loadCodeAssist")
        ? new Response("{}", { status: 200 })
        : new Response("quota exceeded", { status: 429 }),
  })
  const r2 = await bad("https://x/models/gemini:streamGenerateContent", {
    method: "POST",
    body: JSON.stringify({ contents: [] }),
  })
  assert.equal(r2.status, 502)
  assert.match((await r2.json()).error.message, /429/)
})

test("插件形状：config 只补默认值，登录方法是 oauth，模型表只声明实测模型", async () => {
  const p = await DshGeminiPlugin({}, {})
  assert.equal(p.auth.provider, "dsh-gemini")
  assert.equal(p.auth.methods.length, 1)
  assert.equal(p.auth.methods[0].type, "oauth")
  assert.equal(typeof p.auth.redirectPath, "undefined")
  const cfg = { provider: { "dsh-gemini": { name: "用户改过的名字", api: "https://proxy.example" } } }
  await p.config(cfg)
  const entry = cfg.provider["dsh-gemini"]
  assert.equal(entry.name, "用户改过的名字")
  assert.equal(entry.api, "https://proxy.example")
  assert.equal(entry.npm, "@ai-sdk/google")
  assert.deepEqual(entry.models, GEMINI_MODELS)
})

test("插件形状：authorize 启动回环服务器并给出授权 URL", async () => {
  const p = await DshGeminiPlugin({}, {})
  const a = await p.auth.methods[0].authorize({}, {})
  assert.match(a.url, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/)
  assert.equal(a.method, "auto")
  assert.match(new URL(a.url).searchParams.get("redirect_uri"), /^http:\/\/localhost:\d+\/oauth-callback$/)
  assert.equal(typeof a.callback, "function")
  await a._server.close()
})
