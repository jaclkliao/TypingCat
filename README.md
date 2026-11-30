# TypingCat (Rust Edition)

基于 Rust (Tauri v2) + TypeScript Canvas 的透明桌面打字猫。渲染层通过 Canvas / Web Audio 实现，平台能力（全局键鼠钩子、原生 UIA/Win32 密码框检测、透明置顶、像素级点击穿透、系统托盘、设置持久化、OBS/MCP 服务）全部由 Rust 原生提供。

## 开发与构建

前置环境：Rust (`cargo` / `rustc`)、Node.js + `pnpm`。

```powershell
pnpm install
pnpm tauri:dev
```

Release 构建：

```powershell
pnpm tauri:build
```

该命令会先执行 `beforeBuildCommand`（`pnpm build`），再由 Tauri 完成前端资源、运行时依赖和安装包的打包。最终产物位于 `src-tauri/target/release/bundle/`；不要直接分发 `cargo build --release` 生成的裸 exe。

## 功能

- 透明、无边框、置顶桌宠窗口，不抢焦点；透明区域点击穿透，猫体区域可右键、拖动、双击慢眨眼。
- 全局键盘、鼠标和滚轮原生低级钩子（`WH_KEYBOARD_LL` / `WH_MOUSE_LL`）实时同步到 2D 猫咪。支持 65% / 108 键、双视角、缩放（20%–150%）、11 款内置皮肤和气泡。光标移到猫咪身上会变成手形，来回移动即可抚摸。猫叫声、呼噜声和按键麻将音各有独立开关。
- Windows 原生密码框探测：COM UI Automation `IsPassword` 与 Win32 `ES_PASSWORD`；密码态主进程钩子丢弃键值，只广播隐私状态。
- 托盘菜单与控制面板双向实时同步：皮肤、布局、视角、尺寸、显示器、穿透锁定（Alt 临时解锁）、暂停监听、开机自启（Windows 注册表）与重置到右下角。
- 设置保存在 `%APPDATA%\TypingCat\settings.json`，兼容原 Electron 版配置迁移。
