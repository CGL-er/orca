# Orca fork 维护手册

## 分支和上游同步

`main` 跟随 `stablyai/orca`。定制版从 `custom` 打包。每个功能从 `custom` 建临时分支并开 PR。同步上游时，从 `custom` 建同步分支，合入官方发布标签，验证后以合并提交保留上游历史。基准版本为 `v1.4.287`，提交 `2b532cbb78828706c43415fb5052adddca152c19`。

## 本机构建

以下步骤适用于基准版本。合入新版本后，先核对该版本 `package.json` 的 Node 和 pnpm 要求。基准使用 Node 24 和 pnpm 12.18.0。

```sh
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
```

Ubuntu x64 运行 `pnpm run build:linux --publish never`。验收使用 `dist/orca-linux.AppImage`。

在 Apple Silicon Mac 上运行以下命令。基准构建在 SSH 中使用临时签名，产物用于该 Mac 的本机测试。选择 ARM64 并且只打 ZIP，避免基准版本的多架构打包默认值。

```sh
ORCA_CLI_BUILD_COMPILER=tsrs pnpm run build:desktop
ORCA_COMPUTER_MACOS_SIGN_IDENTITY=- pnpm run build:native
pnpm run ensure:electron-runtime
ORCA_COMPUTER_MACOS_SIGN_IDENTITY=- CSC_IDENTITY_AUTO_DISCOVERY=false \
  pnpm exec electron-builder --config config/electron-builder.config.cjs \
  --mac zip --arm64 --publish never
codesign --force --deep --sign - dist/mac-arm64/Orca.app
codesign --verify --deep dist/mac-arm64/Orca.app
ditto -c -k --keepParent dist/mac-arm64/Orca.app dist/Orca-arm64-local-signed.zip
```

Electron 下载慢时，可从官方 release 获取目标平台 ZIP，核对 SHA-256 后，用 `-c.electronDist=/absolute/path/to/electron.zip` 让打包工具读取本地副本。

## 发布前验收

1. 保存两端的安装包、SHA-256、源码提交和版本标签。
2. 将新 Server 启动在独立用户配置和端口，用独立的 Mac 配置完成配对。可用 SSH 反向端口转发把 Ubuntu 的回环端口映射到 Mac。
3. 从 Mac 列出 Ubuntu 测试工作区，运行远程终端命令并读回输出，随后启动 Agent 并确认收到完整答复。
4. 用相同测试配置重启 Server，确认 Mac 通过原配对重新连接并仍可读取工作区。最后关闭测试实例和转发。

## 回退

上线前保留上一份已验证的安装包和配置备份。Ubuntu 保留上一版本目录，必要时把 `current` 指回上一版，再用 `systemctl --user restart orca-server` 重启。Mac 退出本次安装的应用，用上一份已验证的包恢复并验证原有配对。若新版迁移了配置格式，回退时同时恢复升级前的配置备份。
