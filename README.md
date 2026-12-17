# dsh-providers-hub · Magpie 二创（手机浏览器登录版）

[dsh-providers-hub](https://github.com/iJetLi/dsh-providers-hub)（作者 JetLi，MIT）是
DeepSeek Harness 的渠道聚合插件。本仓库是它的 **Magpie 适配版本**，不是上游官方发布。

Magpie 是 Android 上的 AI 网关（yetone/magpie），只认 **OpenCode provider 插件**。
上游是 Cordis/DSH bundle，直接装进 Magpie 会失败（`self.ctx.reflect.provide` 不存在），
所以这里按 Magpie 的插件契约重写。

## 这一版改了什么

上游的「浏览器登录」默认电脑端：`open` / `xdg-open` 拉起桌面浏览器、回调落在电脑上。
**Magpie 跑在手机上**，这一版把它改成手机可用：

- 授权页由 Magpie 用系统 Intent 打开，默认浏览器是**手机 Firefox** 即可；
- 回调是插件自己在手机本机起的**回环 URL**（`http://localhost:<随机端口>/oauth-callback`），
  浏览器授权完跳回来，插件当场接住 `code`，不需要电脑、不写死端口；
- 浏览器回不来时，把地址栏整条地址粘回 Magpie 也能完成 —— Magpie 会把这条地址
  转发到插件的回环端口，走同一条回调路径；
- 同时监听 `127.0.0.1` 与 `::1`：手机浏览器常把 `localhost` 解析成 IPv6。

## 支持的渠道

| 渠道 | 供应商 id | 协议 | 登录 |
| --- | --- | --- | --- |
| Gemini Code Assist | `dsh-gemini` | `@ai-sdk/google`（Code Assist） | **Google OAuth 回环回调（手机 Firefox）** |
| Today | `dsh-today` | OpenAI 兼容（插件翻译） | 手机号 + 短信验证码；浏览器会话 Cookie |
| 魔搭 ModelScope（国内站） | `dsh-modelscope` | OpenAI 兼容 | 粘贴 API Key |
| 魔搭 ModelScope（国际站） | `dsh-modelscope-intl` | OpenAI 兼容 | 粘贴 API Key |
| 七牛云 AI | `dsh-qiniu` | OpenAI 兼容 | 粘贴 API Key |
| 百智云 BaiZhiCloud | `dsh-baizhi` | Anthropic | 粘贴 API Key |

### Gemini Code Assist 的登录流程

1. Magpie 供应商设置里点「Gemini 浏览器登录（手机 Firefox）」；
2. Magpie 打开 Google 授权页（默认浏览器是 Firefox 就会在 Firefox 里打开）；
3. 选账号、允许访问；
4. Google 跳回 `http://localhost:<端口>/oauth-callback`，页面显示「登录完成」；
5. Magpie 收到账号，模型列表出现 `Gemini 3.8 Flash`。

授权地址里的 `redirect_uri` 是**每次随机的回环端口**（RFC 8252 原生应用回环重定向），
`state` 每次随机且回调必须匹配。不写死端口是为了不撞端口、也不要求用户改配置。

### Today 的登录流程

Today 官方没有 OAuth 回调，所以有两路：

- **手机验证码**（推荐）：填 11 位手机号 → 收短信 → 填验证码；
- **浏览器会话**：在 Firefox 里登录 todayai.cn，把会话 Cookie（`session=…` 那一项，
  整段 Cookie 粘进来也认）粘回 Magpie。

拿到 session token 后，插件每次请求前用它现换 115 秒 JWT，过期自动换新。

> Today 上游没有工具调用、没有 token 流式：模型如实声明 `tool_call: false`，
> 流式是把全文切片成 SSE 块，和 today-proxy 的表现一致。

## 安装

在 Magpie App 里：设置 → 插件 → 添加，填本仓库地址（或本机目录路径）。

命令行：

```sh
magpie plugin add /path/to/dsh-providers-hub-magpie
magpie plugin                     # 看装了哪些、登录了没
magpie plugin login dsh-gemini    # 打印授权链接（--no-open 不打开浏览器）
```

装好后：添加供应商 → 从插件 → 选上面任意一个渠道。

## 设计

- **一个渠道一个供应商**：Magpie 的故障转移、单渠道开关都是 provider 粒度。
- **回环回调引擎**（`src/loopback.mjs`）：动态端口、`state` 校验、超时、
  宿主取消（abort）、完成页、粘贴地址兜底。手机 Firefox 能直接访问。
- **Key 渠道是声明式的**（`src/channel.mjs` + `src/catalog.mjs`）：差异全在数据里，
  远端 `/models` 拉不到就用离线快照；没有实测证据的上下文窗口写 0，不编数字。
- **不写宿主文件**：凭据只经过 `getAuth()`，不落自己的旁路文件。
- **零第三方依赖**：只用 `fetch` 与 `node:http`（回调监听）。

## 测试

```sh
node --test tests/*.test.mjs
```

覆盖：入口导出集合、回调服务器（完成 / state 不匹配 / 超时 / 取消 / 404）、
粘贴地址解析、Gemini 授权 URL 与令牌交换、Cloud Code 信封与 SSE 解包、
项目号探测与回落、未登录与上游报错的转译、Today 短信与 Cookie 登录、
消息折叠与流式切片。

## 目录

```text
index.mjs            插件入口（每个函数导出 = 一个供应商）
src/loopback.mjs     回环回调服务器（手机浏览器登录用）
src/gemini.mjs       Gemini Code Assist：OAuth 回调 + Cloud Code 信封
src/today.mjs        Today：短信登录 / 会话 Cookie + 私有协议翻译
src/channel.mjs      Key 渠道 → 插件函数的工厂
src/catalog.mjs      目录抓取、归一、快照合并
src/modelscope.mjs   魔搭（国内 / 国际）
src/qiniu.mjs        七牛云 AI
src/baizhi.mjs       百智云（Anthropic 协议）
tests/               契约测试
NOTICE.md            与上游、参考实现的关系
```

## 已知限制

- Gemini 的模型表只声明 `gemini-3.8-flash` 一个模型（上游实测：裸名 404，必须带档位
  后缀；`lite` 恒 404）。档位由提问强度决定，默认 `medium`。
- Gemini 的配额卡（`retrieveUserQuotaSummary`）还没接，额度区显示空。
- Today 的图片输入、工具调用都没有（上游不支持）。
- 浏览器登录回调只在本机可用；把 Magpie 部署在容器/远程时，用「粘贴回调地址」兜底。

## 许可

MIT。渠道协议事实来自上游
[dsh-providers-hub](https://github.com/iJetLi/dsh-providers-hub)，Today 协议移植自
[magpie-today-plugin](https://github.com/wabxn514/magpie-today-plugin)，见 `NOTICE.md`。
