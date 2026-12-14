'use strict';
// Fasa 3: Rekod kemasukan pesakit (F-05, S-05, S-06). IPD 3.1 dan 3.4. Semua data di sini rekaan.
const test = require('node:test');
const assert = require('node:assert/strict');
const { binaGlobal, buatIdToken } = require('./mock-gas');

const J = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x));
const eq = (a, b, m) => assert.deepStrictEqual(J(a), J(b), m);

const CLIENT = 'abc-123.apps.googleusercontent.com';
const ADMIN = 'admin.ikn@moh.gov.my';

function sedia() {
  const s = binaGlobal({ email: ADMIN }); // masa tiruan: 09/12/2026 10:00 waktu Malaysia
  s.g.setupSystem();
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
  if (medan !== undefined) assert.equal(r.error.field, medan, JSON.stringify(payload) + ' -> ' + r.error.message);
  return r.error;
}
const tab = (s, n) => s.ss.getSheetByName(n).jadual().slice(1);
const audit = (s, awalan) => tab(s, 'AuditLog').filter((r) => String(r[3]).startsWith(awalan));

const REKOD = (lebih) => Object.assign({ wad_kod: '5A', tarikh_masuk: '2025-01-02', nama: 'ALI BIN UJIAN', mrn: 'IKNP00000001', agama: 'Islam', status_orientasi: 'Diberi' }, lebih);
const BARIS = (i, lebih) => Object.assign({ nama: 'PESAKIT UJIAN ' + i, mrn: 'IKNP' + String(100000 + i), agama: 'Islam', status_orientasi: 'Diberi' }, lebih);
const KELOMPOK = (baris, lebih) => Object.assign({ wad_kod: '5A', tarikh_masuk: '2025-01-02', baris }, lebih);

// ---------------------------------------------------------------- tambah satu
test('pesakit.create: disimpan dengan ID, tahun/bulan diterbitkan, huruf besar, MRN tanpa ruang', () => {
  const s = sedia();
  const d = ok(s, 'pesakit.create', REKOD({ nama: '  ali   bin ujian ', mrn: ' iknp 0000 0001 ' }));
  assert.equal(d.rekod.pesakit_id, 'P-000001');
  assert.equal(d.rekod.nama, 'ALI BIN UJIAN');
  assert.equal(d.rekod.mrn, 'IKNP00000001');
  const b = tab(s, 'Pesakit')[0];
  eq(b.slice(0, 12), ['P-000001', '5A', '2025-01-02', 2025, 1, 'ALI BIN UJIAN', 'IKNP00000001', 'Islam', 'Diberi', '', '', 'Manual']);
  eq([b[13], b[14], b[15], b[16]], [ADMIN, '', '', false]);
  assert.equal(ok(s, 'pesakit.create', REKOD({ mrn: 'IKNP00000002' })).rekod.pesakit_id, 'P-000002');
});

test('pesakit.create: agama lalai Islam', () => {
  const s = sedia();
  const input = REKOD();
  delete input.agama;
  assert.equal(ok(s, 'pesakit.create', input).rekod.agama, 'Islam');
});

test('validasi medan wajib, enum dan format', () => {
  const s = sedia();
  const kes = [
    [{ wad_kod: '' }, 'wad_kod'], [{ wad_kod: 'ZZ' }, 'wad_kod'],
    [{ tarikh_masuk: '' }, 'tarikh_masuk'], [{ tarikh_masuk: '02/01/2025' }, 'tarikh_masuk'], [{ tarikh_masuk: '2025-02-30' }, 'tarikh_masuk'],
    [{ tarikh_masuk: '2025-13-01' }, 'tarikh_masuk'], [{ tarikh_masuk: '2019-12-31' }, 'tarikh_masuk'], [{ tarikh_masuk: '2026-12-10' }, 'tarikh_masuk'],
    [{ nama: '' }, 'nama'], [{ nama: '   ' }, 'nama'], [{ nama: 'N'.repeat(121) }, 'nama'], [{ nama: 5 }, 'nama'],
    [{ mrn: '' }, 'mrn'], [{ mrn: 'AB-12' }, 'mrn'], [{ mrn: '=1+1' }, 'mrn'], [{ mrn: 'A'.repeat(31) }, 'mrn'],
    [{ agama: 'Lain' }, 'agama'],
    [{ status_orientasi: '' }, 'status_orientasi'], [{ status_orientasi: 'diberi' }, 'status_orientasi'], [{ status_orientasi: undefined }, 'status_orientasi'],
    [{ catatan: 'c'.repeat(301) }, 'catatan'], [{ catatan: 7 }, 'catatan'],
  ];
  for (const [ubah, medan] of kes) gagal(s, 'pesakit.create', REKOD(ubah), 'VALIDASI', medan);
  assert.equal(tab(s, 'Pesakit').length, 0);
});

test('tarikh: hari ini (waktu Malaysia) diterima, esok ditolak, walaupun UTC masih semalam', () => {
  const s = sedia();
  s.ctx.now = Date.UTC(2026, 11, 9, 17, 0, 0); // 10/12/2026 01:00 di Malaysia
  s.admin = masuk(s, ADMIN);
  ok(s, 'pesakit.create', REKOD({ tarikh_masuk: '2026-12-10' }));
  gagal(s, 'pesakit.create', REKOD({ tarikh_masuk: '2026-12-11', mrn: 'X1' }), 'VALIDASI', 'tarikh_masuk');
  assert.equal(ok(s, 'pesakit.pilihan').hari_ini, '2026-12-10');
});

test('semua ralat medan dipulangkan serentak', () => {
  const s = sedia();
  const e = gagal(s, 'pesakit.create', { wad_kod: '', tarikh_masuk: '', nama: '', mrn: '', status_orientasi: '' }, 'VALIDASI');
  eq(e.details.map((x) => x.medan), ['wad_kod', 'tarikh_masuk', 'nama', 'mrn', 'status_orientasi']);
});

// ---------------------------------------------------------------- status dan alasan
test('IPD: Tidak Diberi tanpa alasan ditolak; "Lain-lain" tanpa catatan ditolak', () => {
  const s = sedia();
  gagal(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi' }), 'VALIDASI', 'alasan_id');
  gagal(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi', alasan_id: 'A-99' }), 'VALIDASI', 'alasan_id');
  gagal(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi', alasan_id: 'A-09' }), 'VALIDASI', 'catatan');
  gagal(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi', alasan_id: 'A-09', catatan: '   ' }), 'VALIDASI', 'catatan');
  const d = ok(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi', alasan_id: 'A-09', catatan: 'sebab rekaan' }));
  eq([d.rekod.alasan_id, d.rekod.catatan], ['A-09', 'sebab rekaan']);
  ok(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi', alasan_id: 'A-01', mrn: 'X2' }));
});

test('alasan mesti kosong bila status bukan Tidak Diberi', () => {
  const s = sedia();
  gagal(s, 'pesakit.create', REKOD({ status_orientasi: 'Diberi', alasan_id: 'A-01' }), 'VALIDASI', 'alasan_id');
  gagal(s, 'pesakit.create', REKOD({ status_orientasi: 'Belum Ditetapkan', alasan_id: 'A-01' }), 'VALIDASI', 'alasan_id');
});

test('F-04: alasan baharu terus boleh dipilih; alasan dinyahaktif ditolak untuk rekod baharu tetapi rekod lama kekal', () => {
  const s = sedia();
  const baru = ok(s, 'alasan.create', { nama: 'Pesakit di bilik bedah' }).alasan.alasan_id;
  assert.ok(ok(s, 'pesakit.pilihan').alasan.some((a) => a.alasan_id === baru && a.aktif));
  const lama = ok(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi', alasan_id: baru })).rekod;
  ok(s, 'alasan.update', { alasan_id: baru, aktif: false });
  gagal(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi', alasan_id: baru, mrn: 'X2' }), 'VALIDASI', 'alasan_id');
  const senarai = ok(s, 'pesakit.list', {});
  assert.equal(senarai.rekod[0].alasan_nama, 'Pesakit di bilik bedah');
  // rekod lama masih boleh disunting tanpa dipaksa tukar alasan
  assert.equal(ok(s, 'pesakit.update', { pesakit_id: lama.pesakit_id, nama: 'NAMA DIBETULKAN' }).rekod.alasan_id, baru);
});

test('wad tidak aktif ditolak untuk rekod baharu; rekod lama masih boleh disunting', () => {
  const s = sedia();
  const p = ok(s, 'pesakit.create', REKOD({ wad_kod: 'ICU' })).rekod;
  ok(s, 'wad.update', { kod: 'ICU', aktif: false });
  gagal(s, 'pesakit.create', REKOD({ wad_kod: 'ICU', mrn: 'X2' }), 'VALIDASI', 'wad_kod');
  gagal(s, 'pesakit.createBatch', KELOMPOK([BARIS(1)], { wad_kod: 'ICU' }), 'VALIDASI', 'wad_kod');
  ok(s, 'pesakit.update', { pesakit_id: p.pesakit_id, status_orientasi: 'Belum Ditetapkan' });
  const lain = ok(s, 'pesakit.create', REKOD({ mrn: 'X3' })).rekod;
  gagal(s, 'pesakit.update', { pesakit_id: lain.pesakit_id, wad_kod: 'ICU' }, 'VALIDASI', 'wad_kod');
});

// ---------------------------------------------------------------- pendua
test('IPD: pendua wad+tarikh+MRN ditolak dengan mesej jelas; tarikh atau wad berbeza diterima', () => {
  const s = sedia();
  ok(s, 'pesakit.create', REKOD());
  const e = gagal(s, 'pesakit.create', REKOD({ nama: 'NAMA LAIN', mrn: 'iknp 00000001' }), 'PENDUA', 'mrn');
  assert.equal(e.message, 'Rekod ini sudah wujud pada 02/01/2025 untuk wad 5A');
  ok(s, 'pesakit.create', REKOD({ tarikh_masuk: '2025-01-13' }));
  ok(s, 'pesakit.create', REKOD({ wad_kod: '9B' }));
  assert.equal(tab(s, 'Pesakit').length, 3);
});

test('pendua: rekod yang dipadam tidak dikira, boleh dimasukkan semula', () => {
  const s = sedia();
  const p = ok(s, 'pesakit.create', REKOD()).rekod;
  ok(s, 'pesakit.delete', { pesakit_id: p.pesakit_id });
  assert.equal(ok(s, 'pesakit.create', REKOD()).rekod.pesakit_id, 'P-000002', 'ID tidak diguna semula');
});

test('pendua: edit tidak boleh menjadikan dua rekod sama; simpan rekod sendiri dibenarkan', () => {
  const s = sedia();
  ok(s, 'pesakit.create', REKOD());
  const b = ok(s, 'pesakit.create', REKOD({ mrn: 'X2' })).rekod;
  gagal(s, 'pesakit.update', { pesakit_id: b.pesakit_id, mrn: 'IKNP00000001' }, 'PENDUA', 'mrn');
  ok(s, 'pesakit.update', { pesakit_id: b.pesakit_id, mrn: 'x2', nama: 'BARU' });
});

// ---------------------------------------------------------------- kelompok (Entri Pantas)
test('IPD: 20 rekod disimpan sekali gus, dengan ringkasan hari itu dan satu audit setiap rekod', () => {
  const s = sedia();
  const baris = Array.from({ length: 20 }, (_, i) => BARIS(i + 1));
  baris[3].agama = 'Buddha';
  const d = ok(s, 'pesakit.createBatch', KELOMPOK(baris));
  eq(d, { disimpan: 20, wad_kod: '5A', tarikh_masuk: '2025-01-02', dimasukkan_hari: 19 });
  assert.equal(tab(s, 'Pesakit').length, 20);
  eq(tab(s, 'Pesakit').map((r) => r[0]).slice(-2), ['P-000019', 'P-000020']);
  assert.equal(audit(s, 'PESAKIT_TAMBAH').length, 20);
  assert.equal(ok(s, 'pesakit.createBatch', KELOMPOK([BARIS(21)])).dimasukkan_hari, 20, 'termasuk yang sedia ada');
});

test('kelompok SEMUA ATAU TIADA: satu baris salah, tiada apa disimpan, setiap baris bermasalah dilaporkan', () => {
  const s = sedia();
  ok(s, 'pesakit.create', REKOD({ mrn: 'SUDAHADA' }));
  const sebelum = JSON.stringify([tab(s, 'Pesakit'), audit(s, 'PESAKIT')]);
  const e = gagal(s, 'pesakit.createBatch', KELOMPOK([
    BARIS(1),
    BARIS(2, { status_orientasi: 'Tidak Diberi' }),
    BARIS(3, { mrn: 'sudah ada' }),
    BARIS(4, { mrn: BARIS(1).mrn }),
    BARIS(5, { nama: '' }),
  ]), 'VALIDASI_BARIS', 'baris');
  eq(e.details.map((x) => [x.baris, x.medan]), [[1, 'alasan_id'], [2, 'mrn'], [3, 'mrn'], [4, 'nama']]);
  assert.equal(e.details[1].mesej, 'Rekod ini sudah wujud pada 02/01/2025 untuk wad 5A');
  assert.equal(e.details[2].mesej, 'MRN sama dengan baris 1');
  assert.match(e.message, /^4 baris bermasalah\. Tiada rekod disimpan\./);
  assert.equal(JSON.stringify([tab(s, 'Pesakit'), audit(s, 'PESAKIT')]), sebelum);
});

test('kelompok: input pelik ditolak', () => {
  const s = sedia();
  for (const baris of [undefined, null, [], 'x', {}]) gagal(s, 'pesakit.createBatch', KELOMPOK(baris), 'VALIDASI', 'baris');
  gagal(s, 'pesakit.createBatch', KELOMPOK(Array.from({ length: 101 }, (_, i) => BARIS(i))), 'VALIDASI', 'baris');
  gagal(s, 'pesakit.createBatch', KELOMPOK([null]), 'VALIDASI_BARIS');
  gagal(s, 'pesakit.createBatch', KELOMPOK([BARIS(1)], { tarikh_masuk: '2030-01-01' }), 'VALIDASI', 'tarikh_masuk');
  assert.equal(tab(s, 'Pesakit').length, 0);
  assert.equal(ok(s, 'pesakit.createBatch', KELOMPOK(Array.from({ length: 100 }, (_, i) => BARIS(i)))).disimpan, 100);
});

test('kelompok: wad dan tarikh dalam baris diabaikan (hanya yang di atas digunakan)', () => {
  const s = sedia();
  ok(s, 'pesakit.createBatch', KELOMPOK([BARIS(1, { wad_kod: '9B', tarikh_masuk: '2024-01-01' })]));
  eq(tab(s, 'Pesakit')[0].slice(1, 3), ['5A', '2025-01-02']);
});

test('kelompok melebihi saiz asal sheet (1000 baris) tetap berjaya', () => {
  const s = sedia();
  for (let k = 0; k < 11; k++) ok(s, 'pesakit.createBatch', KELOMPOK(Array.from({ length: 100 }, (_, i) => BARIS(k * 100 + i))));
  assert.equal(tab(s, 'Pesakit').length, 1100);
  assert.equal(ok(s, 'pesakit.list', {}).jumlah, 1100);
});

// ---------------------------------------------------------------- senarai
test('pesakit.list: 25 setiap halaman, terbaharu dahulu, halaman di luar julat dihadkan', () => {
  const s = sedia();
  ok(s, 'pesakit.createBatch', KELOMPOK(Array.from({ length: 30 }, (_, i) => BARIS(i + 1)), { tarikh_masuk: '2025-01-02' }));
  ok(s, 'pesakit.createBatch', KELOMPOK([BARIS(31)], { tarikh_masuk: '2025-03-05' }));
  const h1 = ok(s, 'pesakit.list', {});
  eq([h1.jumlah, h1.halaman, h1.jumlah_halaman, h1.rekod.length], [31, 1, 2, 25]);
  assert.equal(h1.rekod[0].tarikh_masuk, '2025-03-05');
  assert.equal(h1.rekod[1].nama, 'PESAKIT UJIAN 30');
  assert.equal(ok(s, 'pesakit.list', { halaman: 2 }).rekod.length, 6);
  for (const halaman of [99, 2.7]) assert.equal(ok(s, 'pesakit.list', { halaman }).halaman, 2);
  for (const halaman of [0, -3, 'abc']) assert.equal(ok(s, 'pesakit.list', { halaman }).halaman, 1);
});

test('pesakit.list: carian nama atau MRN, tapis wad / bulan / tahun / status', () => {
  const s = sedia();
  ok(s, 'pesakit.create', REKOD({ nama: 'AHMAD BIN SATU', mrn: 'IKNP111', tarikh_masuk: '2025-01-02' }));
  ok(s, 'pesakit.create', REKOD({ nama: 'SITI BINTI DUA', mrn: 'IKNP222', tarikh_masuk: '2025-02-10', wad_kod: '9B', status_orientasi: 'Belum Ditetapkan' }));
  ok(s, 'pesakit.create', REKOD({ nama: 'AHMAD BIN TIGA', mrn: 'IKNP333', tarikh_masuk: '2026-01-15' }));
  const cari = (p) => ok(s, 'pesakit.list', p).rekod.map((r) => r.mrn).sort();
  eq(cari({ carian: 'ahmad' }), ['IKNP111', 'IKNP333']);
  eq(cari({ carian: 'iknp 222' }), ['IKNP222']);
  eq(cari({ carian: 'tiada' }), []);
  eq(cari({ wad_kod: '9B' }), ['IKNP222']);
  eq(cari({ bulan: 1 }), ['IKNP111', 'IKNP333']);
  eq(cari({ bulan: '1', tahun: '2025' }), ['IKNP111']);
  eq(cari({ status_orientasi: 'Belum Ditetapkan' }), ['IKNP222']);
  eq(cari({ carian: 'ahmad', tahun: 2026 }), ['IKNP333']);
  eq(ok(s, 'pesakit.list', { wad_kod: '9B' }).tahun_ada, ['2026', '2025']);
});

// ---------------------------------------------------------------- edit dan padam
test('pesakit.update: ubah medan, tahun/bulan ikut tarikh, audit tanpa nama atau MRN', () => {
  const s = sedia();
  const p = ok(s, 'pesakit.create', REKOD({ status_orientasi: 'Belum Ditetapkan' })).rekod;
  s.ctx.maju(60000);
  const d = ok(s, 'pesakit.update', { pesakit_id: p.pesakit_id, status_orientasi: 'Diberi', tarikh_masuk: '2024-03-09', nama: 'NAMA RAHSIA', mrn: 'MRNRAHSIA', catatan: 'CATATAN RAHSIA', agama: 'Hindu' });
  assert.equal(d.diubah, true);
  const b = tab(s, 'Pesakit')[0];
  eq(b.slice(2, 5), ['2024-03-09', 2024, 3]);
  assert.equal(b[15], ADMIN);
  assert.notEqual(b[14], '');
  const a = audit(s, 'PESAKIT_EDIT')[0];
  eq(a.slice(4, 6), ['Pesakit', 'P-000001']);
  assert.equal(a[6], 'tarikh 2025-01-02 -> 2024-03-09; nama diubah; MRN diubah; agama diubah; status Belum Ditetapkan -> Diberi; catatan diubah');
});

test('pesakit.update: tukar daripada Tidak Diberi mengosongkan alasan', () => {
  const s = sedia();
  const p = ok(s, 'pesakit.create', REKOD({ status_orientasi: 'Tidak Diberi', alasan_id: 'A-01' })).rekod;
  const d = ok(s, 'pesakit.update', { pesakit_id: p.pesakit_id, status_orientasi: 'Diberi' });
  eq([d.rekod.status_orientasi, d.rekod.alasan_id], ['Diberi', '']);
  gagal(s, 'pesakit.update', { pesakit_id: p.pesakit_id, status_orientasi: 'Tidak Diberi' }, 'VALIDASI', 'alasan_id');
});

test('pesakit.update: tiada perubahan tidak ditulis dan tidak diaudit; ID salah ditolak', () => {
  const s = sedia();
  const p = ok(s, 'pesakit.create', REKOD()).rekod;
  assert.equal(ok(s, 'pesakit.update', Object.assign({ pesakit_id: p.pesakit_id }, REKOD())).diubah, false);
  assert.equal(audit(s, 'PESAKIT_EDIT').length, 0);
  for (const id of ['P-999999', '', undefined]) gagal(s, 'pesakit.update', { pesakit_id: id, nama: 'X' }, 'TIDAK_JUMPA');
});

test('pesakit.delete: padam lembut, hilang daripada senarai, baris kekal, tidak boleh diubah lagi', () => {
  const s = sedia();
  const a = ok(s, 'pesakit.create', REKOD()).rekod;
  ok(s, 'pesakit.create', REKOD({ mrn: 'X2' }));
  ok(s, 'pesakit.delete', { pesakit_id: a.pesakit_id });
  assert.equal(tab(s, 'Pesakit').length, 2);
  assert.equal(tab(s, 'Pesakit')[0][16], true);
  assert.equal(tab(s, 'Pesakit')[1][16], false);
  eq(ok(s, 'pesakit.list', {}).rekod.map((r) => r.mrn), ['X2']);
  gagal(s, 'pesakit.delete', { pesakit_id: a.pesakit_id }, 'TIDAK_JUMPA');
  gagal(s, 'pesakit.update', { pesakit_id: a.pesakit_id, nama: 'X' }, 'TIDAK_JUMPA');
  assert.equal(audit(s, 'PESAKIT_PADAM').length, 1);
});

// ---------------------------------------------------------------- keselamatan dan privasi
test('AKSES: Pemerhati dan tanpa token ditolak untuk semua action pesakit, tiada data bocor', () => {
  const s = sedia();
  const p = ok(s, 'pesakit.create', REKOD({ nama: 'NAMA RAHSIA' })).rekod;
  ok(s, 'pengguna.create', { email: 'madya@moh.gov.my', nama: 'MADYA', role: 'PEMERHATI' });
  const pemerhati = masuk(s, 'madya@moh.gov.my');
  const sebelum = JSON.stringify(tab(s, 'Pesakit'));
  const cubaan = [['pesakit.pilihan', {}], ['pesakit.list', {}], ['pesakit.create', REKOD({ mrn: 'X9' })], ['pesakit.createBatch', KELOMPOK([BARIS(1)])],
    ['pesakit.update', { pesakit_id: p.pesakit_id, nama: 'JAHAT' }], ['pesakit.delete', { pesakit_id: p.pesakit_id }]];
  for (const [a, payload] of cubaan) {
    for (const [token, kod] of [[pemerhati, 'TIADA_KEBENARAN'], [null, 'SESI_TAMAT'], ['f'.repeat(64), 'SESI_TAMAT']]) {
      const r = panggil(s, a, token, payload);
      assert.equal(r.error.code, kod, a);
      assert.ok(!JSON.stringify(r).includes('RAHSIA'));
    }
  }
  assert.equal(JSON.stringify(tab(s, 'Pesakit')), sebelum);
});

test('PRIVASI: AuditLog tidak pernah mengandungi nama, MRN atau catatan pesakit', () => {
  const s = sedia();
  ok(s, 'pesakit.createBatch', KELOMPOK([BARIS(1, { nama: 'ZZNAMA SATU', mrn: 'ZZMRN1' })]));
  const p = ok(s, 'pesakit.create', REKOD({ nama: 'ZZNAMA DUA', mrn: 'ZZMRN2', status_orientasi: 'Tidak Diberi', alasan_id: 'A-09', catatan: 'ZZCATATAN' })).rekod;
  ok(s, 'pesakit.update', { pesakit_id: p.pesakit_id, nama: 'ZZNAMA TIGA', mrn: 'ZZMRN3', catatan: 'ZZCATATAN BARU' });
  ok(s, 'pesakit.delete', { pesakit_id: p.pesakit_id });
  gagal(s, 'pesakit.create', REKOD({ nama: 'ZZNAMA EMPAT', mrn: 'ZZMRN1' }), 'PENDUA');
  assert.ok(!JSON.stringify(tab(s, 'AuditLog')).toUpperCase().includes('ZZ'));
});

test('FORMULA: nama dan catatan bermula = @ + - disimpan sebagai teks (juga selepas edit dan baris ke-1000+)', () => {
  const s = sedia();
  const p = ok(s, 'pesakit.create', REKOD({ nama: '=1+1', catatan: '=HYPERLINK("http://jahat")' })).rekod;
  ok(s, 'pesakit.createBatch', KELOMPOK([BARIS(1, { nama: '@SUM(A1)', catatan: '+2' }), BARIS(2, { nama: '-3', mrn: '000123' })]));
  ok(s, 'pesakit.update', { pesakit_id: p.pesakit_id, nama: '=2+2' });
  const t = tab(s, 'Pesakit');
  eq(t.map((r) => r[5]), ['=2+2', '@SUM(A1)', '-3']);
  assert.equal(t[0][10], '=HYPERLINK("http://jahat")');
  assert.equal(t[2][6], '000123', 'sifar di hadapan MRN kekal');
  assert.equal(t[0][2], '2025-01-02', 'tarikh kekal teks');
});

test('tarikh yang disunting manual dalam Sheet (jadi Date) dibaca semula dengan betul', () => {
  const s = sedia();
  ok(s, 'pesakit.create', REKOD());
  const sheet = s.ss.getSheetByName('Pesakit');
  sheet.getRange(2, 3).setNumberFormat('General');
  sheet.data[1][2] = new s.g.Date('2025-01-01T16:00:00.000Z'); // 02/01/2025 00:00 Malaysia
  const r = panggil(s, 'pesakit.list', s.admin, {});
  // Date dari luar sandbox: pastikan sekurang-kurangnya tidak crash dan format YYYY-MM-DD
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.rekod[0].tarikh_masuk, '2025-01-02');
});

test('LockService: setiap tulis pesakit gagal bersih bila kunci tak diperoleh', () => {
  const s = sedia();
  const p = ok(s, 'pesakit.create', REKOD()).rekod;
  const sebelum = JSON.stringify(tab(s, 'Pesakit'));
  s.ctx.kunciGagal = true;
  gagal(s, 'pesakit.create', REKOD({ mrn: 'X2' }), 'SERVER_SIBUK');
  gagal(s, 'pesakit.createBatch', KELOMPOK([BARIS(1)]), 'SERVER_SIBUK');
  gagal(s, 'pesakit.update', { pesakit_id: p.pesakit_id, nama: 'X' }, 'SERVER_SIBUK');
  gagal(s, 'pesakit.delete', { pesakit_id: p.pesakit_id }, 'SERVER_SIBUK');
  assert.equal(JSON.stringify(tab(s, 'Pesakit')), sebelum);
  assert.equal(ok(s, 'pesakit.list', {}).jumlah, 1);
});

// Sheets sebenar menjalankan "=..." walaupun sel Plain Text. Uji kedua-dua kemungkinan tingkah laku ' di depan.
for (const kekal of [false, true]) {
  test('FORMULA: tiada sel dijalankan sebagai formula dalam mana-mana tab; teks dibaca semula sama (' + (kekal ? "Sheets simpan '" : "Sheets buang '") + ')', () => {
    const s = sedia();
    s.ss.kekalApostrof = kekal;
    const nama = ["=1+1", "+1+1", "'PETIKAN", "@SUM(A1)"];
    nama.forEach((n, i) => ok(s, 'pesakit.create', REKOD({ nama: n, mrn: 'F' + i, catatan: n })));
    const id = ok(s, 'pesakit.list', {}).rekod.find((r) => r.mrn === 'F0').pesakit_id;
    ok(s, 'pesakit.update', { pesakit_id: id, nama: '=3+3' }); // baris dibaca lalu ditulis semula
    ok(s, 'pesakit.update', { pesakit_id: id, nama: '=3+3', catatan: "'satu" });
    ok(s, 'wad.update', { kod: 'ICU', nama_paparan: '=1+1', pegawai: { 2025: "=HYPERLINK(\"x\")" } });
    ok(s, 'wad.update', { kod: 'ICU', nama_paparan: '+1+2', pegawai: { 2025: '=4' } });
    ok(s, 'hospital.update', { nama_hospital: '=1+1' });
    ok(s, 'alasan.create', { nama: '=1+1', perlu_catatan: false });
    ok(s, 'pengguna.create', { email: 'f@moh.gov.my', nama: '=1+1', role: 'PEMERHATI' });
    for (const sheet of s.ss.sheets) {
      sheet.data.forEach((baris, i) => (baris || []).forEach((v, j) => {
        assert.ok(!(v && typeof v === 'object' && v.formulaDijalankan), sheet.name + ' baris ' + (i + 1) + ' lajur ' + (j + 1) + ': ' + JSON.stringify(v));
      }));
    }
    const rekod = ok(s, 'pesakit.list', {}).rekod;
    eq(rekod.map((r) => r.nama).sort(), ['=3+3', '+1+1', "'PETIKAN", '@SUM(A1)'].sort());
    assert.equal(rekod.find((r) => r.mrn === 'F0').catatan, "'satu");
    assert.equal(ok(s, 'wad.list').wad.find((w) => w.kod === 'ICU').nama_paparan, '+1+2');
  });
}
