# Providers Hub（Magpie 二创 · 手机优先）

[dsh-providers-hub](https://github.com/iJetLi/dsh-providers-hub) 的 Magpie 适配版，
**21 个供应商**，每个供应商带厂商图标，浏览器登录走**本机回环回调**——手机 Firefox
完成授权后自动跳回，不依赖电脑、不用复制粘贴。

> 这是二创 / 派生实现，不是上游官方发布。渠道协议来源与版权见 [NOTICE.md](NOTICE.md)。

## 供应商一览

| 供应商 | provider id | 登录方式 | 手机可用 |
| --- | --- | --- | --- |
| Gemini Code Assist | `dsh-gemini` | Google OAuth，回环回调 | ✅ Firefox |
| Today（国内） | `dsh-today` | 手机验证码 / 粘贴会话 Cookie | ✅ |
| Today（国际） | `hub-today-intl` | 粘贴会话 Cookie | ✅ |
| 魔搭 ModelScope | `dsh-modelscope` | API Key | ✅ |
| 魔搭国际站 | `dsh-modelscope-intl` | API Key | ✅ |
| 七牛云 AI | `dsh-qiniu` | API Key | ✅ |
| 百智云 | `dsh-baizhi` | API Key（Anthropic 协议） | ✅ |
| AStudio（讯飞） | `hub-astudio` | 本机登录页 → 讯飞账号授权，回环回调 | ✅ Firefox |
| Accio（阿里） | `hub-accio` | PKCE + 回环回调（国内 / 国际两个入口） | ✅ Firefox |
| LobsterAI（有道龙虾） | `hub-lobsterai` | 门户 OAuth + 回环回调；可粘贴导入 | ✅ Firefox / 粘贴 |
| 超级麦吉 MagiCrew（国内） | `hub-magicrew` | 手机号短信验证码 / 密码；桌面 Chromium 一键浏览器登录 | ✅ Firefox |
| MagiCrew（国际） | `hub-magicrew-intl` | 手机号短信验证码 / 密码；桌面 Chromium 一键浏览器登录 | ✅ Firefox |
| AutoClaw（国际） | `hub-autoclaw` | 读取桌面端登录态，或粘贴凭据 | ✅ 粘贴 / ❌ 桌面导入 |
| AutoClaw（国内） | `hub-autoclaw-cn` | 手机号 + 短信验证码；桌面端导入；粘贴凭据 | ✅ Firefox |
| Loomy（讯飞） | `hub-loomy` | 本机登录页：微信扫码 / 手机短信 | ✅ Firefox |
| MonkeyCode（国内） | `hub-monkeycode` | 浏览器登录（桌面 Chromium 自动 / 手机 Firefox 回填书签）/ 账号密码 / 手动粘贴 | ✅ Firefox |
| MonkeyCode（国际） | `hub-monkeycode-intl` | 同上 | ✅ Firefox |
| 千问办公（国际） | `hub-qwenwork-intl` | OAuth 设备流，本机回环回调 | ✅ Firefox |
| 扣子 Coze | `coze` | 官方 CLI 设备码登录 | ✅ |
| 玻尔·科学空间 | `hub-bohr` | 隔离 Chromium 窗口 / 桌面端导入 / 粘贴 `cpa_` Key | ⚠️ 仅粘贴 Key |
| 腾讯 Marvis | `hub-marvis` | QQ / 微信授权：手机浏览器贴回调链接，或桌面隔离浏览器窗口 | ✅ Firefox / 贴链接 |

模型 id 形如 `hub-astudio/glm-5.3`、`dsh-gemini/gemini-2.5-pro`；每个供应商在
Magpie 里独立开关、独立额度、独立故障转移。

## 手机 Firefox 回调登录

1. Magpie 调起系统浏览器（把 **Firefox 设为默认浏览器**即可）；
2. 浏览器打开厂商授权页 / 本机登录页，完成账号登录；
3. 授权完成 302 回 `http://127.0.0.1:<随机端口>/callback…`，插件在**同一台手机**
   的 Magpie 进程里接住 code，立刻换 token 存进 Magpie 的账号槽；
4. 浏览器显示「登录成功，可以关闭此页」，Magpie 里点该供应商即可用。

要点：

- 回环服务器只监听 `127.0.0.1`，端口随机，登录结束即关；state / PKCE 校验不通过
  的回调一律拒收。
- Magpie 必须和浏览器在**同一台设备**上。Magpie 跑在另一台电脑或 Docker 里时，
  浏览器到不了容器内的 127.0.0.1，请改用该渠道提供的「粘贴凭据 / 粘贴回调地址」
  入口（LobsterAI、MonkeyCode、AutoClaw、Bohr 等有）。
- 超级麦吉在手机 Firefox 里走「手机号 + 短信验证码」：纯 HTTP 发码、换令牌，
  不依赖 Chromium；未注册的号会显示旋转验证码，拖正后即可发码。桌面有
  Chromium 时额外提供「一键浏览器登录」（CDP 读 localStorage）。
- 腾讯 Marvis 的 QQ / 微信授权在手机 Firefox 里打开后，把授权完成后的**回调链接**贴回
  本机登录页即可换取凭据（浏览器直连回调端口会被网络策略拦，贴回链接最稳）。
- AutoClaw 国内站在手机 Firefox 里走「手机号 + 短信验证码」，和官网同一接口；
  国际站暂不支持短信，用粘贴凭据。
- MonkeyCode 手机 Firefox 的「方式一：浏览器登录」= **回填书签**：官网会话 cookie 是
  HttpOnly（网页脚本读不到、插件也读不到 Firefox 的 cookie 罐）→ 在 Firefox 登录官网后
  点一次书签「回填 Magpie」：书签在官网**同源**里 `POST` 换 Key 接口拿 api_key +
  signing_secret，再跳 `http://127.0.0.1:4599/done`（国内站固定 4599，国际站 4600）交 Key。
  书签只设一次：书签代码里**不放 token**，点书签时先 `GET /handshake`（只认官网
  Origin）取当次登录 token。书签存法：Firefox 书签列表里编辑一个书签，网址粘
  「回填书签」代码（别粘进地址栏，会被去掉 `javascript:` 前缀）。
  另有「方式二：账号密码登录」（本地解 Cap 验证 → `POST /api/v1/users/password-login`
  → HttpOnly 会话 → 换网关 Key；官网只开 password/github/google/baizhi，后三种 10626 未启用）。
- 需要桌面 Chromium 的入口（Bohr 的隔离窗口、AutoClaw 桌面导入）在手机上
  会明确报错，不会卡住；请换用上表里的粘贴入口。

## 安装与更新

**安装（GitHub 源）**：Magpie → 插件 → 添加插件 → 填本仓库地址

```text
https://github.com/Blackcat-guo/dsh-providers-hub-magpie
```

**更新**：Magpie → 插件 → 本插件卡片 → **更新**（重新拉取仓库）。没有更新按钮的
版本，移除后按上面地址重装即可；账号与 Key 存在 Magpie 自己的账号槽里，重装不丢。
更新后确认版本为 **0.4.3**、供应商数量为 21。

**文件位置**：插件代码在 Magpie 的插件目录（通常 `~/.config/magpie/plugins/` 下对应
仓库的子目录），凭据由 Magpie 自己保管（`~/.config/magpie/`），本插件**不写任何
宿主文件**。

## 性能

- 入口 `index.mjs` 只加载自有 6 个渠道（约 25 ms）；15 个社区渠道是懒加载，
  第一次打开某个供应商才解析它的协议模块（首个约 45 ms，之后 0 ms）。
- 社区渠道共用的 `aggregate` / `icons`（126 KB 图标表）只在首次用到社区渠道时加载。
- 参考实现的快照写盘已关闭（`notify:false`），登录/刷新不再产生磁盘写入。
- 图标以 data URI 随 provider 返回，Magpie 列表直接显示厂商 logo。

## 已知边界

- 协议随厂商接口变化，登录失败时先看 Magpie 的插件日志；上游模型目录拉不到会回落到
  内置快照，不会让供应商变空。
- **AutoClaw 桌面导入**会读取本机 AutoClaw 客户端文件（`src/hub/autoclaw.mjs`）。
  手机上没有这些文件，读取直接失败；插件不会上传或外发文件内容。Magpie 的
  「读取凭据」提示指的就是这条只读路径，介意的话只用粘贴登录。
- 腾讯 Marvis 的新域名与 QQ / 微信 app id 仍待上游确认，登录可能失败。
- Coze 设备码登录依赖包内 `vendor/coze-cli`（字节跳动 MIT 二进制）。

## 开发

```bash
npm test          # 70 项：入口、渠道、Gemini/Today 登录、回环服务器、手机登录
```

```text
index.mjs               入口：每个函数导出 = 一个供应商
src/channel.mjs         自有渠道的声明式工厂
src/gemini.mjs          Gemini OAuth / Cloud Code
src/today.mjs           Today 短信 + Cookie
src/hub/providers.mjs   社区渠道懒加载注册表
src/hub/*               社区渠道协议实现（MIT，改编自 Gyl1219/magpie-providers-hub）
vendor/coze-cli         Coze 官方 CLI
```

## License

MIT。本仓库自有代码 © Blackcat-guo；社区渠道代码改编自
[Gyl1219/magpie-providers-hub](https://github.com/Gyl1219/magpie-providers-hub)（MIT），
原文见 `LICENSE.mit-reference` 与 `NOTICE.md`。
