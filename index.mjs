// Magpie / OpenCode 插件入口 —— dsh-providers-hub 的 Magpie 二创（手机优先）。
//
// 原项目：https://github.com/iJetLi/dsh-providers-hub（MIT，作者 JetLi）
// 登录参考：https://github.com/wabxn514/magpie-today-plugin（MIT）的 Today 协议；
// Gemini 协议来自 dsh-providers-hub 的 src/gemini*.ts。
//
// 这一版的重点是**手机端登录**：上游是 Cordis/DSH bundle，浏览器登录默认电脑端
// （`open` / `xdg-open` / 固定端口）。Magpie 跑在手机上，所以这里的浏览器登录
// 改成「系统浏览器打开 + 本机回环回调 URL」：手机 Firefox 完成授权后跳回
// `http://localhost:<随机端口>/…`，插件自己在手机上接住 code，不依赖电脑。
//
// ## 入口铁律
//
// ⚠️ 这个文件里**每个函数导出都是一个供应商**（Magpie 对每个导出各调一次）。
//    工厂和工具函数不要从这里导出，放 `src/`，否则宿主会把它们也当成插件。
//
// ## 渠道
//
//   · dsh-gemini     Gemini Code Assist —— Google OAuth 回环回调（手机 Firefox）
//   · dsh-today      Today —— 手机号短信登录 / 浏览器会话 Cookie
//   · dsh-modelscope 魔搭 ModelScope（国内站）—— API Key
//   · dsh-modelscope-intl 魔搭国际站 —— API Key
//   · dsh-qiniu      七牛云 AI —— API Key
//   · dsh-baizhi     百智云（Anthropic 协议）—— API Key

import { makeChannelPlugin } from "./src/channel.mjs"
import { modelscopeChannel, modelscopeIntlChannel } from "./src/modelscope.mjs"
import { qiniuChannel } from "./src/qiniu.mjs"
import { baizhiChannel } from "./src/baizhi.mjs"
import { DshGeminiPlugin } from "./src/gemini.mjs"
import { DshTodayPlugin } from "./src/today.mjs"

/** Gemini Code Assist —— Google 账号，浏览器登录走手机回环回调。 */
export { DshGeminiPlugin }

/** Today —— 短信登录为主，浏览器会话 Cookie 为辅。 */
export { DshTodayPlugin }

/** 魔搭 ModelScope（国内站）。 */
export const DshModelscopePlugin = makeChannelPlugin(modelscopeChannel)

/** 魔搭 ModelScope（国际站）。 */
export const DshModelscopeIntlPlugin = makeChannelPlugin(modelscopeIntlChannel)

/** 七牛云 AI。 */
export const DshQiniuPlugin = makeChannelPlugin(qiniuChannel)

/** 百智云（Anthropic 协议）。 */
export const DshBaizhiPlugin = makeChannelPlugin(baizhiChannel)
