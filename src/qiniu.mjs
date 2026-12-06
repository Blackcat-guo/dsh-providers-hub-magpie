// 七牛云 AI（MaaS）—— 标准 OpenAI 兼容，Bearer 鉴权。
//
// 协议事实来自 dsh-providers-hub 的 src/qiniu-product.ts：
//   · base `https://api.qnaigc.com/v1`，/models 直连可取，每条带 context_length；
//   · 凭据是控制台生成的 `sk-…`，没有 OAuth，也没有续期 —— 手机上粘贴即用。
//
// ⚠️ 快照只表示「远端拉不到时能选什么」；远端一旦拉到就整个以远端为准。
//    图片能力全表不声明：七牛云侧没做过读图实测，谎报 true 会让模型对图片
//    幻觉出答案（HTTP 200、不报错），比报错更糟。

export const QINIU_SNAPSHOT = {
  "qwen/qwen3.8-max": { name: "Qwen3.8-Max", context: 1000000 },
  "qwen/qwen3.7-max": { name: "Qwen3.7-Max", context: 1000000 },
  "qwen/qwen3.7-plus": { name: "Qwen3.7-Plus", context: 1000000 },
  "qwen/qwen3.8-flash-next": { name: "Qwen3.8-Flash-Next", context: 1000000 },
  "qwen3-coder-480b-a35b-instruct": { name: "Qwen3-Coder-480B-A35B", context: 262000 },
  "qwen3-235b-a22b-thinking-2507": { name: "Qwen3-235B-A22B-Thinking", context: 262144 },
  "qwen3-235b-a22b-instruct-2507": { name: "Qwen3-235B-A22B-Instruct", context: 262144 },
  "z-ai/glm-5.3": { name: "GLM-5.3", context: 1000000 },
  "z-ai/glm-5.1": { name: "GLM-5.1", context: 200000 },
  "z-ai/glm-4.7": { name: "GLM-4.7", context: 200000 },
  "moonshotai/kimi-k3": { name: "Kimi-K3", context: 1048576 },
  "moonshotai/kimi-k3.1-pro": { name: "Kimi-K3.1-Pro", context: 1048576 },
  "moonshotai/kimi-k2.7-code": { name: "Kimi-K2.7-Code", context: 262144 },
  "deepseek/deepseek-v4.1-flash": { name: "DeepSeek-V4.1-Flash", context: 1000000 },
  "deepseek/deepseek-v4-pro-0813": { name: "DeepSeek-V4-Pro-0813", context: 1000000 },
  "deepseek/deepseek-v4-flash-vision-exp": { name: "DeepSeek-V4-Flash-Vision", context: 1000000, image: true },
  "minimax/minimax-m3": { name: "MiniMax-M3", context: 1000000 },
  "bytedance/doubao-seed-2-1-pro": { name: "Doubao-Seed-2.1-Pro", context: 256000 },
  "xiaomi/mimo-v2.6-pro": { name: "MiMo-V2.6-Pro", context: 1000000 },
  "tencent/hy4-preview": { name: "Hunyuan-4-Preview", context: 1000000 },
}

/** 渠道声明。 */
export const qiniuChannel = {
  id: "dsh-qiniu",
  name: "七牛云 AI",
  base: "https://api.qnaigc.com/v1",
  npm: "@ai-sdk/openai-compatible",
  authStyle: "bearer",
  keyLabel: "七牛云 API Key",
  keyPlaceholder: "sk-…",
  snapshot: QINIU_SNAPSHOT,
}
