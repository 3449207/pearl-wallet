# Pearl Wallet Desktop（重构扩展版）· Pearl Wallet Desktop (Refactor)

> 中文 | [English](#english)

基于 [pearl-research-labs/pearl](https://github.com/pearl-research-labs/pearl) 官方桌面钱包的**重构扩展版**：Electron 界面 + 内置 Oyster 钱包守护进程（Go）。
A **refactor / extension** of the official [pearl-research-labs/pearl](https://github.com/pearl-research-labs/pearl) desktop wallet: Electron UI on top of the bundled Oyster wallet daemon (Go).

**版本 Version:** 3.0.1 · **平台 Platform:** Windows x64 · **许可 License:** ISC（保留上游版权 / upstream copyright retained）

---

## 中文

### 这是什么

上游官方钱包由两部分组成：Electron 桌面壳 + `oyster`（btcwallet 派生的 HD 钱包守护进程，JSON-RPC）。本项目在**不修改 Go 内核**的前提下，重做了桌面壳的启动、同步、地址、发送、交易、安全和界面，并补上了官方版缺失的一批功能。

### 截图

| 总览 Overview | 发送 Send |
|---|---|
| ![overview](docs/screenshots/dashboard.png) | ![send](docs/screenshots/send.png) |

| 地址管理 Addresses | 交易记录 Activity |
|---|---|
| ![addresses](docs/screenshots/addresses.png) | ![activity](docs/screenshots/activity.png) |

启动画面 / Splash: ![splash](docs/screenshots/splash.png)

### 与官方版相比做了什么

- **启动与共存 (startup & coexistence)**：独立 `userData`（`%APPDATA%\PearlWalletRefactor`），不再被官方版单实例锁挡住；主网/测试网端口分离（8335 / 8336）；只回收本安装 `bin/` 下或本实例自己 spawn 的 `oyster`，绝不误杀官方钱包；退出时停进程并回收端口；网络选择持久化；启动画面。
- **钱包与安全 (wallet & security)**：密码最少 8 位；解锁时长上限 8 小时（移除 "Until lock"）；移除 `walletpass` 常量兜底；导入同样校验；某个钱包已被另一进程打开时给出提示并阻止重复打开。
- **收款 (receive)**：默认复用当前地址，显式"新建地址"才派生；地址列表含使用状态与本地备注；只显示有收到过款/有备注/手动生成过的地址（隐藏找零地址）。
- **发送 (send)**：地址簿联系人（可点选带入）；向陌生地址发送时二次确认；选币（coin control，`lockunspent` + `sendmany`）；三档费率 + 自定义费率；单位统一为 PRL/vB（内部转成 `sendmany` 需要的 PRL/kB）。
- **交易 (transactions)**：确认数与最终性三态（待确认 / N–6 / 已最终确认）；挖矿 coinbase 的"未成熟 N/100"；备注与标签（本地存储）；按 txid/地址/备注/标签搜索；"全部 / 按地址"两种视图与按地址汇总；CSV 导出；重新广播 / 本地移除。
- **界面 (UI)**：V2 布局（左侧一级导航：总览 / 收款 / 付款 / 交易记录 / 地址管理 / 设置），中英双语，设置中心（语言、默认费率、网络、RPC、数据目录、版本与检查更新），512×512 应用图标，打包版去掉 Electron 默认英文菜单。

### 快速开始（使用者）

1. 下载 `Pearl-Wallet-3.0.1-windows-x64.zip`（推荐）或 `Pearl-Wallet-3.0.1-portable.exe`。
2. zip 解压到任意目录，双击 `Pearl Wallet.exe`；单文件版首次启动会自动解压，约 12–14 秒（zip 版约 4.6 秒）。
3. 数据位置：
   - 应用数据（Electron 缓存/日志/本地备注/地址簿）：`%APPDATA%\PearlWalletRefactor`
   - 钱包文件：`~/.pearl-wallet/wallet-data/<钱包名>`（与官方版共享，因此应用内会提示"只能由一个程序打开"）

> **安全提示**：exe 未做代码签名，Windows SmartScreen 会提示"未知发布者"。请核对下载包的 SHA-256（见 Release 说明）后再运行。

### 从源码构建

前置：Node.js ≥ 22、pnpm ≥ 10；如需自行编译 `oyster` 还需要 Go ≥ 1.26 与 Task。

```bash
# 1) 安装前端依赖
cd apps
pnpm install

# 2) 准备 oyster 守护进程（二选一）
#    2a. 直接取官方 Release 里的 Windows 包
#        https://github.com/pearl-research-labs/pearl/releases/tag/v1.5.8
#        解压后把 oyster.exe 复制为：
#        apps/apps/pearl-desktop-wallet/bin/oyster-windows-x64.exe
#    2b. 或自行编译（需要 Go）
#        task build:blockchain   # 产出 bin/ 下的 oyster / pearld / prlctl

# 3) 开发模式
pnpm --filter @pearl/pearl-desktop-wallet dev

# 4) 打 Windows 包（便携 exe + 免安装 zip）
powershell -ExecutionPolicy Bypass -File tools/build-release.ps1
```

产物输出到仓库外的 `release/` 目录。

### 目录结构

```
apps/                     前端 monorepo（pnpm + Turborepo）
  apps/pearl-desktop-wallet/  Electron 钱包（主进程 / preload / React 渲染层）
  packages/ui/                共享 UI 组件与设计 token
wallet/                   Oyster 钱包守护进程 + oystercli（Go）
spv/                      SPV 同步（neutrino）
node/                     节点与链参数
docs/                     规格、验收记录、设计稿
```

### 与上游项目的关系

- 本仓库是**衍生作品**，不是 GitHub Fork：它不包含上游的完整提交历史，只保留了与本应用相关的一个子集（约 400 个文件）。因此 GitHub 页面不会显示 "forked from" 徽标。
- 上游仓库：[pearl-research-labs/pearl](https://github.com/pearl-research-labs/pearl)
- 参考版本：上游 `master` @ [`c205b5e`](https://github.com/pearl-research-labs/pearl/commit/c205b5e5737f4ba5a82b37464a9b46d1860519a9)（2026-12-05）；本仓库的 Go 侧代码取自其 2026-12-04 的快照
- **上游 2026-12-05 合并了桌面端安全加固 PR [#573](https://github.com/pearl-research-labs/pearl/pull/573)**（钱包路径、外部链接、RPC 凭据文件、窗口加固），本仓库尚未全部合入，见“已知限制”
- 内置守护进程来源：上游 Release [v1.5.8](https://github.com/pearl-research-labs/pearl/releases/tag/v1.5.8) 的 `pearl-windows-amd64-v1.5.8.zip`（`oyster.exe` 原样使用，未改动）。
- 本仓库的 `wallet/`、`spv/`、`node/`、`version/` 与上游同源，仅做了极少量的构建/兼容性调整；桌面壳 `apps/apps/pearl-desktop-wallet` 是本项目的主要改动。
- 许可证沿用上游 ISC，版权声明保留在 `LICENSE`。

**同步上游改动**：由于不是完整历史，建议用 `git remote add upstream ...` 后 `git fetch upstream`，再按文件 diff/cherry-pick，不要直接 merge。

**想贡献回上游**：改动若对官方版也有价值，请在 `pearl-research-labs/pearl` 提 PR；本仓库可作为补丁来源。

### 已知限制

- Windows 未签名（SmartScreen 会提示）；macOS/Linux 打包配置保留但未验证。
- 主网真实资金链路尚未跑通（收款 → 余额 → 发送 → 找零 → 确认数递增）；所有验证在测试网空钱包上完成。
- RBF/CPFP、PSBT 离线签名未实现（上游 Oyster 无 `bumpfee`）。
- 测试网 SPV 头同步存在停滞（官方二进制同样复现，属上游问题）。
- "便携模式"（数据跟着 exe 走）尚未实现，方案见 `docs/portable-mode-design.md`。
- 上游桌面端安全加固 PR [#573](https://github.com/pearl-research-labs/pearl/pull/573)（2026-12-05）尚未全部合并到本仓库。

### 文档

- 规格：`docs/pearl-wallet-spec-v1.md`
- 验收记录（含实测数据、产物 hash、已知问题）：`docs/P0-acceptance.md`
- 主界面设计稿：`docs/dashboard-redesign-options.md`、`docs/mockups/`

### 致谢

- [pearl-research-labs/pearl](https://github.com/pearl-research-labs/pearl)：上游钱包、节点与 SPV 实现
- [btcwallet](https://github.com/btcsuite/btcwallet) / [btcd](https://github.com/btcsuite/btcd)：Oyster 所基于的库
- [Electron](https://www.electronjs.org/)、[React](https://react.dev/)、[Tailwind CSS](https://tailwindcss.com/)

---

## English

### What this is

The official desktop wallet is an Electron shell around `oyster` (a btcwallet-derived HD wallet daemon speaking JSON-RPC). This project keeps the Go core untouched and rebuilds the desktop shell — startup, syncing, addresses, sending, transactions, security and UI — adding a set of features the official wallet does not have.

### Screenshots

See the table above (overview / send / addresses / activity / splash).

### What changed

- **Startup & coexistence**: dedicated `userData` (`%APPDATA%\PearlWalletRefactor`) so the official app's single-instance lock no longer blocks it; mainnet/testnet on separate RPC ports (8335 / 8336); orphan cleanup only touches `oyster` processes started from this install's `bin/` or by this instance; ports are released on quit; network choice persists; splash screen on launch.
- **Wallet & security**: password ≥ 8 chars; unlock capped at 8 hours ("Until lock" removed); the `walletpass` constant fallback is gone; the same validation on import; a wallet already opened by another process is flagged and cannot be opened twice.
- **Receive**: reuse the current address by default, derive a new one only on demand; address list shows used/remark state and hides change addresses.
- **Send**: address book contacts (tap to fill), second confirmation for unknown addresses, coin control (`lockunspent` + `sendmany`), three fee presets plus custom, fee unit normalized to PRL/vB (converted to the PRL/kB `sendmany` expects).
- **Transactions**: confirmation/finality badges (pending / N–6 / final), immature coinbase ("N/100" until maturity), per-tx notes and tags (local), search by txid/address/note/tag, "all / by address" views with per-address totals, CSV export, rebroadcast and local removal.
- **UI**: V2 layout (left nav: Overview / Receive / Send / Activity / Addresses / Settings), English + Chinese, a settings hub (language, default fee, network, RPC, data folders, version/update check), 512×512 app icon, and the default English Electron menu removed from packaged builds.

### Quick start (users)

1. Download `Pearl-Wallet-3.0.1-windows-x64.zip` (recommended) or `Pearl-Wallet-3.0.1-portable.exe`.
2. Unzip anywhere and run `Pearl Wallet.exe`; the single-file build self-extracts on each launch (~12–14 s vs ~4.6 s for the zip).
3. Data locations: app data in `%APPDATA%\PearlWalletRefactor`, wallets in `~/.pearl-wallet/wallet-data/<name>` (shared with the official wallet, so only one app can open a wallet at a time).

> **Security note**: the exe is unsigned, so Windows SmartScreen will warn about an unknown publisher. Verify the SHA-256 published with the release before running.

### Build from source

Requires Node.js ≥ 22 and pnpm ≥ 10; building `oyster` yourself also needs Go ≥ 1.26 and Task.

```bash
cd apps
pnpm install
# put oyster.exe at apps/apps/pearl-desktop-wallet/bin/oyster-windows-x64.exe
#   (download from https://github.com/pearl-research-labs/pearl/releases/tag/v1.5.8)
pnpm --filter @pearl/pearl-desktop-wallet dev
powershell -ExecutionPolicy Bypass -File tools/build-release.ps1
```

### Relationship to upstream

- This is a **derivative work, not a GitHub fork**: it carries a trimmed snapshot (~400 files) instead of the upstream commit history, so GitHub does not show a "forked from" badge.
- Upstream: [pearl-research-labs/pearl](https://github.com/pearl-research-labs/pearl)
- Reference revision: upstream `master` @ [`c205b5e`](https://github.com/pearl-research-labs/pearl/commit/c205b5e5737f4ba5a82b37464a9b46d1860519a9) (2026-12-05); the Go-side code here is a 2026-12-04 snapshot
- Upstream merged a desktop-wallet hardening PR [#573](https://github.com/pearl-research-labs/pearl/pull/573) on 2026-12-05 (wallet paths, external URLs, RPC credentials file, window hardening); it is **not fully merged here yet** — see Known limitations
- The bundled daemon is the unmodified `oyster.exe` from upstream release [v1.5.8](https://github.com/pearl-research-labs/pearl/releases/tag/v1.5.8).
- `wallet/`, `spv/`, `node/` and `version/` are the same code as upstream with only minor build/compat adjustments; the desktop shell under `apps/apps/pearl-desktop-wallet` is where most of this project's changes live.
- Licensed under the upstream ISC license; copyright notices are kept in `LICENSE`.

**Tracking upstream**: add it as `upstream` and diff/cherry-pick — a plain merge will not work because this repo has no shared history.

**Contributing back**: fixes that also benefit the official wallet are best sent as a PR to `pearl-research-labs/pearl`.

### Known limitations

Unsigned Windows build; macOS/Linux packaging untested; real-funds mainnet flow not yet exercised end-to-end; no RBF/CPFP or PSBT offline signing; testnet SPV header sync stalls (also reproducible with the stock upstream binary); portable mode (data next to the exe) is not implemented yet; upstream hardening PR [#573](https://github.com/pearl-research-labs/pearl/pull/573) is not fully merged here.

### Docs

- Spec: `docs/pearl-wallet-spec-v1.md`
- Acceptance record (measurements, artifact hashes, known issues): `docs/P0-acceptance.md`
- UI options: `docs/dashboard-redesign-options.md`, `docs/mockups/`

### Credits

Upstream [pearl-research-labs/pearl](https://github.com/pearl-research-labs/pearl), [btcwallet](https://github.com/btcsuite/btcwallet) / [btcd](https://github.com/btcsuite/btcd), [Electron](https://www.electronjs.org/), [React](https://react.dev/), [Tailwind CSS](https://tailwindcss.com/).
