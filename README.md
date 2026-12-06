# dsh-providers-hub · Magpie 二创（手机优先）

[dsh-providers-hub](https://github.com/iJetLi/dsh-providers-hub)（作者 JetLi，MIT）是
DeepSeek Harness 的渠道聚合插件。本仓库是它的 **Magpie 适配版本**，不是上游官方发布。

Magpie 是 Android 上的 AI 网关（yetone/magpie）。它只认两类插件：**OpenCode provider 插件**
和 **pi 包**。上游是 Cordis/DSH bundle —— 直接装进 Magpie 会失败：

```text
TypeError: undefined is not an object (evaluating 'self.ctx.reflect.provide')
  at new Service (cordis/lib/index.js:1854)
  at new CodeArtsAuth (lib/service.js:117)
  at apply (lib/index.js:1202)
```

原因是它的每个渠道服务都 `extends Service`，而 Magpie 的插件 ctx 没有 Cordis 的
reflect / 服务注册体系。改 `lib/` 修不好这件事，所以这个仓库按 Magpie 的插件契约重写。

## 交付范围（v0.1）

只做**「粘贴一个 API Key 就能用」**的渠道 —— 这是手机上最实际的一档：

| 渠道 | 供应商 id | 协议 | 凭据 |
| --- | --- | --- | --- |
| 魔搭 ModelScope（国内站） | `dsh-modelscope` | OpenAI 兼容 | 控制台生成的 `ms-…` |
| 魔搭 ModelScope（国际站） | `dsh-modelscope-intl` | OpenAI 兼容 | 同上，账号不互通 |
| 七牛云 AI | `dsh-qiniu` | OpenAI 兼容 | 控制台生成的 `sk-…` |
| 百智云 BaiZhiCloud | `dsh-baizhi` | **Anthropic** | 控制台生成的 `sk-…` |

这四家都没有 OAuth 跳转、没有设备码轮询、没有桌面 Chromium，凭据长期有效 ——
不需要为了登录去找一台电脑。这是相对上游「内置窗口登录 / 浏览器授权」的实际差别。

不在 v0.1 的渠道（codearts、loomy、qoder、kiro …）需要浏览器登录态，要在 Magpie 的
`authorize()/callback()` 双向契约上重做，不是搬一个 base URL 的事，属于后续版本。

## 安装

```sh
magpie plugin add /path/to/dsh-providers-hub-magpie    # 本机目录
magpie plugin login dsh-qiniu                          # 填 Key
magpie plugin                                          # 看装了哪些、登录了没
```

在 App 里则是 设置 → 插件 → 添加（填本仓库地址），装好后
添加供应商 → 从插件 → 选 `魔搭 ModelScope` / `七牛云 AI` / `百智云`，粘贴 Key 即可。

## 设计

- **一个渠道一个供应商**：Magpie 的故障转移、单渠道开关都是 provider 粒度；
  聚合形态下这两件事都做不到（上游 v0.3.x 踩过，v0.4.0 才拆开）。
- **声明式渠道 + 一个薄工厂**（`src/channel.mjs`）：渠道差异全在数据里
  （base URL、鉴权头、模型快照），插件骨架只写一遍。
- **目录远端优先、快照兜底**（`src/catalog.mjs`）：上游 `/models` 拉不到
  （切网、飞行模式）不影响供应商加载；远端缺的上下文窗口由快照补，
  **没有实测证据的窗口写 0，不编数字**。
- **零依赖**：只用 `fetch`，不 import `node:child_process` / `node:http`，
  没有浏览器与文件系统副作用 —— Magpie 跑在 Bun 里、跑在手机上。
- **不写宿主文件**：凭据只经过 `getAuth()`，不落任何自己的旁路文件。

## 测试

```sh
node --test tests/*.test.mjs
```

覆盖：入口导出集合、无凭据时的可读报错、`config` 不覆盖用户已改字段、
loader 交出的 baseURL/apiKey、远端目录优先与快照补窗口、离线回落、
百智云的 `x-api-key` + `anthropic-version` 约定。

## 目录

```text
index.mjs            插件入口（每个函数导出 = 一个供应商）
src/channel.mjs      渠道 → 插件函数的工厂
src/catalog.mjs      目录抓取、归一、快照合并
src/modelscope.mjs   魔搭（国内 / 国际）
src/qiniu.mjs        七牛云 AI
src/baizhi.mjs       百智云（Anthropic 协议）
tests/               契约测试
NOTICE.md            与上游的关系、哪些是新写的
```

## 许可

MIT。渠道协议事实（base URL、鉴权头、模型窗口）来自上游
[dsh-providers-hub](https://github.com/iJetLi/dsh-providers-hub)，见 `NOTICE.md`。
