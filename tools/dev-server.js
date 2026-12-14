'use strict';
/**
 * Pelayan pembangunan LOKAL sahaja (127.0.0.1). BUKAN untuk production.
 *  - Hidangkan folder frontend/ dengan pengepala keselamatan sebenar daripada frontend/_headers (termasuk CSP).
 *  - /exec menjalankan Code.gs sebenar di atas tiruan Google (tests/mock-gas.js), data dalam memori.
 *  - Skrip Google Identity Services diganti dengan tiruan (/dev/gsi-client.js) kerana GIS sebenar
 *    memerlukan Client ID dan domain berdaftar. Token tiruan disahkan oleh tokeninfo tiruan.
 *  - /dev/* ialah kawalan ujian (maju masa, lihat audit, set semula).
 * Guna: node tools/dev-server.js [port]
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { binaGlobal, buatIdToken } = require('../tests/mock-gas');

const PORT = Number(process.argv[2] || process.env.PORT || 5173);
const FRONTEND = path.join(__dirname, '..', 'frontend');
const CLIENT_ID = 'dev-client-id.apps.googleusercontent.com';
const AKAUN = [
  { email: 'admin@dev.test', nama: 'ADMIN UJIAN', role: 'ADMIN', aktif: true },
  { email: 'pemerhati@dev.test', nama: 'TUAN MADYA UJIAN', role: 'PEMERHATI', aktif: true },
  { email: 'nyahaktif@dev.test', nama: 'PEGAWAI NYAHAKTIF', role: 'PEMERHATI', aktif: false },
];
const AKAUN_ASING = 'tak.berdaftar@gmail.com';

let sistem;
function mula() {
  sistem = binaGlobal({ email: 'admin@dev.test' });
  sistem.g.setupSystem();
  const ss = sistem.ss;
  const tet = ss.getSheetByName('Tetapan');
  tet.getRange(tet.jadual().findIndex((r) => r[0] === 'google_client_id') + 1, 2).setValue(CLIENT_ID);
  const peng = ss.getSheetByName('Pengguna');
  // pengguna ujian tambahan (admin@dev.test sudah di-seed oleh setupSystem)
  AKAUN.slice(1).forEach((a) => {
    peng.getRange(peng.getLastRow() + 1, 1, 1, 7).setValues([[a.email, a.nama, a.role, a.aktif, new Date(sistem.ctx.now).toISOString(), 'admin@dev.test', '']]);
  });
}
mula();

function parseHeaders() {
  const t = fs.readFileSync(path.join(FRONTEND, '_headers'), 'utf8').split(/\r?\n/);
  const h = {};
  t.forEach((l) => { const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(l); if (m) h[m[1]] = m[2]; });
  delete h['Strict-Transport-Security']; // HTTP lokal
  return h;
}
const HDR = parseHeaders();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };

const GIS_PALSU = `
(function(){
  var cb=null, cid=null;
  window.google={accounts:{id:{
    initialize:function(o){cb=o.callback;cid=o.client_id;},
    disableAutoSelect:function(){},
    renderButton:function(el){
      var s=document.createElement('select');s.id='gis-akaun';s.setAttribute('aria-label','Akaun Google palsu');
      ${JSON.stringify([...AKAUN.map((a) => a.email), AKAUN_ASING])}.forEach(function(e){var o=document.createElement('option');o.value=e;o.textContent=e;s.appendChild(o);});
      var b=document.createElement('button');b.id='gis-butang';b.type='button';b.textContent='Log masuk dengan Google (PALSU, dev)';
      b.addEventListener('click',function(){window.__loginSebagai(s.value);});
      el.appendChild(s);el.appendChild(b);
    }
  }}};
  window.__loginSebagai=function(email,pilihan){
    return fetch('/dev/token?email='+encodeURIComponent(email)+'&aud='+encodeURIComponent((pilihan&&pilihan.aud)||cid)+(pilihan&&pilihan.sig?'&sig='+pilihan.sig:'')+(pilihan&&pilihan.verified===false?'&verified=0':'')+(pilihan&&pilihan.exp?'&exp='+pilihan.exp:''))
      .then(function(r){return r.text();}).then(function(t){cb({credential:t});});
  };
})();`;

function baca(req) {
  return new Promise((ok) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => ok(d)); });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const hantar = (kod, jenis, badan, extra) => { res.writeHead(kod, Object.assign({ 'Content-Type': jenis, 'Cache-Control': 'no-store' }, HDR, extra || {})); res.end(badan); };
  const json = (kod, o) => hantar(kod, 'application/json; charset=utf-8', JSON.stringify(o));
  try {
    if (url.pathname === '/exec') {
      const ext = { 'Access-Control-Allow-Origin': '*' };
      if (req.method === 'GET') return hantar(200, 'application/json; charset=utf-8', sistem.g.doGet().getContent(), ext);
      if (req.method === 'POST') {
        const body = await baca(req);
        if (typeof sistem.g.doPost !== 'function') return hantar(200, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: { code: 'BELUM_ADA', message: 'doPost belum ada (Fasa 0)' } }), ext);
        return hantar(200, 'application/json; charset=utf-8', sistem.g.doPost({ postData: { contents: body } }).getContent(), ext);
      }
      return hantar(405, 'text/plain', 'kaedah tak dibenarkan');
    }
    if (url.pathname === '/dev/token') {
      const q = url.searchParams;
      const exp = q.get('exp') ? Number(q.get('exp')) : Math.floor(sistem.ctx.now / 1000) + 3600;
      return hantar(200, 'text/plain', buatIdToken({ iss: 'https://accounts.google.com', aud: q.get('aud'), email: q.get('email'), email_verified: q.get('verified') !== '0', exp }, q.get('sig') || 'ok'));
    }
    if (url.pathname === '/dev/maju') { sistem.ctx.maju(Number(url.searchParams.get('minit') || 0) * 60000); return json(200, { sekarang: new Date(sistem.ctx.now).toISOString() }); }
    if (url.pathname === '/dev/audit') return json(200, sistem.ss.getSheetByName('AuditLog').jadual());
    if (url.pathname === '/dev/pengguna') return json(200, sistem.ss.getSheetByName('Pengguna').jadual());
    if (url.pathname === '/dev/reset') { mula(); return json(200, { ok: true }); }
    if (url.pathname === '/dev/gsi-client.js') return hantar(200, MIME['.js'], GIS_PALSU);
    if (url.pathname === '/config.js') {
      return hantar(200, MIME['.js'], `window.APP_CONFIG = { API_URL: '/exec', GOOGLE_CLIENT_ID: '${CLIENT_ID}' };`);
    }

    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const fail = path.normalize(path.join(FRONTEND, rel));
    if (!fail.startsWith(FRONTEND + path.sep)) return hantar(403, 'text/plain', 'terlarang');
    if (!fs.existsSync(fail) || !fs.statSync(fail).isFile()) return hantar(404, 'text/plain', 'tiada');
    if (path.basename(fail) === '_headers') return hantar(404, 'text/plain', 'tiada');
    let isi = fs.readFileSync(fail);
    if (rel === '/index.html') isi = Buffer.from(isi.toString('utf8').replace('https://accounts.google.com/gsi/client', '/dev/gsi-client.js'));
    return hantar(200, MIME[path.extname(fail)] || 'application/octet-stream', isi);
  } catch (e) {
    console.error(e);
    return hantar(500, 'text/plain', 'ralat dev-server: ' + e.message);
  }
});

server.listen(PORT, '127.0.0.1', () => console.log('Dev server: http://127.0.0.1:' + PORT));
module.exports = { server };
