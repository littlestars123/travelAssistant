/**
 * Copy offline engines into WeChat miniprogram utils (CommonJS).
 * Output: miniprogram/utils/engines.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'miniprogram', 'utils');
const bundlePath = path.join(ROOT, 'mobile', 'vendor-bundle.js');

function build() {
  fs.mkdirSync(OUT, { recursive: true });
  const bundle = fs.readFileSync(bundlePath, 'utf8');

  // vendor-bundle is an IIFE assigning globalThis.TravelOffline
  // Wrap for WeChat CommonJS + keep browser global for H5 preview shared file
  const header = `/* Generated for WeChat miniprogram — do not edit by hand. */\n`;
  const wrapped =
    header +
    `var __g = (typeof globalThis !== 'undefined' ? globalThis : (typeof wx !== 'undefined' ? wx : this));\n` +
    bundle +
    `\nmodule.exports = (__g.TravelOffline || (typeof TravelOffline !== 'undefined' ? TravelOffline : null));\n`;

  fs.writeFileSync(path.join(OUT, 'engines.js'), wrapped, 'utf8');

  // also copy cities json for debugging
  const citiesSrc = path.join(ROOT, 'mobile', 'cities.json');
  if (fs.existsSync(citiesSrc)) {
    fs.copyFileSync(citiesSrc, path.join(OUT, 'cities.json'));
  }

  console.log('Wrote', path.join(OUT, 'engines.js'), 'bytes', wrapped.length);
}

build();
