# e-Orientasi HMI Pesakit (IKN)

Dibina mengikut `docs/06-IPD.md`. **Status: versi 1.0, Fasa 0 hingga 7 dibina dan diuji di atas tiruan Google. Belum diuji dengan Google sebenar dan belum UAT.**

| Folder / fail | Fungsi |
|---------------|--------|
| `apps-script/Code.gs` | Seluruh backend. Paste ke Apps Script. |
| `apps-script/appsscript.json` | Manifest (zon masa, tetapan Web App). Pilihan tetapi disyorkan. |
| `frontend/` | Laman web. Netlify terbit folder ini (`netlify.toml`). Isi `config.js` dahulu. |
| `PANDUAN-DEPLOY.md` | Langkah pemasangan klik demi klik. |
| `MANUAL.md` | Manual ringkas Admin dan Pemerhati. |
| `UAT.md` | Senarai semak ujian bersama client. |
| `docs/` | PRD, TRD, AFD, DBD, BSD, IPD. **Tidak dikomit** ke repo public (mengandungi nama sebenar). |
| `tests/` | Ujian automatik (`npm test`). Backend diuji di atas tiruan Google (`tests/mock-gas.js`). |
| `tools/dev-server.js` | Pelayan lokal untuk cuba UI tanpa akaun Google (`npm run dev`, buka http://127.0.0.1:5173). Data dalam memori, Google Sign-In ditiru. |

## Ujian

```
npm test
```

Memerlukan Node 20+. Tiada `npm install` (tiada kebergantungan).

## Fungsi

Log masuk Google dengan role Admin dan Pemerhati, Entri Pantas dan senarai pesakit, tetapan wad dan alasan, borang KKM bulanan dan tahunan (cetak A4 dan Excel), dashboard, import CSV dan Excel kiraan lama, audit log dan backup mingguan.
