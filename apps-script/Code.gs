/**
 * e-Orientasi HMI Pesakit - Institut Kanser Negara (IKN)
 * Backend: Google Apps Script. Database: Google Sheets (fail ini).
 *
 * Rujukan: docs/02-TRD.md (seni bina), docs/05-BSD.md (skema, akses), docs/06-IPD.md (fasa).
 * Paste SELURUH fail ini ke Apps Script (Extensions > Apps Script > Code.gs), Save,
 * kemudian run `setupSystem` SEKALI. Selamat dijalankan semula (idempotent).
 */

var VERSI = '1.1';

// ============================================================================
// 1. SKEMA (BSD seksyen 3 dan 6)
// ============================================================================

var SENARAI_TAB = ['Pengguna', 'Wad', 'PegawaiWad', 'Alasan', 'Pesakit', 'KiraanLama', 'Tetapan', 'AuditLog'];

var SKEMA = {
  Pengguna: ['email', 'nama', 'role', 'aktif', 'created_at', 'created_by', 'last_login'],
  Wad: ['kod', 'nama_paparan', 'susunan', 'aktif'],
  PegawaiWad: ['wad_kod', 'tahun', 'nama_pegawai'],
  Alasan: ['alasan_id', 'nama', 'perlu_catatan', 'susunan', 'aktif'],
  Pesakit: ['pesakit_id', 'wad_kod', 'tarikh_masuk', 'tahun', 'bulan', 'nama', 'mrn', 'agama',
    'status_orientasi', 'alasan_id', 'catatan', 'sumber', 'created_at', 'created_by',
    'updated_at', 'updated_by', 'is_deleted'],
  KiraanLama: ['kiraan_id', 'wad_kod', 'tarikh', 'dimasukkan', 'tidak_diberi', 'alasan_teks',
    'sumber_fail', 'imported_at', 'imported_by'],
  Tetapan: ['kunci', 'nilai'],
  AuditLog: ['log_id', 'masa', 'email', 'tindakan', 'entiti', 'entiti_id', 'ringkasan']
};

// Lajur berformat Plain Text. Wajib: tarikh_masuk, tarikh, mrn (BSD seksyen 6 langkah 2).
// Tambahan (penguatan, bukan perubahan skema): semua lajur teks bebas dan tarikh/masa ISO,
// supaya Sheets tak tukar "2026-01-02" kepada tarikh atau buang sifar di depan MRN.
// Format ini TIDAK menghalang formula: itu tugas sel_() pada setiap tulisan.
var TEKS_BIASA = {
  Pengguna: ['email', 'nama', 'created_at', 'created_by', 'last_login'],
  Wad: ['kod', 'nama_paparan'],
  PegawaiWad: ['wad_kod', 'nama_pegawai'],
  Alasan: ['alasan_id', 'nama'],
  Pesakit: ['pesakit_id', 'wad_kod', 'tarikh_masuk', 'nama', 'mrn', 'alasan_id', 'catatan',
    'created_at', 'created_by', 'updated_at', 'updated_by'],
  KiraanLama: ['kiraan_id', 'wad_kod', 'tarikh', 'alasan_teks', 'sumber_fail', 'imported_at', 'imported_by'],
  Tetapan: ['kunci', 'nilai'],
  AuditLog: ['log_id', 'masa', 'email', 'tindakan', 'entiti', 'entiti_id', 'ringkasan']
};

var BOOLEAN_LIST = ['TRUE', 'FALSE'];
var VALIDASI_DROPDOWN = {
  Pengguna: { role: ['ADMIN', 'PEMERHATI'], aktif: BOOLEAN_LIST },
  Wad: { aktif: BOOLEAN_LIST },
  Alasan: { perlu_catatan: BOOLEAN_LIST, aktif: BOOLEAN_LIST },
  Pesakit: {
    agama: ['Islam', 'Buddha', 'Hindu', 'Kristian', 'Sikh', 'Lain-lain'],
    status_orientasi: ['Diberi', 'Tidak Diberi', 'Belum Ditetapkan'],
    is_deleted: BOOLEAN_LIST
  }
};

var NAMA_FOLDER_BACKUP = 'Backup e-Orientasi HMI';

var SEED_WAD = [
  ['5A', 'WAD 5A (MULTIDISIPLIN)'], ['ICU', 'WAD ICU'], ['6A', 'WAD 6A'], ['6B', 'WAD 6B'],
  ['7A', 'WAD 7A'], ['7B', 'WAD 7B'], ['8A', 'WAD 8A'], ['8B', 'WAD 8B'],
  ['9A', 'WAD 9A'], ['9B', 'WAD 9B'], ['WRR', 'WAD RADIONUKLID (WRR)']
];

var SEED_ALASAN = [
  ['A-01', 'Pesakit tidak sedar atau tidak responsif', false],
  ['A-02', 'Keadaan kritikal atau tidak stabil', false],
  ['A-03', 'Pesakit dalam isolasi (jangkitan atau radiasi)', false],
  ['A-04', 'Pesakit atau waris enggan', false],
  ['A-05', 'Pesakit discaj atau dipindahkan sebelum sempat diberi orientasi', false],
  ['A-06', 'Masuk di luar waktu bertugas (malam, hujung minggu, cuti umum)', false],
  ['A-07', 'Kekangan kakitangan', false],
  ['A-08', 'Kekangan komunikasi (bahasa atau pendengaran)', false],
  ['A-09', 'Lain-lain (nyatakan)', true]
];

var SEED_TETAPAN = [
  ['nama_hospital', 'INSTITUT KANSER NEGARA PUTRAJAYA'],
  ['google_client_id', ''],
  ['sesi_jam', '6'],
  ['idle_minit', '30'],
  ['backup_folder_id', ''],
  ['backup_terakhir', ''],
  ['backup_simpan', '8']
];

// ============================================================================
// 2. PEMBANTU SHEET
// ============================================================================

function toBool_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE';
}

function indeksLajur_(namaTab, lajur) {
  var i = SKEMA[namaTab].indexOf(lajur);
  if (i < 0) throw new Error('Lajur tidak wujud: ' + namaTab + '.' + lajur);
  return i;
}

function dapatkanSpreadsheet_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

/**
 * WAJIB pada setiap nilai yang ditulis ke Sheet (BSD): Sheets menjalankan teks bermula "=" sebagai formula
 * walaupun sel berformat Plain Text. Awalan ' memaksanya kekal teks, dan Sheets tidak menyimpan ' itu.
 * Teks yang sememangnya bermula ' turut diawali supaya ' asalnya tidak hilang.
 */
function sel_(v) {
  return typeof v === 'string' && /^[=+\-@']/.test(v) ? "'" + v : v;
}

/** Pasangan sel_() semasa membaca, sekiranya Sheets menyimpan juga ' yang ditambah. */
function nilaiSel_(v) {
  return typeof v === 'string' && /^'[=+\-@']/.test(v) ? v.slice(1) : v;
}

/** Baca semua baris data (tanpa header) sebagai array nilai mentah. */
function bacaBarisMentah_(sheet, bilLajur) {
  var akhir = sheet.getLastRow();
  if (akhir < 2) return [];
  return sheet.getRange(2, 1, akhir - 1, bilLajur).getValues().map(function (r) { return r.map(nilaiSel_); });
}

/** Tambah satu baris di hujung tab, dengan format Plain Text dikekalkan pada lajur teks. */
function tambahBaris_(sheet, namaTab, baris) {
  var n = SKEMA[namaTab].length;
  var r = Math.max(sheet.getLastRow(), 1) + 1;
  if (r > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 500);
  var teks = TEKS_BIASA[namaTab] || [];
  for (var i = 0; i < n; i++) {
    if (teks.indexOf(SKEMA[namaTab][i]) >= 0) sheet.getRange(r, i + 1).setNumberFormat('@');
  }
  sheet.getRange(r, 1, 1, n).setValues([baris.map(sel_)]);
  return r;
}

/** Tambah banyak baris sekali gus (satu panggilan tulis), dengan format Plain Text pada lajur teks. */
function tambahBanyakBaris_(sheet, namaTab, senarai) {
  if (!senarai.length) return;
  var r = Math.max(sheet.getLastRow(), 1) + 1;
  var akhir = r + senarai.length - 1;
  if (akhir > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), akhir - sheet.getMaxRows() + 500);
  (TEKS_BIASA[namaTab] || []).forEach(function (lajur) {
    sheet.getRange(r, indeksLajur_(namaTab, lajur) + 1, senarai.length, 1).setNumberFormat('@');
  });
  sheet.getRange(r, 1, senarai.length, SKEMA[namaTab].length).setValues(senarai.map(function (b) { return b.map(sel_); }));
}

// ============================================================================
// 3. SETUP (BSD seksyen 6) - idempotent
// ============================================================================

function pastikanTab_(ss, namaTab, lap) {
  var sheet = ss.getSheetByName(namaTab);
  if (!sheet) {
    sheet = ss.insertSheet(namaTab);
    lap.tabDicipta.push(namaTab);
  }
  var header = SKEMA[namaTab];
  var n = header.length;
  if (sheet.getMaxColumns() < n) sheet.insertColumnsAfter(sheet.getMaxColumns(), n - sheet.getMaxColumns());

  var baris1 = sheet.getLastRow() >= 1 ? sheet.getRange(1, 1, 1, n).getValues()[0] : [];
  var kosong = baris1.every(function (v) { return v === '' || v === null; });
  if (sheet.getLastRow() === 0 || (sheet.getLastRow() === 1 && kosong)) {
    sheet.getRange(1, 1, 1, n).setValues([header]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    lap.headerDitulis.push(namaTab);
  } else {
    for (var i = 0; i < n; i++) {
      if (String(baris1[i]) !== header[i]) {
        throw new Error('Header tab "' + namaTab + '" tidak sepadan di lajur ' + (i + 1) +
          ' (ada "' + baris1[i] + '", patut "' + header[i] + '"). Setup berhenti supaya data tidak rosak.');
      }
    }
  }

  var baris = Math.max(sheet.getMaxRows() - 1, 1);
  (TEKS_BIASA[namaTab] || []).forEach(function (lajur) {
    sheet.getRange(2, indeksLajur_(namaTab, lajur) + 1, baris, 1).setNumberFormat('@');
  });
  var dd = VALIDASI_DROPDOWN[namaTab] || {};
  Object.keys(dd).forEach(function (lajur) {
    var rule = SpreadsheetApp.newDataValidation().requireValueInList(dd[lajur], true).setAllowInvalid(false).build();
    sheet.getRange(2, indeksLajur_(namaTab, lajur) + 1, baris, 1).setDataValidation(rule);
  });
  return sheet;
}

function buangTabLalai_(ss, lap) {
  ss.getSheets().forEach(function (s) {
    var nama = s.getName();
    var lalai = /^(Sheet|Helaian|Lembaran)\s?\d+$/i.test(nama);
    if (lalai && SENARAI_TAB.indexOf(nama) < 0 && s.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(s);
      lap.tabDibuang.push(nama);
    }
  });
}

function seedWad_(ss, lap) {
  var sheet = ss.getSheetByName('Wad');
  var ada = bacaBarisMentah_(sheet, SKEMA.Wad.length).map(function (r) { return String(r[0]); });
  SEED_WAD.forEach(function (w, i) {
    if (ada.indexOf(w[0]) < 0) {
      tambahBaris_(sheet, 'Wad', [w[0], w[1], i + 1, true]);
      lap.seed.push('Wad ' + w[0]);
    }
  });
}

function seedAlasan_(ss, lap) {
  var sheet = ss.getSheetByName('Alasan');
  var ada = bacaBarisMentah_(sheet, SKEMA.Alasan.length).map(function (r) { return String(r[0]); });
  SEED_ALASAN.forEach(function (a, i) {
    if (ada.indexOf(a[0]) < 0) {
      tambahBaris_(sheet, 'Alasan', [a[0], a[1], a[2], i + 1, true]);
      lap.seed.push('Alasan ' + a[0]);
    }
  });
}

function seedTetapan_(ss, lap) {
  var sheet = ss.getSheetByName('Tetapan');
  var ada = bacaBarisMentah_(sheet, 2).map(function (r) { return String(r[0]); });
  SEED_TETAPAN.forEach(function (t) {
    if (ada.indexOf(t[0]) < 0) {
      tambahBaris_(sheet, 'Tetapan', [t[0], t[1]]);
      lap.seed.push('Tetapan ' + t[0]);
    }
  });
}

/** Seed ADMIN pertama HANYA jika tab Pengguna kosong (elak developer tambah diri sebagai ADMIN bila run semula). */
function seedAdmin_(ss, lap) {
  var sheet = ss.getSheetByName('Pengguna');
  if (bacaBarisMentah_(sheet, SKEMA.Pengguna.length).length > 0) return;
  var email = '';
  try { email = Session.getActiveUser().getEmail(); } catch (e) { email = ''; }
  if (!email) {
    try { email = Session.getEffectiveUser().getEmail(); } catch (e2) { email = ''; }
  }
  email = String(email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Tak dapat kesan e-mel akaun yang menjalankan setup. Jalankan setupSystem daripada editor Apps Script dengan akaun pemilik.');
  }
  var namaAwal = email.split('@')[0].toUpperCase();
  tambahBaris_(sheet, 'Pengguna', [email, namaAwal, 'ADMIN', true, new Date().toISOString(), email, '']);
  lap.seed.push('Pengguna ADMIN ' + email);
}

function pastikanFolderBackup_(ss, lap) {
  var sheet = ss.getSheetByName('Tetapan');
  var baris = bacaBarisMentah_(sheet, 2);
  var posisi = -1;
  for (var i = 0; i < baris.length; i++) { if (String(baris[i][0]) === 'backup_folder_id') posisi = i; }
  if (posisi < 0) throw new Error('Tetapan backup_folder_id tiada selepas seed.');
  var sedia = String(baris[posisi][1] || '').trim();
  if (sedia) {
    try { DriveApp.getFolderById(sedia); return; } catch (e) { /* folder hilang, cipta semula di bawah */ }
  }
  var iter = DriveApp.getFoldersByName(NAMA_FOLDER_BACKUP);
  var folder = iter.hasNext() ? iter.next() : DriveApp.createFolder(NAMA_FOLDER_BACKUP);
  sheet.getRange(posisi + 2, 2).setValue(sel_(folder.getId()));
  lap.seed.push('Folder backup ' + folder.getId());
}

/** Pasang trigger backup mingguan (Ahad, sekitar 3 pagi). Tidak mencipta trigger berganda. */
function pasangTriggerBackup() {
  var ada = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'backupMingguan'; });
  if (ada.length > 0) return { dipasang: false, jumlah: ada.length };
  ScriptApp.newTrigger('backupMingguan').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();
  return { dipasang: true, jumlah: 1 };
}

/** Pengendali trigger mingguan (F-13). Kegagalan direkod dalam audit, bukan didiamkan. */
function backupMingguan() {
  try {
    var h = buatBackup_('sistem', 'mingguan');
    Logger.log('Backup siap: ' + h.nama);
  } catch (e) {
    var sebab = e && e._api ? e.mesej : String(e && e.message ? e.message : e);
    auditTulis_('sistem', 'BACKUP', 'Sheet', '', 'GAGAL: ' + sebab);
    Logger.log('Backup GAGAL: ' + sebab);
    throw new Error('Backup gagal: ' + sebab); // supaya Google menghantar e-mel kegagalan trigger kepada pemilik
  }
}

/** Untuk diuji terus dari editor Apps Script. */
function backupSekarang() {
  backupMingguan();
}

function setupSystem() {
  var ss = dapatkanSpreadsheet_();
  var lap = { tabDicipta: [], headerDitulis: [], tabDibuang: [], seed: [], trigger: null };

  SENARAI_TAB.forEach(function (nama) { pastikanTab_(ss, nama, lap); });
  buangTabLalai_(ss, lap);
  seedWad_(ss, lap);
  seedAlasan_(ss, lap);
  seedTetapan_(ss, lap);
  seedAdmin_(ss, lap);
  pastikanFolderBackup_(ss, lap);
  lap.trigger = pasangTriggerBackup();

  Logger.log('SETUP SELESAI');
  Logger.log('Tab dicipta: ' + (lap.tabDicipta.join(', ') || '(tiada, semua sudah wujud)'));
  Logger.log('Header ditulis: ' + (lap.headerDitulis.join(', ') || '(tiada)'));
  Logger.log('Tab lalai dibuang: ' + (lap.tabDibuang.join(', ') || '(tiada)'));
  Logger.log('Seed ditambah: ' + (lap.seed.length ? lap.seed.length + ' item' : '(tiada, semua sudah wujud)'));
  lap.seed.forEach(function (s) { Logger.log('  + ' + s); });
  Logger.log('Trigger backup: ' + (lap.trigger.dipasang ? 'dipasang (Ahad ~3 pagi)' : 'sudah ada'));
  Logger.log('Seterusnya: run ujiSetup untuk semak.');
  return lap;
}

/** Semak setup betul: tab, header, 11 wad, alasan, tetapan, sekurang-kurangnya satu ADMIN aktif, trigger. */
function ujiSetup() {
  var ss = dapatkanSpreadsheet_();
  var semak = [];
  function rekod(nama, ok, butiran) { semak.push({ nama: nama, ok: !!ok, butiran: butiran || '' }); }

  SENARAI_TAB.forEach(function (nama) {
    var sheet = ss.getSheetByName(nama);
    if (!sheet) { rekod('Tab ' + nama, false, 'tiada'); return; }
    var header = SKEMA[nama];
    var sebenar = sheet.getLastRow() >= 1 ? sheet.getRange(1, 1, 1, header.length).getValues()[0].map(String) : [];
    rekod('Header ' + nama, sebenar.join('|') === header.join('|'), sebenar.join('|') === header.join('|') ? '' : 'header tak sepadan');
  });

  var sWad = ss.getSheetByName('Wad');
  if (sWad) {
    var kod = bacaBarisMentah_(sWad, SKEMA.Wad.length).map(function (r) { return String(r[0]); });
    var perlu = SEED_WAD.map(function (w) { return w[0]; });
    var hilang = perlu.filter(function (k) { return kod.indexOf(k) < 0; });
    rekod('11 wad wujud', hilang.length === 0, hilang.length ? 'tiada: ' + hilang.join(', ') : kod.length + ' wad');
  }
  var sAlasan = ss.getSheetByName('Alasan');
  if (sAlasan) {
    var bilAlasan = bacaBarisMentah_(sAlasan, SKEMA.Alasan.length).length;
    rekod('Alasan (cadangan awal 9)', bilAlasan >= 9, bilAlasan + ' alasan');
  }
  var sPengguna = ss.getSheetByName('Pengguna');
  if (sPengguna) {
    var iRole = indeksLajur_('Pengguna', 'role'), iAktif = indeksLajur_('Pengguna', 'aktif');
    var admin = bacaBarisMentah_(sPengguna, SKEMA.Pengguna.length).filter(function (r) {
      return String(r[iRole]) === 'ADMIN' && toBool_(r[iAktif]);
    });
    rekod('Sekurang-kurangnya 1 ADMIN aktif', admin.length >= 1, admin.length + ' admin aktif');
  }
  var sTetapan = ss.getSheetByName('Tetapan');
  if (sTetapan) {
    var kunci = bacaBarisMentah_(sTetapan, 2).map(function (r) { return String(r[0]); });
    var tiada = SEED_TETAPAN.filter(function (t) { return kunci.indexOf(t[0]) < 0; }).map(function (t) { return t[0]; });
    rekod('Tetapan lengkap', tiada.length === 0, tiada.length ? 'tiada: ' + tiada.join(', ') : '');
    var folderId = '';
    bacaBarisMentah_(sTetapan, 2).forEach(function (r) { if (String(r[0]) === 'backup_folder_id') folderId = String(r[1]); });
    rekod('Folder backup dicipta', folderId !== '', folderId ? 'ID ' + folderId : 'backup_folder_id kosong');
    var clientId = '';
    bacaBarisMentah_(sTetapan, 2).forEach(function (r) { if (String(r[0]) === 'google_client_id') clientId = String(r[1]); });
    rekod('google_client_id diisi (perlu sebelum Fasa 1 berfungsi)', clientId !== '', clientId ? '' : 'masih kosong, isi selepas cipta OAuth Client ID');
  }
  var trig = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'backupMingguan'; });
  rekod('Trigger backup mingguan dipasang', trig.length === 1, trig.length + ' trigger');

  // Uji pada Sheets sebenar, melalui cara tulis yang sama dengan sistem: teks mesti kekal teks.
  var lama = ss.getSheetByName('_ujian_formula');
  if (lama) ss.deleteSheet(lama);
  var sementara = ss.insertSheet('_ujian_formula');
  try {
    var contoh = ['=1+1', '+1+1', '-2+3', '@SUM(A1)', "'petikan", '00123', '2026-01-02'];
    var julat = sementara.getRange(1, 1, 1, contoh.length);
    julat.setNumberFormat('@');
    julat.setValues([contoh.map(sel_)]);
    SpreadsheetApp.flush();
    var rosak = [];
    contoh.forEach(function (asal, i) {
      var sel = sementara.getRange(1, i + 1);
      var formula = sel.getFormula();
      var balik = nilaiSel_(sel.getValue());
      if (formula !== '' || balik !== asal) rosak.push(asal + ' jadi ' + (formula ? 'formula ' + formula : typeof balik + ' ' + balik));
    });
    rekod('Teks seperti "=1+1", "00123" dan tarikh kekal teks', rosak.length === 0,
      rosak.length ? 'JANGAN teruskan, maklumkan pembangun: ' + rosak.join('; ') : '');
  } finally {
    ss.deleteSheet(sementara);
  }

  var lulus = semak.every(function (s) { return s.ok; });
  semak.forEach(function (s) { Logger.log((s.ok ? 'LULUS  ' : 'GAGAL  ') + s.nama + (s.butiran ? ' - ' + s.butiran : '')); });
  Logger.log(lulus ? 'UJI SETUP: SEMUA LULUS' : 'UJI SETUP: ADA YANG GAGAL (lihat baris GAGAL di atas)');
  return { lulus: lulus, semak: semak };
}

// ============================================================================
// 4. ASAS API (Fasa 1): ralat, kunci, tetapan, audit
// ============================================================================

var ROLE_SAH = ['ADMIN', 'PEMERHATI'];
var HAD_GAGAL_LOGIN = 5;            // TRD seksyen 5 langkah 7
var TINGKAP_GAGAL_SAAT = 15 * 60;   // 15 minit
var HAD_AUDIT_TOKEN_TAK_SAH = 20;   // elak AuditLog dibanjiri token palsu
var HAD_CACHE_SAAT = 21600;         // had CacheService (6 jam)
var AWALAN_SESI = 'sesi_';
var AWALAN_GAGAL = 'gagal_';
var BADAN_MAKS = 500000;            // aksara, tolak permintaan lebih besar (import 2000 baris kira-kira 250 ribu)

var _tetapanCache = null;
var _kunciDipegang = false;

/** Ralat yang dijangka dan selamat dipaparkan kepada pengguna (mesej Bahasa Malaysia). */
function ralat_(kod, mesej, medan, butiran) {
  return { _api: true, kod: kod, mesej: mesej, medan: medan || null, butiran: butiran || null };
}

function hasOwn_(obj, k) { return Object.prototype.hasOwnProperty.call(obj, k); }

function teksMasa_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return v.toISOString();
  return v === null || v === undefined ? '' : String(v);
}

function sha256Hex_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s);
  return b.map(function (x) { return ('0' + ((x < 0 ? x + 256 : x).toString(16))).slice(-2); }).join('');
}

/** LockService pada setiap tulis (TRD seksyen 6). Selamat dipanggil bersarang dalam satu eksekusi. */
function dalamKunci_(fn) {
  if (_kunciDipegang) return fn();
  var kunci = LockService.getScriptLock();
  try { kunci.waitLock(30000); } catch (e) { throw ralat_('SERVER_SIBUK', 'Server sibuk, sila cuba lagi sebentar.'); }
  _kunciDipegang = true;
  try { return fn(); } finally { _kunciDipegang = false; kunci.releaseLock(); }
}

function tetapan_() {
  if (_tetapanCache) return _tetapanCache;
  var t = {};
  var sheet = dapatkanSpreadsheet_().getSheetByName('Tetapan');
  if (sheet) bacaBarisMentah_(sheet, 2).forEach(function (r) { t[String(r[0])] = r[1] === null || r[1] === undefined ? '' : String(r[1]); });
  _tetapanCache = t;
  return t;
}

function tetapanNombor_(kunci, lalai) {
  var n = parseInt(tetapan_()[kunci], 10);
  return isNaN(n) || n <= 0 ? lalai : n;
}

/** Tulis baris AuditLog. TIDAK BOLEH mengandungi nama atau MRN pesakit (BSD AuditLog). */
function auditTulis_(email, tindakan, entiti, entitiId, ringkasan) {
  auditTulisBanyak_(email, [{ tindakan: tindakan, entiti: entiti, entitiId: entitiId, ringkasan: ringkasan }]);
}

function auditTulisBanyak_(email, senarai) {
  dalamKunci_(function () {
    var masa = new Date().toISOString();
    var baris = senarai.map(function (a) {
      var id = 'L-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
      var ring = String(a.ringkasan || '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300);
      return [id, masa, String(email || ''), a.tindakan, a.entiti || '', a.entitiId || '', ring];
    });
    tambahBanyakBaris_(dapatkanSpreadsheet_().getSheetByName('AuditLog'), 'AuditLog', baris);
  });
}

// ============================================================================
// 5. PENGGUNA (BSD seksyen 3: Pengguna)
// ============================================================================

function barisKePengguna_(r, nomborBaris) {
  return {
    email: String(r[0]).trim().toLowerCase(),
    nama: String(r[1]),
    role: String(r[2]),
    aktif: toBool_(r[3]),
    created_at: teksMasa_(r[4]),
    created_by: String(r[5]),
    last_login: teksMasa_(r[6]),
    _baris: nomborBaris
  };
}

function bacaPengguna_() {
  var sheet = dapatkanSpreadsheet_().getSheetByName('Pengguna');
  return bacaBarisMentah_(sheet, SKEMA.Pengguna.length).map(function (r, i) { return barisKePengguna_(r, i + 2); })
    .filter(function (u) { return u.email !== ''; });
}

function cariPengguna_(email) {
  var e = String(email || '').trim().toLowerCase();
  var semua = bacaPengguna_();
  for (var i = 0; i < semua.length; i++) { if (semua[i].email === e) return semua[i]; }
  return null;
}

/** Salinan selamat untuk dihantar ke client (tanpa nombor baris dalaman). */
function awamPengguna_(u) {
  return { email: u.email, nama: u.nama, role: u.role, aktif: u.aktif, created_at: u.created_at, created_by: u.created_by, last_login: u.last_login };
}

function tulisBarisPengguna_(u) {
  var sheet = dapatkanSpreadsheet_().getSheetByName('Pengguna');
  sheet.getRange(u._baris, 1, 1, SKEMA.Pengguna.length).setValues([[u.email, u.nama, u.role, u.aktif, u.created_at, u.created_by, u.last_login].map(sel_)]);
}

// ============================================================================
// 6. SESI, TOKEN, RATE LIMIT (TRD seksyen 5)
// ============================================================================

function janaToken_() {
  // 3 UUID v4 (122 bit rawak setiap satu) dicampur dan di-hash: 64 aksara hex (256 bit).
  return sha256Hex_(Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random());
}

function ciptaSesi_(email) {
  var sesiSaat = Math.min(tetapanNombor_('sesi_jam', 6) * 3600, HAD_CACHE_SAAT);
  var token = janaToken_();
  var kini = Date.now();
  var data = { e: email, t: kini + sesiSaat * 1000, a: kini };
  CacheService.getScriptCache().put(AWALAN_SESI + sha256Hex_(token), JSON.stringify(data), sesiSaat);
  return { token: token, sesiSaat: sesiSaat };
}

function hapusSesi_(token) {
  if (typeof token === 'string' && token) CacheService.getScriptCache().remove(AWALAN_SESI + sha256Hex_(token));
}

/**
 * Sahkan token sesi: wujud, belum luput (6 jam), belum idle (30 minit), pengguna masih aktif.
 * Hanya hash token disimpan dalam cache. Role diambil daripada Sheet, bukan daripada client.
 */
function sahkanSesi_(token) {
  var tamat = ralat_('SESI_TAMAT', 'Sesi tamat, sila log masuk semula.');
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw tamat;
  var cache = CacheService.getScriptCache();
  var kunci = AWALAN_SESI + sha256Hex_(token);
  var raw = cache.get(kunci);
  if (!raw) throw tamat;
  var s;
  try { s = JSON.parse(raw); } catch (e) { cache.remove(kunci); throw tamat; }
  var kini = Date.now();
  var idleMs = tetapanNombor_('idle_minit', 30) * 60000;
  if (kini > s.t || kini - s.a > idleMs) { cache.remove(kunci); throw tamat; }

  var u = cariPengguna_(s.e);
  if (!u || !u.aktif) { cache.remove(kunci); throw tamat; }

  s.a = kini;
  var baki = Math.max(1, Math.min(Math.floor((s.t - kini) / 1000), HAD_CACHE_SAAT));
  cache.put(kunci, JSON.stringify(s), baki);
  return u;
}

/** Middleware: token sah dan role dibenarkan. Dipanggil oleh router untuk setiap action selain login/logout. */
function requireRole_(token, roles) {
  var u = sahkanSesi_(token);
  if (roles.indexOf(u.role) < 0) {
    throw ralat_('TIADA_KEBENARAN', 'Akaun ini tiada kebenaran untuk halaman tersebut.');
  }
  return u;
}

function bacaGagal_(kunciCache) {
  var raw = CacheService.getScriptCache().get(kunciCache);
  if (!raw) return null;
  try { var o = JSON.parse(raw); return o && typeof o.n === 'number' ? o : null; } catch (e) { return null; }
}

/** Tambah satu kiraan gagal dalam tetingkap tetap 15 minit. Pulang kiraan baharu. */
function tambahGagal_(kunciCache) {
  var kini = Date.now();
  var o = bacaGagal_(kunciCache);
  if (!o || kini >= o.t0 + TINGKAP_GAGAL_SAAT * 1000) o = { n: 0, t0: kini };
  o.n++;
  var baki = Math.max(1, Math.ceil((o.t0 + TINGKAP_GAGAL_SAAT * 1000 - kini) / 1000));
  CacheService.getScriptCache().put(kunciCache, JSON.stringify(o), baki);
  return o.n;
}

function kiraanGagalAktif_(kunciCache) {
  var o = bacaGagal_(kunciCache);
  if (!o || Date.now() >= o.t0 + TINGKAP_GAGAL_SAAT * 1000) return 0;
  return o.n;
}

/**
 * Sahkan ID token Google melalui endpoint tokeninfo: aud = Client ID kita, exp belum luput,
 * email_verified true, iss Google. Pulang e-mel (huruf kecil) atau null jika tidak sah.
 */
function sahkanIdToken_(idToken, clientId) {
  if (typeof idToken !== 'string' || idToken.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(idToken)) return null;
  var resp;
  try {
    resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  } catch (e) {
    throw ralat_('RALAT_SERVER', 'Tak dapat menghubungi Google untuk mengesahkan log masuk. Cuba lagi.');
  }
  if (resp.getResponseCode() === 400) return null;
  if (resp.getResponseCode() !== 200) throw ralat_('RALAT_SERVER', 'Tak dapat menghubungi Google untuk mengesahkan log masuk. Cuba lagi.');
  var info;
  try { info = JSON.parse(resp.getContentText()); } catch (e2) { return null; }
  if (!info || info.aud !== clientId) return null;
  if (!(Number(info.exp) * 1000 > Date.now())) return null;
  if (String(info.email_verified) !== 'true') return null;
  if (info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') return null;
  var email = String(info.email || '').trim().toLowerCase();
  return email ? email : null;
}

// ============================================================================
// 7. ACTION: login, logout, me
// ============================================================================

function aksiLogin_(payload) {
  var clientId = tetapan_().google_client_id;
  if (!clientId) throw ralat_('SISTEM_BELUM_SEDIA', 'Sistem belum dikonfigurasi (google_client_id kosong). Hubungi Admin teknikal.');

  var email = sahkanIdToken_(payload.idToken, clientId);
  if (!email) {
    var bil = tambahGagal_(AWALAN_GAGAL + 'tak_sah');
    if (bil <= HAD_AUDIT_TOKEN_TAK_SAH) auditTulis_('(tidak diketahui)', 'LOGIN_DITOLAK', 'Pengguna', '', 'token Google tidak sah atau luput');
    throw ralat_('LOGIN_TIDAK_SAH', 'Log masuk Google tidak sah atau telah luput. Cuba lagi.');
  }

  var u = cariPengguna_(email);
  if (!u || !u.aktif) {
    var kunciRl = AWALAN_GAGAL + sha256Hex_(email);
    return dalamKunci_(function () {
      if (kiraanGagalAktif_(kunciRl) >= HAD_GAGAL_LOGIN) {
        throw ralat_('TERLALU_BANYAK_PERCUBAAN', 'Terlalu banyak percubaan gagal. Cuba lagi selepas 15 minit.');
      }
      tambahGagal_(kunciRl);
      auditTulis_(email, 'LOGIN_DITOLAK', 'Pengguna', email, u ? 'akaun dinyahaktifkan' : 'e-mel tidak berdaftar');
      throw ralat_('LOGIN_DITOLAK', 'Akaun ini tidak didaftarkan atau telah dinyahaktifkan. Hubungi Admin.');
    });
  }

  return dalamKunci_(function () {
    CacheService.getScriptCache().remove(AWALAN_GAGAL + sha256Hex_(email));
    var sesi = ciptaSesi_(email);
    var sheet = dapatkanSpreadsheet_().getSheetByName('Pengguna');
    sheet.getRange(u._baris, indeksLajur_('Pengguna', 'last_login') + 1).setValue(new Date().toISOString());
    auditTulis_(email, 'LOGIN_OK', 'Pengguna', email, 'role ' + u.role);
    return {
      token: sesi.token,
      pengguna: { email: u.email, nama: u.nama, role: u.role },
      idle_minit: tetapanNombor_('idle_minit', 30),
      sesi_jam: sesi.sesiSaat / 3600
    };
  });
}

function aksiLogout_(payload, ctx) {
  hapusSesi_(ctx.token);
  return {};
}

function aksiMe_(payload, ctx) {
  return {
    pengguna: { email: ctx.pengguna.email, nama: ctx.pengguna.nama, role: ctx.pengguna.role },
    idle_minit: tetapanNombor_('idle_minit', 30)
  };
}

// ============================================================================
// 8. ACTION: pengguna.* (F-02, S-10)
// ============================================================================

function sahkanEmel_(v) {
  if (typeof v !== 'string' || !v.trim()) throw ralat_('VALIDASI', 'E-mel wajib diisi', 'email');
  var e = v.trim().toLowerCase();
  if (e.length > 254 || !/^[a-z0-9._%+\-]+@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,}$/.test(e)) {
    throw ralat_('VALIDASI', 'Format e-mel tidak sah', 'email');
  }
  return e;
}

/** Teks wajib satu baris: ruang berlebihan dikemaskan, aksara kawalan ditolak, panjang dihadkan. */
function sahkanTeks_(v, medan, label, maks) {
  if (typeof v !== 'string') throw ralat_('VALIDASI', label + ' wajib diisi', medan);
  var n = v.replace(/\s+/g, ' ').trim();
  if (!n) throw ralat_('VALIDASI', label + ' wajib diisi', medan);
  if (n.length > maks) throw ralat_('VALIDASI', label + ' maksimum ' + maks + ' aksara', medan);
  if (/[\u0000-\u001f\u007f]/.test(n)) throw ralat_('VALIDASI', label + ' mengandungi aksara tidak dibenarkan', medan);
  return n;
}

function sahkanBool_(v, medan) {
  if (typeof v !== 'boolean') throw ralat_('VALIDASI', 'Nilai ya/tidak tidak sah', medan);
  return v;
}

function sahkanNama_(v) {
  return sahkanTeks_(v, 'nama', 'Nama', 120);
}

function sahkanRole_(v) {
  if (typeof v !== 'string' || ROLE_SAH.indexOf(v) < 0) throw ralat_('VALIDASI', 'Role tidak sah', 'role');
  return v;
}

function aksiPenggunaList_() {
  return { pengguna: bacaPengguna_().map(awamPengguna_) };
}

function aksiPenggunaCreate_(payload, ctx) {
  var email = sahkanEmel_(payload.email);
  var nama = sahkanNama_(payload.nama);
  var role = payload.role === undefined ? 'PEMERHATI' : sahkanRole_(payload.role);
  if (cariPengguna_(email)) throw ralat_('VALIDASI', 'E-mel ini sudah didaftarkan', 'email');

  var sheet = dapatkanSpreadsheet_().getSheetByName('Pengguna');
  var kini = new Date().toISOString();
  tambahBaris_(sheet, 'Pengguna', [email, nama, role, true, kini, ctx.pengguna.email, '']);
  auditTulis_(ctx.pengguna.email, 'PENGGUNA_UBAH', 'Pengguna', email, 'tambah pengguna, role ' + role);
  return { pengguna: awamPengguna_(cariPengguna_(email)) };
}

function aksiPenggunaUpdate_(payload, ctx) {
  var email = sahkanEmel_(payload.email);
  var lama = cariPengguna_(email);
  if (!lama) throw ralat_('TIDAK_JUMPA', 'Pengguna tidak dijumpai', 'email');

  var baru = JSON.parse(JSON.stringify(lama));
  if (payload.nama !== undefined) baru.nama = sahkanNama_(payload.nama);
  if (payload.role !== undefined) baru.role = sahkanRole_(payload.role);
  if (payload.aktif !== undefined) {
    if (typeof payload.aktif !== 'boolean') throw ralat_('VALIDASI', 'Status aktif tidak sah', 'aktif');
    baru.aktif = payload.aktif;
  }

  var adminAktif = bacaPengguna_().filter(function (u) { return u.role === 'ADMIN' && u.aktif; });
  var asalAdminAktif = lama.role === 'ADMIN' && lama.aktif;
  var kekalAdminAktif = baru.role === 'ADMIN' && baru.aktif;
  if (asalAdminAktif && !kekalAdminAktif && adminAktif.length <= 1) {
    throw ralat_('ADMIN_TERAKHIR', 'Ini Admin aktif yang terakhir. Tambah Admin lain dahulu sebelum menyahaktif atau menurunkan role akaun ini.');
  }

  var ubah = [];
  if (baru.nama !== lama.nama) ubah.push('nama diubah');
  if (baru.role !== lama.role) ubah.push('role ' + lama.role + ' -> ' + baru.role);
  if (baru.aktif !== lama.aktif) ubah.push('aktif ' + String(lama.aktif).toUpperCase() + ' -> ' + String(baru.aktif).toUpperCase());
  if (ubah.length === 0) return { pengguna: awamPengguna_(lama), diubah: false };

  tulisBarisPengguna_(baru);
  auditTulis_(ctx.pengguna.email, 'PENGGUNA_UBAH', 'Pengguna', email, ubah.join('; '));
  return { pengguna: awamPengguna_(baru), diubah: true };
}

// ============================================================================
// 8B. ACTION: wad.*, hospital.update (F-03, S-08)
// ============================================================================

var TAHUN_MIN = 2020;   // BSD PegawaiWad.tahun
var TAHUN_MAKS = 2100;

function bacaWad_() {
  var sheet = dapatkanSpreadsheet_().getSheetByName('Wad');
  return bacaBarisMentah_(sheet, SKEMA.Wad.length).map(function (r, i) {
    return { kod: String(r[0]), nama_paparan: String(r[1]), susunan: Number(r[2]), aktif: toBool_(r[3]), _baris: i + 2 };
  }).filter(function (w) { return w.kod !== ''; })
    .sort(function (a, b) { return a.susunan - b.susunan || a._baris - b._baris; });
}

function bacaPegawaiWad_() {
  var sheet = dapatkanSpreadsheet_().getSheetByName('PegawaiWad');
  return bacaBarisMentah_(sheet, SKEMA.PegawaiWad.length).map(function (r, i) {
    return { wad_kod: String(r[0]), tahun: Number(r[1]), nama_pegawai: String(r[2]), _baris: i + 2 };
  }).filter(function (p) { return p.wad_kod !== ''; });
}

/** Semak `urutan` ialah susunan semula LENGKAP bagi senarai id sedia ada (tiada hilang, tambah atau ulang). */
function sahkanUrutan_(urutan, idSediaAda) {
  var salah = ralat_('VALIDASI', 'Susunan tidak sah. Muat semula halaman dan cuba lagi.', 'urutan');
  if (!Array.isArray(urutan) || urutan.length !== idSediaAda.length) throw salah;
  var dilihat = {};
  urutan.forEach(function (id) {
    if (typeof id !== 'string' || idSediaAda.indexOf(id) < 0 || hasOwn_(dilihat, id)) throw salah;
    dilihat[id] = true;
  });
  return urutan;
}

/** Tulis lajur `susunan` = 1..n mengikut urutan. Pulang true jika ada yang berubah. */
function tulisSusunan_(namaTab, senarai, medanId, urutan) {
  var sheet = dapatkanSpreadsheet_().getSheetByName(namaTab);
  var lajur = indeksLajur_(namaTab, 'susunan') + 1;
  var berubah = false;
  senarai.forEach(function (item) {
    var baru = urutan.indexOf(item[medanId]) + 1;
    if (item.susunan !== baru) {
      sheet.getRange(item._baris, lajur).setValue(baru);
      berubah = true;
    }
  });
  return berubah;
}

function wadDenganPegawai_() {
  var pegawai = bacaPegawaiWad_();
  return bacaWad_().map(function (w) {
    var p = {};
    pegawai.forEach(function (x) { if (x.wad_kod === w.kod) p[String(x.tahun)] = x.nama_pegawai; });
    return { kod: w.kod, nama_paparan: w.nama_paparan, susunan: w.susunan, aktif: w.aktif, pegawai: p };
  });
}

function aksiWadList_() {
  return {
    nama_hospital: tetapan_().nama_hospital || '',
    tahun_semasa: new Date().getFullYear(),
    wad: wadDenganPegawai_()
  };
}

/**
 * Ubah satu wad: nama paparan, aktif, dan pegawai bertanggungjawab ikut tahun.
 * `kod` tidak boleh diubah (BSD). Pegawai bernilai kosong = buang rekod tahun itu.
 * Semua input disahkan dahulu sebelum apa-apa ditulis.
 */
function aksiWadUpdate_(payload, ctx) {
  var lama = null;
  bacaWad_().forEach(function (w) { if (w.kod === payload.kod) lama = w; });
  if (!lama) throw ralat_('TIDAK_JUMPA', 'Wad tidak dijumpai', 'kod');

  var namaPaparan = payload.nama_paparan === undefined ? lama.nama_paparan : sahkanTeks_(payload.nama_paparan, 'nama_paparan', 'Nama paparan', 120);
  var aktif = payload.aktif === undefined ? lama.aktif : sahkanBool_(payload.aktif, 'aktif');

  var pegawaiBaru = {};
  if (payload.pegawai !== undefined) {
    if (!payload.pegawai || typeof payload.pegawai !== 'object' || Array.isArray(payload.pegawai)) {
      throw ralat_('VALIDASI', 'Senarai pegawai tidak sah', 'pegawai');
    }
    Object.keys(payload.pegawai).forEach(function (tahun) {
      if (!/^\d{4}$/.test(tahun) || Number(tahun) < TAHUN_MIN || Number(tahun) > TAHUN_MAKS) {
        throw ralat_('VALIDASI', 'Tahun mesti antara ' + TAHUN_MIN + ' dan ' + TAHUN_MAKS, 'pegawai');
      }
      var v = payload.pegawai[tahun];
      pegawaiBaru[tahun] = typeof v === 'string' && v.trim() === ''
        ? ''
        : sahkanTeks_(v, 'pegawai_' + tahun, 'Nama pegawai ' + tahun, 120);
    });
  }

  var ubah = [];
  if (namaPaparan !== lama.nama_paparan) ubah.push('nama paparan diubah');
  if (aktif !== lama.aktif) ubah.push('aktif ' + String(lama.aktif).toUpperCase() + ' -> ' + String(aktif).toUpperCase());

  var sheetWad = dapatkanSpreadsheet_().getSheetByName('Wad');
  if (ubah.length) sheetWad.getRange(lama._baris, 1, 1, SKEMA.Wad.length).setValues([[lama.kod, namaPaparan, lama.susunan, aktif].map(sel_)]);

  var sheetPegawai = dapatkanSpreadsheet_().getSheetByName('PegawaiWad');
  var barisDibuang = [];
  var barisDitambah = [];
  var sediaAda = bacaPegawaiWad_();
  Object.keys(pegawaiBaru).sort().forEach(function (tahun) {
    var nama = pegawaiBaru[tahun];
    var padan = sediaAda.filter(function (p) { return p.wad_kod === lama.kod && p.tahun === Number(tahun); });
    if (nama === '') {
      if (padan.length) {
        padan.forEach(function (p) { barisDibuang.push(p._baris); });
        ubah.push('pegawai ' + tahun + ' dibuang');
      }
    } else if (!padan.length) {
      barisDitambah.push([lama.kod, Number(tahun), nama]);
      ubah.push('pegawai ' + tahun + ' ditambah');
    } else {
      if (padan[0].nama_pegawai !== nama) {
        sheetPegawai.getRange(padan[0]._baris, indeksLajur_('PegawaiWad', 'nama_pegawai') + 1).setValue(sel_(nama));
        ubah.push('pegawai ' + tahun + ' diubah');
      }
      padan.slice(1).forEach(function (p) { barisDibuang.push(p._baris); }); // buang pendua (suntingan manual)
    }
  });
  // Padam dari bawah ke atas supaya nombor baris yang belum dipadam tidak berganjak.
  barisDibuang.sort(function (a, b) { return b - a; }).forEach(function (r) { sheetPegawai.deleteRow(r); });
  barisDitambah.forEach(function (b) { tambahBaris_(sheetPegawai, 'PegawaiWad', b); });

  if (ubah.length) auditTulis_(ctx.pengguna.email, 'WAD_UBAH', 'Wad', lama.kod, ubah.join('; '));
  var terkini = wadDenganPegawai_().filter(function (w) { return w.kod === lama.kod; })[0];
  return { wad: terkini, diubah: ubah.length > 0 };
}

function aksiWadSusun_(payload, ctx) {
  var senarai = bacaWad_();
  var urutan = sahkanUrutan_(payload.urutan, senarai.map(function (w) { return w.kod; }));
  var berubah = tulisSusunan_('Wad', senarai, 'kod', urutan);
  if (berubah) auditTulis_(ctx.pengguna.email, 'WAD_UBAH', 'Wad', '', 'susunan wad diubah');
  return { wad: wadDenganPegawai_(), diubah: berubah };
}

function aksiHospitalUpdate_(payload, ctx) {
  var nama = sahkanTeks_(payload.nama_hospital, 'nama_hospital', 'Nama hospital', 150);
  if (nama === tetapan_().nama_hospital) return { nama_hospital: nama, diubah: false };
  var sheet = dapatkanSpreadsheet_().getSheetByName('Tetapan');
  var baris = bacaBarisMentah_(sheet, 2);
  var jumpa = false;
  for (var i = 0; i < baris.length && !jumpa; i++) {
    if (String(baris[i][0]) === 'nama_hospital') { sheet.getRange(i + 2, 2).setValue(sel_(nama)); jumpa = true; }
  }
  if (!jumpa) tambahBaris_(sheet, 'Tetapan', ['nama_hospital', nama]);
  _tetapanCache = null;
  auditTulis_(ctx.pengguna.email, 'WAD_UBAH', 'Tetapan', 'nama_hospital', 'nama hospital diubah');
  return { nama_hospital: nama, diubah: true };
}

// ============================================================================
// 8C. ACTION: alasan.* (F-04, S-09). Tiada padam: nyahaktif sahaja (BSD seksyen 4).
// ============================================================================

function bacaAlasan_() {
  var sheet = dapatkanSpreadsheet_().getSheetByName('Alasan');
  return bacaBarisMentah_(sheet, SKEMA.Alasan.length).map(function (r, i) {
    return { alasan_id: String(r[0]), nama: String(r[1]), perlu_catatan: toBool_(r[2]), susunan: Number(r[3]), aktif: toBool_(r[4]), _baris: i + 2 };
  }).filter(function (a) { return a.alasan_id !== ''; })
    .sort(function (a, b) { return a.susunan - b.susunan || a._baris - b._baris; });
}

function awamAlasan_(a) {
  return { alasan_id: a.alasan_id, nama: a.nama, perlu_catatan: a.perlu_catatan, susunan: a.susunan, aktif: a.aktif };
}

/** Nama mesti unik di kalangan alasan AKTIF (tidak kira huruf besar/kecil). */
function pastikanNamaAlasanUnik_(senarai, nama, kecualiId) {
  var n = nama.toLowerCase();
  var ada = senarai.some(function (a) { return a.aktif && a.alasan_id !== kecualiId && a.nama.toLowerCase() === n; });
  if (ada) throw ralat_('VALIDASI', 'Sudah ada alasan aktif dengan nama ini', 'nama');
}

function aksiAlasanList_() {
  return { alasan: bacaAlasan_().map(awamAlasan_) };
}

function aksiAlasanCreate_(payload, ctx) {
  var nama = sahkanTeks_(payload.nama, 'nama', 'Nama alasan', 100);
  var perluCatatan = payload.perlu_catatan === undefined ? false : sahkanBool_(payload.perlu_catatan, 'perlu_catatan');
  var senarai = bacaAlasan_();
  pastikanNamaAlasanUnik_(senarai, nama, null);

  var nomborMaks = 0, susunanMaks = 0;
  senarai.forEach(function (a) {
    var m = /^A-(\d+)$/.exec(a.alasan_id);
    if (m) nomborMaks = Math.max(nomborMaks, Number(m[1]));
    susunanMaks = Math.max(susunanMaks, a.susunan || 0);
  });
  var id = 'A-' + (nomborMaks + 1 < 10 ? '0' : '') + (nomborMaks + 1);

  tambahBaris_(dapatkanSpreadsheet_().getSheetByName('Alasan'), 'Alasan', [id, nama, perluCatatan, susunanMaks + 1, true]);
  auditTulis_(ctx.pengguna.email, 'ALASAN_UBAH', 'Alasan', id, 'tambah alasan' + (perluCatatan ? ', catatan wajib' : ''));
  return { alasan: { alasan_id: id, nama: nama, perlu_catatan: perluCatatan, susunan: susunanMaks + 1, aktif: true } };
}

function aksiAlasanUpdate_(payload, ctx) {
  var senarai = bacaAlasan_();
  var lama = null;
  senarai.forEach(function (a) { if (a.alasan_id === payload.alasan_id) lama = a; });
  if (!lama) throw ralat_('TIDAK_JUMPA', 'Alasan tidak dijumpai', 'alasan_id');

  var baru = awamAlasan_(lama);
  if (payload.nama !== undefined) baru.nama = sahkanTeks_(payload.nama, 'nama', 'Nama alasan', 100);
  if (payload.perlu_catatan !== undefined) baru.perlu_catatan = sahkanBool_(payload.perlu_catatan, 'perlu_catatan');
  if (payload.aktif !== undefined) baru.aktif = sahkanBool_(payload.aktif, 'aktif');

  var ubah = [];
  if (baru.nama !== lama.nama) ubah.push('nama diubah');
  if (baru.perlu_catatan !== lama.perlu_catatan) ubah.push('catatan wajib ' + String(lama.perlu_catatan).toUpperCase() + ' -> ' + String(baru.perlu_catatan).toUpperCase());
  if (baru.aktif !== lama.aktif) ubah.push('aktif ' + String(lama.aktif).toUpperCase() + ' -> ' + String(baru.aktif).toUpperCase());
  if (!ubah.length) return { alasan: baru, diubah: false };
  if (baru.aktif) pastikanNamaAlasanUnik_(senarai, baru.nama, baru.alasan_id);

  dapatkanSpreadsheet_().getSheetByName('Alasan').getRange(lama._baris, 1, 1, SKEMA.Alasan.length)
    .setValues([[baru.alasan_id, baru.nama, baru.perlu_catatan, baru.susunan, baru.aktif].map(sel_)]);
  auditTulis_(ctx.pengguna.email, 'ALASAN_UBAH', 'Alasan', baru.alasan_id, ubah.join('; '));
  return { alasan: baru, diubah: true };
}

function aksiAlasanSusun_(payload, ctx) {
  var senarai = bacaAlasan_();
  var urutan = sahkanUrutan_(payload.urutan, senarai.map(function (a) { return a.alasan_id; }));
  var berubah = tulisSusunan_('Alasan', senarai, 'alasan_id', urutan);
  if (berubah) auditTulis_(ctx.pengguna.email, 'ALASAN_UBAH', 'Alasan', '', 'susunan alasan diubah');
  return { alasan: bacaAlasan_().map(awamAlasan_), diubah: berubah };
}

// ============================================================================
// 8D. ACTION: pesakit.* (F-05, S-05, S-06). Admin sahaja: mengandungi nama dan MRN.
// ============================================================================

var HAD_BARIS_SEKALI = 100;       // satu simpanan Entri Pantas
var SAIZ_HALAMAN = 25;            // DBD seksyen 6
var TARIKH_MASUK_MIN = '2020-01-01';
var MEDAN_REKOD = ['wad_kod', 'tarikh_masuk', 'nama', 'mrn', 'agama', 'status_orientasi', 'alasan_id', 'catatan'];

/** Tarikh hari ini di Malaysia (UTC+8, tiada daylight saving). */
function tarikhHariIni_() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

/** Sel tarikh sepatutnya teks. Jika disunting manual dalam Sheet dan jadi Date, tukar semula. */
function teksTarikh_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return new Date(v.getTime() + 8 * 3600000).toISOString().slice(0, 10);
  return v === null || v === undefined ? '' : String(v);
}

function paparTarikh_(iso) {
  return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
}

function bacaPesakit_() {
  var sheet = dapatkanSpreadsheet_().getSheetByName('Pesakit');
  return bacaBarisMentah_(sheet, SKEMA.Pesakit.length).map(function (r, i) {
    var p = { _baris: i + 2 };
    SKEMA.Pesakit.forEach(function (lajur, j) { p[lajur] = r[j] === null || r[j] === undefined ? '' : r[j]; });
    ['pesakit_id', 'wad_kod', 'nama', 'mrn', 'agama', 'status_orientasi', 'alasan_id', 'catatan', 'sumber', 'created_by', 'updated_by']
      .forEach(function (k) { p[k] = String(p[k]); });
    p.tarikh_masuk = teksTarikh_(p.tarikh_masuk);
    p.created_at = teksMasa_(p.created_at);
    p.updated_at = teksMasa_(p.updated_at);
    p.is_deleted = toBool_(p.is_deleted);
    return p;
  }).filter(function (p) { return p.pesakit_id !== ''; });
}

/** Kekunci pendua BSD: (wad_kod, tarikh_masuk, mrn) di kalangan rekod yang tidak dipadam. */
function kunciPendua_(p) {
  return p.wad_kod + '|' + p.tarikh_masuk + '|' + String(p.mrn).replace(/\s+/g, '').toUpperCase();
}

function petaPendua_(rekod, kecualiId) {
  var peta = {};
  rekod.forEach(function (p) {
    if (!p.is_deleted && p.pesakit_id !== kecualiId) peta[kunciPendua_(p)] = true;
  });
  return peta;
}

function mesejPendua_(p) {
  return 'Rekod ini sudah wujud pada ' + paparTarikh_(p.tarikh_masuk) + ' untuk wad ' + p.wad_kod;
}

function sahkanWadRekod_(v, senaraiWad, lama) {
  var wad = null;
  senaraiWad.forEach(function (w) { if (w.kod === v) wad = w; });
  if (!wad) throw ralat_('VALIDASI', 'Pilih wad', 'wad_kod');
  if (!wad.aktif && !(lama && lama.wad_kod === wad.kod)) throw ralat_('VALIDASI', 'Wad ' + wad.kod + ' tidak aktif', 'wad_kod');
  return wad.kod;
}

function sahkanTarikhMasuk_(v) {
  var m = 'tarikh_masuk';
  if (typeof v !== 'string' || !v) throw ralat_('VALIDASI', 'Tarikh masuk wajib diisi', m);
  var d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T00:00:00Z') : null;
  if (!d || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw ralat_('VALIDASI', 'Tarikh masuk tidak sah', m);
  if (v < TARIKH_MASUK_MIN) throw ralat_('VALIDASI', 'Tarikh masuk mesti tahun 2020 atau selepasnya', m);
  if (v > tarikhHariIni_()) throw ralat_('VALIDASI', 'Tarikh masuk tidak boleh tarikh akan datang', m);
  return v;
}

function sahkanMrn_(v) {
  var m = typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : '';
  if (!m) throw ralat_('VALIDASI', 'MRN wajib diisi', 'mrn');
  if (!/^[A-Z0-9]+$/.test(m)) throw ralat_('VALIDASI', 'MRN hanya boleh mengandungi huruf dan nombor', 'mrn');
  if (m.length > 30) throw ralat_('VALIDASI', 'MRN maksimum 30 aksara', 'mrn');
  return m;
}

/**
 * Sahkan satu rekod (BSD seksyen 3: Pesakit). Semua ralat dikumpul supaya boleh ditunjuk serentak.
 * konteks = { wad: [...], alasan: [...] }, lama = rekod sedia ada semasa edit (atau null).
 */
function sahkanRekodPesakit_(input, konteks, lama) {
  var ralat = [];
  var r = {};
  function cuba(fn) {
    try { fn(); } catch (e) {
      if (!e || !e._api) throw e;
      ralat.push({ medan: e.medan, mesej: e.mesej });
    }
  }
  cuba(function () { r.wad_kod = sahkanWadRekod_(input.wad_kod, konteks.wad, lama); });
  cuba(function () { r.tarikh_masuk = sahkanTarikhMasuk_(input.tarikh_masuk); });
  cuba(function () { r.nama = sahkanTeks_(input.nama, 'nama', 'Nama pesakit', 120).toUpperCase(); });
  cuba(function () { r.mrn = sahkanMrn_(input.mrn); });
  cuba(function () {
    var agama = input.agama === undefined || input.agama === '' ? 'Islam' : input.agama;
    if (VALIDASI_DROPDOWN.Pesakit.agama.indexOf(agama) < 0) throw ralat_('VALIDASI', 'Agama tidak sah', 'agama');
    r.agama = agama;
  });
  cuba(function () {
    if (VALIDASI_DROPDOWN.Pesakit.status_orientasi.indexOf(input.status_orientasi) < 0) {
      throw ralat_('VALIDASI', 'Pilih status orientasi', 'status_orientasi');
    }
    r.status_orientasi = input.status_orientasi;
  });

  var alasan = null;
  var alasanId = input.alasan_id === undefined || input.alasan_id === null ? '' : input.alasan_id;
  cuba(function () {
    if (r.status_orientasi === undefined) return;
    if (r.status_orientasi !== 'Tidak Diberi') {
      if (alasanId !== '') throw ralat_('VALIDASI', 'Alasan hanya untuk status Tidak Diberi', 'alasan_id');
      r.alasan_id = '';
      return;
    }
    if (alasanId === '') throw ralat_('VALIDASI', 'Pilih alasan orientasi tidak diberikan', 'alasan_id');
    konteks.alasan.forEach(function (a) { if (a.alasan_id === alasanId) alasan = a; });
    if (!alasan) throw ralat_('VALIDASI', 'Alasan tidak dijumpai', 'alasan_id');
    if (!alasan.aktif && !(lama && lama.alasan_id === alasan.alasan_id)) {
      throw ralat_('VALIDASI', 'Alasan ini sudah dinyahaktifkan, pilih yang lain', 'alasan_id');
    }
    r.alasan_id = alasan.alasan_id;
  });
  cuba(function () {
    var c = input.catatan === undefined || input.catatan === null ? '' : input.catatan;
    if (typeof c !== 'string') throw ralat_('VALIDASI', 'Catatan tidak sah', 'catatan');
    r.catatan = c.trim() === '' ? '' : sahkanTeks_(c, 'catatan', 'Catatan', 300);
    if (alasan && alasan.perlu_catatan && !r.catatan) throw ralat_('VALIDASI', 'Catatan wajib diisi untuk alasan ini', 'catatan');
  });
  return { rekod: r, ralat: ralat };
}

function konteksPesakit_() {
  return { wad: bacaWad_(), alasan: bacaAlasan_() };
}

function nomborPesakitSeterusnya_(rekod) {
  var maks = 0;
  rekod.forEach(function (p) {
    var m = /^P-(\d+)$/.exec(p.pesakit_id);
    if (m) maks = Math.max(maks, Number(m[1]));
  });
  return maks + 1;
}

function idPesakit_(n) {
  var s = String(n);
  while (s.length < 6) s = '0' + s;
  return 'P-' + s;
}

/** Tulis rekod baharu (sudah disahkan) dan satu baris audit bagi setiap rekod. */
function simpanRekodBaharu_(senaraiSah, rekodSediaAda, email) {
  var n = nomborPesakitSeterusnya_(rekodSediaAda);
  var kini = new Date().toISOString();
  var disimpan = senaraiSah.map(function (r, i) {
    var p = {
      pesakit_id: idPesakit_(n + i),
      tahun: Number(r.tarikh_masuk.slice(0, 4)),
      bulan: Number(r.tarikh_masuk.slice(5, 7)),
      sumber: 'Manual', created_at: kini, created_by: email, updated_at: '', updated_by: '', is_deleted: false
    };
    MEDAN_REKOD.forEach(function (k) { p[k] = r[k]; });
    return p;
  });
  tambahBanyakBaris_(dapatkanSpreadsheet_().getSheetByName('Pesakit'), 'Pesakit', disimpan.map(function (p) {
    return SKEMA.Pesakit.map(function (k) { return p[k]; });
  }));
  auditTulisBanyak_(email, disimpan.map(function (p) {
    return { tindakan: 'PESAKIT_TAMBAH', entiti: 'Pesakit', entitiId: p.pesakit_id,
      ringkasan: 'wad ' + p.wad_kod + ', tarikh ' + p.tarikh_masuk + ', status ' + p.status_orientasi };
  }));
  return disimpan;
}

function tulisBarisPesakit_(p) {
  var sheet = dapatkanSpreadsheet_().getSheetByName('Pesakit');
  TEKS_BIASA.Pesakit.forEach(function (lajur) {
    sheet.getRange(p._baris, indeksLajur_('Pesakit', lajur) + 1).setNumberFormat('@');
  });
  sheet.getRange(p._baris, 1, 1, SKEMA.Pesakit.length).setValues([SKEMA.Pesakit.map(function (k) { return sel_(p[k]); })]);
}

function awamPesakit_(p, petaAlasan) {
  var o = { pesakit_id: p.pesakit_id, sumber: p.sumber, updated_at: p.updated_at };
  MEDAN_REKOD.forEach(function (k) { o[k] = p[k]; });
  o.alasan_nama = p.alasan_id && petaAlasan && hasOwn_(petaAlasan, p.alasan_id) ? petaAlasan[p.alasan_id] : '';
  return o;
}

function cariPesakitAktif_(rekod, id) {
  for (var i = 0; i < rekod.length; i++) {
    if (rekod[i].pesakit_id === id && !rekod[i].is_deleted) return rekod[i];
  }
  throw ralat_('TIDAK_JUMPA', 'Rekod tidak dijumpai. Ia mungkin sudah dipadam.', 'pesakit_id');
}

/** Pilihan untuk borang rekod: wad, alasan dan tarikh hari ini. */
function aksiPesakitPilihan_() {
  return {
    hari_ini: tarikhHariIni_(),
    wad: bacaWad_().map(function (w) { return { kod: w.kod, nama_paparan: w.nama_paparan, aktif: w.aktif }; }),
    alasan: bacaAlasan_().map(awamAlasan_)
  };
}

function aksiPesakitList_(payload) {
  var semua = bacaPesakit_().filter(function (p) { return !p.is_deleted; });
  var carian = typeof payload.carian === 'string' ? payload.carian.trim().toUpperCase().slice(0, 120) : '';
  var carianMrn = carian.replace(/\s+/g, '');
  var wad = typeof payload.wad_kod === 'string' ? payload.wad_kod : '';
  var status = typeof payload.status_orientasi === 'string' ? payload.status_orientasi : '';
  var tahun = Number(payload.tahun) || 0;
  var bulan = Number(payload.bulan) || 0;

  var tapis = semua.filter(function (p) {
    if (carian && p.nama.toUpperCase().indexOf(carian) < 0 && p.mrn.toUpperCase().indexOf(carianMrn) < 0) return false;
    if (wad && p.wad_kod !== wad) return false;
    if (status && p.status_orientasi !== status) return false;
    if (tahun && Number(p.tarikh_masuk.slice(0, 4)) !== tahun) return false;
    if (bulan && Number(p.tarikh_masuk.slice(5, 7)) !== bulan) return false;
    return true;
  });
  // Terbaharu dahulu: ikut tarikh masuk, kemudian turutan dimasukkan.
  tapis.sort(function (a, b) {
    if (a.tarikh_masuk !== b.tarikh_masuk) return a.tarikh_masuk < b.tarikh_masuk ? 1 : -1;
    return b._baris - a._baris;
  });

  var jumlahHalaman = Math.max(1, Math.ceil(tapis.length / SAIZ_HALAMAN));
  var halaman = Math.min(Math.max(1, Math.floor(Number(payload.halaman) || 1)), jumlahHalaman);
  // Tanda pukal hanya untuk satu wad dan satu bulan; carian dan tapisan status tidak mengecilkannya.
  var belumBulan = wad && tahun && bulan ? belumDitetapkan_(semua, wad, tahun, bulan).length : null;
  var petaAlasan = {};
  bacaAlasan_().forEach(function (a) { petaAlasan[a.alasan_id] = a.nama; });
  var tahunAda = {};
  semua.forEach(function (p) { tahunAda[p.tarikh_masuk.slice(0, 4)] = true; });

  return {
    rekod: tapis.slice((halaman - 1) * SAIZ_HALAMAN, halaman * SAIZ_HALAMAN).map(function (p) { return awamPesakit_(p, petaAlasan); }),
    jumlah: tapis.length,
    halaman: halaman,
    jumlah_halaman: jumlahHalaman,
    belum_bulan: belumBulan,
    tahun_ada: Object.keys(tahunAda).sort().reverse()
  };
}

function belumDitetapkan_(rekod, wad, tahun, bulan) {
  return rekod.filter(function (p) {
    return !p.is_deleted && p.wad_kod === wad && p.status_orientasi === 'Belum Ditetapkan' &&
      Number(p.tarikh_masuk.slice(0, 4)) === tahun && Number(p.tarikh_masuk.slice(5, 7)) === bulan;
  });
}

/**
 * Tanda semua rekod "Belum Ditetapkan" bagi SATU wad dan bulan sebagai Diberi. Status lain tidak disentuh.
 * `jangkaan` ialah bilangan yang Admin sahkan pada skrin: jika sudah berubah, tiada apa ditulis.
 */
function aksiPesakitTandaDiberi_(payload, ctx) {
  var wad = typeof payload.wad_kod === 'string' ? payload.wad_kod : '';
  var tahun = Number(payload.tahun) || 0;
  var bulan = Number(payload.bulan) || 0;
  if (!wad || tahun < 2000 || tahun > 2100 || bulan < 1 || bulan > 12 || Math.floor(bulan) !== bulan) {
    throw ralat_('VALIDASI', 'Pilih satu wad, bulan dan tahun', 'wad_kod');
  }
  var sasaran = belumDitetapkan_(bacaPesakit_(), wad, tahun, bulan);
  if (!sasaran.length) throw ralat_('VALIDASI', 'Tiada rekod Belum Ditetapkan untuk wad dan bulan ini', 'wad_kod');
  if (Number(payload.jangkaan) !== sasaran.length) {
    throw ralat_('BERUBAH', 'Bilangan rekod sudah berubah (kini ' + sasaran.length + '). Semak senarai dan cuba semula.', 'jangkaan');
  }
  var sheet = dapatkanSpreadsheet_().getSheetByName('Pesakit');
  var kini = new Date().toISOString();
  // Tulis setiap lajur sebagai satu julat: ratusan setValue berasingan terlalu lambat pada Sheet sebenar.
  var nomborBaris = sasaran.map(function (p) { return p._baris; });
  var mula = Math.min.apply(null, nomborBaris);
  var bilBaris = Math.max.apply(null, nomborBaris) - mula + 1;
  [['status_orientasi', 'Diberi'], ['updated_at', kini], ['updated_by', ctx.pengguna.email]].forEach(function (x) {
    var julat = sheet.getRange(mula, indeksLajur_('Pesakit', x[0]) + 1, bilBaris, 1);
    var nilai = julat.getValues().map(function (r) { return [nilaiSel_(r[0])]; });
    nomborBaris.forEach(function (n) { nilai[n - mula] = [x[1]]; });
    julat.setValues(nilai.map(function (r) { return [sel_(r[0])]; }));
  });
  auditTulis_(ctx.pengguna.email, 'PESAKIT_EDIT', 'Pesakit', '', sasaran.length + ' rekod ditanda Diberi (wad ' + wad + ', ' + bulan + '/' + tahun + ')');
  return { bil: sasaran.length };
}

function aksiPesakitCreate_(payload, ctx) {
  var hasil = sahkanRekodPesakit_(payload, konteksPesakit_(), null);
  if (hasil.ralat.length) throw ralat_('VALIDASI', hasil.ralat[0].mesej, hasil.ralat[0].medan, hasil.ralat);
  var rekod = bacaPesakit_();
  if (hasOwn_(petaPendua_(rekod), kunciPendua_(hasil.rekod))) {
    throw ralat_('PENDUA', mesejPendua_(hasil.rekod), 'mrn');
  }
  var p = simpanRekodBaharu_([hasil.rekod], rekod, ctx.pengguna.email)[0];
  return { rekod: awamPesakit_(p) };
}

/** Entri Pantas: semua baris disahkan dahulu. Jika satu pun bermasalah, tiada apa disimpan. */
function aksiPesakitCreateBatch_(payload, ctx) {
  var baris = payload.baris;
  if (!Array.isArray(baris) || !baris.length) throw ralat_('VALIDASI', 'Tiada rekod untuk disimpan', 'baris');
  if (baris.length > HAD_BARIS_SEKALI) throw ralat_('VALIDASI', 'Maksimum ' + HAD_BARIS_SEKALI + ' rekod sekali simpan', 'baris');
  var konteks = konteksPesakit_();
  var wadKod = sahkanWadRekod_(payload.wad_kod, konteks.wad, null);
  var tarikh = sahkanTarikhMasuk_(payload.tarikh_masuk);

  var rekod = bacaPesakit_();
  var sediaAda = petaPendua_(rekod);
  var dalamSenarai = {};
  var masalah = [];
  var sah = [];
  baris.forEach(function (b, i) {
    var isi = b && typeof b === 'object' ? b : {};
    var input = { wad_kod: wadKod, tarikh_masuk: tarikh };
    MEDAN_REKOD.slice(2).forEach(function (k) { input[k] = isi[k]; });
    var hasil = sahkanRekodPesakit_(input, konteks, null);
    hasil.ralat.forEach(function (e) { masalah.push({ baris: i, medan: e.medan, mesej: e.mesej }); });
    if (hasil.rekod.mrn) {
      var kunci = kunciPendua_(hasil.rekod);
      if (hasOwn_(sediaAda, kunci)) {
        masalah.push({ baris: i, medan: 'mrn', mesej: mesejPendua_(hasil.rekod) });
      } else if (hasOwn_(dalamSenarai, kunci)) {
        masalah.push({ baris: i, medan: 'mrn', mesej: 'MRN sama dengan baris ' + (dalamSenarai[kunci] + 1) });
      } else {
        dalamSenarai[kunci] = i;
      }
    }
    sah.push(hasil.rekod);
  });

  if (masalah.length) {
    var barisBermasalah = {};
    masalah.forEach(function (m) { barisBermasalah[m.baris] = true; });
    throw ralat_('VALIDASI_BARIS', Object.keys(barisBermasalah).length + ' baris bermasalah. Tiada rekod disimpan.', 'baris', masalah);
  }

  var disimpan = simpanRekodBaharu_(sah, rekod, ctx.pengguna.email);
  // "Dimasukkan" ikut peraturan pengiraan: pesakit Islam, tidak dipadam, wad dan tarikh sama.
  var dimasukkan = rekod.concat(disimpan).filter(function (p) {
    return !p.is_deleted && p.wad_kod === wadKod && p.tarikh_masuk === tarikh && p.agama === 'Islam';
  }).length;
  return { disimpan: disimpan.length, wad_kod: wadKod, tarikh_masuk: tarikh, dimasukkan_hari: dimasukkan };
}

function aksiPesakitUpdate_(payload, ctx) {
  var rekod = bacaPesakit_();
  var lama = cariPesakitAktif_(rekod, payload.pesakit_id);
  var input = {};
  MEDAN_REKOD.forEach(function (k) { input[k] = payload[k] === undefined ? lama[k] : payload[k]; });
  // Status ditukar daripada "Tidak Diberi": alasan lama dikosongkan sendiri.
  if (input.status_orientasi !== 'Tidak Diberi' && payload.alasan_id === undefined) input.alasan_id = '';

  var hasil = sahkanRekodPesakit_(input, konteksPesakit_(), lama);
  if (hasil.ralat.length) throw ralat_('VALIDASI', hasil.ralat[0].mesej, hasil.ralat[0].medan, hasil.ralat);
  var baru = hasil.rekod;

  // Audit menerangkan APA yang berubah, tanpa nilai nama, MRN, agama atau catatan.
  var ubah = [];
  if (baru.wad_kod !== lama.wad_kod) ubah.push('wad ' + lama.wad_kod + ' -> ' + baru.wad_kod);
  if (baru.tarikh_masuk !== lama.tarikh_masuk) ubah.push('tarikh ' + lama.tarikh_masuk + ' -> ' + baru.tarikh_masuk);
  if (baru.nama !== lama.nama) ubah.push('nama diubah');
  if (baru.mrn !== lama.mrn) ubah.push('MRN diubah');
  if (baru.agama !== lama.agama) ubah.push('agama diubah');
  if (baru.status_orientasi !== lama.status_orientasi) ubah.push('status ' + lama.status_orientasi + ' -> ' + baru.status_orientasi);
  if (baru.alasan_id !== lama.alasan_id) ubah.push('alasan diubah');
  if (baru.catatan !== lama.catatan) ubah.push('catatan diubah');
  if (!ubah.length) return { rekod: awamPesakit_(lama), diubah: false };

  if (hasOwn_(petaPendua_(rekod, lama.pesakit_id), kunciPendua_(baru))) {
    throw ralat_('PENDUA', mesejPendua_(baru), 'mrn');
  }
  MEDAN_REKOD.forEach(function (k) { lama[k] = baru[k]; });
  lama.tahun = Number(baru.tarikh_masuk.slice(0, 4));
  lama.bulan = Number(baru.tarikh_masuk.slice(5, 7));
  lama.updated_at = new Date().toISOString();
  lama.updated_by = ctx.pengguna.email;
  tulisBarisPesakit_(lama);
  auditTulis_(ctx.pengguna.email, 'PESAKIT_EDIT', 'Pesakit', lama.pesakit_id, ubah.join('; '));
  return { rekod: awamPesakit_(lama), diubah: true };
}

/** Padam lembut: baris kekal dalam Sheet dengan is_deleted = TRUE dan tidak dikira. */
function aksiPesakitDelete_(payload, ctx) {
  var p = cariPesakitAktif_(bacaPesakit_(), payload.pesakit_id);
  p.is_deleted = true;
  p.updated_at = new Date().toISOString();
  p.updated_by = ctx.pengguna.email;
  tulisBarisPesakit_(p);
  auditTulis_(ctx.pengguna.email, 'PESAKIT_PADAM', 'Pesakit', p.pesakit_id, 'wad ' + p.wad_kod + ', tarikh ' + p.tarikh_masuk);
  return { pesakit_id: p.pesakit_id };
}

// ============================================================================
// 8E. AGREGAT DAN BORANG (F-07, F-08). Hanya angka: TIADA nama, MRN atau catatan dipulangkan.
// ============================================================================

var NAMA_BULAN = ['JANUARI', 'FEBRUARI', 'MAC', 'APRIL', 'MEI', 'JUN', 'JULAI', 'OGOS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DISEMBER'];
var WAD_SEMUA = 'SEMUA';

function bacaKiraanLama_() {
  var sheet = dapatkanSpreadsheet_().getSheetByName('KiraanLama');
  return bacaBarisMentah_(sheet, SKEMA.KiraanLama.length).map(function (r) {
    return { kiraan_id: String(r[0]), wad_kod: String(r[1]), tarikh: teksTarikh_(r[2]),
      dimasukkan: Number(r[3]) || 0, tidak_diberi: Number(r[4]) || 0, alasan_teks: String(r[5] === 0 ? '' : r[5] || '') };
  }).filter(function (k) { return k.kiraan_id !== ''; });
}

/** Peraturan % (PRD seksyen 5): Diberi x 100 / Dimasukkan, 0 jika tiada kemasukan, dua tempat perpuluhan. */
function peratus_(diberi, dimasukkan) {
  return dimasukkan ? Math.round(diberi * 10000 / dimasukkan) / 100 : 0;
}

function selKosong_() { return { dimasukkan: 0, tidak_diberi: 0, diberi: 0, belum: 0, alasan: {}, teks: [] }; }

function tambahSel_(sasaran, s) {
  sasaran.dimasukkan += s.dimasukkan;
  sasaran.tidak_diberi += s.tidak_diberi;
  sasaran.diberi += s.diberi;
  sasaran.belum += s.belum;
  Object.keys(s.alasan).forEach(function (k) { sasaran.alasan[k] = (sasaran.alasan[k] || 0) + s.alasan[k]; });
  return sasaran;
}

/**
 * Kiraan harian semua wad. peta[wad_kod][tahun][bulan] = { sumber, hari: { 1..31: sel } }.
 * Peraturan sumber data (BSD seksyen 3): bagi satu wad dalam satu bulan, jika ada sebarang rekod
 * Pesakit (Islam, tidak dipadam), hanya Pesakit dikira dan KiraanLama diabaikan.
 */
function agregat_() {
  var peta = {};
  var namaAlasan = {};
  bacaAlasan_().forEach(function (a) { namaAlasan[a.alasan_id] = a.nama; });

  function bulanan(wad, tarikh, sumber) {
    var t = tarikh.slice(0, 4), b = Number(tarikh.slice(5, 7));
    var w = hasOwn_(peta, wad) ? peta[wad] : (peta[wad] = {});
    var th = hasOwn_(w, t) ? w[t] : (w[t] = {});
    return th[b] || (th[b] = { sumber: sumber, hari: {} });
  }
  function selHari(bln, tarikh) {
    var d = Number(tarikh.slice(8, 10));
    return bln.hari[d] || (bln.hari[d] = selKosong_());
  }

  bacaPesakit_().forEach(function (p) {
    if (p.is_deleted || p.agama !== 'Islam' || !/^\d{4}-\d{2}-\d{2}$/.test(p.tarikh_masuk)) return;
    var sel = selHari(bulanan(p.wad_kod, p.tarikh_masuk, 'Pesakit'), p.tarikh_masuk);
    sel.dimasukkan += 1;
    if (p.status_orientasi === 'Diberi') sel.diberi += 1;
    else if (p.status_orientasi === 'Tidak Diberi') {
      sel.tidak_diberi += 1;
      var nama = hasOwn_(namaAlasan, p.alasan_id) ? namaAlasan[p.alasan_id] : 'Alasan tidak direkod';
      sel.alasan[nama] = (sel.alasan[nama] || 0) + 1;
    } else sel.belum += 1;
  });

  bacaKiraanLama_().forEach(function (k) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k.tarikh)) return;
    var bln = bulanan(k.wad_kod, k.tarikh, 'KiraanLama');
    if (bln.sumber !== 'KiraanLama') return; // bulan ini sudah ada rekod Pesakit
    var sel = selHari(bln, k.tarikh);
    sel.dimasukkan += k.dimasukkan;
    sel.tidak_diberi += k.tidak_diberi;
    sel.diberi += k.dimasukkan - k.tidak_diberi;
    if (k.alasan_teks) sel.teks.push(k.alasan_teks);
  });
  return peta;
}

function bulanAgregat_(peta, wad, tahun, bulan) {
  var w = hasOwn_(peta, wad) ? peta[wad] : null;
  return w && w[String(tahun)] && w[String(tahun)][bulan] ? w[String(tahun)][bulan] : null;
}

/** Jumlah satu bulan bagi senarai wad. */
function jumlahBulan_(peta, senaraiKod, tahun, bulan) {
  var j = selKosong_();
  senaraiKod.forEach(function (kod) {
    var b = bulanAgregat_(peta, kod, tahun, bulan);
    if (b) Object.keys(b.hari).forEach(function (d) { tambahSel_(j, b.hari[d]); });
  });
  return j;
}

function barisBorang_(s) {
  return { dimasukkan: s.dimasukkan, tidak_diberi: s.tidak_diberi, diberi: s.diberi, peratus: peratus_(s.diberi, s.dimasukkan) };
}

function teksAlasan_(sel) {
  return Object.keys(sel.alasan).sort().map(function (n) { return n + ' (' + sel.alasan[n] + ')'; });
}

function sahkanTahun_(v) {
  var t = Number(v);
  if (!(t >= TAHUN_MIN && t <= TAHUN_MAKS) || t !== Math.floor(t)) throw ralat_('VALIDASI', 'Pilih tahun', 'tahun');
  return t;
}

function sahkanBulan_(v) {
  var b = Number(v);
  if (!(b >= 1 && b <= 12) || b !== Math.floor(b)) throw ralat_('VALIDASI', 'Pilih bulan', 'bulan');
  return b;
}

function cariWad_(senaraiWad, kod) {
  for (var i = 0; i < senaraiWad.length; i++) { if (senaraiWad[i].kod === kod) return senaraiWad[i]; }
  throw ralat_('VALIDASI', 'Pilih wad', 'wad_kod');
}

function pegawaiUntuk_(kod, tahun) {
  var nama = '';
  bacaPegawaiWad_().forEach(function (p) { if (p.wad_kod === kod && Number(p.tahun) === tahun) nama = p.nama_pegawai; });
  return nama;
}

/** Pilihan penapis untuk borang dan dashboard. Dibaca oleh kedua-dua role: kod dan nama wad sahaja. */
function aksiBorangPilihan_() {
  var hariIni = tarikhHariIni_();
  var tahunAda = {};
  var terkini = '';
  var peta = agregat_();
  Object.keys(peta).forEach(function (wad) {
    Object.keys(peta[wad]).forEach(function (t) {
      tahunAda[t] = true;
      Object.keys(peta[wad][t]).forEach(function (b) {
        var k = t + '-' + (Number(b) < 10 ? '0' : '') + b;
        if (k > terkini) terkini = k;
      });
    });
  });
  tahunAda[hariIni.slice(0, 4)] = true;
  return {
    wad: bacaWad_().map(function (w) { return { kod: w.kod, nama_paparan: w.nama_paparan, aktif: w.aktif }; }),
    tahun_ada: Object.keys(tahunAda).sort().reverse().map(Number),
    tahun_semasa: Number(hariIni.slice(0, 4)),
    bulan_semasa: Number(hariIni.slice(5, 7)),
    terkini: terkini ? { tahun: Number(terkini.slice(0, 4)), bulan: Number(terkini.slice(5, 7)) } : null
  };
}

function aksiBorangBulanan_(payload) {
  var wad = cariWad_(bacaWad_(), payload.wad_kod);
  var tahun = sahkanTahun_(payload.tahun);
  var bulan = sahkanBulan_(payload.bulan);
  var b = bulanAgregat_(agregat_(), wad.kod, tahun, bulan);
  var jumlah = selKosong_();
  var baris = [];
  for (var d = 1; d <= 31; d++) { // sentiasa 31 baris, seperti Excel (AFD seksyen 6)
    var sel = b && b.hari[d] ? b.hari[d] : selKosong_();
    tambahSel_(jumlah, sel);
    var rekod = barisBorang_(sel);
    rekod.hari = d;
    rekod.alasan = teksAlasan_(sel).concat(sel.teks);
    baris.push(rekod);
  }
  return {
    hospital: tetapan_().nama_hospital || '',
    wad_kod: wad.kod, wad_nama: wad.nama_paparan, tahun: tahun, bulan: bulan,
    bulan_teks: NAMA_BULAN[bulan - 1] + ' ' + tahun,
    pegawai: pegawaiUntuk_(wad.kod, tahun),
    baris: baris,
    jumlah: Object.assign(barisBorang_(jumlah), { alasan: teksAlasan_(jumlah) }),
    belum_ditetapkan: jumlah.belum,
    sumber: b ? b.sumber : ''
  };
}

function aksiBorangTahunan_(payload) {
  var senaraiWad = bacaWad_();
  var semua = payload.wad_kod === WAD_SEMUA;
  var wad = semua ? null : cariWad_(senaraiWad, payload.wad_kod);
  var kod = semua ? senaraiWad.map(function (w) { return w.kod; }) : [wad.kod];
  var tahun = sahkanTahun_(payload.tahun);
  var peta = agregat_();
  var jumlah = selKosong_();
  var baris = NAMA_BULAN.map(function (nama, i) {
    var s = jumlahBulan_(peta, kod, tahun, i + 1);
    tambahSel_(jumlah, s);
    var r = barisBorang_(s);
    r.bulan = nama;
    return r;
  });
  return {
    hospital: tetapan_().nama_hospital || '',
    wad_kod: semua ? WAD_SEMUA : wad.kod,
    wad_nama: semua ? 'SEMUA WAD (KESELURUHAN)' : wad.nama_paparan,
    tahun: tahun,
    bulan_teks: 'JANUARI HINGGA DISEMBER ' + tahun,
    pegawai: semua ? '' : pegawaiUntuk_(wad.kod, tahun),
    baris: baris,
    jumlah: barisBorang_(jumlah),
    belum_ditetapkan: jumlah.belum
  };
}

// ============================================================================
// 8F. DASHBOARD (F-09, S-02). Agregat sahaja.
// ============================================================================

function aksiDashboard_(payload) {
  var senaraiWad = bacaWad_();
  var tahun = sahkanTahun_(payload.tahun);
  var bulan = payload.bulan ? sahkanBulan_(payload.bulan) : 0;
  var wadDipilih = payload.wad_kod ? cariWad_(senaraiWad, payload.wad_kod).kod : '';
  var semuaKod = senaraiWad.map(function (w) { return w.kod; });
  var kod = wadDipilih ? [wadDipilih] : semuaKod;
  var peta = agregat_();
  var julatBulan = bulan ? [bulan] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  var bulanan = [];
  for (var m = 1; m <= 12; m++) {
    var sb = jumlahBulan_(peta, kod, tahun, m);
    bulanan.push(Object.assign(barisBorang_(sb), { bulan: m, belum: sb.belum }));
  }

  var kad = selKosong_();
  julatBulan.forEach(function (m) { tambahSel_(kad, jumlahBulan_(peta, kod, tahun, m)); });

  // Paparan harian: bulan dipilih, atau bulan terkini yang ada data dalam tahun itu.
  var bulanHarian = bulan;
  if (!bulanHarian) {
    for (var i = 11; i >= 0; i--) { if (bulanan[i].dimasukkan) { bulanHarian = i + 1; break; } }
    if (!bulanHarian) bulanHarian = 1;
  }
  var bilHari = new Date(Date.UTC(tahun, bulanHarian, 0)).getUTCDate();
  var harian = [];
  for (var d = 1; d <= bilHari; d++) {
    var h = selKosong_();
    kod.forEach(function (k) {
      var b = bulanAgregat_(peta, k, tahun, bulanHarian);
      if (b && b.hari[d]) tambahSel_(h, b.hari[d]);
    });
    harian.push(Object.assign(barisBorang_(h), { hari: d }));
  }

  var tahunSemua = {};
  kod.forEach(function (k) { Object.keys(peta[k] || {}).forEach(function (t) { tahunSemua[t] = true; }); });
  var tahunan = Object.keys(tahunSemua).sort().map(function (t) {
    var s = selKosong_();
    for (var m = 1; m <= 12; m++) tambahSel_(s, jumlahBulan_(peta, kod, t, m));
    return Object.assign(barisBorang_(s), { tahun: Number(t) });
  });

  // Perbandingan dan jadual sentiasa semua wad (penapis wad hanya mempengaruhi kad dan trend).
  var perbandingan = senaraiWad.map(function (w) {
    var s = selKosong_();
    julatBulan.forEach(function (m) { tambahSel_(s, jumlahBulan_(peta, [w.kod], tahun, m)); });
    return Object.assign(barisBorang_(s), { wad_kod: w.kod });
  });
  var jadual = senaraiWad.map(function (w) {
    var sel = [];
    for (var m = 1; m <= 12; m++) sel.push(barisBorang_(jumlahBulan_(peta, [w.kod], tahun, m)));
    return { wad_kod: w.kod, bulan: sel };
  });

  var alasan = Object.keys(kad.alasan).map(function (n) { return { nama: n, bil: kad.alasan[n] }; })
    .sort(function (a, b) { return b.bil - a.bil || (a.nama < b.nama ? -1 : 1); }).slice(0, 8);

  return {
    tahun: tahun, bulan: bulan, wad_kod: wadDipilih, bulan_harian: bulanHarian,
    kad: barisBorang_(kad),
    belum_ditetapkan: kad.belum,
    harian: harian, bulanan: bulanan, tahunan: tahunan,
    perbandingan: perbandingan, jadual: jadual, alasan_teratas: alasan,
    ada_data: tahunan.some(function (t) { return t.tahun === tahun && t.dimasukkan > 0; }) ||
      perbandingan.some(function (p) { return p.dimasukkan > 0; })
  };
}

// ============================================================================
// 8G. IMPORT (F-06, F-12, S-07). Admin sahaja. Semua atau tiada.
// ============================================================================

var HAD_BARIS_IMPORT = 2000;       // laporan bulanan hospital: kira-kira 700 baris wad
var BULAN_DIKENALI = {
  JANUARI: 1, JANUARY: 1, JAN: 1, FEBRUARI: 2, FEBRUARY: 2, FEB: 2, MAC: 3, MARCH: 3, MAR: 3, APRIL: 4, APR: 4,
  MEI: 5, MAY: 5, JUN: 6, JUNE: 6, JULAI: 7, JULY: 7, JUL: 7, OGOS: 8, AUGUST: 8, AUG: 8, OGO: 8,
  SEPTEMBER: 9, SEP: 9, SEPT: 9, OKTOBER: 10, OCTOBER: 10, OKT: 10, OCT: 10, NOVEMBER: 11, NOV: 11,
  DISEMBER: 12, DECEMBER: 12, DIS: 12, DEC: 12
};

/** "DD/MM/YYYY" (boleh diikuti masa) atau "YYYY-MM-DD" kepada ISO. '' jika tak sah. */
function tarikhImport_(v) {
  var t = String(v || '').trim();
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T].*)?$/.exec(t);
  var y, b, h;
  if (m) { y = Number(m[3]); b = Number(m[2]); h = Number(m[1]); }
  else {
    m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/.exec(t);
    if (!m) return '';
    y = Number(m[1]); b = Number(m[2]); h = Number(m[3]);
  }
  var d = new Date(Date.UTC(y, b - 1, h));
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== b - 1 || d.getUTCDate() !== h) return '';
  return d.toISOString().slice(0, 10);
}

function namaFail_(v) {
  return String(v || 'fail').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) || 'fail';
}

/** Import senarai pesakit (CSV). payload = {baris:[{no,nama,mrn,tarikh,wad,bulan,tahun}], agama, status_orientasi, alasan_id, nama_fail, sahkan} */
function aksiImportPesakit_(payload, ctx) {
  var baris = payload.baris;
  if (!Array.isArray(baris) || !baris.length) throw ralat_('VALIDASI', 'Fail tiada baris data', 'baris');
  if (baris.length > HAD_BARIS_IMPORT) throw ralat_('VALIDASI', 'Maksimum ' + HAD_BARIS_IMPORT + ' baris sekali import. Pecahkan fail.', 'baris');
  var agama = payload.agama || 'Islam';
  if (VALIDASI_DROPDOWN.Pesakit.agama.indexOf(agama) < 0) throw ralat_('VALIDASI', 'Agama tidak sah', 'agama');
  var status = payload.status_orientasi || 'Belum Ditetapkan';
  if (status !== 'Diberi' && status !== 'Belum Ditetapkan') {
    throw ralat_('VALIDASI', 'Status import mesti Diberi atau Belum Ditetapkan', 'status_orientasi');
  }

  var konteks = konteksPesakit_();
  var rekod = bacaPesakit_();
  var sediaAda = petaPendua_(rekod);
  var dalamFail = {};
  var masalah = [], dilangkau = [], sah = [], ringkasan = {};

  baris.forEach(function (b, i) {
    var x = b && typeof b === 'object' ? b : {};
    var no = Number(x.no) || i + 2; // nombor baris dalam fail (baris 1 = tajuk lajur)
    function ralatBaris(mesej) { masalah.push({ baris: no, mesej: mesej }); }
    var tarikh = tarikhImport_(x.tarikh);
    var wadKod = String(x.wad || '').replace(/\s+/g, '').toUpperCase();
    if (!tarikh) return ralatBaris('Tarikh masuk tidak sah: guna DD/MM/YYYY');
    var hasil = sahkanRekodPesakit_({ wad_kod: wadKod, tarikh_masuk: tarikh, nama: x.nama, mrn: x.mrn, agama: agama,
      status_orientasi: status, alasan_id: '', catatan: '' }, konteks, null);
    if (hasil.ralat.length) {
      return ralatBaris(hasil.ralat.map(function (e) {
        return e.medan === 'wad_kod' ? 'Wad tidak dikenali atau tidak aktif: ' + (wadKod.slice(0, 10) || '(kosong)') : e.mesej;
      }).join('; '));
    }
    var bulanFail = String(x.bulan === undefined || x.bulan === null ? '' : x.bulan).trim().toUpperCase();
    if (bulanFail) {
      var nomborBulan = /^\d{1,2}$/.test(bulanFail) ? Number(bulanFail) : BULAN_DIKENALI[bulanFail];
      if (nomborBulan !== Number(tarikh.slice(5, 7))) return ralatBaris('Lajur BULAN (' + bulanFail.slice(0, 12) + ') tidak sepadan dengan tarikh masuk');
    }
    var tahunFail = String(x.tahun === undefined || x.tahun === null ? '' : x.tahun).trim();
    if (tahunFail && Number(tahunFail) !== Number(tarikh.slice(0, 4))) return ralatBaris('Lajur TAHUN (' + tahunFail.slice(0, 8) + ') tidak sepadan dengan tarikh masuk');

    var r = hasil.rekod;
    var kunci = kunciPendua_(r);
    if (hasOwn_(sediaAda, kunci)) return dilangkau.push({ baris: no, mesej: 'Sudah wujud dalam sistem' });
    if (hasOwn_(dalamFail, kunci)) return dilangkau.push({ baris: no, mesej: 'Pendua dengan baris ' + dalamFail[kunci] });
    dalamFail[kunci] = no;
    sah.push(r);
    var k = r.wad_kod + '|' + r.tarikh_masuk.slice(0, 7);
    ringkasan[k] = (ringkasan[k] || 0) + 1;
  });

  var laporan = {
    jumlah_baris: baris.length, sah: sah.length, dilangkau: dilangkau, masalah: masalah,
    ringkasan: Object.keys(ringkasan).sort().map(function (k) {
      var p = k.split('|');
      return { wad_kod: p[0], tahun: Number(p[1].slice(0, 4)), bulan: Number(p[1].slice(5, 7)), bil: ringkasan[k] };
    }),
    disimpan: 0
  };
  if (payload.sahkan !== true) return laporan;
  if (masalah.length) throw ralat_('IMPORT_BERMASALAH', masalah.length + ' baris bermasalah. Tiada rekod diimport.', 'baris', masalah);
  if (!sah.length) throw ralat_('VALIDASI', 'Tiada rekod baharu untuk diimport', 'baris');

  var n = nomborPesakitSeterusnya_(rekod);
  var kini = new Date().toISOString();
  tambahBanyakBaris_(dapatkanSpreadsheet_().getSheetByName('Pesakit'), 'Pesakit', sah.map(function (r, i) {
    var p = { pesakit_id: idPesakit_(n + i), tahun: Number(r.tarikh_masuk.slice(0, 4)), bulan: Number(r.tarikh_masuk.slice(5, 7)),
      sumber: 'Import', created_at: kini, created_by: ctx.pengguna.email, updated_at: '', updated_by: '', is_deleted: false };
    MEDAN_REKOD.forEach(function (k) { p[k] = r[k]; });
    return SKEMA.Pesakit.map(function (k) { return p[k]; });
  }));
  auditTulis_(ctx.pengguna.email, 'IMPORT', 'Pesakit', '', sah.length + ' baris diimport, ' + dilangkau.length + ' dilangkau (fail ' + namaFail_(payload.nama_fail) + ')');
  laporan.disimpan = sah.length;
  return laporan;
}

/**
 * Import kiraan harian lama (Excel). payload = {wad_kod, tahun, nama_fail, sahkan,
 *   bulan:[{bulan, hari:[{hari, dimasukkan, tidak_diberi, alasan_teks}]}]}
 * Bulan yang sudah ada rekod Pesakit atau KiraanLama dilangkau (elak kiraan berganda).
 */
function aksiImportKiraan_(payload, ctx) {
  var wad = cariWad_(bacaWad_(), payload.wad_kod);
  var tahun = sahkanTahun_(payload.tahun);
  var senarai = payload.bulan;
  if (!Array.isArray(senarai) || !senarai.length || senarai.length > 12) throw ralat_('VALIDASI', 'Tiada helaian bulan untuk diimport', 'bulan');

  var adaPesakit = {}, adaLama = {};
  bacaPesakit_().forEach(function (p) {
    if (!p.is_deleted && p.agama === 'Islam' && p.wad_kod === wad.kod) adaPesakit[p.tarikh_masuk.slice(0, 7)] = true;
  });
  var lama = bacaKiraanLama_();
  lama.forEach(function (k) { if (k.wad_kod === wad.kod) adaLama[k.tarikh.slice(0, 7)] = true; });

  var masalah = [], laporanBulan = [], baris = [], sudah = {};
  var hariIni = tarikhHariIni_();
  senarai.forEach(function (b) {
    var bulan = sahkanBulan_(b && b.bulan);
    if (sudah[bulan]) throw ralat_('VALIDASI', 'Bulan berulang dalam fail', 'bulan');
    sudah[bulan] = true;
    var awalan = tahun + '-' + (bulan < 10 ? '0' : '') + bulan;
    var hari = Array.isArray(b.hari) ? b.hari.slice(0, 31) : [];
    var sendiri = [], jumlah = 0, tidak = 0, hariDilihat = {};
    hari.forEach(function (h) {
      var d = Number(h && h.hari);
      function ralatHari(mesej) { masalah.push({ baris: NAMA_BULAN[bulan - 1] + ' hari ' + (h && h.hari), mesej: mesej }); }
      var m = Number(h && h.dimasukkan || 0), x = Number(h && h.tidak_diberi || 0);
      if (!(d >= 1 && d <= 31) || d !== Math.floor(d) || hariDilihat[d]) return ralatHari('Tarikh tidak sah atau berulang');
      hariDilihat[d] = true;
      if (!(m >= 0 && m <= 10000) || m !== Math.floor(m) || !(x >= 0) || x !== Math.floor(x)) return ralatHari('Angka mesti nombor bulat 0 atau lebih');
      if (x > m) return ralatHari('Tidak diberi melebihi dimasukkan');
      if (!m) return;
      var tarikh = tarikhImport_(awalan + '-' + (d < 10 ? '0' : '') + d);
      if (!tarikh) return ralatHari('Tarikh tidak wujud dalam bulan ini');
      if (tarikh > hariIni) return ralatHari('Tarikh akan datang');
      var teks = String(h.alasan_teks === 0 || !h.alasan_teks ? '' : h.alasan_teks).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300);
      sendiri.push({ tarikh: tarikh, dimasukkan: m, tidak_diberi: x, alasan_teks: teks === '0' ? '' : teks });
      jumlah += m; tidak += x;
    });
    var sebab = adaPesakit[awalan] ? 'Sudah ada rekod pesakit' : adaLama[awalan] ? 'Sudah diimport' : !sendiri.length ? 'Tiada data' : '';
    laporanBulan.push({ bulan: bulan, dimasukkan: jumlah, tidak_diberi: tidak, diimport: !sebab, sebab: sebab });
    if (!sebab) baris = baris.concat(sendiri);
  });

  var laporan = { wad_kod: wad.kod, tahun: tahun, bulan: laporanBulan, masalah: masalah, hari: baris.length, disimpan: 0 };
  if (payload.sahkan !== true) return laporan;
  if (masalah.length) throw ralat_('IMPORT_BERMASALAH', masalah.length + ' masalah. Tiada data diimport.', 'bulan', masalah);
  if (!baris.length) throw ralat_('VALIDASI', 'Tiada bulan baharu untuk diimport', 'bulan');

  var n = 0;
  lama.forEach(function (k) { var m = /^K-(\d+)$/.exec(k.kiraan_id); if (m) n = Math.max(n, Number(m[1])); });
  var kini = new Date().toISOString();
  var fail = namaFail_(payload.nama_fail);
  tambahBanyakBaris_(dapatkanSpreadsheet_().getSheetByName('KiraanLama'), 'KiraanLama', baris.map(function (r, i) {
    var id = String(n + i + 1);
    while (id.length < 6) id = '0' + id;
    return ['K-' + id, wad.kod, r.tarikh, r.dimasukkan, r.tidak_diberi, r.alasan_teks, fail, kini, ctx.pengguna.email];
  }));
  var bil = laporanBulan.filter(function (b) { return b.diimport; }).length;
  auditTulis_(ctx.pengguna.email, 'IMPORT', 'KiraanLama', '', baris.length + ' hari diimport, ' + bil + ' bulan, wad ' + wad.kod + ' ' + tahun + ' (fail ' + fail + ')');
  laporan.disimpan = baris.length;
  return laporan;
}

// ============================================================================
// 8H. AUDIT DAN BACKUP (F-11, F-13, S-11). Admin sahaja.
// ============================================================================

var SAIZ_HALAMAN_AUDIT = 25;
var AWALAN_BACKUP = 'Backup ';

function aksiAuditList_(payload) {
  var sheet = dapatkanSpreadsheet_().getSheetByName('AuditLog');
  var semua = bacaBarisMentah_(sheet, SKEMA.AuditLog.length).map(function (r) {
    return { masa: teksMasa_(r[1]), email: String(r[2]), tindakan: String(r[3]), entiti: String(r[4]), entiti_id: String(r[5]), ringkasan: String(r[6]) };
  });
  var dari = /^\d{4}-\d{2}-\d{2}$/.test(payload.dari || '') ? payload.dari : '';
  var hingga = /^\d{4}-\d{2}-\d{2}$/.test(payload.hingga || '') ? payload.hingga : '';
  var emel = typeof payload.email === 'string' ? payload.email : '';
  var tindakan = typeof payload.tindakan === 'string' ? payload.tindakan : '';
  var tapis = semua.filter(function (a) {
    var hariMy = a.masa ? new Date(new Date(a.masa).getTime() + 8 * 3600000).toISOString().slice(0, 10) : '';
    return (!dari || hariMy >= dari) && (!hingga || hariMy <= hingga) && (!emel || a.email === emel) && (!tindakan || a.tindakan === tindakan);
  }).reverse(); // ditambah mengikut masa, jadi terbaharu dahulu
  var jumlahHalaman = Math.max(1, Math.ceil(tapis.length / SAIZ_HALAMAN_AUDIT));
  var halaman = Math.min(Math.max(1, Math.floor(Number(payload.halaman) || 1)), jumlahHalaman);
  function unik(k) {
    var s = {};
    semua.forEach(function (a) { if (a[k]) s[a[k]] = true; });
    return Object.keys(s).sort();
  }
  return {
    log: tapis.slice((halaman - 1) * SAIZ_HALAMAN_AUDIT, halaman * SAIZ_HALAMAN_AUDIT),
    jumlah: tapis.length, halaman: halaman, jumlah_halaman: jumlahHalaman,
    emel_ada: unik('email'), tindakan_ada: unik('tindakan')
  };
}

function tulisTetapan_(kunci, nilai) {
  var sheet = dapatkanSpreadsheet_().getSheetByName('Tetapan');
  var baris = bacaBarisMentah_(sheet, 2);
  for (var i = 0; i < baris.length; i++) {
    if (String(baris[i][0]) === kunci) {
      sheet.getRange(i + 2, 2).setNumberFormat('@').setValue(sel_(nilai));
      _tetapanCache = null;
      return;
    }
  }
  tambahBaris_(sheet, 'Tetapan', [kunci, nilai]);
  _tetapanCache = null;
}

/** Salin Sheet ke folder backup dan kekalkan `backup_simpan` salinan terbaharu (yang lain ke Trash). */
function buatBackup_(emel, jenis) {
  return dalamKunci_(function () {
    _tetapanCache = null;
    var ss = dapatkanSpreadsheet_();
    var folder;
    var id = String(tetapan_().backup_folder_id || '').trim();
    if (!id) throw ralat_('BACKUP_GAGAL', 'Folder backup belum dicipta. Run setupSystem dalam Apps Script.');
    try { folder = DriveApp.getFolderById(id); } catch (e) {
      throw ralat_('BACKUP_GAGAL', 'Folder backup tidak dijumpai. Run setupSystem semula.');
    }
    var kini = new Date();
    var nama = AWALAN_BACKUP + new Date(kini.getTime() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '');
    DriveApp.getFileById(ss.getId()).makeCopy(nama, folder);

    var salinan = [];
    var iter = folder.getFiles();
    while (iter.hasNext()) {
      var f = iter.next();
      if (f.getName().indexOf(AWALAN_BACKUP) === 0) salinan.push(f);
    }
    salinan.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; }); // nama mengandungi tarikh dan masa
    var simpan = tetapanNombor_('backup_simpan', 8);
    salinan.slice(simpan).forEach(function (f) { f.setTrashed(true); });

    tulisTetapan_('backup_terakhir', kini.toISOString());
    var kekal = Math.min(salinan.length, simpan);
    auditTulis_(emel, 'BACKUP', 'Sheet', '', jenis + ': ' + nama + ' (' + kekal + ' salinan disimpan)');
    return { terakhir: kini.toISOString(), nama: nama, bil_salinan: kekal, simpan: simpan };
  });
}

function aksiBackupStatus_() {
  var t = tetapan_();
  return { terakhir: t.backup_terakhir || '', simpan: tetapanNombor_('backup_simpan', 8) };
}

function aksiBackupSekarang_(payload, ctx) {
  return buatBackup_(ctx.pengguna.email, 'manual');
}

// ============================================================================
// 9. ROUTER (TRD seksyen 4): satu endpoint POST {action, token, payload} -> {ok, data|error}
// ============================================================================

var SEMUA_ROLE = ['ADMIN', 'PEMERHATI'];

/** Jadual kebenaran. roles = undefined bermakna tiada token diperlukan (login, logout). Mengikut BSD seksyen 4. */
var ACTIONS = {
  'login': { handler: aksiLogin_ },
  'logout': { handler: aksiLogout_ },
  'me': { roles: SEMUA_ROLE, handler: aksiMe_ },
  'pengguna.list': { roles: ['ADMIN'], handler: aksiPenggunaList_ },
  'pengguna.create': { roles: ['ADMIN'], tulis: true, handler: aksiPenggunaCreate_ },
  'pengguna.update': { roles: ['ADMIN'], tulis: true, handler: aksiPenggunaUpdate_ },
  'wad.list': { roles: ['ADMIN'], handler: aksiWadList_ },
  'wad.update': { roles: ['ADMIN'], tulis: true, handler: aksiWadUpdate_ },
  'wad.susun': { roles: ['ADMIN'], tulis: true, handler: aksiWadSusun_ },
  'hospital.update': { roles: ['ADMIN'], tulis: true, handler: aksiHospitalUpdate_ },
  'alasan.list': { roles: ['ADMIN'], handler: aksiAlasanList_ },
  'alasan.create': { roles: ['ADMIN'], tulis: true, handler: aksiAlasanCreate_ },
  'alasan.update': { roles: ['ADMIN'], tulis: true, handler: aksiAlasanUpdate_ },
  'alasan.susun': { roles: ['ADMIN'], tulis: true, handler: aksiAlasanSusun_ },
  'pesakit.pilihan': { roles: ['ADMIN'], handler: aksiPesakitPilihan_ },
  'pesakit.list': { roles: ['ADMIN'], handler: aksiPesakitList_ },
  'pesakit.create': { roles: ['ADMIN'], tulis: true, handler: aksiPesakitCreate_ },
  'pesakit.createBatch': { roles: ['ADMIN'], tulis: true, handler: aksiPesakitCreateBatch_ },
  'pesakit.update': { roles: ['ADMIN'], tulis: true, handler: aksiPesakitUpdate_ },
  'pesakit.delete': { roles: ['ADMIN'], tulis: true, handler: aksiPesakitDelete_ },
  'pesakit.tandaDiberi': { roles: ['ADMIN'], tulis: true, handler: aksiPesakitTandaDiberi_ },
  // Agregat sahaja (tiada nama/MRN): boleh dibaca Pemerhati. cache = disimpan 5 minit (BSD Pesakit).
  'borang.pilihan': { roles: SEMUA_ROLE, cache: true, handler: aksiBorangPilihan_ },
  'borangBulanan': { roles: SEMUA_ROLE, cache: true, handler: aksiBorangBulanan_ },
  'borangTahunan': { roles: SEMUA_ROLE, cache: true, handler: aksiBorangTahunan_ },
  'dashboard': { roles: SEMUA_ROLE, cache: true, handler: aksiDashboard_ },
  'import.pesakit': { roles: ['ADMIN'], tulis: true, handler: aksiImportPesakit_ },
  'import.kiraan': { roles: ['ADMIN'], tulis: true, handler: aksiImportKiraan_ },
  'audit.list': { roles: ['ADMIN'], handler: aksiAuditList_ },
  'backup.status': { roles: ['ADMIN'], handler: aksiBackupStatus_ },
  'backup.sekarang': { roles: ['ADMIN'], tulis: true, handler: aksiBackupSekarang_ }
};

// Cache agregat. Setiap tindakan tulis menukar "versi data", jadi angka tidak basi selepas Admin menyimpan.
// Suntingan terus dalam Sheet hanya kelihatan selepas cache tamat (5 minit).
var CACHE_AGREGAT_SAAT = 300;

function versiData_() {
  var cache = CacheService.getScriptCache();
  var v = cache.get('versi_data');
  if (!v) { v = Utilities.getUuid().slice(0, 8); cache.put('versi_data', v, HAD_CACHE_SAAT); }
  return v;
}

function denganCache_(action, payload, fn) {
  var cache = CacheService.getScriptCache();
  var kunci = 'r_' + versiData_() + '_' + sha256Hex_(action + JSON.stringify([payload.wad_kod, payload.tahun, payload.bulan]));
  var ada = cache.get(kunci);
  if (ada) return JSON.parse(ada);
  var data = fn();
  var teks = JSON.stringify(data);
  if (teks.length < 90000) cache.put(kunci, teks, CACHE_AGREGAT_SAAT); // had 100KB setiap kunci
  return data;
}

function laksana_(req) {
  _tetapanCache = null;
  _kunciDipegang = false;
  try {
    if (!req || typeof req !== 'object' || Array.isArray(req)) throw ralat_('PERMINTAAN_TAK_SAH', 'Permintaan tidak sah.');
    if (typeof req.action !== 'string' || !hasOwn_(ACTIONS, req.action)) throw ralat_('ACTION_TAK_DIKENALI', 'Tindakan tidak dikenali.');
    var def = ACTIONS[req.action];
    var payload = req.payload && typeof req.payload === 'object' && !Array.isArray(req.payload) ? req.payload : {};
    var ctx = { token: req.token, pengguna: null };
    // Auth DAHULU, di luar kunci: pemanggil tanpa kebenaran tak boleh berebut LockService.
    if (def.roles) ctx.pengguna = requireRole_(req.token, def.roles);
    var jalan = function () { return def.handler(payload, ctx); };
    var data;
    if (def.tulis) {
      data = dalamKunci_(jalan);
      CacheService.getScriptCache().remove('versi_data');
    } else {
      data = def.cache ? denganCache_(req.action, payload, jalan) : jalan();
    }
    return { ok: true, data: data };
  } catch (e) {
    if (e && e._api) {
      var ralat = { code: e.kod, message: e.mesej, field: e.medan };
      if (e.butiran) ralat.details = e.butiran; // ralat setiap medan / setiap baris
      return { ok: false, error: ralat };
    }
    try { console.error(String(e && e.stack ? e.stack : e)); } catch (x) { /* abaikan */ }
    return { ok: false, error: { code: 'RALAT_SERVER', message: 'Ralat tak dijangka pada server. Cuba lagi, dan hubungi Admin jika berterusan.', field: null } };
  } finally {
    _kunciDipegang = false;
  }
}

function keluarJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var isi = e && e.postData && e.postData.contents;
  if (typeof isi !== 'string' || isi.length > BADAN_MAKS) {
    return keluarJson_({ ok: false, error: { code: 'PERMINTAAN_TAK_SAH', message: 'Permintaan tidak sah.', field: null } });
  }
  var req;
  try { req = JSON.parse(isi); } catch (x) {
    return keluarJson_({ ok: false, error: { code: 'PERMINTAAN_TAK_SAH', message: 'Permintaan tidak sah.', field: null } });
  }
  return keluarJson_(laksana_(req));
}

/** GET dipanggil bila URL /exec dibuka di browser. Tiada data dipulangkan, hanya status. */
function doGet() {
  return keluarJson_({ ok: true, data: { sistem: 'e-Orientasi HMI', versi: VERSI } });
}
