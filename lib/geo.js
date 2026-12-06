/**
 * 地理与通用数学工具
 */
'use strict';

const R = 6371; // 地球半径 km

/** 大圆距离（km） */
function haversineKm([lng1, lat1], [lng2, lat2]) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** 估算地面（铁路）距离：大圆距离 × 迂回系数 */
function railDistanceKm(coords1, coords2) {
  return haversineKm(coords1, coords2) * 1.28;
}

/** 小时数格式化："2.5小时" / "1天3小时" / "3天2晚" */
function formatDuration(hours, opts = {}) {
  if (hours < 0) hours = 0;
  const wholeDays = Math.floor(hours / 24);
  const restHours = Math.round(hours % 24);
  if (wholeDays === 0) {
    return restHours <= 0 ? '约1小时' : `${restHours}小时`;
  }
  if (opts.nights) {
    return `${wholeDays}天${wholeDays - 1 > 0 ? wholeDays - 1 : 1}晚`;
  }
  if (restHours === 0) return `${wholeDays}天`;
  return `${wholeDays}天${restHours}小时`;
}

/** 金额格式化：千位分隔 */
function fmtMoney(n) {
  return Math.round(n).toLocaleString('zh-CN');
}

/** 确定性伪随机（用于生成稳定的车次/航班号） */
function seededRand(seed) {
  let h = 2166136261;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = { haversineKm, railDistanceKm, formatDuration, fmtMoney, seededRand };
