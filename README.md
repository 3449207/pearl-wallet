# Pearl Wallet — Desktop Refactor

Pearl Network 桌面钱包的重构/扩展版，基于官方仓库
[`pearl-research-labs/pearl`](https://github.com/pearl-research-labs/pearl) 的桌面端（`apps/apps/pearl-desktop-wallet`）与钱包守护进程（`wallet/`，Oyster）。

本仓库是上游 monorepo 的**子集 + 修改**，只保留桌面钱包运行所需的部分（Electron 前端、Go 钱包/SPV 源码），不包含上游的挖矿、zk-PoW、Python 工具等模块。

> 未做第三方安全审计，请先用小额资金试用。

## 相对上游的主要改动

- **启动与共存**：独立 userData，避免与官方版单实例锁冲突；主网/测试网端口分离（8335 / 8336）；只回收本安装启动的 oyster 进程（按 bin 目录与 PID 归属判断），不会误杀官方钱包；退出时停进程并回收端口；网络选择持久化；新增启动画面。
- **同步排障**：显示 `connections` 与 peer 数；无 peer / 同步出错时给出横幅与“重试同步 / 重启钱包”。
- **安全**：移除 `walletpass` 常量兜底，创建/导入/启动三层校验密码 ≥ 8 位；解锁时长上限 8 小时。
- **收款地址**：默认复用当前地址，手动“新建地址”才派生；地址列表带使用状态与本地备注，隐藏找零地址。
- **地址簿**：联系人的增删改查，发送页药丸选择，向陌生地址发送前二次确认。
- **发送**：选币（coin control，`lockunspent` + `sendmany`）、自定义费率、费率上下限 clamp、手续费单位统一（Blockbook 的 PRL/kB 与 vB 互转）。
- **交易**：备注/标签（本地存储）、搜索与标签过滤、“全部 / 按地址”分组、CSV 导出、确认数徽标（0 / N–6 / 已最终确认）、coinbase 未成熟（100 确认）徽标。
- **界面**：V2 布局（左侧一级导航：总览 / 收款 / 付款 / 交易记录 / 地址管理 / 设置），中英双语，深浅色沿用原设计；自带 512×512 应用图标，打包版去掉了 Electron 默认的英文菜单栏，并加了启动画面。
- **构建**：Windows 便携版（portable）与免安装 zip；一条命令出包（`tools/build-release.ps1`）；macOS/Linux 配置保留但未验证。

详细设计与验收记录见 [`docs/`](docs/)：

- [`docs/pearl-wallet-spec-v1.md`](docs/pearl-wallet-spec-v1.md) — 功能/接口规格
- [`docs/P0-acceptance.md`](docs/P0-acceptance.md) — 改动清单与验证记录
- [`docs/dashboard-redesign-options.md`](docs/dashboard-redesign-options.md) — 主界面三版设计
- [`docs/portable-mode-design.md`](docs/portable-mode-design.md) — 便携模式方案（未实施）

## 目录结构

```
apps/                        # pnpm workspace（Electron 应用与共享 UI 组件）
  apps/pearl-desktop-wallet/ # 桌面钱包（主程序）
  packages/ui/               # 共享组件与设计 token
wallet/                      # Oyster 钱包守护进程 + JSON-RPC + oystercli
spv/                         # SPV（neutrino）头同步
node/                        # 节点/链参数/connmgr 等钱包依赖的最小集合
version/                     # 版本号包
```

## 构建

前置：Node.js ≥ 22、pnpm ≥ 8、Go ≥ 1.26（仅当需要从源码构建 oyster）。

```bash
# 1) 安装前端依赖（在 apps/ 下）
cd apps && pnpm install

# 2) 准备 oyster 二进制（二选一）
#    a. 从官方 release 下载 pearl-windows-amd64-*.zip，解压后放：
#       apps/apps/pearl-desktop-wallet/bin/oyster-windows-x64.exe
#    b. 用上游 Taskfile 从源码构建：task build:blockchain

# 3) 开发
pnpm --filter @pearl/pearl-desktop-wallet dev

# 4) 打包（Windows 便携版 + 免安装 zip）
powershell -ExecutionPolicy Bypass -File tools/build-release.ps1
```

产物在仓库外的 `release/` 目录：`Pearl-Wallet-<version>-portable.exe` 与 `Pearl-Wallet-<version>-windows-x64.zip`（后者解压即用，启动约 4.6 s，推荐）。

`electron-builder.json` 中默认使用本地 `electronDist` 与镜像配置，按自己的网络环境调整。

## 与上游的关系

- 上游：https://github.com/pearl-research-labs/pearl （ISC License，版权归 Pearl Research Labs）
- 本仓库：在上述代码基础上做的桌面端重构，修改部分同样以 ISC 发布。
- 上游的 `README`、`Taskfile`、安装脚本等未包含在本子集中。

## 已知限制

- Windows 未签名，首次运行会有 SmartScreen 提示（应用图标已补齐，不再是 Electron 默认图标）。
- 主网真实资金链路（发送/找零/确认）尚未做端到端验收。
- 便携模式（数据跟随 exe）未实现；数据仍在 `%APPDATA%` 与 `~/.pearl-wallet`。
- 测试网 SPV 头同步存在停滞问题（上游同样复现）。
- Android/macOS/Linux 未构建验证。
