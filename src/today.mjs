// Today 供应商 —— 手机号短信登录 + 浏览器会话登录。
//
// 协议移植自 magpie-today-plugin 0.1.1（MIT，wabxn514）：
//   · auth.todayai.cn 的 `/api/auth/phone-number/send-otp` + `/verify` 两步短信登录；
//   · 登录拿到的 session token 长期有效，请求前用它现换 115 秒 JWT；
//   · 推理走 Today App 的私有接口：`POST /v1/messages` 拿 threadId，
//     `GET /v1/conversations/messages` 轮询 assistant 消息，最后翻译成 OpenAI 格式；
//   · 上游没有工具调用、没有 token 流式，`tool_call: false` 是如实声明。
//
// 与参考实现的差别：
//   · 供应商 id 改成 `dsh-today`，与 dsh-providers-hub 的渠道命名一致；
//   · 除了短信登录，再给一个「浏览器登录」入口：Today 没有 OAuth 回调，
//     所以这一路是打开 todayai.cn 让用户登录后，把会话 Cookie / session token
//     粘回来（magpie 的 `method: "code"` 输入框），和上游「粘贴浏览器 Cookie」一致。
//
// ⚠️ 宿主只在 OAuth 登录结果里带 `refresh` 时才落盘（host.js 的 save()）：
//    Today 的 session token 本身就是长期凭据，所以 access 与 refresh 都填它。

import { randomBytes } from "node:crypto"

const AUTH_BASE = "https://auth.todayai.cn"
const API_BASE = "https://api.todayai.cn"
const APP_VERSION = "1.23.0"
const CLIENT_CAPS = [
  "chat.browser.v1",
  "connectors.account_management.v1",
  "chat.brief_card.v1",
  "chat.qa_cardflow_single.v1",
  "chat.health_metric_card.v1",
  "chat.automation_card.v1",
  "chat.follow_up_recommendations.v1",
  "chat.message_reactions.unicode.v1",
].join(",")
const UA =
  "Today/1.23.0 Version/1.23.0 Build/2768 " +
  "Device/(OnePlus;OP5D2BL1)(PKG110; Android 15) NetType/WiFi"
const ORIGIN = "https://todayai.cn"

/** 短名 → 上游 optionId。未知名字直接 400，绝不静默回落。 */
export const NAME2OPT = {
  deepseek: "model.deepseek-v4.1-flash",
  "deepseek-v4.1-flash": "model.deepseek-v4.1-flash",
  "model.deepseek-v4.1-flash": "model.deepseek-v4.1-flash",
  glm: "model.glm-5.3",
  "glm-5.3": "model.glm-5.3",
  "model.glm-5.3": "model.glm-5.3",
}

/** 声明给 Magpie 的模型表（上游无工具调用，如实写 false）。 */
export const TODAY_MODELS = {
  deepseek: {
    name: "DeepSeek V4.1 Flash",
    limit: { context: 128_000, output: 32_000 },
    reasoning: false,
    tool_call: false,
  },
  "glm-5.3": {
    name: "GLM 5.3",
    limit: { context: 128_000, output: 32_000 },
    reasoning: false,
    tool_call: false,
  },
}

const randHex = (n) => [...Array(n)].map(() => Math.floor(Math.random() * 16).toString(16)).join("")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function jwtExp(token) {
  try {
    const payload = token.split(".")[1]
    const json = Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    return Number(JSON.parse(json).exp ?? 0)
  } catch {
    return 0
  }
}

export class TodayError extends Error {
  constructor(msg, status, body = "") {
    super(msg)
    this.status = status
    this.body = body
  }
}

/** Today 上游客户端（移植自 magpie-today-plugin）。 */
export class TodayClient {
  constructor(session, deviceId, userId) {
    this.session = session
    this.deviceId = deviceId || `d_${randHex(10)}`
    this.userId = userId || null
    this.jwt = null
    this.jwtExp = 0
  }

  baseHeaders(extra = {}) {
    const h = {
      "X-Client-Platform": "android",
      "X-Timezone": "Asia/Shanghai",
      "Accept-Language": "zh-CN",
      "X-App-Version": APP_VERSION,
      "X-Client-Capabilities": CLIENT_CAPS,
      "X-Device-Id": this.deviceId,
      "User-Agent": UA,
      Origin: ORIGIN,
      Accept: "application/json",
    }
    if (this.userId) h["X-User-Id"] = this.userId
    return { ...h, ...extra }
  }

  async http(url, method = "GET", body = null, auth = null) {
    const headers = this.baseHeaders({ "Content-Type": "application/json" })
    if (auth) headers.Authorization = auth
    const res = await fetch(url, { method, headers, body: body == null ? undefined : JSON.stringify(body) })
    const text = await res.text()
    return { status: res.status, text }
  }

  /** 用 session token 换 JWT（115 秒），提前 20 秒换新。 */
  async refreshJwt(force = false) {
    if (!force && this.jwt && Date.now() / 1000 < this.jwtExp - 20) return this.jwt
    const { status, text } = await this.http(`${AUTH_BASE}/api/auth/token`, "GET", null, `Bearer ${this.session}`)
    if (status !== 200) throw new TodayError("session token exchange failed", status, text.slice(0, 300))
    const d = JSON.parse(text)
    this.jwt = d.token
    this.jwtExp = Date.now() / 1000 + Number(d.expiresIn || 115)
    const exp = jwtExp(this.jwt)
    if (exp) this.jwtExp = exp
    if (!this.userId) {
      try {
        const payload = JSON.parse(
          Buffer.from(this.jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
        )
        this.userId = payload.sub ?? null
      } catch {
        /* userId 只是可选头 */
      }
    }
    return this.jwt
  }

  /** 单次 API 调用；401 时强制换 JWT 重试一次。 */
  async api(path, method = "GET", body = null) {
    let jwt = await this.refreshJwt()
    let r = await this.http(`${API_BASE}${path}`, method, body, `Bearer ${jwt}`)
    if (r.status === 401) {
      jwt = await this.refreshJwt(true)
      r = await this.http(`${API_BASE}${path}`, method, body, `Bearer ${jwt}`)
    }
    return r
  }

  async pricing() {
    const { status, text } = await this.api("/v1/pricing/status")
    if (status !== 200) throw new TodayError("pricing/status failed", status, text.slice(0, 300))
    return JSON.parse(text).data.status
  }

  async selectedModel() {
    try {
      return (await this.pricing()).modelOptions?.selectedOptionId ?? null
    } catch {
      return null
    }
  }

  async setModel(optionId) {
    if ((await this.selectedModel()) === optionId) return
    const { status, text } = await this.api("/v1/pricing/model-option", "PUT", { optionId })
    if (status !== 200) throw new TodayError("model switch failed", status, text.slice(0, 300))
  }

  async send(text) {
    const body = { message: text, clientMessageId: `msg_${randHex(32)}` }
    const { status, text: out } = await this.api("/v1/messages", "POST", body)
    if (![200, 201, 202].includes(status)) throw new TodayError("send failed", status, out.slice(0, 500))
    return JSON.parse(out)
  }

  async listMessages(limit = 50) {
    const { status, text } = await this.api(`/v1/conversations/messages?isMainChat=true&limit=${limit}`)
    if (status !== 200) throw new TodayError("messages list failed", status, text.slice(0, 300))
    return JSON.parse(text).data
  }

  /** 轮询到该 thread 的 assistant 消息 completed；上游没有 token 流。 */
  async waitReply(threadId, { timeout = 180, signal } = {}) {
    const deadline = Date.now() + timeout * 1000
    let last = ""
    while (Date.now() < deadline) {
      if (signal?.aborted) throw new Error("aborted")
      const data = await this.listMessages(50)
      for (const m of data.items ?? []) {
        if (m.threadId !== threadId || m.role !== "assistant") continue
        const txt = messageText(m)
        if (txt) last = txt
        if (m.state === "completed") return last
      }
      await sleep(800)
    }
    if (last) return last
    throw new TodayError(`upstream did not answer within ${timeout}s`, 504)
  }
}

export function messageText(msg) {
  let out = ""
  for (const p of msg.body?.parts ?? []) {
    if (p.messageType === "text") out += p.content?.text ?? ""
  }
  return out
}

// ------------------------------------------------------------- prompt 折叠

export function asText(c) {
  if (typeof c === "string") return c
  if (Array.isArray(c)) return c.filter((b) => b?.type === "text").map((b) => b.text ?? "").join("")
  return c == null ? "" : String(c)
}

export function flattenMessages(messages) {
  const system = messages.filter((m) => m.role === "system").map((m) => asText(m.content))
  const turns = messages.filter((m) => m.role !== "system")
  if (!turns.length) return system.join("\n")
  if (turns.length === 1 && !system.length) return asText(turns[0].content)
  const buf = []
  if (system.length) buf.push(`[系统指令]\n${system.join("\n\n")}`)
  if (turns.length > 1) {
    buf.push("[历史对话]")
    for (const m of turns.slice(0, -1)) {
      buf.push(`${m.role === "user" ? "用户" : "助手"}：${asText(m.content)}`)
    }
    buf.push("[当前消息]")
  }
  buf.push(asText(turns[turns.length - 1].content))
  return buf.join("\n")
}

export function anthropicToOpenAI(body) {
  const msgs = []
  if (body.system) msgs.push({ role: "system", content: asText(body.system) })
  for (const m of body.messages ?? []) {
    msgs.push({ role: m.role === "assistant" ? "assistant" : "user", content: asText(m.content) })
  }
  return msgs
}

// ---------------------------------------------------------------- responses

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } })
}

export function openAIChunks(id, created, model, reply) {
  const chunks = [
    {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }],
    },
  ]
  for (let i = 0; i < reply.length; i += 12) {
    chunks.push({
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: { content: reply.slice(i, i + 12) }, finish_reason: null }],
    })
  }
  chunks.push({
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
  })
  return chunks
}

export function sseStream(chunks) {
  const enc = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(`data: ${JSON.stringify(c)}\n\n`))
      controller.enqueue(enc.encode("data: [DONE]\n\n"))
      controller.close()
    },
  })
}

export function openAIReply(reply, model, stream) {
  const id = `chatcmpl-${randHex(32)}`
  const created = Math.floor(Date.now() / 1000)
  if (!stream) {
    return jsonResponse({
      id,
      object: "chat.completion",
      created,
      model,
      choices: [{ index: 0, message: { role: "assistant", content: reply }, finish_reason: "stop" }],
      usage: { prompt_tokens: 0, completion_tokens: reply.length, total_tokens: reply.length },
    })
  }
  return new Response(sseStream(openAIChunks(id, created, model, reply)), {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" },
  })
}

// ---------------------------------------------------------------- 登录

/** 手机号 + 短信验证码。 */
const phoneSmsMethod = {
  type: "oauth",
  label: "Today 手机验证码登录",
  prompts: [
    {
      type: "text",
      key: "phone",
      message: "手机号（11 位，不带 +86）",
      placeholder: "13800138000",
      validate: (v) => (/^1\d{10}$/.test(String(v ?? "").trim()) ? undefined : "11 位手机号"),
    },
  ],
  async authorize(inputs) {
    const phone = String(inputs?.phone ?? "").trim()
    if (!/^1\d{10}$/.test(phone)) throw new Error("请输入 11 位手机号（不带 +86）")
    const full = `+86${phone}`
    const deviceId = `d_${randHex(10)}`
    const send = await fetch(`${AUTH_BASE}/api/auth/phone-number/send-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phoneNumber: full }),
    })
    if (!send.ok) throw new Error(`发送验证码失败: HTTP ${send.status}`)
    return {
      url: "",
      instructions: `验证码已发送到 ${phone.slice(0, 3)}****${phone.slice(-4)}，请输入短信里的验证码。`,
      method: "code",
      async callback(code) {
        const v = await fetch(`${AUTH_BASE}/api/auth/phone-number/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phoneNumber: full, code: String(code).trim() }),
        })
        const d = await v.json().catch(() => ({}))
        if (!v.ok || !d.token) return { type: "failed", error: `登录失败: ${d.msg ?? `HTTP ${v.status}`}` }
        return {
          type: "success",
          access: d.token,
          refresh: d.token,
          deviceId,
          accountId: d.user?.nickname ?? phone,
          uid: d.user?.id != null ? String(d.user.id) : undefined,
        }
      },
    }
  },
}

/**
 * 浏览器登录：Today 没有 OAuth 回调，网页登录只会把会话 Cookie 留在
 * todayai.cn 域下。所以这里打开登录页，让用户把会话 Cookie（或 Better Auth
 * 的 session token）粘回来 —— 和上游「粘贴浏览器 Cookie」同一条路。
 */
const browserCookieMethod = {
  type: "oauth",
  label: "Today 浏览器登录（粘贴会话 Cookie）",
  async authorize() {
    return {
      url: "https://todayai.cn/login",
      instructions:
        "在手机 Firefox 里登录 Today。登录后回到 Magpie，把会话 Cookie（或 session token）粘到下面的输入框；" +
        "只需要 Cookie 里 session 那一项的值。",
      method: "code",
      async callback(code) {
        const raw = String(code ?? "").trim()
        if (!raw) return { type: "failed", error: "没有收到会话 Cookie" }
        // 允许整段 Cookie 头：`a=1; session=xxx; b=2`
        const m = /(?:^|;\s*)session=([^;]+)/.exec(raw)
        const token = m ? m[1] : raw
        const check = await fetch(`${AUTH_BASE}/api/auth/token`, {
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        })
        if (!check.ok) return { type: "failed", error: `会话无效（HTTP ${check.status}），请重新登录后再粘一次` }
        const d = await check.json().catch(() => ({}))
        return {
          type: "success",
          access: token,
          refresh: token,
          deviceId: `d_${randHex(10)}`,
          accountId: d?.user?.nickname ?? "Today 网页会话",
          uid: d?.user?.id != null ? String(d.user.id) : undefined,
        }
      },
    }
  },
}

// ------------------------------------------------------------------ 插件

export const DshTodayPlugin = async (input = {}, options = {}) => {
  const fetchImpl = options.fetch ?? globalThis.fetch
  void input

  return {
    async config(cfg) {
      cfg.provider ??= {}
      const p = (cfg.provider["dsh-today"] ??= {})
      p.name ??= "Today"
      p.npm ??= "@ai-sdk/openai-compatible"
      p.api ??= API_BASE
      p.models = { ...(p.models ?? {}), ...TODAY_MODELS }
    },

    auth: {
      provider: "dsh-today",
      icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjRkY3QTQ1Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjRjUyMjJEIi8+PC9saW5lYXJHcmFkaWVudD48L2RlZnM+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTUiIGZpbGw9InVybCgjZykiLz48dGV4dCB4PSIzMiIgeT0iMzMiIGZvbnQtZmFtaWx5PSItYXBwbGUtc3lzdGVtLFNlZ29lIFVJLFJvYm90byxOb3RvIFNhbnMgQ0pLIFNDLHNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMzQiIGZvbnQtd2VpZ2h0PSI3MDAiIGZpbGw9IiNmZmYiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGRvbWluYW50LWJhc2VsaW5lPSJjZW50cmFsIj5UPC90ZXh0Pjwvc3ZnPg==",
      methods: [phoneSmsMethod, browserCookieMethod],

      // session token 不过期；refresh 只验证它还能换 JWT。
      async refresh(auth) {
        const tc = new TodayClient(auth.access, auth.deviceId, auth.userId)
        await tc.refreshJwt(true)
        return {}
      },

      // 额度卡：pricing/status → windows。
      async usage(getAuth) {
        const auth = await getAuth()
        if (auth?.type !== "oauth" || !auth.access) return {}
        const tc = new TodayClient(auth.access, auth.deviceId, auth.userId)
        const st = await tc.pricing()
        const u = st.usage ?? {}
        const windows = (u.breakdown?.items ?? []).map((it) => ({
          name: it.display?.title ?? it.key,
          used: it.usedPercent ?? 0,
          resetsAt: u.resetAt,
        }))
        return { plan: st.plan, windows, signIn: "kept" }
      },

      async loader(getAuth) {
        const auth = await getAuth()
        if (auth?.type !== "oauth" || !auth.access) return { baseURL: API_BASE }
        return {
          baseURL: API_BASE,
          async fetch(input, init) {
            void fetchImpl
            const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : "")
            let body
            try {
              body = JSON.parse(raw)
            } catch {
              return jsonResponse(
                { error: { message: "not a JSON chat request", type: "invalid_request_error" } },
                400,
              )
            }
            const messages =
              body.messages && body.system !== undefined ? anthropicToOpenAI(body) : (body.messages ?? [])
            const stream = !!body.stream
            const timeout = Number(body.timeout ?? 180)
            let model = String(body.model ?? "deepseek")
            if (model.startsWith("today/")) model = model.slice("today/".length)
            const opt = NAME2OPT[model.toLowerCase()]
            if (!opt) {
              return jsonResponse(
                {
                  error: {
                    message: `unknown model '${model}'; available: ${Object.keys(NAME2OPT).sort().join(", ")}`,
                    type: "invalid_request_error",
                  },
                },
                400,
              )
            }
            const tc = new TodayClient(auth.access, auth.deviceId, auth.userId)
            try {
              await tc.setModel(opt)
              const text = flattenMessages(messages)
              if (!text.trim()) {
                return jsonResponse(
                  { error: { message: "empty prompt", type: "invalid_request_error" } },
                  400,
                )
              }
              const sent = await tc.send(text)
              const threadId = sent.threadId ?? sent.thread_id
              const reply = await tc.waitReply(threadId, { timeout, signal: init?.signal })
              return openAIReply(reply, model, stream)
            } catch (e) {
              const status = e instanceof TodayError && e.status ? e.status : 502
              return jsonResponse(
                { error: { message: String(e?.message ?? e), type: "upstream_error" } },
                status,
              )
            }
          },
        }
      },
    },

    provider: {
      id: "dsh-today",
      async models() {
        return TODAY_MODELS
      },
    },
  }
}

export const _internal = { NAME2OPT, TODAY_MODELS, TodayClient, phoneSmsMethod, browserCookieMethod }
