// 超级麦吉（magicrew）手机验证码登录 —— 纯 HTTP，不开浏览器、不需要 Chromium。
//
// 协议改编自 MYCF711/magpie-magicrew-auth（MIT）的 src/captcha.mjs 与
// src/headless.mjs（版权见 NOTICE.md），按本仓库风格裁成手机号一条链路：
//
//   ① POST <keewood>/captcha/generate   { account_type:"mobile", mobile, state_code }
//        · 已注册的号 → 直接回 business_token（**不出图、不用过验证**）
//        · 未注册的号 → 回 token + image（旋转验证码）
//   ② POST <keewood>/captcha/verify     { token, angle, account_type, mobile, state_code }
//        → { verified:true, business_token }
//   ③ POST <keewood>/v4/user/send-sms   { type:"account_login", phone, state_code }
//        + header X-Captcha-Token: <business_token>
//   ④ POST <keewood>/v4/user/login      { type:"phone_captcha", phone, state_code, code,
//                                         auto_register:true, device:{id,name}, redirect }
//        → access_token + 组织码
//
// 关键坑（都来自上游实测，别按直觉改）：
//   · 用户中心域名按站点分：国内 https://i-keewood-service.teamshare.cn，
//     国际 https://keewood-service.magicrew.ai（没有 i- 前缀）。
//   · /captcha/generate 会回一个阿里云 WAF 的 acw_tc cookie，后面每个请求必须带回，
//     否则 /captcha/verify 回 2000「客户端信息不匹配」。
//   · 发码的 type 是 "account_login"（不是 "login" / "phone_captcha"）。
//   · 换登录态的 device 必须是 { id: 64 位 hex, name: "web" }，缺了回 9999。
//   · 同一个验证码 token 试错次数有限、高频提交会被拦：一次算准，失败就换图。

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

/** 用户中心域名（按站点）。 */
export function keewoodOf(site) {
  return site.id === 'magicrew' ? 'https://i-keewood-service.teamshare.cn' : 'https://keewood-service.magicrew.ai'
}

/**
 * 拖动角度 → 服务端要的 angle 字符串（前端原式，系数别改）：
 *   angle = String((52249517 * (deg + n) + 5976906165) & 0xFFFFFFFF) + String(n)
 */
export function encodeAngle(deg, n) {
  const d = ((BigInt(deg) % 360n) + 360n) % 360n
  const nn = BigInt(n)
  const v = (52249517n * (d + nn) + 5976906165n) & 0xffffffffn
  return String(v) + String(n)
}

/** 5 位随机 n（10000…99999），形状与服务端一致。 */
export function randomN() {
  return Math.floor(Math.random() * 90000) + 10000
}

/** 64 位 hex，形状与网页版 cus.device_id 一致。 */
export function makeDeviceId() {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** 手机号 → 服务端要的标识字段。 */
export function identFields({ mobile, stateCode = '+86' } = {}) {
  const phone = String(mobile ?? '').replace(/[\s-]/g, '')
  return { account_type: 'mobile', mobile: phone, state_code: stateCode || '+86' }
}

// ── keewood cookie 罐（acw_tc）─────────────────────────────────────────
const cookieJar = new Map() // origin -> Map(name, value)

function cookieHeader(origin) {
  const jar = cookieJar.get(origin)
  if (!jar || !jar.size) return ''
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
}

function rememberCookies(origin, res) {
  let list = []
  try {
    list = res.headers.getSetCookie?.() ?? []
  } catch { /* 老运行时没有 getSetCookie */ }
  if (!list.length) {
    const raw = res.headers.get('set-cookie')
    if (raw) list = [raw]
  }
  if (!list.length) return
  let jar = cookieJar.get(origin)
  if (!jar) {
    jar = new Map()
    cookieJar.set(origin, jar)
  }
  for (const line of list) {
    const first = String(line).split(';')[0]
    const at = first.indexOf('=')
    if (at <= 0) continue
    jar.set(first.slice(0, at).trim(), first.slice(at + 1).trim())
  }
}

/** 测试用：清空 cookie 罐。 */
export function resetCookies() {
  cookieJar.clear()
}

async function postJSON(url, body, { headers = {}, timeoutMs = 90_000 } = {}) {
  const origin = new URL(url).origin
  const cookie = cookieHeader(origin)
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA, ...headers, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  rememberCookies(origin, res)
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* 非 JSON */ }
  return { status: res.status, text, json }
}

/**
 * ① 取验证码信息。已注册的号服务端直接给 business_token（不出图）。
 * @returns {Promise<{registered:true, businessToken:string} | {registered:false, token:string, image:string, expireAt:number|null}>}
 */
export async function generateCaptcha(site, ident) {
  const host = keewoodOf(site)
  const { json } = await postJSON(`${host}/captcha/generate`, identFields(ident), {
    headers: { origin: site.web },
  })
  const data = json?.data ?? {}
  if (data.business_token) return { registered: true, businessToken: data.business_token }
  if (!data.token || !data.image) {
    throw new Error(`取验证码失败：${json?.message ?? '没有 token/image'}`)
  }
  return {
    registered: false,
    token: data.token,
    image: String(data.image),
    expireAt: data.expire_time ? Number(data.expire_time) * 1000 : null,
  }
}

/** ② 提交旋转角度（deg = 把图片顺时针转多少度能立正，0…359）。 */
export async function verifyCaptcha(site, { token, deg, ...ident }) {
  const host = keewoodOf(site)
  const n = randomN()
  const { json } = await postJSON(`${host}/captcha/verify`, {
    token,
    angle: encodeAngle(deg, n),
    ...identFields(ident),
  }, { headers: { origin: site.web } })
  const data = json?.data ?? {}
  if (data.verified && data.business_token) return { ok: true, businessToken: data.business_token }
  return { ok: false, message: json?.message ?? '验证失败' }
}

/** ③ 发短信验证码。 */
export async function sendSmsCode(site, ident, businessToken) {
  const host = keewoodOf(site)
  const f = identFields(ident)
  const { json } = await postJSON(`${host}/v4/user/send-sms`, {
    type: 'account_login',
    phone: f.mobile,
    state_code: f.state_code,
  }, { headers: { origin: site.web, 'X-Captcha-Token': businessToken || '' } })
  if (json?.code === 1000) return { ok: true }
  return { ok: false, message: json?.message ?? '发送验证码失败' }
}

/** ④ 验证码换登录态。返回服务端原始 JSON。 */
export async function loginBySmsCode(site, { mobile, stateCode = '+86', code, redirect }) {
  const host = keewoodOf(site)
  const f = identFields({ mobile, stateCode })
  const body = {
    type: 'phone_captcha',
    phone: f.mobile,
    state_code: f.state_code,
    code: String(code ?? '').trim(),
    auto_register: true,
    device: { id: makeDeviceId(), name: 'web' },
  }
  if (redirect) body.redirect = redirect
  return await postJSON(`${host}/v4/user/login`, body, { headers: { origin: site.web } })
}

/** 响应结构描述（只有键名和类型，不含值）—— 报错时自带诊断。 */
export function describeShape(o, depth = 0) {
  if (o === null) return 'null'
  if (o === undefined) return 'undefined'
  const t = typeof o
  if (t !== 'object') return t === 'string' ? `str(${String(o).length})` : t
  if (depth >= 3) return '…'
  if (Array.isArray(o)) return `[${o.length}]` + (o.length ? describeShape(o[0], depth + 1) : '')
  const keys = Object.keys(o).slice(0, 24)
  return '{' + keys.map((k) => `${k}:${describeShape(o[k], depth + 1)}`).join(', ') + '}'
}

/**
 * 从登录响应里取令牌和组织码。
 * ⚠ 登录返回的常是 `access_token`（不是 eyJ 开头的 JWT），优先认字段名。
 */
export function extractLoginCreds(json) {
  const d = json?.data ?? json ?? {}
  const pick = (...keys) => {
    for (const k of keys) {
      const v = d?.[k]
      if (typeof v === 'string' && v.trim()) return v.trim()
    }
    return null
  }
  const looksJwt = (v) => typeof v === 'string' && v.startsWith('eyJ') && v.split('.').length === 3
  let foundJwt = null
  const walk = (node, depth) => {
    if (foundJwt || !node || depth > 5 || typeof node !== 'object') return
    for (const v of Object.values(node)) {
      if (looksJwt(v)) { foundJwt = v; return }
      if (v && typeof v === 'object') walk(v, depth + 1)
    }
  }
  walk(json, 0)
  const token = pick('access_token', 'accessToken', 'token', 'authorization', 'teamshare_token') ?? foundJwt
  const org =
    pick('organization_code', 'organizationCode', 'magic_organization_code') ??
    pick('third_platform_organization_code', 'teamshare_organization_code') ??
    null
  return { jwt: token, org }
}

function parseOrgs(list) {
  const KEYS = ['magic_organization_code', 'third_platform_organization_code', 'teamshare_organization_code']
  const out = []
  for (const item of list) {
    for (const key of KEYS) {
      const v = item?.[key]
      if (typeof v === 'string' && /^[a-z0-9]{6,32}$/i.test(v) && !out.includes(v)) {
        out.push(v)
        break
      }
    }
  }
  return out
}

/** 每个探针的结果（给报错信息用，别让用户只看到「拿不到组织码」）。 */
let lastOrgProbeReport = []
let lastOrgProbeCodes = []

function looksOrgCode(v) {
  return typeof v === 'string' && /^[a-z0-9]{6,32}$/i.test(v)
}

/** 从任意形状里捞出组织码（数组 / items / auth_status / magicOrganizationMap 都认）。 */
function pickOrgCodes(node, out = [], depth = 0) {
  if (!node || depth > 4) return out
  if (Array.isArray(node)) {
    for (const item of node) pickOrgCodes(item, out, depth + 1)
    return out
  }
  if (typeof node !== 'object') return out
  for (const key of Object.keys(node)) {
    const v = node[key]
    const isOrgKey = /organization_?code$/i.test(key)
    if (isOrgKey && looksOrgCode(v) && !out.includes(v)) out.push(v)
    else if (v && typeof v === 'object') pickOrgCodes(v, out, depth + 1)
  }
  return out
}

async function probeGet(url, auth, site) {
  try {
    const res = await fetch(url, {
      headers: { authorization: auth, 'user-agent': UA, origin: site?.web ?? '', accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    })
    const text = await res.text().catch(() => '')
    let json = null
    try { json = JSON.parse(text) } catch { /* 非 JSON */ }
    return { status: res.status, json, text }
  } catch (e) {
    return { status: 0, json: null, text: String(e?.message ?? e).slice(0, 60) }
  }
}

/**
 * 这个账号属于哪些组织。
 *
 * ⚠️ 关键次序（2026-12 实测前端 identity 模块）：
 *   短信登录只给 access_token，**登录响应里没有组织码**。
 *   前端原式（最优先）：`GET /api/v1/auth/status?login_code=<deployCode>`，
 *     header `authorization: <access_token>`（裸放）；公开部署 deployCode 为空串。
 *   其余是兜底探针（login-data / auth/status?login_code=<login_code> / me/organizations）：
 *     ① GET /api/v1/auth/environment      → data.login_code（teamshare 登录码）
 *     ② GET /api/v1/aggregation/login-data?teamshare_login_code=<login_code>
 *        → data.organization_code / data.auth_status
 *     ③ GET /api/v1/auth/status?login_code=<login_code> → 组织数组
 *     ④ GET /api/v1/contact/accounts/me/organizations  → 组织数组
 *   每条都用「裸 token」和「Bearer token」各试一次（438 字符的 access_token 裸放）。
 *   login_code 为空时 login-data 会回 code 1000 + 全 null —— 这不是「没组织」，别当结论。
 */
export async function fetchOrgs(site, jwt) {
  lastOrgProbeCodes = []
  lastOrgProbeReport = []
  const magic = site.host
  const auths = [
    { tag: '裸', value: jwt },
    { tag: 'Bearer', value: `Bearer ${jwt}` },
    { tag: '无头', value: null },
  ]

  // ⓪ 前端原式（identity 模块 `bindMagicAuthorization(deployCode, access_token)`）：
  //    `GET /api/v1/auth/status?login_code=<deployCode>`，header `authorization: <access_token>`（裸放）。
  //    公开部署（www.letsmagic.cn）deployCode 是空串 ⇒ login_code 传空。
  //    ⚠️ 之前几版把 access_token 当 login_code 传（服务端回 3035「登录失败」），
  //    所以登录成功后永远拿不到组织码 —— 先按前端原式问一次。
  for (const a of auths.slice(0, 2)) {
    const r = await probeGet(`${magic}/api/v1/auth/status?login_code=`, a.value, site)
    noteProbe('auth-status', a.tag, r, 'deploy')
    const orgs = orgsFromResponse(r)
    if (orgs.length) return orgs
  }

  // ① 登录码：先问 auth/environment；问不到就把令牌本身当登录码试。
  let loginCode = ''
  for (const a of auths.slice(0, 2)) {
    const r = await probeGet(`${magic}/api/v1/auth/environment`, a.value, site)
    const code = r.json?.data?.login_code
    lastOrgProbeReport.push(`env(${a.tag}):${r.status}/${r.json?.code ?? '-'}/${code ? 'lc✓' : 'lc✗'}`)
    if (typeof code === 'string' && code) { loginCode = code; break }
  }
  const codes = [...new Set([loginCode, jwt].filter(Boolean))]

  const endpoints = [
    { tag: 'login-data', url: (lc) => `${magic}/api/v1/aggregation/login-data?teamshare_login_code=${encodeURIComponent(lc)}` },
    { tag: 'auth-status', url: (lc) => `${magic}/api/v1/auth/status?login_code=${encodeURIComponent(lc)}` },
  ]
  const fixed = [
    { tag: 'me-organizations', url: `${magic}/api/v1/contact/accounts/me/organizations` },
  ]

  for (const lc of codes) {
    for (const ep of endpoints) {
      for (const a of auths) {
        const r = await probeGet(ep.url(lc), a.value, site)
        noteProbe(ep.tag, a.tag, r, lc === jwt ? 'tok' : 'lc')
        const orgs = orgsFromResponse(r)
        if (orgs.length) return orgs
      }
    }
  }
  for (const ep of fixed) {
    for (const a of auths.slice(0, 2)) {
      const r = await probeGet(ep.url, a.value, site)
      noteProbe(ep.tag, a.tag, r)
      const orgs = orgsFromResponse(r)
      if (orgs.length) return orgs
    }
  }
  return []
}

function noteProbe(tag, authTag, r, codeTag) {
  const code = r.json?.code
  const bit = r.status === 200 && r.json ? `${r.status}/${code ?? '-'}` : `${r.status || 'ERR'}/${code ?? '-'}`
  const shape = r.json ? Object.keys(r.json?.data ?? {}).slice(0, 4).join('|') : ''
  lastOrgProbeReport.push(`${tag}(${authTag}${codeTag ? '/' + codeTag : ''}):${bit}${shape ? ` {${shape}}` : ''}`)
  if (typeof code === 'number' && code !== 1000 && code !== 0 && !lastOrgProbeCodes.includes(code)) {
    lastOrgProbeCodes.push(code)
  }
}

function orgsFromResponse(r) {
  if (r.status !== 200 || !r.json) return []
  const code = r.json?.code
  if (typeof code === 'number' && code !== 1000 && code !== 0) return []
  return pickOrgCodes(r.json?.data ?? r.json)
}

/** 探针报告（给错误信息用）。 */
export function orgProbeReport() {
  return lastOrgProbeReport.join(' ')
}

/** 新号在 Magic 侧还没建组织（auth/status 回 3102）时建第一个。 */
async function createFirstOrganization(site, jwt) {
  const res = await fetch(`${keewoodOf(site)}/v4/users/organizations/create`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: jwt,
      origin: site.web,
      'user-agent': UA,
    },
    body: JSON.stringify({ invite_code: '' }),
    signal: AbortSignal.timeout(30_000),
  })
  const text = await res.text().catch(() => '')
  let json = null
  try { json = JSON.parse(text) } catch { /* ignore */ }
  if (json?.code !== 1000) {
    throw new Error(`建首个组织失败：${json?.message ?? json?.code ?? `HTTP ${res.status}`}`)
  }
  const d = json?.data ?? {}
  for (const v of [d.code, d.organization_code, d.magic_organization_code, d.third_platform_organization_code]) {
    if (typeof v === 'string' && /^[a-z0-9]{6,32}$/i.test(v)) return v
  }
  return ''
}

/**
 * ⑤ 完整一步：验证码 → 令牌 + 组织码。
 * @param {object} site
 * @param {{mobile:string, stateCode?:string, code:string, redirect?:string, verify?:(org:string)=>Promise<boolean>}} opts
 *   verify：拿候选组织码去校验（例如读一次积分），返回 true 表示这个组织可用。
 */
export async function completeSmsLogin(site, { mobile, stateCode = '+86', code, redirect, verify } = {}) {
  const { json, status, text } = await loginBySmsCode(site, { mobile, stateCode, code, redirect })
  if (!json) throw new Error(`登录接口回了非 JSON（HTTP ${status}）：${String(text).slice(0, 160)}`)
  if (json.code !== 1000) {
    throw Object.assign(new Error(`登录失败：${json.message ?? json.code}`), { code: json.code })
  }
  const { jwt, org } = extractLoginCreds(json)
  if (!jwt) {
    throw new Error(`登录成功但响应里没找到令牌。响应结构：${describeShape(json)}`)
  }
  let orgs = org ? [org] : await fetchOrgs(site, jwt)
  if (!orgs.length && lastOrgProbeCodes.includes(3102)) {
    const made = await createFirstOrganization(site, jwt)
    if (made) orgs = [made]
    else {
      for (const wait of [0, 1200, 3000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait))
        const found = await fetchOrgs(site, jwt)
        if (found.length) { orgs = found; break }
      }
    }
  }
  if (!orgs.length) {
    throw new Error(
      `登录成功但拿不到组织码（令牌长度 ${String(jwt).length}）。探针：${orgProbeReport() || '无'}。` +
        ` 登录响应结构：${describeShape(json)}`,
    )
  }
  if (typeof verify === 'function') {
    let lastErr
    for (const candidate of orgs) {
      try {
        if (await verify(candidate, jwt)) return { jwt, org: candidate, orgs }
      } catch (e) { lastErr = e }
    }
    throw new Error(`登录成功但组织码校验失败（试了 ${orgs.length} 个组织，最后一个错：${lastErr?.message ?? '未知'}）`)
  }
  return { jwt, org: orgs[0], orgs }
}
