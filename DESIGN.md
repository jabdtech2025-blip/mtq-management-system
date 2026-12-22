# DESIGN.md — Sistem Desain Manajemen MTQ

Dokumen ini adalah aturan tampilan untuk **seluruh** aplikasi: halaman admin, juri, superadmin, modal, dan komponen. Setiap perubahan UI wajib mengikuti dokumen ini. Kalau ada yang belum diatur di sini, tambahkan aturannya ke dokumen ini dulu, baru buat komponennya.

Keputusan yang sudah ditetapkan:
- **Satu warna utama: hijau zamrud** untuk semua peran. Halaman superadmin tidak lagi memakai ungu.
- **Semua halaman ikut standar ini**, termasuk Hasil & Kelulusan.
- Layar Live publik (`/live`) dan landing page memakai identitas visualnya sendiri dan **di luar cakupan** dokumen ini, kecuali aturan font.

---

## 1. Prinsip

1. **Tenang, tidak ramai.** Satu warna utama, latar abu sangat muda, kartu putih, dan sedikit garis.
2. **Seragam.** Komponen yang sama selalu punya ukuran, sudut, huruf, dan warna yang sama di mana pun dipakai.
3. **Hemat kata.** Tampilkan hanya yang dibutuhkan pengguna untuk bertindak, tanpa kalimat penjelasan yang tidak perlu.
4. **Data lebih dulu.** Tabel hanya berisi kolom penting. Detail lain pindah ke modal detail.
5. **Bahasa biasa.** Tidak ada istilah teknis atau kode internal di layar.

---

## 2. Token dasar

Sumber token: `src/index.css` (`@theme` dan `:root`). Pakai kelas Tailwind yang sesuai, jangan angka bebas seperti `rounded-[10px]` atau `text-[13.5px]`.

### 2.1 Warna

| Peran | Nilai | Kelas Tailwind |
|---|---|---|
| Utama (tombol utama, tab aktif, tautan) | `#065f46` | `bg-emerald-800`, hover `bg-emerald-900` |
| Aksen teks utama / tautan | `#047857` | `text-emerald-700` |
| Latar halaman | `#f8fafc` | `bg-slate-50` |
| Kartu / modal / tabel | `#ffffff` | `bg-white` |
| Latar lembut (kepala tabel, footer modal, segmented) | `#f8fafc` / `#f1f5f9` | `bg-slate-50` / `bg-slate-100` |
| Garis | `#e2e8f0` | `border-slate-200` |
| Garis isian | `#cbd5e1` | `border-slate-300` |
| Teks utama | `#0f172a` | `text-slate-900` |
| Teks kedua | `#475569` | `text-slate-600` |
| Teks redup / keterangan | `#64748b` | `text-slate-500` |
| Teks sangat redup (placeholder, "—") | `#94a3b8` / `#cbd5e1` | `text-slate-400` / `text-slate-300` |

Warna status (hanya untuk label status, kotak peringatan, dan angka potongan):

| Nada | Latar | Teks | Dipakai untuk |
|---|---|---|---|
| Hijau | `bg-emerald-50` | `text-emerald-800` | Selesai, Aktif, Lengkap, Terkunci, Lolos |
| Kuning | `bg-amber-50` | `text-amber-800` | Sedang berjalan, Menunggu hakim, Perlu verifikasi |
| Abu | `bg-slate-100` | `text-slate-700` | Belum dimulai, Nonaktif, Menunggu |
| Biru | `bg-sky-50` | `text-sky-800` | Informasi netral (mis. nama babak) |
| Merah | `bg-rose-50` | `text-rose-800` | Gagal, Ditolak, Gugur, hapus |

Aturan warna:
- **Tidak ada ungu, indigo, atau oranye** sebagai warna antarmuka. Prop `accent="purple"` pada `Button` dihapus.
- Angka potongan nilai memakai `text-rose-600` dan diawali tanda minus "−".
- Tidak ada teks berwarna selain tautan, status, dan potongan.

### 2.2 Font

| Jenis | Font | Pemakaian |
|---|---|---|
| Sans (semua teks) | **Plus Jakarta Sans** | Semua judul, isi, tombol, tabel |
| Mono | **JetBrains Mono** | **Hanya** kode: kode maqra (`MQ-TLW-01`), ID peserta (`TLW-001`), kode cabang/penyelenggara, nomor undian |
| Arab | Amiri / Scheherazade New (`.font-quran`) | Teks Al-Qur'an |

Huruf mono **tidak** dipakai untuk username, email, nomor HP, tanggal, jam, jumlah, nilai, rentang halaman, atau satuan ("poin", "pts", "temuan"). Angka di tabel cukup memakai `tabular-nums`.

### 2.3 Skala huruf

| Peran | Ukuran / tebal | Kelas |
|---|---|---|
| Judul halaman (H1) | 24px / 800 | `text-2xl font-extrabold tracking-tight` |
| Judul modal | 18px / 700 | `text-lg font-bold` (otomatis dari `Modal`) |
| Judul kartu / bagian | 16px / 700 | `text-base font-bold` |
| Judul bagian di dalam form | 13px / 700 | `ui.sectionTitle` |
| Label bagian kecil | 11px / 700, kapital, spasi 0.06em | `ui.sectionLabel` |
| Isi teks | 14px / 400 | `text-sm` |
| Isi tabel | 13px / 400 (nama 600) | `text-[13px]` (ditetapkan di komponen tabel) |
| Kepala kolom tabel | 11px / 700, kapital | lihat §4.6 |
| Label isian | 13px / 600 | `ui.label` |
| Keterangan / sub-baris | 12px / 400 | `text-xs text-slate-500` |
| Angka besar (kartu ringkasan) | 24px / 800 | `text-2xl font-extrabold tabular-nums` |

Hanya ukuran di atas yang boleh dipakai. Tebal huruf hanya 400, 600, 700, dan 800.

### 2.4 Kelengkungan sudut

| Elemen | Radius | Kelas |
|---|---|---|
| Bingkai modal | 20px | `rounded-2xl` |
| Kartu, panel, tabel, kotak info/peringatan | 16px | `rounded-lg` |
| Tombol (40px), isian, select, segmented luar, tile ikon besar | 12px | `rounded-md` |
| Tombol kecil (32px), chip, kotak cari kecil, segmented dalam, tile ikon ≤36px | 8px | `rounded-sm` |
| Label status (pill), avatar, titik | penuh | `rounded-full` |
| Checkbox | 5px | bawaan komponen |

### 2.5 Jarak

Pakai kelipatan 4px.

| Tempat | Nilai |
|---|---|
| Padding halaman | 32px desktop (`p-8`), 16px HP (`p-4`) |
| Jarak antar blok halaman | 20px (`space-y-5`) |
| Padding kartu | 16–20px (`p-4` / `p-5`) |
| Padding header/isi/footer modal | 20px × 24px (otomatis dari `Modal`) |
| Jarak antar isian | 12px (`gap-3`) |
| Sel tabel | 12px × 16px (`px-4 py-3`) |

### 2.6 Bayangan

- Kartu: tanpa bayangan atau `shadow-sm`.
- Modal: `shadow-2xl` (otomatis).
- Tombol utama: `shadow-sm`.
- Tidak ada bayangan berwarna atau bayangan tebal lain.

### 2.7 Ikon

- Hanya **lucide-react**.
- Ukuran 16px (`w-4 h-4`) di tombol dan tabel, 14px (`w-3.5 h-3.5`) di tombol kecil, dan 20px di header.
- Warna ikon mengikuti teks di sebelahnya.

---

## 3. Tata letak halaman

```
┌ Header (breadcrumb · Mode Demo · notifikasi) ───────────────┐
│ Judul halaman                          [Sekunder] [Utama]   │
│ Subjudul satu kalimat (opsional)                            │
│                                                             │
│ [Kartu ringkasan × 3–4]   (opsional)                        │
│ [Tab]                     (opsional)                        │
│ [Cari ........] [Filter] [Filter] [Filter]                  │
│ ┌ Tabel / daftar kartu ──────────────────────────────────┐  │
│ └────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

Aturan:
- **Judul halaman** memakai komponen `PageHeader`.
  - Judul singkat (≤ 4 kata), misalnya "Hasil & Kelulusan", bukan "Hasil Babak & Kelulusan (Kualifikasi)".
  - **Tidak ada label/badge di samping judul**, seperti "Superadmin Platform", "Platform Multi-Tenant", atau "5 Akun Terdaftar". Satu-satunya pengecualian: tombol bantuan **?** (v1.5.0), yang muncul otomatis lewat `PageHeader` bila halaman punya isi bantuan di `src/content/helpContent.ts`.
  - Subjudul maksimal satu kalimat ≤ 12 kata, atau konteks singkat seperti "Tilawah Dewasa Putra · Penyisihan". Boleh dihilangkan.
- **Tombol aksi halaman** ada di kanan judul: maksimal satu tombol utama dan dua tombol sekunder. Aksi lain masuk menu.
- **Bilah filter** diletakkan tanpa kartu pembungkus, satu baris, tinggi 40px. Kotak cari mengisi sisa ruang.
- **Lebar konten** maksimal 1280px (`max-w-7xl mx-auto`).
- Tidak ada blok penjelasan permanen di atas tabel. Penjelasan cukup di tooltip, keterangan isian, atau dokumentasi.

---

## 4. Komponen

Komponen bersama ada di `src/components/ui/`. Gaya kelas dasar ada di `src/components/ui/formStyles.ts` (`ui.*`, `pillClass`). **Jangan menulis gaya tombol/isian sendiri di halaman.** Pakai komponen atau `ui.*`.

### 4.1 Tombol

| Varian | Ukuran | Kelas / komponen | Pemakaian |
|---|---|---|---|
| Utama | 40px, `rounded-md`, 14px/600 | `<Button variant="primary">` / `ui.btnPrimary` | Satu aksi utama per layar/modal |
| Sekunder | 40px, `rounded-md`, putih bergaris | `<Button variant="secondary">` / `ui.btnSecondary` | Batal, Ekspor, aksi pendamping |
| Kecil | 32px, `rounded-sm`, 13px/600 | `<Button size="sm">` / `ui.btnSmall`, `ui.btnSmallPrimary` | Aksi di baris tabel |
| Ikon | 32×32px, `rounded-sm`, abu → hover `bg-slate-100` | `<Button variant="ghost" iconOnly size="sm">` | Edit/hapus di tabel; **wajib** `aria-label` dan `title` |
| Bahaya | 40px merah `bg-rose-700` | `<Button variant="danger">` | Hanya di dialog konfirmasi hapus |
| Tautan | teks `text-emerald-700` 13px/600 | `<button>` polos | "Lihat semua", "Buka kunci" |

Aturan:
- Teks tombol: kata kerja, huruf awal kapital, ≤ 3 kata, misalnya "Tambah Peserta", "Simpan", "Acak Sekarang".
- Ikon kiri opsional. Kalau dipakai, pakai di semua tombol sejenis.
- Ukuran 48px (`lg`) hanya untuk tombol utama di layar juri atau operator Live yang dipakai di tablet.
- Di baris tabel cukup **satu** tombol berlabel, misalnya "Detail" atau "Mulai Menilai", ditambah maksimal dua ikon. Lebih dari itu masuk menu "⋯".

### 4.2 Isian (input, select, textarea, tanggal)

- Tinggi 40px, `rounded-md`, garis `border-slate-300`, huruf 14px, placeholder `text-slate-400`.
- Fokus: `border-emerald-600` dengan cincin `ring-2 ring-emerald-600/25`.
- Kelas dasar: `ui.input` / `ui.textarea`, atau komponen `Input`, `Select`, `Textarea`.
- **Label selalu di atas isian** (`ui.label`), tidak bernomor ("1. Nama" ✗).
- Isian wajib diberi tanda `*` merah, dan footer modal menulis "* wajib diisi".
- Keterangan di bawah isian: maksimal satu kalimat pendek (`ui.help`).
- Pilihan ≤ 3 opsi pakai **segmented control**, misalnya Putra/Putri atau Nomor tampil/Maqra/Keduanya:
  - wadah `bg-slate-100 rounded-md p-1 h-10`;
  - opsi aktif `bg-white text-emerald-800 shadow-sm rounded-sm`.
- Kotak cari: ikon kaca pembesar di kiri, placeholder "Cari nama, kode, …" (singkat, tanpa "…" panjang).

### 4.3 Kartu

- `bg-white border border-slate-200 rounded-lg` (`ui.card`), padding 16–20px.
- Tidak ada garis tebal berwarna. Kartu "aktif" cukup memakai `border-emerald-200`.
- Judul kartu 16px/700. Aksi kartu ada di kanan judul berupa tombol kecil atau tautan.

### 4.4 Kartu ringkasan (StatCard)

Satu gaya untuk semua halaman:

```
┌──────────────────────┐
│ Label (12px/600 abu) │
│ 24                   │  ← 24px/800, warna status bila perlu
│ keterangan (12px)    │  ← opsional
└──────────────────────┘
```

- Tanpa kotak ikon berwarna, tanpa label huruf kapital, dan tanpa badge persen.
- 3–4 kartu per baris (`grid-cols-2 lg:grid-cols-4 gap-3`).
- Angka boleh berwarna hijau (selesai), kuning (berjalan), atau merah (masalah). Selain itu hitam.

### 4.5 Tab

- Garis bawah, satu baris. Kalau tidak muat, bisa digeser (`overflow-x-auto`) dengan bayangan pudar di tepi kanan.
- Aktif: teks `text-emerald-800` dengan garis bawah 2px `border-emerald-700`. Tidak aktif: `text-slate-500`.
- Huruf 13px/600, tinggi 40px. Hitungan dalam kurung boleh, misalnya "Kategori (5)".
- Satu gaya untuk semua halaman (Master Data, Bank Soal, Grup & Peserta, Konten Situs). Tab berbentuk tombol pil tidak dipakai lagi.

### 4.6 Tabel

- Wadah: `bg-white border border-slate-200 rounded-lg`, dan baris terakhir tanpa garis bawah.
- Kepala kolom: `bg-slate-50`, 11px/700 kapital, `text-slate-500`, `tracking-[0.05em]`, tidak terpotong ke baris baru.
- Isi: 13px, padding `px-4 py-3`, garis antar baris `border-slate-100`, hover `bg-slate-50/70`.
- **Maksimal 6–7 kolom.** Kolom yang sering kosong (Nama Ayah, Instansi, No. HP) tidak tampil di tabel, tetapi di modal detail.
- **Sel gabungan** untuk identitas:
  ```
  01   Ahmad Syauqi Al-Bantani        ← nomor undian mono hijau 15px/700 | nama 13px/600
       TLW-001 · Kabupaten Bogor      ← 12px abu
  ```
- Angka rata kanan dengan `tabular-nums`. Nilai kosong ditulis "—" (`text-slate-300`), bukan "-" atau "--".
- Status memakai satu `StatusPill` per baris, satu baris teks.
- Kolom aksi tanpa judul, rata kanan.
- Tabel lebar (Rekap) boleh digeser ke samping. Kolom nomor dan peserta menempel (`sticky`).
- Keadaan kosong: satu baris teks abu di tengah, misalnya "Belum ada data." Tanpa ilustrasi besar.

### 4.7 Label status (StatusPill)

- Komponen `StatusPill` (`src/components/ui/StatusPill.tsx`): tinggi 24px, `rounded-full`, titik 6px, teks 12px/600, satu baris.
- Nada mengikuti tabel warna §2.1. Untuk status kelengkapan, nada ditentukan dengan `progressTone()`.
- **Satu label per baris.** Tidak ada ikon centang di dalam pill dan tidak ada dua pill berdampingan untuk satu hal.
- Teks huruf kecil kecuali kata pertama: "Belum dimulai", "Menunggu hakim lain", "Sedang menilai".

### 4.8 Chip

| Chip | Gaya | Pemakaian |
|---|---|---|
| Kode | `ui.codeChip`: hijau muda, mono 11px/700, `rounded-sm`, 22px | Kode maqra/cabang/penyelenggara |
| Abu | `ui.grayChip`: 11.5px/600, `rounded-sm` | Bidang hakim, jumlah ("2 maqra") |

### 4.9 Modal

Komponen `Modal` / `AppModal` (`src/components/ui/Modal.tsx`):
- **Bingkai:** `rounded-2xl`, putih, dengan latar gelap buram di belakangnya.
- **Header:** latar putih, judul 18px/700, subjudul 13px abu (satu baris konteks), tombol tutup di kanan. Boleh ada `icon` (tile 52px `rounded-md`) atau `headerExtra`.
- **Isi:** padding 20 × 24px, jarak antar bagian 20px. Bagian diberi `ui.sectionLabel` atau `ui.sectionTitle` dengan nomor kecil `ui.sectionNumber` bila form panjang.
- **Footer:** `bg-slate-50`, tombol di kanan dengan urutan **[Sekunder] [Utama]**. Keterangan singkat di kiri lewat `footerStart`.
- **Lebar:** hanya tiga ukuran lewat prop `size`: `sm` 480px (konfirmasi, form pendek ≤ 4 isian), `md` 720px (form), `lg` 1000px (tabel, undian, rincian). Jangan memakai `maxWidthClass` untuk modal baru.
- **Judul** boleh dua baris; tidak dipotong satu baris.
- **Tidak boleh gulir di dalam gulir.** Isi modal sudah bergulir; daftar atau tabel di dalamnya tidak diberi `max-h-…` + `overflow-y-auto` sendiri.
- **Tombol footer** selalu lewat prop `footer` (latar abu). Form memakai `<form id=…>` dan tombol `type="submit" form=…` di footer.
- Di HP (< 768px), tabel di dalam modal diganti daftar kartu bila kolom penting (nilai, status, aksi) tidak muat.
- Pesan galat tidak menampilkan kode teknis (mis. `STAGE_ASSESSMENTS_ALREADY_STARTED`); pakai `plainErrorMessage()`.
- Form 2 kolom pada lebar ≥ 640px, 1 kolom di HP.
- **Dialog konfirmasi** (`ConfirmDialog`) menyebut apa yang terjadi dalam satu kalimat, lalu tombol "Batal" dan tombol bahaya/utama.
- Tidak boleh membuat bingkai modal sendiri (`fixed inset-0 …`). Semua modal memakai `Modal`.

### 4.10 Kotak info / peringatan (callout)

- `rounded-lg border px-4 py-3`, teks 13px, ikon 16px di kiri.
- Nada: info abu (`bg-slate-50 border-slate-200`), peringatan kuning, galat merah, sukses hijau.
- **Peringatan yang menghalangi aksi** (mis. babak belum bisa disahkan) memakai format daftar bernomor:
  ```
  ┌ ⚠ Babak belum bisa disahkan · 2 hal perlu diselesaikan   [Aksi terkunci] ┐
  │ 1  4 peserta belum dinilai lengkap.             Lihat di Monitoring →    │
  │ 2  3 lembar belum dikunci untuk #04 …            Lihat di Rekap →        │
  └──────────────────────────────────────────────────────────────────────────┘
  ```
  Tidak boleh berupa teks merah rata kanan.
- Daftar panjang (> 3 butir) bisa dilipat (`<details>`).

### 4.11 Toast & umpan balik

- Toast kanan bawah, maksimal 1 kalimat, hilang sendiri dalam 4 detik.
- Hasil aksi di dalam modal memakai callout hijau/merah di atas footer.

### 4.12 Sidebar & header

- Sidebar putih. Menu aktif `bg-emerald-50 text-emerald-800`, dengan kelompok berlabel kapital 11px.
- Logo dan avatar memakai warna utama hijau untuk **semua peran**, termasuk superadmin.

---

## 5. Aturan isi (teks)

1. **Bahasa Indonesia baku yang ringkas.** Kalimat ≤ 15 kata.
2. **Tidak ada istilah teknis atau kode internal di layar.** Contoh yang harus diganti:

   | Jangan | Ganti dengan |
   |---|---|
   | Bidang Rubrik Terkait (P0 Relational ID) | Bidang rubrik |
   | Konfigurasi Versi Rubrik Penilaian (Rubric Lifecycle) | Versi rubrik |
   | Rubrik ID: rubric-seni-baca-2025 | (hapus) |
   | TENANT_CREATE, USER_ASSIGN, JUDGE_PANEL_SETUP | Penyelenggara dibuat, Admin ditetapkan, Penugasan hakim |
   | Penyelenggara MTQ (Tenants) | Penyelenggara |
   | Komposisi Bidang Penilaian Dinamis | Bidang penilaian |
   | Rentang (Bobot 1x): 0 – 30 pts | Maks. 30 |
   | Template Konfigurasi Penyelenggara | Dibuat penyelenggara |

3. **Judul bagian** pendek dan tidak kapital semua, kecuali `ui.sectionLabel` (≤ 4 kata). Contoh: "Kategori kesalahan", bukan "DAFTAR KATEGORI KESALAHAN & PEMETAAN RELASIONAL KE BIDANG RUBRIK".
4. **Jangan mengulang informasi** dalam satu sel atau kartu. Misalnya, jangan menulis "Maqra 04: QS. Maryam [19]: 1 - 15" lalu di bawahnya "QS. Maryam (19): 1–15".
5. **Format baku:**
   - Maqra: "QS. Maryam (19): 1–15" (lengkap) atau "Maryam 1–15" (ringkas), memakai `src/utils/maqraLabel.ts`.
   - Halaman: "Hal. 305–306".
   - Nilai: "98.50" dengan dua desimal; potongan "−1.50".
   - Tanggal: "1 Des 2026, 11.16 WIB".
   - Rentang memakai en-dash "–".
6. Kosong ditulis "—". Belum ada data: "Belum ada …".

---

## 6. Aksesibilitas

- Semua tombol ikon punya `aria-label` dan `title`.
- Kontras teks minimal AA. Teks abu terang (`slate-400`) tidak dipakai untuk informasi penting.
- Fokus terlihat (cincin hijau). Modal mengunci fokus dan bisa ditutup dengan Esc.
- Target sentuh minimal 32px. Di layar juri/tablet, tombol utama 48px.

---

## 7. Responsif

- **≥ 1024px:** sidebar tampil, form 2–3 kolom.
- **640–1023px:** sidebar menjadi laci, form 2 kolom, tabel bisa digeser.
- **< 640px:**
  - form 1 kolom;
  - bilah filter menumpuk;
  - tombol aksi halaman jadi lebar penuh atau masuk menu;
  - tabel lebar boleh digeser dengan kolom identitas tetap menempel.

---

## 8. Daftar perbaikan (hasil pemeriksaan 1 Des 2026)

Status awal: sebagian aplikasi sudah sesuai standar ini, sisanya masih memakai gaya lama.

**Global**
- [x] Tombol: samakan ke 40px/`rounded-md`/14px. Gaya lama 35–37px/16px/12px masih ada di Pengguna, Bank Soal, Grup & Peserta, Log, dan superadmin. *(tahap 2 dan 3)*
- [x] Isian: samakan ke 40px/`rounded-md`/14px. Gaya lama 40px/16px/12px masih ada di bilah filter. Isian 35px masih ada di modal lama. *(tahap 1)*
- [x] Isi tabel jadi 13px semua. Sekarang campuran 12, 13, dan 14px. *(tahap 3)*
- [x] Huruf mono hanya untuk kode (§2.2). *(tahap 3)*
- [x] Satu `StatusPill` untuk semua status. `Badge` dan `StatusPill` kini sama bentuknya. *(tahap 3)*
- [x] Satu gaya kartu ringkasan (§4.4) di komponen `StatCard`. *(tahap 1)*
- [x] Hapus warna ungu: superadmin memakai hijau, termasuk prop `accent="purple"`. *(tahap 1)*
- [x] Hapus badge di samping judul halaman, perpendek subjudul, dan ganti istilah teknis (§5). *(tahap 3)*
- [x] Radius kartu 16px semua. Sekarang ada 12px dan 20px di beberapa tempat. *(tahap 1 dan 3)*

**Per halaman**
- [x] **Dashboard:** label kartu tidak boleh terpotong ("Penilaian leng…"). *(tahap 2)*
- [x] **Master Data:** *(tahap 2)*
  - tab bisa digeser dengan tanda pudar di tepi;
  - **Rubrik & Bidang** dibuat lebih tenang: kartu tanpa garis tebal, bidang berupa daftar ringkas "Tajwid · maks. 30", aksi masuk menu;
  - **Aturan Cabang** tanpa "Rubrik ID";
  - tab **Babak** dipertahankan sebagai satu-satunya tempat mengatur babak (urutan, kuota lolos, juara final, status).
- [x] **Pengguna & Hakim:** gaya tombol/isian baru, username tanpa mono, aksi berupa ikon ber-`aria-label`. *(tahap 2)*
- [x] **Bank Soal:** *(tahap 2)*
  - sel maqra tanpa pengulangan;
  - halaman ditulis "Hal. 305–306" tanpa mono;
  - satu status penetapan;
  - aksi: "Tetapkan" ditambah menu "⋯".
- [x] **Grup & Peserta:** *(tahap 2)*
  - tabel peserta maksimal 6 kolom: No., Peserta, Grup, Cabang · Babak, Verifikasi, aksi;
  - Nama Ayah dan Instansi pindah ke detail;
  - nomor undian memakai gaya `ui.lotteryNo`, bukan oranye.
- [x] **Manajemen Babak:** halaman ini dihapus. Menu "Manajemen Babak" di sidebar dihilangkan, dan semua pengaturan babak dilakukan di Master Data → tab Babak. *(tahap 2)*
  - Info yang hanya ada di halaman ini (jumlah peserta dan penilaian lengkap per babak) ditampilkan di tab Babak bila perlu.
  - Tautan atau tombol lain yang mengarah ke Manajemen Babak (mis. "Konfigurasi Babak & Kuota" di Dashboard) diarahkan ke tab Babak.
- [x] **Rekap Nilai:** bilah filter memakai gaya baru. *(tahap 1)*
- [x] **Sesi Live Scoring:** tombol navigasi peserta tetap 48px (layar operator), tombol lain 40px. *(tahap 2)*
- [x] **Hasil & Kelulusan:** *(tahap 2)*
  - judul diganti "Hasil & Kelulusan";
  - peringatan memakai callout daftar bernomor (§4.10);
  - kolom kelengkapan memakai bilah progres "3/4 bidang";
  - satu `StatusPill`;
  - tombol "Atur manual" kecil;
  - tautan "[Buka]" dihapus.
- [x] **Log Aktivitas:** *(tahap 2)*
  - kolom: Waktu, Pengguna, Aksi, Rincian, Status;
  - modul cukup chip abu;
  - "Detail" berupa ikon;
  - waktu kosong tidak ditampilkan sebagai "-".
- [x] **Penilaian Mushaf (juri):** nilai dan potongan tanpa mono. *(tahap 3)*
- [x] **Modal lama** *(tahap 1)*: Tambah Kategori, Tambah Pengguna, Tambah Babak, Edit Penyelenggara, Tambah Akun, Import, Detail log disamakan ke §4.9 dan §4.2.
- [x] **Superadmin:** *(tahap 3)*
  - semua halaman hijau;
  - Audit Log memakai label aksi berbahasa biasa;
  - Manajemen Akun: "Pindah MTQ" menjadi ikon;
  - SEO: kotak penjelasan teknis diperpendek menjadi satu kalimat.
- [x] **Tampilan HP (390px):** halaman admin diperiksa; tabel lebar bergulir di dalam kartunya, kartu ringkasan dua kolom. *(tahap 3)*

---

## 9. Cara memeriksa

1. **Ukur gaya otomatis** dengan Playwright di mode demo untuk setiap halaman dan modal. Hasilnya harus:
   - tombol hanya 40px/12px/14px, 32px/8px/13px, atau 48px khusus;
   - isian hanya 40px/12px/14px;
   - isi tabel 13px;
   - kepala tabel 11px;
   - font hanya Plus Jakarta Sans, plus JetBrains Mono untuk kode.
2. **Ambil tangkapan layar** 1440×900 dan 390×844 untuk setiap halaman sebelum perubahan digabung.
3. Komponen baru wajib memakai `src/components/ui/*` atau `ui.*`. Hindari nilai bebas (`rounded-[…]`, `text-[…]`) kecuali yang tercantum di dokumen ini.
