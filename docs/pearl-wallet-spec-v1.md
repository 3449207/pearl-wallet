# Pearl 钱包重构 · 功能规格 v1

- 版本：v1.0（2026-12-04）
- 状态：草案，待确认后进入 P0 实施
- 范围：Windows 桌面版重构 + 地址管理改造 + 同步/启动健壮性修复 + Android（gomobile）规划
- 依据：`pearl-research-labs/pearl` master 源码核查（桌面端 3.0.0 对应标签 `pearl-wallet-v3.0.0`；oyster 源码 1.6.1，发布轨 v1.5.x）

## 0. 决策记录（已定）

| # | 决策 | 理由 |
|---|---|---|
| D1 | 不做“助记词再次查看” | 用户否决；改为创建时强制抄写 + 抽词校验 + 加密备份文件 |
| D2 | 地址备注存本地（应用层），不入钱包 DB | Oyster/btcwallet 无地址级标签能力（`waddrmgr` 只有 `usedaddrs`，无 label/comment 表）；RPC 层无 label 方法 |
| D3 | Android 走路线 B（gomobile 嵌入内核），不上架，只发 GitHub Releases | 用户选定；不上架意味着 iOS 侧不可分发（见 AND-09），首发只做 Android |
| D4 | 桌面端继续 Electron，不迁 Tauri | 现有 IPC/服务层可复用；迁移收益不足以抵消成本 |
| D5 | 收款页默认“复用当前未用地址”，新地址改为显式按钮 | `getnewaddress` 无条件派生且无 gap 校验，每进页面派生一次会造成未用地址泛滥与恢复丢失风险 |

## 1. 目标与非目标

**目标**
1. 普通用户不碰命令行即可完成：创建/导入、收款（含旧地址与备注）、发送、查账、排障。
2. 修掉“下载区块卡死且无任何提示”的体验黑洞：任何失败都要有可读原因 + 可操作按钮。
3. 桌面与 Android 共享同一钱包内核（core-go）与同一契约（WalletService）。

**非目标**
- 不改钱包格式、不改协议、不做 CoinJoin/闪电/代币/DApp。
- 不做托管服务、不收集助记词/私钥、不做云端备份。
- 不做 iOS 商店上架（本期）。

## 2. 平台与发布

| 平台 | 形态 | 后端 | 发布渠道 |
|---|---|---|---|
| Windows | Electron（NSIS + 便携 zip），x64/arm64 | 本地 oyster（SPV，可选全节点） | GitHub Releases + 应用内更新 |
| macOS | Electron dmg（notarize） | 本地 oyster | GitHub Releases |
| Linux | AppImage/deb | 本地 oyster | GitHub Releases |
| Android | RN + gomobile 内核（arm64-v8a、armeabi-v7a） | 本地 SPV | GitHub Releases（APK 直装） |
| iOS | 暂不做 | — | 见 AND-09 |
| CLI | oystercli（保持） | SPV/全节点/远程 | 现有发布轨 |

**发布原则**
- 全平台只走 GitHub Releases；桌面用 GitHub API 检查更新，Android 用 GitHub API + APK 直装（需 `REQUEST_INSTALL_PACKAGES`）。
- 桌面安装包需要代码签名（否则 SmartScreen 拦截）；Android 用自有 keystore 签名，README 公布证书指纹。
- 版本号：桌面 `<major>.<minor>.<patch>`；Android 同源版本号，`versionCode` 递增。

## 3. 总体架构

```
packages/core-go/     # Oyster 钱包内核，暴露 Go API（不依赖进程/JSON-RPC）
packages/core-ts/     # 契约类型、RPC/桥接客户端、i18n、地址/金额格式化、校验
packages/ui-kit/      # 设计令牌与基础组件（各端自行渲染）
apps/desktop/         # Electron（现有仓库重构）
apps/mobile/          # React Native（gomobile 桥）
apps/web/             # 可选 PWA（只读/watch-only）
cmd/oystercli/        # 保持，复用 core-go 或 RPC
```

**契约优先**：所有前端只依赖 `WalletService`（版本化）。Electron 的 IPC、RN 的 NativeModule、CLI 的 RPC 都是它的实现/适配层。

## 4. 本地数据模型（应用层，不碰钱包 DB）

存储位置：`app.getPath('userData')/`（Android：应用私有目录）。

| 文件 | 内容 | 说明 |
|---|---|---|
| `settings.json` | 语言、主题、网络、解锁时长、通知、更新渠道、自定义 peer、explorer URL | 原子写（tmp + rename） |
| `wallets.json` | 钱包注册表：名称、网络、创建时间、最近使用、备份状态 | 不含任何密钥 |
| `address-labels.json` | `<network>:<wallet>` → `{address: {label, account, created_at, used, used_at, source, received}}` | 见 ADDR-03 |
| `address-book.json` | 联系人：`{id, name, address, note, last_used_at}` | 见 ADDR-11 |
| `tx-meta.json` | `txid → {note, category, tags[]}` | 见 TX-07 |
| `utxo-meta.json` | `outpoint → {label, frozen}` | 见 ACCT-03 |

通用规则：写入用原子替换；读取失败降级为空并记录日志；`version` 字段预留迁移；导出/导入均为 JSON。

## 5. 功能规格

优先级：P0 必修（阻塞/数据风险）｜P1 核心｜P2 进阶｜P3 探索。
每条验收均为可测断言。

### 5.1 启动与守护进程（BOOT）

| ID | 优先级 | 需求 | 验收 | 依赖 |
|---|---|---|---|---|
| BOOT-01 | P0 | Windows 上真正清理占用 RPC 端口的旧 oyster 进程：`netstat -ano` 找 `LISTENING` PID → 校验映像名含 `oyster` → `taskkill /PID <pid> /T /F`；非 Windows 用 `lsof -i :<rpcPort>`（端口取 `networkConfig.rpcPort`，不再硬编码 8335） | 制造残留 oyster 后启动，新进程能绑定端口；日志记录“清理了 PID x” | `wallet-process.ts` `killExistingWalletProcesses()` 现为 `lsof`/`kill`，Windows 上是死代码 |
| BOOT-02 | P0 | 启动超时/失败/子进程退出的所有分支都要 `SIGKILL` 子进程并等待端口释放（连接重试直到 `ECONNREFUSED`，上限 5s） | 连续 3 次启动失败后 `tasklist` 无残留 oyster | 现有 3 条 reject 分支均未 kill |
| BOOT-03 | P0 | 启动失败不得被吞：`selectWallet/create/import` 抛错或返回 `{success:false,message}`，不得无条件设置 `currentWallet` | 用一个占用端口的假进程启动，UI 显示“钱包服务启动失败：端口被占用”而非转圈 | `manager-service.ts` 现 `console.log` 后继续 |
| BOOT-04 | P0 | 解锁页等待服务超过 90s 显示超时 + [重试] [查看日志] | 手动占端口可复现超时提示 | `WalletUnlock.tsx` 现无限等待 |
| BOOT-05 | P1 | 端口按网络分配：mainnet 8335、testnet2 8336；进程管理统一读 `networkConfig.rpcPort` | 切换网络后 `netstat` 端口与配置一致 | `network-config.ts` 现两者均 8335 |
| BOOT-06 | P0 | 退出/更新/卸载前强制清理子进程：`before-quit` + `will-quit` 兜底；更新安装前先停守护进程 | 关闭应用后 `tasklist` 无 oyster；更新过程不出现端口冲突 | — |
| BOOT-07 | P1 | 日志分通道：stdout→info、stderr→warn、exit→info/error；参数脱敏（`--password=***`）；按大小轮转 | 日志可按级别筛选；无明文口令 | 现 stdout 用 `### `、stderr 用 `error with data:`，均为 info |
| BOOT-08 | P1 | 单实例；二次启动聚焦已有窗口 | 双击两次只有一个窗口 | 现有 single-instance 逻辑，补充聚焦 |

### 5.2 同步与网络（SYNC）

| ID | 优先级 | 需求 | 验收 | 依赖 |
|---|---|---|---|---|
| SYNC-01 | P0 | 零 peer 检测：`getSyncProgress` 已有 `connections` 字段，暴露到前端；连接数 0 超过 60s 显示“无法连接到任何节点（可能被网络限制）”+ [重试连接] [设置自定义节点] [打开日志] | 断网启动 60s 后出现该提示，而非仅 spinner | `getinfo` 在 SPV 模式不可用，禁止用其做健康检查 |
| SYNC-02 | P0 | 停滞检测：headers 高度连续 3 分钟不变 → 黄色“同步停滞”+ [重试]；不显示虚假动画 | 人为断网可触发 | `walletStore.ts` `updateSyncProgress` 现 `catch {}` 吞错，需写 `syncError/lastProgressAt` |
| SYNC-03 | P1 | 阶段化进度：headers / filters / blocks 三段，显示当前/目标高度、百分比、最后更新时间；`connections`、`bestPeerHeight` 常驻显示 | 三阶段文案与数值随实际变化 | `spv/blockmanager.go` 的 `derivePhase` 语义 |
| SYNC-04 | P1 | 启动就绪判定改用 `getSyncProgress`（含 `synced` 字段）或 `chainsynced`，不用 `getBalance` | 生日恢复期间不再误判“启动失败” | 生日恢复时 bolt 写事务会阻塞 `getBalance` 长达 1 分钟，`start()` 60s 超时 |
| SYNC-05 | P0 | [重启钱包服务] 按钮：停进程 → 清孤儿 → 重启 → 重新同步；带二次确认 | 点击后 10s 内恢复或给出明确错误 | — |
| SYNC-06 | P0 | 桌面默认带 1–3 个硬编码 bootstrap `--addpeer`（用户自定义时覆盖），与 DNS 种子双保险 | 清空自定义 peer 仍能连上（在可达网络） | `wallet-process.ts` 现仅自定义 peer 才传 `--addpeer`；`wallet/config.go` `AddPeers: []string{}` |
| SYNC-07 | P1 | Go 侧 DNS 种子周期重试（≥2 分钟）+ addrManager 为空时周期性重连；日志区分“解析成功/连接失败/被 ban” | 模拟首轮失败后可自愈 | `spv/neutrino.go` `peerHandler` 只播种一次；`node/connmgr/seed.go` 失败直接 return |
| SYNC-08 | P1 | 网络切换持久化；切换前确保旧进程已停（结合 BOOT-01/02） | 重启应用后仍为上次网络 | `network-config.ts`、`sync-service.ts` |
| SYNC-09 | P2 | filters 阶段（cfcheckpt 重试循环）单独识别与提示，避免与 headers 混淆 | 人为构造可复现 | `spv/blockmanager.go` 每 3s 重试 |
| SYNC-10 | P1 | 同步未完成时禁用发送/收款生成，并解释原因（“正在扫描区块，预计 …”） | 同步中发送按钮禁用且有 tooltip | `Wallet.CurrentAddress` 依赖 chain client |
| SYNC-11 | P2 | 移动端/弱网：同步期间降低轮询频率（5s→15s），仅前台同步 | 电量占用显著下降 | — |

### 5.3 地址与收款（ADDR）

| ID | 优先级 | 需求 | 验收 | 依赖 |
|---|---|---|---|---|
| ADDR-01 | P0 | 收款页默认展示“当前未用地址”（`getaccountaddress`），不自动派生新地址；“生成新地址”为显式按钮，带说明（隔离某笔收款才用） | 进入收款页 10 次，地址不变，`getaddressesbyaccount` 数量不增长 | 现 `ReceiveTransaction.tsx` 挂载即 `getNewAddress` |
| ADDR-02 | P0 | 历史地址列表：地址、备注、账户、创建时间、是否已收款、累计收款金额/笔数；按创建时间倒序；支持复制与展开二维码 | 列表含全部已生成地址，倒序正确 | `getaddressesbyaccount` 返回 sha256 字典序、含找零地址，需前端重排并过滤 |
| ADDR-03 | P0 | 地址备注：可新增/修改/清空；本地 `address-labels.json`，键为地址字符串；写入原子化 | 重启应用后备注仍在；清空备注不删地址记录 | 底层无地址标签能力（D2） |
| ADDR-04 | P0 | 首用即建档：`getnewaddress` 成功后立即写入本地记录（`source=generated`），保证新地址立刻出现在列表并可备注 | 生成后立即在列表可见 | — |
| ADDR-05 | P1 | 使用状态：`used = listreceivedbyaddress(address).txids.length > 0`（注意：该方法 `account` 恒空、`includeempty` 被忽略、不返回找零地址） | 收款后状态 60s 内变“已收款” | `listreceivedbyaddress` |
| ADDR-06 | P0 | 过滤找零/内部地址：短期策略=只展示“已收款 或 本地生成过”的地址；根治=新增 Go RPC `listaddresses` 返回 `{address, account, branch(external/internal), index, used, add_time}` | 列表不出现找零地址 | `getaddressesbyaccount` 含 internal 且无法区分（`waddrmgr` 私有 `internal bool`） |
| ADDR-07 | P0 | gap 防护：未用地址数 ≥ 阈值（建议 15）时警告“过多未使用地址将增加恢复风险”；生成新地址前提示一次 | 连续生成 15 个后出现警告 | `getnewaddress` 无 gap 校验（源码 TODO） |
| ADDR-08 | P1 | 地址备注导出/导入 JSON：按地址精确匹配合并，冲突报告（导入优先/本地优先二选一），导入前自动备份 | 换机导入后备注命中；未命中条目列表展示 | — |
| ADDR-09 | P1 | 收款页：二维码、复制、保存二维码图片、分享（桌面存文件；移动端系统分享） | 图片可保存并被相册识别 | — |
| ADDR-10 | P2 | BIP21 收款 URI：`prl:<addr>?amount=<PRL>&label=<备注>`；二维码编码 URI | 钱包/扫码器可解析金额 | — |
| ADDR-11 | P1 | 地址簿：新增/编辑/删除联系人（名称、地址、备注、最近使用）；发送页可选取；首次向陌生地址转账二次确认 | 联系人可在发送页直接选中并带入 | — |
| ADDR-12 | P1 | 付费请求/发票：一次生成 N 个地址 + 金额 + 过期时间，导出二维码/链接 | 生成后各地址金额独立跟踪 | 依赖 ADDR-06 的 `listaddresses` |

### 5.4 发送（SEND）

| ID | 优先级 | 需求 | 验收 | 依赖 |
|---|---|---|---|---|
| SEND-01 | P1 | 发送确认页：输入、输出（含找零）、费率、总扣款、收款方备注；确认后才广播 | 确认页数值与 RPC 结果一致 | 现有仅预览框 |
| SEND-02 | P1 | 费率三档（Blockbook 1/10/25 块）+ 自定义（PRL/kB，下限 1e-5）；上限保护：费率 > 估算 10 倍时阻断并需显式确认 | 构造异常估算值可触发阻断 | `Blockbook` 可能返回离谱值 |
| SEND-03 | P0 | `minconf` 默认 1，可改为 0（需警告“可花费未确认资金”） | 默认情况下未确认余额不可花 | 现为 0 |
| SEND-04 | P1 | 账户选择：从指定账户扣款，余额按账户展示 | 多账户下发送来源正确 | `sendmany` 支持 account |
| SEND-05 | P0 | 地址校验与防错：校验失败即时提示；地址与地址簿高度相似（首尾相同、中间不同）时高亮警告；粘贴后监控剪贴板被替换 | 模拟粘贴替换可触发警告 | `validateaddress` |
| SEND-06 | P1 | 每笔发送二次口令（可选开关）；白名单地址可免二次确认（首次仍需确认） | 开关生效 | — |
| SEND-07 | P1 | 批量付款：CSV 导入（地址,金额,备注）→ 预览 → 逐条结果；部分失败可重试 | 10 条批量发出，失败条目可单独重试 | `sendmany` |
| SEND-08 | P1 | 剪贴板变化监控（可关）：检测到地址被替换时提示 | 开关生效 | — |
| SEND-09 | P2 | 选币发送（指定 UTXO），依赖 `listunspent`/`lockunspent` 与 `sendmany` 的输入选择能力（需先验证 RPC） | 指定 UTXO 后找零正确 | 待验证 |
| SEND-10 | P2 | 手续费预算与法币展示 | 显示 ≈¥/$ 估算 | 价格源 |

### 5.5 交易（TX）

| ID | 优先级 | 需求 | 验收 | 依赖 |
|---|---|---|---|---|
| TX-01 | P0 | 列表：分页、按类型/时间/金额筛选，显示确认数、金额、地址、备注 | 1000 笔数据下筛选正确 | `listtransactions` / `listalltransactions` |
| TX-02 | P1 | 详情页：txid、区块、确认数、输入/输出、找零识别、费率、备注编辑 | 详情数值与原始交易一致 | 需拼装 `gettransaction` 结果 |
| TX-03 | P1 | 搜索：txid/地址/金额/备注 | 结果准确 | — |
| TX-04 | P1 | 导出 CSV/JSON：时间、txid、方向、金额、费率、确认数、备注、账户 | 可被 Excel/Koinly 解析 | — |
| TX-05 | P1 | 外部浏览器链接（可自定义 URL 模板） | 点击打开默认浏览器 | `shell.openExternal` 已存在 |
| TX-06 | P0 | 重播/删除待确认（保留现有能力），操作带原生确认 | 与现有一致 | `rebroadcasttransaction` / `removetransaction` |
| TX-07 | P1 | 交易备注（本地 `tx-meta.json`）；可选交易级标签（底层 `wtxmgr.LabelTransaction` 存在但无 RPC，先本地） | 备注随导出 | — |
| TX-08 | P1 | 通知：收款到账、同步完成、更新可用；点击进入对应页面 | 系统通知可点击 | — |

### 5.6 账户与 UTXO（ACCT）

| ID | 优先级 | 需求 | 验收 | 依赖 |
|---|---|---|---|---|
| ACCT-01 | P1 | 多账户：列表、新建、重命名；账户级余额 | 新建账户后收款地址归属正确 | `createnewaccount` / `renameaccount` |
| ACCT-02 | P1 | UTXO 列表：金额、确认数、地址、标签、冻结开关、搜索 | 与 `listunspent` 一致 | `listunspent` / `lockunspent` |
| ACCT-03 | P1 | UTXO 标签与冻结写入本地 `utxo-meta.json`；冻结以 `lockunspent` 为准 | 冻结后发送不可用该 UTXO | — |
| ACCT-04 | P2 | 统计页：月度收入/支出/手续费、Top 对手地址 | 数值与交易列表一致 | — |
| ACCT-05 | P2 | 未成熟余额单列（若钱包可收 coinbase 奖励） | 与节点一致 | 待确认 |

### 5.7 安全（SEC）

| ID | 优先级 | 需求 | 验收 | 依赖 |
|---|---|---|---|---|
| SEC-01 | P1 | 解锁时长：1/5/30 分钟、永久、自定义（5–120 分钟）；记住上次选择 | 重启后设置保留 | 现固定 3600s |
| SEC-02 | P1 | 自动锁定：超时/最小化/系统锁屏（Win+L）触发 | 锁屏后钱包已锁 | — |
| SEC-03 | P1 | 生物识别解锁：Windows Hello（DPAPI 保护口令）、Android Biometric + Keystore；不可用时回退密码 | 开启后可指纹/人脸解锁 | — |
| SEC-04 | P0 | 修改密码：透出真实错误（旧密码错误/强度不足），不静默失败 | 错误密码有明确提示 | — |
| SEC-05 | P1 | 加密备份：导出 `.pearlbackup`（Argon2id + AES-GCM），含地址备注、地址簿、交易备注；可导入恢复 | 备份在另一台机器可完整恢复非密钥数据 | — |
| SEC-06 | P1 | 备份校验：导出后要求重新导入一次验证，标记“已验证备份” | 未验证显示“未备份” | — |
| SEC-07 | P1 | 密码策略：最少 8 位，禁止空密码；空密码不得回落 `walletpass`（当前实现有硬编码回退） | 空密码被拒绝 | 现 `walletPassphrase='walletpass'` |
| SEC-08 | P1 | WIF 导入、私钥导出（需输入密码 + 二次确认 + 60s 冷却）；不做助记词回看 | 操作有审计记录 | CLI 已有能力 |
| SEC-09 | P2 | 消息签名/验签 | 与 CLI 结果一致 | `signmessage`/`verifymessage` |
| SEC-10 | P2 | 隐私模式：隐藏余额、一键锁屏按钮（工具栏） | 开启后数值显示 `••••` | — |

### 5.8 诊断与工具（DIAG）

| ID | 优先级 | 需求 | 验收 | 依赖 |
|---|---|---|---|---|
| DIAG-01 | P1 | Doctor：GUI 化 13 项检查（二进制、数据目录、配置、端口、链连接、钱包可写、时钟、磁盘、日志、网络、版本、peer、ban 状态），失败项给出修复建议 | 与 CLI doctor 结果一致 | CLI `doctor.go` |
| DIAG-02 | P1 | 日志查看器：选择文件、级别筛选、跟随、复制、导出 zip | 能定位“零 peer”证据 | `main.log`、`oyster.log` |
| DIAG-03 | P1 | 节点面板：connections、peers、高度、best block、中继费、版本、ban 列表（若有） | 数值与 `getSyncProgress`/`getinfo` 一致 | — |
| DIAG-04 | P1 | RPC 控制台（高级模式，默认关闭）：方法选择 + 参数 JSON + 结果；危险方法二次确认 | 可调用任意只读方法 | — |
| DIAG-05 | P1 | 一键诊断包：脱敏日志 + 配置摘要 + 系统信息，导出 zip | 不含口令/私钥 | — |
| DIAG-06 | P1 | 守护进程启停（带确认） | 停止后 UI 进入离线态 | — |
| DIAG-07 | P2 | 网络自检：TCP 44108 到种子/自定义 peer 的连通性测试 | 显示每个种子可达性 | — |

### 5.9 设置与体验（SET）

| ID | 优先级 | 需求 | 验收 |
|---|---|---|---|
| SET-01 | P1 | 设置页：通用/网络/安全/备份/关于 | 五个 tab 可保存 |
| SET-02 | P1 | 网络切换持久化（mainnet/testnet2；testnet/simnet/signet 视 RPC 支持） | 重启后保持 |
| SET-03 | P1 | 自定义 peer：格式校验 + 连接测试 + 保存；默认值展示 | 非法格式即时提示 |
| SET-04 | P2 | 数据目录查看/打开/修改（修改需重启并迁移） | 打开资源管理器 |
| SET-05 | P1 | i18n：zh-CN / en-US，默认跟随系统；文案集中管理 | 切换即时生效 |
| SET-06 | P2 | 主题：浅色/深色/跟随系统 | 重启保持 |
| SET-07 | P1 | 通知开关（收款/同步/更新） | 开关生效 |
| SET-08 | P2 | 快捷键：发送/收款/锁定/搜索 | 可查看与自定义 |
| SET-09 | P1 | 关于页：版本、commit、内置 oyster 版本、许可证、GitHub 链接 | 信息准确 |
| SET-10 | P1 | 全局搜索（Ctrl+K）：地址/交易/设置 | 可键盘操作 |

### 5.10 更新（UPD）

| ID | 优先级 | 需求 | 验收 |
|---|---|---|---|
| UPD-01 | P1 | 检查更新：GitHub Releases API（stable 渠道），显示版本与更新说明 | 有新版提示 |
| UPD-02 | P1 | 下载安装包 + sha256 校验 + 静默安装（Windows NSIS `/S`），安装前停守护进程 | 更新后数据完好 |
| UPD-03 | P2 | 更新失败回滚提示与手动下载链接 | 失败可读 |

### 5.11 Android（AND）

| ID | 优先级 | 需求 | 验收 |
|---|---|---|---|
| AND-01 | P0 | `core-go` 抽离：把 wallet 层封装为无进程依赖的 Go API（Create/Open/Unlock/Lock/Balance/ListTx/Send/ListAddresses/SetLabel…），桌面先切到该 API（行为不变） | 桌面回归全绿 |
| AND-02 | P1 | `gomobile bind` 生成 AAR；RN NativeModule 桥接；事件回调（同步进度、收款） | 真机可解锁/收款 |
| AND-03 | P1 | APK 发布到 GitHub Releases；应用内检查更新 + 下载 APK + 触发安装（`REQUEST_INSTALL_PACKAGES`） | 可自更新 |
| AND-04 | P1 | 生物识别 + Keystore 保管口令；截图遮罩（隐私页） | 指纹解锁可用 |
| AND-05 | P1 | 前台服务同步（常驻通知“正在同步区块链”），WiFi/充电优先；Doze 兼容 | 后台 30 分钟仍能同步 |
| AND-06 | P1 | 扫码（相机权限）与系统分享（收款地址/二维码） | 扫码带入地址 |
| AND-07 | P1 | 移动端功能集：解锁、余额、收款（含旧地址与备注）、发送（含确认页）、交易列表/详情、设置、诊断（简化版） | 与桌面验收等价 |
| AND-08 | P2 | 移动端地址备注与桌面一致（同一套 JSON 模型，可导出/合并） | 导出后可互导 |
| AND-09 | P0 | iOS 明确说明：不上架则无法面向普通用户分发（TestFlight 90 天、企业证书违规）；本期不做，若要做需改走 App Store 或仅内部测试 | 文档与产品说明一致 |

## 6. WalletService 契约（草案）

```ts
interface WalletService {
  // 生命周期
  start(opts: { network: 'mainnet' | 'testnet2'; mode: 'spv' | 'fullnode'; dataDir?: string }): Promise<void>;
  stop(): Promise<void>;
  status(): Promise<{ running: boolean; version: string; network: string; mode: string }>;

  // 钱包
  createWallet(p: { name: string; passphrase: string; seed?: string; birthday?: number }): Promise<void>;
  openWallet(name: string): Promise<void>;
  unlock(passphrase: string, timeoutSec: number): Promise<void>;
  lock(): Promise<void>;
  changePassphrase(oldP: string, newP: string): Promise<void>;
  listWallets(): Promise<WalletInfo[]>;

  // 同步
  syncProgress(): Promise<{ phase: 'headers' | 'filters' | 'blocks' | 'done'; height: number; target: number; connections: number; bestPeerHeight: number; synced: boolean; updatedAt: number }>;

  // 资金
  balance(account?: string, minconf?: number): Promise<{ total: number; confirmed: number; unconfirmed: number; locked: number }>;
  addresses(account?: string): Promise<AddressInfo[]>;          // ADDR-06 过滤后
  newAddress(account?: string): Promise<AddressInfo>;
  currentAddress(account?: string): Promise<AddressInfo>;
  receivedByAddress(address: string): Promise<{ amount: number; txids: string[] }>;

  // 发送
  estimateFee(blocks: number): Promise<number>;
  send(p: { from: string; to: string; amount: number; feeRate?: number; minconf?: number; password?: string }): Promise<{ txid: string }>;
  sendMany(p: { from: string; outputs: { address: string; amount: number; note?: string }[]; feeRate?: number; minconf?: number }): Promise<{ txid: string }>;

  // 交易
  transactions(p: { page: number; pageSize: number; filter?: TxFilter }): Promise<{ items: Tx[]; total: number }>;
  txDetail(txid: string): Promise<TxDetail>;
  rebroadcast(txid: string): Promise<void>;
  removePending(txid: string): Promise<void>;

  // UTXO / 账户
  utxos(account?: string): Promise<Utxo[]>;
  lockUtxo(outpoint: string, locked: boolean): Promise<void>;
  listAccounts(): Promise<AccountInfo[]>;
  createAccount(name: string): Promise<void>;
  renameAccount(oldName: string, newName: string): Promise<void>;

  // 本地元数据（应用层，非链上）
  addressLabels(): Promise<Record<string, AddressLabel>>;
  setAddressLabel(address: string, label: string): Promise<void>;
  addressBook(): Promise<Contact[]>;
  saveContact(c: Contact): Promise<void>;
  deleteContact(id: string): Promise<void>;
}

interface AddressInfo {
  address: string;
  account: string;
  branch: 'external' | 'internal' | 'unknown';
  index?: number;
  label?: string;
  used: boolean;
  createdAt?: string;
  received?: { amount: number; count: number };
  source: 'generated' | 'current' | 'imported' | 'manual';
}
```

**Go 侧需要新增的 RPC**（在 `wallet/rpc/jsonrpc/methods.go` 注册）：
1. `listaddresses` → `{address, account, branch, index, used, add_time}`（解决 ADDR-06 根治）。
2. `getusedaddresses`（可选，或并入 listaddresses）。
3. 其余全部复用现有方法（见 §10.1）。

## 7. 验收测试清单（e2e）

1. 新建钱包 → 收款页默认地址固定 → 生成新地址 → 两个地址都在列表 → 给旧地址加备注 → 重启 → 备注仍在。
2. 收款到旧地址 → 列表显示“已收款/金额” → 交易列表出现该笔 → 详情正确。
3. 发送 → 确认页 → 输入密码 → 广播 → 余额与交易列表更新 → 备注保留。
4. 制造残留 oyster 占 8335 → 启动应用 → 自动清理 → 正常连接（BOOT-01）。
5. 断网启动 → 60s 内出现“无法连接节点”+ 重试可用（SYNC-01/02）。
6. 生日恢复期间点锁定 → 不误杀、不卡死；启动就绪判定不超时（SYNC-04）。
7. 更新：模拟新版本 → 下载 → 校验 → 安装 → 数据完好（UPD）。
8. Android：安装 APK → 创建钱包 → 收款 → 备注 → 发送 → 杀进程后重开数据完好。

## 8. 里程碑

| 阶段 | 内容 | 周期 | 退出条件 |
|---|---|---|---|
| P0 | BOOT-01~04/06、SYNC-01/02/05/06、ADDR-01~04/06/07、SEND-03/05、TX-01/06、SEC-04/07、UPD 骨架 | 2–3 周 | 第 7 节 1/2/4/5/6 全部通过 |
| P1 | SYNC-03/04/07/08/10、ADDR-05/08~11、SEND-01/02/04/06~08、TX-02~08、ACCT-01~03、SEC-01~03/05/06/08、DIAG-01~06、SET-01~03/05/07/09/10、UPD-01/02 | 5–6 周 | 桌面功能与 CLI 对齐 ≥90% |
| P2 | SYNC-09/11、ADDR-10/12、SEND-09/10、ACCT-04/05、SEC-09/10、DIAG-07、SET-04/06/08、UPD-03、桌面 arm64/便携版 | 4 周 | 发布 v2 |
| M0 | AND-01 抽内核 + 桌面改契约 | 3–4 周 | 桌面回归全绿，契约冻结 |
| M1 | AND-02/03/04/05/06/07 | 8–10 周 | Android 真机 MVP 通过 |
| M2 | 桌面与 Android 数据互通（备注/地址簿导入导出）、稳定化 | 3–4 周 | 双端备份可互导 |

## 9. 风险与待决

| # | 风险/问题 | 影响 | 缓解 |
|---|---|---|---|
| R1 | `getaddressesbyaccount` 含找零地址且无法区分；`listreceivedbyaddress` 的 `account` 恒空、`includeempty` 被忽略 | 可能展示找零地址，破坏隐私 | 短期过滤未收款；P2 新增 `listaddresses`（branch/index） |
| R2 | gap limit 常量未核实（btcwallet 系常见 20） | 恢复时未用地址可能扫不到 | 先查 `waddrmgr` 常量；产品层限制未用地址数并警告 |
| R3 | `getnewaddress` 无 gap 校验 | 未用地址无限增长 | ADDR-01/07 |
| R4 | ban 记录持久化在 `neutrino.db`（24h） | 被 ban 后重启无效 | SYNC-07 重试 + DIAG-01 显示 ban + 提供“重播种/清 ban”工具 |
| R5 | 生日恢复时 bolt 写事务阻塞 RPC | 起服/锁定/查询卡顿 | SYNC-04 改就绪判定；长操作放后台并提示 |
| R6 | iOS 不上架无法分发 | 移动端只能先 Android | AND-09；后续若做 iOS 需改策略 |
| R7 | 代码签名证书成本与 SmartScreen | 安装率 | 购买 OV 证书；README 提供校验方式 |
| R8 | gomobile 包体/耗电/维护成本 | Android 体验 | M0 先验证内核可移植；M1 真机压测 |
| R9 | 新增 RPC 需改上游 Go 代码 | 与上游版本分叉 | 以 PR 形式提交上游；本地 fork 跟进 rebase |
| R10 | 本地备注不入 seed | 换机丢备注 | ADDR-08/SEC-05 导出导入 + 备份文件 |

**待用户确认**
1. 是否接受“收款页默认复用地址、新地址需手动点”的交互改变（ADDR-01）。
2. 是否同意新增 `listaddresses` RPC（改上游 Go，需维护 fork）。
3. 桌面端是否做 arm64 与便携版（影响 P2 排期）。
4. 备份文件是否纳入地址备注等本地元数据（SEC-05）。

## 10. 附录

### 10.1 现有 RPC 能力（oyster，`wallet/rpc/jsonrpc/methods.go`）

| 方法 | 用途 | 备注 |
|---|---|---|
| `getnewaddress` | 派生新地址 | 无条件派生，无 gap 校验（TODO 见 methods.go:676） |
| `getaccountaddress` | 当前未用地址/复用 | 依赖 chain client |
| `getaddressesbyaccount` | 账户全部地址 | 含内部地址、sha256 序、无 used |
| `getreceivedbyaddress` | 单地址累计收款 | minconf 默认 1 |
| `listreceivedbyaddress` | 全部地址收款汇总 | `account` 恒空、`includeempty` 被忽略 |
| `validateaddress` | 校验/归属 | 含 account/iscompressed |
| `importprivkey` | WIF 导入 | `label` 实为账户名，只允许 imported |
| `getrawchangeaddress` | 找零地址 | 内部地址单独生成 |
| `createnewaccount` / `renameaccount` | 账户管理 | 唯一命名能力 |
| `sendmany` | 发送 | minconf 参数 |
| `listtransactions` / `listalltransactions` | 交易列表 | 分页 |
| `rebroadcasttransaction` / `removetransaction` | 重播/删除 | — |
| `walletpassphrase` / `walletlock` / `walletpassphrasechange` | 解锁/锁定/改密 | — |
| `getinfo` | 节点信息 | **SPV 模式不可用**，勿用于健康检查 |
| `getSyncProgress` | 同步进度 | 含 connections 字段 |
| `listunspent` / `lockunspent` | UTXO | — |
| `signmessage` / `verifymessage` | 签名 | — |

### 10.2 现状缺陷清单（已核实）

| 缺陷 | 位置 | 影响 |
|---|---|---|
| `killExistingWalletProcesses` 用 `lsof`/`kill` | `src/main/services/wallet-process.ts` | Windows 上死代码，孤儿进程占 8335 |
| 启动超时分支不 kill 子进程 | 同上 | 重试累积孤儿 |
| 启动异常被吞 | `manager-service.ts` | UI 永远转圈 |
| 同步轮询异常被吞 | `walletStore.ts` `updateSyncProgress` | 无错误态 |
| 零 peer 时不渲染同步区块 | `WalletDashboard.tsx`（`bestPeerHeight > 0`） | 只剩 spinner |
| DNS 种子只播种一次 | `spv/neutrino.go` `peerHandler` | 首轮失败即永久零 peer |
| `SeedFromDNS` 失败不重试 | `node/connmgr/seed.go` | 同上 |
| 默认空 AddPeers | `wallet/config.go` | 无兜底 peer |
| 两个网络共用 8335 | `network-config.ts` | 切网端口冲突 |
| 生日恢复阻塞 RPC | `btcwallet` 2000 块批事务 | 启动/锁定卡顿 |
| `unconfirmedBalance` 恒 0 | 渲染层 | 余额显示错误 |
| 空密码回落 `walletpass` | `wallet-process.ts` | 弱口令风险 |
| 钱包路径拼接少网络目录 | `startWalletProcess` 死代码 | 删错文件风险 |
| `rmSync` 删除 filterdb 阻塞主线程 | 同上 | 窗口假死 |
| 日志大小限制截断逻辑有误 | `enforceLogSizeLimit` | 日志丢失 |
| `waitForSync` 无限循环 | `sync-service.ts` | 永久挂起 |
