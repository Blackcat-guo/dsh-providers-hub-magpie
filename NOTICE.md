# NOTICE

本包是 **dsh-providers-hub** 的 Magpie（yetone/magpie，Android 上的 AI 网关）适配版本，
属于二创 / 派生实现，不是上游官方发布。

- 上游：https://github.com/iJetLi/dsh-providers-hub ，作者 JetLi，MIT。
  本包的渠道协议事实（base URL、鉴权头、模型窗口、错误分类）来自该仓库的
  `src/*-product.ts` / `src/*-adapter.ts` 与其文档。
- 本包新写：Magpie/OpenCode 插件入口（`index.mjs`）、渠道抽象
  （`src/channel.mjs`）、目录抓取与降级（`src/catalog.mjs`），以及三条渠道的
  声明式描述（`src/modelscope.mjs`、`src/qiniu.mjs`、`src/baizhi.mjs`）。
- 登录协议参考：https://github.com/wabxn514/magpie-today-plugin ，作者 wabxn514，MIT。
  `src/today.mjs` 的短信登录、私有接口客户端与消息翻译移植自该仓库的 `index.mjs`
  （Today 客户端、prompt 折叠、SSE 切片、额度读取），并按本仓库的渠道命名调整。
- 新增实现：`src/loopback.mjs`（手机回环回调服务器）与 `src/gemini.mjs`
  （Gemini Code Assist 的 OAuth 回调、令牌续期、Cloud Code 信封与 SSE 解包）。
- 未复用上游代码：上游是 Cordis/DSH bundle（依赖 `@deepseek-ai/cordis` 的
  Service/reflect 体系），Magpie 的插件 ctx 没有这套，因此本包按 Magpie 的
  OpenCode 插件契约重写，不 import 上游任何模块。

## 社区渠道（v0.3.0 起）

`src/hub/` 下的渠道协议实现、`vendor/coze-cli/` 的调用方式与 `src/hub/icons.mjs`
的厂商图标表改编自：

- https://github.com/Gyl1219/magpie-providers-hub ，MIT，Copyright (c) 2026
  DSH Providers Hub contributors。原文见 `LICENSE.mit-reference`。
- 改编范围：保留其渠道协议（端点、鉴权、模型目录、凭证续期）与图标；本仓库改动：
  - `src/hub/providers.mjs`：按渠道懒加载，入口不解析协议模块；
  - 关闭参考实现的快照写盘（`notify:false`）；
  - 入口 `index.mjs` 只导出供应商函数，自有 6 渠道与社区 15 渠道并存。
- `vendor/coze-cli/`：字节跳动 Coze CLI，MIT，随包分发以便设备码登录。

## 超级麦吉验证码登录（v0.4.0）

`src/hub/magicrew-code-login.mjs`（手机号短信验证码登录，纯 HTTP）改编自：

- https://github.com/MYCF711/magpie-magicrew-auth ，MIT，Copyright (c) 2026 MYCF711。
  协议与实现来源：该仓库的 `src/captcha.mjs`（旋转验证码、keewood cookie 罐、
  发码与换登录态）与 `src/headless.mjs`（组织码探测、建首个组织）。
- 改编范围：裁成手机号一条链路，去掉识图模型与邮箱；组织码选择交给调用方校验。
