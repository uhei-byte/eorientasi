'use strict';
// Fasa 1: login Google, sesi, role, urus pengguna, audit. Rujuk IPD seksyen 5 (1.1-1.6) dan seksyen 6.
const test = require('node:test');
const assert = require('node:assert/strict');
const { binaGlobal, buatIdToken } = require('./mock-gas');

const J = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x)); // lintas-realm (vm) jadi biasa
const eq = (a, b, m) => assert.deepStrictEqual(J(a), J(b), m);

const CLIENT = 'abc-123.apps.googleusercontent.com';
const ADMIN = 'admin.ikn@moh.gov.my';
const MIN = 60 * 1000;
const JAM = 60 * MIN;

function sedia(opsi) {
  const s = binaGlobal(Object.assign({ email: ADMIN }, opsi));
  s.g.setupSystem();
  const tet = s.ss.getSheetByName('Tetapan');
  if (!(opsi && opsi.tanpaClientId)) tet.getRange(tet.jadual().findIndex((r) => r[0] === 'google_client_id') + 1, 2).setValue(CLIENT);
  return s;
}
const panggil = (s, action, token, payload) => J(s.g.laksana_({ action, token, payload }));
function idToken(s, email, lebih) {
  const p = Object.assign({ iss: 'https://accounts.google.com', aud: CLIENT, email, email_verified: true, exp: Math.floor(s.ctx.now / 1000) + 3600 }, (lebih && lebih.payload) || {});
  return buatIdToken(p, lebih && lebih.sig);
}
const login = (s, email, lebih) => panggil(s, 'login', null, { idToken: idToken(s, email, lebih) });
function masukSebagai(s, email) {
  const r = login(s, email);
  assert.equal(r.ok, true, 'login ' + email + ' patut berjaya: ' + JSON.stringify(r));
  return r.data.token;
}
const audit = (s) => s.ss.getSheetByName('AuditLog').jadual().slice(1);
const senaraiPengguna = (s) => s.ss.getSheetByName('Pengguna').jadual().slice(1);
function tambahPemerhati(s, tokenAdmin, email, nama) {
  const r = panggil(s, 'pengguna.create', tokenAdmin, { email, nama: nama || 'PEGAWAI', role: 'PEMERHATI' });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}

// ---------------------------------------------------------------- login (1.2)
test('login ADMIN berjaya: token 64 hex, role, idle 30 minit, last_login dan LOGIN_OK direkod', () => {
  const s = sedia();
  const r = login(s, ADMIN);
  assert.equal(r.ok, true);
  assert.match(r.data.token, /^[0-9a-f]{64}$/);
  eq(r.data.pengguna, { email: ADMIN, nama: 'ADMIN.IKN', role: 'ADMIN' });
  assert.equal(r.data.idle_minit, 30);
  assert.equal(r.data.sesi_jam, 6);
  assert.match(String(senaraiPengguna(s)[0][6]), /^2026-12-09T/, 'last_login dikemas kini sebagai teks ISO');
  const a = audit(s);
  assert.equal(a.length, 1);
  eq(a[0].slice(2, 6), [ADMIN, 'LOGIN_OK', 'Pengguna', ADMIN]);
});

test('login: e-mel dalam token huruf besar tetap padan (dinormalkan)', () => {
  const s = sedia();
  assert.equal(login(s, 'ADMIN.IKN@MOH.GOV.MY').ok, true);
});

test('login: token tidak disimpan sebagai teks biasa dalam cache (hanya hash)', () => {
  const s = sedia();
  const r = login(s, ADMIN);
  const kunci = [...s.cache.keys()];
  assert.ok(kunci.length >= 1);
  assert.ok(kunci.every((k) => !k.includes(r.data.token)), 'kunci cache tak boleh mengandungi token');
  assert.ok([...s.cache.values()].every((v) => !v.v.includes(r.data.token)), 'nilai cache tak boleh mengandungi token');
});

test('login: dua sesi untuk pengguna yang sama bebas; log keluar satu tak menjejas yang lain', () => {
  const s = sedia();
  const t1 = masukSebagai(s, ADMIN);
  const t2 = masukSebagai(s, ADMIN);
  assert.notEqual(t1, t2);
  panggil(s, 'logout', t1);
  assert.equal(panggil(s, 'me', t1).error.code, 'SESI_TAMAT');
  assert.equal(panggil(s, 'me', t2).ok, true);
});

test('login: token Google tidak sah ditolak (aud salah, luput, email belum sahih, tandatangan rosak, iss palsu, format salah)', () => {
  const s = sedia();
  const kes = {
    'aud salah': idToken(s, ADMIN, { payload: { aud: 'lain.apps.googleusercontent.com' } }),
    'luput': idToken(s, ADMIN, { payload: { exp: Math.floor(s.ctx.now / 1000) - 10 } }),
    'email_verified false': idToken(s, ADMIN, { payload: { email_verified: false } }),
    'tandatangan rosak': idToken(s, ADMIN, { sig: 'bad' }),
    'iss palsu': idToken(s, ADMIN, { payload: { iss: 'https://evil.example' } }),
    'bukan JWT': 'bukan-jwt',
    'kosong': '',
  };
  for (const [nama, tok] of Object.entries(kes)) {
    const r = panggil(s, 'login', null, { idToken: tok });
    assert.equal(r.ok, false, nama);
    assert.equal(r.error.code, 'LOGIN_TIDAK_SAH', nama);
  }
  for (const tok of [undefined, null, 123, {}, [], 'a'.repeat(5000) + '.b.c']) {
    assert.equal(panggil(s, 'login', null, { idToken: tok }).error.code, 'LOGIN_TIDAK_SAH');
  }
  assert.equal([...s.cache.keys()].filter((k) => k.startsWith('sesi_')).length, 0, 'tiada sesi dicipta');
  assert.ok(!audit(s).some((r) => r[3] === 'LOGIN_OK'));
});

test('login: aud sepatutnya dibanding dengan google_client_id dalam Tetapan (bukan nilai dari client)', () => {
  const s = sedia();
  const r = panggil(s, 'login', null, { idToken: idToken(s, ADMIN), clientId: 'lain', aud: 'lain' });
  assert.equal(r.ok, true);
});

test('login: tanpa google_client_id -> SISTEM_BELUM_SEDIA dan tiada panggilan ke Google', () => {
  const s = sedia({ tanpaClientId: true });
  const r = login(s, ADMIN);
  assert.equal(r.error.code, 'SISTEM_BELUM_SEDIA');
  assert.equal(s.ctx.fetchBil, 0);
});

test('login: Google tidak dapat dihubungi -> ralat server, bukan "akses ditolak" dan tiada audit palsu', () => {
  const s = sedia();
  s.ctx.fetchHandler = () => ({ code: 503, body: '' });
  const r = login(s, ADMIN);
  assert.equal(r.error.code, 'RALAT_SERVER');
  assert.equal(audit(s).length, 0);
  s.ctx.fetchHandler = () => { throw new Error('rangkaian putus'); };
  assert.equal(login(s, ADMIN).error.code, 'RALAT_SERVER');
});

// ---------------------------------------------------------------- tolak e-mel tak berdaftar / nyahaktif (1.2, 1.6)
test('E-MEL TAK BERDAFTAR ditolak, LOGIN_DITOLAK direkod dengan e-mel, tiada token', () => {
  const s = sedia();
  const r = login(s, 'orang.asing@gmail.com');
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'LOGIN_DITOLAK');
  assert.ok(!('token' in (r.data || {})));
  const a = audit(s);
  assert.equal(a.length, 1);
  eq(a[0].slice(2, 5), ['orang.asing@gmail.com', 'LOGIN_DITOLAK', 'Pengguna']);
  assert.match(String(a[0][6]), /tidak berdaftar/);
});

test('AKAUN DINYAHAKTIF ditolak walaupun akaun Google sah; mesej sama dengan tak berdaftar (tak bocor)', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  tambahPemerhati(s, tA, 'madya@moh.gov.my', 'TUAN MADYA');
  panggil(s, 'pengguna.update', tA, { email: 'madya@moh.gov.my', aktif: false });
  const ditolak = login(s, 'madya@moh.gov.my');
  const asing = login(s, 'asing@gmail.com');
  assert.equal(ditolak.error.code, 'LOGIN_DITOLAK');
  assert.equal(ditolak.error.message, asing.error.message);
  assert.ok(audit(s).some((r) => r[2] === 'madya@moh.gov.my' && r[3] === 'LOGIN_DITOLAK' && /dinyahaktifkan/.test(r[6])));
});

test('sesi sedia ada terhenti serta-merta bila pengguna dinyahaktifkan (role/aktif dibaca daripada Sheet)', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  tambahPemerhati(s, tA, 'madya@moh.gov.my');
  const tM = masukSebagai(s, 'madya@moh.gov.my');
  assert.equal(panggil(s, 'me', tM).ok, true);
  panggil(s, 'pengguna.update', tA, { email: 'madya@moh.gov.my', aktif: false });
  assert.equal(panggil(s, 'me', tM).error.code, 'SESI_TAMAT');
});

test('role diambil daripada Sheet: turunkan role Admin kedua, token lama hilang kuasa Admin serta-merta', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  panggil(s, 'pengguna.create', tA, { email: 'admin2@moh.gov.my', nama: 'ADMIN DUA', role: 'ADMIN' });
  const t2 = masukSebagai(s, 'admin2@moh.gov.my');
  assert.equal(panggil(s, 'pengguna.list', t2).ok, true);
  panggil(s, 'pengguna.update', tA, { email: 'admin2@moh.gov.my', role: 'PEMERHATI' });
  assert.equal(panggil(s, 'pengguna.list', t2).error.code, 'TIADA_KEBENARAN');
});

// ---------------------------------------------------------------- rate limit
test('RATE LIMIT: 5 gagal dibenarkan, percubaan ke-6 disekat sementara, tetingkap 15 minit', () => {
  const s = sedia();
  const e = 'penyerang@gmail.com';
  for (let i = 1; i <= 5; i++) assert.equal(login(s, e).error.code, 'LOGIN_DITOLAK', 'percubaan ' + i);
  const ke6 = login(s, e);
  assert.equal(ke6.error.code, 'TERLALU_BANYAK_PERCUBAAN');
  assert.equal(audit(s).filter((r) => r[2] === e).length, 5, 'percubaan disekat tidak membanjiri audit');
  s.ctx.maju(14 * MIN);
  assert.equal(login(s, e).error.code, 'TERLALU_BANYAK_PERCUBAAN', 'masih disekat pada minit ke-14');
  s.ctx.maju(2 * MIN);
  assert.equal(login(s, e).error.code, 'LOGIN_DITOLAK', 'tetingkap tamat selepas 15 minit');
});

test('RATE LIMIT: dikira per e-mel; pengguna sah dan e-mel lain tidak terjejas', () => {
  const s = sedia();
  for (let i = 0; i < 6; i++) login(s, 'a@gmail.com');
  assert.equal(login(s, 'b@gmail.com').error.code, 'LOGIN_DITOLAK');
  assert.equal(login(s, ADMIN).ok, true);
});

test('RATE LIMIT: tak boleh kunci orang lain (kiraan hanya selepas token Google sah untuk e-mel itu)', () => {
  const s = sedia();
  for (let i = 0; i < 10; i++) login(s, ADMIN, { sig: 'bad' }); // penyerang tak boleh hasilkan token sah
  assert.equal(login(s, ADMIN).ok, true);
});

test('RATE LIMIT: token tak sah dihad dalam audit (maks 20) supaya AuditLog tak dibanjiri', () => {
  const s = sedia();
  for (let i = 0; i < 60; i++) login(s, ADMIN, { sig: 'bad' });
  assert.equal(audit(s).filter((r) => r[3] === 'LOGIN_DITOLAK').length, 20);
});

test('RATE LIMIT: login berjaya mengosongkan kiraan gagal', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  const e = 'baru@moh.gov.my';
  for (let i = 0; i < 4; i++) login(s, e);
  tambahPemerhati(s, tA, e);
  assert.equal(login(s, e).ok, true);
  panggil(s, 'pengguna.update', tA, { email: e, aktif: false });
  for (let i = 0; i < 5; i++) assert.equal(login(s, e).error.code, 'LOGIN_DITOLAK', 'kiraan bermula semula pada ' + (i + 1));
  assert.equal(login(s, e).error.code, 'TERLALU_BANYAK_PERCUBAAN');
});

// ---------------------------------------------------------------- token / sesi (TRD 5)
test('TOKEN: tiada token, token rekaan, format salah, bukan string -> SESI_TAMAT', () => {
  const s = sedia();
  masukSebagai(s, ADMIN);
  for (const tok of [undefined, null, '', 'rekaan', 'a'.repeat(64), '0'.repeat(64), 'A'.repeat(64), 12345, {}, [], true]) {
    const r = panggil(s, 'me', tok);
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'SESI_TAMAT', JSON.stringify(tok));
  }
});

test('TOKEN: luput selepas 6 jam walaupun aktif; idle 30 minit tamatkan sesi', () => {
  const s = sedia();
  let t = masukSebagai(s, ADMIN);
  s.ctx.maju(29 * MIN);
  assert.equal(panggil(s, 'me', t).ok, true, 'minit ke-29: masih sah (dan diperbaharui)');
  s.ctx.maju(29 * MIN);
  assert.equal(panggil(s, 'me', t).ok, true, 'aktiviti menyambung idle');
  s.ctx.maju(31 * MIN);
  assert.equal(panggil(s, 'me', t).error.code, 'SESI_TAMAT', 'idle >30 minit');

  t = masukSebagai(s, ADMIN);
  for (let i = 0; i < 17; i++) { s.ctx.maju(20 * MIN); assert.equal(panggil(s, 'me', t).ok, true, 'aktif minit ' + (i + 1) * 20); } // 5j40m
  s.ctx.maju(19 * MIN); // 5j59m
  assert.equal(panggil(s, 'me', t).ok, true);
  s.ctx.maju(2 * MIN); // 6j01m
  assert.equal(panggil(s, 'me', t).error.code, 'SESI_TAMAT', 'had mutlak 6 jam');
});

test('TOKEN: token luput juga ditolak untuk action tulis dan tiada baris ditulis', () => {
  const s = sedia();
  const t = masukSebagai(s, ADMIN);
  s.ctx.maju(31 * MIN);
  const sebelum = J(senaraiPengguna(s));
  const r = panggil(s, 'pengguna.create', t, { email: 'x@moh.gov.my', nama: 'X', role: 'ADMIN' });
  assert.equal(r.error.code, 'SESI_TAMAT');
  eq(senaraiPengguna(s), sebelum);
});

test('TOKEN: selepas log keluar token ditolak; log keluar dua kali dan tanpa token tidak ralat', () => {
  const s = sedia();
  const t = masukSebagai(s, ADMIN);
  assert.equal(panggil(s, 'logout', t).ok, true);
  assert.equal(panggil(s, 'me', t).error.code, 'SESI_TAMAT');
  assert.equal(panggil(s, 'logout', t).ok, true);
  assert.equal(panggil(s, 'logout', undefined).ok, true);
});

test('TOKEN: TTL cache tak pernah melebihi 6 jam (had CacheService) walaupun sesi_jam ditetapkan lebih', () => {
  const s = sedia();
  const tet = s.ss.getSheetByName('Tetapan');
  tet.getRange(tet.jadual().findIndex((r) => r[0] === 'sesi_jam') + 1, 2).setValue('24');
  const r = login(s, ADMIN); // tiruan akan melempar jika TTL > 21600
  assert.equal(r.ok, true);
  assert.equal(r.data.sesi_jam, 6);
});

// ---------------------------------------------------------------- role check (1.3, BSD 4)
test('AKSES TANPA KEBENARAN: Pemerhati ditolak di server untuk semua action Admin, tiada kesan', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  tambahPemerhati(s, tA, 'madya@moh.gov.my');
  const tM = masukSebagai(s, 'madya@moh.gov.my');
  const sebelum = J(senaraiPengguna(s));
  const auditSebelum = audit(s).length;
  const cubaan = [
    ['pengguna.list', {}],
    ['pengguna.create', { email: 'jahat@gmail.com', nama: 'JAHAT', role: 'ADMIN' }],
    ['pengguna.update', { email: 'madya@moh.gov.my', role: 'ADMIN' }],
    ['pengguna.update', { email: ADMIN, aktif: false }],
  ];
  for (const [a, p] of cubaan) {
    const r = panggil(s, a, tM, p);
    assert.equal(r.ok, false, a);
    assert.equal(r.error.code, 'TIADA_KEBENARAN', a);
  }
  eq(senaraiPengguna(s), sebelum);
  assert.equal(audit(s).length, auditSebelum);
  assert.equal(panggil(s, 'me', tM).data.pengguna.role, 'PEMERHATI');
});

test('AKSES: tanpa token ke action berkuasa -> SESI_TAMAT; deny-by-default untuk action tak dikenali', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  assert.equal(panggil(s, 'pengguna.list', null).error.code, 'SESI_TAMAT');
  for (const a of ['pesakit.export', 'borang', 'import.csv', 'audit.padam', 'backupSekarang', '', 'LOGIN', ' login', 'pengguna.delete', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.equal(panggil(s, a, tA, {}).error.code, 'ACTION_TAK_DIKENALI', JSON.stringify(a));
  }
  for (const a of [undefined, null, 5, {}, ['login'], true]) {
    assert.equal(panggil(s, a, tA, {}).error.code, 'ACTION_TAK_DIKENALI');
  }
});

test('STRUKTUR: setiap action selain login/logout mempunyai senarai role yang sah', () => {
  const { g } = sedia();
  const nama = Object.keys(g.ACTIONS);
  assert.ok(nama.length >= 5);
  for (const a of nama) {
    const d = g.ACTIONS[a];
    if (a === 'login' || a === 'logout') { assert.equal(d.roles, undefined); continue; }
    assert.ok(Array.isArray(d.roles) && d.roles.length > 0, a + ' mesti ada roles');
    assert.ok(d.roles.every((r) => ['ADMIN', 'PEMERHATI'].includes(r)), a);
  }
  // setiap action yang mengubah data mesti ditanda `tulis` (dikunci LockService)
  for (const a of nama) assert.equal(!!g.ACTIONS[a].tulis, /\.(create|createBatch|update|susun|delete|tandaDiberi)$|^import\.|^backup\.sekarang$/.test(a), 'tanda tulis: ' + a);
});

test('PERMINTAAN: bentuk body tak sah ditolak dengan ralat terkawal', () => {
  const s = sedia();
  for (const body of [null, undefined, 'teks', 42, [], [{ action: 'login' }]]) {
    assert.equal(J(s.g.laksana_(body)).error.code, 'PERMINTAAN_TAK_SAH');
  }
  assert.equal(panggil(s, 'me', 'x', 'bukan objek').error.code, 'SESI_TAMAT', 'payload bukan objek diabaikan, token tetap disemak');
});

test('doPost: kontrak JSON, JSON rosak, body terlalu besar, kandungan bukan teks', () => {
  const s = sedia();
  const hantar = (isi) => s.g.doPost({ postData: { contents: isi } });
  const ok = hantar(JSON.stringify({ action: 'login', payload: { idToken: idToken(s, ADMIN) } }));
  assert.equal(ok.mime, 'JSON');
  const j = JSON.parse(ok.getContent());
  assert.equal(j.ok, true);
  assert.ok(j.data.token);
  assert.equal(JSON.parse(hantar('{rosak').getContent()).error.code, 'PERMINTAAN_TAK_SAH');
  assert.equal(JSON.parse(hantar('x'.repeat(100001)).getContent()).error.code, 'PERMINTAAN_TAK_SAH');
  assert.equal(JSON.parse(s.g.doPost({}).getContent()).error.code, 'PERMINTAAN_TAK_SAH');
  assert.equal(JSON.parse(s.g.doPost(undefined).getContent()).error.code, 'PERMINTAAN_TAK_SAH');
  assert.equal(JSON.parse(hantar('null').getContent()).error.code, 'PERMINTAAN_TAK_SAH');
});

test('RALAT SERVER tak bocor butiran dalaman (stack, nama sheet)', () => {
  const s = sedia();
  const t = masukSebagai(s, ADMIN);
  s.ss.sheets = s.ss.sheets.filter((x) => x.name !== 'Pengguna'); // simulasi kerosakan
  const r = panggil(s, 'pengguna.list', t);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'RALAT_SERVER');
  assert.ok(!/Pengguna|TypeError|Cannot read|\.gs|\bat \w+\(/.test(r.error.message), r.error.message);
  assert.equal(s.ctx.kunciDipegang, false);
});

// ---------------------------------------------------------------- urus pengguna (1.5, F-02)
test('pengguna.create: Admin tambah Pemerhati dan dia boleh log masuk serta-merta, nampak hanya role sendiri', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  const r = panggil(s, 'pengguna.create', tA, { email: '  Pegawai.Contoh@MOH.gov.my ', nama: '  Pegawai   Contoh  Satu ', role: 'PEMERHATI' });
  assert.equal(r.ok, true);
  eq(Object.keys(r.data.pengguna).sort(), ['aktif', 'created_at', 'created_by', 'email', 'last_login', 'nama', 'role']);
  assert.equal(r.data.pengguna.email, 'pegawai.contoh@moh.gov.my');
  assert.equal(r.data.pengguna.nama, 'Pegawai Contoh Satu');
  assert.equal(r.data.pengguna.aktif, true);
  assert.equal(r.data.pengguna.created_by, ADMIN);
  const l = login(s, 'pegawai.contoh@moh.gov.my');
  assert.equal(l.ok, true);
  assert.equal(l.data.pengguna.role, 'PEMERHATI');
  assert.ok(audit(s).some((x) => x[3] === 'PENGGUNA_UBAH' && x[2] === ADMIN && x[5] === 'pegawai.contoh@moh.gov.my' && /tambah pengguna/.test(x[6])));
});

test('pengguna.create: role lalai PEMERHATI bila tidak dinyatakan', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  assert.equal(panggil(s, 'pengguna.create', tA, { email: 'a@moh.gov.my', nama: 'A' }).data.pengguna.role, 'PEMERHATI');
});

test('pengguna.create: validasi (e-mel, nama, role, pendua) dengan mesej BM dan nama medan', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  const salah = (p, kod, medan) => {
    const r = panggil(s, 'pengguna.create', tA, p);
    assert.equal(r.ok, false, JSON.stringify(p));
    assert.equal(r.error.code, kod, JSON.stringify(p));
    assert.equal(r.error.field, medan, JSON.stringify(p));
  };
  salah({ nama: 'A', role: 'PEMERHATI' }, 'VALIDASI', 'email');
  salah({ email: '', nama: 'A' }, 'VALIDASI', 'email');
  salah({ email: 'bukan-emel', nama: 'A' }, 'VALIDASI', 'email');
  salah({ email: 'a@b', nama: 'A' }, 'VALIDASI', 'email');
  salah({ email: 'a b@moh.gov.my', nama: 'A' }, 'VALIDASI', 'email');
  salah({ email: 'x'.repeat(250) + '@moh.gov.my', nama: 'A' }, 'VALIDASI', 'email');
  salah({ email: ['a@moh.gov.my'], nama: 'A' }, 'VALIDASI', 'email');
  salah({ email: 'a@moh.gov.my' }, 'VALIDASI', 'nama');
  salah({ email: 'a@moh.gov.my', nama: '   ' }, 'VALIDASI', 'nama');
  salah({ email: 'a@moh.gov.my', nama: 'N'.repeat(121) }, 'VALIDASI', 'nama');
  salah({ email: 'a@moh.gov.my', nama: 'A\u0000B' }, 'VALIDASI', 'nama');
  salah({ email: 'a@moh.gov.my', nama: { x: 1 } }, 'VALIDASI', 'nama');
  salah({ email: 'a@moh.gov.my', nama: 'A', role: 'SUPERADMIN' }, 'VALIDASI', 'role');
  salah({ email: 'a@moh.gov.my', nama: 'A', role: 'admin' }, 'VALIDASI', 'role');
  salah({ email: ADMIN.toUpperCase(), nama: 'DUP' }, 'VALIDASI', 'email');
  assert.equal(senaraiPengguna(s).length, 1, 'tiada baris ditambah semasa validasi gagal');
  assert.equal(panggil(s, 'pengguna.create', tA, { email: 'a@moh.gov.my', nama: 'N'.repeat(120) }).ok, true, 'tepat 120 dibenarkan');
});

test('FORMULA/XSS: nama "=1+1", "@SUM(A1)" dan <img onerror> disimpan sebagai teks mentah dalam sel Plain Text', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  const nama = ['=1+1', '@SUM(A1)', '+cmd|calc', '-2+3', '<img src=x onerror=alert(1)>'];
  nama.forEach((n, i) => assert.equal(panggil(s, 'pengguna.create', tA, { email: 'u' + i + '@moh.gov.my', nama: n }).ok, true, n));
  const sheet = s.ss.getSheetByName('Pengguna');
  nama.forEach((n, i) => {
    const baris = 3 + i;
    assert.equal(sheet.formatSel(baris, 2), '@', 'sel nama Plain Text baris ' + baris);
    assert.equal(sheet.nilai(baris, 2), n, 'nilai teks mentah, bukan formula: ' + n);
  });
  const sel = sheet.nilai(3, 2);
  assert.equal(typeof sel, 'string');
  const list = panggil(s, 'pengguna.list', tA);
  assert.equal(list.data.pengguna[1].nama, '=1+1');
});

test('pengguna.list: Admin nampak semua, tiada nombor baris dalaman, tiada token', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  tambahPemerhati(s, tA, 'a@moh.gov.my');
  const r = panggil(s, 'pengguna.list', tA);
  assert.equal(r.data.pengguna.length, 2);
  assert.ok(r.data.pengguna.every((u) => !('_baris' in u)));
  assert.ok(!JSON.stringify(r).includes(tA));
});

test('pengguna.update: tukar role, nama, nyahaktif dan aktifkan semula; audit ringkasan perubahan', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  tambahPemerhati(s, tA, 'a@moh.gov.my', 'ALI');
  let r = panggil(s, 'pengguna.update', tA, { email: 'a@moh.gov.my', nama: 'ALI BIN ABU', role: 'ADMIN' });
  assert.equal(r.ok, true);
  assert.equal(r.data.diubah, true);
  eq([r.data.pengguna.nama, r.data.pengguna.role], ['ALI BIN ABU', 'ADMIN']);
  r = panggil(s, 'pengguna.update', tA, { email: 'a@moh.gov.my', aktif: false });
  assert.equal(r.data.pengguna.aktif, false);
  r = panggil(s, 'pengguna.update', tA, { email: 'a@moh.gov.my', aktif: true });
  assert.equal(r.data.pengguna.aktif, true);
  const ring = audit(s).filter((x) => x[3] === 'PENGGUNA_UBAH' && x[5] === 'a@moh.gov.my').map((x) => x[6]);
  assert.ok(ring.some((x) => /nama diubah; role PEMERHATI -> ADMIN/.test(x)));
  assert.ok(ring.some((x) => /aktif TRUE -> FALSE/.test(x)));
  assert.ok(ring.some((x) => /aktif FALSE -> TRUE/.test(x)));
  assert.equal(senaraiPengguna(s)[1][4].slice(0, 4), '2026', 'created_at kekal');
});

test('pengguna.update: tiada perubahan -> diubah false dan tiada baris audit baharu', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  tambahPemerhati(s, tA, 'a@moh.gov.my', 'ALI');
  const n = audit(s).length;
  const r = panggil(s, 'pengguna.update', tA, { email: 'a@moh.gov.my', nama: 'ALI', role: 'PEMERHATI', aktif: true });
  assert.equal(r.ok, true);
  assert.equal(r.data.diubah, false);
  assert.equal(audit(s).length, n);
});

test('pengguna.update: validasi (tak jumpa, aktif bukan boolean, role/nama tak sah)', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  tambahPemerhati(s, tA, 'a@moh.gov.my');
  assert.equal(panggil(s, 'pengguna.update', tA, { email: 'tiada@moh.gov.my', aktif: false }).error.code, 'TIDAK_JUMPA');
  for (const aktif of ['false', 0, null, 'FALSE', {}]) {
    assert.equal(panggil(s, 'pengguna.update', tA, { email: 'a@moh.gov.my', aktif }).error.field, 'aktif', JSON.stringify(aktif));
  }
  assert.equal(panggil(s, 'pengguna.update', tA, { email: 'a@moh.gov.my', role: 'X' }).error.field, 'role');
  assert.equal(panggil(s, 'pengguna.update', tA, { email: 'a@moh.gov.my', nama: '' }).error.field, 'nama');
  assert.equal(panggil(s, 'pengguna.update', tA, { email: 'a@moh.gov.my' }).data.diubah, false);
  assert.equal(panggil(s, 'pengguna.update', tA, {}).error.field, 'email');
});

test('ADMIN TERAKHIR tidak boleh dinyahaktif atau diturunkan role (diri sendiri atau orang lain)', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  for (const p of [{ aktif: false }, { role: 'PEMERHATI' }, { aktif: false, role: 'PEMERHATI' }]) {
    const r = panggil(s, 'pengguna.update', tA, Object.assign({ email: ADMIN }, p));
    assert.equal(r.error.code, 'ADMIN_TERAKHIR', JSON.stringify(p));
  }
  eq(senaraiPengguna(s)[0].slice(2, 4), ['ADMIN', true]);
  assert.equal(panggil(s, 'pengguna.update', tA, { email: ADMIN, nama: 'NAMA BARU' }).ok, true, 'ubah nama dibenarkan');

  panggil(s, 'pengguna.create', tA, { email: 'b@moh.gov.my', nama: 'B', role: 'ADMIN' });
  assert.equal(panggil(s, 'pengguna.update', tA, { email: 'b@moh.gov.my', aktif: false }).ok, true, 'dengan dua Admin, satu boleh dinyahaktif');
  assert.equal(panggil(s, 'pengguna.update', tA, { email: ADMIN, aktif: false }).error.code, 'ADMIN_TERAKHIR', 'kini yang pertama pula terakhir');
});

test('ADMIN TERAKHIR: Admin tidak aktif tidak dikira; kunci dilepas selepas ralat supaya tulis seterusnya berjaya', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  assert.equal(panggil(s, 'pengguna.update', tA, { email: ADMIN, aktif: false }).error.code, 'ADMIN_TERAKHIR');
  assert.equal(s.ctx.kunciDipegang, false);
  assert.equal(panggil(s, 'pengguna.create', tA, { email: 'c@moh.gov.my', nama: 'C' }).ok, true);
});

// ---------------------------------------------------------------- kunci tulis (1.1)
test('LockService: setiap tulis menggunakan kunci dan melepaskannya; kunci gagal -> SERVER_SIBUK tanpa tulis separuh', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  s.ctx.kunciGagal = true;
  const sebelum = J(senaraiPengguna(s));
  const r = panggil(s, 'pengguna.create', tA, { email: 'd@moh.gov.my', nama: 'D' });
  assert.equal(r.error.code, 'SERVER_SIBUK');
  eq(senaraiPengguna(s), sebelum);
  s.ctx.kunciGagal = false;
  assert.equal(panggil(s, 'pengguna.create', tA, { email: 'd@moh.gov.my', nama: 'D' }).ok, true);
  assert.equal(s.ctx.kunciDipegang, false);
});

test('LockService: action baca (pengguna.list, me) tidak mengambil kunci', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  s.ctx.kunciGagal = true; // kalau baca cuba ambil kunci, ia akan gagal
  assert.equal(panggil(s, 'me', tA).ok, true);
  assert.equal(panggil(s, 'pengguna.list', tA).ok, true);
});

test('LockService: pemanggil tanpa kebenaran tidak berebut kunci (auth dahulu)', () => {
  const s = sedia();
  s.ctx.kunciGagal = true;
  assert.equal(panggil(s, 'pengguna.create', 'x'.repeat(64), { email: 'e@moh.gov.my', nama: 'E' }).error.code, 'SESI_TAMAT');
});

// ---------------------------------------------------------------- audit (1.6)
test('AUDIT: LOGIN_OK, LOGIN_DITOLAK dan PENGGUNA_UBAH direkod dengan lajur betul, tanpa data pesakit', () => {
  const s = sedia();
  const tA = masukSebagai(s, ADMIN);
  tambahPemerhati(s, tA, 'a@moh.gov.my');
  login(s, 'asing@gmail.com');
  const a = audit(s);
  eq(a.map((x) => x[3]), ['LOGIN_OK', 'PENGGUNA_UBAH', 'LOGIN_DITOLAK']);
  for (const r of a) {
    assert.match(String(r[0]), /^L-[0-9a-f]{12}$/);
    assert.match(String(r[1]), /^2026-12-09T\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.equal(typeof r[1], 'string', 'masa kekal teks ISO');
  }
  assert.equal(new Set(a.map((x) => x[0])).size, a.length, 'log_id unik');
});

test('AUDIT: aksara kawalan dalam ringkasan dibuang dan panjang dihad', () => {
  const s = sedia();
  s.g.auditTulis_('x@y.my', 'UJI', 'T', '1', 'a\nb\tc' + 'z'.repeat(500));
  const r = audit(s)[0][6];
  assert.ok(!/[\n\t]/.test(r));
  assert.equal(r.length, 300);
});

// ---------------------------------------------------------------- bentuk respons
test('RESPONS: {ok:true,data} atau {ok:false,error:{code,message,field}} sahaja', () => {
  const s = sedia();
  const t = masukSebagai(s, ADMIN);
  const baik = panggil(s, 'me', t);
  eq(Object.keys(baik).sort(), ['data', 'ok']);
  const buruk = panggil(s, 'me', 'x');
  eq(Object.keys(buruk).sort(), ['error', 'ok']);
  eq(Object.keys(buruk.error).sort(), ['code', 'field', 'message']);
});

test('doGet memberi versi semasa tanpa data', () => {
  const s = sedia();
  const j = JSON.parse(s.g.doGet().getContent());
  assert.equal(j.data.versi, s.g.VERSI);
  eq(Object.keys(j.data).sort(), ['sistem', 'versi']);
});
