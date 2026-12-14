'use strict';
// Fasa 0: setupSystem(), ujiSetup(), pasangTriggerBackup(), doGet. Jalankan: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const J = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x)); // lintas-realm (vm) jadi biasa
const eq = (a, b, m) => assert.deepStrictEqual(J(a), J(b), m);
const { binaGlobal } = require('./mock-gas');

const TAB = ['Pengguna', 'Wad', 'PegawaiWad', 'Alasan', 'Pesakit', 'KiraanLama', 'Tetapan', 'AuditLog'];

test('setupSystem: cipta 8 tab dengan header, bold, freeze; Sheet1 dibuang', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  eq(ss.getSheets().map((s) => s.getName()).sort(), TAB.slice().sort());
  for (const nama of TAB) {
    const s = ss.getSheetByName(nama);
    eq(s.getRange(1, 1, 1, g.SKEMA[nama].length).getValues()[0], g.SKEMA[nama], 'header ' + nama);
    assert.equal(s.frozenRows, 1, 'freeze ' + nama);
    assert.equal(s.headerBold, true, 'bold ' + nama);
  }
});

test('setupSystem: nama tab lalai Bahasa Melayu (Helaian1) juga dibuang', () => {
  const { g, ss } = binaGlobal({ tabLalai: 'Helaian1' });
  g.setupSystem();
  assert.equal(ss.getSheetByName('Helaian1'), null);
  assert.equal(ss.getSheets().length, 8);
});

test('setupSystem: header 8 tab sepadan BSD seksyen 6 (bilangan lajur)', () => {
  const { g } = binaGlobal();
  assert.equal(g.SKEMA.Pengguna.length, 7);
  assert.equal(g.SKEMA.Wad.length, 4);
  assert.equal(g.SKEMA.PegawaiWad.length, 3);
  assert.equal(g.SKEMA.Alasan.length, 5);
  assert.equal(g.SKEMA.Pesakit.length, 17);
  assert.equal(g.SKEMA.KiraanLama.length, 9);
  assert.equal(g.SKEMA.Tetapan.length, 2);
  assert.equal(g.SKEMA.AuditLog.length, 7);
});

test('setupSystem: 11 wad mengikut susunan BSD', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  const rows = ss.getSheetByName('Wad').jadual().slice(1);
  assert.equal(rows.length, 11);
  eq(rows.map((r) => r[0]), ['5A', 'ICU', '6A', '6B', '7A', '7B', '8A', '8B', '9A', '9B', 'WRR']);
  eq(rows.map((r) => r[2]), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(rows[0][1], 'WAD 5A (MULTIDISIPLIN)');
  assert.equal(rows[10][1], 'WAD RADIONUKLID (WRR)');
  assert.ok(rows.every((r) => r[3] === true));
});

test('setupSystem: 9 alasan, hanya A-09 perlu catatan', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  const rows = ss.getSheetByName('Alasan').jadual().slice(1);
  assert.equal(rows.length, 9);
  eq(rows.map((r) => r[0]), ['A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08', 'A-09']);
  eq(rows.filter((r) => r[2] === true).map((r) => r[0]), ['A-09']);
  assert.ok(rows.every((r) => r[4] === true));
});

test('setupSystem: PegawaiWad kosong (nama pegawai diisi Admin, tiada nama dikeraskan dalam kod)', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  eq(ss.getSheetByName('PegawaiWad').jadual().slice(1), []);
});

test('setupSystem: satu ADMIN aktif daripada akaun yang run, huruf kecil, tiada e-mel dikeraskan', () => {
  const { g, ss } = binaGlobal({ email: 'Admin.IKN@MOH.gov.my' });
  g.setupSystem();
  const rows = ss.getSheetByName('Pengguna').jadual().slice(1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][0], 'admin.ikn@moh.gov.my');
  assert.equal(rows[0][2], 'ADMIN');
  assert.equal(rows[0][3], true);
  assert.equal(rows[0][5], 'admin.ikn@moh.gov.my');
  assert.match(String(rows[0][4]), /^2026-12-09T/);
});

test('setupSystem: Tetapan dengan nilai lalai, client id kosong, folder backup dicipta', () => {
  const { g, ss, folders } = binaGlobal();
  g.setupSystem();
  const t = Object.fromEntries(ss.getSheetByName('Tetapan').jadual().slice(1));
  assert.equal(t.nama_hospital, 'INSTITUT KANSER NEGARA PUTRAJAYA');
  assert.equal(t.google_client_id, '');
  assert.equal(t.sesi_jam, '6');
  assert.equal(t.idle_minit, '30');
  assert.equal(t.backup_simpan, '8');
  assert.equal(folders.length, 1);
  assert.equal(folders[0].name, 'Backup e-Orientasi HMI');
  assert.equal(t.backup_folder_id, folders[0].id);
});

test('setupSystem: lajur tarikh_masuk, tarikh, mrn berformat Plain Text', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  const lajur = (tab, nama) => g.SKEMA[tab].indexOf(nama) + 1;
  assert.equal(ss.getSheetByName('Pesakit').formatSel(2, lajur('Pesakit', 'tarikh_masuk')), '@');
  assert.equal(ss.getSheetByName('Pesakit').formatSel(500, lajur('Pesakit', 'mrn')), '@');
  assert.equal(ss.getSheetByName('KiraanLama').formatSel(2, lajur('KiraanLama', 'tarikh')), '@');
});

test('setupSystem: tarikh ISO dan "=1+1" kekal teks (tak jadi Date / formula) pada lajur teks', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  const s = ss.getSheetByName('Pengguna');
  const iNama = g.SKEMA.Pengguna.indexOf('nama') + 1;
  const iCreated = g.SKEMA.Pengguna.indexOf('created_at') + 1;
  s.getRange(5, iNama).setValue(g.sel_('=1+1'));
  s.getRange(5, iCreated).setValue('2026-01-02T03:04:05.000Z');
  assert.equal(s.nilai(5, iNama), '=1+1');
  assert.equal(s.nilai(5, iCreated), '2026-01-02T03:04:05.000Z');
  // kawalan: tanpa sel_(), Sheets menjalankan formula WALAUPUN sel Plain Text (disahkan pada Sheets sebenar)
  s.getRange(5, iNama).setValue('=1+1');
  assert.ok(typeof s.nilai(5, iNama) === 'object', 'tiruan patut menilai formula pada sel Plain Text');
});

test('setupSystem: dropdown role, agama, status_orientasi, aktif, is_deleted', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  const v = (tab, lajur, r = 2) => ss.getSheetByName(tab).validasiSel(r, g.SKEMA[tab].indexOf(lajur) + 1);
  eq(v('Pengguna', 'role').list, ['ADMIN', 'PEMERHATI']);
  eq(v('Pengguna', 'aktif').list, ['TRUE', 'FALSE']);
  eq(v('Pesakit', 'agama').list, ['Islam', 'Buddha', 'Hindu', 'Kristian', 'Sikh', 'Lain-lain']);
  eq(v('Pesakit', 'status_orientasi').list, ['Diberi', 'Tidak Diberi', 'Belum Ditetapkan']);
  eq(v('Pesakit', 'is_deleted', 900).list, ['TRUE', 'FALSE']);
  assert.equal(v('Pengguna', 'role').allowInvalid, false);
});

test('setupSystem: trigger backup mingguan dipasang sekali (Ahad)', () => {
  const { g, triggers } = binaGlobal();
  g.setupSystem();
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].fn, 'backupMingguan');
  assert.equal(triggers[0].hari, 'SUNDAY');
});

test('IDEMPOTENT: run dua kali tidak gandakan baris, tab, folder atau trigger', () => {
  const { g, ss, folders, triggers } = binaGlobal();
  g.setupSystem();
  const sebelum = TAB.map((n) => JSON.stringify(ss.getSheetByName(n).jadual()));
  const lap2 = g.setupSystem();
  const selepas = TAB.map((n) => JSON.stringify(ss.getSheetByName(n).jadual()));
  eq(selepas, sebelum);
  assert.equal(ss.getSheets().length, 8);
  assert.equal(folders.length, 1);
  assert.equal(triggers.length, 1);
  eq(lap2.seed, []);
  eq(lap2.tabDicipta, []);
});

test('IDEMPOTENT: data sedia ada tidak ditimpa (nama wad, client id, alasan diubah Admin)', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  ss.getSheetByName('Wad').getRange(2, 2).setValue('WAD 5A (NAMA BARU)');
  ss.getSheetByName('Alasan').getRange(3, 2).setValue('Alasan diubah');
  const tet = ss.getSheetByName('Tetapan');
  const iClient = tet.jadual().findIndex((r) => r[0] === 'google_client_id') + 1;
  tet.getRange(iClient, 2).setValue('123-abc.apps.googleusercontent.com');
  g.setupSystem();
  assert.equal(ss.getSheetByName('Wad').nilai(2, 2), 'WAD 5A (NAMA BARU)');
  assert.equal(ss.getSheetByName('Alasan').nilai(3, 2), 'Alasan diubah');
  assert.equal(tet.nilai(iClient, 2), '123-abc.apps.googleusercontent.com');
});

test('IDEMPOTENT: wad yang hilang ditambah semula tanpa kacau yang lain', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  const wad = ss.getSheetByName('Wad');
  wad.getRange(12, 1, 1, 4).setValues([['', '', '', '']]); // buang WRR
  assert.equal(wad.getLastRow(), 11);
  const lap = g.setupSystem();
  assert.equal(wad.getLastRow(), 12);
  eq(lap.seed, ['Wad WRR']);
});

test('KESELAMATAN: run semula oleh akaun lain TIDAK tambah ADMIN baharu', () => {
  const { g, ss, ctx } = binaGlobal({ email: 'pemilik@moh.gov.my' });
  g.setupSystem();
  ctx.emelPemilik = 'pembangun@gmail.com';
  g.setupSystem();
  const rows = ss.getSheetByName('Pengguna').jadual().slice(1);
  eq(rows.map((r) => r[0]), ['pemilik@moh.gov.my']);
});

test('setupSystem: header yang salah menghentikan setup (tidak menimpa data)', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  ss.getSheetByName('Wad').getRange(1, 2).setValue('nama_lain');
  assert.throws(() => g.setupSystem(), /Header tab "Wad" tidak sepadan/);
  assert.equal(ss.getSheetByName('Wad').nilai(2, 1), '5A');
});

test('setupSystem: gagal dengan mesej jelas bila e-mel pemilik tidak dapat dikesan', () => {
  const { g } = binaGlobal({ email: '' });
  assert.throws(() => g.setupSystem(), /Tak dapat kesan e-mel/);
});

test('setupSystem: folder backup yang dipadam dicipta semula, tanpa gandakan jika sudah wujud', () => {
  const { g, ss, folders } = binaGlobal();
  g.setupSystem();
  const tet = ss.getSheetByName('Tetapan');
  const baris = tet.jadual().findIndex((r) => r[0] === 'backup_folder_id') + 1;
  tet.getRange(baris, 2).setValue('ID_YANG_SUDAH_HILANG');
  g.setupSystem();
  assert.equal(folders.length, 1, 'guna semula folder bernama sama, tak cipta kedua');
  assert.equal(tet.nilai(baris, 2), folders[0].id);
});

test('ujiSetup: LULUS selepas setup (kecuali client id belum diisi)', () => {
  const { g, ctx } = binaGlobal();
  g.setupSystem();
  const r = g.ujiSetup();
  const gagal = r.semak.filter((s) => !s.ok).map((s) => s.nama);
  eq(gagal, ['google_client_id diisi (perlu sebelum Fasa 1 berfungsi)']);
  assert.ok(ctx.logs.some((l) => /UJI SETUP: ADA YANG GAGAL/.test(l)));
});

test('ujiSetup: LULUS penuh bila client id diisi', () => {
  const { g, ss } = binaGlobal();
  g.setupSystem();
  const tet = ss.getSheetByName('Tetapan');
  tet.getRange(tet.jadual().findIndex((r) => r[0] === 'google_client_id') + 1, 2).setValue('x.apps.googleusercontent.com');
  assert.equal(g.ujiSetup().lulus, true);
});

test('ujiSetup: GAGAL bila tiada ADMIN aktif, wad hilang atau trigger tiada', () => {
  const { g, ss, triggers } = binaGlobal();
  g.setupSystem();
  ss.getSheetByName('Pengguna').getRange(2, 4).setValue(false);
  ss.getSheetByName('Wad').getRange(3, 1).setValue('');
  triggers.length = 0;
  const gagal = g.ujiSetup().semak.filter((s) => !s.ok).map((s) => s.nama);
  assert.ok(gagal.includes('Sekurang-kurangnya 1 ADMIN aktif'));
  assert.ok(gagal.includes('11 wad wujud'));
  assert.ok(gagal.includes('Trigger backup mingguan dipasang'));
});

test('ujiSetup: GAGAL sebelum setup dijalankan', () => {
  const { g } = binaGlobal();
  const r = g.ujiSetup();
  assert.equal(r.lulus, false);
  assert.ok(r.semak.some((s) => s.nama === 'Tab Pengguna' && !s.ok));
});

test('backupMingguan: buat satu salinan dalam folder backup dan rekod masanya', () => {
  const { g, ss, folders } = binaGlobal();
  g.setupSystem();
  g.backupMingguan();
  assert.equal(folders.length, 1);
  assert.equal(folders[0].fail.length, 1);
  assert.match(folders[0].fail[0].nama, /^Backup 2026-12-09 /);
  const tet = ss.getSheetByName('Tetapan').jadual().find((r) => r[0] === 'backup_terakhir');
  assert.match(String(tet[1]), /^2026-12-09T/);
});

test('doGet: pulang status JSON tanpa data', () => {
  const { g } = binaGlobal();
  const out = g.doGet();
  assert.equal(out.mime, 'JSON');
  const j = JSON.parse(out.getContent());
  eq(Object.keys(j.data).sort(), ['sistem', 'versi']);
  assert.equal(j.ok, true);
});
