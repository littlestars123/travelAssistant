# Offline Android / Mobile App

独立离线移动版（不影响 `frontend/` Web 应用）。

## 浏览器预览

在仓库根目录：

```powershell
# 任意静态服务器，或直接用浏览器打开 index.html（file:// 也可）
# 推荐：
python -m http.server 8081
# 打开 http://127.0.0.1:8081/
```

入口文件：

| 文件 | 说明 |
|---|---|
| `index.html` | 移动端离线应用入口（当前工作目录） |
| `mobile/mobile.css` | 移动 UI 样式 |
| `mobile/app.js` | UI / 会话 / 记忆 / 分享 |
| `mobile/vendor-bundle.js` | 城市数据 + 确定性引擎（离线） |
| `mobile/cities.json` | 30 城数据副本 |

## 重新打包引擎

```powershell
node scripts/build-mobile-bundle.js
```

## 构建安卓 APK

```powershell
.\scripts\build-apk.ps1
```

详见 [android/APK_BUILD.md](android/APK_BUILD.md)

## 功能清单（完整离线）

- 自然语言 / 表单规划
- 交通：高铁 / 夜车 / 飞机 / 轮渡 / 游轮
- 逐日行程 + 预算
- 酒店三档（经济 / 舒适 / 豪华）
- 天气穿搭 + 装备
- 历史文化
- 历史会话、长期记忆、分享导出
