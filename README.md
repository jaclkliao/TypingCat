# TypingCat

基于 Electron + TypeScript 的透明桌面打字猫。渲染通过Canvas/Three.js 实现，平台能力由 Electron 主进程提供。

## 开发

```powershell
pnpm install
pnpm dev
# 另开终端
$env:DESKTOP_PETS_DEV_URL='http://127.0.0.1:5173'; pnpm start
```

生产构建：`pnpm build`；打包：`pnpm package`。

## 功能

- 透明、无边框、置顶桌宠窗口，透明区域点击穿透，猫体区域可右键和拖动。
- 全局键盘、鼠标和滚轮同步到 2D 猫咪。支持 65% / 108 键、双视角、缩放、11 款 GIF 参考皮肤和气泡。光标移到猫咪身上会变成手形，来回移动即可抚摸。猫叫声、呼噜声和按键音各有独立开关。
- Windows 密码框探测：UI Automation `IsPassword` 与 Win32 `ES_PASSWORD`；密码态主进程丢弃键值，只广播隐私状态。
- 托盘菜单支持皮肤、布局、显示器、穿透锁定、暂停监听和开机自启。「检查更新」打开 [TypingCat Releases](https://github.com/jaclkliao/TypingCat/releases)。控制面板可以独立打开，并与托盘同步设置。

设置保存在 Electron `userData/settings.json`。旧版水墨奶猫会切换到新版奶牛猫，已下线的选项回退为黑猫。旧版自定义皮肤文件 `cats.json` 保留在原位置。

## 平台提示

macOS 首次运行需要为应用开启辅助功能和输入监控；Linux 优先使用 X11，Wayland 的全局钩子能力受桌面环境限制。Windows 7 需要单独锁定 Electron 22.x 分支。
