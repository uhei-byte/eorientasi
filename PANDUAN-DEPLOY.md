# Panduan Pemasangan: e-Orientasi HMI (klik demi klik)

Versi 1.0 (semua fasa). Buat dengan **akaun Google kerajaan IKN yang akan memiliki sistem**, bukan akaun developer. Skrin Google dan Netlify kadang-kadang berubah sedikit; jika tak jumpa butang, tangkap skrin dan tanya.

Anda tidak perlu memasang apa-apa pada komputer. Semua dibuat dalam pelayar.

| Tahap | Apa | Anggaran masa |
|-------|-----|---------------|
| A | Google Sheet dan Apps Script | 10 minit |
| B | OAuth Client ID (untuk butang "Log masuk dengan Google") | 10 minit |
| C | Terbitkan API (Web App) | 3 minit |
| D | Terbitkan laman di Netlify | 10 minit |
| E | Log masuk pertama dan tetapan | 10 minit |
| F | Masukkan data lama | 15 minit |
| G | Backup dan penutup | 5 minit |

---

## Tahap A. Google Sheet dan Apps Script

1. Buka <https://sheets.new>. Namakan fail **`e-Orientasi HMI IKN DB`** (klik tajuk di kiri atas).
2. Menu **Extensions > Apps Script**. Satu tab baharu terbuka.
3. Dalam tab lain, buka repo GitHub ini > folder `apps-script` > `Code.gs`. Klik ikon **Copy raw file** (dua segi empat, atas kanan fail).
4. Kembali ke Apps Script. Klik dalam kod, tekan **Ctrl+A** kemudian **Ctrl+V** (ganti semua). Klik ikon **Save** (disket).
5. Klik ikon gear **Project Settings** > tandakan **Show "appsscript.json" manifest file in editor**. Kembali ke **Editor**, buka `appsscript.json`, ganti semua kandungannya dengan `apps-script/appsscript.json` dari repo. Save.
6. Di bar atas editor, pilih fungsi **`setupSystem`** > **Run**.
   - **Review permissions** > pilih akaun anda > jika ada amaran "Google hasn't verified this app": **Advanced** > **Go to ... (unsafe)** > **Allow**. Amaran ini normal untuk skrip milik sendiri.
   - Tunggu log **SETUP SELESAI**.
7. Kembali ke tab Sheet. Pastikan ada 8 tab: `Pengguna`, `Wad`, `PegawaiWad`, `Alasan`, `Pesakit`, `KiraanLama`, `Tetapan`, `AuditLog`. Tab `Wad` ada 11 baris, `Alasan` 9 baris, `Pengguna` ada e-mel anda sebagai `ADMIN`.

> `setupSystem` selamat dijalankan semula. Ia tidak memadam atau menulis ganti data.

## Tahap B. OAuth Client ID

8. Buka <https://console.cloud.google.com> (akaun yang sama). Atas kiri, klik pemilih projek > **New project** > nama `e-Orientasi HMI` > **Create**. Pastikan projek itu dipilih.
9. Menu **APIs & Services > OAuth consent screen** (antara muka baharu: **Google Auth Platform**).
   - Isi nama aplikasi `e-Orientasi HMI` dan e-mel sokongan.
   - Audience: **External**.
   - Selepas siap, klik **Publish app** supaya pengguna tidak perlu didaftar sebagai "Test user". Skop asas (e-mel, profil) tidak memerlukan semakan Google. Siapa boleh guna sistem tetap ditentukan oleh senarai **Pengguna** dalam sistem.
10. **Credentials > Create credentials > OAuth client ID** (antara muka baharu: **Clients > Create client**). Application type **Web application**, nama `e-Orientasi HMI web`. Biarkan **Authorized JavaScript origins** kosong dahulu (langkah 21). Klik **Create** dan **salin Client ID** (berakhir `.apps.googleusercontent.com`). Client secret tidak diperlukan.
11. Kembali ke Sheet, tab **`Tetapan`**. Pada baris `google_client_id`, lajur `nilai`, tampal Client ID, tekan Enter.
12. Kembali ke Apps Script, pilih fungsi **`ujiSetup`** > **Run**. Semua baris mesti **LULUS**, termasuk `Teks seperti "=1+1", "00123" dan tarikh kekal teks`, dan diakhiri **UJI SETUP: SEMUA LULUS**. Jika ada yang GAGAL, berhenti dan tangkap skrin log.

## Tahap C. Terbitkan API (Web App)

13. Di Apps Script: **Deploy > New deployment** > ikon gear sebelah "Select type" > **Web app**.
    - Description: `v1.0`
    - Execute as: **Me**
    - Who has access: **Anyone**
    - **Deploy**, kemudian **salin Web app URL** (berakhir `/exec`).
14. Buka URL `/exec` itu dalam tab baharu. Anda mesti nampak:
    `{"ok":true,"data":{"sistem":"e-Orientasi HMI","versi":"1.0"}}`
    Jika diminta log masuk, "Who has access" bukan **Anyone** atau dasar Workspace menyekatnya.

## Tahap D. Laman di Netlify

15. Buka repo GitHub > `frontend/config.js` > ikon pensel (**Edit this file**). Isi dua nilai, kemudian **Commit changes**:
    ```js
    window.APP_CONFIG = {
      API_URL: 'https://script.google.com/macros/s/XXXX/exec',
      GOOGLE_CLIENT_ID: 'NNNN.apps.googleusercontent.com'
    };
    ```
    Kedua-duanya bukan rahsia (pelayar memang boleh melihatnya). Keselamatan dijaga oleh server, yang menolak sesiapa yang tiada dalam senarai Pengguna.
16. Buka <https://app.netlify.com> dan log masuk dengan **GitHub** (akaun pemilik repo). Daftar percuma jika belum ada akaun.
17. **Add new site** (atau **Add new project**) > **Import an existing project** > **GitHub**.
18. Benarkan Netlify mengakses repo `eorientasi`, kemudian pilih repo itu.
19. Biarkan **Build command** kosong. **Publish directory** mesti `frontend` (sudah ditetapkan oleh `netlify.toml`). Klik **Deploy**.
20. Salin URL laman (contoh `xxxx.netlify.app`). Nama boleh ditukar di **Site configuration > Change site name**. Tukar sekarang jika mahu, sebelum langkah 21.
21. Google Cloud > **Credentials** > klik Client ID tadi > **Authorized JavaScript origins > Add URI** > tampal `https://xxxx.netlify.app` (tanpa `/` di hujung) > **Save**. Boleh ambil beberapa minit untuk berkuat kuasa.

Selepas ini, setiap perubahan yang dikomit ke GitHub diterbitkan secara automatik ke laman yang sama.

> Cara lain tanpa GitHub: muat turun repo (**Code > Download ZIP**), ekstrak, isi `config.js`, seret folder `frontend` ke <https://app.netlify.com/drop>.

## Tahap E. Log masuk pertama dan tetapan

22. Buka URL Netlify. Butang **Log masuk dengan Google** mesti kelihatan kemas. Log masuk dengan akaun yang menjalankan `setupSystem`.
23. **Pengguna > Tambah Pengguna**: tambah **seorang Admin kedua** (supaya sistem tidak terkunci) dan Pemerhati (contoh Tuan Madya).
24. **Tetapan Wad**: semak nama hospital, semak 11 wad, dan untuk setiap wad klik **Ubah** untuk isi **Pegawai Bertanggungjawab** bagi tahun 2025 dan 2026. Nama ini tercetak pada borang.
25. **Tetapan Alasan**: semak 9 alasan cadangan. Ubah atau nyahaktifkan mengikut amalan wad.

## Tahap F. Masukkan data lama

26. **Import Data > Kiraan harian lama (Excel)**: pilih fail borang Excel lama. Semak wad, tahun dan jumlah setiap bulan berbanding fail asal, kemudian **Sahkan import**. Ulang untuk setiap fail wad.
27. **Import Data > Senarai pesakit (CSV)**: daripada pangkalan data lama, **File > Download > Comma-separated values (.csv)**, kemudian muat naik. Semak pratonton. Tarikh mesti format `DD/MM/YYYY`. Jika ada baris bermasalah, betulkan fail asal dan pratonton semula.
    Untuk laporan bulanan daripada sistem hospital ("Data Patient Muslim By Ward"), guna **Import Data > Laporan hospital bulanan (Excel)**: simpan fail sebagai `.xlsx` dahulu. Lihat [MANUAL.md](MANUAL.md).
28. Penting: bagi mana-mana **wad dan bulan yang ada rekod pesakit**, borang dikira daripada rekod pesakit sahaja, bukan daripada kiraan Excel lama. Selepas import, bandingkan **Borang Bulanan** dengan fail asal untuk bulan yang bertindih.
29. **Senarai Pesakit**: tapis status **Belum Ditetapkan** dan tetapkan status sebenar. Selagi ada, sistem memaparkan amaran "% belum muktamad".
30. Padam fail CSV yang dimuat turun daripada komputer (ia mengandungi nama pesakit).
31. **Nyahterbit CSV awam lama**: buka fail pangkalan data asal > **File > Share > Publish to web** > **Published content & settings** > **Stop publishing**. Kemudian cuba buka pautan CSV lama dalam tetingkap inkognito; ia mesti tidak lagi berfungsi.

## Tahap G. Backup dan penutup

32. **Audit dan Backup > Backup sekarang**. Semak di <https://drive.google.com>: folder `Backup e-Orientasi HMI` ada satu salinan. Jangan kongsi folder itu (ia mengandungi data pesakit). Backup mingguan berjalan automatik.
33. Pastikan Sheet **tidak dikongsi** dengan sesiapa selain pemilik dan admin teknikal yang dilantik.
34. *(Disyorkan)* Jadikan repo GitHub **Private**: **Settings > General > Change repository visibility**. Netlify tetap berfungsi.
35. Jalankan senarai semak dalam [UAT.md](UAT.md) bersama client, dan beri [MANUAL.md](MANUAL.md) kepada pengguna.

---

## Mengemas kini sistem kemudian

- **Frontend**: komit ke GitHub, Netlify terbit sendiri.
- **Backend** (`Code.gs` berubah): tampal versi baharu di Apps Script, Save, jalankan `ujiSetup`, kemudian **Deploy > Manage deployments > pensel > Version: New version > Deploy**. URL `/exec` kekal. Jangan guna **New deployment** (URL akan bertukar).

## Masalah biasa

| Gejala | Punca dan penyelesaian |
|--------|------------------------|
| `Error 400: origin_mismatch` | URL Netlify belum ditambah di **Authorized JavaScript origins** (langkah 21), atau ada `/` di hujung. Tunggu beberapa minit. |
| Butang Google tak muncul | Rangkaian menyekat `accounts.google.com`. Cuba rangkaian lain. |
| Log masuk gagal: "tak dapat menghubungi server" | `API_URL` dalam `config.js` salah, atau deployment bukan **Anyone**. Buka URL `/exec` terus (langkah 14). |
| Kod backend baharu tak berkesan | Belum pilih **New version** semasa deploy. |
| "Sistem belum dikonfigurasi" | `google_client_id` dalam tab `Tetapan` kosong (langkah 11). |
| "Akses Ditolak" | E-mel belum ada dalam **Pengguna**, atau dinyahaktifkan. |
| Akaun Gmail biasa tak boleh log masuk | Aplikasi masih "Testing": klik **Publish app** (langkah 9). |
| Netlify tunjuk "Page not found" | **Publish directory** bukan `frontend` (langkah 19). |

Jangan sekali-kali "Publish to web" fail Sheet ini.
