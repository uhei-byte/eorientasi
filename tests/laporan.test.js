'use strict';
// Import laporan hospital (bahagian frontend) dan tanda status pukal. Semua data rekaan.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { binaGlobal, buatIdToken } = require('./mock-gas');

const app = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'app.js'), 'utf8');
const ExcelJS = require('../frontend/lib/exceljs.min.js');

/** Ambil fungsi penghurai daripada app.js supaya kod sebenar yang diuji, bukan salinan. */
function penghurai() {
  const mula = app.indexOf('  // ---- Laporan pesakit daripada sistem hospital');
  const tamat = app.indexOf('  function bacaLaporanHospital(');
  const mula2 = app.indexOf('  function barisDaripadaLaporan(');
  const tamat2 = app.indexOf('  function binaImportLaporan(');
  const nilai = /  function nilaiSel\(v\) \{[\s\S]*?\n  \}\n/.exec(app)[0];
  return new Function(nilai + app.slice(mula, tamat) + app.slice(mula2, tamat2) + 'return { kodWadLaporan, tarikhLaporan, barisDaripadaLaporan };')();
}

function bukuContoh() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet 1');
  ws.addRow(['NAME', 'PATIENT_NO', 'EPISODE_NO', 'RACE', 'RELIGION', 'WARD_DESCRIPTION', 'ADMISSION_DATETIME', 'DISCHARGE_DATETIME']);
  const tambah = (nama, mrn, agama, wad, masa) => {
    const r = ws.addRow([nama, mrn, 'EP', 'MELAYU', agama, wad, masa, '']);
    if (masa instanceof Date) r.getCell(7).numFmt = 'dd/mmm/yyyy hh:mm:ss AM/PM';
  };
  tambah('UJIAN A', 'T001', 'ISLAM', 'WAD 6A (PEMBEDAHAN - P)', new Date(Date.UTC(2026, 10, 1, 0, 0, 5)));
  tambah('UJIAN B', 'T002', 'ISLAM', 'WAD 5A (PEMBEDAHAN)', new Date(Date.UTC(2026, 10, 30, 23, 59, 50)));
  tambah('UJIAN C', 'T003', 'ISLAM', 'WAD RAWATAN RADIONUKLID', '15/Nov/2026 10:00:00 AM');
  tambah('UJIAN D', 'T004', 'ISLAM', 'INTENSIVE CARE UNIT', 46328.5);
  tambah('UJIAN E', 'T005', 'ISLAM', 'RAWATAN HARIAN (ONKOLOGI)', new Date(Date.UTC(2026, 10, 2)));
  tambah('UJIAN F', 'T006', 'ISLAM', 'ACCU - GREEN ZONE', new Date(Date.UTC(2026, 10, 2)));
  tambah('UJIAN G', 'T007', 'BUDDHA', 'WAD 6A', new Date(Date.UTC(2026, 10, 2)));
  return wb;
}

test('laporan hospital: hanya wad dan Islam diambil; tarikh tidak beranjak; nama wad dipetakan', async () => {
  const p = penghurai();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await bukuContoh().xlsx.writeBuffer());
  const x = p.barisDaripadaLaporan(wb);
  assert.equal(x.jumlah, 7);
  assert.deepEqual(x.baris.map((b) => b.wad + ' ' + b.tarikh), ['6A 01/11/2026', '5A 30/11/2026', 'WRR 15/11/2026', 'ICU 02/11/2026']);
  assert.deepEqual(x.bukanWad, { 'RAWATAN HARIAN (ONKOLOGI)': 1, 'ACCU - GREEN ZONE': 1 });
  assert.equal(x.bukanIslam, 1);
  assert.equal(p.kodWadLaporan('  wad  9b (eksekutif) '), '9B');
  assert.equal(p.kodWadLaporan('constructor'), '');
  assert.equal(p.tarikhLaporan('bukan tarikh'), '');
});

const CLIENT = 'abc-123.apps.googleusercontent.com';
const ADMIN = 'admin.ikn@moh.gov.my';
function sedia() {
  const s = binaGlobal({ email: ADMIN });
  s.g.setupSystem();
  const t = s.ss.getSheetByName('Tetapan');
  t.getRange(t.jadual().findIndex((r) => r[0] === 'google_client_id') + 1, 2).setValue(CLIENT);
  s.panggil = (action, token, payload) => JSON.parse(JSON.stringify(s.g.laksana_({ action, token, payload })));
  s.token = (email) => s.panggil('login', null, { idToken: buatIdToken({ iss: 'https://accounts.google.com', aud: CLIENT, email, email_verified: true, exp: Math.floor(s.ctx.now / 1000) + 3600 }) }).data.token;
  s.admin = s.token(ADMIN);
  s.ok = (action, payload) => { const r = s.panggil(action, s.admin, payload); assert.equal(r.ok, true, action + ' ' + JSON.stringify(r)); return r.data; };
  return s;
}
const baris = (i, wad, tarikh) => ({ no: i + 2, nama: 'PESAKIT UJIAN ' + i, mrn: 'T' + (1000 + i), wad, tarikh });

test('import 706 baris sekali gus (saiz laporan bulanan)', () => {
  const s = sedia();
  const senarai = Array.from({ length: 706 }, (_, i) => baris(i, ['5A', '6A', 'ICU', 'WRR'][i % 4], (1 + (i % 28)) + '/11/2026'));
  const badan = JSON.stringify({ action: 'import.pesakit', token: s.admin, payload: { baris: senarai, nama_fail: 'laporan.xlsx', sahkan: true } });
  const r = JSON.parse(s.g.doPost({ postData: { contents: badan } }).getContent());
  assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300));
  assert.equal(r.data.disimpan, 706);
});

test('tandaDiberi: hanya Belum Ditetapkan bagi wad dan bulan itu; bilangan mesti sepadan; Pemerhati ditolak', () => {
  const s = sedia();
  s.ok('import.pesakit', { baris: [baris(1, '6A', '1/11/2026'), baris(2, '6A', '2/11/2026'), baris(3, '6A', '3/11/2026'), baris(4, '6A', '3/10/2026'), baris(5, '6B', '3/11/2026')], sahkan: true });
  const semua = () => s.ok('pesakit.list', {}).rekod;
  const id = semua().find((r) => r.mrn === 'T1003').pesakit_id;
  s.ok('pesakit.update', { pesakit_id: id, status_orientasi: 'Tidak Diberi', alasan_id: 'A-01' });
  const tapis = { wad_kod: '6A', tahun: 2026, bulan: 11 };
  assert.equal(s.ok('pesakit.list', tapis).belum_bulan, 2);
  assert.equal(s.ok('pesakit.list', Object.assign({ status_orientasi: 'Diberi', carian: 'zzz' }, tapis)).belum_bulan, 2);
  assert.equal(s.ok('pesakit.list', { wad_kod: '6A' }).belum_bulan, null);

  assert.equal(s.panggil('pesakit.tandaDiberi', s.admin, Object.assign({ jangkaan: 3 }, tapis)).error.code, 'BERUBAH');
  assert.equal(s.panggil('pesakit.tandaDiberi', s.admin, { wad_kod: '', tahun: 2026, bulan: 11, jangkaan: 2 }).error.code, 'VALIDASI');
  s.ok('pengguna.create', { email: 'p@moh.gov.my', nama: 'Pemerhati', role: 'PEMERHATI' });
  assert.notEqual(s.panggil('pesakit.tandaDiberi', s.token('p@moh.gov.my'), Object.assign({ jangkaan: 2 }, tapis)).ok, true);
  assert.equal(semua().filter((r) => r.status_orientasi === 'Diberi').length, 0);

  assert.equal(s.ok('pesakit.tandaDiberi', Object.assign({ jangkaan: 2 }, tapis)).bil, 2);
  const status = Object.fromEntries(semua().map((r) => [r.mrn, r.status_orientasi]));
  assert.deepEqual(status, { T1001: 'Diberi', T1002: 'Diberi', T1003: 'Tidak Diberi', T1004: 'Belum Ditetapkan', T1005: 'Belum Ditetapkan' });
  assert.equal(s.ok('borangBulanan', tapis).jumlah.diberi, 2);
  const audit = s.ss.getSheetByName('AuditLog').jadual().map((r) => r.join(' ')).join('\n');
  assert.match(audit, /2 rekod ditanda Diberi \(wad 6A, 11\/2026\)/);
  assert.ok(!audit.includes('PESAKIT UJIAN') && !audit.includes('T1001'));
});
