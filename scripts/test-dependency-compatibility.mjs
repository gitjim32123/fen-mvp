import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
assert.equal(require('decode-uri-component')('local%20job'), 'local job');
const query = require('query-string');
assert.equal(query.parse(query.stringify({task:'Move boxes', area:'DN11'})).task, 'Move boxes');
assert.match(require('uuid').v4(), /^[\da-f-]{36}$/);
assert.equal(typeof require('@expo/ngrok').connect, 'function');
assert.equal(typeof require('http-cache-semantics'), 'function');
assert.equal(require('minimatch').minimatch('app/auth/sign-in.tsx', '**/*.tsx'), true);
const expoRequire = createRequire(require.resolve('@expo/config-plugins/package.json'));
assert.ok(expoRequire('glob').globSync('app/auth/*.tsx').length >= 3);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
assert.equal(require('image-size').default(png).width, 1);
assert.equal(require('image-size').default('assets/images/fen-logo.png').width, require('image-size-patched').imageSize(readFileSync('assets/images/fen-logo.png')).width);

// Exercise react-native-svg's real CSS integration, with only native rendering stubbed.
const cssPath = path.resolve('node_modules/react-native-svg/lib/commonjs/css/css.js');
const svgRequire = createRequire(cssPath);
const module = {exports:{}};
vm.runInNewContext(readFileSync(cssPath, 'utf8'), {
  module, exports:module.exports, console,
  require(name) { return name === 'react-native-svg' ? {camelCase:s=>s.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())} : svgRequire(name); },
}, {filename:cssPath});
const root = {tag:'svg', props:{}, children:[]};
const style = {tag:'style', props:{}, children:['.notice { fill: red; stroke-width: 2; }'], parent:root};
const rect = {tag:'rect', props:{class:'notice'}, children:[], parent:root};
root.children.push(style, rect);
module.exports.inlineStyles(root);
assert.equal(rect.style.fill, 'red');
assert.equal(rect.style.strokeWidth, '2');

const folder = mkdtempSync(path.join(tmpdir(), 'fen-dependency-check-'));
try {
  writeFileSync(path.join(folder, 'sample.txt'), 'FEN compatibility check');
  const tar = require('tar');
  await tar.c({cwd:folder, file:path.join(folder,'sample.tar')}, ['sample.txt']);
  const entries=[];
  await tar.t({file:path.join(folder,'sample.tar'), onentry:e=>entries.push(e.path)});
  assert.deepEqual(entries, ['sample.txt']);
  const project = require('xcode').project(path.join(folder, 'sample.pbxproj'));
  project.hash = {project:{archiveVersion:1, classes:{}, objectVersion:46, objects:{}, rootObject:'000000000000000000000000'}};
  writeFileSync(project.filepath, project.writeSync());
  project.parseSync();
  assert.equal(String(project.hash.project.archiveVersion), '1');
} finally { rmSync(folder, {recursive:true, force:true}); }
console.log('Dependency compatibility checks passed.');
