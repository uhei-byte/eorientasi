# Panduan Deploy: e-Orientasi HMI (klik demi klik)

Buat dengan **akaun Google kerajaan IKN yang akan memiliki sistem** (bukan akaun developer). Skrin Google kadang-kadang berubah sedikit; jika tak jumpa butang, tangkap skrin dan tanya.

Versi panduan: Fasa 0 hingga Fasa 3. Panduan ini dikemas kini setiap fasa.

- **Belum pernah deploy?** Ikut Bahagian A hingga D (fail terkini sudah merangkumi semua fasa yang siap), kemudian buat ujian di hujung panduan.
- **Sudah deploy versi lama?** Terus ke Bahagian E.

---

## Bahagian A. Sheet dan Apps Script (Fasa 0)

1. Buka <https://sheets.new>. Namakan fail **`e-Orientasi HMI IKN DB`** (klik tajuk "Untitled spreadsheet" di kiri atas).
2. Menu **Extensions > Apps Script**. Satu tab baharu terbuka.
3. Dalam editor, padam semua kod sedia ada dalam `Code.gs`. Buka fail `apps-script/Code.gs` daripada folder projek, salin **semua** kandungannya, tampal. Klik ikon **Save** (disket).
4. *(Disyorkan, 1 minit)* Klik ikon gear **Project Settings** di kiri. Tandakan **Show "appsscript.json" manifest file in editor**. Kembali ke **Editor**, buka `appsscript.json`, padam kandungannya dan tampal kandungan `apps-script/appsscript.json`. Save. Ini menetapkan zon masa Asia/Kuala_Lumpur supaya backup mingguan berjalan pada jam yang betul.
5. Di bar atas editor, pilih fungsi **`setupSystem`** daripada senarai fungsi dan klik **Run**.
   - Google minta kebenaran: **Review permissions** > pilih akaun anda > jika ada amaran "Google hasn't verified this app", klik **Advanced** > **Go to ... (unsafe)** > **Allow**. Amaran ini normal untuk skrip sendiri.
   - Tunggu log "**SETUP SELESAI**" dan "Execution completed".
6. Kembali ke tab Sheet. Pastikan ada 8 tab: `Pengguna`, `Wad`, `PegawaiWad`, `Alasan`, `Pesakit`, `KiraanLama`, `Tetapan`, `AuditLog`. Tab `Wad` ada 11 baris, `Alasan` ada 9 baris, dan tab `Pengguna` ada e-mel anda sebagai `ADMIN`.

> `setupSystem` selamat dijalankan semula bila-bila masa. Ia tidak memadam atau menulis ganti data.

## Bahagian B. OAuth Client ID

7. Buka <https://console.cloud.google.com> (akaun yang sama). Atas kiri, klik pemilih projek > **New project** > nama `e-Orientasi HMI` > **Create**. Pastikan projek itu dipilih.
8. Menu **APIs & Services > OAuth consent screen** (atau **Google Auth Platform** dalam antara muka baharu).
   - Pilih **External** (keputusan IKN, walaupun akaun pemilik ialah Workspace). Skop hanya `email` dan `profile`.
   - Selagi status "Testing", **hanya e-mel yang anda tambah di Test users** boleh log masuk. Tambah e-mel Admin, Tuan Madya dan pegawai dilantik, atau klik **Publish app** (tiada semakan Google diperlukan untuk skop asas).
   - Siapa yang boleh guna sistem tetap ditentukan oleh tab `Pengguna`: akaun Google yang tidak didaftarkan akan ditolak.
9. Menu **APIs & Services > Credentials > Create credentials > OAuth client ID** > Application type **Web application** > nama `e-Orientasi HMI web`. **Biarkan Authorized JavaScript origins kosong dahulu** (kita isi di langkah 14). Klik **Create** dan **salin Client ID** (berakhir `.apps.googleusercontent.com`). Tiada client secret diperlukan.
10. Kembali ke Sheet, tab **`Tetapan`**. Pada baris `google_client_id`, lajur `nilai`, tampal Client ID. Tekan Enter.
11. Kembali ke Apps Script, pilih fungsi **`ujiSetup`** > **Run**. Lihat log: semua baris mesti **LULUS** dan akhirnya "**UJI SETUP: SEMUA LULUS**".

## Bahagian C. Deploy API (Web App)

12. Di Apps Script klik **Deploy > New deployment**. Klik ikon gear di sebelah "Select type" > **Web app**.
    - Description: `Fasa 3`
    - Execute as: **Me**
    - Who has access: **Anyone**
    - Klik **Deploy** dan **salin Web app URL** (berakhir `/exec`).
13. **Semak:** buka URL `/exec` itu dalam tab baharu pelayar. Anda mesti nampak:
    `{"ok":true,"data":{"sistem":"e-Orientasi HMI","versi":"fasa-3"}}`
    Jika Google minta log masuk atau tunjuk ralat, "Who has access" bukan **Anyone** atau dasar Workspace IKN menyekatnya (lihat Risiko dalam IPD).

## Bahagian D. Frontend di Netlify

14. Dalam folder `frontend/`, buka `config.js` dan isi:
    ```js
    window.APP_CONFIG = {
      API_URL: 'https://script.google.com/macros/s/XXXX/exec',
      GOOGLE_CLIENT_ID: 'NNNN.apps.googleusercontent.com'
    };
    ```
    Simpan.
15. Buka <https://app.netlify.com/drop>. **Seret folder `frontend`** (folder itu sendiri, bukan folder induk) ke kawasan yang ditunjukkan. Fail `_headers` mesti ada dalam folder (ia menetapkan Content-Security-Policy). Salin URL laman (contoh `xxxx.netlify.app`).
16. Kembali ke Google Cloud > **Credentials** > klik Client ID tadi > **Authorized JavaScript origins > Add URI** > tampal `https://xxxx.netlify.app` (tanpa garis condong di hujung) > **Save**. Perubahan boleh ambil beberapa minit.

## Ujian pemasangan (Fasa 0)

Buka URL Netlify.

| Semak | Hasil |
|-------|-------|
| Laman terbuka dengan kad "Institut Kanser Negara" dan butang log masuk Google | ya |
| Baris kecil di bawah: "Sambungan ke server: OK (fasa-3)" | ya |
| Sheet ada 8 tab, 11 wad, 9 alasan, 1 admin | ya (langkah 6) |
| `ujiSetup`: SEMUA LULUS | ya (langkah 11) |

---

## Bahagian E. Naik taraf daripada versi lama (hanya jika sudah deploy)

Data dalam Sheet kekal. Fasa 2 dan 3 tidak menambah tab atau lajur baharu, jadi `setupSystem` tidak perlu dijalankan semula.

17. Di Apps Script, padam kandungan `Code.gs`, tampal `Code.gs` **versi terkini**. Save.
18. Pilih fungsi **`ujiSetup`** > **Run** sekali. Jika Google minta kebenaran baharu ("Connect to an external service"), benarkan. Tanpa kebenaran ini log masuk akan gagal.
19. **Deploy > Manage deployments** > ikon pensel (Edit) pada deployment sedia ada > **Version: New version** > **Deploy**. URL `/exec` **kekal sama**.
20. Semak URL `/exec` dalam pelayar: kini `"versi":"fasa-3"`.
21. Salin `config.js` anda yang sudah diisi ke dalam folder `frontend` terkini, kemudian seret folder itu ke **Deploys** laman Netlify yang sama supaya URL kekal. Jika URL berubah, tambah URL baharu di langkah 16.

### Ujian Fasa 1 (ikut IPD seksyen 6)

| Ujian | Cara | Lulus bila |
|-------|------|-----------|
| Admin masuk | Log masuk dengan akaun yang jalankan `setupSystem` | Masuk, menu penuh (Dashboard, Borang, Pesakit, Import, Tetapan, Pengguna, Audit) |
| Tambah Pemerhati | Menu **Pengguna > Tambah Pengguna**, masukkan e-mel Google kedua anda, role Pemerhati | Dalam 1 minit, akaun itu boleh log masuk dan hanya nampak Dashboard, Borang Bulanan, Borang Tahunan |
| E-mel tak berdaftar | Log masuk dengan akaun Google yang tiada dalam senarai | Skrin "Akses Ditolak"; tab `AuditLog` ada baris `LOGIN_DITOLAK` |
| Nyahaktif | Admin nyahaktifkan Pemerhati tadi, cuba log masuk atau guna sesi sedia ada | Ditolak |
| Admin terakhir | Cuba nyahaktif atau turunkan role satu-satunya Admin | Ditolak dengan mesej jelas |
| Log keluar | Tekan **Log keluar**, tekan Back pada pelayar | Tidak boleh masuk semula tanpa log masuk |
| Nama `=1+1` | Tambah pengguna dengan nama `=1+1` | Dalam Sheet, sel `nama` papar teks `=1+1`, bukan `2` |

Semua baris di atas perlu diuji dengan akaun Google sebenar; lain-lain (token luput, rate limit, akses terus ke API) telah diuji secara automatik dan boleh diulang dengan `npm test`.

### Ujian Fasa 2 (Tetapan Wad dan Alasan)

Log masuk sebagai Admin.

| Ujian | Cara | Lulus bila |
|-------|------|-----------|
| Nama wad dan pegawai | **Tetapan Wad** > **Ubah** pada 5A > tukar nama paparan, isi Pegawai 2026 > **Simpan** | Jadual terus dikemas kini; tab `PegawaiWad` ada baris 5A, 2026 |
| Nama hospital | Ubah nama > **Simpan nama** > muat semula halaman dan log masuk semula | Nama baharu kekal |
| Susunan wad | Tekan anak panah naik atau turun | Susunan kekal selepas muat semula |
| Alasan baharu | **Tetapan Alasan** > **Tambah Alasan** | Muncul di hujung senarai; tab `Alasan` ada `A-10` |
| Nyahaktif alasan | **Ubah** > buang tanda "Alasan aktif" > **Simpan** | Status "Dinyahaktifkan"; barisnya masih ada dalam Sheet |
| Jejak audit | Buka tab `AuditLog` | Ada baris `WAD_UBAH` dan `ALASAN_UBAH` |
| Pemerhati | Log masuk sebagai Pemerhati | Tiada menu Tetapan |

### Ujian Fasa 3 (Entri Pantas dan Senarai Pesakit)

Guna **nama dan MRN rekaan** sahaja semasa menguji. Log masuk sebagai Admin.

| Ujian | Cara | Lulus bila |
|-------|------|-----------|
| 20 rekod dalam 5 minit | **Entri Pantas**: pilih wad, tarikh dan status lalai, taip 20 rekod (Enter untuk ke baris seterusnya), **Simpan semua** | Mesej "20 rekod disimpan", siap dalam kurang 5 minit |
| Pendua | Masukkan semula satu MRN yang sama, wad dan tarikh sama | Ditolak: "Rekod ini sudah wujud pada ..." |
| Semua atau tiada | Simpan beberapa baris dengan satu baris **Tidak Diberi** tanpa alasan | Baris itu ditanda merah; tiada satu pun disimpan |
| Lain-lain | Pilih alasan "Lain-lain (nyatakan)" tanpa catatan | Ditolak |
| Cari dan ubah | **Senarai Pesakit**: cari ikut MRN, ubah status | Status baharu dipapar |
| Padam | Padam satu rekod | Hilang daripada senarai; dalam tab `Pesakit` baris masih ada dengan `is_deleted` = TRUE |
| Formula | Masukkan nama `=1+1` | Dalam Sheet, sel papar teks `=1+1`, bukan `2` |
| Jejak audit | Buka tab `AuditLog` | Ada `PESAKIT_TAMBAH`, `PESAKIT_EDIT`, `PESAKIT_PADAM`, tanpa nama atau MRN |

Selepas ujian, padam baris ujian dalam tab `Pesakit` (klik kanan > Delete rows, jangan padam baris tajuk) supaya data rekaan tidak masuk dalam borang.

---

## Masalah biasa

| Gejala | Punca dan penyelesaian |
|--------|------------------------|
| `Error 400: origin_mismatch` bila tekan butang Google | URL Netlify belum ditambah di **Authorized JavaScript origins** (langkah 16), atau ada garis condong di hujung. Tunggu beberapa minit selepas Save. |
| Butang Google tak muncul, mesej "Tak dapat memuatkan Log Masuk Google" | Rangkaian menyekat `accounts.google.com`. Cuba rangkaian lain. |
| "Sambungan ke server" gagal / ralat CORS | `API_URL` salah, atau deployment bukan **Anyone**. Buka URL `/exec` terus dalam pelayar (langkah 13). |
| Selepas kemas kini kod, ragam lama kekal | Anda mencipta **New deployment** (URL baharu) atau lupa **New version**. Guna **Manage deployments > Edit > New version**. |
| Log masuk: "Sistem belum dikonfigurasi" | `google_client_id` dalam tab `Tetapan` kosong (langkah 10). |
| Log masuk: Google ok tetapi "Akses Ditolak" | E-mel belum didaftarkan atau dinyahaktif dalam tab `Pengguna`. |
| Akaun Gmail biasa (External) tak boleh log masuk | Tambah e-mel itu sebagai **Test user** atau **Publish app** (langkah 8). |

Jangan sekali-kali "Publish to web" tab `Pesakit` atau fail ini. Kongsi Sheet hanya dengan pemilik. Pastikan sekurang-kurangnya **dua** Admin aktif dan dua pemilik akses Sheet supaya sistem tidak terkunci.
