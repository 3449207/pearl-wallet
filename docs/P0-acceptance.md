# Pearl Wallet 重构版 — P0 验收记录

日期：2026-12-06
对应规格：`docs/pearl-wallet-spec-v1.md`（P0 范围）
代码目录：`repo/apps/apps/pearl-desktop-wallet`
交付物：`release/Pearl-Wallet-3.0.3-windows-x64.zip`（推荐，解压即用）与 `release/Pearl-Wallet-3.0.3-portable.exe`（单文件便携版）

## 1. 交付物

| 项目 | 值 |
|---|---|
| 免安装 zip（推荐） | `release/Pearl-Wallet-3.0.3-windows-x64.zip`，153,935,852 B，解压后运行 `Pearl Wallet.exe` |
| 单文件便携版 | `release/Pearl-Wallet-3.0.3-portable.exe` |
| 大小 | 94,024,341 B |
| SHA-256 | `5E67860DEF4C4457D45C3C25D667D96F9C51476F87B1E80AE5954BD482F6B581` |
| 内置守护进程 | `bin/oyster-windows-x64.exe`（来自 pearl 官方 v1.5.8 发布包，sha256 与 release 摘要一致） |
| 签名 | 未签名（无证书），首次运行会有 SmartScreen 提示 |
| 平台 | Windows x64；zip 解压即用，便携版为单 exe、不写注册表、不装服务 |

## 2. 已实施改动（对照规格）

- **启动与共存（BOOT）**：应用使用独立 userData（`%APPDATA%\PearlWalletRefactor`），不再被官方版的单实例锁挡住；主网/测试网端口分离（8335 / 8336）；启动前做端口探测与孤儿进程回收，但**只回收本安装 `bin` 目录下、或本实例自己 spawn 的 oyster**，绝不误杀官方钱包；退出时停进程并回收端口；网络选择持久化，重启后恢复。
- **同步（SYNC）**：映射 `getSyncProgress` 的 `connections`；钱包无 peer 或同步出错时，仪表盘显示“尚未连接到 Pearl 网络”横幅，提供“重试同步 / 重启钱包”；仪表盘显示 `Peers: N · Synced to block X`。
- **安全（SEC）**：去掉 `walletpass` 常量兜底（创建/导入/启动三层校验，≥8 位）；解锁时长上限 8 小时并移除 “Until lock”；导入页同样校验口令长度。
- **地址（ADDR）**：收款页默认复用当前地址，显式“新建地址”才派生；地址列表含使用状态与备注（本地 `metadata-store`，按网络+钱包隔离）；列表只显示“有收到过款 / 有备注 / 手动生成过”的地址，隐藏找零地址；支持备注编辑。
- **发送（SEND）**：地址簿联系人在地址输入框下方以药丸展示、点击带入；向未知地址发送时弹二次确认（可“保存到地址簿”或“仍然发送”）；选币（coin control）：选中 UTXO 时先 `lockunspent` 锁住未选中的币，`sendmany` 后在 `finally` 解锁；自定义费率与三档费率，费率 clamp 在 `0.00001–0.01 PRL/vB`，超出上限时提示已截断。
- **交易（TX）**：列表支持按 txid / 地址 / 备注 / 标签搜索，标签过滤；支持“全部 / 按地址”两种视图——按地址视图把交易按 `Transaction.address` 分组，组头显示地址标签（有备注时）与短地址、复制按钮，以及“收到 N 笔 · +X PRL / 发出 N 笔 · X PRL”汇总；行内显示备注与标签；详情弹层可编辑备注与标签；CSV 导出（8 列）；未确认交易支持重新广播 / 本地移除。
- **确认数**：列表与仪表盘三态徽标（待确认 / N–6 / 已最终确认），详情弹层显示 `N/6` 与进度条；每来一个新区块自动刷新。仪表盘在总余额下方显示未确认入账（“待确认 +X PRL · 1 个确认后计入余额”），总余额只统计已确认金额（`getBalance(default,1)`）。
- **共用钱包**：应用与官方版共用 `~/.pearl-wallet/wallet-data`（用户选择），解锁页显示共享目录说明；某钱包已被另一进程打开时，列表徽标提示并阻止重复打开。
- **设置与国际化**：`/settings` 集中语言、默认费率、网络、RPC 端口与 peer、数据目录、版本与更新检查；中英文切换覆盖解锁、仪表盘、发送、收款、地址簿、交易、设置。

### 2.1 地址簿 + 发送页集成（P1 第一批）

`AddressBookService`（list/save/remove/touch，按网络隔离、重复地址拒绝、非法地址校验）、`/contacts` 页面、发送页联系人药丸与未知地址二次确认；`touch` 在发送成功后更新最近使用排序。

### 2.2 选币 + 自定义费率（P1 第二批）

`listUnspent` / `lockUnspent` RPC 封装；`sendFromDefaultAccountWithCoins`（锁未选→sendmany→解锁）；`CoinControl` 组件；`FeeSelector` 增加 Custom 输入与 clamp 提示。测试网钱包无余额，UTXO 列表为空态验证，选币发送未用真实 UTXO 跑过。

### 2.3 共用钱包目录提示

`port-manager.findProcessUsingWallet()` 扫描 oyster 进程命令行（Windows 用 `Get-CimInstance`、POSIX 用 `ps`），按 `--appdata` 路径边界匹配；`getWalletsUsage()` 返回 `{name:{inUse,pid?}}`；解锁页徽标 “In use by another Pearl app (pid N)”，`selectWallet` 命中即拒绝。

### 2.4 安全收口（P1 第一项）

新增 `src/main/config/wallet-policy.ts`（`MIN_WALLET_PASSWORD_LENGTH=8`、`MAX_UNLOCK_SECONDS=8h`、`assertWalletPassword`）；`manager-service` 的 create/import 在动文件前校验；`wallet-process` 的参数改为必填；`wallet-rpc-methods.unlockWallet` 对 `timeout<=0` 按 1 小时、超长 clamp 到 8 小时；`WalletUnlock` 删除 “Until lock”。历史空密码钱包可能仍以 `walletpass` 加密，需用户主动改密。

### 2.5 设置中心与中文界面（P1 第二项）

`SettingsPage` + `getAppInfo`/`openPath` IPC；`src/renderer/src/i18n`（Provider、en/zh 各 217 键）、`prefs`（`pearl.prefs.v1`，语言与默认费率）；默认语言跟随系统；重启后保持。

### 2.6 交易增强：备注、标签、搜索、CSV（P1 第三项）

`tx-meta-service`（按 `walletKey` 存 `txs[walletKey][txid]`）、4 条 meta IPC + `wallet-export-transactions`（保存对话框后写文件）；活动页搜索/标签过滤/备注编辑/CSV。RBF 未实现（Oyster 无 `bumpfee`，`sendmany` 不产生 RBF 信令），仅重新广播。

### 2.7 付款确认数展示

`src/renderer/src/lib/confirmations.ts`（`CONFIRMATIONS_FOR_FINALITY = 6`、`confirmationProgress`、`isFinalized`）；列表三态徽标（0 → 待确认琥珀、1–5 → `N/6` 灰、≥6 → 已最终确认绿）；详情 `N / 6` + 进度条；`ActivityPage` 监听 `blockHeight` 变化自动 `reload()`；仪表盘最近交易同样显示徽标；新增翻译键 `activity.pending/ofTotal/final/finalityHint`。

### 2.8 交易按地址归类（P1 第四项）

- `ActivityPage` 新增 `groupByAddress` 状态与“全部 / 按地址”分段切换（默认按地址）。
- `addressGroups`：按 `Transaction.address` 聚合，组内保留原顺序（时间倒序），组间按最近交易时间排序；每组统计 `received/sent` 数量与金额合计。
- 组头渲染：优先显示用户起的名字——地址备注（来自 `listAddresses`）或地址簿联系人名（来自 `listContacts`），无名字时退化为 `shortenAddress`；有名字时同时显示短地址，联系人备注（如“借款”）以 `· 备注` 追加；复制按钮；右侧胶囊 `收到 {count} 笔 · +{amount} PRL` / `发出 {count} 笔 · {amount} PRL`。
- 行卡片新增地址行：`名字 · 短地址`（无名字只显示短地址），平铺视图也能看出每笔交易对应哪个地址/联系人。
- 原行卡片 JSX 抽为 `renderCard(activity, index)`，两种视图复用，避免重复。
- 新增 i18n 键 `activity.viewAll/viewByAddress/groupIn/groupOut/copyAddress`（en/zh）。

验证：`tsc --noEmit` exit 0；`electron-vite build` 4642 modules 通过；用 6 条夹具交易（3 个地址，其中 1 个地址备注“房租”、1 个地址簿联系人“阿姨/借款”）实测——`shots/activity-grouped2.png`（组头 `阿姨 tprl1p9mm0...wqcs0dhv · 借款`、`房租 tprl1p97l3...0qm5pepl`，行内同样显示名字）、`shots/activity-flat.png`（切回全部）；夹具代码已从 `usePagination.ts` 移除，打包产物不含测试开关。注：截图数据为合成交易，真实钱包当前无资金。

### 2.9 手续费单位统一（PRL/kB ↔ PRL/vB）

原实现把 Blockbook 返回的“每 kB 费率”当成“每 vB 费率”，0.0448 PRL/kB 被读成 0.0448 PRL/vB（1000 倍），触发“网络费率异常高，已截断”的误报；同时发送时把 PRL/vB 的界面值直接传给按 kB 计价的 `sendmany`，实际手续费比显示低 1000 倍。修复：

- `src/main/clients/blockbook-client.ts`：`estimateFee()` 返回 `Number(data.result) / 1000`，统一为 PRL/vB。
- `src/main/services/wallet-service/wallet-rpc-methods.ts`：`sendFromDefaultAccount` 内 `feeRatePerKb = feeRate * 1000` 再交给 `sendmany`（oyster 的 `sendmany` 参数是 `FeeRatePerKb`）。
- `SendTransaction.tsx`：`WALLET_FEE_BUFFER = currentFee * 300`（按典型 1–2 输入交易约 300 vB 预留），MAX/百分比不再预留不足；`AmountInput` 增 `feeBuffer`，提示改为“已预留约 {fee} PRL 手续费”。
- 文案：`send.feePerKb` → `Fee rate (PRL / vB)` / `费率（PRL / vB）`。

验证：`estimateFee(1) = 0.00004483803`、`(10) = (25) = 5.032e-8`（CLI 原始值为 PRL/kB 的 0.04483803 / 0.00005032）；发送页不再出现截断警告（`shots/send-fee-fixed.png`）；`tsc` + build 通过并重新打包。

### 2.10 V2 主界面重构（左侧一级导航 + 右侧内容，P1 第五项）

按用户选择的 V2 方案重做主框架：

- 新增 `src/renderer/src/components/AppShell.tsx`：240px 白色侧栏 + 右侧内容区。侧栏顶部品牌 `Pearl`；一级导航 6 项（总览 `/wallet`、收款 `/receive`、付款 `/send`、交易记录 `/activity`、地址管理 `/addresses`、设置 `/settings`），`NavLink` 激活态黑底白字；底部钱包卡（钱包名、短地址、复制、`锁定` 按钮，锁定后跳 `/unlock`）；内容区 `<Outlet/>`，切换路由时 `mainRef.scrollTo({top:0})`。
- 新增 `src/renderer/src/pages/AddressesPage.tsx`：`我的收款地址`（地址列表 + 已使用/未使用 + 行内备注编辑 + 复制 + `新建地址`）与 `联系人` 汇总卡（前 8 个联系人 + `打开地址簿` 跳 `/contacts`）。
- `App.tsx` 改为嵌套路由：`/`、`/unlock`、`/import-account`、`/onboarding/create` 独立；其余 8 个页面挂在 `<Route element={<AppShell/>}>` 下；`SyncWallet` 的 `UNLOCKED_ROUTES` 增 `/addresses`。
- `WalletDashboard.tsx` 重写为 V2 内容：header（`总览` + 钱包名 + 网络/同步/peer 胶囊）、左列（余额卡：总额/可发送/待确认 + 近 30 天收款/发送/待确认三格；最近交易表：对方/类型/时间/状态/金额）、右列（快捷操作 2×2；同步卡：进度条 + 阶段 + peers）；数据来自 `listRecentTransactions(60)`、`listContacts`、`listAddresses`、`getNetworkInfo`。
- 隐藏页内返回箭头：`SendHeader`、`ReceiveTransaction`、`ActivityPage`、`SettingsPage`、`ContactsPage`、`ChangePassword` 的返回按钮加 `data-back`，`App.css` 用 `.app-shell [data-back]{display:none}` 统一隐藏。
- 新增 i18n 键（en/zh 各 272 键）：`nav.*`、`shell.lock`、`dash.*`（overview/spendable/last30*/quickActions/sync/phase*/recent/col*/fullySynced 等）、`addresses.*`（title/mine/newAddress/used/unused/receivedCount/editLabel/openContacts 等）。

验证：`tsc --noEmit` exit 0；`electron-vite build` 通过；1280×860 截图 `shots/v2-dashboard4.png`（左右两列）、`shots/v2-send.png`、`shots/v2-receive.png`、`shots/v2-activity.png`、`shots/v2-addresses.png`、`shots/v2-settings.png`；切换页面滚动位置复位、页内返回箭头不再出现；i18n 校验 en/zh 各 272 键、缺失 0。

### 2.11 “待确认”口径修正（交易推导）

用户反馈：有未确认交易时仪表盘“待确认”仍显示 0。原因有两层：

- `getWalletsStats` 原用 `getBalance('default',1) - getBalance('default',0)`：只覆盖 `default` 账户，且 `CalculateAccountBalances(...).Spendable` 只累加 spendable 输出，未确认收款若落在其他账户、或未确认支出没有找零，差值即为 0。
- 仪表盘对该差值取 `Math.max(0, …)`，待确认支出（负值）被吞掉。

修复：

- `manager-service.ts`：余额改用 `getBalance('*', 1/0)`，覆盖全部账户。
- `WalletDashboard.tsx`：待确认金额改由交易列表推导——遍历 `listRecentTransactions(60)`，`confirmations === 0` 的 `received` 累加金额、`sent` 累加 `amount + fee`，得到 `incoming/outgoing/net/count`；存在 0 确认交易时用 `net`，否则回退到余额差。余额卡顶部提示按 `net > 0` 显示“待确认 +X PRL”；“待确认”单元格显示带符号净值（负值红），下方小字分解“入账 +X · 支出 -Y”。
- i18n 新增 `dash.pendingIn` / `dash.pendingOut`。

验证：`tsc --noEmit` exit 0、`electron-vite build` 通过；因测试钱包无资金，未用真实 0 确认交易做端到端验证，逻辑为纯前端推导（`confirmations` 字段来自 oyster `listalltransactions`）。打包因用户正在运行旧 exe、`dist` 被占用，改输出到 `dist-pending/` 并复制到 `release/`。

### 2.12 挖矿奖励的“未成熟”（immature coinbase）显示

用户澄清：要看的不是“发出去的未确认”，而是“挖出来的币未成熟”。

链侧规则（`repo/node/chaincfg/params.go` 所有网络 `CoinbaseMaturity: 100`；`repo/wallet/wallet/wallet.go`）：

- coinbase 输出在 100 个确认前不可花费，`Balances.ImmatureReward` 单独统计；`listtransactions` 中该类别为 `"immature"`，满 100 确认后类别变 `"generate"`，且 `Generated` 字段标记 coinbase。
- `getUnconfirmedBalance` = `Total - Spendable`（未成熟 + 未确认之和），`getBalance` 不单独返回未成熟。

修复与实现：

- `transaction-formatter.ts`：**关键 bug** —— `immature` 类别原本未纳入 `isReceived`，挖矿奖励被当成 `sent`（显示为支出）。已加入 `tx.category === 'immature'`。
- `confirmations.ts`：新增 `COINBASE_MATURITY = 100`、`isImmatureMiningReward(confirmations)`。
- `WalletDashboard.tsx`：`mining` memo（`generated && 未成熟` 累加金额、记录最大剩余确认数）；余额卡显示“挖矿未成熟 +X PRL（还需 N 个确认）”；统计格在有未成熟时变 4 列，新增“未成熟（挖矿）”格。
- `ActivityPage.tsx`：列表徽标对 coinbase 显示“未成熟 N/100”（琥珀）或“已成熟”（绿）；详情弹层确认数改为 `N / 100` 与按 100 计算的进度条。
- i18n 新增 `dash.immatureLabel/immatureLine/immatureHint`、`activity.immature/mature/matureHint`。

验证与产物：`tsc --noEmit` exit 0、i18n 280 键无缺失、`electron-vite build` 通过；`electron-builder --win portable --config.directories.output=dist-mining` 成功，产物 **94,018,795 B / SHA-256 `B02B42BAE4FBE08425FD4DC096B3002F75D7675758EB411E59BFD25672206592`**。因 `release\Pearl-Wallet-3.0.0-portable.exe` 正被运行中的旧版占用，复制时另存为 `release\Pearl-Wallet-3.0.0-portable-mining.exe`（同 hash）；关闭旧版后可覆盖原文件名。

**首个包实际看不到“未成熟”格子的根因（2.12a）**：用户反馈统计格里没有这一格。排查发现 oyster 的 `listtransactions` **不返回 `generated` 字段**——`repo/wallet/rpc/jsonrpc/methods.go:800` 明确写着 `// TODO: Add a "generated" field to this result type.  "generated":true`，真正的赋值 `//Generated: blockchain.IsCoinBaseTx(&details.MsgTx)` 也是注释掉的。因此 `formatTransaction` 里 `generated: tx.generated || false` 恒为 `false`，`mining` 永远算不到任何记录。

修复：

- `transaction-formatter.ts`：新增 `category` 透传，`generated: tx.generated || tx.category === 'generate' || tx.category === 'immature'`（用类别推导，绕开缺失字段）。
- `types/transaction.ts`：新增可选 `category?: string`。
- `WalletDashboard.tsx`：新增 `hasMining = history.some(tx => tx.generated)`；统计格条件从 `mining.count > 0` 改为 `showMiningCell = mining.count > 0 || hasMining`，即使挖矿奖励全部成熟也保留“未成熟（挖矿）”一列（显示 0 / “没有未成熟奖励”）。
- i18n 新增 `dash.immatureNone`（en: `None immature` / zh: `没有未成熟奖励`）。
- 用 Node 直接跑编译后的 `formatTransaction` 做单测：`immature` → `type=received, generated=true, category=immature`；`generate` → `generated=true`；`send` → `generated=false`。

产物（2.12a）：`electron-builder --win portable --config.directories.output=dist-mining2`，**94,019,132 B / SHA-256 `C618C90D3A0966415013AE9D7C69E6F53F36879D4FC340881363260237548799`**，复制为 `release/Pearl-Wallet-3.0.0-portable-v2.exe`。

### 2.13 启动体验：启动画面 + 免安装 zip（P1 第六项）

用户反馈“开启速度很慢”。实测（同一台机器，从双击到主窗口出现）：

| 形态 | 首次 | 二次（解压目录已存在） |
|---|---|---|
| 单文件便携版 exe | 13.6 s | 12.0 s |
| 解压后的 `Pearl Wallet.exe` | 4.6 s | 4.6 s |

结论：慢的主要不是应用代码，而是 **portable 目标每次启动都要把 ~94 MB 内容解压到 `%TEMP%`**（`unpackDirName` 缓存后仍会重新解压，只省约 2 s）。

改动：

- `src/main/index.ts`：新增启动画面 `createSplashWindow()`（360×200、无边框、置顶、不占任务栏、内联 HTML：P 徽标 + “Pearl Wallet” + spinner + “正在启动，首次启动需要几秒…”），`whenReady` 先显示 splash，主窗口 `ready-to-show` 时销毁（`dismissSplash()`）；同时保留原有的单实例、窗口、Before-quit 回收逻辑。
- `electron-builder.json`：`portable.unpackDirName = "PearlWallet-3.0.0"`。
- 交付形态调整：新增 **免安装 zip**（`release/Pearl-Wallet-3.0.0-windows-x64.zip`，解压后直接运行 `Pearl Wallet.exe`），启动约 **4.6 s**，且 splash 在进程启动后约 1.5 s 内出现。

验证：`tsc --noEmit` exit 0、`electron-vite build` 通过；启动画面截图 `shots/splash.png`（通过 CDP 抓取 splash 的 `data:` 页面，非桌面截屏）；zip 内文件与 `dist-v3/win-unpacked` 一致。

### 2.14 收尾：图标、菜单、版本与一键出包（P1 第七项）

- **应用图标**：新增 `apps/apps/pearl-desktop-wallet/resources/icon.png`（512×512，深色圆角方块 + 白色 P，与侧栏徽标一致）。此前该文件缺失，打包日志一直是 `default Electron icon is used`；现在 `electron-builder.json` 的 `icon` 已能取到，exe 与窗口不再用 Electron 默认图标。
- **系统菜单**：打包版执行 `Menu.setApplicationMenu(null)`，去掉 Electron 默认的英文 File/Edit/View/Window/Help；开发态保留默认菜单，方便 DevTools 快捷键。
- **版本**：`package.json` 从 3.0.0 升到 **3.0.1**（收尾版），About 页显示同一版本。
- **一键出包**：新增 `tools/build-release.ps1`，一条命令完成 `tsc` → `electron-vite build` → `electron-builder --win portable` → 复制 exe 到 `release/` → 用 `tar` 打 zip → 打印大小与 SHA-256。
- **产物**（3.0.1，均为本次重新构建）：
  - `release/Pearl-Wallet-3.0.1-portable.exe`：94,026,459 B，SHA-256 `3B5D450E3713008FAA82827FD051560C3F9882870D35BA9645774340C69C1911`
  - `release/Pearl-Wallet-3.0.1-windows-x64.zip`：153,934,029 B，SHA-256 `98736C57CB01B02FCC18D3E6427E0A5E03FFB809611A16E081D9D13A7F184C7C`
- **验证**：`tsc --noEmit` exit 0；用 `dist-release/win-unpacked/Pearl Wallet.exe` 启动冒烟，`window.getVersion()` 返回 `3.0.1`、`document.lang=zh-CN`、落在 `#/unlock`，中英文与解锁流程正常。

### 2.15 启动失败提示与手动刷新（3.0.2，P1 第八项）

- **启动失败横幅**（`src/renderer/src/pages/WalletUnlock.tsx`）：解锁时若钱包进程起不来（端口被占、二进制缺失、启动超时），不再显示成“密码错误”，而是弹出琥珀色横幅：标题“钱包节点没有启动”、说明“可能是端口被占用，或上一次的节点没有完全退出”、原始错误文本（`Cannot start the wallet daemon: …`）、以及全宽“重启钱包”按钮（调 `manager.restartWallet()`，重启后刷新钱包占用状态）。
- **仪表盘手动刷新**（`src/renderer/src/pages/WalletDashboard.tsx`）：标题右侧新增“刷新”按钮（刷新中图标旋转），窗口重新获得焦点时自动刷新；刷新覆盖同步进度、余额与最近交易。
- **i18n**：新增 9 个键（`unlock.startupTitle/startupHint/restartWallet/restarting/retry`、`dash.refresh/refreshing/updatedAt/refreshFailed`），en/zh 各 290 键、缺键 0。
- **版本**：3.0.1 → **3.0.2**。
- **产物**（3.0.2）：
  - `release/Pearl-Wallet-3.0.2-portable.exe`：94,027,443 B，SHA-256 `E1F5AF30A90FCB35E0CA8014C9637517843ACB9156EFDEF4C42B86324204BB7B`
  - `release/Pearl-Wallet-3.0.2-windows-x64.zip`：153,936,701 B，SHA-256 `34C1DB8A9DE4C309E958DC5473526AC867AB06F26D03C46A73C54601939A30AF`
- **便携版解压目录按版本隔离**（`portable.unpackDirName = "PearlWallet-3.0.2"`）：修复固定目录名导致“新 exe 复用旧版本解压内容”的问题——之前 3.0.2 的 exe 启动后实际跑的是 3.0.1 的 `app.asar`（实测 `getAppInfo().version` 仍为 3.0.1），改为按版本命名后首次解压到新目录，版本校验通过。
- **验证**：`tsc --noEmit` exit 0；打包版以隔离 userData 启动，`getAppInfo().version = "3.0.2"`、落在 `#/unlock`、`lang=zh-CN`；打开测试网钱包后仪表盘右上角出现“刷新”按钮（`shots/v3-dashboard-refresh2.png`）；启动失败横幅未能在本机复现（需要真实端口冲突，且本应用会优先回收自有进程），以代码路径与构建验证为准。

### 2.16 发送金额与选币联动（3.0.3）

- **背景**：用户反馈“实际想转 4.x，只发出 1.1486”。链上核对：`74b473a4…` 只花了一个 1.15160319 的 UTXO，金额 `1.14860319 = 1.15160319 − 0.003`（300 vB × 1e-5 的预留手续费），即当时点“MAX”填出的值；确认页显示的也是这个数。
- **自动选币**（`src/renderer/src/lib/coin-selection.ts`）：`selectCoinsForAmount(utxos, amount, feeReserve)` 按金额升序贪心，累计覆盖 `amount + feeReserve`；覆盖不了返回空数组。
- **发送页联动**（`src/renderer/src/pages/send-transaction/SendTransaction.tsx`）：`selectionMode`（auto/manual）；输入金额变化即自动选币；`MAX` 仍为“可用 − 预留手续费”，并同步自动选币；手动勾选后若输入金额大于选中合计，红字提示 `send.selectionShort`（已选 X / 需要 Y）并禁用发送；金额大于全部可用时提示 `send.insufficient`（扣除手续费后可用 X PRL）；金额框实时显示校验结果，`SendButton` 以实时校验结果禁用。
- **金额汇总**（`src/renderer/src/pages/send-transaction/SendSummary.tsx`）：预览下方新增“发送金额 / 预计手续费 / 合计”三行。
- **选币提示**（`src/renderer/src/pages/send-transaction/CoinControl.tsx`）：自动选择时显示“已自动选择 N 个 UTXO · X PRL”。
- **i18n**：新增 `send.autoSelected`、`send.selectionShort`、`send.summaryAmount/summaryFee/summaryTotal`、`send.invalidAmount/invalidAddress/addressFormat/insufficient`；en/zh 各 299 键、缺键 0。
- **版本**：3.0.2 → **3.0.3**；`portable.unpackDirName = "PearlWallet-3.0.3"`。
- **验证**：
  - 纯逻辑：`node tools/test-coin-selection.mjs` 5 例通过（1 PRL 选 0.05+1.1516；3.5 全选；4 返回空；0 返回空；最小优先）。
  - UI（开发态，CDP，空钱包）：输入 1 出现“发送金额 / 预计手续费 / 合计”；输入 4 出现中文“可发送余额不足：扣除手续费后可用 0 PRL”且发送按钮 `disabled:true`。
  - `tsc --noEmit` exit 0；`electron-vite build` 通过；3.0.3 便携版冒烟 `getAppInfo().version = "3.0.3"`、`lang=zh-CN`。
- **未验证**：有真实 UTXO 时“自动勾选”的视觉表现（测试钱包无币）；建议用测试网小额自转账复核。
- **产物**（3.0.3）：
  - `release/Pearl-Wallet-3.0.3-portable.exe`：94,024,341 B，SHA-256 `5E67860DEF4C4457D45C3C25D667D96F9C51476F87B1E80AE5954BD482F6B581`
  - `release/Pearl-Wallet-3.0.3-windows-x64.zip`：153,935,852 B，SHA-256 `656DDE099A7DE00B6744B87D52B45E24A4EC97D470CC8422F6D43BEE06EF38EA`

## 3. 验证结果（开发态 + 打包态）

| 用例 | 结果 |
|---|---|
| `tsc --noEmit` | 通过（exit 0） |
| `electron-vite build` | 通过（4641 modules） |
| 打包（electron-builder portable） | 通过，产出 94 MB 单 exe |
| 打包版启动 | 通过，渲染解锁页，`window.appBridge` 正常注入 |
| 测试网建钱包（12 词） | 通过，oyster 以 `--testnet2 --rpclisten 127.0.0.1:8336` 拉起 |
| 地址列表 / 新地址 / 备注 | 通过（备注持久化，重启后仍在） |
| 解锁（错误密码 / 正确密码） | 错误密码返回 `invalid passphrase for master private key`；正确密码解锁成功 |
| 锁钱包 | 通过，进程退出、端口释放、`currentWallet` 清空 |
| 重启钱包（Restart wallet） | 通过，进程重建、地址列表恢复 |
| 退出清理 | 通过，关闭窗口后 oyster 退出、端口释放（日志确认） |
| 端口占用保护（官方钱包在 8335） | 通过：`pick another port` 错误，官方进程与 RPC 不受影响 |
| 不同安装的 oyster 占用端口 | 通过：所有权校验跳过回收，进程存活 |
| 创建/导入同名钱包 | 通过：`A wallet named "demo" already exists...`，原钱包未动 |
| 与官方版同时运行 | 通过：独立 userData，单实例锁互不影响 |
| 地址簿：新增/列表/重复地址 | 通过：重复被拒绝（`already saved as "Alice"`） |
| 地址簿：编辑/删除/排序 | 通过：`touch` 后排最前；删除后列表更新 |
| 地址簿：重启持久化 | 通过 |
| 地址簿：非法地址 | 通过：`not a valid Pearl address for the current network` |
| 选币：UTXO 列表 | 通过：`listUnspent(0)` 返回 `[]`，发送页显示空态 |
| 自定义费率：输入与 clamp | 通过：输入 0.02 → 显示 0.01 PRL（截断提示） |
| 选币发送（锁未选中币 → sendmany → 解锁） | **未实测**（测试钱包无 UTXO） |
| 共用钱包检测 | 通过：`{smoke:{inUse:true,pid:64024}}`，徽标显示 |
| 共用钱包打开拦截 | 通过：`selectWallet` 返回 already open in another Pearl app |
| 占用解除后可正常打开 | 通过（新 pid） |
| 设置页：中英切换与持久化 | 通过：`lang` 与文案实时切换，重启保持 |
| 设置页：数据路径与打开目录 | 通过 |
| 交易元数据：备注/标签读写 | 通过：`setTxNote`/`setTxTags`/`listTxMeta` 往返一致 |
| 交易元数据：真实交易展示与 CSV 落盘 | **未实测**（无余额；保存对话框在自动化环境被拒绝） |
| 确认数三态徽标 / 详情进度条 | 通过（合成数据）：0→待确认、3/6、8→已最终确认；进度条满格转绿 |
| 确认数随新区块自动刷新 | 代码路径已接；测试网头同步停滞，未观察到真实区块触发 |
| 交易按地址归类 | 通过（合成数据）：按地址分组、组头名字（地址备注/联系人名）+ 短地址 + 联系人备注、组头汇总、复制地址、“全部/按地址”切换、行内显示名字 |
| 费率单位（PRL/kB → PRL/vB） | 通过：`estimateFee(1)=0.0000448`、`(10)=5.03e-8`；发送页无截断误报，标签为“费率（PRL / vB）” |
| V2 主界面（左侧一级导航 + 右侧内容） | 通过：6 个一级导航（总览/收款/付款/交易记录/地址管理/设置）切换、当前项高亮、切页滚动复位、页内返回箭头隐藏 |
| 地址管理页（收款地址 + 联系人） | 通过：列出 3 个测试地址（未使用/备注）、新建地址、行内备注编辑、联系人汇总与跳转 |
| V2 仪表盘（余额卡/月度统计/快捷操作/同步卡/最近交易） | 通过（1280×860 截图）；数据为空时显示 0/空态，同步阶段与 peers 正常 |
| “待确认”由交易列表推导 | 代码路径已验证（`tsc`/build）；测试钱包无 0 确认交易，未做端到端实测 |
| 挖矿奖励不显示为支出（`immature` 分类） | 通过（代码层）：`transaction-formatter` 将 `immature` 归入 `received`；无矿工钱包可端到端复现 |
| 挖矿未成熟展示（仪表盘卡片/统计格/列表徽标 N/100） | 通过（`tsc`/build）；依赖 `generated && confirmations < 100`，测试钱包无挖矿奖励，未做真实数据截图 |
| `generated` 缺失的兜底（按 category 推导） | 通过（单测）：`immature`→`received+generated`、`generate`→`generated`、`send`→`generated=false` |
| 统计格“未成熟（挖矿）”始终对矿工可见 | 通过（代码层）：`hasMining` 为真即渲染该格，全部成熟时显示“没有未成熟奖励” |

截图：`shots/contacts2.png`、`shots/send2.png`、`shots/send-coincontrol2.png`、`shots/packaged-send-a2.png`、`shots/packaged-contacts2.png`、`shots/packaged-send2.png`、`shots/unlock-inuse.png`、`shots/settings-zh.png`、`shots/settings-en.png`、`shots/dash-zh2.png`、`shots/send-zh.png`、`shots/contacts-zh.png`、`shots/activity-empty.png`、`shots/conf-detail.png`（列表三态徽标 + 详情 3/6 进度条）、`shots/activity-grouped2.png`（按地址视图 + 联系人名/备注）、`shots/activity-flat.png`（全部视图）、`shots/send-fee-fixed.png`（费率单位修正后的发送页）、`shots/v2-dashboard4.png`（V2 主界面）、`shots/v2-send.png`、`shots/v2-receive.png`、`shots/v2-activity.png`、`shots/v2-addresses.png`、`shots/v2-settings.png`。

## 4. 已知问题 / 风险

1. **测试网头同步停滞（未解决，非本次改动引入）**：测试网钱包连上 6–8 个 peer、`best_peer_height ≈ 163,160`，但 `header_height` 长期为 0，`block_headers.bin` 停在 108 B。官方 v1.5.8 的 oyster 直接以 `--testnet2` 运行同样复现（`Fetching set of headers from tip (height=0)` 后 peer 陆续 `Lost peer`），判断为测试网 / SPV 头同步的上游问题，需单独立项。
2. 沙箱内没有 Go / git，无法在本机编译 oyster；要改 Go 侧（如新增 `listaddresses`/`bumpfee`）需先装 Go 工具链。
3. exe 未签名：分发前需说明 SmartScreen 提示，有条件再买代码签名证书。
4. 未做 macOS / Linux 产物与 arm64（按用户要求）。
5. 主网实盘交易（发送、找零、手续费、确认）未用真实资金验证；建议先用小额地址走一遍。
6. 应用图标仍是 Electron 默认（`resources/icon.png` 不存在）。
7. 选币发送未用真实 UTXO 验证。
8. 交易备注/标签只对已有交易生效；真实交易展示与 CSV 落盘未在无资金环境下验证。`shots/conf-*.png` 使用临时合成数据（已从代码移除），仅用于验证确认数渲染。
9. 应用菜单（File/Edit/View 等）与部分原生提示仍是英文。
10. 交易按地址分组的截图使用 6 条合成交易（3 个地址，已从代码移除夹具），真实钱包无资金；分组在有真实数据后需再确认一次。
11. 挖矿“未成熟”统计基于 `listRecentTransactions(60)`（最近 60 条）；矿工若在 100 个确认窗口内交易超过 60 条，未成熟总额可能少算。
12. 总余额来自 `getBalance('*', 1)`，链侧实现按确认数累加、可能包含未成熟 coinbase；因此“可发送”可能高于实际可花费金额，真正可用性以发送时的钱包校验为准。

## 5. 下一步（P1 优先级）

已完成：地址簿（2.1）、选币 + 自定义费率（2.2）、共用钱包提示（2.3）、安全收口（2.4）、设置 + 中英切换（2.5）、交易备注/标签/搜索/CSV（2.6）、确认数（2.7）、交易按地址归类（2.8）、费率单位统一（2.9）、V2 主界面（2.10）、待确认口径（2.11）、挖矿未成熟显示（2.12）、启动画面 + 免安装 zip（2.13）、图标/菜单/版本/一键出包（2.14）。

接下来：

- 代码签名（需证书）；签名后 SmartScreen 提示才会消失。
- 用真实资金做一笔小额自转账，验证收款→余额→发送→确认整条链路（含确认数随区块变化）。
- RBF/CPFP（依赖上游 Go 接口）、PSBT 离线签名。
- 测试网头同步问题的单独排查（可对比 v1.6.x 或更换 peer）。
- 便携模式（数据跟 exe 走）仍搁置，方案见 `docs/portable-mode-design.md`。
