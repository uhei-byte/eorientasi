'use strict';
// Fasa 4 (borang), Fasa 5 (import), Fasa 6 (dashboard), Fasa 7 (audit, backup, kebenaran). Data rekaan sahaja.
const test = require('node:test');
const assert = require('node:assert/strict');
const { binaGlobal, buatIdToken } = require('./mock-gas');

const J = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x));
const eq = (a, b, m) => assert.deepStrictEqual(J(a), J(b), m);

const CLIENT = 'abc-123.apps.googleusercontent.com';
const ADMIN = 'admin.ikn@moh.gov.my';
const LIHAT = 'pemerhati@moh.gov.my';

function sedia() {
  const s = binaGlobal({ email: ADMIN });
  s.g.setupSystem();
  const tet = s.ss.getSheetByName('Tetapan');
  tet.getRange(tet.jadual().findIndex((r) => r[0] === 'google_client_id') + 1, 2).setValue(CLIENT);
  s.admin = masuk(s, ADMIN);
  ok(s, 'pengguna.create', { email: LIHAT, nama: 'PEMERHATI UJIAN', role: 'PEMERHATI' });
  s.lihat = masuk(s, LIHAT);
  return s;
}
const panggil = (s, action, token, payload) => J(s.g.laksana_({ action, token, payload }));
function masuk(s, email) {
  const idToken = buatIdToken({ iss: 'https://accounts.google.com', aud: CLIENT, email, email_verified: true, exp: Math.floor(s.ctx.now / 1000) + 3600 });
  const r = panggil(s, 'login', null, { idToken });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.token;
}
function ok(s, action, payload, token) {
  const r = panggil(s, action, token || s.admin, payload);
  assert.equal(r.ok, true, action + ' ' + JSON.stringify(r));
  return r.data;
}
function gagal(s, action, payload, kod, token) {
  const r = panggil(s, action, token || s.admin, payload);
  assert.equal(r.ok, false, action + ' patut gagal');
  assert.equal(r.error.code, kod, action + ' -> ' + r.error.message);
  return r.error;
}
const tab = (s, n) => s.ss.getSheetByName(n).jadual().slice(1);
let bil = 0;
const rekod = (lebih) => Object.assign({ wad_kod: '5A', tarikh_masuk: '2025-01-02', nama: 'PESAKIT REKAAN ' + (++bil), mrn: 'UJI' + (1000 + bil), agama: 'Islam', status_orientasi: 'Diberi' }, lebih);
const tambah = (s, lebih) => ok(s, 'pesakit.create', rekod(lebih)).rekod;
const bulanan = (s, wad, bulan, token) => ok(s, 'borangBulanan', { wad_kod: wad || '5A', tahun: 2025, bulan: bulan || 1 }, token);
const tahunan = (s, wad) => ok(s, 'borangTahunan', { wad_kod: wad || '5A', tahun: 2025 });

// ---------------------------------------------------------------- Fasa 4
test('borangBulanan: 31 baris, kiraan Islam sahaja, alasan dengan bilangan, % dua tempat, JUMLAH', () => {
  const s = sedia();
  tambah(s); tambah(s);
  tambah(s, { status_orientasi: 'Tidak Diberi', alasan_id: 'A-01' });
  tambah(s, { agama: 'Buddha' });                       // tidak dikira
  tambah(s, { tarikh_masuk: '2025-01-06', status_orientasi: 'Belum Ditetapkan' });
  const d = bulanan(s);
  assert.equal(d.baris.length, 31);
  eq(d.baris[1], { dimasukkan: 3, tidak_diberi: 1, diberi: 2, peratus: 66.67, hari: 2, alasan: ['Pesakit tidak sedar atau tidak responsif (1)'] });
  eq([d.baris[0].dimasukkan, d.baris[0].peratus, d.baris[0].alasan], [0, 0, []]);
  eq(d.jumlah, { dimasukkan: 4, tidak_diberi: 1, diberi: 2, peratus: 50, alasan: ['Pesakit tidak sedar atau tidak responsif (1)'] });
  assert.equal(d.belum_ditetapkan, 1);
  assert.equal(d.wad_nama, 'WAD 5A (MULTIDISIPLIN)');
  assert.equal(d.bulan_teks, 'JANUARI 2025');
  assert.equal(d.hospital, 'INSTITUT KANSER NEGARA PUTRAJAYA');
});

test('borang: rekod dipadam tidak dikira, dan angka dikemas kini serta-merta selepas tulis (cache dibatalkan)', () => {
  const s = sedia();
  const a = tambah(s);
  assert.equal(bulanan(s).jumlah.dimasukkan, 1);
  tambah(s);
  assert.equal(bulanan(s).jumlah.dimasukkan, 2);
  ok(s, 'pesakit.delete', { pesakit_id: a.pesakit_id });
  assert.equal(bulanan(s).jumlah.dimasukkan, 1);
});

test('borang: Februari tetap 31 baris; pengesahan wad, bulan dan tahun', () => {
  const s = sedia();
  assert.equal(bulanan(s, '5A', 2).baris.length, 31);
  gagal(s, 'borangBulanan', { wad_kod: 'XX', tahun: 2025, bulan: 1 }, 'VALIDASI');
  gagal(s, 'borangBulanan', { wad_kod: '5A', tahun: 2025, bulan: 13 }, 'VALIDASI');
  gagal(s, 'borangBulanan', { wad_kod: '5A', tahun: 'abc', bulan: 1 }, 'VALIDASI');
  gagal(s, 'borangTahunan', { wad_kod: '', tahun: 2025 }, 'VALIDASI');
});

test('borangTahunan: semua wad = jumlah 11 wad; 12 baris', () => {
  const s = sedia();
  const kod = ['5A', 'ICU', '6A', '6B', '7A', '7B', '8A', '8B', '9A', '9B', 'WRR'];
  kod.forEach((k, i) => { for (let n = 0; n <= i % 3; n++) tambah(s, { wad_kod: k, tarikh_masuk: '2025-03-0' + (n + 1) }); });
  const semua = tahunan(s, 'SEMUA');
  assert.equal(semua.baris.length, 12);
  const jumlahSatu = kod.reduce((t, k) => t + tahunan(s, k).jumlah.dimasukkan, 0);
  assert.equal(semua.jumlah.dimasukkan, jumlahSatu);
  assert.equal(semua.baris[2].bulan, 'MAC');
  assert.equal(semua.baris[2].dimasukkan, jumlahSatu);
  assert.equal(semua.pegawai, '');
});

test('KiraanLama hanya digunakan bila wad+bulan tiada rekod Pesakit (BSD: elak kiraan berganda)', () => {
  const s = sedia();
  const kiraan = (bulan, hari, m, x, teks) => ({ bulan, hari: [{ hari, dimasukkan: m, tidak_diberi: x, alasan_teks: teks }] });
  ok(s, 'import.kiraan', { wad_kod: '5A', tahun: 2025, nama_fail: 'lama.xlsx', sahkan: true, bulan: [kiraan(3, 5, 10, 2, 'kes rekaan'), kiraan(4, 1, 4, 0, 0)] });
  let d = bulanan(s, '5A', 3);
  eq([d.sumber, d.jumlah.dimasukkan, d.jumlah.diberi, d.jumlah.tidak_diberi, d.jumlah.peratus], ['KiraanLama', 10, 8, 2, 80]);
  eq(d.baris[4].alasan, ['kes rekaan']);
  tambah(s, { tarikh_masuk: '2025-03-09' });
  d = bulanan(s, '5A', 3);
  eq([d.sumber, d.jumlah.dimasukkan], ['Pesakit', 1]);
  assert.equal(tahunan(s).jumlah.dimasukkan, 5); // Mac daripada Pesakit (1) + April daripada KiraanLama (4)
});

test('Pemerhati: borang, pilihan dan dashboard boleh dibaca, TANPA nama, MRN atau catatan', () => {
  const s = sedia();
  tambah(s, { nama: 'NAMA SULIT REKAAN', mrn: 'RAHSIA1', status_orientasi: 'Tidak Diberi', alasan_id: 'A-09', catatan: 'CATATAN SULIT' });
  const semua = JSON.stringify([
    ok(s, 'borang.pilihan', {}, s.lihat), bulanan(s, '5A', 1, s.lihat),
    ok(s, 'borangTahunan', { wad_kod: 'SEMUA', tahun: 2025 }, s.lihat),
    ok(s, 'dashboard', { tahun: 2025 }, s.lihat),
  ]);
  for (const t of ['NAMA SULIT', 'RAHSIA1', 'CATATAN SULIT', 'pesakit_id', 'P-000001']) assert.ok(!semua.includes(t), t);
  assert.ok(semua.includes('Lain-lain'));
});

test('KEBENARAN: setiap action Admin ditolak untuk Pemerhati, dan semua action ditolak tanpa token', () => {
  const s = sedia();
  const umum = ['me', 'borang.pilihan', 'borangBulanan', 'borangTahunan', 'dashboard'];
  for (const [nama, def] of Object.entries(s.g.ACTIONS)) {
    if (!def.roles) continue;
    assert.equal(panggil(s, nama, null, {}).error.code, 'SESI_TAMAT', nama);
    assert.equal(panggil(s, nama, 'a'.repeat(64), {}).error.code, 'SESI_TAMAT', nama);
    if (umum.includes(nama)) assert.ok(def.roles.includes('PEMERHATI'), nama);
    else assert.equal(panggil(s, nama, s.lihat, {}).error.code, 'TIADA_KEBENARAN', nama);
  }
});

// ---------------------------------------------------------------- Fasa 5
const barisCsv = (n, lebih) => Object.assign({ no: n + 1, nama: 'import rekaan ' + n, mrn: 'IMP' + n, tarikh: '03/01/2025 14:30', wad: '5A', bulan: '1', tahun: '2025' }, lebih);
const imp = (baris, lebih) => Object.assign({ baris, agama: 'Islam', status_orientasi: 'Diberi', nama_fail: 'senarai.csv' }, lebih);

test('import CSV: pratonton tidak menulis; sahkan menulis sekali dengan sumber Import dan satu audit', () => {
  const s = sedia();
  const baris = [barisCsv(1), barisCsv(2, { bulan: 'Januari' }), barisCsv(3, { wad: '9b', tarikh: '2025-02-10', bulan: 'FEB' }), barisCsv(4, { mrn: 'IMP1' })];
  const p = ok(s, 'import.pesakit', imp(baris));
  eq([p.jumlah_baris, p.sah, p.dilangkau.length, p.masalah.length, p.disimpan], [4, 3, 1, 0, 0]);
  eq(p.ringkasan, [{ wad_kod: '5A', tahun: 2025, bulan: 1, bil: 2 }, { wad_kod: '9B', tahun: 2025, bulan: 2, bil: 1 }]);
  assert.equal(tab(s, 'Pesakit').length, 0);
  const h = ok(s, 'import.pesakit', imp(baris, { sahkan: true }));
  assert.equal(h.disimpan, 3);
  const b = tab(s, 'Pesakit');
  eq(b[0].slice(1, 12), ['5A', '2025-01-03', 2025, 1, 'IMPORT REKAAN 1', 'IMP1', 'Islam', 'Diberi', '', '', 'Import']);
  const audit = tab(s, 'AuditLog').filter((r) => r[3] === 'IMPORT');
  assert.equal(audit.length, 1);
  assert.match(audit[0][6], /^3 baris diimport, 1 dilangkau/);
  assert.ok(!/REKAAN|IMP\d/.test(audit[0][6]));
  // import semula fail yang sama: semua dilangkau
  eq(ok(s, 'import.pesakit', imp(baris)).sah, 0);
  gagal(s, 'import.pesakit', imp(baris, { sahkan: true }), 'VALIDASI');
});

test('import CSV: baris bermasalah dilaporkan dengan nombor baris; sahkan ditolak, tiada apa disimpan', () => {
  const s = sedia();
  const baris = [barisCsv(1), barisCsv(2, { tarikh: '31/02/2025' }), barisCsv(3, { wad: 'ZZ' }), barisCsv(4, { bulan: '3' }), barisCsv(5, { tahun: '2024' }), barisCsv(6, { nama: '' }), barisCsv(7, { tarikh: '01/01/2030' })];
  const p = ok(s, 'import.pesakit', imp(baris));
  eq(p.masalah.map((m) => m.baris), [3, 4, 5, 6, 7, 8]);
  assert.match(p.masalah[1].mesej, /Wad tidak dikenali/);
  const e = gagal(s, 'import.pesakit', imp(baris, { sahkan: true }), 'IMPORT_BERMASALAH');
  assert.equal(e.details.length, 6);
  assert.equal(tab(s, 'Pesakit').length, 0);
});

test('import CSV: status Tidak Diberi tidak dibenarkan, had saiz, dan formula kekal teks', () => {
  const s = sedia();
  gagal(s, 'import.pesakit', imp([barisCsv(1)], { status_orientasi: 'Tidak Diberi' }), 'VALIDASI');
  gagal(s, 'import.pesakit', imp(Array.from({ length: 2001 }, (_, i) => barisCsv(i))), 'VALIDASI');
  ok(s, 'import.pesakit', imp([barisCsv(1, { nama: '=1+1' })], { sahkan: true }));
  assert.equal(tab(s, 'Pesakit')[0][5], '=1+1');
});

test('import CSV 106 baris (82 untuk 5A, 24 untuk 9B): semua masuk', () => {
  const s = sedia();
  const baris = Array.from({ length: 106 }, (_, i) => {
    const wad = i < 82 ? '5A' : '9B';
    const bulan = i % 2 ? 2 : 1;
    return barisCsv(i + 1, { wad, tarikh: (1 + (i % 28)) + '/' + bulan + '/2025', bulan: String(bulan) });
  });
  assert.equal(ok(s, 'import.pesakit', imp(baris, { sahkan: true })).disimpan, 106);
  assert.equal(tahunan(s, '5A').jumlah.dimasukkan, 82);
  assert.equal(tahunan(s, '9B').jumlah.dimasukkan, 24);
});

test('import kiraan: jumlah 5A 2025 = 490; bulan yang ada Pesakit atau sudah diimport dilangkau', () => {
  const s = sedia();
  const ikutBulan = [47, 35, 46, 38, 35, 33, 44, 41, 54, 45, 36, 36];
  const bulanData = ikutBulan.map((n, i) => ({ bulan: i + 1, hari: [{ hari: 2, dimasukkan: n, tidak_diberi: 0, alasan_teks: 0 }] }));
  const h = ok(s, 'import.kiraan', { wad_kod: '5A', tahun: 2025, nama_fail: 'x.xlsx', sahkan: true, bulan: bulanData });
  assert.equal(h.disimpan, 12);
  const t = tahunan(s);
  eq(t.baris.map((b) => b.dimasukkan), ikutBulan);
  assert.equal(t.jumlah.dimasukkan, 490);
  const lagi = ok(s, 'import.kiraan', { wad_kod: '5A', tahun: 2025, bulan: bulanData });
  assert.ok(lagi.bulan.every((b) => !b.diimport && b.sebab === 'Sudah diimport'));
  assert.equal(tab(s, 'KiraanLama').length, 12);
  tambah(s, { wad_kod: 'ICU', tarikh_masuk: '2025-05-05' });
  const icu = ok(s, 'import.kiraan', { wad_kod: 'ICU', tahun: 2025, bulan: [{ bulan: 5, hari: [{ hari: 1, dimasukkan: 3, tidak_diberi: 0 }] }] });
  eq([icu.bulan[0].diimport, icu.bulan[0].sebab], [false, 'Sudah ada rekod pesakit']);
});

test('import kiraan: angka tak sah menghalang keseluruhan import', () => {
  const s = sedia();
  const p = { wad_kod: '5A', tahun: 2025, bulan: [{ bulan: 2, hari: [{ hari: 1, dimasukkan: 2, tidak_diberi: 3 }, { hari: 30, dimasukkan: 1, tidak_diberi: 0 }, { hari: 3, dimasukkan: 1.5, tidak_diberi: 0 }, { hari: 4, dimasukkan: 1, tidak_diberi: 0 }] }] };
  assert.equal(ok(s, 'import.kiraan', p).masalah.length, 3);
  gagal(s, 'import.kiraan', Object.assign({ sahkan: true }, p), 'IMPORT_BERMASALAH');
  assert.equal(tab(s, 'KiraanLama').length, 0);
});

// ---------------------------------------------------------------- Fasa 6
test('dashboard: kad, trend, perbandingan, jadual, alasan dan penapis', () => {
  const s = sedia();
  tambah(s, { tarikh_masuk: '2025-01-02' });
  tambah(s, { tarikh_masuk: '2025-02-03', status_orientasi: 'Tidak Diberi', alasan_id: 'A-02' });
  tambah(s, { wad_kod: '9B', tarikh_masuk: '2025-02-03', status_orientasi: 'Belum Ditetapkan' });
  tambah(s, { wad_kod: '9B', tarikh_masuk: '2024-12-30' });
  const d = ok(s, 'dashboard', { tahun: 2025 });
  eq(d.kad, { dimasukkan: 3, tidak_diberi: 1, diberi: 1, peratus: 33.33 });
  assert.equal(d.belum_ditetapkan, 1);
  assert.equal(d.bulanan.length, 12);
  assert.equal(d.bulan_harian, 2);
  assert.equal(d.harian.length, 28);
  assert.equal(d.harian[2].dimasukkan, 2);
  eq(d.tahunan.map((t) => [t.tahun, t.dimasukkan]), [[2024, 1], [2025, 3]]);
  assert.equal(d.perbandingan.length, 11);
  eq([d.jadual[0].wad_kod, d.jadual[0].bulan.length, d.jadual[0].bulan[0].peratus], ['5A', 12, 100]);
  eq(d.alasan_teratas, [{ nama: 'Keadaan kritikal atau tidak stabil', bil: 1 }]);
  assert.equal(d.ada_data, true);
  const f = ok(s, 'dashboard', { tahun: 2025, bulan: 1, wad_kod: '5A' });
  eq([f.kad.dimasukkan, f.harian.length, f.perbandingan[9].dimasukkan], [1, 31, 0]);
  assert.equal(ok(s, 'dashboard', { tahun: 2023 }).ada_data, false);
});

test('dashboard: 12,000 rekod setahun semua wad dikira di bawah 3 saat (mock)', () => {
  const s = sedia();
  const sheet = s.ss.getSheetByName('Pesakit');
  const kod = ['5A', 'ICU', '6A', '6B', '7A', '7B', '8A', '8B', '9A', '9B', 'WRR'];
  s.g.tambahBanyakBaris_(sheet, 'Pesakit', Array.from({ length: 12000 }, (_, i) => {
    const t = '2025-' + String(1 + (i % 12)).padStart(2, '0') + '-' + String(1 + (i % 28)).padStart(2, '0');
    return ['P-' + i, kod[i % 11], t, 2025, 1 + (i % 12), 'R', 'M' + i, 'Islam', 'Diberi', '', '', 'Manual', '', '', '', '', false];
  }));
  const mula = performance.now();
  const d = ok(s, 'dashboard', { tahun: 2025 });
  assert.equal(d.kad.dimasukkan, 12000);
  assert.ok(performance.now() - mula < 3000, 'lambat: ' + (performance.now() - mula));
});

// ---------------------------------------------------------------- Fasa 7
test('audit.list: terbaharu dahulu, 25 sehalaman, tapis tindakan, pengguna dan tarikh (waktu Malaysia)', () => {
  const s = sedia();
  for (let i = 0; i < 30; i++) tambah(s);
  const d = ok(s, 'audit.list', {});
  assert.equal(d.log.length, 25);
  assert.equal(d.log[0].tindakan, 'PESAKIT_TAMBAH');
  assert.ok(d.jumlah >= 33);
  assert.ok(d.tindakan_ada.includes('LOGIN_OK'));
  assert.equal(ok(s, 'audit.list', { tindakan: 'PESAKIT_TAMBAH' }).jumlah, 30);
  assert.equal(ok(s, 'audit.list', { email: LIHAT }).log.every((a) => a.email === LIHAT), true);
  assert.equal(ok(s, 'audit.list', { dari: '2026-12-10' }).jumlah, 0);
  assert.equal(ok(s, 'audit.list', { dari: '2026-12-09', hingga: '2026-12-09' }).jumlah, d.jumlah);
});

test('backup.sekarang: salinan dibuat, hanya 8 terbaharu kekal, masa direkod, diaudit', () => {
  const s = sedia();
  assert.equal(ok(s, 'backup.status').terakhir, '');
  let h;
  for (let i = 0; i < 10; i++) { s.ctx.maju(60000); h = ok(s, 'backup.sekarang'); }
  assert.equal(h.bil_salinan, 8);
  const folder = s.folders[0];
  const kekal = folder.fail.filter((f) => !f.dibuang).map((f) => f.nama).sort();
  assert.equal(kekal.length, 8);
  assert.equal(kekal[7], h.nama);
  eq(folder.fail.slice(0, 2).map((f) => f.dibuang), [true, true]);
  assert.equal(ok(s, 'backup.status').terakhir, h.terakhir);
  assert.equal(tab(s, 'AuditLog').filter((r) => r[3] === 'BACKUP').length, 10);
});

test('backup gagal: mesej jelas, backup_terakhir tidak berubah, trigger mingguan rekod GAGAL', () => {
  const s = sedia();
  s.ctx.salinGagal = true;
  gagal(s, 'backup.sekarang', {}, 'RALAT_SERVER');
  assert.throws(() => s.g.backupMingguan(), /Backup gagal/);
  assert.ok(tab(s, 'AuditLog').some((r) => r[3] === 'BACKUP' && /^GAGAL/.test(r[6])));
  assert.equal(ok(s, 'backup.status').terakhir, '');
});
