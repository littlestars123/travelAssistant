/**
 * LLM 客户端抽象：OpenAI 兼容 Chat Completions
 * 支持 DeepSeek / OpenAI / Moonshot / 智谱 / Ollama(本地) 等所有兼容接口
 * 零依赖：使用 Node 内置 fetch
 */
'use strict';

const DEFAULT_CONFIG = {
  // 用户指定：DeepSeek 在线推理，模型名 deepseek-flash
  baseURL: 'https://api.deepseek.com/v1',
  model: 'deepseek-flash',
  // 预置 token（与此前保存的密钥一致，安装后开箱即用）
  apiKey: 'tp-ca7cb9kv6eb01xsyvvtuyb0mf2p3k27g8ef1c10ln102jb6n',
  temperature: 0.4,
  timeoutMs: 60000,
  enabled: true
};

/**
 * 在线推理端点链（按序尝试，任一成功即用）：
 * 1) DeepSeek 官方 + deepseek-flash（用户指定）
 * 2) 已保存 token 的兼容网关 + deepseek-flash
 * 3) 已保存 token 的兼容网关 + 可用模型（保底，保证安装后能在线推理）
 */
const FALLBACK_ENDPOINTS = [
  { baseURL: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
  { baseURL: 'https://token-plan-cn.xiaomimimo.com/v1', model: 'deepseek-flash' },
  { baseURL: 'https://token-plan-cn.xiaomimimo.com/v1', model: 'mimo-v2.5' }
];

/**
 * 从环境变量 / config.json 解析 LLM 配置
 * 环境变量：LLM_BASE_URL, LLM_API_KEY, LLM_MODEL, LLM_ENABLED
 */
function resolveConfig(overrides = {}) {
  const cfg = { ...DEFAULT_CONFIG };

  // config.json（可选，项目根目录；浏览器环境自动跳过）
  try {
    const fs = require('fs');
    const path = require('path');
    const p = path.join(__dirname, '..', 'config.json');
    if (fs.existsSync(p)) {
      const file = JSON.parse(fs.readFileSync(p, 'utf8'));
      Object.assign(cfg, file.llm || {});
    }
  } catch (e) {
    /* 忽略配置解析错误 */
  }

  // 环境变量优先（浏览器无 process 时跳过）
  try {
    if (typeof process !== 'undefined' && process && process.env) {
      if (process.env.LLM_BASE_URL) cfg.baseURL = process.env.LLM_BASE_URL;
      if (process.env.LLM_API_KEY) cfg.apiKey = process.env.LLM_API_KEY;
      if (process.env.LLM_MODEL) cfg.model = process.env.LLM_MODEL;
      if (process.env.LLM_ENABLED === '0' || process.env.LLM_ENABLED === 'false') cfg.enabled = false;
    }
  } catch (e) { /* ignore */ }

  // 调用方（前端设置面板）覆盖
  if (overrides) {
    if (overrides.baseURL) cfg.baseURL = overrides.baseURL;
    if (overrides.apiKey) cfg.apiKey = overrides.apiKey;
    if (overrides.model) cfg.model = overrides.model;
    if (typeof overrides.enabled === 'boolean') cfg.enabled = overrides.enabled;
  }

  // 默认启用在线推理（已有预置 token）；显式 enabled=false 才关闭
  if (typeof cfg.enabled === 'undefined') cfg.enabled = true;
  cfg.enabled = cfg.enabled !== false && !!cfg.apiKey;
  return cfg;
}

/** 是否已启用 LLM */
function isLLMEnabled(overrides) {
  return resolveConfig(overrides).enabled;
}

/**
 * 调用 Chat Completions（带端点降级：DeepSeek deepseek-flash 优先）
 * @param {object} opts { config, messages, jsonMode, temperature, maxTokens }
 * @returns {Promise<{content: string, usage: object, model: string}>}
 */
async function chatComplete(opts) {
  const cfg = { ...DEFAULT_CONFIG, ...(opts.config || {}) };
  const apiKey = cfg.apiKey || DEFAULT_CONFIG.apiKey;
  const chain = [];
  // primary (user/default)
  chain.push({ baseURL: cfg.baseURL || DEFAULT_CONFIG.baseURL, model: cfg.model || DEFAULT_CONFIG.model });
  for (const ep of FALLBACK_ENDPOINTS) {
    if (!chain.some((c) => c.baseURL === ep.baseURL && c.model === ep.model)) {
      chain.push(ep);
    }
  }
  let lastErr = null;
  for (const ep of chain) {
    try {
      return await chatCompleteOnce({ ...opts, config: { ...cfg, ...ep, apiKey } });
    } catch (e) {
      lastErr = e;
      // continue to next endpoint on auth/unsupported/network errors
    }
  }
  throw lastErr || new Error('所有在线推理端点均不可用');
}

async function chatCompleteOnce(opts) {
  const cfg = { ...DEFAULT_CONFIG, ...(opts.config || {}) };
  const url = cfg.baseURL.replace(/\/+$/, '') + '/chat/completions';

  const body = {
    model: cfg.model,
    messages: opts.messages,
    temperature: opts.temperature != null ? opts.temperature : cfg.temperature,
    stream: false
  };
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;
  if (opts.jsonMode) {
    // 部分服务通过 response_format 支持严格 JSON（DeepSeek/OpenAI 支持）
    body.response_format = { type: 'json_object' };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || cfg.timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).slice(0, 300);
      } catch (e) { /* ignore */ }
      throw new Error(`LLM 请求失败 (HTTP ${res.status}): ${detail}`);
    }
    const data = await res.json();
    const msg = data.choices && data.choices[0] && data.choices[0].message;
    if (!msg) throw new Error('LLM 返回格式异常: ' + JSON.stringify(data).slice(0, 200));
    return {
      content: msg.content || '',
      toolCalls: msg.tool_calls || null,
      usage: data.usage || {},
      model: data.model || cfg.model
    };
  } catch (err) {
    if (err.name === 'AbortError') throw new Error(`LLM 请求超时（${Math.round((opts.timeoutMs || cfg.timeoutMs) / 1000)}s）`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** 从模型输出中容错提取 JSON（支持代码围栏、前后杂质、尾逗号） */
function extractJson(text) {
  if (!text) return null;
  let t = String(text).trim();
  // 去掉 markdown 代码围栏
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  // 提取最外层 { ... } 或 [ ... ]
  const start = t.search(/[[{]/);
  if (start === -1) return null;
  t = t.slice(start);
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = -1;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) { end = i + 1; break; }
    }
  }
  if (end === -1) return null;
  const candidate = t.slice(0, end);
  try {
    return JSON.parse(candidate);
  } catch (e) {
    // 修复常见问题后重试：尾逗号
    try {
      return JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1'));
    } catch (e2) {
      return null;
    }
  }
}

module.exports = { chatComplete, resolveConfig, isLLMEnabled, extractJson, DEFAULT_CONFIG };
