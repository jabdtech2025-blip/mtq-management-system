# Changelog

## 1.2.0 — 15 Desember 2026 (audit UI/UX menyeluruh)

### Perbaikan bug
- **Filter Babak berulang:** di Kafilah & Peserta, daftar babak sebelumnya berisi semua babak dari semua cabang (mis. 5× "Penyisihan", 5× "Final"). Sekarang daftar babak mengikuti cabang terpilih dan setiap nama tampil sekali. Fungsi yang sama dipakai di Bank Soal, Kafilah & Peserta, Rekap, Monitoring, dan Hasil (`src/utils/stageOptions.ts`).
- **Panah ▲▼ di sebelah tab** (Windows): bilah tab lebih tinggi 1 px dari wadahnya sehingga muncul scrollbar vertikal. Diperbaiki di komponen Tabs untuk semua halaman.
- **Waktu di Log Aktivitas tampil "—"** untuk catatan berformat "2025-05-12 08:30:15 WIB". Kini terbaca sebagai waktu Jakarta.
- **Waktu sekarang** (sinkron terakhir, waktu finalisasi) kini selalu zona Asia/Jakarta dan berisi tanggal, bukan jam perangkat saja.

### Admin hanya memantau penilaian
- Monitoring Penilaian untuk admin: tombol "Mulai/Lanjut Menilai" diganti "Lihat Lembar" (atau "Belum ada nilai"), dengan keterangan "Hanya melihat". Lembar penilaian untuk admin tetap hanya baca.
- Database sudah menolak penulisan nilai oleh admin (RLS & fungsi finalisasi hanya untuk hakim pemilik lembar); kini dijaga tes database 82b.

### Label "Kafilah & Peserta"
- Menu, judul halaman, breadcrumb, judul tab browser, panduan, filter, tombol, pesan, dan template Excel memakai "Kafilah" (mengikuti pengaturan label event; bawaan "Kafilah"). Alamat halaman `/grup-peserta` dan nama kolom Excel lama tetap diterima.
- Tagline disamakan "Musabaqah Digital"; beranda & halaman publik memakai huruf Plus Jakarta Sans seperti aplikasi.

### Responsif ponsel, tablet, desktop
- Ponsel: tabel utama tampil sebagai kartu dengan tombol aksi 40 px (Bank Soal: Daftar Maqra & Penetapan, Monitoring/Peserta Saya, Pengguna & Hakim, tab Kafilah, Rekap, Hasil, Log). Tabel Master Data ditumpuk per baris dengan label.
- Tablet/laptop kecil: kolom aksi menempel di kanan (`TableScroll`), sehingga tombol Detail, Tolak, Hapus, Loloskan, dan Lihat Lembar tidak lagi terpotong. Kolom Kafilah digabung ke kolom Peserta di bawah 1280 px; tabel Hasil dipadatkan.
- Rekap Nilai: Nomor, Peserta, Nilai akhir, Status, dan Rincian menempel; kolom nilai per hakim digeser di tengah.
- Lembar penilaian di 1024–1279 px: menu samping otomatis diciutkan jadi ikon; tombol Simpan Penilaian menempel di bawah panel.
- Sesi Live di ponsel tidak lagi terpotong; teks "Pintasan panah" hanya tampil di perangkat dengan papan ketik/tetikus.
- Tab yang tidak muat diberi ujung memudar dan tombol geser.
- Tombol Master Data (Tambah Kategori, dll.) membungkus di ponsel; area klik kecil diperbesar.
- Mode Demo: menu samping tertutup otomatis setelah ganti akun di ponsel/tablet.

### Kerapian & konsistensi
- Teks keterangan abu-abu dipergelap (kontras ±4,8:1); teks di bawah 12 px dinaikkan (kecuali kepala tabel sesuai DESIGN.md).
- Format maqra seragam "QS. Maryam (19): 1–15 · Hal. 305–306" (dashboard, Rekap); potongan memakai tanda minus asli "−0.50" dan nol "0.00".
- Tombol Tolak berlabel teks (bukan ikon ✕). Istilah filter: "Selesai", "Sedang dinilai", "Gagal / ditolak".

### Tes
- 8 tes unit konsistensi UI (UI-01 s/d UI-08), 1 tes database (82b), 4 skenario E2E baru (`12-audit-uiux.spec.ts`); E2E lama disesuaikan.

## 1.1.0 — 15 Desember 2026 (Import Nomor Undian)

### Fitur baru
- **Bank Soal & Maqra → Import** kini berisi 4 pilihan: Import Soal Excel, Download Template Soal, Import Nomor Undian, Download Template Undian.
- **Download Template Undian:** berisi peserta per babak yang belum disahkan (Cabang, Babak, ID_Peserta, Nama_Lengkap, Grup, Nomor_Undian), lengkap dengan nomor yang sudah ada. Template mengikuti penyaring cabang/babak bila sedang dipilih. Kolom nomor berformat teks.
- **Import Nomor Undian:** modal dan cara kerjanya sama dengan Import Soal (ringkasan, detail baris ditolak, unduh laporan error, pratinjau). Satu berkas boleh berisi beberapa babak.
  - Peserta dicocokkan lewat ID_Peserta; bila kosong lewat nama persis (harus satu-satunya di babak itu).
  - Nomor kosong dilewati; nomor yang sama dengan sekarang tidak disimpan ulang.
  - Bila semua nomor satu babak berupa angka, lebarnya disamakan (1 → 01).
  - Ditolak: cabang/babak tidak dikenal, babak sudah disahkan, peserta tidak terdaftar, nama kembar, format salah, nomor kembar (termasuk dengan nomor lama peserta yang tidak ada di berkas).
  - Penilaian sudah berjalan → peringatan + dialog konfirmasi.
  - Disimpan lewat `importLotteryNumbersBatch` di MtqContext (pola sama dengan `importQuestionsBatch`): per babak memakai fungsi server yang sama dengan atur manual (cek kembar, kunci babak, log audit). Pesan hasil dan perilaku saat gagal sebagian sama dengan Import Soal.

### Perubahan tampilan
- Panel Nomor Undian (Bank Soal & Maqra → tab Nomor Undian) dirampingkan: deskripsi, tombol "Isi Berurutan", dan "Kosongkan Semua" dihapus. "Batalkan Perubahan" diganti tombol "Batal" yang hanya muncul saat ada perubahan belum disimpan.

### Perbaikan
- Menu Import di Bank Soal & Maqra tidak lagi terpotong di layar ponsel/tablet.

### Tes
- 11 tes unit impor nomor undian (LI-01 s/d LI-11, termasuk berkas .xlsx & CSV sungguhan), 1 tes database (tukar nomor dalam satu penyimpanan), 3 skenario E2E.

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
