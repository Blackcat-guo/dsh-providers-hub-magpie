// Gemini Code Assist 供应商 —— 手机浏览器（Firefox）回调登录。
//
// 协议事实来自 dsh-providers-hub 的 src/gemini*.ts（MIT，作者 JetLi）：
//   · Google OAuth authorization_code + client_secret（Cloud Code 客户端凭据）；
//   · 回调必须落在 `http://localhost:<port>/oauth-callback`（RFC 8252 回环），
//     且必须先监听、再拼授权 URL，state 必须校验；
//   · 推理走 Cloud Code Assist：`POST <endpoint>/v1internal:streamGenerateContent
//     ?alt=sse`，信封 `{model, project, request, requestId, userAgent}`；
//   · 模型名要带档位后缀（`gemini-3.8-flash-high`），档位从提问强度来；
//   · 项目号先探 `loadCodeAssist` 的 `cloudaicompanionProject`，免费档回落
//     `aicode-consumers`。
//
// 与桌面实现的差别只有一处：浏览器由 Magpie 打开（Android 上走系统 Intent，
// 默认浏览器是手机 Firefox），回环回调由本插件在手机本机接住；
// 浏览器回不来时，把地址栏整条地址粘回 Magpie 也能完成 —— Magpie 会把这条
// 地址转发到本插件的回环端口，走同一条回调路径。

import { createHash, randomBytes } from "node:crypto"
import { parseCallbackInput, randomState, startCallbackServer } from "./loopback.mjs"

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
const USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v2/userinfo"

const CLIENT_ID = "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com"
const CLIENT_SECRET = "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"

const SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/cclog",
  "https://www.googleapis.com/auth/experimentsandconfigs",
]

const ENDPOINT_DAILY = "https://daily-cloudcode-pa.googleapis.com"
const ENDPOINT_SANDBOX = "https://daily-cloudcode-pa.sandbox.googleapis.com"
const STREAM_PATH = "/v1internal:streamGenerateContent?alt=sse"
const GENERATE_PATH = "/v1internal:generateContent"
const LOAD_CODE_ASSIST_PATH = "/v1internal:loadCodeAssist"
const DEFAULT_PROJECT = "aicode-consumers"
const CALLBACK_PATH = "/oauth-callback"
const TIMEOUT_MS = 360_000

/** 上游身份头（逐字，见 dsh-providers-hub src/gemini.ts）。 */
const IDENTITY = {
  "User-Agent": "antigravity/4.3.0 (cmdc-pak)",
  "x-client-name": "antigravity",
  "x-client-version": "4.3.0",
  "x-machine-id": "cmdc-pak",
  "x-vscode-sessionid": "proxy",
}

const TIERS = new Set(["low", "medium", "high", "tiered"])

/** 提问强度 → 上游档位后缀。 */
export function tierOf(effort) {
  const e = String(effort ?? "").toLowerCase()
  return TIERS.has(e) ? e : "medium"
}

/** 模型 id（可带档位后缀）→ 真正发给上游的名字。 */
export function upstreamModel(id, effort) {
  let model = String(id ?? "").trim()
  if (model.startsWith("models/")) model = model.slice("models/".length)
  for (const t of TIERS) {
    if (model.endsWith(`-${t}`)) return model
  }
  return `${model}-${tierOf(effort)}`
}

/** 从 Magpie 送来的 URL 里取模型名（`/models/<id>:streamGenerateContent`）。 */
export function modelFromUrl(raw) {
  const m = /\/models\/([^:/?]+):(?:streamGenerateContent|generateContent)/.exec(String(raw ?? ""))
  return m ? decodeURIComponent(m[1]) : ""
}

/** 由 (project, 首条 user 文本) 派生稳定 sessionId（同对话稳定、跨对话隔离）。 */
export function sessionIdOf(project, body) {
  const first = body?.contents?.[0]?.parts?.map((p) => p?.text ?? "").join("") ?? ""
  const h = createHash("sha256").update(`${project}\n${first}`).digest()
  return BigInt(`0x${h.subarray(0, 8).toString("hex")}`).toString(10)
}

/** 授权 URL。 */
export function buildAuthUrl({ redirectUri, state }) {
  const q = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: SCOPES.join(" "),
    state,
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
  })
  return `${AUTH_ENDPOINT}?${q.toString()}`
}

async function postForm(fetchImpl, form) {
  const res = await fetchImpl(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  })
  const text = await res.text()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(`令牌端点返回无法解析（HTTP ${res.status}）`)
  }
  if (!res.ok) {
    const why = parsed?.error_description || parsed?.error || `HTTP ${res.status}`
    throw new Error(`令牌端点拒绝：${why}`)
  }
  return parsed
}

/** 用授权码换令牌。 */
export async function exchangeCode(fetchImpl, code, redirectUri) {
  const t = await postForm(fetchImpl, {
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  })
  if (!t.access_token) throw new Error("令牌端点没有返回 access_token")
  return {
    access: t.access_token,
    refresh: t.refresh_token ?? "",
    expires: Date.now() + Number(t.expires_in || 3600) * 1000,
    idToken: t.id_token ?? "",
  }
}

/** 续期。Google 偶尔轮换 refresh_token，返回里有就回写。 */
export async function refreshToken(fetchImpl, refresh) {
  if (!refresh) throw new Error("没有 refresh_token，需要重新授权")
  const t = await postForm(fetchImpl, {
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    refresh_token: refresh,
    grant_type: "refresh_token",
  })
  return {
    access: t.access_token,
    ...(t.refresh_token ? { refresh: t.refresh_token } : {}),
    expires: Date.now() + Number(t.expires_in || 3600) * 1000,
  }
}

/** 从 id_token / userinfo 取账号身份；失败不阻断登录。 */
export async function whoIs(fetchImpl, access, idToken) {
  try {
    const payload = idToken?.split(".")[1]
    if (payload) {
      const json = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"))
      if (json?.email || json?.sub) return { email: json.email ?? "", uid: json.sub ?? "" }
    }
  } catch {
    /* 落回 userinfo */
  }
  try {
    const res = await fetchImpl(USERINFO_ENDPOINT, { headers: { Authorization: `Bearer ${access}` } })
    if (!res.ok) return {}
    const j = await res.json()
    return { email: j?.email ?? "", uid: j?.id ?? "" }
  } catch {
    return {}
  }
}

const projectCache = new Map()

/** 探项目号：先沙箱端点，再主端点；探到空/失败回落 `aicode-consumers`。 */
export async function resolveProject(fetchImpl, access, uid) {
  const cacheKey = String(uid || access).slice(0, 64)
  const hit = projectCache.get(cacheKey)
  if (hit && hit.until > Date.now()) return hit.project
  let lastError = ""
  for (const base of [ENDPOINT_SANDBOX, ENDPOINT_DAILY]) {
    try {
      const res = await fetchImpl(`${base}${LOAD_CODE_ASSIST_PATH}`, {
        method: "POST",
        headers: {
          ...IDENTITY,
          Authorization: `Bearer ${access}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ metadata: { ideType: "ANTIGRAVITY" } }),
      })
      const text = await res.text()
      if (!res.ok) {
        lastError = `loadCodeAssist HTTP ${res.status} ${text.slice(0, 120)}`
        continue
      }
      let project = ""
      try {
        project = JSON.parse(text)?.cloudaicompanionProject ?? ""
      } catch {
        project = ""
      }
      if (typeof project !== "string") project = ""
      const picked = project || DEFAULT_PROJECT
      projectCache.set(cacheKey, { project: picked, until: Date.now() + 600_000 })
      return picked
    } catch (e) {
      lastError = String(e?.message ?? e)
    }
  }
  if (lastError) console.warn(`[dsh-gemini] 项目号探测失败，回落 ${DEFAULT_PROJECT}：${lastError}`)
  return DEFAULT_PROJECT
}

/** 把 Cloud Code 的 SSE 帧（`{"response":{…}}`）解成裸 Gemini 帧。 */
export function unwrapFrame(frame) {
  const out = []
  for (const line of frame.split("\n")) {
    if (!line.startsWith("data:")) {
      if (line.trim()) out.push(line)
      continue
    }
    const payload = line.slice(5).trim()
    if (!payload) {
      out.push("data:")
      continue
    }
    if (payload === "[DONE]") {
      out.push("data: [DONE]")
      continue
    }
    let obj
    try {
      obj = JSON.parse(payload)
    } catch {
      out.push(line)
      continue
    }
    const inner = obj && typeof obj.response === "object" && obj.response ? obj.response : obj
    out.push(`data: ${JSON.stringify(inner)}`)
  }
  return `${out.join("\n")}\n\n`
}

/** 把上游 SSE 流转成裸 Gemini SSE 流。 */
export function unwrapStream(body) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buf = ""
  return new ReadableStream({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) {
          if (buf.trim()) controller.enqueue(encoder.encode(unwrapFrame(buf)))
          buf = ""
          controller.close()
          return
        }
        buf += decoder.decode(value, { stream: true })
        let i
        let sent = false
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, i)
          buf = buf.slice(i + 2)
          if (frame.trim()) {
            controller.enqueue(encoder.encode(unwrapFrame(frame)))
            sent = true
          }
        }
        if (sent) return
      }
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
}

function jsonError(message, status = 502) {
  return new Response(JSON.stringify({ error: { message, type: "upstream_error" } }), {
    status,
    headers: { "content-type": "application/json" },
  })
}

/**
 * 造 Gemini 的 fetch 钩子：Magpie 送来裸 Gemini 请求，插件加上 Cloud Code
 * 信封发上游，再把信封拆掉回给 Magpie。
 */
export function makeGeminiFetch({ getAuth, fetchImpl = fetch }) {
  return async function geminiFetch(input, init = {}) {
    const auth = await getAuth()
    const access = auth?.access
    if (!access) return jsonError("还没登录 Gemini：在供应商设置里点「浏览器登录」。", 401)
    const url = typeof input === "string" ? input : input?.url ?? String(input)
    const model = modelFromUrl(url)
    if (!model) return jsonError(`Gemini 请求路径里没有模型：${url}`, 400)
    const headers = init?.headers ?? {}
    const effort = headerOf(headers, "x-magpie-effort")
    const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : "")
    let body
    try {
      body = JSON.parse(String(raw ?? "{}"))
    } catch {
      return jsonError("Gemini 请求体不是 JSON", 400)
    }
    const uid = auth?.uid ?? ""
    const project = await resolveProject(fetchImpl, access, uid)
    const envelope = {
      model: upstreamModel(model, effort),
      project,
      requestId: `agent/${Date.now()}/${randomBytes(4).toString("hex")}`,
      request: { ...body, sessionId: body?.sessionId ?? sessionIdOf(project, body) },
      userAgent: "antigravity",
    }
    const streamed = /streamGenerateContent/.test(url)
    const path = streamed ? STREAM_PATH : GENERATE_PATH
    let lastError = "没有可用的 Cloud Code 端点"
    for (const base of [ENDPOINT_DAILY, ENDPOINT_SANDBOX]) {
      let res
      try {
        res = await fetchImpl(`${base}${path}`, {
          method: "POST",
          headers: {
            ...IDENTITY,
            Authorization: `Bearer ${access}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(envelope),
          signal: init?.signal,
        })
      } catch (e) {
        if (e?.name === "AbortError") throw e
        lastError = `连不上 ${new URL(base).host}：${e?.message ?? e}`
        continue
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "")
        lastError = `Gemini 上游 HTTP ${res.status}：${text.slice(0, 300)}`
        if (res.status === 401 || res.status === 403) break
        continue
      }
      if (streamed) {
        if (!res.body) return jsonError("Gemini 上游没有返回响应体")
        return new Response(unwrapStream(res.body), {
          status: 200,
          headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" },
        })
      }
      const text = await res.text()
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch {
        return jsonError(`Gemini 上游返回非 JSON：${text.slice(0, 300)}`)
      }
      const inner = parsed && typeof parsed.response === "object" && parsed.response ? parsed.response : parsed
      return new Response(JSON.stringify(inner), { status: 200, headers: { "content-type": "application/json" } })
    }
    return jsonError(lastError)
  }
}

function headerOf(headers, name) {
  if (!headers) return ""
  if (typeof headers.get === "function") return headers.get(name) ?? ""
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === name) return String(v ?? "")
  }
  return ""
}

/** 供应商声明（Magpie 的 config 钩子用）。 */
export const GEMINI_MODELS = {
  "gemini-3.8-flash": {
    name: "Gemini 3.8 Flash",
    limit: { context: 1_000_000, output: 65_535 },
    reasoning: true,
    tool_call: true,
    attachment: true,
  },
}

/** Gemini 插件函数：一个导出 = 一个供应商。 */
export const DshGeminiPlugin = async (input = {}, options = {}) => {
  const fetchImpl = options.fetch ?? globalThis.fetch

  const method = {
    type: "oauth",
    label: "Gemini 浏览器登录（手机 Firefox）",
    async authorize(_inputs, { signal } = {}) {
      const state = randomState()
      const server = await startCallbackServer({
        path: CALLBACK_PATH,
        state,
        signal,
        timeoutMs: TIMEOUT_MS,
        doneMessage: "Google 账号已授权。可以关闭此页，回到 Magpie。",
      })
      const url = buildAuthUrl({ redirectUri: server.redirectUri, state })
      return {
        url,
        // Magpie 在手机上用系统浏览器打开（默认浏览器设成 Firefox 即可），
        // 授权完成后 Google 会跳回本机回环端口，插件自己接住 code。
        instructions: "在手机 Firefox 里登录 Google 并允许访问。完成后会自动回到 Magpie。",
        method: "auto",
        // 回环服务器句柄只给测试关闭用；Magpie 只认 url / method / callback。
        _server: server,
        async callback(code, { signal: stop } = {}) {
          let got
          if (typeof code === "string" && code.trim()) {
            // 兜底：宿主把粘贴的整条回调地址交回来。
            const params = parseCallbackInput(code)
            if (!params) throw new Error("粘贴的内容不是有效的回调地址")
            if (state && params.get("state") !== state) throw new Error("回调的 state 不匹配，请重新发起登录")
            got = { params }
          } else {
            got = await server.done
          }
          void stop
          const authCode = got.params.get("code") ?? ""
          if (!authCode) throw new Error("回调里没有 code，请重新发起登录")
          const grant = await exchangeCode(fetchImpl, authCode, server.redirectUri)
          const who = await whoIs(fetchImpl, grant.access, grant.idToken)
          const project = await resolveProject(fetchImpl, grant.access, who.uid)
          return {
            type: "success",
            access: grant.access,
            refresh: grant.refresh,
            expires: grant.expires,
            email: who.email,
            uid: who.uid,
            project,
            accountId: who.email || who.uid || "Google 账号",
          }
        },
      }
    },
  }

  return {
    async config(cfg) {
      cfg.provider ??= {}
      const p = (cfg.provider["dsh-gemini"] ??= {})
      p.name ??= "Gemini Code Assist"
      p.npm ??= "@ai-sdk/google"
      p.api ??= ENDPOINT_DAILY
      p.models = { ...GEMINI_MODELS, ...(p.models ?? {}) }
    },

    auth: {
      provider: "dsh-gemini",
      icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjNEU4Q0ZGIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjOEE1Q0Y2Ii8+PC9saW5lYXJHcmFkaWVudD48L2RlZnM+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTUiIGZpbGw9InVybCgjZykiLz48dGV4dCB4PSIzMiIgeT0iMzMiIGZvbnQtZmFtaWx5PSItYXBwbGUtc3lzdGVtLFNlZ29lIFVJLFJvYm90byxOb3RvIFNhbnMgQ0pLIFNDLHNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMzIiIGZvbnQtd2VpZ2h0PSI3MDAiIGZpbGw9IiNmZmYiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGRvbWluYW50LWJhc2VsaW5lPSJjZW50cmFsIj7inKY8L3RleHQ+PC9zdmc+",
      methods: [method],
      refreshLead: 5 * 60 * 1000,
      async refresh(auth) {
        if (!auth?.refresh) throw new Error("没有 refresh_token，需要重新登录")
        return await refreshToken(fetchImpl, auth.refresh)
      },
      async loader(get) {
        return {
          baseURL: ENDPOINT_DAILY,
          fetch: makeGeminiFetch({ getAuth: get, fetchImpl }),
        }
      },
    },

    provider: {
      id: "dsh-gemini",
      async models() {
        return GEMINI_MODELS
      },
    },
  }
}

export const _internal = {
  buildAuthUrl,
  exchangeCode,
  refreshToken,
  resolveProject,
  sessionIdOf,
  upstreamModel,
  modelFromUrl,
  unwrapFrame,
  unwrapStream,
  makeGeminiFetch,
  GEMINI_MODELS,
  CALLBACK_PATH,
}
