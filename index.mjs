// Magpie / OpenCode 插件入口 —— dsh-providers-hub 的 Magpie 二创。
//
// 原项目：https://github.com/iJetLi/dsh-providers-hub（MIT，作者 JetLi）
// 本包是**独立实现**的 Magpie 适配：上游是 Cordis/DSH bundle（依赖
// `@deepseek-ai/cordis` 的 Service / reflect），Magpie 的插件 ctx 没有这套，
// 直接装上游只会得到 `undefined is not an object (evaluating 'self.ctx.reflect.provide')`。
//
// ## 入口铁律
//
// ⚠️ 这个文件里**每个函数导出都是一个供应商**（Magpie 对每个导出各调一次）。
//    工厂和工具函数不要从这里导出，放 `src/`，否则宿主会把它们也当成插件。
//
// ## 交付范围（v0.1）
//
// 先只做**三家「粘贴 API Key 就能用」的渠道**：魔搭（国内 / 国际）、七牛云 AI、
// 百智云。选它们的理由不是「好写」，而是手机上的实际可用性：
//   · 三家都没有 OAuth 跳转、没有设备码轮询、没有桌面 Chromium；
//   · 凭据长期有效，不存在「睡一觉起来登录过期，还得找台电脑重新授权」；
//   · 协议是标准 OpenAI / Anthropic，中间没有私有信封要逆。
//
// 需要浏览器登录的渠道（codearts、loomy、qoder …）留到后续版本：它们要按
// Magpie 的 `authorize()/callback()` 双向契约重做登录态，不是搬一个 base URL 的事。

import { makeChannelPlugin } from "./src/channel.mjs"
import { modelscopeChannel, modelscopeIntlChannel } from "./src/modelscope.mjs"
import { qiniuChannel } from "./src/qiniu.mjs"
import { baizhiChannel } from "./src/baizhi.mjs"

/** 魔搭 ModelScope（国内站）。 */
export const DshModelscopePlugin = makeChannelPlugin(modelscopeChannel)

/** 魔搭 ModelScope（国际站）。 */
export const DshModelscopeIntlPlugin = makeChannelPlugin(modelscopeIntlChannel)

/** 七牛云 AI。 */
export const DshQiniuPlugin = makeChannelPlugin(qiniuChannel)

/** 百智云（Anthropic 协议）。 */
export const DshBaizhiPlugin = makeChannelPlugin(baizhiChannel)
