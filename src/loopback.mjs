// 回环回调服务器 —— 手机浏览器（Firefox 等）完成 OAuth / 网页登录后
// 跳回 `http://localhost:<port><path>`，由插件自己接住 code / state。
//
// 为什么是回环而不是桌面浏览器：
//   · Magpie 在手机上跑，手机浏览器和插件宿主在同一台设备，127.0.0.1 /
//     localhost 互通，不需要桌面端 `xdg-open` / `rundll32`；
//   · 端口动态分配（:0），避免写死端口被占；
//   · Google 要求原生应用重定向主机名必须是 `localhost`（不能 127.0.0.1），
//     而浏览器常把 localhost 解析成 IPv6 `::1`，所以同时监听 127.0.0.1 与 ::1；
//   · 浏览器回不来时（用户手动复制地址栏），`parseCallbackInput` 能把粘贴的
//     整条回调 URL / 查询串解析出来，配合 magpie 的「粘贴回调地址」兜底。

import http from "node:http"
import { randomBytes } from "node:crypto"

/** 随机 state（防伪造回调）。 */
export function randomState() {
  return randomBytes(16).toString("hex")
}

/** 完成页（手机屏幕友好，内联样式，不依赖外网）。 */
export function donePage(ok, message) {
  const title = ok ? "登录完成" : "登录未完成"
  const color = ok ? "#1f7a3d" : "#b3261e"
  const esc = String(message ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f5f5f7;font-family:-apple-system,"PingFang SC","Noto Sans CJK SC",sans-serif;color:#1d1d1f}
main{max-width:22rem;padding:2rem 1.5rem;text-align:center}
h1{font-size:1.35rem;margin:0 0 .75rem;color:${color}}
p{margin:0;line-height:1.6;font-size:.95rem;color:#3a3a3c}
</style></head><body><main><h1>${title}</h1><p>${esc}</p></main></body></html>`
}

/**
 * 解析用户粘贴的回调地址：整条 URL（http://localhost:1234/cb?code=…&state=…）、
 * 只有查询串（?code=…）或只有路径。返回 URLSearchParams；解析不了返回 null。
 */
export function parseCallbackInput(raw) {
  const s = String(raw ?? "").trim()
  if (!s) return null
  const withQuery = s.startsWith("?") ? s.slice(1) : s
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return new URL(s).searchParams
    if (s.includes("=")) return new URLSearchParams(withQuery)
  } catch {
    return null
  }
  return null
}

function listen(server, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off("listening", onListening)
      reject(err)
    }
    const onListening = () => {
      server.off("error", onError)
      resolve(server.address().port)
    }
    server.once("error", onError)
    server.once("listening", onListening)
    server.listen(0, host)
  })
}

function listenOn(server, host, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off("listening", onListening)
      reject(err)
    }
    const onListening = () => {
      server.off("error", onError)
      resolve()
    }
    server.once("error", onError)
    server.once("listening", onListening)
    server.listen(port, host)
  })
}

/**
 * 启动回调服务器。
 *
 * @param {object} [opts]
 * @param {string} [opts.path="/callback"]  回调路径
 * @param {string} [opts.state]             期望的 state；给了就必须匹配
 * @param {number} [opts.timeoutMs=300000]  等待超时（毫秒）
 * @param {AbortSignal} [opts.signal]       宿主取消（magpie 的 signInSignal）
 * @param {string} [opts.host="localhost"]  redirect URI 里的主机名
 * @param {string} [opts.redirectPath]      与 path 相同（显式别名）
 * @param {string} [opts.doneMessage]       成功页文案
 * @param {Function} [opts.fetch]           自定义 fetch（测试用）
 * @returns {Promise<{port:number, redirectUri:string, done:Promise<{params:URLSearchParams, headers:object}>, close:()=>Promise<void>}>}
 */
export async function startCallbackServer(opts = {}) {
  const path = opts.path ?? opts.redirectPath ?? "/callback"
  const host = opts.host ?? "localhost"
  const state = opts.state
  const timeoutMs = opts.timeoutMs ?? 300_000
  const signal = opts.signal
  const doneMessage = opts.doneMessage ?? "已收到登录回调。可以关闭此页，回到 Magpie。"

  if (signal?.aborted) throw new DOMException("the sign-in was cancelled", "AbortError")

  let settled = false
  let resolveDone
  let rejectDone
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve
    rejectDone = reject
  })

  const server = http.createServer((req, res) => {
    let u
    try {
      u = new URL(req.url ?? "/", "http://localhost")
    } catch {
      res.writeHead(400, { "content-type": "text/plain; charset=utf-8" })
      res.end("bad request")
      return
    }
    if (u.pathname === "/favicon.ico") {
      res.writeHead(204)
      res.end()
      return
    }
    if (u.pathname !== path) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" })
      res.end("not found")
      return
    }
    const params = u.searchParams
    if (state && params.get("state") !== state) {
      res.writeHead(400, { "content-type": "text/html; charset=utf-8" })
      res.end(donePage(false, "回调的 state 不匹配，请回到 Magpie 重新发起登录。"))
      return
    }
    const err = params.get("error")
    if (err) {
      const desc = params.get("error_description") || params.get("error")
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
      res.end(donePage(false, `供应商返回错误：${desc}`))
      if (!settled) {
        settled = true
        rejectDone(new Error(`登录被拒绝：${desc}`))
      }
      return
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    res.end(donePage(true, doneMessage))
    if (!settled) {
      settled = true
      resolveDone({ params, headers: req.headers })
    }
  })

  let port
  try {
    port = await listen(server, "127.0.0.1")
  } catch (e) {
    throw new Error(`无法在 127.0.0.1 启动回调服务器：${e?.message ?? e}`)
  }
  // 浏览器把 localhost 解析成 ::1 时也要接得住；失败（无 IPv6）不影响。
  const server6 = http.createServer(server.listeners("request")[0])
  try {
    await listenOn(server6, "::1", port)
  } catch {
    server6.close()
  }

  const close = async () => {
    await Promise.all([
      new Promise((r) => server.close(() => r())),
      new Promise((r) => server6.close(() => r())),
    ]).catch(() => {})
  }

  let timer
  let onAbort
  const cleanup = () => {
    clearTimeout(timer)
    if (signal && onAbort) signal.removeEventListener("abort", onAbort)
  }
  const fail = (err) => {
    if (settled) return
    settled = true
    cleanup()
    close().finally(() => rejectDone(err))
  }
  timer = setTimeout(() => fail(new Error("等待浏览器回调超时，请重新发起登录。")), timeoutMs)
  timer.unref?.()
  if (signal) {
    onAbort = () => fail(new DOMException("the sign-in was cancelled", "AbortError"))
    signal.addEventListener("abort", onAbort, { once: true })
  }
  done.then(cleanup, cleanup).finally(() => {
    // 结果已定，关掉服务器，避免端口泄漏。
    close().catch(() => {})
  })

  const redirectUri = `http://${host}:${port}${path}`
  return { port, redirectUri, done, close }
}

/**
 * 等待「浏览器回调」或「粘贴的回调地址」二者之一，先到先得。
 * 返回 {params, source: "browser" | "pasted"}。
 */
export async function raceCallback(server, pastePromise) {
  const tasks = [server.done.then((r) => ({ ...r, source: "browser" }))]
  if (pastePromise) {
    tasks.push(
      pastePromise.then((raw) => {
        const params = parseCallbackInput(raw)
        if (!params) throw new Error("粘贴的内容不是有效的回调地址")
        return { params, source: "pasted" }
      }),
    )
  }
  try {
    return await Promise.race(tasks)
  } finally {
    server.close().catch(() => {})
  }
}
