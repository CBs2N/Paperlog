# 纸间 Paperlog

云端为主、端到端加密的跨端日记应用。Vue 3 单前端覆盖 Web、Tauri 2 桌面与 Android；Rust axum + SQLite 提供账号、版本化密文同步和对象存储。

## 许可

本项目基于 **GNU Affero General Public License v3.0（AGPL-3.0）** 发布，完整协议见 [LICENSE](LICENSE)。

AGPL 的第 13 条要求：若你通过网络向用户提供本软件的**修改版本**，必须向这些用户提供对应的修改版源码。闭源 SaaS 二次开发同样受此约束。

## 功能

- 注册、登录、持久会话与恢复码解锁
- 统一 JSON 文档上的 Markdown 实时预览和富文本编辑
- 自定义日记日期、前后一天快捷切换与“回到今天”
- 本地先存的离线写作、自动补传、WebSocket/轮询增量同步、三路冲突合并
- 明确的删除日记入口、二次确认与跨设备删除同步
- 图片压缩、缩略图、加密上传、缓存与失败重试
- 端侧搜索、连续打卡、字数、日历热力图、周/月趋势
- Markdown、含附件 ZIP 导出及 ZIP 幂等恢复
- 桌面三栏/窄屏折叠/移动底部导航、安全区和键盘快捷键

## 从零运行（Windows / macOS / Linux）

要求 Node.js 20+、Rust stable（MSVC 平台还需 C++ Build Tools）。无需任何付费服务或 API key。

```bash
git clone <your-repo-url> paperlog
cd paperlog
npm ci
npm run dev:all
```

打开 **http://localhost:4173**，API 位于 **http://localhost:8787**。`dev:all` 会同时拉起 Vite 和 `cargo run -p paperlog-server`，并等待健康检查；Ctrl+C 停止两端。若系统已有 Rust/Node，直接可用；本机隔离工具链位于 `.toolchains/` 时脚本也会自动探测。

数据默认写入 `data/`（SQLite 与加密对象），已忽略出 Git。要验证干净启动：停止残留进程，删除 `node_modules` 后重新 `npm ci`，再执行 `npm run dev:all`；不要删除 `data/`，否则已有账号无法登录。

## 测试与截图

```bash
npx playwright install chromium
npm run test:crypto       # Node WebCrypto 固定向量
npm run test:unit         # 文档/合并/日期统计/store
cargo test -p paperlog-core
npm run test:e2e          # 主流程 + 同步/离线 + 附件/备份/恢复码/冲突
npm run verify            # 加密向量、单测、Rust 向量、E2E
npm run verify -- --screenshots --round=2  # 额外执行四视口多场景截图与布局审计
npm run screenshots       # 自动启动服务并生成下一轮四视口截图
npm run screenshots -- --round=2
```

截图位于 `screenshots/round-N/`，含 manifest 与和上一轮的哈希差异清单。测试和截图账号由脚本通过 UI 动态注册，不需手工准备。

## HTTP 接口

服务端提供会话认证下的同步接口，供 Web 端与桌面端共用：

- `POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`：注册、登录与登出。
- `GET /api/auth/me`：当前账号与包装后的 vault 元数据。
- `GET /api/entries?since=<seq>`：增量拉取密文列表。
- `PUT /api/entries/:id`：按 `base_version` 写入密文，支持幂等 `change_id` 与 409 冲突。
- `PUT/GET /api/attachments/:id?thumb=false`：加密附件字节。
- `GET /api/ws`：WebSocket 变更通知（只推 `server_seq`，不传数据）。

接口响应只包含密文，服务端无法直接提供明文搜索或统计；明文一律在客户端解密后处理。独立程序化访问（API Key 与版本化 REST 路由）以及本地解密 MCP Server 均**尚未包含在本仓库**，属于规划中的能力。

## 服务器独立部署

部署方案与服务器原有站点完全分离。仓库内的 `deploy/` 提供 systemd unit、Nginx 片段和**不含任何凭据**的环境变量模板（`deploy/paperlog.env`），请按自己的环境修改路径、端口与域名后再使用。

`deploy/` 下的 service、env、Nginx 文件是**模板**：其中的 `<install-dir>`、`<data-dir>`、`<web-dir>` 由 `deploy/install-paperlog-native.sh` 在安装时替换为实际路径。脚本默认安装到 `/opt/paperlog`，可用 `INSTALL_DIR`、`DATA_DIR`、`WEB_DIR`、`NGINX_SITE_DIR`、`SITE_VHOST_CONF`、`SERVER_HOST` 覆盖。

典型结构：

- 服务：`paperlog.service`（模板 `deploy/paperlog-native.service`），使用独立的低权限系统用户运行。
- API：仅监听回环地址，由现有 443 Nginx 的独立路径反向代理。
- 数据：SQLite 与加密附件存放在独立数据目录，与程序目录分离。

Nginx 配置是 **location 片段**，不是独立的 server 配置：安装脚本把它写到 `/etc/nginx/snippets/paperlog.conf`，需要 include 进目标站点的 server 块。若设置了 `SITE_VHOST_CONF`，脚本会自动追加该 include 并在 `nginx -t` 失败时回滚。

常用命令：

```bash
systemctl status paperlog
journalctl -u paperlog -f
systemctl restart paperlog
```

回滚时停止服务并移除 Nginx 中新增的 include 片段即可；**不要删除数据目录**，除非明确要清空日记。

## 桌面与 Android

```bash
npm run build:desktop
npm --prefix apps/desktop run dev
```

桌面端依赖独立安装：先在 `apps/desktop/` 执行一次 `npm ci`（根目录的 `npm ci` 不包含该 workspace）。随后 `npm run build:desktop` 按平台生成 MSI/DMG/DEB，产物位于 `apps/desktop/src-tauri/target/release/bundle/`。macOS 安装包只能在 macOS 上生成并签名。桌面生产包默认连接 `http://127.0.0.1:8787`，因此启动应用前需运行 `npm run dev:all` 或单独启动 Rust API；桌面端目前固定连接本地 `http://127.0.0.1:8787`。

Android 需要 JDK 17、Android SDK 35、NDK 与对应 Rust targets：

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
cd apps/desktop
npx tauri android init   # 仓库已含 gen/android 时可跳过，避免覆盖定制文件
npx tauri android build -- --apk
```

仓库未包含 Gradle wrapper 脚本，需要先按 `apps/desktop/README.md` 生成，再进入 `apps/desktop/src-tauri/gen/android` 执行 `./gradlew assembleDebug`（Windows 用 `gradlew.bat`）。release 需按 Android 官方流程创建 keystore 并在 `~/.gradle/gradle.properties` 或 CI 密钥中配置签名，不能把签名密码提交到仓库。详细版本与项目定制见 `apps/desktop/README.md`。**本仓库不包含已构建的 APK/AAB 产物，请按上述步骤自行构建。**

## 架构与安全边界

- `apps/web/src/core/`：纯 TypeScript 文档、加密、合并、统计与导出。
- `apps/web/src/platform/web.ts`：浏览器实现；绝不 import Tauri API。
- `apps/web/src/platform/tauri.ts`：复用云同步并覆盖系统安全存储。
- `apps/server/`：axum、SQLite、版本同步、WebSocket 和本地 ObjectStore。
- `crates/paperlog-core/`：与 WebCrypto 对拍的 AES-256-GCM/PBKDF2 实现。
- `apps/desktop/`：Tauri 2、系统钥匙串、Android Keystore 与 Gradle 工程。

服务端没有标题、正文、标签等明文字段，搜索和统计只在客户端解密后执行。`npm run verify` 依次执行加密固定向量对拍、单元测试、Rust 向量测试与 Playwright E2E。详见 `ARCHITECTURE.md`。

PDF 导出基于 jsPDF，使用其内置基础字体，**不包含中文字体文件**，导出中文内容需自行提供字体（`addFileToVFS` + `addFont`）后才能正确排版。

## 常用命令

| 命令 | 用途 |
|---|---|
| `npm run dev:all` | 一条命令启动前后端 |
| `npm run build` | 严格 TS 检查并构建 Web |
| `npm run build:desktop` | 使用项目隔离 Rust 工具链构建 Windows MSI |
| `npm run typecheck` | 仅类型检查 |
| `npm run test:sync` | 双浏览器上下文同步与离线补传 |
| `npm run verify` | 全量自动化验证并保存真实日志 |
| `npm run screenshots` | 四视口多场景截图 |

快捷键：`Ctrl/Cmd+S` 保存，`Ctrl/Cmd+K` 搜索。
