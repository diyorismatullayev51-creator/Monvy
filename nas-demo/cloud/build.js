#!/usr/bin/env node
'use strict';
// Собирает один модуль worker.js из тех же исходников, без npm и внешних import: node nas-demo/cloud/build.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), OUT = path.join(__dirname, 'worker.js');
function build() {
  const mods = new Map();
  const add = file => {
    const id = path.relative(ROOT, file).split(path.sep).join('/'); if (mods.has(id)) return id;
    mods.set(id, ''); const dir = path.dirname(file);
    mods.set(id, fs.readFileSync(file, 'utf8').replace(/require\('([^']+)'\)/g, (_, p) => { if (!p.startsWith('.')) throw new Error(`${id}: внешний модуль ${p}`); return `require('${add(path.join(dir, p))}')`; }));
    return id;
  };
  const main = add(path.join(__dirname, 'src', 'index.js'));
  return `// Собрано из nas-demo/cloud/src командой node nas-demo/cloud/build.js. Руками не править.\n// Секретов и внешних import здесь нет. Настройка: nas-demo/cloud/README.md\nconst files = {\n` +
    [...mods].map(([id, src]) => `'${id}': function (module, exports, require) {\n${src.trimEnd()}\n},\n`).join('') +
    `};\nconst cache = {};\nconst require = id => { if (!cache[id]) { cache[id] = { exports: {} }; files[id].call(cache[id].exports, cache[id], cache[id].exports, require); } return cache[id].exports; };\nexport default require('${main}');\n`;
}
if (require.main === module) { fs.writeFileSync(OUT, build()); console.log('Готово:', OUT); }
module.exports = { build, OUT };
