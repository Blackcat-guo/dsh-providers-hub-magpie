import test from 'node:test'
import assert from 'node:assert/strict'
import {
  encodeAngle,
  keewoodOf,
  generateCaptcha,
  verifyCaptcha,
  sendSmsCode,
  completeSmsLogin,
  extractLoginCreds,
  fetchOrgs,
  resetCookies,
} from '../src/hub/magicrew-code-login.mjs'
import { magicrewChannel } from '../src/hub/magicrew.mjs'

const site = { id: 'magicrew', web: 'https://www.letsmagic.cn', host: 'https://i-magic-service.letsmagic.cn' }

function stubFetch(handler) {
  const orig = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null
    const headers = init.headers ?? {}
    calls.push({ url: String(url), headers, body })
    return handler(String(url), init, body)
  }
  return { calls, restore: () => { globalThis.fetch = orig } }
}

test('encodeAngle 与前端公式一致', () => {
  const n = 10000
  const expected = String((52249517n * (90n + BigInt(n)) + 5976906165n) & 0xffffffffn) + String(n)
  assert.equal(encodeAngle(90, n), expected)
})

test('keewood 域名按站点分', () => {
  assert.equal(keewoodOf(site), 'https://i-keewood-service.teamshare.cn')
  assert.equal(keewoodOf({ id: 'magicrew-intl' }), 'https://keewood-service.magicrew.ai')
})

test('已注册号码免验证：generate 直接给 business_token，发码带 X-Captcha-Token', async () => {
  resetCookies()
  const stub = stubFetch(async (url, _init, body) => {
    if (url.endsWith('/captcha/generate')) {
      assert.equal(body.account_type, 'mobile')
      assert.equal(body.mobile, '13800138000')
      return Response.json({ code: 1000, data: { business_token: 'biz_1' } })
    }
    if (url.endsWith('/v4/user/send-sms')) {
      return Response.json({ code: 1000 })
    }
    throw new Error('unexpected ' + url)
  })
  try {
    const cap = await generateCaptcha(site, { mobile: '13800138000' })
    assert.equal(cap.registered, true)
    assert.equal(cap.businessToken, 'biz_1')
    const sent = await sendSmsCode(site, { mobile: '13800138000' }, cap.businessToken)
    assert.equal(sent.ok, true)
    const sms = stub.calls.find((c) => c.url.endsWith('/v4/user/send-sms'))
    assert.equal(sms.body.type, 'account_login')
    assert.equal(sms.body.phone, '13800138000')
    assert.equal(sms.headers['X-Captcha-Token'], 'biz_1')
  } finally { stub.restore() }
})

test('未注册号码：带 acw_tc cookie 过旋转验证后发码', async () => {
  resetCookies()
  let verifyCookie = ''
  const stub = stubFetch(async (url, init, body) => {
    if (url.endsWith('/captcha/generate')) {
      return new Response(JSON.stringify({ code: 1000, data: { token: 'tk', image: 'data:image/webp;base64,AA' } }), {
        headers: { 'content-type': 'application/json', 'set-cookie': 'acw_tc=abc; Path=/' },
      })
    }
    if (url.endsWith('/captcha/verify')) {
      verifyCookie = init.headers.cookie ?? ''
      assert.equal(body.token, 'tk')
      assert.equal(body.account_type, 'mobile')
      assert.match(String(body.angle), /^\d{5,}$/)
      return Response.json({ code: 1000, data: { verified: true, business_token: 'biz_2' } })
    }
    if (url.endsWith('/v4/user/send-sms')) return Response.json({ code: 1000 })
    throw new Error('unexpected ' + url)
  })
  try {
    const cap = await generateCaptcha(site, { mobile: '13900139000' })
    assert.equal(cap.registered, false)
    assert.equal(cap.token, 'tk')
    const v = await verifyCaptcha(site, { token: cap.token, deg: 30, mobile: '13900139000' })
    assert.deepEqual(v, { ok: true, businessToken: 'biz_2' })
    assert.equal(verifyCookie, 'acw_tc=abc')
    const sent = await sendSmsCode(site, { mobile: '13900139000' }, v.businessToken)
    assert.equal(sent.ok, true)
  } finally { stub.restore() }
})

test('验证码换登录态：access_token + organization_code', async () => {
  resetCookies()
  const stub = stubFetch(async (url, _init, body) => {
    if (url.endsWith('/v4/user/login')) {
      assert.equal(body.type, 'phone_captcha')
      assert.equal(body.code, '123456')
      assert.equal(body.auto_register, true)
      assert.match(body.device.id, /^[0-9a-f]{64}$/)
      assert.equal(body.device.name, 'web')
      return Response.json({ code: 1000, data: { access_token: 'tok_abc', organization_code: 'org123' } })
    }
    throw new Error('unexpected ' + url)
  })
  try {
    const creds = await completeSmsLogin(site, { mobile: '13800138000', code: '123456' })
    assert.equal(creds.jwt, 'tok_abc')
    assert.equal(creds.org, 'org123')
  } finally { stub.restore() }
})

test('登录响应没组织码时探测组织列表并选可用组织', async () => {
  resetCookies()
  const stub = stubFetch(async (url, _init, body) => {
    if (url.endsWith('/v4/user/login')) {
      return Response.json({ code: 1000, data: { access_token: 'tok_1' } })
    }
    if (url.includes('/api/v1/aggregation/login-data')) {
      return Response.json({ code: 1000, data: { auth_status: [{ magic_organization_code: 'orgAAA' }, { magic_organization_code: 'orgBBB' }] } })
    }
    throw new Error('unexpected ' + url)
  })
  try {
    const creds = await completeSmsLogin(site, {
      mobile: '13800138000',
      code: '123456',
      verify: async (org, token) => org === 'orgBBB' && token === 'tok_1',
    })
    assert.equal(creds.org, 'orgBBB')
  } finally { stub.restore() }
})

test('extractLoginCreds 兼容 eyJ 令牌与常见组织码键', () => {
  const a = extractLoginCreds({ data: { token: 'eyJ.a.b', organizationCode: 'orgX' } })
  assert.equal(a.jwt, 'eyJ.a.b')
  assert.equal(a.org, 'orgX')
  const b = extractLoginCreds({ data: { access_token: 'acc', nested: { magic_organization_code: 'orgY' } } })
  assert.equal(b.jwt, 'acc')
  assert.equal(b.org, null)
})

test('fetchOrgs 先拿 login_code，再用 login-data 换组织码', async () => {
  resetCookies()
  const stub = stubFetch(async (url) => {
    if (url.endsWith('/api/v1/auth/environment')) {
      return Response.json({ code: 1000, data: { login_code: 'LC123' } })
    }
    if (url.includes('/api/v1/aggregation/login-data')) {
      assert.ok(url.includes('teamshare_login_code=LC123'), '要带上 login_code')
      return Response.json({ code: 1000, data: { organization_code: 'org123', auth_status: null } })
    }
    return Response.json({ code: 3103, message: 'authorization 不合法' })
  })
  try {
    const orgs = await fetchOrgs(site, 'A'.repeat(438))
    assert.deepEqual(orgs, ['org123'])
  } finally { stub.restore() }
})

test('fetchOrgs 也能从 auth/status 的数组里取组织码', async () => {
  resetCookies()
  const stub = stubFetch(async (url) => {
    if (url.endsWith('/api/v1/auth/environment')) return Response.json({ code: 1000, data: { login_code: 'LC9' } })
    if (url.includes('/api/v1/auth/status')) {
      return Response.json({ code: 1000, data: [{ magic_organization_code: 'orgXYZ', organization_name: 'x' }] })
    }
    return Response.json({ code: 1000, data: null })
  })
  try {
    const orgs = await fetchOrgs(site, 'tok9')
    assert.deepEqual(orgs, ['orgXYZ'])
  } finally { stub.restore() }
})

test('authorization 写法：access_token 裸放，网页 JWT 用 Bearer', () => {
  const acc = magicrewChannel._headersFor(site, 'A'.repeat(438), 'org1')
  assert.equal(acc.authorization, 'A'.repeat(438))
  assert.equal(acc['organization-code'], 'org1')
  const jwt = magicrewChannel._headersFor(site, 'eyJhbGciOi', 'org1')
  assert.equal(jwt.authorization, 'Bearer eyJhbGciOi')
})

test('签发密钥遇 403 换写法重试：Bearer 拒 → 裸 token 通', async () => {
  const stub = stubFetch(async (url, init) => {
    if (url.endsWith('/api/v1/model-gateway/tokens')) {
      if (init.headers.authorization.startsWith('Bearer ')) {
        return new Response('', { status: 403 })
      }
      return Response.json({ code: 1000, data: { api_key: 'sk-x', refresh_token: 'r', api_key_expires_at: '2026-12-19 00:00:00', refresh_token_expires_at: '2027-01-01 00:00:00' } })
    }
    return Response.json({ code: 3103 })
  })
  try {
    const gw = await magicrewChannel._issueGatewayKey(site, { token: 'A'.repeat(438), organizationCode: 'org1' })
    assert.equal(gw.apiKey, 'sk-x')
    assert.equal(stub.calls.filter((c) => c.url.endsWith('/model-gateway/tokens')).length, 1)
  } finally { stub.restore() }
})
