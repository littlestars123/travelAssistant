App({
  globalData: {
    sessionId: '',
    result: null,
    messages: []
  },
  onLaunch: function () {
    // 预置 DeepSeek 配置，安装即用
    try {
      var llm = require('./utils/llm');
      var saved = wx.getStorageSync('ta_llm_cfg');
      if (!saved || !saved.apiKey) {
        wx.setStorageSync('ta_llm_cfg', llm.BUILTIN_LLM);
      }
    } catch (e) {}
  }
});
