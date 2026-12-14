# Changelog

## 1.0.0 — 14 Desember 2026 (perbaikan hasil audit)

### Keamanan
- Catatan internal, tangkapan layar, dan arsip kode di `public/assets/aistudio/` dihapus (sebelumnya bisa diunduh publik). `docs/internal/` dikeluarkan dari repo.
- Header keamanan di `vercel.json` dan `public/_headers`: anti-iframe, nosniff, Referrer-Policy, Permissions-Policy, HSTS, dan CSP dasar. CSP lengkap dipasang sebagai Report-Only.
- `npm audit --omit=dev --audit-level=high` lulus lagi. Dependensi yang tidak dipakai dihapus (`express`, `@google/genai`, `dotenv`, `motion`); `overrides` untuk `unzipper` dan `uuid` pada `exceljs`.

### Bug & performa
- Data contoh (mockData) tidak lagi tampil sekilas di mode live. Ada layar "Memuat data penyelenggara…" sampai data asli siap.
- Data workspace tidak lagi dimuat dua kali saat aplikasi dibuka.
- Pesan palsu "Live scoring membutuhkan koneksi database" di halaman Sesi Live diperbaiki.
- Halaman tidak lagi melompat saat dibuka (Rekap Nilai, Hasil & Kelulusan, Dashboard).
- Muat ulang berkala/realtime yang tidak mengubah data tidak memicu render ulang.
- `exceljs` (~930 KB) tidak ikut diunduh di kunjungan pertama (precache PWA 3,7 MB → 2,2 MB).

### Tampilan & aksesibilitas
- Di ponsel, 6 halaman admin tidak lagi melebar ke samping (label `sr-only` di kepala tabel).
- Label status koneksi memakai bahasa awam ("Tersambung ke server").
- Kolom pencarian, filter, dan tombol tutup pesan diberi label untuk pembaca layar.
- Area sentuh tombol/tautan kecil diperbesar (≥ 40 px).

### SEO & lain-lain
- `sitemap.xml` dan `robots.txt` memakai `mtqsystem.web.id`; halaman aplikasi di-disallow.
- Alamat yang tidak dikenal kini mendapat status 404 asli di Vercel (`dist/404.html`).
- README: daftar migrasi lengkap dan checklist deploy. Warna tema diseragamkan. Versi 1.0.0.
- 10 tes regresi baru (`src/tests/auditFixes.test.ts`).
