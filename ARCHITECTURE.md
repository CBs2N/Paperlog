# Paperlog 架构与契约

## 1. 模块与数据流

| 层 | 模块 | 职责 |
|---|---|---|
| Vue UI | views/components/stores | 展示、编辑、端侧搜索统计；只处理已解密数据 |
| 共享核心 | `apps/web/src/core` | `paperlog-doc@1`、Markdown 转换、三路合并、WebCrypto、统计、导出 |
| 平台适配 | `apps/web/src/platform/{web,tauri}.ts` | 同一 `PaperlogPlatform` 接口；REST、IndexedDB 密文缓存/outbox、实时同步、附件、安全密钥 |
| 原生壳 | `apps/desktop` | Tauri 2，Windows/macOS/Linux/Android；钥匙串/Keystore 命令 |
| 服务端 | `apps/server` + `crates/paperlog-core` | Rust axum、SQLite、会话、版本同步、本地对象存储、跨端加密向量 |
| 数据 | SQLite + `data/attachments` | 用户、token hash、密文条目、加密附件；不含正文/标题明文 |

写入路径：编辑器 → entries store → JSON 规范化 → AES-GCM → IndexedDB 当前值与 outbox → 在线 PUT。拉取路径：since 游标 → 密文条目 → 本地解密 → 同 id 更新/冲突三路合并 → Pinia。WebSocket 只通知 server_seq，不传数据；移动布局以轮询和可见性触发同一拉取。

## 2. 统一正文与编辑模式

`Doc={type:'doc',version:1,content:Block[]}` 支持段落、标题、引用、代码、列表、图片和行内标记。Markdown 与富文本均读写 Doc，不并列保存两种正文。`edit_mode='markdown'|'richtext'` 随加密 payload 同步。用户切换时显式确认；不支持的表格/脚注等降级为普通段落。远端同步不改变本地编辑模式偏好，也不创建冲突副本。

## 3. API 摘要

- `POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`
- `GET /api/entries?since=0` 返回 `{server_time,changes}`；`PUT /api/entries/:id` 使用 `base_version/change_id/client_id/ciphertext/nonce/deleted/client_updated_at`。
- 过期版本返回 409 `VERSION_CONFLICT` 与 `current`；重复 change_id 返回首次结果。
- `PUT/GET /api/attachments/:id?thumb=false`，请求体始终为加密字节，nonce/mime 走专用头。
- `GET /api/ws?token=...` 仅推送 `{type:'entries_changed',server_seq}`；`GET /api/health` 用于探活。

除注册、登录、健康检查外均需 Bearer token。SQLite 只存 token SHA-256；密码服务端验证哈希与客户端 vault KEK 是不同用途的 PBKDF2 结果。

## 4. 加密格式

- 数据密钥：随机 32 字节 vault key。
- KEK：PBKDF2-HMAC-SHA256，生产 310000 次；密码与恢复码使用独立随机 salt，分别包装同一 vault key。
- 设备层：随机设备密钥包装本地 vault key；桌面系统钥匙串、Android Keystore，Web 使用浏览器本地设备密钥并强制展示恢复码。
- 条目：AES-256-GCM，12 字节随机 nonce，16 字节 tag，文件格式为 `ciphertext || tag`，Base64 标准带填充；AAD 为 ASCII `paperlog:v1:entry`。
- 附件：相同算法，AAD `paperlog:v1:attachment`；上传前压缩并生成缩略图。
- 明文序列化：紧凑 JSON 的 UTF-8；错误 tag 不得返回任何部分明文。

固定向量定义于 C-CRYPTO@1 契约，并由 `tests/fixtures/crypto-vector.json` 固化 expected bytes，Rust 与 WebCrypto 对拍。

## 5. 同步、离线与冲突

每篇服务端版本从 1 递增，server_seq 全局单调。客户端一次逻辑修改使用稳定 UUID change_id，网络重试不改变它。先写本地再联网，401 才重新登录，普通网络失败不阻塞编辑。

过期写入时客户端读取共同祖先，执行三路合并：单值字段仅一侧改变则保留改变；标签做集合三路合并；正文 Markdown 行级 LCS 合并，双方重叠新增用明确分隔保留双方内容；合并后以远端最新版本和新 change_id 重试。删除是版本化 tombstone，冲突时优先复活以消除静默内容丢失。

## 6. 日期与统计口径

每篇同时保存 `date=YYYY-MM-DD` 和 UTC ISO 时间戳。`date` 是创建时设备本地日历日，一旦保存不随时区迁移；“今天”按当前设备本地时区计算。跨时区后旧日记仍归原日期，新日记归新时区当天。统计全部端侧进行：汉字按字、英文/数字按词，连续打卡允许今天或昨天作为末端，周/月趋势同样使用 date 而非 UTC 偏移换算。

## 7. 对象存储与迁移边界

附件字节按用户隔离存放在服务端本地目录，id+thumb 幂等；接口语义与 S3 presign-free 服务端代理一致，可替换为 S3 而不改客户端。SQL 使用参数化文本/整数列，SQLite 迁移集中管理；生产 PostgreSQL 需替换占位符与事务辅助层，领域/API 不变。

## 8. 跨端安全与体验

Web 模块无 Tauri 静态依赖，`createPlatform` 检测原生环境后动态加载 `tauri.ts`。移动不依赖后台 WebSocket；编辑根采用 `100vh` 回退加 `100dvh`，不采用 fixed 编辑器。不支持 `backdrop-filter` 时仍有不透明遮罩，不使用 `:has()` 或容器查询。

完整接口类型、错误语义与幂等边界见 `ARCHITECTURE.md` 与各模块源码注释。