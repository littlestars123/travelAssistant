/**
 * 微信小程序 LLM 配置（与 Android/Web 一致）
 * 默认 DeepSeek deepseek-flash + 预置 token；失败自动降级。
 */
const BUILTIN_LLM = {
  enabled: true,
  baseURL: 'https://api.deepseek.com/v1',
  apiKey: 'tp-ca7cb9kv6eb01xsyvvtuyb0mf2p3k27g8ef1c10ln102jb6n',
  model: 'deepseek-flash',
  temperature: 0.4,
  timeoutMs: 60000
};

const FALLBACK_ENDPOINTS = [
  { baseURL: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
  { baseURL: 'https://token-plan-cn.xiaomimimo.com/v1', model: 'deepseek-flash' },
  { baseURL: 'https://token-plan-cn.xiaomimimo.com/v1', model: 'mimo-v2.5' }
];

function getConfig() {
  try {
    const saved = wx.getStorageSync('ta_llm_cfg');
    if (saved && saved.apiKey) {
      return Object.assign({}, BUILTIN_LLM, saved, { enabled: saved.enabled !== false });
    }
  } catch (e) {}
  return Object.assign({}, BUILTIN_LLM);
}

function setConfig(cfg) {
  try {
    wx.setStorageSync('ta_llm_cfg', cfg);
  } catch (e) {}
}

function chatOnce(config, messages, opts) {
  opts = opts || {};
  return new Promise(function (resolve, reject) {
    wx.request({
      url: config.baseURL.replace(/\/+$/, '') + '/chat/completions',
      method: 'POST',
      header: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + config.apiKey
      },
      data: {
        model: config.model,
        messages: messages,
        temperature: opts.temperature != null ? opts.temperature : (config.temperature || 0.4),
        max_tokens: opts.maxTokens || 800,
        stream: false
      },
      timeout: config.timeoutMs || 60000,
      success: function (res) {
        if (res.statusCode >= 400) {
          reject(new Error('HTTP ' + res.statusCode + ' ' + JSON.stringify(res.data || {}).slice(0, 160)));
          return;
        }
        var data = res.data || {};
        var choice = (data.choices && data.choices[0]) || {};
        resolve({
          content: (choice.message && choice.message.content) || '',
          usage: data.usage || {},
          model: data.model || config.model
        });
      },
      fail: function (err) {
        reject(new Error(err && err.errMsg ? err.errMsg : 'network error'));
      }
    });
  });
}

/** 多端点降级：DeepSeek deepseek-flash 优先 */
function chatComplete(messages, opts) {
  var cfg = getConfig();
  if (!cfg.enabled || !cfg.apiKey) {
    return Promise.reject(new Error('LLM 未启用'));
  }
  var chain = [];
  chain.push({ baseURL: cfg.baseURL, model: cfg.model });
  FALLBACK_ENDPOINTS.forEach(function (ep) {
    var exists = chain.some(function (c) {
      return c.baseURL === ep.baseURL && c.model === ep.model;
    });
    if (!exists) chain.push(ep);
  });

  var i = 0;
  var lastErr = null;
  function next() {
    if (i >= chain.length) {
      return Promise.reject(lastErr || new Error('所有在线推理端点均不可用'));
    }
    var ep = chain[i++];
    var conf = Object.assign({}, cfg, ep, { apiKey: cfg.apiKey || BUILTIN_LLM.apiKey });
    return chatOnce(conf, messages, opts).catch(function (e) {
      lastErr = e;
      return next();
    });
  }
  return next();
}

module.exports = {
  BUILTIN_LLM: BUILTIN_LLM,
  getConfig: getConfig,
  setConfig: setConfig,
  chatComplete: chatComplete
};
