import test from "node:test"
import assert from "node:assert/strict"
import {
  parseCallbackInput,
  randomState,
  startCallbackServer,
  donePage,
} from "../src/loopback.mjs"

const hit = (url) => fetch(url, { redirect: "manual" })

test("回调服务器：浏览器跳回时解析 code/state 并回完成页", async () => {
  const state = randomState()
  const srv = await startCallbackServer({ path: "/cb", state, timeoutMs: 5000 })
  try {
    assert.match(srv.redirectUri, /^http:\/\/localhost:\d+\/cb$/)
    const res = await hit(`${srv.redirectUri}?code=abc&state=${state}`)
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.match(html, /登录完成/)
    const got = await srv.done
    assert.equal(got.params.get("code"), "abc")
    assert.equal(got.params.get("state"), state)
  } finally {
    await srv.close()
  }
})

test("回调服务器：state 不匹配一律 400，且不完成登录", async () => {
  const srv = await startCallbackServer({ state: "want", timeoutMs: 5000 })
  try {
    const res = await hit(`${srv.redirectUri}?code=abc&state=other`)
    assert.equal(res.status, 400)
    assert.match(await res.text(), /state 不匹配/)
  } finally {
    await srv.close()
  }
})

test("回调服务器：供应商返回 error 时登录失败", async () => {
  const srv = await startCallbackServer({ timeoutMs: 5000 })
  const res = await hit(`${srv.redirectUri}?error=access_denied&error_description=denied`)
  assert.equal(res.status, 200)
  await assert.rejects(() => srv.done, /denied/)
})

test("回调服务器：超时给出可照做的报错", async () => {
  const srv = await startCallbackServer({ timeoutMs: 30 })
  await assert.rejects(() => srv.done, /超时/)
})

test("回调服务器：宿主取消（abort）立刻结束", async () => {
  const ac = new AbortController()
  const srv = await startCallbackServer({ timeoutMs: 5000, signal: ac.signal })
  ac.abort()
  await assert.rejects(() => srv.done, (e) => e.name === "AbortError")
})

test("回调服务器：未知路径 404、favicon 204", async () => {
  const srv = await startCallbackServer({ timeoutMs: 5000 })
  try {
    const base = srv.redirectUri.replace(/\/[^/]+$/, "")
    assert.equal((await hit(`${base}/nope`)).status, 404)
    assert.equal((await hit(`${base}/favicon.ico`)).status, 204)
  } finally {
    await srv.close()
  }
})

test("粘贴兜底：整条回调地址 / 查询串都能解析", () => {
  const a = parseCallbackInput("http://localhost:1234/oauth-callback?code=x&state=y")
  assert.equal(a.get("code"), "x")
  assert.equal(a.get("state"), "y")
  const b = parseCallbackInput("?code=z&state=w")
  assert.equal(b.get("code"), "z")
  const c = parseCallbackInput("code=q&state=e")
  assert.equal(c.get("code"), "q")
  assert.equal(parseCallbackInput("随便一段话"), null)
  assert.equal(parseCallbackInput(""), null)
})

test("完成页转义文案，不会把用户文案当 HTML", () => {
  const html = donePage(false, '<img src=x onerror=alert(1)>')
  assert.ok(!html.includes("<img"))
  assert.match(html, /&lt;img/)
})
