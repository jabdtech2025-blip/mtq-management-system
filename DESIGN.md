# DESIGN.md — Sistem Desain Manajemen MTQ (v1.7.0)

Aturan tampilan untuk seluruh aplikasi: admin, hakim, superadmin, modal, layar Live, dan dokumen cetak. Bila ada yang belum diatur di sini, tambahkan aturannya dulu, baru buat komponennya.

Arah desain: **gaya shadcn**. Abu netral, garis tipis, banyak ruang kosong, hijau hanya untuk hal yang penting.

Landing page (`/`) punya identitas sendiri dan di luar cakupan dokumen ini.

---

## 1. Prinsip

1. **Tenang.** Satu warna utama. Sebelum menambah kotak, ikon, atau warna, coba hapus sesuatu dulu.
2. **Seragam.** Komponen yang sama selalu berukuran, bersudut, dan berhuruf sama di mana pun.
3. **Satu baris, satu informasi.** Jangan mengulang hal yang sama dalam satu sel, baris, atau kartu.
4. **Data lebih dulu.** Tabel berisi kolom yang dipakai untuk mengambil keputusan; sisanya ada di detail.
5. **Bahasa biasa.** Tanpa istilah teknis, kode internal, atau kalimat penjelasan yang tidak perlu.

## 2. Cara kerja tema

- Gaya aplikasi hanya aktif di `<html class="aplikasi">`, dipasang oleh `src/main.tsx`. Tanpa kelas itu, landing page memakai token `@theme` yang lama.
- Semua token aplikasi ada di satu blok `html.aplikasi { … }` di `src/index.css`. **Ubah warna, sudut, dan huruf di sana, bukan di halaman.**
- Kelas `slate-*` di aplikasi bernilai abu netral. Tetap tulis `slate`, jangan `neutral` atau `gray`.

### 2.1 Warna

| Peran | Nilai | Kelas |
|---|---|---|
| Tombol utama | `#065f46` | `bg-emerald-800`, hover `bg-emerald-900` |
| Tautan | `#047857` | `text-emerald-700` |
| Kartu, modal, tabel | `#ffffff` | `bg-white` |
| Latar lembut | `#fafafa` / `#f5f5f5` | `bg-slate-50` / `bg-slate-100` |
| Garis | `#e5e5e5` | `border-slate-200` |
| Teks utama | `#171717` | `text-slate-900` |
| Teks kedua | `#525252` | `text-slate-600` |
| Keterangan | `#737373` | `text-slate-500` |
| Placeholder, nilai sementara, "—" | `#a1a1a1` | `text-slate-400` |

Status hanya dipakai di `StatusPill`, peringatan, dan angka yang bermasalah: hijau (selesai), kuning (menunggu/berjalan), abu (belum), biru (informasi), merah (gagal/ditolak/hapus).

- Tidak ada ungu, indigo, atau oranye di aplikasi.
- Potongan nilai: `text-rose-600`, diawali "−".

### 2.2 Kartu sorot hijau

Kelas `.kartu-sorot`, warna `#33705a` tanpa gradasi, teks putih. **Hanya** untuk dua tempat: sesi penilaian aktif di Dashboard dan peserta yang sedang dinilai di lembar hakim. Pakai `.sorot-ket`, `.sorot-kotak`, `.sorot-btn`, `.sorot-btn-garis` di dalamnya.

### 2.3 Huruf

| Jenis | Huruf | Pemakaian |
|---|---|---|
| Sans | **Geist** (`public/fonts/geist.woff2`) | Semua teks aplikasi |
| Mono | JetBrains Mono | Hanya kode: kode maqra, ID peserta, nomor undian |
| Arab | Amiri / Scheherazade New (`.font-quran`) | Teks Al-Qur'an |
| Serif | Source Serif 4 | Hanya gaya Live "Gading" dan judul dokumen cetak |

Di aplikasi, `font-semibold` bernilai 500 dan `font-bold`/`font-extrabold` bernilai 600. Hierarki dibuat dengan ukuran dan warna, bukan huruf tebal. Tidak ada teks kapital semua. Angka memakai `tabular-nums`.

| Peran | Kelas |
|---|---|
| Judul halaman | `text-2xl` lewat `PageHeader` |
| Judul modal | `text-lg` lewat `Modal` |
| Judul bagian | `ui.sectionTitle` (14px) |
| Isi, label isian | `text-sm` |
| Kepala tabel, isi tabel | 13px |
| Keterangan | `text-xs text-slate-500` |

### 2.4 Sudut, bayangan, ukuran

- Sudut: kecil 8px (`rounded-sm`), tombol dan isian 10px (`rounded-md`), kartu dan tabel 14px (`rounded-lg`), modal 16px (`rounded-2xl`).
- Bayangan: kartu dan tombol `shadow-sm`, menu melayang `shadow-md`, modal `shadow-lg`. Tidak ada bayangan berwarna.
- Tombol dan isian: 40px di HP, 36px di laptop (`h-10 md:h-9`). Tombol kecil dan ikon 32px. Layar hakim dan operator 48px.
- Jarak kelipatan 4px. Halaman `p-4` di HP, `p-8` di laptop.
- Ikon hanya **lucide-react**, 16px, warna mengikuti teks.

## 3. Tata letak halaman

1. `PageHeader`: judul singkat, subjudul satu kalimat (opsional), tombol **?** yang tidak menonjol, lalu tombol aksi di kanan (satu utama, paling banyak dua pendamping).
2. Kartu angka `StatCard` (opsional, 3–4 buah). Di halaman pemantauan, angka ringkasan selalu paling atas.
3. Tab (opsional).
4. Bilah cari dan filter tanpa kartu pembungkus. Di HP, filter dibungkus `SaringHp` sehingga terlipat di balik tombol **Filter**.
5. Tabel atau daftar.

Halaman yang punya tombol chat mengambang otomatis diberi ruang bawah 88px.

## 4. Komponen

Ada di `src/components/ui/`. Gaya dasar ada di `formStyles.ts` (`ui.*`). **Jangan menulis gaya tombol, isian, modal, atau menu sendiri di halaman.**

### 4.1 Tombol

| Varian | Pemakaian |
|---|---|
| Utama (hijau) | Satu per layar atau modal |
| Sekunder (putih bergaris) | Batal, Ekspor, pendamping |
| Kecil 32px | Satu tindakan tersering di baris tabel, mis. "Verifikasi", "Nilai" |
| Bahaya (merah) | Hanya di dialog konfirmasi |

Teks tombol berupa kata kerja, paling banyak 3 kata.

### 4.2 Tabel

- Paling banyak 6 kolom. Kolom yang sering kosong pindah ke detail.
- Identitas digabung: nama di atas, keterangan abu di bawahnya.
- Kepala kolom abu 13px, huruf biasa, tanpa latar. Angka rata kanan. Kosong ditulis "—".
- Satu `StatusPill` per baris. Keadaan normal tidak perlu label; tandai hanya yang perlu perhatian.
- **Semua tindakan baris masuk satu menu ⋯** lewat `RowActions`. Di luar menu hanya boleh ada satu tombol berlabel.

```tsx
<RowActions label={`Tindakan ${p.name}`}>
  <button onClick={…} title="Ubah peserta"><Edit3 /></button>
  <button onClick={…} title="Hapus peserta"><Trash2 /></button>
</RowActions>
```

Label menu diambil dari `data-menu`, lalu `title`, lalu `aria-label`. `onClick` dipanggil tanpa event. Hapus, Lepas, dan Tolak otomatis merah. `label` wajib diawali "Tindakan" karena dipakai tes.

### 4.3 Modal

Selalu memakai `Modal`; lebar lewat `size`:

| Ukuran | Lebar | Pemakaian |
|---|---|---|
| `sm` | 440px | Konfirmasi |
| `md` | 600px | Form, detail |
| `lg` | 920px | Tabel, undian, mushaf |

- Kepala: judul dan paling banyak satu baris keterangan. **Tanpa ikon.**
- Isi form: `.modal-baris`. Nama isian (`ui.label`) di kiri selebar 150px, isian di kanan, satu baris satu isian. Di HP nama berada di atas isian.
- Detail: `DetailRows`. Data kosong tidak ditampilkan per baris, cukup "Belum diisi: …" sekali di bawah.
- Kaki: [Sekunder] [Utama] di kanan, tanpa ikon, lewat prop `footer`.
- Keterangan berupa teks abu. Tidak ada kotak hijau, kuning, atau biru di dalam modal; merah hanya untuk galat.
- Tidak ada gulir di dalam gulir, tidak ada modal buatan sendiri (`fixed inset-0`).

### 4.4 Isian

- Wajib diberi `*` merah. Keterangan paling banyak satu kalimat (`ui.help`).
- Pilihan sampai 3 opsi memakai tombol bersambung: wadah `bg-slate-100`, pilihan aktif putih.
- Fokus berupa cincin abu lembut.

### 4.5 Status dan peringatan

- `StatusPill`: satu baris, huruf kecil kecuali kata pertama.
- Peringatan yang menghalangi pekerjaan berupa daftar bernomor dengan tautan ke tempat memperbaikinya.
- Keadaan kosong: satu baris teks abu, tanpa gambar besar.

## 5. Layar Live (`/live`)

Gaya dipilih di Superadmin → Konten Situs → Halaman Live, disimpan di `style` pada pengaturan Live.

| Gaya | Sifat | Cocok untuk |
|---|---|---|
| Klasik | Kaca bermotif, latar bisa diganti | Bawaan |
| Gading | Terang, serif | Ruangan berlampu |
| Panggung | Gelap, teks di tengah | Aula redup |
| Zamrud | Hijau polos, nama besar | Layar lebar |

Tiga gaya baru digambar oleh `LivePresetCard.tsx` dan warnanya berasal dari variabel `--lp-*` di `.lp[data-live-style='…']`. Menambah gaya: tambahkan satu set variabel, satu nilai di `liveSettings.ts`, dan satu tata letak.

## 6. Dokumen cetak

`src/print/resultsDocument.ts`. A4 tegak, hitam putih, judul Source Serif 4, isi Geist 10pt. Garis tipis antarbaris, tanpa latar berwarna. Dokumen yang belum disahkan diberi tulisan "Draf.". Cetak dipanggil setelah gambar dan huruf termuat.

## 7. Aturan teks

- Bahasa Indonesia baku dan ringkas, paling banyak 15 kata per kalimat.
- Pakai **Impor**, **Templat**, **Ubah**, **Unduh**; bukan Import, Template, Edit, Download.
- Maqra: "QS. Maryam (19): 1–15". Halaman: "Hal. 305–306". Tanggal: "1 Des 2026, 11.16 WIB". Rentang memakai "–".
- Pesan galat memakai `plainErrorMessage()`, tanpa kode teknis.

## 8. Aksesibilitas dan HP

- Tombol ikon wajib punya `aria-label` dan `title`. Menu ⋯ bisa dipakai dengan panah, Enter, dan Esc; Esc menutup menu tanpa menutup modal.
- Teks penting tidak memakai `slate-400`.
- Target sentuh paling kecil 32px, 48px di layar hakim.
- Di bawah 768px tabel menjadi daftar kartu (`table-stack`) atau bergulir dengan kolom nama menempel (Rekap).

## 9. Sebelum menggabungkan perubahan

1. `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`. Jalankan `npm run ai:knowledge` bila isi panduan berubah.
2. Lihat hasilnya di 1366px dan 390px.
3. Tanyakan: apa yang bisa dihapus dari layar ini?
