'use strict';
/**
 * Tiruan (mock) perkhidmatan Google Apps Script supaya Code.gs boleh diuji di Node tanpa akaun Google.
 * Tiruan sengaja ketat: ia melempar ralat bila kod keluar sempadan sheet, mengunci dua kali, atau
 * menyimpan nilai >100KB dalam cache, dan ia meniru auto-parse tarikh / formula oleh Google Sheets
 * pada sel yang BUKAN Plain Text. Ini untuk menangkap kesilapan yang hanya muncul pada Sheet sebenar.
 *
 * Had: ini tiruan, bukan Google. Ujian pada Sheet sebenar (panduan deploy) tetap perlu.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const CODE_GS = path.join(__dirname, '..', 'apps-script', 'Code.gs');

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

/** Bina "ID token" palsu: header.payload.signature. Signature 'bad' = ditolak oleh tokeninfo tiruan. */
function buatIdToken(payload, sig) {
  return b64url({ alg: 'RS256', typ: 'JWT' }) + '.' + b64url(payload) + '.' + (sig || 'ok');
}

class MockRange {
  constructor(sheet, r, c, nr, nc) {
    if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error('Julat tidak sah: ' + [r, c, nr, nc]);
    if (r + nr - 1 > sheet.maxRows) throw new Error('Baris di luar sempadan sheet ' + sheet.name + ': ' + (r + nr - 1) + ' > ' + sheet.maxRows);
    if (c + nc - 1 > sheet.maxCols) throw new Error('Lajur di luar sempadan sheet ' + sheet.name + ': ' + (c + nc - 1) + ' > ' + sheet.maxCols);
    Object.assign(this, { sheet, r, c, nr, nc });
  }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = [];
      for (let j = 0; j < this.nc; j++) {
        const v = (this.sheet.data[this.r - 1 + i] || [])[this.c - 1 + j];
        row.push(v === undefined || v === null ? '' : v);
      }
      out.push(row);
    }
    return out;
  }
  getValue() { return this.getValues()[0][0]; }
  setValues(vals) {
    if (vals.length !== this.nr || vals.some((row) => row.length !== this.nc)) {
      throw new Error('Dimensi setValues tak sepadan dengan julat (' + this.nr + 'x' + this.nc + ')');
    }
    for (let i = 0; i < this.nr; i++) {
      const rr = this.r - 1 + i;
      if (!this.sheet.data[rr]) this.sheet.data[rr] = [];
      for (let j = 0; j < this.nc; j++) {
        this.sheet.data[rr][this.c - 1 + j] = this.sheet._parse(this.r + i, this.c + j, vals[i][j]);
      }
    }
    return this;
  }
  setValue(v) { return this.setValues([[v]].map((row) => row)); }
  setFontWeight() { if (this.r === 1) this.sheet.headerBold = true; return this; }
  getFormula() { const v = this.sheet.nilai ? this.getValue() : ''; return v && typeof v === 'object' && v.formulaDijalankan ? v.formulaDijalankan : ''; }
  setNumberFormat(fmt) {
    for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet.formats.set((this.r + i) + ',' + (this.c + j), fmt);
    return this;
  }
  setDataValidation(rule) { this.sheet.validations.push({ r: this.r, c: this.c, nr: this.nr, nc: this.nc, rule }); return this; }
}

class MockSheet {
  constructor(ss, name) {
    Object.assign(this, { ss, name, data: [], maxRows: 1000, maxCols: 26, formats: new Map(), validations: [], frozenRows: 0, headerBold: false });
  }
  _parse(r, c, v) {
    if (typeof v !== 'string') return v;
    // Disahkan pada Sheets sebenar (ujiSetup, 2026-12-14): teks bermula '=' jadi formula WALAUPUN sel Plain Text.
    // ' di depan memaksa teks dan tidak disimpan. ss.kekalApostrof meniru kemungkinan ia disimpan juga.
    if (v.startsWith("'")) return this.ss.kekalApostrof ? v : v.slice(1);
    if (v.startsWith('=') || v.startsWith('+')) return { formulaDijalankan: v };
    if (this.formats.get(r + ',' + c) !== '@' && /^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(v);
    return v;
  }
  getName() { return this.name; }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  getLastRow() {
    for (let i = this.data.length - 1; i >= 0; i--) if ((this.data[i] || []).some((v) => v !== '' && v !== undefined && v !== null)) return i + 1;
    return 0;
  }
  getLastColumn() {
    let m = 0;
    this.data.forEach((row) => (row || []).forEach((v, j) => { if (v !== '' && v !== undefined && v !== null) m = Math.max(m, j + 1); }));
    return m;
  }
  insertRowsAfter(pos, n) { this.maxRows += n; }
  deleteRow(r) {
    if (r < 1 || r > this.maxRows) throw new Error('deleteRow di luar sempadan: ' + r);
    if (r <= this.frozenRows) throw new Error('Kod cuba memadam baris header yang dibekukan');
    this.data.splice(r - 1, 1);
    // format sel di bawah baris dipadam turut naik satu baris, seperti Sheets
    const baru = new Map();
    for (const [k, v] of this.formats) {
      const [br, bc] = k.split(',').map(Number);
      if (br < r) baru.set(k, v);
      else if (br > r) baru.set((br - 1) + ',' + bc, v);
    }
    this.formats = baru;
    this.maxRows -= 1;
  }
  insertColumnsAfter(pos, n) { this.maxCols += n; }
  setFrozenRows(n) { this.frozenRows = n; }
  getRange(r, c, nr, nc) { return new MockRange(this, r, c, nr || 1, nc || 1); }
  getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  // pembantu ujian
  formatSel(r, c) { return this.formats.get(r + ',' + c); }
  validasiSel(r, c) {
    const v = this.validations.filter((x) => r >= x.r && r < x.r + x.nr && c >= x.c && c < x.c + x.nc);
    return v.length ? v[v.length - 1].rule : null;
  }
  nilai(r, c) { return ((this.data[r - 1] || [])[c - 1]); }
  jadual() { // semua baris sebagai array nilai
    return this.getLastRow() ? this.getRange(1, 1, this.getLastRow(), Math.max(this.getLastColumn(), 1)).getValues() : [];
  }
}

class MockSpreadsheet {
  constructor(namaTabLalai) {
    this.sheets = [];
    this.insertSheet(namaTabLalai || 'Sheet1');
  }
  getId() { return 'SHEET_1'; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  getSheets() { return this.sheets.slice(); }
  insertSheet(n) {
    if (this.getSheetByName(n)) throw new Error('Sheet sudah wujud: ' + n);
    const s = new MockSheet(this, n);
    this.sheets.push(s);
    return s;
  }
  deleteSheet(s) {
    if (this.sheets.length <= 1) throw new Error('Tak boleh padam sheet terakhir');
    this.sheets = this.sheets.filter((x) => x !== s);
  }
}

function binaGlobal(opsi) {
  const o = Object.assign({ email: 'admin.ikn@moh.gov.my', tabLalai: 'Sheet1', mula: Date.UTC(2026, 11, 9, 2, 0, 0) }, opsi || {});
  const ctx = {
    now: o.mula,
    logs: [],
    emelPemilik: o.email,
    kunciDipegang: false,
    kunciGagal: false,
    fetchBil: 0,
    fetchHandler: null,
    maju(ms) { this.now += ms; },
  };
  const ss = new MockSpreadsheet(o.tabLalai);
  const folders = [];
  const triggers = [];
  const cache = new Map();

  class FakeDate extends Date {
    constructor(...a) { if (a.length === 0) super(ctx.now); else super(...a); }
    static now() { return ctx.now; }
  }

  const sandbox = {
    Date: FakeDate,
    console: { log() {}, warn() {}, error() {} },
    Logger: { log(m) { ctx.logs.push(String(m)); } },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      flush() {},
      newDataValidation() {
        const b = { rule: {} };
        b.requireValueInList = (list, dd) => { b.rule.list = list.slice(); b.rule.dropdown = dd; return b; };
        b.setAllowInvalid = (x) => { b.rule.allowInvalid = x; return b; };
        b.build = () => b.rule;
        return b;
      },
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => ctx.emelPemilik }),
      getEffectiveUser: () => ({ getEmail: () => ctx.emelPemilik }),
    },
    DriveApp: {
      getFoldersByName(n) {
        const f = folders.filter((x) => x.name === n);
        let i = 0;
        return { hasNext: () => i < f.length, next: () => f[i++] };
      },
      createFolder(n) {
        const f = { name: n, id: 'FOLDER_' + (folders.length + 1), fail: [], getId() { return this.id; }, getName() { return this.name; },
          getFiles() { const a = this.fail.filter((x) => !x.dibuang); let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; } };
        folders.push(f); return f;
      },
      getFileById(id) {
        if (id !== 'SHEET_1') throw new Error('Fail tak jumpa');
        return { makeCopy(nama, folder) {
          if (ctx.salinGagal) throw new Error('Drive penuh');
          const salin = { nama, dibuang: false, getName() { return this.nama; }, setTrashed(b) { this.dibuang = b; } };
          folder.fail.push(salin); return salin;
        } };
      },
      getFolderById(id) { const f = folders.find((x) => x.id === id); if (!f) throw new Error('Folder tak jumpa'); return f; },
    },
    ScriptApp: {
      WeekDay: { SUNDAY: 'SUNDAY', MONDAY: 'MONDAY' },
      getProjectTriggers: () => triggers.slice(),
      newTrigger(fn) {
        const t = { fn, jenis: null, hari: null, jam: null, getHandlerFunction() { return this.fn; } };
        const b3 = { create() { triggers.push(t); return t; } };
        const b2 = { atHour(h) { t.jam = h; return b3; } };
        const b1 = { onWeekDay(d) { t.hari = d; return b2; } };
        return { timeBased() { t.jenis = 'time'; return b1; } };
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      getUuid: () => crypto.randomUUID(),
      computeDigest(alg, s) {
        if (alg !== 'SHA_256') throw new Error('algoritma tak disokong dalam tiruan');
        return Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b));
      },
    },
    CacheService: {
      getScriptCache: () => ({
        get(k) { const e = cache.get(k); if (!e) return null; if (e.tamat <= ctx.now) { cache.delete(k); return null; } return e.v; },
        put(k, v, ttl) {
          ttl = ttl === undefined ? 600 : ttl;
          if (typeof v !== 'string') throw new Error('CacheService hanya terima string');
          if (v.length > 100 * 1024) throw new Error('Nilai cache >100KB');
          if (ttl > 21600) throw new Error('TTL cache >21600 saat');
          if (ttl < 1) throw new Error('TTL cache mesti >=1 saat');
          cache.set(k, { v, tamat: ctx.now + ttl * 1000 });
        },
        remove(k) { cache.delete(k); },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock() {
          if (ctx.kunciGagal) throw new Error('Tak dapat kunci');
          if (ctx.kunciDipegang) throw new Error('KUNCI BERSARANG: waitLock dipanggil semasa kunci sudah dipegang');
          ctx.kunciDipegang = true;
        },
        releaseLock() { ctx.kunciDipegang = false; },
      }),
    },
    UrlFetchApp: {
      fetch(url, opts) {
        ctx.fetchBil++;
        const r = ctx.fetchHandler ? ctx.fetchHandler(url, opts) : { code: 500, body: '{}' };
        return { getResponseCode: () => r.code, getContentText: () => r.body };
      },
    },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput(s) { return { isi: s, mime: null, setMimeType(m) { this.mime = m; return this; }, getContent() { return this.isi; } }; },
    },
  };

  // Tokeninfo tiruan: meniru https://oauth2.googleapis.com/tokeninfo
  ctx.fetchHandler = (url) => {
    const m = /^https:\/\/oauth2\.googleapis\.com\/tokeninfo\?id_token=(.+)$/.exec(url);
    if (!m) return { code: 404, body: '{}' };
    const parts = decodeURIComponent(m[1]).split('.');
    if (parts.length !== 3 || parts[2] !== 'ok') return { code: 400, body: JSON.stringify({ error: 'invalid_token' }) };
    try {
      const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      // tokeninfo sebenar pulangkan exp sebagai string saat, email_verified sebagai string "true"
      return { code: 200, body: JSON.stringify(Object.assign({}, p, { exp: String(p.exp), email_verified: String(p.email_verified) })) };
    } catch (e) { return { code: 400, body: '{}' }; }
  };

  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(CODE_GS, 'utf8'), sandbox, { filename: 'Code.gs' });

  return { g: sandbox, ss, ctx, folders, triggers, cache };
}

module.exports = { binaGlobal, buatIdToken, CODE_GS };
