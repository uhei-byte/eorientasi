'use strict';
// Semakan statik frontend dan kod: peraturan keselamatan TRD seksyen 6 yang boleh dikunci dalam ujian automatik.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FE = path.join(__dirname, '..', 'frontend');
const baca = (f) => fs.readFileSync(path.join(FE, f), 'utf8');
const appJs = baca('app.js');
const html = baca('index.html');
const headers = baca('_headers');
const codeGs = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');

test('XSS: app.js tidak guna innerHTML/outerHTML/insertAdjacentHTML/document.write/eval/new Function', () => {
  for (const corak of [/\.innerHTML/, /\.outerHTML/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function/, /setTimeout\s*\(\s*['"`]/]) {
    assert.ok(!corak.test(appJs), 'dijumpai: ' + corak);
  }
});

test('XSS: index.html tiada skrip inline, atribut on*, atau style inline', () => {
  const skrip = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(skrip.length >= 3);
  for (const [, attrs, isi] of skrip) {
    assert.ok(/\bsrc=/.test(attrs), 'skrip inline: ' + isi.slice(0, 40));
    assert.equal(isi.trim(), '');
  }
  assert.ok(!/\son\w+\s*=/i.test(html));
  assert.ok(!/\sstyle\s*=/i.test(html));
  const sumber = skrip.map((s) => /src="([^"]+)"/.exec(s[1])[1]);
  for (const s of sumber) assert.ok(!/^https?:/.test(s) || s === 'https://accounts.google.com/gsi/client', 'sumber luar tak dibenarkan: ' + s);
});

test('CSP dalam _headers: skrip ketat (tiada unsafe-inline/unsafe-eval), hanya domain yang perlu', () => {
  const csp = /Content-Security-Policy:\s*(.+)/.exec(headers)[1];
  assert.ok(!/unsafe-eval/.test(csp));
  assert.ok(!/unsafe-inline/.test(/script-src[^;]*/.exec(csp)[0]), 'skrip mesti kekal ketat');
  // Butang Log Masuk Google menyuntik <style> dan atribut style; tanpa ini ia rosak pada laman sebenar.
  assert.match(csp, /style-src 'self' 'unsafe-inline' https:\/\/accounts\.google\.com\/gsi\/style/);
  assert.match(csp, /script-src 'self' https:\/\/accounts\.google\.com\/gsi\/client(;|$)/);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /connect-src[^;]*https:\/\/script\.google\.com/);
  assert.match(csp, /connect-src[^;]*https:\/\/script\.googleusercontent\.com/);
  const domain = [...csp.matchAll(/https?:\/\/([a-z0-9.*-]+)/g)].map((m) => m[1]);
  for (const d of domain) assert.ok(['accounts.google.com', 'script.google.com', 'script.googleusercontent.com', '*.googleusercontent.com'].includes(d), 'domain luar tak dijangka: ' + d);
  for (const p of ['X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY', 'Referrer-Policy: no-referrer']) assert.ok(headers.includes(p), p);
});

test('config.js: tiada rahsia, hanya dua nilai awam (kosong atau berbentuk betul)', () => {
  const c = baca('config.js');
  assert.match(c, /API_URL:\s*'(https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec)?'/);
  assert.match(c, /GOOGLE_CLIENT_ID:\s*'([\w-]+\.apps\.googleusercontent\.com)?'/);
  assert.ok(!/secret|password|token|key\s*:/i.test(c.replace(/\/\/.*$/gm, '')));
});

test('pustaka tempatan wujud (tiada CDN): Chart.js, ExcelJS, sprite ikon, lesen Lucide', () => {
  for (const f of ['lib/chart.umd.js', 'lib/exceljs.min.js', 'lib/icons/sprite.svg', 'lib/LICENSE-lucide.txt']) {
    assert.ok(fs.existsSync(path.join(FE, f)), f);
    assert.ok(fs.statSync(path.join(FE, f)).size > 500, f + ' terlalu kecil');
  }
});

test('semua ikon yang dirujuk app.js wujud dalam sprite', () => {
  const sprite = baca('lib/icons/sprite.svg');
  const dirujuk = new Set([...appJs.matchAll(/ikon\('([\w-]+)'/g)].map((m) => m[1]).concat([...appJs.matchAll(/ikon:\s*'([\w-]+)'/g)].map((m) => m[1]), [...appJs.matchAll(/'(?:ikon-besar)'/g)].length ? [] : []));
  const dalamPapar = [...appJs.matchAll(/(?:kadTengah\([^,]*,\s*|ikon\()'([\w-]+)'/g)].map((m) => m[1]);
  for (const nama of new Set([...dirujuk, ...dalamPapar])) {
    assert.ok(sprite.includes('id="' + nama + '"'), 'ikon tiada dalam sprite: ' + nama);
  }
  assert.ok(dirujuk.size >= 10);
});

test('Code.gs tiada e-mel dikeraskan dan tiada rahsia/kunci', () => {
  assert.ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(codeGs), 'jumpa e-mel dalam Code.gs');
  assert.ok(!/apps\.googleusercontent\.com/.test(codeGs), 'Client ID tak boleh dikeraskan');
  assert.ok(!/AKfycb|client_secret|api[_-]?key/i.test(codeGs));
});

test('Code.gs: tulis selalu melalui LockService; tiada akses Sheet terus dalam handler action selain pembantu', () => {
  assert.match(codeGs, /LockService\.getScriptLock\(\)/);
  // setiap action tulis ditanda dan dibungkus
  assert.match(codeGs, /if \(def\.tulis\) \{\s*data = dalamKunci_\(jalan\)/);
  const tulisAction = [...codeGs.matchAll(/'([\w.]+)':\s*\{[^}]*tulis:\s*true/g)].map((m) => m[1]);
  assert.ok(tulisAction.length >= 8, 'action tulis: ' + tulisAction.join(', '));
  const semuaTulis = [...codeGs.matchAll(/'([\w]+\.(?:create|createBatch|update|susun|delete|tandaDiberi)|import\.\w+|backup\.sekarang)':\s*\{/g)].map((m) => m[1]);
  assert.deepEqual(tulisAction.sort(), semuaTulis.sort());
});

test('Code.gs: kebenaran menggunakan role daripada Sheet (cariPengguna_) bukan daripada client', () => {
  assert.match(codeGs, /function sahkanSesi_[\s\S]*cariPengguna_\(s\.e\)/);
  assert.ok(!/payload\.role\s*[=!]==?\s*'ADMIN'/.test(codeGs));
  assert.ok(!/req\.role|req\.pengguna|payload\.pengguna\b/.test(codeGs));
});

test('CSS: bekas jadual diposisikan supaya teks tersembunyi tidak melebarkan halaman telefon', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'frontend', 'style.css'), 'utf8');
  assert.match(css, /\.bungkus-jadual\s*\{[^}]*position:\s*relative/);
});
