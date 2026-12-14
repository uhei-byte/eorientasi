'use strict';
// Fasa 2: Tetapan Wad (F-03, S-08) dan Tetapan Alasan (F-04, S-09). IPD 2.1-2.3.
const test = require('node:test');
const assert = require('node:assert/strict');
const { binaGlobal, buatIdToken } = require('./mock-gas');

const J = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x));
const eq = (a, b, m) => assert.deepStrictEqual(J(a), J(b), m);

const CLIENT = 'abc-123.apps.googleusercontent.com';
const ADMIN = 'admin.ikn@moh.gov.my';
const KOD = ['5A', 'ICU', '6A', '6B', '7A', '7B', '8A', '8B', '9A', '9B', 'WRR'];

function sedia() {
  const s = binaGlobal({ email: ADMIN });
  s.g.setupSystem();
  s.g.tambahBaris_(s.ss.getSheetByName('PegawaiWad'), 'PegawaiWad', ['5A', 2025, 'PEGAWAI CONTOH']);
  const tet = s.ss.getSheetByName('Tetapan');
  tet.getRange(tet.jadual().findIndex((r) => r[0] === 'google_client_id') + 1, 2).setValue(CLIENT);
  s.admin = masuk(s, ADMIN);
  return s;
}
const panggil = (s, action, token, payload) => J(s.g.laksana_({ action, token, payload }));
function masuk(s, email) {
  const idToken = buatIdToken({ iss: 'https://accounts.google.com', aud: CLIENT, email, email_verified: true, exp: Math.floor(s.ctx.now / 1000) + 3600 });
  const r = panggil(s, 'login', null, { idToken });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.token;
}
function ok(s, action, payload) {
  const r = panggil(s, action, s.admin, payload);
  assert.equal(r.ok, true, action + ' ' + JSON.stringify(r));
  return r.data;
}
function gagal(s, action, payload, kod, medan) {
  const r = panggil(s, action, s.admin, payload);
  assert.equal(r.ok, false, action + ' patut gagal: ' + JSON.stringify(payload));
  assert.equal(r.error.code, kod, action + ' ' + JSON.stringify(payload) + ' -> ' + r.error.message);
  if (medan !== undefined) assert.equal(r.error.field, medan, JSON.stringify(payload));
}
const tab = (s, n) => s.ss.getSheetByName(n).jadual().slice(1);
const audit = (s, tindakan) => tab(s, 'AuditLog').filter((r) => r[3] === tindakan);
const wad = (s, kod) => ok(s, 'wad.list').wad.find((w) => w.kod === kod);
const gambar = (s) => JSON.stringify(['Wad', 'PegawaiWad', 'Alasan', 'Tetapan'].map((n) => tab(s, n)));

// ---------------------------------------------------------------- wad
test('wad.list: 11 wad ikut susunan, nama hospital, tahun semasa, pegawai 5A 2025', () => {
  const s = sedia();
  const d = ok(s, 'wad.list');
  eq(d.wad.map((w) => w.kod), KOD);
  assert.equal(d.nama_hospital, 'INSTITUT KANSER NEGARA PUTRAJAYA');
  assert.equal(d.tahun_semasa, 2026);
  eq(d.wad[0].pegawai, { 2025: 'PEGAWAI CONTOH' });
  eq(d.wad[1].pegawai, {});
  assert.ok(d.wad.every((w) => !('_baris' in w)));
});

test('IPD: ubah nama wad dan pegawai 2025 serta 2026, disimpan dan diaudit', () => {
  const s = sedia();
  const d = ok(s, 'wad.update', { kod: '5A', nama_paparan: 'WAD 5A (ONKOLOGI)', pegawai: { 2025: 'PEGAWAI LAMA', 2026: 'PEGAWAI BARU' } });
  assert.equal(d.diubah, true);
  eq(d.wad.pegawai, { 2025: 'PEGAWAI LAMA', 2026: 'PEGAWAI BARU' });
  assert.equal(wad(s, '5A').nama_paparan, 'WAD 5A (ONKOLOGI)');
  eq(tab(s, 'PegawaiWad'), [['5A', 2025, 'PEGAWAI LAMA'], ['5A', 2026, 'PEGAWAI BARU']]);
  const a = audit(s, 'WAD_UBAH');
  assert.equal(a.length, 1);
  eq(a[0].slice(2, 6), [ADMIN, 'WAD_UBAH', 'Wad', '5A']);
  assert.equal(a[0][6], 'nama paparan diubah; pegawai 2025 diubah; pegawai 2026 ditambah');
});

test('wad.update: kod tidak boleh diubah; wad tak wujud ditolak', () => {
  const s = sedia();
  ok(s, 'wad.update', { kod: '5A', kod_baru: 'ZZ', nama_paparan: 'X' });
  eq(ok(s, 'wad.list').wad.map((w) => w.kod), KOD);
  for (const kod of ['ZZ', '', undefined, 5, '5a', ['5A']]) gagal(s, 'wad.update', { kod, nama_paparan: 'Y' }, 'TIDAK_JUMPA', 'kod');
});

test('wad.update: nyahaktif dan aktifkan semula', () => {
  const s = sedia();
  ok(s, 'wad.update', { kod: 'ICU', aktif: false });
  assert.equal(wad(s, 'ICU').aktif, false);
  assert.match(audit(s, 'WAD_UBAH')[0][6], /aktif TRUE -> FALSE/);
  ok(s, 'wad.update', { kod: 'ICU', aktif: true });
  assert.equal(wad(s, 'ICU').aktif, true);
});

test('wad.update: pegawai kosong membuang rekod tahun itu sahaja; wad lain tak terjejas', () => {
  const s = sedia();
  ok(s, 'wad.update', { kod: 'ICU', pegawai: { 2025: 'ICU-25', 2026: 'ICU-26', 2027: 'ICU-27' } });
  ok(s, 'wad.update', { kod: '6A', pegawai: { 2025: '6A-25', 2026: '6A-26' } });
  // buang dua baris tak bersebelahan sekali gus, sambil ubah satu dan tambah satu
  const d = ok(s, 'wad.update', { kod: 'ICU', pegawai: { 2025: '', 2026: 'ICU-26-BARU', 2027: '   ', 2028: 'ICU-28' } });
  eq(d.wad.pegawai, { 2026: 'ICU-26-BARU', 2028: 'ICU-28' });
  eq(wad(s, '6A').pegawai, { 2025: '6A-25', 2026: '6A-26' });
  eq(wad(s, '5A').pegawai, { 2025: 'PEGAWAI CONTOH' });
  assert.equal(tab(s, 'PegawaiWad').length, 5);
  assert.match(audit(s, 'WAD_UBAH').at(-1)[6], /pegawai 2025 dibuang; pegawai 2026 diubah; pegawai 2027 dibuang; pegawai 2028 ditambah/);
});

test('wad.update: buang pegawai yang memang tiada = tiada perubahan', () => {
  const s = sedia();
  const d = ok(s, 'wad.update', { kod: '9A', pegawai: { 2025: '' } });
  assert.equal(d.diubah, false);
  assert.equal(audit(s, 'WAD_UBAH').length, 0);
});

test('wad.update: baris pendua (suntingan manual dalam Sheet) dibersihkan', () => {
  const s = sedia();
  s.ss.getSheetByName('PegawaiWad').getRange(3, 1, 1, 3).setValues([['5A', 2025, 'PENDUA']]);
  ok(s, 'wad.update', { kod: '5A', pegawai: { 2025: 'SATU SAHAJA' } });
  eq(tab(s, 'PegawaiWad'), [['5A', 2025, 'SATU SAHAJA']]);
});

test('wad.update: tiada perubahan -> diubah false, tiada audit', () => {
  const s = sedia();
  const d = ok(s, 'wad.update', { kod: '5A', nama_paparan: 'WAD 5A (MULTIDISIPLIN)', aktif: true, pegawai: { 2025: 'PEGAWAI CONTOH', 2026: '' } });
  assert.equal(d.diubah, false);
  assert.equal(audit(s, 'WAD_UBAH').length, 0);
});

test('wad.update: validasi, dan SEMUA ATAU TIADA (input separa salah tidak menulis apa-apa)', () => {
  const s = sedia();
  const sebelum = gambar(s);
  gagal(s, 'wad.update', { kod: '5A', nama_paparan: '' }, 'VALIDASI', 'nama_paparan');
  gagal(s, 'wad.update', { kod: '5A', nama_paparan: 'N'.repeat(121) }, 'VALIDASI', 'nama_paparan');
  gagal(s, 'wad.update', { kod: '5A', nama_paparan: 7 }, 'VALIDASI', 'nama_paparan');
  gagal(s, 'wad.update', { kod: '5A', aktif: 'false' }, 'VALIDASI', 'aktif');
  for (const pegawai of [null, 'A', [], ['A'], 5]) gagal(s, 'wad.update', { kod: '5A', pegawai }, 'VALIDASI', 'pegawai');
  for (const thn of ['2019', '2101', 'abcd', '20250', '25', '__proto_']) gagal(s, 'wad.update', { kod: '5A', pegawai: { [thn]: 'A' } }, 'VALIDASI', 'pegawai');
  gagal(s, 'wad.update', { kod: '5A', pegawai: { 2026: 'N'.repeat(121) } }, 'VALIDASI', 'pegawai_2026');
  gagal(s, 'wad.update', { kod: '5A', pegawai: { 2026: 12 } }, 'VALIDASI', 'pegawai_2026');
  gagal(s, 'wad.update', { kod: '5A', nama_paparan: 'SAH', pegawai: { 2025: 'SAH', 2026: 'N'.repeat(121) } }, 'VALIDASI', 'pegawai_2026');
  assert.equal(gambar(s), sebelum);
  ok(s, 'wad.update', { kod: '5A', pegawai: { 2020: 'A', 2100: 'B' } });
});

test('wad.susun: susunan baharu disimpan dan diaudit; susunan sama tidak diaudit', () => {
  const s = sedia();
  const urutan = ['ICU', '5A', ...KOD.slice(2)];
  const d = ok(s, 'wad.susun', { urutan });
  assert.equal(d.diubah, true);
  eq(d.wad.map((w) => w.kod), urutan);
  eq(d.wad.map((w) => w.susunan), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  eq(ok(s, 'wad.list').wad.map((w) => w.kod), urutan);
  assert.equal(audit(s, 'WAD_UBAH').length, 1);
  assert.equal(ok(s, 'wad.susun', { urutan }).diubah, false);
  assert.equal(audit(s, 'WAD_UBAH').length, 1);
  eq(wad(s, '5A').pegawai, { 2025: 'PEGAWAI CONTOH' });
});

test('wad.susun: senarai tak lengkap, berulang, asing atau bukan array ditolak tanpa kesan', () => {
  const s = sedia();
  const sebelum = gambar(s);
  const kes = [undefined, null, 'ICU', {}, [], KOD.slice(1), [...KOD, 'ZZ'], ['5A', ...KOD.slice(0, 10)], ['ZZ', ...KOD.slice(1)], [1, ...KOD.slice(1)]];
  for (const urutan of kes) gagal(s, 'wad.susun', { urutan }, 'VALIDASI', 'urutan');
  assert.equal(gambar(s), sebelum);
});

test('hospital.update: nama hospital disimpan, tetapan lain kekal, diaudit sebagai WAD_UBAH', () => {
  const s = sedia();
  const sebelum = Object.fromEntries(tab(s, 'Tetapan'));
  assert.equal(ok(s, 'hospital.update', { nama_hospital: '  INSTITUT  KANSER NEGARA ' }).nama_hospital, 'INSTITUT KANSER NEGARA');
  assert.equal(ok(s, 'wad.list').nama_hospital, 'INSTITUT KANSER NEGARA');
  const selepas = Object.fromEntries(tab(s, 'Tetapan'));
  eq(Object.assign({}, selepas, { nama_hospital: null }), Object.assign({}, sebelum, { nama_hospital: null }));
  eq(audit(s, 'WAD_UBAH')[0].slice(4, 6), ['Tetapan', 'nama_hospital']);
  assert.equal(ok(s, 'hospital.update', { nama_hospital: 'INSTITUT KANSER NEGARA' }).diubah, false);
  assert.equal(audit(s, 'WAD_UBAH').length, 1);
  gagal(s, 'hospital.update', { nama_hospital: '' }, 'VALIDASI', 'nama_hospital');
  gagal(s, 'hospital.update', { nama_hospital: 'N'.repeat(151) }, 'VALIDASI', 'nama_hospital');
  gagal(s, 'hospital.update', {}, 'VALIDASI', 'nama_hospital');
});

test('hospital.update: tidak boleh dipakai untuk menukar tetapan lain (client id, sesi)', () => {
  const s = sedia();
  ok(s, 'hospital.update', { nama_hospital: 'X', google_client_id: 'jahat', sesi_jam: '999', kunci: 'google_client_id', nilai: 'jahat' });
  const t = Object.fromEntries(tab(s, 'Tetapan'));
  assert.equal(t.google_client_id, CLIENT);
  assert.equal(t.sesi_jam, '6');
});

// ---------------------------------------------------------------- alasan
test('alasan.list: 9 alasan awal ikut susunan', () => {
  const s = sedia();
  const a = ok(s, 'alasan.list').alasan;
  assert.equal(a.length, 9);
  eq(a.map((x) => x.alasan_id), ['A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08', 'A-09']);
  assert.equal(a[8].perlu_catatan, true);
  assert.ok(a.every((x) => !('_baris' in x)));
});

test('IPD: tambah alasan baharu, terus muncul dalam senarai dengan ID dan susunan seterusnya', () => {
  const s = sedia();
  const d = ok(s, 'alasan.create', { nama: 'Pesakit di bilik bedah' });
  eq(d.alasan, { alasan_id: 'A-10', nama: 'Pesakit di bilik bedah', perlu_catatan: false, susunan: 10, aktif: true });
  assert.equal(ok(s, 'alasan.create', { nama: 'Sebab khas', perlu_catatan: true }).alasan.alasan_id, 'A-11');
  const a = ok(s, 'alasan.list').alasan;
  assert.equal(a.length, 11);
  eq(a.slice(9).map((x) => [x.nama, x.perlu_catatan]), [['Pesakit di bilik bedah', false], ['Sebab khas', true]]);
  const log = audit(s, 'ALASAN_UBAH');
  eq(log.map((r) => r[5]), ['A-10', 'A-11']);
});

test('alasan: nama unik di kalangan yang AKTIF sahaja (tidak kira huruf besar/kecil)', () => {
  const s = sedia();
  gagal(s, 'alasan.create', { nama: 'kekangan KAKITANGAN' }, 'VALIDASI', 'nama');
  gagal(s, 'alasan.update', { alasan_id: 'A-01', nama: 'Kekangan kakitangan' }, 'VALIDASI', 'nama');
  ok(s, 'alasan.update', { alasan_id: 'A-07', aktif: false });
  const baru = ok(s, 'alasan.create', { nama: 'Kekangan kakitangan' }).alasan;
  gagal(s, 'alasan.update', { alasan_id: 'A-07', aktif: true }, 'VALIDASI', 'nama');
  ok(s, 'alasan.update', { alasan_id: baru.alasan_id, aktif: false });
  ok(s, 'alasan.update', { alasan_id: 'A-07', aktif: true });
});

test('alasan.update: ubah nama, catatan wajib, nyahaktif; baris tidak pernah dipadam', () => {
  const s = sedia();
  let d = ok(s, 'alasan.update', { alasan_id: 'A-02', nama: 'Keadaan kritikal', perlu_catatan: true });
  eq([d.alasan.nama, d.alasan.perlu_catatan, d.alasan.aktif], ['Keadaan kritikal', true, true]);
  d = ok(s, 'alasan.update', { alasan_id: 'A-02', aktif: false });
  assert.equal(d.alasan.aktif, false);
  assert.equal(tab(s, 'Alasan').length, 9, 'nyahaktif, bukan padam');
  assert.match(audit(s, 'ALASAN_UBAH')[0][6], /nama diubah; catatan wajib FALSE -> TRUE/);
  assert.match(audit(s, 'ALASAN_UBAH')[1][6], /aktif TRUE -> FALSE/);
  assert.equal(ok(s, 'alasan.update', { alasan_id: 'A-02', aktif: false }).diubah, false);
  assert.equal(audit(s, 'ALASAN_UBAH').length, 2);
});

test('alasan: tiada action padam', () => {
  const s = sedia();
  for (const a of ['alasan.delete', 'alasan.padam', 'wad.delete', 'wad.create']) gagal(s, a, { alasan_id: 'A-01', kod: '5A' }, 'ACTION_TAK_DIKENALI');
});

test('alasan: validasi input', () => {
  const s = sedia();
  const sebelum = gambar(s);
  gagal(s, 'alasan.create', {}, 'VALIDASI', 'nama');
  gagal(s, 'alasan.create', { nama: '   ' }, 'VALIDASI', 'nama');
  gagal(s, 'alasan.create', { nama: 'N'.repeat(101) }, 'VALIDASI', 'nama');
  gagal(s, 'alasan.create', { nama: 'Baik', perlu_catatan: 'TRUE' }, 'VALIDASI', 'perlu_catatan');
  gagal(s, 'alasan.update', { alasan_id: 'A-99', nama: 'X' }, 'TIDAK_JUMPA', 'alasan_id');
  gagal(s, 'alasan.update', { alasan_id: 'A-01', aktif: 0 }, 'VALIDASI', 'aktif');
  gagal(s, 'alasan.update', { alasan_id: 'A-01', perlu_catatan: null }, 'VALIDASI', 'perlu_catatan');
  gagal(s, 'alasan.update', { alasan_id: 'A-01', nama: '' }, 'VALIDASI', 'nama');
  assert.equal(gambar(s), sebelum);
  ok(s, 'alasan.create', { nama: 'N'.repeat(100) });
});

test('alasan.susun: susunan baharu disimpan; senarai tak sah ditolak', () => {
  const s = sedia();
  const ids = ok(s, 'alasan.list').alasan.map((a) => a.alasan_id);
  const urutan = ids.slice().reverse();
  eq(ok(s, 'alasan.susun', { urutan }).alasan.map((a) => a.alasan_id), urutan);
  eq(ok(s, 'alasan.list').alasan.map((a) => a.susunan), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  gagal(s, 'alasan.susun', { urutan: urutan.slice(1) }, 'VALIDASI', 'urutan');
  assert.equal(ok(s, 'alasan.susun', { urutan }).diubah, false);
  assert.equal(audit(s, 'ALASAN_UBAH').length, 1);
  assert.equal(ok(s, 'alasan.create', { nama: 'Paling bawah' }).alasan.susunan, 10);
});

// ---------------------------------------------------------------- keselamatan
test('AKSES: Pemerhati dan pemanggil tanpa token ditolak untuk semua action Fasa 2, tiada kesan', () => {
  const s = sedia();
  ok(s, 'pengguna.create', { email: 'madya@moh.gov.my', nama: 'MADYA', role: 'PEMERHATI' });
  const pemerhati = masuk(s, 'madya@moh.gov.my');
  const sebelum = gambar(s);
  const cubaan = [
    ['wad.list', {}], ['wad.update', { kod: '5A', nama_paparan: 'JAHAT' }], ['wad.susun', { urutan: KOD.slice().reverse() }],
    ['hospital.update', { nama_hospital: 'JAHAT' }], ['alasan.list', {}], ['alasan.create', { nama: 'JAHAT' }],
    ['alasan.update', { alasan_id: 'A-01', aktif: false }], ['alasan.susun', { urutan: [] }],
  ];
  for (const [a, p] of cubaan) {
    assert.equal(panggil(s, a, pemerhati, p).error.code, 'TIADA_KEBENARAN', a);
    assert.equal(panggil(s, a, null, p).error.code, 'SESI_TAMAT', a);
  }
  assert.equal(gambar(s), sebelum);
});

test('FORMULA: nama wad, pegawai, hospital dan alasan bermula "=" disimpan sebagai teks', () => {
  const s = sedia();
  ok(s, 'wad.update', { kod: 'ICU', nama_paparan: '=1+1', pegawai: { 2026: '=HYPERLINK("http://jahat","klik")' } });
  ok(s, 'hospital.update', { nama_hospital: '=2+2' });
  ok(s, 'alasan.create', { nama: '=3+3' });
  ok(s, 'alasan.update', { alasan_id: 'A-01', nama: '=4+4' });
  assert.equal(wad(s, 'ICU').nama_paparan, '=1+1');
  assert.equal(wad(s, 'ICU').pegawai['2026'], '=HYPERLINK("http://jahat","klik")');
  assert.equal(ok(s, 'wad.list').nama_hospital, '=2+2');
  const nama = ok(s, 'alasan.list').alasan.map((a) => a.nama);
  assert.ok(nama.includes('=3+3') && nama.includes('=4+4'));
});

test('LockService: setiap tulis Fasa 2 gagal bersih bila kunci tak diperoleh', () => {
  const s = sedia();
  const sebelum = gambar(s);
  s.ctx.kunciGagal = true;
  const tulis = [
    ['wad.update', { kod: '5A', nama_paparan: 'X' }], ['wad.susun', { urutan: KOD.slice().reverse() }], ['hospital.update', { nama_hospital: 'X' }],
    ['alasan.create', { nama: 'X' }], ['alasan.update', { alasan_id: 'A-01', aktif: false }], ['alasan.susun', { urutan: [] }],
  ];
  for (const [a, p] of tulis) gagal(s, a, p, 'SERVER_SIBUK');
  assert.equal(gambar(s), sebelum);
  assert.equal(panggil(s, 'wad.list', s.admin).ok, true);
});

test('setupSystem dijalankan semula tidak membatalkan perubahan Admin; ujiSetup masih lulus', () => {
  const s = sedia();
  ok(s, 'wad.update', { kod: '5A', nama_paparan: 'NAMA ADMIN', pegawai: { 2026: 'BARU' } });
  ok(s, 'hospital.update', { nama_hospital: 'HOSPITAL ADMIN' });
  ok(s, 'alasan.update', { alasan_id: 'A-01', aktif: false });
  ok(s, 'alasan.create', { nama: 'Tambahan' });
  const sebelum = gambar(s);
  s.g.setupSystem();
  assert.equal(gambar(s), sebelum);
  assert.equal(s.g.ujiSetup().lulus, true);
});
