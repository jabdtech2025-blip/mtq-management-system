# Perbaikan Hasil Audit — Manajemen MTQ

**Tanggal:** 14 Desember 2026
**Dasar:** `main` commit `d5a4168` ("refactor(ui): update modal implementations to match design system", 14 Des 2026 13.28 WIB) — sama persis dengan ekspor AI Studio Anda
**Branch:** `perbaikan-audit-v2` (10 commit di atas `d5a4168`)
**Versi:** 1.0.0

## Ringkasan

| Pemeriksaan | Sebelum | Sesudah |
|---|---|---|
| TypeScript (`npm run lint`) | lulus | lulus |
| Tes unit/integrasi/database (`npm test`) | 199/199 | **209/209** (+10 tes regresi baru) |
| Tes E2E Playwright (Mode Demo, desktop + iPad) | — | **64 lulus**, 8 dilewati (butuh akun Supabase asli) |
| Halaman publik di ponsel (landing, panduan, privasi, live) | area sentuh kecil | lolos |
| `npm audit --omit=dev --audit-level=high` (gerbang CI) | **gagal** (3 high) | **lulus** |
| Lebar halaman di ponsel 375 px (10 halaman admin) | 6 halaman melebar ke 513–809 px | semua 375 px |
| Layout shift (CLS) maksimal, 30 kombinasi halaman × ukuran | 0,57 | **0,026** |
| Precache PWA di kunjungan pertama | 3,7 MB | **2,2 MB** |
| Kolom/tombol tanpa label (pembaca layar) | 7 halaman | 0 |

## Status per temuan

| No | Temuan | Status | File utama |
|---|---|---|---|
| 1 | File internal & arsip source code bisa diunduh publik | ✅ Dihapus dari `public/` dan repo. **Pengaman otomatis:** karena AI Studio menaruh lampiran di `public/assets/aistudio/`, folder itu kini selalu dibuang dari hasil build (`scripts/postbuild.mjs`) dan dari cache PWA, walaupun di AI Studio filenya terisi lagi. Sudah diuji dengan file tiruan. Tes AF-01 menjaga pengaman ini | `public/assets/aistudio/` (dihapus), `docs/internal/` (dihapus), `scripts/postbuild.mjs`, `vite.config.ts` |
| 2 | Data demo tampil sekilas sebelum data asli | ✅ State awal di mode live kosong; layar "Memuat data penyelenggara…" sampai data siap, dengan tombol "Muat ulang" bila lebih dari 15 detik | `src/context/MtqContext.tsx`, `src/App.tsx` |
| 3 | 6 halaman melebar di ponsel | ✅ 15 kepala tabel diberi `relative` + pengaman CSS global | 8 file komponen, `src/index.css` |
| 4 | Data dimuat dua kali (54 permintaan) | ✅ `INITIAL_SESSION` tidak lagi memicu muat kedua; langganan auth dibuat sekali; pindah tenant tetap memuat ulang | `src/context/MtqContext.tsx` |
| 5 | Error palsu di Sesi Live | ✅ Tidak memuat sebelum tenant valid; error lama dihapus setelah berhasil | `src/components/live/LiveScoringControlView.tsx` |
| 6 | Header keamanan belum ada | ✅ Anti-iframe, nosniff, Referrer-Policy, Permissions-Policy, HSTS, CSP dasar. CSP lengkap sebagai *Report-Only* (lihat catatan) | `vercel.json`, `public/_headers` |
| 7 | CI gagal karena npm audit | ✅ `ws` hilang bersama `@google/genai`; `unzipper` & `uuid` versi aman via `overrides`. Sisa: 1 celah *moderate* (`glob`, hanya di Node, tidak ikut ke browser) | `package.json`, `package-lock.json` |
| 8 | Layout melompat (CLS) | ✅ Akar masalah nomor 2 diperbaiki; Rekap Nilai & Hasil mengukur/menetapkan pilihan sebelum layar digambar | `RekapNilaiView.tsx`, `HasilKelulusanView.tsx` |
| 9 | Render ulang berlebih (pilihan A) | ✅ Versi aman: muat ulang yang isinya sama tidak lagi mengganti state, jadi layar tidak di-render ulang. Pemecahan total `MtqContext` belum dikerjakan (sesuai pilihan A) | `src/context/MtqContext.tsx` |
| 10 | Bundle berat | ✅ `exceljs` tidak di-precache, disimpan saat pertama dipakai | `vite.config.ts` |
| 11 | Sitemap/robots domain lama | ✅ Semua ke `https://mtqsystem.web.id`; halaman aplikasi & `/live/` di-disallow | `public/sitemap.xml`, `public/robots.txt` |
| 12 | Canonical vs www, soft 404 | ✅ 404 asli: rute aplikasi didaftarkan di `vercel.json`, alamat lain dapat `404.html`. ⚠️ Pengalihan domain perlu Anda atur di Vercel (lihat di bawah) | `vercel.json`, `scripts/postbuild.mjs` |
| 13 | README tidak sinkron | ✅ Daftar 28 migrasi lengkap + Checklist Deploy Produksi | `README.md` |
| 14 | Istilah teknis di UI | ✅ "Tersambung ke server" (detail teknis tetap di halaman Kesehatan Platform) | `src/utils/friendlyStatus.ts`, `TopHeader.tsx` |
| 15 | Kolom cari & dropdown tanpa label | ✅ `Input` otomatis memakai placeholder sebagai label; 13 dropdown diberi label | `src/components/ui/Input.tsx` + 8 file |
| 16 | Tombol/tautan terlalu kecil | ✅ Minimal 40 px (Tambah babak, Lihat di Monitoring/Rekap, footer landing & halaman publik) | `MasterDataView.tsx`, `HasilKelulusanView.tsx`, `LandingPage.tsx`, `PublicPage.tsx` |
| 17 | Tombol ikon tanpa nama | ✅ 3 tombol "Tutup pesan" diberi label (area sentuh juga diperbesar) | `MasterDataView.tsx`, `BankSoalView.tsx`, `KafilahPesertaView.tsx` |
| 18 | Dependensi tak terpakai & sisa AI Studio | ✅ Dihapus; `.env.example` dirapikan; kemampuan Gemini di `metadata.json` dikosongkan. Alat build dipindah ke `devDependencies` | `package.json`, `.env.example`, `metadata.json` |
| 19 | Kebersihan repo | ✅ `untitled.tsx`, `dev-dist/`, `bun.lock` (lockfile ganda yang sudah basi) dihapus | — |
| 20 | Warna tema & versi | ✅ `#06201F` di manifest & HTML; versi `1.0.0`; `CHANGELOG.md` | `vite.config.ts`, `package.json` |

## Penggabungan dengan perubahan terbaru Anda

Perbaikan diterapkan di atas versi terbaru Anda (21 file yang Anda ubah sejak `bf91e7b`, termasuk `plainError.ts`). Hanya ada **1 bentrokan**, di `KafilahPesertaView.tsx` (form Status Grup). Di sana **versi Anda yang dipakai**, karena labelnya sudah membungkus `<select>`, jadi sudah benar untuk pembaca layar. Selebihnya hanya menambah `relative`, `aria-label`, dan ukuran area sentuh. Tidak ada baris perubahan Anda yang dihapus.

## Yang tetap harus Anda lakukan sendiri

1. **Supabase → Authentication → Sign In / Providers:** pastikan "Allow new users to sign up" = **off**.
2. **Vercel → Settings → Domains:** jadikan `mtqsystem.web.id` (tanpa www) domain utama dan alihkan `www.mtqsystem.web.id` ke sana. Saat ini kebalikannya, sehingga canonical tidak cocok. *Jangan* menambahkan pengalihan ini di `vercel.json`, karena bisa terjadi pengalihan berputar.
3. **Layar Live event Test** (`/live/LPTQ-MIIJ-TEST`) masih aktif dan bisa dibuka publik. Hentikan dari menu Sesi Live bila tidak disengaja.
4. **Deployment lama** `mtq-management-system.vercel.app`: bila masih hidup, file internal lama masih bisa diunduh di sana. Hapus deployment itu, atau pastikan ia ikut ter-deploy ulang dari branch ini.
5. **CSP lengkap:** setelah satu event berjalan tanpa laporan pelanggaran "Content-Security-Policy-Report-Only" di konsol browser, pindahkan isinya ke header `Content-Security-Policy` di `vercel.json`. Ini sengaja tidak langsung diwajibkan, supaya tidak ada fitur yang terblokir tanpa sempat diuji.

## Yang belum bisa saya uji langsung

- **Nomor 2, 4, 5 di mode live** (data demo sekilas, muat ganda, error Sesi Live). Perbaikannya diverifikasi lewat review kode, tes regresi AF-06 s/d AF-08, dan E2E di Mode Demo. Lingkungan saya tidak bisa terhubung ke Supabase Anda. **Setelah deploy, saya bisa mengecek ulang di situs live** (jumlah permintaan, CLS, pesan Sesi Live).
- **Header keamanan & 404** baru aktif di Vercel. Tes AF-04 memastikan semua rute aplikasi terdaftar, tetapi tetap cek beberapa halaman setelah deploy.
- **Lembar penilaian hakim** di perangkat sungguhan, Safari iPhone, internet lambat, dan banyak hakim menilai bersamaan.

## Cara menerapkan

**Cara A: unggah zip ke AI Studio** (strukturnya sama dengan ekspor AI Studio: semua file di akar, tanpa folder pembungkus). Ganti isi proyek dengan isi zip, lalu push ke GitHub dari AI Studio seperti biasa. File yang dihapus (`public/assets/aistudio/`, `docs/internal/`, `dev-dist/`, `untitled.tsx`, `bun.lock`) perlu ikut dihapus di AI Studio; kalau tidak terhapus, pengaman build tetap mencegah `public/assets/aistudio/` ter-deploy.

**Cara A2: pakai isi zip di komputer (Git Bash)**

```bash
cd /path/ke/repo/mtq-management-system   # repo Anda, di main d5a4168
git checkout -b perbaikan-audit-v2
# salin isi zip menimpa folder ini, hapus file yang tidak ada di zip, lalu:
git add -A && git commit -m "Perbaikan hasil audit"
npm ci && npm test && npm run build
git push -u origin perbaikan-audit-v2
```

Lalu buka GitHub → buat Pull Request dari `perbaikan-audit-v2` ke `main` → Merge. Vercel akan deploy otomatis.

**Cara B: patch (paling rapi, 10 commit beserta pesannya)**

```bash
cd /path/ke/repo/mtq-management-system
git checkout main && git pull
git checkout -b perbaikan-audit-v2
git am --keep-cr /path/ke/mtq-perbaikan-audit-v2.patch   # 10 commit beserta pesannya
npm ci && npm test && npm run build
git push -u origin perbaikan-audit-v2
```

Bila `git am` gagal karena `main` Anda sudah berubah lagi setelah `d5a4168`, jalankan `git am --abort` lalu kabari saya.

> **Catatan:** `bun.lock` dihapus, sehingga Vercel akan memakai `npm` dengan `package-lock.json`. Bila di pengaturan Vercel perintah install di-set manual ke `bun install`, ubah ke `npm ci` atau kosongkan.
