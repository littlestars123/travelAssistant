/**
 * 旅游助手智能体 — 服务器（零依赖，Node 原生 http）
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const agent = require('./lib/agent');
const { allCities } = require('./data');

const PORT = process.env.PORT || 3088;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel === '/' || rel === '') rel = '/index.html';
  // 防目录穿越
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': data.length
    });
    res.end(data);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size > 1e6) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    // API
    if (pathname === '/api/cities' && req.method === 'GET') {
      return sendJson(res, 200, { cities: allCities() });
    }

    if (pathname === '/api/travel' && req.method === 'POST') {
      const body = await readBody(req);
      let payload;
      try {
        payload = JSON.parse(body || '{}');
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
      }
      const text = String(payload.text || '').trim();
      if (!text) {
        return sendJson(res, 400, { ok: false, error: '请输入出行需求，例如：从北京到杭州，12月20日出发，玩3天' });
      }
      // 前端设置面板可传入 LLM 配置（baseURL/apiKey/model）
      const llmConfig = payload.llmConfig && typeof payload.llmConfig === 'object' ? payload.llmConfig : null;
      const result = await agent.runAsync(text, { llmConfig });
      if (!result.ok) {
        return sendJson(res, 200, result); // 前端展示提示信息
      }
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/config' && req.method === 'GET') {
      const { resolveConfig } = require('./lib/llm');
      const cfg = resolveConfig();
      // 不回传 apiKey
      return sendJson(res, 200, {
        llm: {
          enabled: cfg.enabled,
          baseURL: cfg.baseURL,
          model: cfg.model,
          mode: cfg.enabled ? 'llm' : 'rule',
          note: cfg.enabled ? `已启用 LLM（${cfg.model}）` : '未配置 LLM，当前使用规则引擎；可在页面右上角 ⚙️ 设置中配置'
        }
      });
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, name: 'travel-assistant' });
    }

    // 静态资源
    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405);
    res.end('Method Not Allowed');
  } catch (err) {
    console.error('[server error]', err);
    sendJson(res, 500, { ok: false, error: '服务器内部错误' });
  }
});

server.listen(PORT, () => {
  console.log('');
  console.log('  🧳 旅游助手智能体已启动');
  console.log(`  ➜  本地访问:  http://127.0.0.1:${PORT}`);
  console.log(`  ➜  已收录城市: ${allCities().length} 个`);
  console.log('');
});
