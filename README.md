# e-Orientasi HMI Pesakit (IKN)

Dibina mengikut `docs/06-IPD.md`. **Status: Fasa 0 hingga 3 siap dan diuji (belum dengan Google sebenar). Fasa 4 menunggu pengesahan.**

| Folder / fail | Fungsi |
|---------------|--------|
| `apps-script/Code.gs` | Seluruh backend. Paste ke Apps Script. |
| `apps-script/appsscript.json` | Manifest (zon masa, tetapan Web App). Pilihan tetapi disyorkan. |
| `frontend/` | Seret folder ini ke Netlify Drop. Isi `config.js` dahulu. |
| `PANDUAN-DEPLOY.md` | Langkah klik demi klik dan senarai ujian pada Sheet sebenar. |
| `docs/` | PRD, TRD, AFD, DBD, BSD, IPD. **Tidak dikomit** ke repo public (mengandungi nama sebenar). |
| `tests/` | Ujian automatik (`npm test`). Backend diuji di atas tiruan Google (`tests/mock-gas.js`). |
| `tools/dev-server.js` | Pelayan lokal untuk cuba UI tanpa akaun Google (`npm run dev`, buka http://127.0.0.1:5173). Data dalam memori, Google Sign-In ditiru. |

## Ujian

```
npm test
```

Memerlukan Node 20+. Tiada `npm install` (tiada kebergantungan).

## Fasa

| Fasa | Status |
|------|--------|
| 0 Setup | Siap, diuji |
| 1 Log masuk, sesi, role, pengguna | Siap, diuji (belum diuji dengan Google sebenar) |
| 2 Tetapan wad dan alasan | Siap, diuji (belum diuji dengan Google sebenar) |
| 3 Pesakit dan Entri Pantas | Siap, diuji (belum diuji dengan Google sebenar) |
| 4 Borang bulanan/tahunan | Belum |
| 5 Import | Belum |
| 6 Dashboard | Belum |
| 7 Audit, backup, keselamatan, UAT | Belum (`backupMingguan` ialah stub sehingga Fasa 7) |
