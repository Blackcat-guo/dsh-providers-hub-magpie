// 魔搭 ModelScope —— 国内站（modelscope.cn）。
//
// 协议事实来自 dsh-providers-hub 的 src/modelscope-product.ts：
//   · 标准 OpenAI 兼容，Bearer 鉴权，没有私有信封；
//   · 凭据是控制台手工生成的 API Key（`ms-…`），**没有 OAuth、也没有续期位置**；
//     所以这里只需要一个粘贴框，手机上点一下就能用，不需要浏览器。
//
// ⚠️ 魔搭的 /models 只下发 id 等少数字段，没有窗口 ⇒ 窗口靠下面的快照补；
//    快照里的数字都带出处（上游仓库的实测值），拉不到远端时它们就是可选清单。

export const MODELSCOPE_SNAPSHOT = {
  "deepseek-ai/DeepSeek-V4.1-Flash-1017": { name: "DeepSeek-V4.1-Flash (魔搭)", context: 1048576, image: true, reasoning: true },
  "deepseek-ai/DeepSeek-V4-Pro": { name: "DeepSeek-V4-Pro (魔搭)", context: 1048576 },
  "deepseek-ai/DeepSeek-V4-Flash-0731": { name: "DeepSeek-V4-Flash-0731 (魔搭)", context: 1048576 },
  "deepseek-ai/DeepSeek-V4-Pro-0813": { name: "DeepSeek-V4-Pro-0813 (魔搭)", context: 1048576 },
  "ZhipuAI/GLM-5.2": { name: "GLM-5.2 (魔搭)", context: 1048576 },
  "ZhipuAI/GLM-4.7-Flash": { name: "GLM-4.7-Flash (魔搭)", context: 1048576 },
  "MiniMax/MiniMax-M3": { name: "MiniMax-M3 (魔搭)", context: 1000000 },
  "MiniMax/MiniMax-M1-80k": { name: "MiniMax-M1-80k (魔搭)", context: 512000 },
  "Qwen/Qwen3.8-Flash-Next": { name: "Qwen3.8-Flash-Next (魔搭)", context: 1048576 },
  "Qwen/Qwen3.8-27B": { name: "Qwen3.8-27B (魔搭)", context: 1048576 },
  "Qwen/Qwen3.5-27B": { name: "Qwen3.5-27B (魔搭)", context: 1048576 },
  "Qwen/Qwen3.5-35B-A3B": { name: "Qwen3.5-35B-A3B (魔搭)", context: 1048576 },
  "Qwen/Qwen3.5-122B-A10B": { name: "Qwen3.5-122B-A10B (魔搭)", context: 1048576 },
  "Qwen/Qwen3.5-397B-A17B": { name: "Qwen3.5-397B-A17B (魔搭)", context: 1048576 },
  "OpenGVLab/InternVL3_5-241B-A28B": { name: "InternVL3.5-241B-A28B (魔搭)", context: 1048576 },
  "stepfun-ai/Step-3.7-Flash": { name: "Step-3.7-Flash (魔搭)", context: 512000 },
  "nex-agi/Nex-N2.5-Pro": { name: "Nex-N2.5-Pro (魔搭)", context: 512000 },
}

/** 国内站渠道声明。 */
export const modelscopeChannel = {
  id: "dsh-modelscope",
  name: "魔搭 ModelScope",
  base: "https://api-inference.modelscope.cn/v1",
  npm: "@ai-sdk/openai-compatible",
  authStyle: "bearer",
  keyLabel: "魔搭 API Key",
  keyPlaceholder: "ms-…",
  snapshot: MODELSCOPE_SNAPSHOT,
}

/** 国际站：同一套协议，域名与服务条款不同，账号不互通，所以是独立供应商。 */
export const modelscopeIntlChannel = {
  ...modelscopeChannel,
  id: "dsh-modelscope-intl",
  name: "魔搭 ModelScope (国际站)",
  base: "https://api-inference.modelscope.ai/v1",
}
