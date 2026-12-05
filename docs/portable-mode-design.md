# Pearl Wallet 便携版整体方案（v1 草案）

> 状态：设计稿，待确认后实施。目标版本 3.0.0 基础上增量，不改变现有固定安装形态。
> 依据代码：`src/main/index.ts:30-38`（userData 覆盖）、`src/main/services/manager-service.ts:36`（`baseWalletDir = ~/.pearl-wallet/wallet-data`）、`src/main/services/metadata-store.ts`（metadata 落 userData）、`electron-builder.json:105-108`（portable target）、`src/main/config/network-config.ts`（mainnet 8335 / testnet 8336）。

## 1. 目标与非目标

目标：

1. **一个文件夹拷走就能用**：程序、钱包数据库、设置、地址簿、交易备注、日志全部在同一个目录树里；换台电脑插上即可打开原钱包。
2. **数据位置可选**：默认 exe 同级，也能在设置里指到移动硬盘/加密盘；选择结果用一个同级引导文件记住。
3. **安全默认**：便携模式下不做"永不锁定"，删除 `walletpass` 常量兜底，钱包文件丢失时只剩"强口令离线爆破"这一条（不可行）路径。
4. **与官方版明确隔离**：便携模式默认使用自己的 `wallet-data`，不再自动列出 `~/.pearl-wallet` 里的钱包；固定安装版保留现有"共用 + 占用提示"。

非目标：

- 不做云同步、不做跨设备实时同步；换机靠拷文件夹。
- 不做自动更新（便携版替换 exe 即可，数据目录不动）。
- 不改变 oyster 的加密格式；不提供无密码钱包。

## 2. 目录布局

```
<exeDir>\PearlWallet-data\          # 数据根（默认）
├─ portable.json                   # 引导配置（只放路径/网络/端口，不放密钥）
├─ wallet-data\                    # oyster 的 --appdata（隔离）
│  └─ <wallet>\<network>\wallet.db
├─ user-data\                      # Electron userData（Cache/GPUCache/Preferences/单实例锁）
├─ metadata\                       # settings/wallets/address-labels/address-book/tx-meta/utxo-meta
├─ logs\                           # main.log（5MB 轮转）
├─ backups\                        # 可选：导出的加密备份
└─ .wallet-lock                    # 数据目录互斥锁（pid/hostname/时间）
```

`<exeDir>` 的取法（关键）：

1. `process.env.PORTABLE_EXECUTABLE_DIR` —— electron-builder portable 注入，指向**原始 exe 所在目录**，不是 `%TEMP%` 解压目录；
2. 退化：`path.dirname(app.getPath('exe'))`（zip/文件夹版即程序目录）；
3. 开发态：仓库内 `pearl-desktop-wallet\PearlWallet-data.dev`（可用 `PEARL_WALLET_DATA_DIR` 覆盖，便于测试）。

## 3. 数据目录解析顺序

| 优先级 | 来源 | 说明 |
|---|---|---|
| 1 | `--data-dir=<path>` | 命令行最高优先，调试/多实例用 |
| 2 | `PEARL_WALLET_DATA_DIR` | 环境变量，CI/测试用 |
| 3 | `<exeDir>\PearlWallet-data\portable.json` 的 `dataDir` | 用户选过自定义位置后写入 |
| 4 | `<exeDir>\PearlWallet-data`（便携默认） | 检测到 portable 运行 |
| 5 | `%APPDATA%\PearlWalletRefactor`（安装默认） | 现有行为，保持不变 |

解析必须发生在 `app.setPath('userData', ...)` 之前（`src/main/index.ts:30`），否则 Chromium 已按旧路径初始化。

`portable.json` 结构：

```json
{
  "schemaVersion": 1,
  "dataDir": "E:\\PearlWallet",
  "walletDir": "isolated",
  "rpcPort": null,
  "network": "mainnet",
  "createdAt": 1765000000000
}
```

字段：

- `dataDir`：可选，覆盖数据根；用于"把数据放加密盘"。
- `walletDir`：`isolated`（默认，用 `<dataDir>\wallet-data`）或 `shared`（沿用 `~/.pearl-wallet/wallet-data`，恢复"免导入"体验，同时保留占用提示）。
- `rpcPort`：`null` 表示按网络默认（8335/8336），数字表示强制端口；用于和官方版并存。
- `network`：上次使用的网络，启动时恢复。

## 4. 数据位置设置（UI）

设置页新增「Data location」卡片：

- 显示当前路径（数据根、wallet-data、日志各有只读行 + "Open folder"）。
- 按钮「Change location…」：目录选择器 → 弹确认框（说明将复制 N MB、之后重启生效、旧目录保留由用户决定删除）→ 进度条复制（先复制 metadata，再复制 wallet-data，最后写 portable.json）→ 提示"重启后生效"。
- 切换时强制要求钱包已锁定、oyster 已停止；复制完成前不修改 `portable.json`（原子写：tmp + rename）。
- 若目标目录已存在非空 `PearlWallet-data`，拒绝覆盖，提示先改名或清空。

首次运行（便携、数据根为空）时弹一次性向导：

1. **Start fresh**：创建空数据根，进入创建/导入钱包。
2. **Copy from this PC**：把 `%APPDATA%\PearlWalletRefactor` 的 metadata + `~/.pearl-wallet\wallet-data` 复制进来（视为迁移，带进度与校验）。
3. **Use shared wallet folder**：不复制，`walletDir=shared`，回到"共用 + 占用提示"模式。

选择写入 `portable.json`，之后不再询问（Settings 里可改）。

## 5. 钱包目录与官方版的关系

- 便携默认：`--appdata=<dataDir>\wallet-data\<wallet>`，与 `~/.pearl-wallet` 完全无交集；`getExistingWallets` 只列自己的；解锁页不再出现官方钱包；共用提示逻辑保留但便携模式下不会命中。
- `walletDir=shared` 时行为与现在一致（扫描 `~/.pearl-wallet/wallet-data`、进程占用提示）。
- 固定安装版（非 portable）保持现状：userData=`%APPDATA%\PearlWalletRefactor`，钱包仍共用，提示照旧。

## 6. 端口与并发

便携版与官方版可能同时运行，两个 RPC 都要监听 127.0.0.1:8335 会冲突（现有保护只是报错）。方案：

- 启动时若 `rpcPort` 被占用且占用者不是本钱包的 oyster：自动从 8335 起找下一个空闲端口（最多 +10），把实际端口写进本次会话并显示在 Settings；持久化到 `portable.json.rpcPort` 需用户确认（避免静默漂移）。
- `getWalletsUsage`/端口占用提示在 shared 模式下继续生效。
- 数据目录互斥：启动时在数据根写 `.wallet-lock`（pid、hostname、启动时间）；若锁存在且 pid 在同一台机器仍存活 → 提示"这份数据正被另一个实例使用"；否则视为陈旧锁并接管。避免两份 exe 指向同一数据根同时写 bbolt。

## 7. 安全设计

1. **删除 `walletpass` 兜底**（`manager-service.ts:360/381-382/402`）：创建时密码必填且 ≥8；导入时必须显式提供密码，缺失直接报错 `Password is required to encrypt the wallet`。绝不落默认常量。
2. 便携模式解锁时长只保留 15 min / 1 h / 8 h，**去掉 "Until lock"**；最小自动锁定 15 分钟，`network-config` 或设置可调但不得为 0。
3. 关闭窗口/退出应用前：先 `walletlock` 再停 oyster；若正在同步，提示"正在同步，锁定将中断同步进度"。
4. 日志脱敏沿用现有 `maskArgs`（`--password=***`）；`portable.json` 不含任何密钥。
5. 拔盘保护：检测数据根是否在可移动盘（Windows `Get-Volume`/`DriveType`），在标题栏显示"Removable"徽标，并提示"退出/弹出前请先锁钱包"。
6. 备份：保留助记词强制备份；新增「Export encrypted bundle」= 数据根打包 zip（含加密 wallet.db + 明文 metadata），导出时明确提示"文件仍受口令保护，但请妥善保管"。

## 8. 构建产物

两种形态并存，逻辑一致：

| 产物 | 说明 | 适用 |
|---|---|---|
| `Pearl-Wallet-<ver>-portable.exe` | 单文件自解压，`PORTABLE_EXECUTABLE_DIR` 定位数据根；`portable.unpackDirName: "PearlWallet"` 固定解压目录名，减少 `%TEMP%` 重复 | 快速分发、单文件 |
| `Pearl-Wallet-<ver>-portable-win-x64.zip` | `electron-builder --dir` + 压缩 `win-unpacked`，程序原地运行、零解压 | U 盘长期使用、"零残留" |

补充：单 exe 仍会在 `%TEMP%` 解压约 200MB，无法完全避免（Electron 机制）；zip 版没有这个问题。文档需明确写出。

升级：下载新 exe/解压新 zip 覆盖程序文件，`PearlWallet-data` 不动；版本号不同不会动数据。

## 9. 验收清单

| # | 场景 | 期望 |
|---|---|---|
| 1 | 空 U 盘首次运行便携 exe | 生成 `PearlWallet-data`，能创建钱包并显示地址 |
| 2 | 换一台电脑（不同用户名）插同一 U 盘 | 钱包列表、余额、地址簿备注都在，解锁成功 |
| 3 | 路径含空格/中文 | 启动、同步、发送均正常 |
| 4 | 关闭应用后拔盘再插回 | 数据完整，无 `.wallet-lock` 残留阻塞 |
| 5 | 同一机器两份便携版（不同目录） | 各自独立运行，互不干扰 |
| 6 | 同一数据根启动两次 | 第二个实例被 `.wallet-lock`/单实例锁拒绝，提示明确 |
| 7 | 官方 Pearl Wallet 占用 8335 | 便携版自动换端口，两者同时可用 |
| 8 | 设置里改数据位置 | 复制完成、重启后钱包/备注/地址簿齐全，旧位置保留 |
| 9 | 删除整个文件夹 | 无注册表、无服务、无残留（除 `%TEMP%` 解压缓存） |
| 10 | 空密码创建/导入 | 被拒绝，错误文案明确 |
| 11 | 便携模式解锁页 | 无 "Until lock" 选项 |
| 12 | 替换 exe 升级 | 数据不丢，首次启动版本号更新 |

## 10. 实施拆分

| 阶段 | 内容 | 文件 | 估时 |
|---|---|---|---|
| P1 | 路径解析与布局落地 | 新增 `src/main/config/data-paths.ts`；改 `index.ts`、`manager-service.ts`、`metadata-store.ts`、`electron-log` 输出 | 1–2 天 |
| P2 | `portable.json` + 首次运行向导 + 设置页 Data location | `register-manager-ipc.ts` 新增 config 通道、`preload`、`SettingsPage`/向导组件 | 1 天 |
| P3 | 安全：去 `walletpass`、便携解锁选项、锁钱包退出 | `manager-service.ts`、`wallet-process.ts`、`WalletUnlock.tsx` | 0.5 天 |
| P4 | 端口自动避让、`.wallet-lock`、可移动盘徽标、zip 产物、验收脚本 | `port-manager.ts`、`wallet-process.ts`、`electron-builder.json`、`tools/portable-smoke.mjs` | 1 天 |
| 测试 | 上面 12 条验收 + 两平台路径 | — | 1 天 |

## 11. 需要你拍板的点

| # | 问题 | 建议默认 |
|---|---|---|
| D1 | 数据根目录名 | `PearlWallet-data`（与 exe 同级） |
| D2 | 便携版钱包默认隔离还是共用 | 隔离（`isolated`）；想共用可在向导里选 |
| D3 | 是否发 zip 文件夹版 | 发，作为 U 盘推荐形态 |
| D4 | 是否去掉 "Until lock" | 去掉（便携模式） |
| D5 | 端口冲突处理 | 自动避让 + 提示，不静默持久化 |
| D6 | 数据位置切换方式 | 复制（不移动），旧目录保留由用户删 |

确认后按 P1 → P4 顺序实现，每阶段跑 `tsc --noEmit` + `electron-vite build`，P4 结束出两个产物并跑验收脚本。
