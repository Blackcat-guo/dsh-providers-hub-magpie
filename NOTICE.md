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
