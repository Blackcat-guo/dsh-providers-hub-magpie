import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseNodeVersion, isSupportedNode, nodeCandidates, resolveNodeRuntime, CozeError,
} from '../src/hub/coze/cli.mjs'

test('node 版本门槛：22.13 起，22.12 不算', () => {
  const v = parseNodeVersion('v22.13.0\n')
  assert.deepEqual({ major: v.major, minor: v.minor }, { major: 22, minor: 13 })
  assert.equal(isSupportedNode(v), true)
  assert.equal(isSupportedNode(parseNodeVersion('v22.12.9')), false)
  assert.equal(isSupportedNode(parseNodeVersion('v20.19.0')), false)
  assert.equal(isSupportedNode(parseNodeVersion('v24.0.0')), true)
  assert.equal(parseNodeVersion('garbage'), null)
})

test('候选：显式环境变量排第一，PATH 和常见目录都算', () => {
  const list = nodeCandidates({
    platform: 'linux',
    env: { PATH: '/x/bin:/y/bin', HOME: '/home/u', MAGPIE_COZE_NODE: '/opt/n/bin/node' },
  })
  assert.equal(list[0], '/opt/n/bin/node')
  assert.ok(list.includes('/x/bin/node'))
  assert.ok(list.includes('/usr/local/bin/node'))
  assert.ok(list.includes('/data/data/com.termux/files/usr/bin/node'))
})

test('resolveNodeRuntime：PATH 没有 node 时从常见目录找到，旧版本跳过', () => {
  const probes = []
  const chosen = resolveNodeRuntime({
    platform: 'linux', bun: true, execPath: '/proc/fake/bun',
    env: { PATH: '/nothing/here', HOME: '/none' },
    probe: (candidate) => {
      probes.push(candidate)
      if (candidate === '/bin/node') return parseNodeVersion('v24.22.3')
      if (candidate === '/usr/bin/node') return parseNodeVersion('v22.12.0')
      return null
    },
  })
  assert.equal(chosen, '/bin/node')
  assert.ok(probes.includes('/usr/bin/node'))
})

test('resolveNodeRuntime：非 bun 宿主优先用自己的可执行文件', () => {
  const chosen = resolveNodeRuntime({
    platform: 'linux', bun: false, execPath: '/opt/node/bin/node', env: { PATH: '' },
    probe: (c) => c === '/opt/node/bin/node' ? parseNodeVersion('v24.1.0') : null,
  })
  assert.equal(chosen, '/opt/node/bin/node')
})

test('resolveNodeRuntime：一个都找不到时报错，并说清查过哪里', () => {
  assert.throws(() => resolveNodeRuntime({
    platform: 'linux', bun: true, env: { PATH: '/none', HOME: '/none' }, probe: () => null,
  }), (error) => {
    assert.ok(error instanceof CozeError)
    assert.match(error.message, /Node\.js 22\.13/)
    assert.match(error.message, /MAGPIE_COZE_NODE/)
    assert.match(error.message, /PATH/)
    return true
  })
})

test('resolveNodeRuntime：版本过低时把版本说出来', () => {
  assert.throws(() => resolveNodeRuntime({
    platform: 'linux', bun: true, env: { PATH: '/a', HOME: '/none' },
    probe: (c) => c.endsWith('/node') ? parseNodeVersion('v20.0.0') : null,
  }), /版本过低/)
})
