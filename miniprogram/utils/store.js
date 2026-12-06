/**
 * 会话 / 记忆 本地存储（微信 Storage）
 */
function loadSessions() {
  try {
    return wx.getStorageSync('ta_sessions') || [];
  } catch (e) {
    return [];
  }
}

function saveSessions(list) {
  try {
    wx.setStorageSync('ta_sessions', list.slice(0, 50));
  } catch (e) {}
}

function loadMemories() {
  try {
    return wx.getStorageSync('ta_memories') || [];
  } catch (e) {
    return [];
  }
}

function saveMemories(list) {
  try {
    wx.setStorageSync('ta_memories', list.slice(-40));
  } catch (e) {}
}

function learnPrefs(text) {
  var list = loadMemories();
  function add(key, content) {
    var i = -1;
    for (var k = 0; k < list.length; k++) {
      if (list[k].key === key) i = k;
    }
    var item = { kind: 'preference', key: key, content: content, at: Date.now() };
    if (i >= 0) list[i] = item;
    else list.push(item);
  }
  if (/经济|穷游|便宜|省钱/.test(text)) add('budget_style', '偏好经济/穷游');
  if (/豪华|奢侈|高端|轻奢/.test(text)) add('budget_style', '偏好豪华舒适');
  if (/美食|小吃|火锅|吃货/.test(text)) add('interest_food', '对当地美食感兴趣');
  if (/历史|文化|博物馆|古迹/.test(text)) add('interest_culture', '偏好历史文化');
  if (/轮渡|游轮|坐船|邮轮/.test(text)) add('transport_pref', '偏好水上交通');
  if (/慢|休闲|轻松|不赶/.test(text)) add('pace', '偏好慢节奏');
  saveMemories(list);
}

function uid() {
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function ensureSession(currentId) {
  if (currentId) return currentId;
  var id = uid();
  var list = loadSessions();
  list.unshift({
    id: id,
    title: '新的旅行会话',
    updatedAt: Date.now(),
    messages: [],
    result: null
  });
  saveSessions(list);
  return id;
}

function persist(sessionId, messages, result) {
  var list = loadSessions();
  var title =
    (result && result.parsed && result.parsed.departure + '→' + result.parsed.destination) ||
    '旅行会话';
  var rec = {
    id: sessionId,
    title: title,
    updatedAt: Date.now(),
    messages: messages,
    result: result
  };
  var i = -1;
  for (var k = 0; k < list.length; k++) {
    if (list[k].id === sessionId) i = k;
  }
  if (i >= 0) list[i] = rec;
  else list.unshift(rec);
  saveSessions(list);
}

function getSession(id) {
  var list = loadSessions();
  for (var k = 0; k < list.length; k++) {
    if (list[k].id === id) return list[k];
  }
  return null;
}

module.exports = {
  loadSessions: loadSessions,
  saveSessions: saveSessions,
  loadMemories: loadMemories,
  saveMemories: saveMemories,
  learnPrefs: learnPrefs,
  uid: uid,
  ensureSession: ensureSession,
  persist: persist,
  getSession: getSession
};
