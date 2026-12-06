# NOTICE

本包是 **dsh-providers-hub** 的 Magpie（yetone/magpie，Android 上的 AI 网关）适配版本，
属于二创 / 派生实现，不是上游官方发布。

- 上游：https://github.com/iJetLi/dsh-providers-hub ，作者 JetLi，MIT。
  本包的渠道协议事实（base URL、鉴权头、模型窗口、错误分类）来自该仓库的
  `src/*-product.ts` / `src/*-adapter.ts` 与其文档。
- 本包新写：Magpie/OpenCode 插件入口（`index.mjs`）、渠道抽象
  （`src/channel.mjs`）、目录抓取与降级（`src/catalog.mjs`），以及三条渠道的
  声明式描述（`src/modelscope.mjs`、`src/qiniu.mjs`、`src/baizhi.mjs`）。
- 未复用上游代码：上游是 Cordis/DSH bundle（依赖 `@deepseek-ai/cordis` 的
  Service/reflect 体系），Magpie 的插件 ctx 没有这套，因此本包按 Magpie 的
  OpenCode 插件契约重写，不 import 上游任何模块。
