# Senarai Semak UAT e-Orientasi HMI

Jalankan selepas pemasangan, bersama Admin dan Tuan Madya. Guna **nama dan MRN rekaan** untuk ujian yang menambah rekod, dan padamkannya selepas itu (Senarai Pesakit > Padam).

| # | Ujian | Lulus bila | Lulus? |
|---|-------|-----------|--------|
| 1 | Admin log masuk | Menu penuh dipapar | |
| 2 | Pemerhati log masuk | Hanya Dashboard, Borang Bulanan, Borang Tahunan | |
| 3 | E-mel tak berdaftar | "Akses Ditolak"; ada `LOGIN_DITOLAK` dalam Audit | |
| 4 | Nyahaktifkan Pemerhati | Sesi dan log masuknya ditolak | |
| 5 | Nyahaktifkan satu-satunya Admin | Ditolak dengan mesej jelas | |
| 6 | Log keluar, tekan Back | Tidak masuk semula tanpa log masuk | |
| 7 | Entri Pantas 20 rekod | Siap bawah 5 minit, "20 rekod disimpan" | |
| 8 | Rekod pendua | Ditolak | |
| 9 | Tidak Diberi tanpa alasan | Ditanda merah, tiada apa disimpan | |
| 10 | Nama `=1+1` | Dalam Sheet kekal teks `=1+1` | |
| 11 | Ubah dan padam rekod | Senarai dikemas kini; baris masih ada dengan `is_deleted` TRUE | |
| 12 | Borang Bulanan lwn Excel asal | Jumlah harian dan bulanan sama | |
| 13 | Borang Tahunan lwn helaian RUMUSAN | 12 bulan dan jumlah sama | |
| 14 | Cetak Borang Bulanan | Satu halaman A4 landscape | |
| 15 | Muat turun Excel | Dibuka dalam Excel, susun atur sama, jumlah betul | |
| 16 | Dashboard | Kad sama dengan jumlah borang | |
| 17 | Telefon bimbit | Boleh baca dan guna tanpa skrol ke sisi (borang dan jadual boleh diskrol sendiri) | |
| 18 | Backup sekarang | Salinan muncul dalam folder Drive | |
| 19 | Audit | Tindakan direkod tanpa nama atau MRN pesakit | |
| 20 | Import laporan hospital (.xlsx) | Bilangan setiap wad sama dengan tapisan dalam Excel; rawatan harian dan ACCU tidak diambil | |
| 21 | Import laporan yang sama dua kali | Semua dilangkau sebagai pendua | |
| 22 | Tanda semua sebagai Diberi | Hanya rekod Belum Ditetapkan bagi wad dan bulan itu berubah | |

**Keputusan untuk client sahkan**
- % diberi = Diberi ÷ Dimasukkan × 100 (helaian RUMUSAN lama mengira (Diberi + Tidak Diberi) ÷ Dimasukkan, yang sentiasa 100%).
- Corak MRN dan senarai agama yang diterima.
- Senarai alasan.

Disemak oleh: ______________________  Tarikh: ______________
