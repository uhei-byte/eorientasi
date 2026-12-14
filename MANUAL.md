# Manual Ringkas e-Orientasi HMI

## Untuk semua pengguna

- Buka alamat sistem, tekan **Log masuk dengan Google**, pilih akaun yang didaftarkan.
- Sesi tamat selepas 30 minit tanpa kegiatan. Log masuk semula.
- Di komputer kongsi, tekan **Log keluar** selepas guna.

| Menu | Kegunaan |
|------|----------|
| Dashboard | Jumlah dimasukkan, diberi, tidak diberi dan % diberi. Pilih tahun, bulan, wad. Tukar trend Harian, Bulanan atau Tahunan. |
| Borang Bulanan | Borang KKM harian satu wad. **Cetak / PDF** atau **Muat turun Excel**. |
| Borang Tahunan | Rumusan Januari hingga Disember, satu wad atau semua wad. |

Semasa mencetak: pilih **Landscape**, kertas **A4**, skala **Default**, dan matikan "Headers and footers".

**Pemerhati** hanya melihat tiga menu di atas dan tidak boleh melihat nama atau MRN pesakit.

## Untuk Admin

**Kerja harian**
1. **Entri Pantas**: pilih wad, tarikh masuk dan status lalai. Taip nama dan MRN; **Enter** ke baris seterusnya. **Simpan semua**.
2. Untuk **Tidak Diberi**, alasan wajib. "Lain-lain" wajib catatan.
3. Jika ada satu baris salah, tiada apa disimpan. Betulkan baris bertanda merah dan simpan semula.

**Kemas kini rekod**: **Senarai Pesakit** > cari ikut nama atau MRN > ubah atau padam. Rekod yang dipadam hilang daripada borang tetapi kekal dalam Sheet.

**Import laporan hospital (setiap bulan)**
1. Buka laporan "Data Patient Muslim By Ward" dalam Excel, **File > Save As > Excel Workbook (*.xlsx)**.
2. **Import Data > Laporan hospital bulanan (Excel)**: pilih fail, pilih status, **Pratonton**.
3. Semak bilangan baris wad dan bilangan setiap wad, kemudian **Sahkan import**.
4. Hanya 11 wad diambil. Rawatan harian, ACCU dan PET-CT ditinggalkan. Pesakit yang pindah wad dikira bagi setiap wad.
5. Padam salinan .xlsx dari komputer selepas import (ia mengandungi nama pesakit).

**Hujung bulan**
1. Senarai Pesakit: ubah dahulu pesakit yang **Tidak Diberi** (dengan alasan).
2. Bakinya: pilih **satu wad, bulan dan tahun**, klik **Tanda semua sebagai Diberi**, sahkan. Hanya rekod "Belum Ditetapkan" berubah. Ulang bagi setiap wad.
3. Borang Bulanan: semak, kemudian cetak atau muat turun.

**Tetapan**: nama wad dan pegawai (Tetapan Wad), alasan (Tetapan Alasan), akaun (Pengguna). Sentiasa ada **dua Admin aktif**.

**Audit dan Backup**: lihat siapa buat apa. **Backup sekarang** sebelum perubahan besar; backup mingguan automatik, 8 salinan disimpan.

**Jangan**
- Jangan edit terus dalam Google Sheet, kecuali diminta oleh sokongan teknikal.
- Jangan kongsi Sheet atau folder backup, dan jangan "Publish to web".
- Jangan hantar senarai nama pesakit melalui sistem sembang.

**Pulihkan daripada backup** (admin teknikal): buka salinan dalam folder `Backup e-Orientasi HMI`, salin kandungan tab yang berkenaan ke fail asal (kekalkan baris tajuk). Jangan tukar fail asal dengan salinan, kerana Apps Script dan URL terikat pada fail asal.
