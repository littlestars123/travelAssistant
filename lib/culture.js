/**
 * 历史文化故事引擎：城市历史 / 传说故事 / 景点故事 / 民俗 / 历史人物 / 美食文化
 */
'use strict';

const { getCity } = require('../data');

/**
 * 生成城市历史文化故事包
 * @param {string} cityId
 * @returns {object}
 */
function buildCulture(cityId) {
  const city = getCity(cityId);
  const c = city.culture;

  // 评分最高的前3个景点，配其专属故事
  const topAttractions = [...city.attractions]
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3)
    .map((a) => ({
      name: a.name,
      type: a.type,
      rating: a.rating,
      desc: a.desc,
      story: a.story
    }));

  const stories = (c.stories || []).slice(0, 3);

  // 美食文化
  const foodCulture = city.food.map((f) => `${f.name}：${f.desc}`);

  // 生成一段开场叙事
  const narrative = `来到${city.name}，便踏入了${city.tagline}的世界。${city.description} ${
    city.culture.history
  } 而这里的每一处街巷、每一道风味，都藏着说不尽的故事——且听我慢慢道来。`;

  return {
    cityName: city.name,
    tagline: city.tagline,
    narrative,
    history: c.history,
    stories,
    customs: c.customs,
    figures: c.figures || [],
    topAttractions,
    foodCulture
  };
}

module.exports = { buildCulture };
