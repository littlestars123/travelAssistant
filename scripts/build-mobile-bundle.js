/**
 * Bundle offline engines + city data for the Android/mobile app.
 * Output: mobile/vendor-bundle.js  (browser IIFE, no network)
 * Does not touch frontend/ web app.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'mobile');

function read(p) {
  return fs.readFileSync(p, 'utf8');
}

function wrapCJS(name, code, requireMap) {
  // Convert CommonJS module to registry entry
  return `
__register(${JSON.stringify(name)}, function (module, exports, require) {
${code}
});
`;
}

function build() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });

  const dataDir = path.join(ROOT, 'data');
  const libDir = path.join(ROOT, 'lib');

  // Prefer Python-enriched cities.json (has hotels/culture/attractions filled)
  let citiesJson = '';
  const enriched = path.join(ROOT, 'app', 'data', 'cities.json');
  const fallback = path.join(dataDir, 'cities.json');
  if (fs.existsSync(enriched)) {
    citiesJson = read(enriched);
  } else if (fs.existsSync(fallback)) {
    citiesJson = read(fallback);
  } else {
    // assemble from JS city modules
    const files = ['cities-north.js', 'cities-east.js', 'cities-south.js', 'cities-west.js', 'builtin-cities.js'];
    const all = [];
    for (const f of files) {
      const code = read(path.join(dataDir, f));
      const module = { exports: {} };
      const exports = module.exports;
      eval(code); // eslint-disable-line no-eval
      if (Array.isArray(module.exports)) all.push(...module.exports);
    }
    citiesJson = JSON.stringify(all, null, 2);
  }

  const modules = [
    ['geo', read(path.join(libDir, 'geo.js'))],
    ['network', read(path.join(libDir, 'network.js'))],
    ['parse', read(path.join(libDir, 'parse.js'))],
    ['itinerary', read(path.join(libDir, 'itinerary.js'))],
    ['weather', read(path.join(libDir, 'weather.js'))],
    ['culture', read(path.join(libDir, 'culture.js'))],
    // data layer — rewrite require('./cities-...') into embedded CITIES
  ];

  // Build data/index.js replacement that injects CITIES from JSON
  const dataModule = `
'use strict';
const CITIES = __CITIES_JSON__;
const BY_ID = new Map();
const LOOKUP = new Map();
let _version = 1;
function indexCity(city) {
  BY_ID.set(city.id, city);
  LOOKUP.set(String(city.name || '').toLowerCase(), city);
  LOOKUP.set(String(city.pinyin || '').toLowerCase(), city);
  for (const alias of city.aliases || []) LOOKUP.set(String(alias).toLowerCase(), city);
}
CITIES.forEach(indexCity);
function registerDynamicCity(city) {
  if (!city || !city.id || !city.name) throw new Error('动态城市数据不完整');
  if (getCity(city.id) || getCity(city.name)) return getCity(city.name) || getCity(city.id);
  CITIES.push(city); indexCity(city); _version++; return city;
}
function cityVersion() { return _version; }
function getCity(key) {
  if (!key) return null;
  const k = String(key).trim();
  if (BY_ID.has(k)) return BY_ID.get(k);
  const low = k.toLowerCase();
  if (LOOKUP.has(low)) return LOOKUP.get(low);
  return null;
}
function matchCity(query) {
  if (!query) return [];
  const q = String(query).trim().toLowerCase();
  if (!q) return [];
  const exact = LOOKUP.get(q);
  if (exact) return [{ city: exact, score: 100 }];
  const results = [];
  for (const city of CITIES) {
    const names = [city.name, city.pinyin, ...(city.aliases || [])].map((n) => String(n).toLowerCase());
    if (names.includes(q)) { results.push({ city, score: 100 }); continue; }
    for (const n of names) {
      if (n.includes(q) || q.includes(n)) { results.push({ city, score: 60 + Math.min(n.length, q.length) }); break; }
    }
  }
  results.sort((a, b) => b.score - a.score);
  return results;
}
function allCities() { return CITIES.slice(); }
module.exports = { CITIES, getCity, matchCity, allCities, registerDynamicCity, cityVersion };
`.replace('__CITIES_JSON__', citiesJson);

  // tools.js — keep
  const toolsCode = read(path.join(libDir, 'tools.js'));

  // agent + agent-llm optional (llm may be offline)
  const agentCode = read(path.join(libDir, 'agent.js'));
  const llmCode = read(path.join(libDir, 'llm.js'));
  const agentLlmCode = read(path.join(libDir, 'agent-llm.js'));
  const dynCity = read(path.join(libDir, 'dynamic-city.js'));

  // Fix relative requires inside modules to registry names
  function fixRequires(code) {
    return code
      .replace(/require\(['"]\.\.\/data['"]\)/g, 'require("data")')
      .replace(/require\(['"]\.\/data['"]\)/g, 'require("data")')
      .replace(/require\(['"]\.\/geo['"]\)/g, 'require("geo")')
      .replace(/require\(['"]\.\/network['"]\)/g, 'require("network")')
      .replace(/require\(['"]\.\/parse['"]\)/g, 'require("parse")')
      .replace(/require\(['"]\.\/itinerary['"]\)/g, 'require("itinerary")')
      .replace(/require\(['"]\.\/weather['"]\)/g, 'require("weather")')
      .replace(/require\(['"]\.\/culture['"]\)/g, 'require("culture")')
      .replace(/require\(['"]\.\/tools['"]\)/g, 'require("tools")')
      .replace(/require\(['"]\.\/llm['"]\)/g, 'require("llm")')
      .replace(/require\(['"]\.\/agent-llm['"]\)/g, 'require("agent-llm")')
      .replace(/require\(['"]\.\/dynamic-city['"]\)/g, 'require("dynamic-city")')
      .replace(/require\(['"]\.\/agent['"]\)/g, 'require("agent")');
  }

  const parts = [];
  parts.push(`/*! Travel Assistant offline bundle — generated ${new Date().toISOString()} */`);
  parts.push(`(function (global) {
'use strict';
var __mods = {};
var __cache = {};
function __register(name, fn) { __mods[name] = fn; }
function require(name) {
  if (__cache[name]) return __cache[name].exports;
  if (!__mods[name]) throw new Error('Module not found: ' + name);
  var module = { exports: {} };
  __cache[name] = module;
  __mods[name].call(module.exports, module, module.exports, require);
  return module.exports;
}
`);
  parts.push(wrapCJS('data', fixRequires(dataModule)));
  for (const [name, code] of modules) {
    parts.push(wrapCJS(name, fixRequires(code)));
  }
  parts.push(wrapCJS('tools', fixRequires(toolsCode)));
  parts.push(wrapCJS('llm', fixRequires(llmCode)));
  parts.push(wrapCJS('agent-llm', fixRequires(agentLlmCode)));
  parts.push(wrapCJS('dynamic-city', fixRequires(dynCity)));
  parts.push(wrapCJS('agent', fixRequires(agentCode)));

  parts.push(`
global.TravelOffline = {
  require: require,
  data: require('data'),
  parse: require('parse'),
  network: require('network'),
  itinerary: require('itinerary'),
  weather: require('weather'),
  culture: require('culture'),
  tools: require('tools'),
  agent: require('agent'),
  cities: require('data').allCities()
};
})(typeof globalThis !== 'undefined' ? globalThis : this);
`);

  const bundle = parts.join('\n');
  fs.writeFileSync(path.join(OUT, 'vendor-bundle.js'), bundle, 'utf8');
  fs.writeFileSync(path.join(OUT, 'cities.json'), citiesJson, 'utf8');
  console.log('Wrote', path.join(OUT, 'vendor-bundle.js'), 'bytes', bundle.length);
  console.log('Wrote', path.join(OUT, 'cities.json'), 'cities', JSON.parse(citiesJson).length);
}

build();
