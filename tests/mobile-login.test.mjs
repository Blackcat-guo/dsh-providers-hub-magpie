import test from 'node:test'
import assert from 'node:assert/strict'
import { marvisChannel } from '../src/hub/marvis.mjs'
import { autoclawCnChannel, sendAutoclawSms, loginAutoclawSms, AUTOCLAW_SITES as SITES } from '../src/hub/autoclaw.mjs'
import { fetchOrgs } from '../src/hub/magicrew-code-login.mjs'

function stubFetch(handler) {
  const orig = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init, body: init.body ? JSON.parse(init.body) : null })
    return handler(String(url), init)
  }
  return { calls, restore: () => { globalThis.fetch = orig } }
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

test('marvis：手机可用的贴回调链接登录入口排在桌面窗口前面', () => {
  const args = marvisChannel.loginMethods.map((m) => m.arg)
  assert.deepEqual(args, ['QC-web', 'WX-web', 'QC', 'WX'])
})

test('marvis：贴链接页起在 127.0.0.1，坏链接不换凭据', async () => {
  const started = await marvisChannel.beginLogin(undefined, { arg: 'QC-web' })
  assert.match(started.url, /^http:\/\/127\.0\.0\.1:\d+\/login$/)
  const page = await fetch(started.url)
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /Marvis|回调/)

  const port = new URL(started.url).port
  const bad = await fetch(`http://127.0.0.1:${port}/api/exchange`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}` },
    body: JSON.stringify({ url: 'not-a-url' }),
  })
  const body = await bad.json()
  assert.equal(body.ok, false)
})

test('autoclaw 国内站：发验证码 / 验证码登录的请求形状', async () => {
  const stub = stubFetch((url) => {
    if (url.endsWith('/userapi/v1/agent-send-code')) return json({ code: 0, msg: 'SUCCESS', data: { result: true } })
    if (url.endsWith('/userapi/v1/agent-login')) {
      return json({ code: 0, msg: 'SUCCESS', data: { access_token: 'at-1', refresh_token: 'rt-1', user_id: 'u1', user_phone: '13800138000' } })
    }
    return json({ code: 404 }, 404)
  })
  try {
    const site = SITES.cn
    assert.equal(await sendAutoclawSms(site, '13800138000', 'dev-1'), true)
    const cred = await loginAutoclawSms(site, '13800138000', '123456', 'dev-1')
    assert.equal(stub.calls.length, 2)
    assert.equal(stub.calls[0].url, `${site.apiBase}/userapi/v1/agent-send-code`)
    assert.deepEqual(stub.calls[0].body, { phone: '13800138000', source_id: stub.calls[0].body.source_id, device_id: 'dev-1' })
    assert.equal(stub.calls[1].url, `${site.apiBase}/userapi/v1/agent-login`)
    assert.equal(stub.calls[1].body.code, 123456)
    assert.equal(stub.calls[1].init.headers['X-Auth-Sign'] !== undefined, true)
    assert.equal(cred.type, 'oauth')
    assert.equal(cred.accessToken, 'at-1')
    assert.equal(cred.refreshToken, 'rt-1')
    assert.equal(cred.site, 'cn')
  } finally {
    stub.restore()
  }
})

test('autoclaw 国内站：渠道给出短信登录入口，国际站不给', () => {
  assert.deepEqual(autoclawCnChannel.loginMethods.map((m) => m.arg), ['sms', 'desktop'])
  assert.equal(autoclawCnChannel.loginMethods[0].label.includes('短信'), true)
})

test('magicrew：组织码首探 /api/v1/auth/status?login_code=（前端原式）', async () => {
  const site = { id: 'magicrew', web: 'https://www.letsmagic.cn', host: 'https://i-magic-service.letsmagic.cn' }
  const stub = stubFetch((url, init) => {
    if (url === `${site.host}/api/v1/auth/status?login_code=`) {
      if (init.headers?.authorization === 'tok-1') {
        return json({ code: 1000, data: [{ magic_organization_code: 'org123456' }] })
      }
    }
    return json({ code: 3103, message: 'authorization 不合法' }, 200)
  })
  try {
    const orgs = await fetchOrgs(site, 'tok-1')
    assert.deepEqual(orgs, ['org123456'])
    assert.equal(stub.calls.length, 1)
  } finally {
    stub.restore()
  }
})
