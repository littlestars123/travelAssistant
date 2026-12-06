# Android 离线 APK 构建说明

本目录是 **独立安卓壳工程**，不影响 `frontend/` Web 应用。

## 产物内容

- `app/src/main/assets/`：完整的离线 Web App（`index.html` + `mobile/` 引擎与 UI）
- WebView 全屏加载 `file:///android_asset/index.html`
- **无需网络权限**，安装后可完全离线使用

## 功能（与离线 Web 版一致）

- 自然语言 / 表单规划
- 交通方案（高铁/夜车/飞机/轮渡/游轮）
- 逐日行程 + 预算
- 酒店三档目录（经济/舒适/豪华）
- 天气穿搭 + 装备
- 历史文化故事
- 历史会话、长期记忆、分享导出

## 一键构建（Windows）

在仓库根目录执行：

```powershell
.\scripts\build-apk.ps1
```

脚本会：

1. `node scripts/build-mobile-bundle.js` 重新打包离线引擎
2. 同步 `index.html` + `mobile/` 到 `android/app/src/main/assets/`
3. 自动下载 Android cmdline-tools、platform-34、build-tools（若缺失）
4. 自动下载 Gradle 8.5
5. 执行 `gradle assembleDebug assembleRelease`

APK 输出位置：

```
android/app/build/outputs/apk/debug/app-debug.apk
android/app/build/outputs/apk/release/app-release.apk
```

## 安装到手机

1. 手机开启「允许安装未知来源」
2. 将 `app-debug.apk` 传到手机（微信文件助手 / adb / 网盘）
3. 点击安装即可离线使用

ADB 示例：

```powershell
adb install -r android\app\build\outputs\apk\debug\app-debug.apk
```

## 手动构建

```powershell
$env:ANDROID_HOME = "$PWD\.android-sdk\sdk"
cd android
..\..\.gradle-dist\gradle-8.5\bin\gradle.bat assembleDebug
```

## 说明

- `app-release.apk` 使用 debug 签名便于侧载；上架请替换正式 keystore
- 如需图标替换：`app/src/main/res/drawable/ic_launcher_foreground.xml`
- 包名：`com.travel.assistant`
