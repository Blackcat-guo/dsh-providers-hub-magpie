// Magpie / OpenCode 插件入口 —— dsh-providers-hub 的 Magpie 二创（手机优先）。
//
// 原项目：https://github.com/iJetLi/dsh-providers-hub（MIT，作者 JetLi）
// 社区渠道：https://github.com/Gyl1219/magpie-providers-hub（MIT）的渠道协议实现，
//           适配进本插件，版权与许可见 NOTICE.md 与 LICENSE.mit-reference。
// 登录参考：https://github.com/wabxn514/magpie-today-plugin（MIT）的 Today 协议；
// Gemini 协议来自 dsh-providers-hub 的 src/gemini*.ts。
//
// 这一版的重点是**手机端登录**：上游是 Cordis/DSH bundle，浏览器登录默认电脑端
// （`open` / `xdg-open` / 固定端口）。Magpie 跑在手机上，所以这里的浏览器登录
// 改成「系统浏览器打开 + 本机回环回调 URL」：手机 Firefox 完成授权后跳回
// `http://localhost:<随机端口>/…`，插件自己在手机上接住 code，不依赖电脑。
// 需要电脑浏览器或桌面 Chromium 的渠道会退化为「在手机 Firefox 登录后粘贴
// Cookie / token / 回调地址」，具体见 README 的登录方式表。
//
// ## 入口铁律
//
// ⚠️ 这个文件里**每个函数导出都是一个供应商**（Magpie 对每个导出各调一次）。
//    工厂和工具函数不要从这里导出，放 `src/`，否则宿主会把它们也当成插件。
//
// ## 供应商
//
//   · dsh-gemini          Gemini Code Assist —— Google OAuth 回环回调（手机 Firefox）
//   · dsh-today           Today —— 手机号短信登录 / 浏览器会话 Cookie
//   · dsh-today-intl      Today 国际版 —— 浏览器 Cookie（社区渠道）
//   · dsh-modelscope      魔搭 ModelScope（国内站）—— API Key
//   · dsh-modelscope-intl 魔搭国际站 —— API Key
//   · dsh-qiniu           七牛云 AI —— API Key
//   · dsh-baizhi          百智云（Anthropic 协议）—— API Key
//   · hub-astudio         AStudio（讯飞）
//   · hub-accio           Accio（阿里）
//   · hub-lobsterai       LobsterAI（有道龙虾）
//   · hub-magicrew        超级麦吉（国内）
//   · hub-magicrew-intl   超级麦吉（国际）
//   · hub-autoclaw        AutoClaw（国际）
//   · hub-autoclaw-cn     AutoClaw（国内）
//   · hub-loomy           Loomy（讯飞）
//   · hub-monkeycode      MonkeyCode（国内）
//   · hub-monkeycode-intl MonkeyCode（国际）
//   · hub-qwenwork-intl   千问办公（国际）
//   · coze                扣子 Coze
//   · hub-bohr            玻尔·科学空间
//   · hub-marvis          腾讯 Marvis

import { makeChannelPlugin } from "./src/channel.mjs"
import { modelscopeChannel, modelscopeIntlChannel } from "./src/modelscope.mjs"
import { qiniuChannel } from "./src/qiniu.mjs"
import { baizhiChannel } from "./src/baizhi.mjs"
import { DshGeminiPlugin } from "./src/gemini.mjs"
import { DshTodayPlugin } from "./src/today.mjs"
import { HUB_CHANNELS, lazyHubPlugin } from "./src/hub/providers.mjs"
import { OWN_ICONS } from "./src/icons.mjs"

/** Gemini Code Assist —— Google 账号，浏览器登录走手机回环回调。 */
export { DshGeminiPlugin }

/** Today —— 短信登录为主，浏览器会话 Cookie 为辅。 */
export { DshTodayPlugin }

/** 魔搭 ModelScope（国内站）。 */
export const DshModelscopePlugin = makeChannelPlugin({ ...modelscopeChannel, icon: OWN_ICONS["dsh-modelscope"] })

/** 魔搭 ModelScope（国际站）。 */
export const DshModelscopeIntlPlugin = makeChannelPlugin({ ...modelscopeIntlChannel, icon: OWN_ICONS["dsh-modelscope-intl"] })

/** 七牛云 AI。 */
export const DshQiniuPlugin = makeChannelPlugin({ ...qiniuChannel, icon: OWN_ICONS["dsh-qiniu"] })

/** 百智云（Anthropic 协议）。 */
export const DshBaizhiPlugin = makeChannelPlugin({ ...baizhiChannel, icon: OWN_ICONS["dsh-baizhi"] })

// 社区渠道：全部懒加载，首次调用才解析对应的协议模块。
const [astudio, accio, lobsterai, magicrew, magicrewIntl, autoclaw, autoclawCn, loomy,
  monkeycode, monkeycodeIntl, qwenworkIntl, coze, bohr, marvis, todayIntl] = HUB_CHANNELS

/** AStudio（讯飞星火 / DeepSeek）。 */
export const HubAstudioPlugin = lazyHubPlugin(astudio.module, astudio.channel, astudio.label)

/** Accio（阿里）—— PKCE + 本机回环回调。 */
export const HubAccioPlugin = lazyHubPlugin(accio.module, accio.channel, accio.label)

/** LobsterAI（有道龙虾）。 */
export const HubLobsteraiPlugin = lazyHubPlugin(lobsterai.module, lobsterai.channel, lobsterai.label)

/** 超级麦吉 MagiCrew（国内）。 */
export const HubMagicrewPlugin = lazyHubPlugin(magicrew.module, magicrew.channel, magicrew.label)

/** MagiCrew（国际）。 */
export const HubMagicrewIntlPlugin = lazyHubPlugin(magicrewIntl.module, magicrewIntl.channel, magicrewIntl.label)

/** AutoClaw（国际）。 */
export const HubAutoclawPlugin = lazyHubPlugin(autoclaw.module, autoclaw.channel, autoclaw.label)

/** AutoClaw（国内）。 */
export const HubAutoclawCnPlugin = lazyHubPlugin(autoclawCn.module, autoclawCn.channel, autoclawCn.label)

/** Loomy（讯飞）。 */
export const HubLoomyPlugin = lazyHubPlugin(loomy.module, loomy.channel, loomy.label)

/** MonkeyCode（国内）。 */
export const HubMonkeycodePlugin = lazyHubPlugin(monkeycode.module, monkeycode.channel, monkeycode.label)

/** MonkeyCode（国际）。 */
export const HubMonkeycodeIntlPlugin = lazyHubPlugin(monkeycodeIntl.module, monkeycodeIntl.channel, monkeycodeIntl.label)

/** 千问办公（国际）。 */
export const HubQwenworkIntlPlugin = lazyHubPlugin(qwenworkIntl.module, qwenworkIntl.channel, qwenworkIntl.label)

/** 扣子 Coze —— 设备码登录。 */
export const HubCozePlugin = lazyHubPlugin(coze.module, coze.channel, coze.label)

/** 玻尔·科学空间。 */
export const HubBohrPlugin = lazyHubPlugin(bohr.module, bohr.channel, bohr.label)

/** 腾讯 Marvis。 */
export const HubMarvisPlugin = lazyHubPlugin(marvis.module, marvis.channel, marvis.label)

/** Today 国际版。 */
export const HubTodayIntlPlugin = lazyHubPlugin(todayIntl.module, todayIntl.channel, todayIntl.label)
