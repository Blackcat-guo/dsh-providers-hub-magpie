// 社区渠道（MIT，改编自 Gyl1219/magpie-providers-hub）的懒加载注册表。
//
// 每个渠道只有被 Magpie 真正调用时才 import：`aggregate.mjs`、`icons.mjs` 与渠道
// 协议代码都不在插件入口的启动路径上。这样即使 Magpie 一次列出二十多个供应商，
// 单个渠道的解析开销也只发生在第一次打开它的时候。

/**
 * 把一个渠道模块包成 Magpie 插件函数。
 *
 * @param {string} specifier 相对本文件的渠道模块路径
 * @param {string} channelExport 渠道对象的具名导出
 * @param {string} label 出错时提示用的展示名
 */
export function lazyHubPlugin(specifier, channelExport, label) {
  /** 同一渠道的工厂只建一次，保住实例内的内存凭据缓存。 */
  let factory

  const build = async () => {
    const [{ makeHubPlugin }, mod] = await Promise.all([
      import('./aggregate.mjs'),
      import(specifier),
    ])
    const channel = mod[channelExport]
    if (!channel) throw new Error(`${label} 渠道加载失败：缺少导出 ${channelExport}`)
    const { OWN_ICONS } = await import('../icons.mjs')
    if (!channel.icon && OWN_ICONS[channel.id]) channel.icon = OWN_ICONS[channel.id]
    return makeHubPlugin(channel)
  }

  return async (input, options = {}) => {
    factory ??= build()
    const plugin = await factory
    // notify:false = 关闭参考实现的快照写盘（Magpie 宿主文件不该被插件改写）。
    return plugin(input, { ...options, notify: false })
  }
}

/** provider id → 渠道模块（顺序即 Magpie 里的展示顺序）。 */
export const HUB_CHANNELS = [
  { id: 'astudio', label: 'AStudio（讯飞）', module: './astudio.mjs', channel: 'astudioChannel' },
  { id: 'accio', label: 'Accio（阿里）', module: './accio.mjs', channel: 'accioChannel' },
  { id: 'lobsterai', label: 'LobsterAI（有道龙虾）', module: './lobsterai.mjs', channel: 'lobsteraiChannel' },
  { id: 'magicrew', label: '超级麦吉 MagiCrew（国内）', module: './magicrew.mjs', channel: 'magicrewChannel' },
  { id: 'magicrew-intl', label: 'MagiCrew（国际）', module: './magicrew.mjs', channel: 'magicrewIntlChannel' },
  { id: 'autoclaw', label: 'AutoClaw（国际）', module: './autoclaw.mjs', channel: 'autoclawChannel' },
  { id: 'autoclaw-cn', label: 'AutoClaw（国内）', module: './autoclaw.mjs', channel: 'autoclawCnChannel' },
  { id: 'loomy', label: 'Loomy（讯飞）', module: './loomy.mjs', channel: 'loomyChannel' },
  { id: 'monkeycode', label: 'MonkeyCode（国内）', module: './monkeycode.mjs', channel: 'monkeycodeChannel' },
  { id: 'monkeycode-intl', label: 'MonkeyCode（国际）', module: './monkeycode.mjs', channel: 'monkeycodeIntlChannel' },
  { id: 'qwenwork-intl', label: '千问办公（国际）', module: './qwenwork-intl.mjs', channel: 'qwenworkIntlChannel' },
  { id: 'coze', label: '扣子 Coze', module: './coze.mjs', channel: 'cozeChannel' },
  { id: 'bohr', label: '玻尔·科学空间', module: './bohr.mjs', channel: 'bohrChannel' },
  { id: 'marvis', label: '腾讯 Marvis', module: './marvis.mjs', channel: 'marvisChannel' },
  { id: 'today-intl', label: 'Today（国际版）', module: './today-intl.mjs', channel: 'todayIntlChannel' },
]
