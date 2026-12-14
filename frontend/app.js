'use strict';
/* e-Orientasi HMI - frontend (FASA 3: S-01, S-05 Senarai Pesakit, S-06 Entri Pantas, S-08, S-09, S-10, S-12).
   Peraturan keselamatan (TRD seksyen 6): semua data pengguna dipapar dengan textContent / createTextNode,
   tiada innerHTML. Role hanya menyorok menu; server yang menolak sebenarnya. */
(function () {
  var CFG = window.APP_CONFIG || {};
  var NS = 'http://www.w3.org/2000/svg';
  var KUNCI_TOKEN = 'hmi_token';

  // draf: diisi oleh Entri Pantas supaya rekod belum disimpan tidak hilang tanpa amaran (dalam memori sahaja).
  var state = { token: null, pengguna: null, idleMinit: 30, idleTimer: null, gisSedia: false, apiAkhir: 0, draf: null };

  // ------------------------------------------------------------------ DOM pembantu
  function h(tag, attrs) {
    var el = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v === null || v === undefined) return;
      if (k === 'class') el.className = v;
      else if (k === 'teks') el.textContent = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    function tambah(c) {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) { c.forEach(tambah); return; }
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    for (var i = 2; i < arguments.length; i++) tambah(arguments[i]);
    return el;
  }

  function ikon(nama, kelas) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'ikon' + (kelas ? ' ' + kelas : ''));
    s.setAttribute('aria-hidden', 'true');
    var u = document.createElementNS(NS, 'use');
    u.setAttribute('href', 'lib/icons/sprite.svg#' + nama);
    s.appendChild(u);
    return s;
  }

  function toast(mesej, jenis, butang) {
    var w = document.getElementById('toast-wadah');
    var t = h('div', { class: 'toast ' + (jenis === 'ralat' ? 'toast-ralat' : 'toast-ok') }, h('span', { teks: mesej }));
    if (butang) t.appendChild(h('button', { type: 'button', class: 'btn btn-kecil', teks: butang.label, onclick: function () { t.remove(); butang.fn(); } }));
    w.appendChild(t);
    setTimeout(function () { t.remove(); }, butang ? 10000 : 5000);
  }

  function fmtMasa(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function simpanToken(t) {
    try { if (t) sessionStorage.setItem(KUNCI_TOKEN, t); else sessionStorage.removeItem(KUNCI_TOKEN); } catch (e) { /* sessionStorage disekat */ }
  }
  function bacaToken() {
    try { return sessionStorage.getItem(KUNCI_TOKEN); } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ API
  function resetIdle() {
    clearTimeout(state.idleTimer);
    if (!state.token) return;
    state.idleTimer = setTimeout(function () { tamatSesi('Sesi tamat kerana tiada aktiviti.'); }, state.idleMinit * 60000);
  }

  /** Panggil API. Resolve dengan data; reject dengan {kod, mesej, medan, butiran}. */
  function api(action, payload) {
    if (!CFG.API_URL) return Promise.reject({ kod: 'KONFIG', mesej: 'API_URL belum diisi dalam config.js.' });
    return fetch(CFG.API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // elak preflight CORS Apps Script
      body: JSON.stringify({ action: action, token: state.token, payload: payload || {} })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok) { state.apiAkhir = Date.now(); resetIdle(); return j.data; }
      var e = (j && j.error) || {};
      throw { kod: e.code || 'RALAT_SERVER', mesej: e.message || 'Ralat tak dijangka.', medan: e.field || null, butiran: e.details || null };
    }, function () {
      throw { kod: 'RANGKAIAN', mesej: 'Tak dapat hubungi server, cuba lagi.' };
    });
  }

  /** Urus ralat sejagat. Pulang true jika sudah diuruskan (skrin ditukar atau toast ditunjuk). */
  function urusRalatUmum(e, cubaSemula) {
    if (!e) return false;
    if (e.kod === 'SESI_TAMAT') { tamatSesi('Sesi tamat, sila log masuk semula.'); return true; }
    if (e.kod === 'TIADA_KEBENARAN') { paparAkses('tiada_kebenaran'); return true; }
    if (e.kod === 'RANGKAIAN') {
      toast(e.mesej, 'ralat', cubaSemula ? { label: 'Cuba semula', fn: cubaSemula } : null);
      return true;
    }
    return false;
  }

  function tamatSesi(mesej) {
    clearTimeout(state.idleTimer);
    state.token = null; state.pengguna = null; state.draf = null;
    simpanToken(null);
    paparAkses('sesi_tamat', mesej);
  }

  function logKeluar() {
    if (state.draf && state.draf.ada() && !window.confirm('Ada rekod yang belum disimpan. Log keluar juga?')) return;
    state.draf = null;
    var selesai = function () {
      clearTimeout(state.idleTimer);
      state.token = null; state.pengguna = null;
      simpanToken(null);
      try { window.google.accounts.id.disableAutoSelect(); } catch (e) { /* GIS tak dimuat: tiada apa untuk dimatikan */ }
      location.hash = '';
      paparLogMasuk('Anda telah log keluar.');
    };
    api('logout').then(selesai, selesai);
  }

  // ------------------------------------------------------------------ Google Identity Services
  function tungguGoogle(ms) {
    return new Promise(function (ok, gagal) {
      var mula = Date.now();
      (function cek() {
        if (window.google && window.google.accounts && window.google.accounts.id) return ok();
        if (Date.now() - mula > ms) return gagal(new Error('GIS tamat masa'));
        setTimeout(cek, 100);
      })();
    });
  }

  function mulaGoogle(wadah) {
    if (!CFG.GOOGLE_CLIENT_ID) {
      wadah.appendChild(h('p', { class: 'muted', teks: 'Sistem belum disambung (Client ID kosong dalam config.js).' }));
      return;
    }
    tungguGoogle(10000).then(function () {
      if (!state.gisSedia) {
        window.google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, callback: selepasGoogle, auto_select: false, cancel_on_tap_outside: true });
        state.gisSedia = true;
      }
      window.google.accounts.id.renderButton(wadah, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular', locale: 'ms' });
    }).catch(function () {
      wadah.appendChild(h('p', { class: 'muted', teks: 'Tak dapat memuatkan Log Masuk Google. Semak sambungan internet atau tapisan rangkaian hospital.' }));
    });
  }

  function selepasGoogle(resp) {
    if (!resp || !resp.credential) return;
    paparMenunggu('Mengesahkan akaun...');
    api('login', { idToken: resp.credential }).then(function (d) {
      state.token = d.token;
      state.pengguna = d.pengguna;
      state.idleMinit = d.idle_minit || 30;
      simpanToken(d.token);
      resetIdle();
      location.hash = '#/dashboard'; // log masuk baharu sentiasa mendarat di Dashboard (AFD seksyen 1)
      paparAplikasi();
    }).catch(function (e) {
      if (e.kod === 'LOGIN_DITOLAK') return paparAkses('ditolak', e.mesej);
      if (e.kod === 'TERLALU_BANYAK_PERCUBAAN') return paparAkses('sekat', e.mesej);
      paparLogMasuk(null, e.mesej);
    });
  }

  // ------------------------------------------------------------------ Skrin: S-01 Log Masuk, S-12 Akses Ditolak
  function kadTengah(jenis, ikonNama, tajuk, kandungan) {
    return h('main', { class: 'skrin-tengah' },
      h('div', { class: 'kad-log-masuk ' + (jenis || '') },
        ikon(ikonNama, 'ikon-besar'),
        h('div', { class: 'jenama', teks: 'e-Orientasi HMI' }),
        h('h1', { teks: tajuk }),
        kandungan));
  }

  function paparMenunggu(mesej) {
    document.getElementById('app').replaceChildren(kadTengah('', 'clock', 'Sila tunggu', h('p', { class: 'muted', role: 'status', teks: mesej })));
  }

  /** S-01 */
  function paparLogMasuk(maklumat, ralat) {
    var wadah = h('div', { class: 'butang-google', id: 'butang-google' });
    var kandungan = h('div', null,
      h('p', { class: 'muted', teks: 'Log masuk dengan akaun Google kerajaan yang didaftarkan oleh Admin.' }),
      maklumat ? h('p', { class: 'badge badge-teal', role: 'status', teks: maklumat }) : null,
      ralat ? h('div', { class: 'banner banner-ralat', role: 'alert' }, ikon('triangle-alert'), h('span', { teks: ralat })) : null,
      wadah);
    document.getElementById('app').replaceChildren(kadTengah('', 'hospital', 'Institut Kanser Negara', kandungan));
    mulaGoogle(wadah);
  }

  /** S-12: jenis = ditolak | sekat | tiada_kebenaran | sesi_tamat */
  function paparAkses(jenis, mesej) {
    var teks = {
      ditolak: ['Akses Ditolak', 'bahaya', 'shield-alert', mesej || 'Akaun ini tidak didaftarkan atau telah dinyahaktifkan. Hubungi Admin.'],
      sekat: ['Terlalu Banyak Percubaan', 'amaran', 'clock', mesej || 'Terlalu banyak percubaan gagal. Cuba lagi selepas 15 minit.'],
      tiada_kebenaran: ['Akses Ditolak', 'bahaya', 'shield-alert', 'Akaun ini tiada kebenaran untuk halaman tersebut.'],
      sesi_tamat: ['Sesi Tamat', 'amaran', 'clock', mesej || 'Sesi tamat, sila log masuk semula.']
    }[jenis];
    var masihMasuk = jenis === 'tiada_kebenaran' && state.pengguna;
    var butang = masihMasuk
      ? h('button', { type: 'button', class: 'btn', teks: 'Kembali ke Dashboard', onclick: function () { location.hash = '#/dashboard'; paparAplikasi(); } })
      : h('button', { type: 'button', class: 'btn', teks: 'Log masuk semula', onclick: function () { location.hash = ''; paparLogMasuk(); } });
    document.getElementById('app').replaceChildren(
      kadTengah(teks[1], teks[2], teks[0], h('div', null, h('p', { role: 'alert', teks: teks[3] }), h('p', null, butang))));
    butang.focus();
  }

  // ------------------------------------------------------------------ Menu (AFD seksyen 5)
  var SEMUA = ['ADMIN', 'PEMERHATI'];
  var ADMIN = ['ADMIN'];
  var MENU = [
    { id: 'dashboard', label: 'Dashboard', ikon: 'layout-dashboard', roles: SEMUA, skrin: 'S-02', fasa: 6 },
    { id: 'borang-bulanan', label: 'Borang Bulanan', ikon: 'calendar-days', roles: SEMUA, skrin: 'S-03', fasa: 4 },
    { id: 'borang-tahunan', label: 'Borang Tahunan', ikon: 'calendar-range', roles: SEMUA, skrin: 'S-04', fasa: 4 },
    { kumpulan: 'Data pesakit', roles: ADMIN },
    { id: 'pesakit', label: 'Senarai Pesakit', ikon: 'list', roles: ADMIN, skrin: 'S-05', fasa: 3, paparan: paparPesakit },
    { id: 'entri-pantas', label: 'Entri Pantas', ikon: 'zap', roles: ADMIN, skrin: 'S-06', fasa: 3, paparan: paparEntriPantas },
    { id: 'import', label: 'Import Data', ikon: 'upload', roles: ADMIN, skrin: 'S-07', fasa: 5 },
    { kumpulan: 'Tetapan', roles: ADMIN },
    { id: 'tetapan-wad', label: 'Tetapan Wad', ikon: 'building-2', roles: ADMIN, skrin: 'S-08', fasa: 2, paparan: paparTetapanWad },
    { id: 'tetapan-alasan', label: 'Tetapan Alasan', ikon: 'list-checks', roles: ADMIN, skrin: 'S-09', fasa: 2, paparan: paparTetapanAlasan },
    { id: 'pengguna', label: 'Pengguna', ikon: 'users', roles: ADMIN, skrin: 'S-10', fasa: 1, paparan: paparPengguna },
    { id: 'audit', label: 'Audit dan Backup', ikon: 'history', roles: ADMIN, skrin: 'S-11', fasa: 7 }
  ];

  function menuUntuk(role) { return MENU.filter(function (m) { return m.roles.indexOf(role) >= 0; }); }
  function cariMenu(id) { for (var i = 0; i < MENU.length; i++) { if (MENU[i].id === id) return MENU[i]; } return null; }
  function idSemasa() { var m = /^#\/([\w-]+)/.exec(location.hash); return m ? m[1] : 'dashboard'; }

  // ------------------------------------------------------------------ Susun atur aplikasi
  function paparAplikasi() {
    var role = state.pengguna.role;
    var sidebar = h('aside', { class: 'sidebar', id: 'sidebar' });
    var senarai = h('ul', { class: 'menu' });
    menuUntuk(role).forEach(function (m) {
      if (m.kumpulan) { senarai.appendChild(h('li', { class: 'menu-kumpulan', 'aria-hidden': 'true', teks: m.kumpulan })); return; }
      senarai.appendChild(h('li', null,
        h('a', { href: '#/' + m.id, 'data-menu': m.id }, ikon(m.ikon), h('span', { teks: m.label }))));
    });
    sidebar.appendChild(h('div', { class: 'sidebar-kepala' },
      h('div', { class: 'nama', teks: 'e-Orientasi HMI' }),
      h('div', { class: 'kecil', teks: 'Institut Kanser Negara' })));
    sidebar.appendChild(h('nav', { 'aria-label': 'Menu utama' }, senarai));
    sidebar.appendChild(h('div', { class: 'sidebar-kaki' },
      h('div', { class: 'pengguna-semasa' },
        h('div', { class: 'nama', id: 'nama-pengguna', teks: state.pengguna.nama }),
        h('div', { class: 'kecil muted', id: 'emel-pengguna', teks: state.pengguna.email }),
        h('span', { class: 'badge badge-teal', teks: role === 'ADMIN' ? 'Admin' : 'Pemerhati' })),
      h('button', { type: 'button', class: 'btn btn-sekunder btn-kecil', id: 'btn-log-keluar', onclick: logKeluar }, ikon('log-out'), h('span', { teks: 'Log keluar' }))));

    var btnMenu = h('button', { type: 'button', class: 'btn', id: 'btn-hamburger', 'aria-label': 'Buka menu', 'aria-expanded': 'false', 'aria-controls': 'sidebar',
      onclick: function () {
        var buka = sidebar.classList.toggle('buka');
        btnMenu.setAttribute('aria-expanded', buka ? 'true' : 'false');
      } }, ikon('menu'));
    var barAtas = h('header', { class: 'bar-atas' }, btnMenu, h('span', { class: 'tajuk', teks: 'e-Orientasi HMI' }));
    var kandungan = h('main', { class: 'kandungan', id: 'kandungan', tabindex: '-1' }, h('div', { class: 'kandungan-dalam', id: 'kandungan-dalam' }));

    document.getElementById('app').replaceChildren(h('div', null, barAtas, h('div', { class: 'susun-atur' }, sidebar, kandungan)));
    paparHalaman();
  }

  function tandaMenuAktif(id) {
    document.querySelectorAll('.menu a').forEach(function (a) {
      if (a.getAttribute('data-menu') === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var sb = document.getElementById('sidebar');
    if (sb) sb.classList.remove('buka');
    var hb = document.getElementById('btn-hamburger');
    if (hb) hb.setAttribute('aria-expanded', 'false');
  }

  function paparHalaman() {
    if (!state.pengguna) return; // belum/tidak lagi log masuk: skrin S-01 atau S-12 sedia dipaparkan
    var id = idSemasa();
    var m = cariMenu(id);
    if (!m) { location.hash = '#/dashboard'; return; }
    if (m.roles.indexOf(state.pengguna.role) < 0) return paparAkses('tiada_kebenaran');
    if (!document.getElementById('kandungan-dalam')) return paparAplikasi();
    tandaMenuAktif(id);
    var dalam = document.getElementById('kandungan-dalam');
    document.title = m.label + ' | e-Orientasi HMI';
    state.draf = null; // skrin baharu dilukis: draf lama (jika ada) sudah tiada
    if (m.paparan) m.paparan(dalam);
    else paparBelumDibina(dalam, m);
    var k = document.getElementById('kandungan');
    if (k) k.focus({ preventScroll: true });
  }

  function paparBelumDibina(dalam, m) {
    var isi = [
      h('div', { class: 'kepala-halaman' }, h('div', null, h('h1', { teks: m.label }), h('p', { class: 'muted', teks: 'Skrin ' + m.skrin }))),
      h('div', { class: 'kad kad-kosong' }, ikon('clock'), h('p', { teks: 'Skrin ini dibina dalam Fasa ' + m.fasa + '.' }))
    ];
    if (m.id === 'dashboard') {
      isi.splice(1, 0, h('div', { class: 'kad' },
        h('h2', { teks: 'Selamat datang, ' + state.pengguna.nama }),
        h('p', { class: 'muted', teks: state.pengguna.role === 'ADMIN'
          ? 'Anda log masuk sebagai Admin. Menu di sebelah kiri menunjukkan semua bahagian sistem.'
          : 'Anda log masuk sebagai Pemerhati. Anda boleh melihat Dashboard dan borang (angka sahaja, tanpa nama atau MRN pesakit).' })));
    }
    dalam.replaceChildren.apply(dalam, isi);
  }

  // ------------------------------------------------------------------ Modal (fokus terkunci, Esc tutup)
  function modal(tajukTeks, bina) {
    var pembuka = document.activeElement;
    var latar = h('div', { class: 'modal-latar' });
    var kotak = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-tajuk' });
    kotak.appendChild(h('h2', { id: 'modal-tajuk', teks: tajukTeks }));
    function fokusBoleh() { return kotak.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])'); }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); tutup(); return; }
      if (e.key !== 'Tab') return;
      var f = fokusBoleh();
      if (!f.length) return;
      var a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
    function tutup() {
      document.removeEventListener('keydown', onKey);
      latar.remove();
      if (pembuka && pembuka.focus && document.contains(pembuka)) pembuka.focus();
    }
    var kawalan = { tutup: tutup };
    kotak.appendChild(bina(kawalan));
    latar.appendChild(kotak);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(latar);
    var f = fokusBoleh();
    if (f.length) f[0].focus();
    return kawalan;
  }

  /** Medan borang dengan label, ralat dan bantuan. Pulang {el, input, ralat(mesej)}. */
  function medan(id, label, opsi) {
    opsi = opsi || {};
    var input = opsi.pilihan
      ? h('select', { id: id, name: id }, opsi.pilihan.map(function (p) { return h('option', { value: p[0], teks: p[1] }); }))
      : h('input', { id: id, name: id, type: opsi.jenis || 'text', autocomplete: 'off', maxlength: opsi.maks || false, readonly: opsi.baca || false });
    if (opsi.nilai !== undefined) input.value = opsi.nilai;
    var el = h('div', { class: 'medan' },
      h('label', { for: id }, label, opsi.wajib ? h('span', { class: 'wajib', 'aria-hidden': 'true', teks: ' *' }) : null),
      input);
    if (opsi.bantuan) el.appendChild(h('div', { class: 'bantuan', id: id + '-bantuan', teks: opsi.bantuan }));
    function ralat(mesej) {
      var lama = el.querySelector('.mesej-ralat');
      if (lama) lama.remove();
      el.classList.toggle('ralat', !!mesej);
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      if (mesej) {
        el.appendChild(h('div', { class: 'mesej-ralat', id: id + '-ralat', teks: mesej }));
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', id + '-ralat');
      }
    }
    return { el: el, input: input, ralat: ralat };
  }

  // ------------------------------------------------------------------ S-10 Pengguna (F-02)
  function paparPengguna(dalam) {
    var badanJadual = h('tbody');
    var amaran = h('div');
    var bungkus = h('div', { class: 'bungkus-jadual' },
      h('table', { class: 'data', 'aria-label': 'Senarai pengguna' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col', teks: 'E-mel' }), h('th', { scope: 'col', teks: 'Nama' }), h('th', { scope: 'col', teks: 'Role' }),
          h('th', { scope: 'col', teks: 'Status' }), h('th', { scope: 'col', teks: 'Log masuk terakhir' }), h('th', { scope: 'col' }, h('span', { class: 'visually-hidden', teks: 'Tindakan' })))),
        badanJadual));
    var btnTambah = h('button', { type: 'button', class: 'btn', id: 'btn-tambah-pengguna', onclick: function () { borangTambah(muat); } }, ikon('plus'), h('span', { teks: 'Tambah Pengguna' }));
    dalam.replaceChildren(
      h('div', { class: 'kepala-halaman' },
        h('div', null, h('h1', { teks: 'Pengguna' }), h('p', { class: 'muted', teks: 'Daftar e-mel Google kerajaan, tetapkan role dan nyahaktif akaun.' })),
        btnTambah),
      amaran, bungkus);

    function skeleton() {
      badanJadual.replaceChildren(h('tr', null, h('td', { colspan: '6' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }))));
    }

    function muat() {
      skeleton();
      api('pengguna.list').then(function (d) {
        var senarai = d.pengguna;
        var adminAktif = senarai.filter(function (u) { return u.role === 'ADMIN' && u.aktif; }).length;
        amaran.replaceChildren();
        if (adminAktif < 2) {
          amaran.appendChild(h('div', { class: 'banner banner-amaran', role: 'status' }, ikon('triangle-alert'),
            h('span', { teks: 'Hanya ' + adminAktif + ' Admin aktif. Disyorkan sekurang-kurangnya dua supaya sistem tidak terkunci jika satu akaun hilang akses.' })));
        }
        if (!senarai.length) {
          badanJadual.replaceChildren(h('tr', null, h('td', { colspan: '6', class: 'muted', teks: 'Belum ada pengguna.' })));
          return;
        }
        badanJadual.replaceChildren.apply(badanJadual, senarai.map(function (u) {
          var saya = u.email === state.pengguna.email;
          return h('tr', { class: u.aktif ? false : 'bukan-aktif', 'data-email': u.email },
            h('td', { class: 'sel-e-mel' }, u.email, saya ? h('span', { class: 'muted', teks: ' (anda)' }) : null),
            h('td', { teks: u.nama }),
            h('td', null, h('span', { class: 'badge badge-teal', teks: u.role === 'ADMIN' ? 'Admin' : 'Pemerhati' })),
            h('td', null, h('span', { class: 'badge ' + (u.aktif ? 'badge-hijau' : 'badge-merah'), teks: u.aktif ? 'Aktif' : 'Dinyahaktifkan' })),
            h('td', { teks: fmtMasa(u.last_login) }),
            h('td', null, h('button', { type: 'button', class: 'btn btn-sekunder btn-kecil', 'aria-label': 'Ubah ' + u.email, onclick: function () { borangUbah(u, muat); } }, ikon('pencil'), h('span', { teks: 'Ubah' }))));
        }));
      }).catch(function (e) {
        badanJadual.replaceChildren(h('tr', null, h('td', { colspan: '6' }, 'Tak dapat memuat senarai pengguna.')));
        if (!urusRalatUmum(e, muat)) toast(e.mesej, 'ralat');
      });
    }
    muat();
  }

  function pilihanRole() { return [['PEMERHATI', 'Pemerhati'], ['ADMIN', 'Admin']]; }

  function borangTambah(muat) {
    modal('Tambah Pengguna', function (k) {
      var fEmel = medan('p-email', 'E-mel Google kerajaan', { jenis: 'email', wajib: true, maks: 254, bantuan: 'Mesti akaun Google yang akan digunakan untuk log masuk.' });
      var fNama = medan('p-nama', 'Nama', { wajib: true, maks: 120 });
      var fRole = medan('p-role', 'Role', { wajib: true, pilihan: pilihanRole() });
      var ralatAm = h('div');
      var btnSimpan = h('button', { type: 'submit', class: 'btn', teks: 'Simpan' });
      var borang = h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        [fEmel, fNama, fRole].forEach(function (f) { f.ralat(null); });
        ralatAm.replaceChildren();
        btnSimpan.disabled = true;
        api('pengguna.create', { email: fEmel.input.value, nama: fNama.input.value, role: fRole.input.value }).then(function (d) {
          k.tutup();
          toast('Pengguna ' + d.pengguna.email + ' ditambah.');
          muat();
        }).catch(function (e) {
          btnSimpan.disabled = false;
          // Ralat rangkaian: kekalkan borang dan apa yang ditaip (AFD seksyen 6).
          if (e.kod !== 'RANGKAIAN' && urusRalatUmum(e)) { k.tutup(); return; }
          var f = { email: fEmel, nama: fNama, role: fRole }[e.medan];
          if (f) { f.ralat(e.mesej); f.input.focus(); }
          else ralatAm.replaceChildren(h('div', { class: 'banner banner-ralat', role: 'alert' }, ikon('triangle-alert'), h('span', { teks: e.mesej })));
        });
      } }, ralatAm, fEmel.el, fNama.el, fRole.el,
        h('div', { class: 'modal-kaki' }, h('button', { type: 'button', class: 'btn btn-sekunder', teks: 'Batal', onclick: k.tutup }), btnSimpan));
      return borang;
    });
  }

  function borangUbah(u, muat) {
    modal('Ubah Pengguna', function (k) {
      var fEmel = medan('u-email', 'E-mel', { jenis: 'email', baca: true, nilai: u.email, bantuan: 'E-mel tidak boleh diubah. Daftar pengguna baharu jika perlu.' });
      var fNama = medan('u-nama', 'Nama', { wajib: true, maks: 120, nilai: u.nama });
      var fRole = medan('u-role', 'Role', { wajib: true, pilihan: pilihanRole(), nilai: u.role });
      var semak = h('input', { type: 'checkbox', id: 'u-aktif' });
      semak.checked = u.aktif;
      var ralatAm = h('div');
      var btnSimpan = h('button', { type: 'submit', class: 'btn', teks: 'Simpan' });
      var borang = h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        [fNama, fRole].forEach(function (f) { f.ralat(null); });
        ralatAm.replaceChildren();
        btnSimpan.disabled = true;
        api('pengguna.update', { email: u.email, nama: fNama.input.value, role: fRole.input.value, aktif: semak.checked }).then(function (d) {
          k.tutup();
          toast(d.diubah ? 'Perubahan disimpan.' : 'Tiada perubahan.');
          if (u.email === state.pengguna.email && d.diubah) {
            state.pengguna.nama = d.pengguna.nama;
            var n = document.getElementById('nama-pengguna');
            if (n) n.textContent = d.pengguna.nama;
          }
          muat();
        }).catch(function (e) {
          btnSimpan.disabled = false;
          if (e.kod !== 'RANGKAIAN' && urusRalatUmum(e)) { k.tutup(); return; }
          var f = { nama: fNama, role: fRole }[e.medan];
          if (f) { f.ralat(e.mesej); f.input.focus(); }
          else ralatAm.replaceChildren(h('div', { class: 'banner banner-ralat', role: 'alert' }, ikon('triangle-alert'), h('span', { teks: e.mesej })));
        });
      } }, ralatAm, fEmel.el, fNama.el, fRole.el,
        h('div', { class: 'medan-semak' }, semak, h('label', { for: 'u-aktif', teks: 'Akaun aktif (boleh log masuk)' })),
        h('div', { class: 'modal-kaki' }, h('button', { type: 'button', class: 'btn btn-sekunder', teks: 'Batal', onclick: k.tutup }), btnSimpan));
      return borang;
    });
  }

  // ------------------------------------------------------------------ Pembantu skrin tetapan
  function bannerRalat(mesej) {
    return h('div', { class: 'banner banner-ralat', role: 'alert' }, ikon('triangle-alert'), h('span', { teks: mesej }));
  }

  function medanSemak(id, label, nilai) {
    var input = h('input', { type: 'checkbox', id: id });
    input.checked = !!nilai;
    return { el: h('div', { class: 'medan-semak' }, input, h('label', { for: id, teks: label })), input: input };
  }

  /** Modal borang: butang Simpan, ralat bawah medan, dan data kekal jika rangkaian putus.
      opsi = { medan: {namaMedanServer: f}, kandungan: [elemen], hantar: fn -> Promise, berjaya: fn(data) } */
  function modalBorang(tajuk, opsi) {
    modal(tajuk, function (k) {
      var ralatAm = h('div');
      var btnSimpan = h('button', { type: 'submit', class: 'btn', teks: 'Simpan' });
      return h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        Object.keys(opsi.medan).forEach(function (n) { opsi.medan[n].ralat(null); });
        ralatAm.replaceChildren();
        btnSimpan.disabled = true;
        opsi.hantar().then(function (d) {
          k.tutup();
          opsi.berjaya(d);
        }).catch(function (e) {
          btnSimpan.disabled = false;
          if (e.kod !== 'RANGKAIAN' && urusRalatUmum(e)) { k.tutup(); return; }
          var butiran = e.butiran || (e.medan ? [{ medan: e.medan, mesej: e.mesej }] : []);
          var pertama = null;
          butiran.forEach(function (b) {
            if (!Object.prototype.hasOwnProperty.call(opsi.medan, b.medan)) return;
            opsi.medan[b.medan].ralat(b.mesej);
            pertama = pertama || opsi.medan[b.medan];
          });
          if (pertama) pertama.input.focus();
          else ralatAm.replaceChildren(bannerRalat(e.mesej));
        });
      } }, ralatAm, opsi.kandungan,
        h('div', { class: 'modal-kaki' }, h('button', { type: 'button', class: 'btn btn-sekunder', teks: 'Batal', onclick: k.tutup }), btnSimpan));
    });
  }

  /** Muat data untuk satu skrin: skeleton, kemudian lukis, atau mesej gagal dengan butang cuba semula. */
  function muatSkrin(wadah, action, lukis) {
    function muat() {
      wadah.replaceChildren(h('div', { class: 'kad' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' })));
      api(action).then(lukis).catch(function (e) {
        wadah.replaceChildren(h('div', { class: 'kad kad-kosong' },
          h('p', { teks: 'Tak dapat memuat data.' }),
          h('button', { type: 'button', class: 'btn btn-sekunder', teks: 'Cuba semula', onclick: muat })));
        if (!urusRalatUmum(e, muat)) toast(e.mesej, 'ralat');
      });
    }
    muat();
  }

  function jadual(label, tajukLajur, baris) {
    return h('div', { class: 'bungkus-jadual' },
      h('table', { class: 'data', 'aria-label': label },
        h('thead', null, h('tr', null, tajukLajur.map(function (t) {
          return t ? h('th', { scope: 'col', teks: t }) : h('th', { scope: 'col' }, h('span', { class: 'visually-hidden', teks: 'Tindakan' }));
        }))),
        h('tbody', null, baris)));
  }

  function badgeAktif(aktif) {
    return h('span', { class: 'badge ' + (aktif ? 'badge-hijau' : 'badge-merah'), teks: aktif ? 'Aktif' : 'Dinyahaktifkan' });
  }

  function butangUbah(nama, fn) {
    return h('button', { type: 'button', class: 'btn btn-sekunder btn-kecil', 'aria-label': 'Ubah ' + nama, onclick: fn }, ikon('pencil'), h('span', { teks: 'Ubah' }));
  }

  /** Butang naik/turun untuk baris ke-i. hantar(urutanBaru, id, arah) */
  function butangSusun(urutan, i, nama, hantar) {
    function butang(arah, ikonNama, label, mati) {
      return h('button', { type: 'button', class: 'btn btn-sekunder btn-ikon', 'aria-label': label + ' ' + nama, title: label, 'data-susun': urutan[i] + ':' + arah, disabled: mati,
        onclick: function () {
          var baru = urutan.slice();
          baru[i] = urutan[i + arah];
          baru[i + arah] = urutan[i];
          hantar(baru, urutan[i], arah);
        } }, ikon(ikonNama));
    }
    return h('div', { class: 'susun' }, butang(-1, 'arrow-up', 'Naikkan', i === 0), butang(1, 'arrow-down', 'Turunkan', i === urutan.length - 1));
  }

  /** Hantar susunan baharu, lukis semula, dan kembalikan fokus papan kekunci pada item yang dialih. */
  function simpanSusunan(wadah, action, urutan, id, arah, selepas) {
    var butang = wadah.querySelectorAll('[data-susun]');
    var asalMati = Array.prototype.map.call(butang, function (b) { return b.disabled; });
    butang.forEach(function (b) { b.disabled = true; });
    api(action, { urutan: urutan }).then(function (d) {
      selepas(d);
      var sasar = wadah.querySelector('[data-susun="' + id + ':' + arah + '"]');
      if (sasar && sasar.disabled) sasar = wadah.querySelector('[data-susun="' + id + ':' + (-arah) + '"]');
      if (sasar) sasar.focus();
    }).catch(function (e) {
      butang.forEach(function (b, i) { b.disabled = asalMati[i]; });
      if (!urusRalatUmum(e)) toast(e.mesej, 'ralat');
    });
  }

  function kepalaHalaman(tajuk, huraian, butang) {
    return h('div', { class: 'kepala-halaman' }, h('div', null, h('h1', { teks: tajuk }), h('p', { class: 'muted', teks: huraian })), butang || null);
  }

  // ------------------------------------------------------------------ S-08 Tetapan Wad (F-03)
  function paparTetapanWad(dalam) {
    var wadah = h('div');
    var data = null;
    var tahun = null;
    dalam.replaceChildren(kepalaHalaman('Tetapan Wad', 'Nama pada pengepala borang, pegawai bertanggungjawab setiap tahun dan susunan wad.'), wadah);

    function pilihanTahun() {
      var set = {};
      [2025, data.tahun_semasa - 1, data.tahun_semasa, data.tahun_semasa + 1].forEach(function (t) { set[t] = true; });
      data.wad.forEach(function (w) { Object.keys(w.pegawai).forEach(function (t) { set[t] = true; }); });
      return Object.keys(set).sort();
    }

    function lukis() {
      var fHospital = medan('h-nama', 'Nama hospital (pengepala borang)', { wajib: true, maks: 150, nilai: data.nama_hospital });
      var btnHospital = h('button', { type: 'submit', class: 'btn', teks: 'Simpan nama' });
      var borangHospital = h('form', { class: 'kad jarak-bawah baris-borang', novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        fHospital.ralat(null);
        btnHospital.disabled = true;
        api('hospital.update', { nama_hospital: fHospital.input.value }).then(function (d) {
          btnHospital.disabled = false;
          data.nama_hospital = d.nama_hospital;
          fHospital.input.value = d.nama_hospital;
          toast(d.diubah ? 'Nama hospital disimpan.' : 'Tiada perubahan.');
        }).catch(function (e) {
          btnHospital.disabled = false;
          if (e.medan === 'nama_hospital') fHospital.ralat(e.mesej);
          else if (!urusRalatUmum(e)) toast(e.mesej, 'ralat');
        });
      } }, fHospital.el, btnHospital);

      var fTahun = medan('w-tahun', 'Papar pegawai bagi tahun', { pilihan: pilihanTahun().map(function (t) { return [t, t]; }), nilai: String(tahun) });
      fTahun.el.classList.add('medan-pendek');
      var wadahJadual = h('div');
      fTahun.input.addEventListener('change', function () { tahun = Number(fTahun.input.value); lukisJadual(); });

      function lukisJadual() {
        var urutan = data.wad.map(function (w) { return w.kod; });
        wadahJadual.replaceChildren(jadual('Senarai wad', ['Susunan', 'Kod', 'Nama paparan', 'Pegawai Bertanggungjawab ' + tahun, 'Status', null],
          data.wad.map(function (w, i) {
            var pegawai = w.pegawai[String(tahun)];
            return h('tr', { class: w.aktif ? false : 'bukan-aktif', 'data-kod': w.kod },
              h('td', null, butangSusun(urutan, i, 'wad ' + w.kod, function (baru, id, arah) {
                simpanSusunan(wadahJadual, 'wad.susun', baru, id, arah, function (d) { data.wad = d.wad; lukisJadual(); });
              })),
              h('td', null, h('strong', { teks: w.kod })),
              h('td', { teks: w.nama_paparan }),
              h('td', null, pegawai ? pegawai : h('span', { class: 'badge badge-jingga', teks: 'Belum diisi' })),
              h('td', null, badgeAktif(w.aktif)),
              h('td', null, butangUbah('wad ' + w.kod, function () { borangWad(w); })));
          })));
      }

      wadah.replaceChildren(borangHospital, fTahun.el, wadahJadual);
      lukisJadual();
    }

    function borangWad(w) {
      var fNama = medan('w-nama', 'Nama paparan pada borang', { wajib: true, maks: 120, nilai: w.nama_paparan });
      var semak = medanSemak('w-aktif', 'Wad aktif (boleh dipilih untuk rekod baharu)', w.aktif);
      var peta = { nama_paparan: fNama };
      var medanPegawai = {};
      var senaraiMedan = pilihanTahun().map(function (t) {
        var f = medan('w-pegawai-' + t, 'Pegawai Bertanggungjawab ' + t, { maks: 120, nilai: w.pegawai[t] || '' });
        medanPegawai[t] = f;
        peta['pegawai_' + t] = f;
        return f.el;
      });
      modalBorang('Ubah Wad ' + w.kod, {
        medan: peta,
        kandungan: [fNama.el, semak.el,
          h('p', { class: 'muted kecil', teks: 'Taip nama pegawai seperti yang patut keluar pada borang. Kosongkan jika belum ditetapkan.' })].concat(senaraiMedan),
        hantar: function () {
          var pegawai = {};
          Object.keys(medanPegawai).forEach(function (t) { pegawai[t] = medanPegawai[t].input.value; });
          return api('wad.update', { kod: w.kod, nama_paparan: fNama.input.value, aktif: semak.input.checked, pegawai: pegawai });
        },
        berjaya: function (d) {
          data.wad = data.wad.map(function (x) { return x.kod === d.wad.kod ? d.wad : x; });
          toast(d.diubah ? 'Wad ' + w.kod + ' disimpan.' : 'Tiada perubahan.');
          lukis();
        }
      });
    }

    muatSkrin(wadah, 'wad.list', function (d) {
      data = d;
      tahun = d.tahun_semasa;
      lukis();
    });
  }

  // ------------------------------------------------------------------ S-09 Tetapan Alasan (F-04)
  function paparTetapanAlasan(dalam) {
    var wadah = h('div');
    var senarai = [];
    var btnTambah = h('button', { type: 'button', class: 'btn', id: 'btn-tambah-alasan', disabled: true, onclick: function () { borangAlasan(null); } }, ikon('plus'), h('span', { teks: 'Tambah Alasan' }));
    dalam.replaceChildren(kepalaHalaman('Tetapan Alasan', 'Sebab orientasi tidak diberikan. Alasan yang dinyahaktifkan tidak boleh dipilih untuk rekod baharu; rekod lama kekal.', btnTambah), wadah);

    function lukis() {
      var urutan = senarai.map(function (a) { return a.alasan_id; });
      wadah.replaceChildren(jadual('Senarai alasan', ['Susunan', 'Alasan', 'Catatan', 'Status', null],
        senarai.map(function (a, i) {
          return h('tr', { class: a.aktif ? false : 'bukan-aktif', 'data-id': a.alasan_id },
            h('td', null, butangSusun(urutan, i, a.nama, function (baru, id, arah) {
              simpanSusunan(wadah, 'alasan.susun', baru, id, arah, function (d) { senarai = d.alasan; lukis(); });
            })),
            h('td', { class: 'sel-lebar', teks: a.nama }),
            h('td', null, a.perlu_catatan ? h('span', { class: 'badge badge-teal', teks: 'Wajib' }) : h('span', { class: 'muted', teks: '-' })),
            h('td', null, badgeAktif(a.aktif)),
            h('td', null, butangUbah(a.nama, function () { borangAlasan(a); })));
        })));
    }

    function borangAlasan(a) {
      var fNama = medan('a-nama', 'Alasan', { wajib: true, maks: 100, nilai: a ? a.nama : '',
        bantuan: a ? 'Mengubah nama turut mengubah paparan rekod lama. Jika maksudnya berbeza, tambah alasan baharu dan nyahaktifkan yang ini.' : null });
      var fCatatan = medanSemak('a-catatan', 'Wajib isi catatan bila alasan ini dipilih', a ? a.perlu_catatan : false);
      var fAktif = a ? medanSemak('a-aktif', 'Alasan aktif', a.aktif) : null;
      modalBorang(a ? 'Ubah Alasan' : 'Tambah Alasan', {
        medan: { nama: fNama },
        kandungan: [fNama.el, fCatatan.el, fAktif ? fAktif.el : null],
        hantar: function () {
          var p = { nama: fNama.input.value, perlu_catatan: fCatatan.input.checked };
          if (!a) return api('alasan.create', p);
          p.alasan_id = a.alasan_id;
          p.aktif = fAktif.input.checked;
          return api('alasan.update', p);
        },
        berjaya: function (d) {
          if (a) senarai = senarai.map(function (x) { return x.alasan_id === d.alasan.alasan_id ? d.alasan : x; });
          else senarai = senarai.concat([d.alasan]);
          toast(!a ? 'Alasan ditambah.' : (d.diubah ? 'Alasan disimpan.' : 'Tiada perubahan.'));
          lukis();
        }
      });
    }

    muatSkrin(wadah, 'alasan.list', function (d) {
      senarai = d.alasan;
      btnTambah.disabled = false;
      lukis();
    });
  }

  // ------------------------------------------------------------------ Rekod pesakit: pembantu bersama (F-05)
  var STATUS_ORIENTASI = ['Diberi', 'Tidak Diberi', 'Belum Ditetapkan'];
  var AGAMA = ['Islam', 'Buddha', 'Hindu', 'Kristian', 'Sikh', 'Lain-lain'];

  function fmtTarikh(iso) {
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
  }

  function pilihan(senarai, labelKosong) {
    var p = senarai.map(function (x) { return [x, x]; });
    if (labelKosong !== undefined) p.unshift(['', labelKosong]);
    return p;
  }

  /** Wad aktif sahaja; `semasa` (wad rekod yang disunting) kekal walaupun sudah tidak aktif. */
  function pilihanWad(data, labelKosong, semasa) {
    var p = data.wad.filter(function (w) { return w.aktif || w.kod === semasa; })
      .map(function (w) { return [w.kod, w.kod + ' - ' + w.nama_paparan + (w.aktif ? '' : ' (tidak aktif)')]; });
    p.unshift(['', labelKosong]);
    return p;
  }

  function pilihanAlasan(data, semasa) {
    var p = data.alasan.filter(function (a) { return a.aktif || a.alasan_id === semasa; })
      .map(function (a) { return [a.alasan_id, a.nama + (a.aktif ? '' : ' (dinyahaktifkan)')]; });
    p.unshift(['', '-- Pilih alasan --']);
    return p;
  }

  function perluCatatan(data, alasanId) {
    return data.alasan.some(function (a) { return a.alasan_id === alasanId && a.perlu_catatan; });
  }

  function medanTarikh(id, label, hariIni, nilai) {
    var f = medan(id, label, { wajib: true, jenis: 'date', nilai: nilai || '' });
    f.input.min = '2020-01-01';
    f.input.max = hariIni;
    // Pelayar boleh papar tarikh dalam susunan lain, jadi ulang dalam DD/MM/YYYY (DBD seksyen 6).
    var ulang = h('div', { class: 'bantuan' });
    function kemas() { ulang.textContent = f.input.value ? fmtTarikh(f.input.value) + ' (hari/bulan/tahun)' : ''; }
    f.input.addEventListener('input', kemas);
    f.input.addEventListener('change', kemas);
    f.el.appendChild(ulang);
    kemas();
    return f;
  }

  /** Typing lama tanpa simpan: beritahu server pengguna masih aktif supaya sesi tidak tamat di tengah kerja. */
  function hidupkanSesi() {
    if (!state.token || Date.now() - state.apiAkhir < 5 * 60000) return;
    state.apiAkhir = Date.now();
    api('me').catch(urusRalatUmum);
  }

  // ------------------------------------------------------------------ S-06 Entri Pantas (F-05)
  function paparEntriPantas(dalam) {
    var wadah = h('div');
    dalam.replaceChildren(kepalaHalaman('Entri Pantas', 'Salin rekod daripada borang kertas bagi satu wad dan satu tarikh masuk.'), wadah);
    muatSkrin(wadah, 'pesakit.pilihan', function (data) {
      if (wadah.isConnected) binaEntriPantas(wadah, data);
    });
  }

  function binaEntriPantas(wadah, data) {
    var baris = [];
    var sibuk = false;
    var fWad = medan('e-wad', 'Wad', { wajib: true, pilihan: pilihanWad(data, '-- Pilih wad --') });
    var fTarikh = medanTarikh('e-tarikh', 'Tarikh masuk', data.hari_ini);
    var fLalai = medan('e-lalai', 'Status lalai baris baharu', { wajib: true, pilihan: pilihan(STATUS_ORIENTASI, '-- Pilih status --') });
    var notis = h('div', { id: 'notis-entri', 'aria-live': 'polite' });
    var badan = h('tbody');
    var btnTambah = h('button', { type: 'button', class: 'btn btn-sekunder', id: 'btn-tambah-baris', onclick: function () { tambah().nama.focus(); } },
      ikon('plus'), h('span', { teks: 'Tambah baris' }));
    var btnSimpan = h('button', { type: 'button', class: 'btn', id: 'btn-simpan-semua', teks: 'Simpan semua', onclick: simpan });

    var set = h('fieldset', { class: 'polos' },
      h('div', { class: 'kad jarak-bawah baris-medan' }, fWad.el, fTarikh.el, fLalai.el),
      notis,
      h('div', { class: 'bungkus-jadual' },
        h('table', { class: 'data entri', 'aria-label': 'Rekod untuk disimpan' },
          h('thead', null, h('tr', null, [['#', 'k-no'], ['Nama pesakit *', 'k-nama'], ['MRN *', 'k-mrn'], ['Agama', 'k-agama'],
            ['Status *', 'k-status'], ['Alasan', 'k-alasan'], ['Catatan', 'k-catatan']].map(function (t) {
            return h('th', { scope: 'col', class: t[1], teks: t[0] });
          }), h('th', { scope: 'col', class: 'k-buang' }, h('span', { class: 'visually-hidden', teks: 'Buang baris' })))),
          badan)),
      h('div', { class: 'bar-tindakan' }, btnTambah, btnSimpan),
      h('p', { class: 'muted kecil', teks: 'Enter: ke medan atau baris seterusnya. Tab: medan seterusnya. Ctrl + Enter: simpan semua.' }));

    fWad.input.addEventListener('change', function () { fWad.ralat(null); });
    fTarikh.input.addEventListener('change', function () { fTarikh.ralat(null); });
    fLalai.input.addEventListener('change', function () {
      // Hanya baris yang statusnya belum diubah sendiri oleh pengguna.
      baris.forEach(function (b) { if (!b.statusDipilih) { b.status.value = fLalai.input.value; selaraskan(b); } });
    });

    function terisi(b) { return !!(b.nama.value.trim() || b.mrn.value.trim()); }

    function kiraButang() {
      var n = baris.filter(terisi).length;
      btnSimpan.textContent = sibuk ? 'Menyimpan...' : (n ? 'Simpan semua (' + n + ')' : 'Simpan semua');
    }

    function selaraskan(b) {
      var tidakDiberi = b.status.value === 'Tidak Diberi';
      b.alasan.disabled = !tidakDiberi;
      b.catatan.disabled = !tidakDiberi;
      if (!tidakDiberi) { b.alasan.value = ''; b.catatan.value = ''; }
      b.catatan.placeholder = tidakDiberi && perluCatatan(data, b.alasan.value) ? 'Wajib diisi' : '';
    }

    function bersihkan(b) {
      b.tr.classList.remove('baris-ralat');
      b.mesej.hidden = true;
      [b.nama, b.mrn, b.agama, b.status, b.alasan, b.catatan].forEach(function (el) { el.removeAttribute('aria-invalid'); });
    }

    function nomborkan() {
      baris.forEach(function (b, i) {
        var n = i + 1;
        b.no.textContent = n;
        b.nama.setAttribute('aria-label', 'Nama pesakit, baris ' + n);
        b.mrn.setAttribute('aria-label', 'MRN, baris ' + n);
        b.agama.setAttribute('aria-label', 'Agama, baris ' + n);
        b.status.setAttribute('aria-label', 'Status, baris ' + n);
        b.alasan.setAttribute('aria-label', 'Alasan, baris ' + n);
        b.catatan.setAttribute('aria-label', 'Catatan, baris ' + n);
        b.buang.setAttribute('aria-label', 'Buang baris ' + n);
      });
    }

    function pilih(senarai, nilai) {
      var s = h('select', null, senarai.map(function (p) { return h('option', { value: p[0], teks: p[1] }); }));
      s.value = nilai;
      return s;
    }

    function tambah() {
      var b = { statusDipilih: false };
      b.no = h('td', { class: 'kanan' });
      b.nama = h('input', { type: 'text', 'data-medan': 'nama', maxlength: 120, autocomplete: 'off' });
      b.mrn = h('input', { type: 'text', 'data-medan': 'mrn', maxlength: 40, autocomplete: 'off', spellcheck: 'false' });
      b.agama = pilih(pilihan(AGAMA), 'Islam');
      b.status = pilih(pilihan(STATUS_ORIENTASI, '-'), fLalai.input.value);
      b.alasan = pilih(pilihanAlasan(data), '');
      b.catatan = h('input', { type: 'text', maxlength: 300, autocomplete: 'off' });
      b.buang = h('button', { type: 'button', class: 'btn btn-sekunder btn-ikon', onclick: function () { buang(b); } }, ikon('trash-2'));
      b.selMesej = h('td', { colspan: 7, role: 'alert' });
      b.mesej = h('tr', { class: 'baris-mesej', hidden: true }, h('td'), b.selMesej);
      b.tr = h('tr', { class: 'baris-entri' }, b.no, [b.nama, b.mrn, b.agama, b.status, b.alasan, b.catatan, b.buang].map(function (el) {
        return h('td', null, el);
      }));
      b.status.addEventListener('change', function () { b.statusDipilih = true; selaraskan(b); });
      b.alasan.addEventListener('change', function () { selaraskan(b); });
      b.tr.addEventListener('input', function () { bersihkan(b); kiraButang(); hidupkanSesi(); });
      b.tr.addEventListener('keydown', function (ev) { tekanEnter(ev, b); });
      baris.push(b);
      badan.appendChild(b.tr);
      badan.appendChild(b.mesej);
      selaraskan(b);
      nomborkan();
      return b;
    }

    function buang(b) {
      var i = baris.indexOf(b);
      baris.splice(i, 1);
      b.tr.remove();
      b.mesej.remove();
      if (!baris.length) tambah();
      nomborkan();
      kiraButang();
      baris[Math.min(i, baris.length - 1)].nama.focus();
    }

    /** Enter pergi ke medan yang masih perlu diisi; jika baris lengkap, ke baris seterusnya. */
    function tekanEnter(ev, b) {
      if (ev.key !== 'Enter' || ev.isComposing || ev.target.tagName === 'BUTTON') return;
      ev.preventDefault();
      if (ev.ctrlKey || ev.metaKey) { simpan(); return; }
      if (ev.target === b.nama) { b.mrn.focus(); return; }
      if (!terisi(b)) { b.nama.focus(); return; }
      if (!b.status.value) { b.status.focus(); return; }
      if (b.status.value === 'Tidak Diberi' && !b.alasan.value) { b.alasan.focus(); return; }
      if (perluCatatan(data, b.alasan.value) && !b.catatan.value.trim()) { b.catatan.focus(); return; }
      var i = baris.indexOf(b);
      if (i === baris.length - 1) tambah();
      baris[i + 1].nama.focus();
    }

    function tetapSibuk(nilai) {
      sibuk = nilai;
      set.disabled = nilai;
      kiraButang();
    }

    function tandaRalat(dihantar, butiran) {
      var pertama = null;
      butiran.forEach(function (x) {
        var b = dihantar[x.baris];
        if (!b) return;
        var el = { nama: b.nama, mrn: b.mrn, agama: b.agama, status_orientasi: b.status, alasan_id: b.alasan, catatan: b.catatan }[x.medan];
        if (!b.tr.classList.contains('baris-ralat')) { b.tr.classList.add('baris-ralat'); b.selMesej.textContent = ''; }
        b.mesej.hidden = false;
        b.selMesej.textContent += (b.selMesej.textContent ? '. ' : '') + x.mesej;
        if (el) { el.setAttribute('aria-invalid', 'true'); pertama = pertama || el; }
      });
      if (pertama) pertama.focus();
    }

    function simpan() {
      if (sibuk || !wadah.isConnected) return;
      var dihantar = baris.filter(terisi);
      notis.replaceChildren();
      fWad.ralat(null);
      fTarikh.ralat(null);
      baris.forEach(bersihkan);
      if (!fWad.input.value) fWad.ralat('Pilih wad');
      if (!fTarikh.input.value) fTarikh.ralat('Tarikh masuk wajib diisi');
      if (!fWad.input.value) { fWad.input.focus(); return; }
      if (!fTarikh.input.value) { fTarikh.input.focus(); return; }
      if (!dihantar.length) {
        notis.replaceChildren(bannerRalat('Tiada rekod untuk disimpan. Isi sekurang-kurangnya satu nama dan MRN.'));
        baris[0].nama.focus();
        return;
      }
      var payload = {
        wad_kod: fWad.input.value,
        tarikh_masuk: fTarikh.input.value,
        baris: dihantar.map(function (b) {
          return { nama: b.nama.value, mrn: b.mrn.value, agama: b.agama.value, status_orientasi: b.status.value, alasan_id: b.alasan.value, catatan: b.catatan.value };
        })
      };
      tetapSibuk(true);
      api('pesakit.createBatch', payload).then(function (d) {
        tetapSibuk(false);
        baris = [];
        badan.replaceChildren();
        tambah();
        kiraButang();
        notis.replaceChildren(h('div', { class: 'banner banner-ok', role: 'status' }, ikon('circle-check'), h('div', null,
          h('strong', { teks: d.disimpan + ' rekod disimpan untuk ' + d.wad_kod + ' pada ' + fmtTarikh(d.tarikh_masuk) + '.' }),
          h('div', { teks: 'Dimasukkan hari itu: ' + d.dimasukkan_hari }),
          h('a', { href: '#/pesakit', teks: 'Lihat Senarai Pesakit' }))));
        baris[0].nama.focus();
      }).catch(function (e) {
        tetapSibuk(false);
        if (urusRalatUmum(e, simpan)) return; // rangkaian putus: apa yang ditaip kekal
        if (e.medan === 'wad_kod') fWad.ralat(e.mesej);
        else if (e.medan === 'tarikh_masuk') fTarikh.ralat(e.mesej);
        notis.replaceChildren(bannerRalat(e.mesej));
        if (e.kod === 'VALIDASI_BARIS' && e.butiran) tandaRalat(dihantar, e.butiran);
      });
    }

    wadah.replaceChildren(set);
    tambah();
    state.draf = { id: 'entri-pantas', ada: function () { return baris.some(terisi); } };
    fWad.input.focus();
  }

  // ------------------------------------------------------------------ S-05 Senarai Pesakit (F-05)
  var NAMA_BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];

  function badgeStatus(s) {
    var kelas = { 'Diberi': 'badge-hijau', 'Tidak Diberi': 'badge-merah', 'Belum Ditetapkan': 'badge-jingga' }[s] || 'badge-teal';
    return h('span', { class: 'badge ' + kelas, teks: s });
  }

  /** Borang tambah (rekod = null) atau ubah satu rekod. */
  function borangRekod(data, rekod, selepas) {
    var r = rekod || { wad_kod: '', tarikh_masuk: '', nama: '', mrn: '', agama: 'Islam', status_orientasi: '', alasan_id: '', catatan: '' };
    var fWad = medan('r-wad', 'Wad', { wajib: true, pilihan: pilihanWad(data, '-- Pilih wad --', r.wad_kod), nilai: r.wad_kod });
    var fTarikh = medanTarikh('r-tarikh', 'Tarikh masuk', data.hari_ini, r.tarikh_masuk);
    var fNama = medan('r-nama', 'Nama pesakit', { wajib: true, maks: 120, nilai: r.nama });
    var fMrn = medan('r-mrn', 'MRN', { wajib: true, maks: 40, nilai: r.mrn });
    var fAgama = medan('r-agama', 'Agama', { pilihan: pilihan(AGAMA), nilai: r.agama });
    var fStatus = medan('r-status', 'Status orientasi', { wajib: true, pilihan: pilihan(STATUS_ORIENTASI, '-- Pilih status --'), nilai: r.status_orientasi });
    var fAlasan = medan('r-alasan', 'Alasan tidak diberi', { wajib: true, pilihan: pilihanAlasan(data, r.alasan_id), nilai: r.alasan_id });
    var fCatatan = medan('r-catatan', 'Catatan', { maks: 300, nilai: r.catatan, bantuan: 'Wajib untuk alasan "Lain-lain".' });
    function selaraskan() { fAlasan.el.hidden = fStatus.input.value !== 'Tidak Diberi'; }
    fStatus.input.addEventListener('change', selaraskan);
    selaraskan();

    modalBorang(rekod ? 'Ubah Rekod' : 'Tambah Rekod', {
      medan: { wad_kod: fWad, tarikh_masuk: fTarikh, nama: fNama, mrn: fMrn, agama: fAgama, status_orientasi: fStatus, alasan_id: fAlasan, catatan: fCatatan },
      kandungan: [fWad.el, fTarikh.el, fNama.el, fMrn.el, fAgama.el, fStatus.el, fAlasan.el, fCatatan.el],
      hantar: function () {
        var p = {
          wad_kod: fWad.input.value, tarikh_masuk: fTarikh.input.value, nama: fNama.input.value, mrn: fMrn.input.value,
          agama: fAgama.input.value, status_orientasi: fStatus.input.value,
          alasan_id: fStatus.input.value === 'Tidak Diberi' ? fAlasan.input.value : '',
          catatan: fCatatan.input.value
        };
        if (rekod) p.pesakit_id = rekod.pesakit_id;
        return api(rekod ? 'pesakit.update' : 'pesakit.create', p);
      },
      berjaya: function (d) {
        toast(!rekod ? 'Rekod ditambah.' : (d.diubah ? 'Rekod disimpan.' : 'Tiada perubahan.'));
        selepas();
      }
    });
  }

  function sahkanPadam(r, selepas) {
    modal('Padam rekod ini?', function (k) {
      var ralatAm = h('div');
      var btnPadam = h('button', { type: 'button', class: 'btn btn-bahaya', id: 'btn-sahkan-padam', teks: 'Padam', onclick: function () {
        btnPadam.disabled = true;
        api('pesakit.delete', { pesakit_id: r.pesakit_id }).then(function () {
          k.tutup();
          toast('Rekod dipadam.');
          selepas();
        }).catch(function (e) {
          btnPadam.disabled = false;
          if (e.kod !== 'RANGKAIAN' && urusRalatUmum(e)) { k.tutup(); return; }
          ralatAm.replaceChildren(bannerRalat(e.mesej));
        });
      } });
      return h('div', null, ralatAm,
        h('p', null, h('strong', { teks: r.nama })),
        h('p', { teks: 'MRN ' + r.mrn + ', wad ' + r.wad_kod + ', masuk ' + fmtTarikh(r.tarikh_masuk) }),
        h('p', { class: 'muted', teks: 'Rekod ini tidak akan dikira lagi dalam borang.' }),
        h('div', { class: 'modal-kaki' }, h('button', { type: 'button', class: 'btn btn-sekunder', teks: 'Batal', onclick: k.tutup }), btnPadam));
    });
  }

  function paparPesakit(dalam) {
    var wadah = h('div');
    var data = null;
    var halaman = 1;
    var urutanMuat = 0;
    var btnTambah = h('button', { type: 'button', class: 'btn', id: 'btn-tambah-rekod', disabled: true, onclick: function () { borangRekod(data, null, muat); } },
      ikon('plus'), h('span', { teks: 'Tambah Rekod' }));
    dalam.replaceChildren(
      kepalaHalaman('Senarai Pesakit', 'Cari, ubah atau padam rekod kemasukan pesakit.',
        h('div', { class: 'kumpulan-butang' },
          h('a', { href: '#/entri-pantas', class: 'btn btn-sekunder' }, ikon('zap'), h('span', { teks: 'Entri Pantas' })),
          btnTambah)),
      wadah);

    var fCari, fWad, fBulan, fTahun, fStatus, hasil, muat;

    function bina() {
      fCari = medan('p-cari', 'Cari nama atau MRN', { jenis: 'search', maks: 120 });
      fWad = medan('p-wad', 'Wad', { pilihan: data.wad.map(function (w) { return [w.kod, w.kod]; }) });
      fWad.input.insertBefore(h('option', { value: '', teks: 'Semua wad' }), fWad.input.firstChild);
      fWad.input.value = '';
      fBulan = medan('p-bulan', 'Bulan', { pilihan: [['', 'Semua bulan']].concat(NAMA_BULAN.map(function (b, i) { return [String(i + 1), b]; })) });
      fTahun = medan('p-tahun', 'Tahun', { pilihan: [['', 'Semua tahun']] });
      fStatus = medan('p-status', 'Status', { pilihan: pilihan(STATUS_ORIENTASI, 'Semua status') });
      hasil = h('div', { id: 'hasil-pesakit', 'aria-live': 'polite' });
      var borang = h('form', { class: 'kad jarak-bawah baris-tapis', role: 'search', onsubmit: function (ev) { ev.preventDefault(); halaman = 1; muat(); } },
        fCari.el, fWad.el, fBulan.el, fTahun.el, fStatus.el,
        h('button', { type: 'submit', class: 'btn' }, ikon('search'), h('span', { teks: 'Cari' })));
      [fWad, fBulan, fTahun, fStatus].forEach(function (f) {
        f.input.addEventListener('change', function () { halaman = 1; muat(); });
      });
      wadah.replaceChildren(borang, hasil);
      muat();
    }

    muat = function () {
      var nombor = ++urutanMuat; // abaikan jawapan lama jika carian baharu sudah dihantar
      hasil.setAttribute('aria-busy', 'true');
      if (!hasil.firstChild) hasil.appendChild(h('div', { class: 'kad' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' })));
      api('pesakit.list', {
        carian: fCari.input.value, wad_kod: fWad.input.value, bulan: fBulan.input.value, tahun: fTahun.input.value,
        status_orientasi: fStatus.input.value, halaman: halaman
      }).then(function (d) {
        if (nombor !== urutanMuat) return;
        hasil.removeAttribute('aria-busy');
        halaman = d.halaman;
        isiTahun(d.tahun_ada);
        lukis(d);
      }).catch(function (e) {
        if (nombor !== urutanMuat) return;
        hasil.removeAttribute('aria-busy');
        hasil.replaceChildren(h('div', { class: 'kad kad-kosong' },
          h('p', { teks: 'Tak dapat memuat rekod.' }),
          h('button', { type: 'button', class: 'btn btn-sekunder', teks: 'Cuba semula', onclick: muat })));
        if (!urusRalatUmum(e, muat)) toast(e.mesej, 'ralat');
      });
    };

    function isiTahun(senarai) {
      var dipilih = fTahun.input.value;
      var semua = senarai.slice();
      if (dipilih && semua.indexOf(dipilih) < 0) semua.push(dipilih);
      fTahun.input.replaceChildren(h('option', { value: '', teks: 'Semua tahun' }));
      semua.forEach(function (t) { fTahun.input.appendChild(h('option', { value: t, teks: t })); });
      fTahun.input.value = dipilih;
    }

    function lukis(d) {
      if (!d.jumlah) {
        var adaTapis = fCari.input.value || fWad.input.value || fBulan.input.value || fTahun.input.value || fStatus.input.value;
        hasil.replaceChildren(h('div', { class: 'kad kad-kosong' }, ikon('list'),
          h('p', { teks: adaTapis ? 'Tiada rekod sepadan dengan carian ini.' : 'Belum ada rekod. Mulakan dengan Entri Pantas.' })));
        return;
      }
      var baris = d.rekod.map(function (r) {
        return h('tr', { 'data-id': r.pesakit_id },
          h('td', { class: 'tak-patah', teks: fmtTarikh(r.tarikh_masuk) }),
          h('td', null, h('strong', { teks: r.wad_kod })),
          h('td', { class: 'sel-nama', teks: r.nama }),
          h('td', { class: 'tak-patah', teks: r.mrn }),
          h('td', { teks: r.agama }),
          h('td', null, badgeStatus(r.status_orientasi)),
          h('td', { class: 'sel-alasan' }, r.alasan_nama ? h('div', { teks: r.alasan_nama }) : null,
            r.catatan ? h('div', { class: 'muted kecil', teks: r.catatan }) : null),
          h('td', null, h('div', { class: 'susun' },
            h('button', { type: 'button', class: 'btn btn-sekunder btn-ikon', 'aria-label': 'Ubah ' + r.nama, title: 'Ubah', onclick: function () { borangRekod(data, r, muat); } }, ikon('pencil')),
            h('button', { type: 'button', class: 'btn btn-sekunder btn-ikon', 'aria-label': 'Padam ' + r.nama, title: 'Padam', onclick: function () { sahkanPadam(r, muat); } }, ikon('trash-2')))));
      });
      function butangHalaman(label, ikonNama, sasaran, mati) {
        return h('button', { type: 'button', class: 'btn btn-sekunder btn-kecil', disabled: mati, onclick: function () { halaman = sasaran; muat(); } },
          ikon(ikonNama), h('span', { teks: label }));
      }
      hasil.replaceChildren(
        jadual('Senarai pesakit', ['Tarikh masuk', 'Wad', 'Nama', 'MRN', 'Agama', 'Status', 'Alasan', null], baris),
        h('div', { class: 'halaman' },
          h('span', { class: 'muted', teks: d.jumlah + ' rekod. Muka ' + d.halaman + ' daripada ' + d.jumlah_halaman + '.' }),
          h('div', { class: 'kumpulan-butang' },
            butangHalaman('Sebelum', 'chevron-left', d.halaman - 1, d.halaman <= 1),
            butangHalaman('Seterusnya', 'chevron-right', d.halaman + 1, d.halaman >= d.jumlah_halaman))));
    }

    muatSkrin(wadah, 'pesakit.pilihan', function (d) {
      data = d;
      btnTambah.disabled = false;
      bina();
    });
  }

  // ------------------------------------------------------------------ Mula
  /** URL berubah. Jika ada rekod belum disimpan, tanya dahulu sebelum tinggalkan skrin. */
  function bilaHashBerubah() {
    var d = state.draf;
    if (d && state.pengguna) {
      if (idSemasa() === d.id) return; // kembali selepas "Batal": jangan lukis semula
      if (d.ada() && !window.confirm('Ada rekod yang belum disimpan. Tinggalkan skrin ini?')) { location.hash = '#/' + d.id; return; }
      state.draf = null;
    }
    paparHalaman();
  }

  function mula() {
    if (!CFG.API_URL || !CFG.GOOGLE_CLIENT_ID) {
      document.getElementById('app').replaceChildren(kadTengah('amaran', 'triangle-alert', 'Sistem belum disambung',
        h('p', { class: 'muted', teks: 'config.js belum diisi dengan API_URL dan GOOGLE_CLIENT_ID. Lihat PANDUAN-DEPLOY.md.' })));
      return;
    }
    if (!state.hashPasang) {
      window.addEventListener('hashchange', bilaHashBerubah);
      window.addEventListener('beforeunload', function (e) {
        if (state.draf && state.draf.ada()) { e.preventDefault(); e.returnValue = ''; }
      });
      state.hashPasang = true;
    }
    var t = bacaToken();
    if (!t) { paparLogMasuk(); return; }
    state.token = t;
    paparMenunggu('Menyemak sesi...');
    api('me').then(function (d) {
      state.pengguna = d.pengguna;
      state.idleMinit = d.idle_minit || 30;
      resetIdle();
      if (!location.hash || location.hash === '#/') location.hash = '#/dashboard';
      paparAplikasi();
    }).catch(function (e) {
      if (e.kod === 'RANGKAIAN') {
        document.getElementById('app').replaceChildren(kadTengah('amaran', 'triangle-alert', 'Tiada sambungan',
          h('div', null, h('p', { teks: e.mesej }), h('p', null, h('button', { type: 'button', class: 'btn', teks: 'Cuba semula', onclick: mula })))));
        return;
      }
      state.token = null; simpanToken(null);
      paparAkses('sesi_tamat', 'Sesi tamat, sila log masuk semula.');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mula);
  else mula();
})();
