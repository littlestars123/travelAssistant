# 微信小程序版 · 旅行助手

独立小程序，**不影响** `frontend/` Web 应用与 `mobile/`+`android/` APP。

## 浏览器预览

```powershell
cd B:\tools\travelAssistant
python -m http.server 8082
# 打开 http://127.0.0.1:8082/miniprogram/
```

入口：`miniprogram/index.html` + `preview.css` + `preview.js`（与小程序页面同构 UI）。

## 微信开发者工具

1. 打开微信开发者工具 → 导入项目
2. 目录选择 `B:\tools\travelAssistant\miniprogram`
3. AppID 可用「测试号 / touristappid」
4. 编译运行即可

## 目录结构

```
miniprogram/
  project.config.json
  app.js / app.json / app.wxss / sitemap.json
  pages/
    index/    对话规划（表单 + 自然语言）
    plan/     方案：总览/交通/行程/酒店/天气/文化
    history/  历史会话
    more/     在线推理开关、记忆、关于
  utils/
    engines.js  30城数据 + 确定性引擎（离线）
    llm.js      DeepSeek deepseek-flash + token + 端点降级
    agent.js    plan-local / plan-online 编排
    store.js    会话 / 长期记忆
  index.html + preview.css + preview.js   浏览器预览
```

## 功能（完整）

- 自然语言 / 表单规划
- 交通（高铁/夜车/飞机/轮渡/游轮）
- 逐日行程 + 预算
- 酒店三档
- 天气穿搭 + 装备
- 历史文化
- 历史会话、长期记忆、分享（`onShareAppMessage`）
- DeepSeek `deepseek-flash` 在线推理（预置 token，失败自动降级）

## 重新打包引擎

```powershell
node scripts/build-mobile-bundle.js
node scripts/build-miniprogram.js
```

## 真机预览注意

- 微信小程序需在公众平台配置 **request 合法域名** 才能真机调用 HTTPS：
  - `https://api.deepseek.com`
  - `https://token-plan-cn.xiaomimimo.com`
- 开发工具中可勾选「不校验合法域名」本地调试
