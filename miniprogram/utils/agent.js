/**
 * 规划编排：本地确定性引擎 + 可选 DeepSeek 在线增强
 */
var engines = require('./engines');
var llm = require('./llm');

function composeFullReply(intro, result) {
  var parts = [intro || '行程已生成。'];
  var transport = result.transport;
  var itinerary = result.itinerary;
  var weather = result.weather;
  var culture = result.culture;

  if (transport && transport.routes) {
    parts.push('\n【交通方案】');
    transport.routes.slice(0, 4).forEach(function (r, i) {
      parts.push(i + 1 + '. ' + r.title + '｜' + r.timeText + '｜' + r.costText + '｜换乘' + r.transfers);
    });
    if (transport.recommend) parts.push('推荐：' + transport.recommend);
  }

  if (itinerary) {
    parts.push('\n【行程规划】');
    parts.push(itinerary.overview || '');
    var hotel = itinerary.hotels || {};
    if (hotel.name) {
      parts.push(
        '酒店：' +
          hotel.name +
          '（' +
          (hotel.area || '') +
          (hotel.stars || '') +
          '星 · ' +
          (hotel.room_type || '标准间') +
          '）· ¥' +
          hotel.price +
          '/晚 × ' +
          hotel.nights +
          '晚 = ¥' +
          hotel.total
      );
    }
    var budget = itinerary.budget || {};
    if (budget.total != null) {
      parts.push('预算合计：¥' + budget.total);
    }
    (itinerary.daily || []).forEach(function (day) {
      parts.push('D' + day.day + ' ' + day.date + ' · ' + day.theme + ' · ¥' + day.budget);
      var line = (day.entries || [])
        .map(function (e) {
          return e.time + ' ' + (e.emoji || '') + e.title;
        })
        .join(' ｜ ');
      parts.push('  ' + line);
    });
  }

  var opts = (itinerary && itinerary.hotel_options) || [];
  if (opts.length) {
    parts.push('\n【酒店信息】');
    opts.forEach(function (h) {
      parts.push(
        '- [' +
          (h.tierLabel || h.tier) +
          '] ' +
          h.name +
          '｜' +
          (h.area || '') +
          (h.stars || '') +
          '星｜' +
          (h.room_type || '') +
          '｜¥' +
          h.price +
          '/晚 × ' +
          h.nights +
          '晚 ≈ ¥' +
          h.total_estimated +
          '｜' +
          (h.desc || '')
      );
    });
  }

  if (weather) {
    parts.push('\n【天气穿搭】');
    parts.push(weather.summary || '');
    var band = weather.band || {};
    if (band.label) {
      parts.push('穿搭档位：' + (band.emoji || '') + band.label + ' — ' + (band.summary || ''));
      (band.outfits || []).slice(0, 4).forEach(function (o) {
        parts.push('  · ' + o);
      });
      if (band.tip) parts.push('  提示：' + band.tip);
    }
    (weather.gear || []).slice(0, 5).forEach(function (g) {
      if (typeof g === 'object') parts.push('装备：' + (g.emoji || '') + g.item + '（' + (g.why || '') + '）');
      else parts.push('装备：' + g);
    });
  }

  if (culture) {
    parts.push('\n【历史文化】');
    if (culture.narrative) parts.push(culture.narrative);
    else if (culture.history) parts.push(culture.history);
    (culture.stories || []).slice(0, 2).forEach(function (s) {
      parts.push('· ' + s);
    });
    (culture.topAttractions || []).slice(0, 3).forEach(function (a) {
      parts.push('· ' + a.name + '：' + String(a.story || '').slice(0, 80));
    });
    if (culture.figures && culture.figures.length) {
      parts.push('相关人物：' + culture.figures.slice(0, 5).join('、'));
    }
    if (culture.customs) parts.push('民俗：' + culture.customs);
  }

  return parts
    .filter(function (p) {
      return p != null && String(p).trim() !== '';
    })
    .join('\n');
}

function runLocal(text) {
  var today = new Date();
  var parsed = engines.parse.parseQuery(text, today);
  var notes = parsed.notes || [];
  if (!parsed.departure || !parsed.destination) {
    return { ok: false, error: '未能识别出发地/目的地，试试：从北京到杭州，玩3天' };
  }
  if (parsed.departure.id === parsed.destination.id) {
    return { ok: false, error: '出发地与目的地相同' };
  }
  var result = engines.agent.run(text, { today: today });
  if (!result.ok) return result;
  var intro = result.intro || '已为你规划出行方案。';
  return {
    ok: true,
    mode: 'rule',
    intro: composeFullReply(intro, result),
    transport: result.transport,
    itinerary: result.itinerary,
    weather: result.weather,
    culture: result.culture,
    parsed: {
      departure: parsed.departure.name,
      destination: parsed.destination.name,
      date: result.parsed && result.parsed.date,
      days: parsed.days,
      budget: parsed.budget,
      notes: notes
    }
  };
}

function runOnline(text) {
  if (!engines.agent.runAsync || !llm.getConfig().enabled) {
    return Promise.resolve(runLocal(text));
  }
  return engines.agent
    .runAsync(text, { llmConfig: llm.getConfig(), today: new Date() })
    .then(function (out) {
      if (!out || !out.ok) return runLocal(text);
      var intro = out.intro || '已生成在线智能方案。';
      var full = intro.indexOf('【') >= 0 ? intro : composeFullReply(intro, out);
      return {
        ok: true,
        mode: 'llm',
        intro: full,
        transport: out.transport,
        itinerary: out.itinerary,
        weather: out.weather,
        culture: out.culture,
        parsed: out.parsed || runLocal(text).parsed
      };
    })
    .catch(function () {
      return runLocal(text);
    });
}

function planTravel(text) {
  var cfg = llm.getConfig();
  var online = !!(cfg.enabled && cfg.apiKey);
  return runOnline(text).then(function (out) {
    if (!out || !out.ok) out = runLocal(text);
    out._online = online;
    out._model = cfg.model;
    return out;
  });
}

module.exports = {
  planTravel: planTravel,
  runLocal: runLocal,
  composeFullReply: composeFullReply
};
