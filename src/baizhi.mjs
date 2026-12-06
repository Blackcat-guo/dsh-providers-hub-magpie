// 百智云 BaiZhiCloud —— **Anthropic 协议**（不是 OpenAI 兼容）。
//
// 协议事实来自 dsh-providers-hub 的 src/baizhi-product.ts：
//   · 端点 `https://ai-models.app.baizhi.cloud/api/anthropic/v1/messages`；
//   · 头 `x-api-key` + `anthropic-version: 2023-06-01`，返回标准 Anthropic SSE；
//   · 服务级上下文硬上限 1,048,576（400 原文这么写），单次输出上限 100,000，
//     但 qwen 三兄弟只吃 65,536、qwen-flash 只吃 32,768 —— 超了就是 400。
//
// ⚠️ 凭据只填 Key 的账号「能发消息、看不到积分」；积分要网页登录态 cookie，
//    那是桌面端的活。手机上这份适配只做「能聊天」，不假装能查额度。

export const BAIZHI_SNAPSHOT = {
  "deepseek-v4-pro": { name: "DeepSeek-V4-Pro", context: 1048576, output: 100000, reasoning: true },
  "deepseek-v4-flash": { name: "DeepSeek-V4-Flash", context: 1048576, output: 100000, reasoning: true },
  "deepseek-v4-flash-vision-exp": { name: "DeepSeek-V4-Flash-Vision", context: 1048576, output: 100000, image: true },
  "deepseek-flash": { name: "DeepSeek-Flash", context: 1048576, output: 100000 },
  "minimax-m3.1-flash": { name: "MiniMax-M3.1-Flash", output: 100000 },
  "minimax-m2.7": { name: "MiniMax-M2.7", output: 100000, image: true },
  "minimax-m2.5": { name: "MiniMax-M2.5", output: 100000 },
  "glm-5.1": { name: "GLM-5.1", output: 100000, image: true },
  "glm-5": { name: "GLM-5", output: 100000 },
  "glm-4.7": { name: "GLM-4.7", output: 100000 },
  "kimi-k2.6": { name: "Kimi-K2.6", output: 100000, image: true },
  "kimi-k2.5": { name: "Kimi-K2.5", output: 100000 },
  "qwen3.6-plus": { name: "Qwen3.6-Plus", output: 65536 },
  "qwen3.5-plus": { name: "Qwen3.5-Plus", output: 65536, image: true },
  "qwen3.5-flash": { name: "Qwen3.5-Flash", output: 65536 },
  "qwen-flash": { name: "Qwen-Flash", output: 32768 },
}

/** 渠道声明。 */
export const baizhiChannel = {
  id: "dsh-baizhi",
  name: "百智云",
  base: "https://ai-models.app.baizhi.cloud/api/anthropic",
  npm: "@ai-sdk/anthropic",
  authStyle: "x-api-key",
  version: "2023-06-01",
  // Anthropic 协议的目录不在 base 根下，而是 base + /v1/models；
  // 不写死会请求成 /api/anthropic/models（404 → 静默回落到快照）。
  catalogUrl: "https://ai-models.app.baizhi.cloud/api/anthropic/v1/models",
  keyLabel: "百智云 API Key",
  keyPlaceholder: "sk-…",
  snapshot: BAIZHI_SNAPSHOT,
}
