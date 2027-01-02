# Changelog

## 1.7.0 — 2 Januari 2027 (Tampilan baru bergaya shadcn: tabel dan modal lebih tenang, gaya Live, dokumen cetak)

> Tidak ada migrasi database. Cara menghitung nilai, hak akses, dan data tidak berubah. Landing page tidak berubah.

### Tampilan umum
- Gaya shadcn untuk seluruh aplikasi: abu netral, huruf **Geist**, garis tipis, sudut lebih rapat. Hijau tetap menjadi warna tombol utama.
- Kartu **sesi penilaian aktif** di Dashboard dan kartu peserta di lembar hakim memakai hijau yang lebih kalem.
- Tombol bantuan **?** di samping judul dibuat tidak menonjol. Halaman diberi ruang bawah agar tombol chat tidak menutupi baris terakhir.
- Kata **Import** dan **Template** menjadi **Impor** dan **Templat**.

### Tabel
- Kolom lebih sedikit dan teks lebih ringkas. Tindakan ubah, hapus, dan sejenisnya ada di satu menu **⋯** per baris.
- Kafilah & Peserta: **Tolak berkas** pindah ke menu **⋯**; **Verifikasi** tetap di baris.
- Maqra yang terkunci ditandai ikon gembok; keterangannya muncul saat kursor diarahkan ke ikon.
- Di HP, pilihan filter dilipat di balik tombol **Filter**.

### Modal
- Semua modal memakai satu pola: nama isian di kiri, isian di kanan, tombol di kaki modal, tanpa kotak berwarna yang ramai.
- Detail peserta, rincian nilai, detail log, dan detail penyelenggara tampil sebagai daftar nama dan isi. Data kosong cukup disebut sekali.
- Pratinjau mushaf: halaman tampil berdampingan di laptop.

### Hasil & Kelulusan, Rekap
- Bila semua hakim sudah mengunci tetapi ada bidang yang belum dinilai, baris peserta menampilkan jumlah bidang yang sudah lengkap.
- Nilai sementara di Rekap tampil abu-abu, angka rata kanan, dan nama maqra tidak terpotong.

### Layar Live
- Tiga gaya sajian baru: **Gading** (terang), **Panggung** (gelap), dan **Zamrud** (hijau polos), selain **Klasik**. Pilih di Superadmin → Konten Situs → Halaman Live. Bawaan tetap Klasik.

### Dokumen cetak
- Rekap nilai, hasil, dan berita acara ditata ulang: kepala dokumen, tabel, dan kolom tanda tangan lebih rapi.
- Pencetakan menunggu huruf selesai dimuat (paling lama 3 detik).

### Kesehatan Sistem
- Angka ringkasan pindah ke atas; pemeriksaan tampil sebagai daftar yang bisa dibuka satu per satu.

### Panduan
- Nama tombol di bantuan halaman, Panduan Admin bawaan, dan pengetahuan asisten AI disesuaikan. Bila Panduan Admin di database sudah pernah disunting, jalankan `perbarui-panduan-v1.7.0.sql` (opsional).

## 1.6.1 — 30 Desember 2026 (Maqra saat lomba, catatan untuk ditinjau, pengumuman juara lebih aman, Live Publik, tampilan HP)

> **Wajib:** jalankan `supabase/migrations/20261230_v161.sql` di Supabase → SQL Editor (setelah `20261225_v160.sql`).

### Maqra peserta: tambah, ubah, hapus kapan saja sebelum babak disahkan
- **Hakim yang bertugas** dapat **menambah** maqra peserta langsung dari lembar penilaian: **Tetapkan Maqra** di Peserta Saya untuk peserta yang belum punya maqra, dan **+ Tambah** di kartu peserta untuk maqra berikutnya. Hakim tidak dapat mengubah atau menghapus maqra (diperiksa juga di database).
- **Admin** menambah, mengubah, dan menghapus di Bank Soal & Maqra → **Penetapan**: ikon pensil per baris dan tombol **Tambah Maqra Peserta**.
- Isian cukup surah, ayat mulai, dan ayat selesai; halaman Mushaf Madinah terisi otomatis dan diperiksa.
- Ubah dan hapus **wajib alasan**. Maqra yang sudah dinilai tidak dapat dihapus (nilai tidak pernah hilang). Soal yang dipakai beberapa peserta: pilih *Ganti untuk peserta ini saja* atau *Perbaiki untuk semua*.
- Soal yang sudah dinilai tetapi salah input bisa dikoreksi lewat **Koreksi Rentang** (admin, alasan wajib).
- Perubahan langsung terlihat oleh hakim lain (dengan pemberitahuan singkat) dan di layar Live Publik; maqra yang baru ditetapkan langsung tampil.
- Semua perubahan tercatat di Log Aktivitas dan terkunci setelah babak disahkan. Hak akses diperiksa di database.

### Log Aktivitas
- Kotak **Catatan untuk ditinjau** untuk kegiatan yang jarang terjadi (maqra diubah setelah dinilai, maqra hasil undian diganti, maqra/lembar yang diubah berulang, hasil direvisi), dengan bahasa yang tenang dan tombol **Sudah dicek**.
- Jumlah catatan yang belum dicek tampil sebagai **badge angka** di menu Log Aktivitas.

### Live Publik
- Menu **Sesi Live Scoring** berganti nama menjadi **Live Publik**. Alamat layar publik tidak berubah.

### Pengumuman juara
- Panel admin kini berupa **daftar juara** (hanya terlihat oleh admin). Setiap baris punya tombol **Tampilkan** atau **Sembunyikan** sendiri, dalam urutan bebas.
- Tombol "Buka Juara berikutnya" dan "Tampilkan semua" dihapus agar tidak ada juara yang terbuka tanpa sengaja.
- **Juara 1** meminta konfirmasi sekali lagi sebelum tampil.
- Masuk ke mode Pengumuman Juara selalu dimulai dengan podium tertutup.
- Selama pengumuman, tombol Sebelumnya/Berikutnya, kontrol maqra, daftar Urutan tampil, dan pintasan panah/clicker disembunyikan.

### Layar Live
- Penggeser **Kegelapan lapisan** (0–90%) untuk latar Gambar di Superadmin → Konten Situs → Halaman Live. Bawaan 75%, sama dengan sebelumnya.

### Tampilan HP
- Panel Sesi Live Scoring: di HP, nama juara mengisi satu baris penuh (tidak lagi terpotong), dan pratinjau layar publik tampil di atas panel kontrol selama sesi berjalan.
- Layar publik: bila ada beberapa sesi sekaligus, tombol pilihan sesi pindah ke baris sendiri di bawah nama penyelenggara dan bisa digeser ke samping.
- Layar publik di HP mendatar: pengumuman juara muat satu layar tanpa digulir.

### Panduan
- Isi bawaan Panduan Admin dan Panduan Hakim diperbarui (sama dengan skrip `perbarui-panduan-v1.6.1.sql`).

## 1.6.0 — 25 Desember 2026 (Cetak hasil, Unduh Excel, Pengumuman juara)

> **Wajib:** jalankan `supabase/migrations/20261225_v160.sql` di Supabase → SQL Editor (setelah `20261224_v152.sql`). Langkah lengkap ada di `PANDUAN-PASANG-v1.6.0.md`.

### Hasil & Kelulusan
- Tombol **Cetak**: daftar peringkat, daftar juara, atau berita acara pengesahan di kertas A4 berkop (logo dan nama acara). Bisa menampilkan nilai akhir, nilai per bidang, dan asal kafilah. Jendela cetak peramban juga bisa **Simpan sebagai PDF**.
- Penanda tangan (jabatan dan nama) serta tempat disimpan di database penyelenggara, jadi sama untuk semua admin. Babak yang belum disahkan dicetak dengan tanda **DRAF**.
- Tombol **Unduh Excel**: *Hasil babak ini* (peringkat, nilai per bidang, status) atau *Semua data acara* (satu berkas: ringkasan, kafilah, peserta, babak, nomor & maqra, nilai tiap hakim, hasil babak, log aktivitas).

### Rekap Nilai
- **Ekspor CSV** diganti **Unduh Excel** (.xlsx), dengan kolom yang sama: potongan dan nilai tiap hakim per maqra.

### Layar Live
- Pilihan ketiga **Pengumuman Juara** (selain Layar Pembuka dan Peserta), hanya untuk babak final yang sudah disahkan.
- Tampil sebagai podium juara 1–3; juara ke-4 dan seterusnya berjajar di bawahnya.
- Juara dibuka satu per satu dari juara terakhir (**Buka Juara 3 → 2 → 1**) atau sekaligus (**Tampilkan semua**). Nama juara yang belum dibuka tidak dikirim ke layar publik.
- Pilihan **Tampilkan nilai** dan **Tampilkan asal kafilah**.

### Lain-lain
- Kartu harga paket Acara: "Live score & cetak hasil" menjadi **"Layar Live & cetak hasil"**.
- Bantuan halaman Rekap Nilai, Hasil & Kelulusan, dan Sesi Live diperbarui.

## 1.5.2 — 22 Desember 2026 (Aturan Cabang opsional & layar pembuka Live)

> **Wajib:** jalankan `supabase/migrations/20261224_v152.sql` di Supabase → SQL Editor (setelah `20261223_bisnis_v150.sql`). Langkah lengkap ada di `PANDUAN-PASANG-v1.5.2.md`.

### Aturan Cabang menjadi opsional
- **Rubrik bawaan**: satu rubrik dipakai semua cabang yang tidak punya aturan cabang. Rubrik pertama penyelenggara otomatis menjadi rubrik bawaan; rubrik lain bisa dijadikan bawaan lewat tautan **Jadikan rubrik bawaan** di tab Rubrik.
- Tanpa aturan cabang **tidak ada lagi urutan penentu tersembunyi** (dulu Tajwid > Lagu > Fashahah > Suara, di server maupun di aplikasi). Nilai yang sama di batas kuota lolos atau posisi juara menjadi seri dan diputuskan sidang pleno. Nilai juara gabungan tetap didahulukan nilai babak itu sendiri.
- Tab **Aturan Cabang (opsional)** hanya untuk cabang yang memakai rubrik lain atau urutan penentu nilai seri dari juknis. Aturan cabang yang sudah ada tidak berubah.
- Kotak "Siap lomba?", daftar persiapan, bantuan, dan tanya jawab landing page menyesuaikan.
- Mode Demo: rubrik bawaan Seni Baca + aturan cabang untuk dua cabang Hifzhil Qur'an.

### Layar Live
- **Layar pembuka**: tampil lebih dulu saat **Mulai Sesi Live**. Berisi logo penyelenggara, teks sambutan, nama acara, penyelenggara · wilayah · edisi · periode, cabang & babak ("Segera dimulai"), jam, dan logo pendukung.
- Halaman Sesi Live Scoring: pilihan **Layar Pembuka | Peserta** dan **pesan di layar pembuka** (mis. "Istirahat · dilanjutkan pukul 13.30"). Berpindah peserta atau menampilkan maqra otomatis kembali ke layar peserta.
- Tombol **Muat ulang** dan pilihan **Sembunyikan nama peserta** dihapus dari halaman admin.
- **Superadmin → Konten Situs → Halaman Live**: latar layar (Hijau, Biru malam, Hitam, atau Gambar lewat tautan/unggah, dengan lapisan gelap otomatis); pilihan tampil **Nama peserta, Cabang & babak, Maqra, Label maqra**; kartu **Layar pembuka**; pratinjau **Peserta | Layar pembuka**.

### Teks
- Landing page, bantuan, dan tur pengenalan tidak lagi menyebut skor tampil di layar Live: yang tampil adalah nomor tampil dan maqra. Nilai tidak pernah ditampilkan.

## 1.5.1 — 22 Desember 2026 (revisi setelah tinjauan)

Tidak ada migrasi baru. Bila v1.5.0 belum dipasang, tetap jalankan `20261223_bisnis_v150.sql`.

- Halaman masuk: gambar panel kiri memakai gambar hero landing page (Konten Situs), sama dengan beranda.
- Jendela **Akun Anda**: kotak "Coba Mode Demo" tidak tampil lagi di situs produksi.
- Saat layar penuh "Memuat data penyelenggara…" tampil, notifikasi kecil "Memuat data…" di pojok tidak ikut muncul.
- Landing page, **Tahapan**: keenam langkah tampil sekaligus tanpa perlu diklik. Teks dan tampilan bergantian kiri–kanan; di ponsel tersusun ke bawah.
- Langkah 4 memakai halaman **Mushaf Madinah asli** (hal. 305, QS. Maryam 1–11) dari server mushaf yang sama dengan lembar hakim.
- **Tur pengenalan 8 langkah** untuk admin: Selamat datang (gambar hero), Dashboard, Master Data & Rubrik, Pengguna & Hakim, Kafilah & Peserta, Bank Soal & Maqra, Hari lomba, Hasil & Log Aktivitas. Menu yang dibahas disorot di samping. Ada tombol Kembali. Tur bisa diulang dari panel bantuan **?** di Dashboard.

## 1.5.0 — 22 Desember 2026 (Paket bisnis: landing, harga, demo tertutup, bantuan, Asisten AI)

> **Wajib:** jalankan `supabase/migrations/20261223_bisnis_v150.sql` di Supabase → SQL Editor. Langkah lengkap ada di `PANDUAN-PASANG-v1.5.0.md`.

### Landing page
- "Tiga tantangan": tangkapan layar diganti tampilan aplikasi mini yang dibuat dengan kode (tajam di semua layar, tanpa data asli).
- "Peran": Pengelola Platform diganti **Kafilah & Penonton**; gambar latar dashboard dihapus.
- "Tahapan": 6 langkah sesuai alur aplikasi (Siapkan lomba → Peserta & dewan hakim → Maqra & nomor tampil → Penilaian di tablet → Pantau & rekap → Sahkan & umumkan). Daftar langkah di kiri, tampilan mini langkah terpilih di kanan; di ponsel menjadi daftar buka-tutup.
- "Fitur": 6 kartu berikon tanpa tangkapan layar.
- Bagian **Harga** baru, menu & footer "Harga", 2 tanya jawab baru (biaya, coba sebelum membayar), bagian **Testimoni** (tersembunyi sampai diisi).
- Tombol utama **Minta Akses Demo** (WhatsApp dengan pesan terisi). Teks hero, integritas, ajakan akhir, dan footer diperbarui.

### Halaman Harga (/harga)
- 4 paket (Acara, Acara Besar, Musim, Pendampingan), cara memesan, tanya jawab harga. Semua harga & teks bisa diubah di **Superadmin → Konten Situs → Landing Page → Harga**.

### Demo tertutup
- Tombol "Coba Mode Demo" tidak lagi tampil di halaman masuk produksi.
- **Superadmin → Tautan Demo**: buat tautan undangan `/demo/<kode>` untuk calon pelanggan (masa berlaku, jumlah dibuka, salin, cabut).
- Halaman undangan menampilkan penerima & batas berlaku; tautan kedaluwarsa/dicabut menampilkan tombol minta tautan baru.

### Bantuan di aplikasi
- Tombol **?** di samping judul halaman membuka panel bantuan (langkah singkat, tautan Panduan, video bila sudah diisi, WhatsApp).
- Kartu **Persiapan Acara** di Dashboard (6 langkah, hilang sendiri setelah selesai atau setelah penilaian dimulai).
- Sambutan 3 langkah untuk admin baru; kiat 3 langkah untuk dewan hakim di lembar penilaian.
- **Asisten AI** (Gemini) untuk admin & dewan hakim: menjawab dari Panduan, tidak membaca data acara, kuota harian. Muncul otomatis setelah Edge Function `ai-assistant` dipasang dan kuncinya diisi.
- Konten Situs → **Video Tutorial**: tempel tautan video per topik; kartu video muncul di panel bantuan.

### Konten Situs
- Mulai versi ini hanya **bagian yang diubah** yang disimpan, sehingga pembaruan teks bawaan di versi berikutnya tetap tampil.
- Field pilihan (ilustrasi, tampilan langkah, ikon, topik video) memakai daftar pilihan; alamat video wajib https.

### Database (20261223_bisnis_v150.sql)
- Tabel `demo_invites` (hanya Superadmin) dan fungsi publik `demo_invite_status` / `open_demo_invite`.
- Tabel `ai_assistant_usage` dan fungsi `consume_ai_quota` (hanya server).
- Membersihkan isi landing lama yang tersimpan di Konten Situs (Pengelola Platform, tahapan Pendaftaran, kartu bergambar, tombol lama). Tagline, gambar hero, judul, dan kontak pilihan Superadmin tetap.

### Tes
- B-01 s.d. B-09 (termasuk perilaku database di PostgreSQL nyata) dan E2E 07 (landing, harga, undangan) & 13 (bantuan).

## 1.4.0 — 22 Desember 2026 (Tahap 3: pengaman bertingkat & Revisi)

> **Wajib:** jalankan `supabase/migrations/20261222_revisions.sql` di Supabase → SQL Editor sebelum memakai fitur Revisi.

### Bank Soal & Maqra
- Maqra yang sudah dipakai lembar penilaian diberi keterangan **"Terkunci · N lembar"** di Daftar Maqra.
- **Edit Maqra** yang sudah dipakai lembar: surah, ayat, halaman, cabang, dan babak terkunci dengan alasan singkat; kode, judul, dan catatan tetap bisa diubah.
- Simpan dan hapus maqra **menunggu jawaban database**. Bila ditolak, formulir tetap terbuka dengan alasannya.
- **Lepas maqra** kini memakai konfirmasi yang menyebut peserta dan **babak yang benar**. Sebelumnya, maqra dari babak sebelumnya bisa terlepas dari babak peserta saat ini. Bila maqra sudah dinilai atau database menolak, alasannya tampil di jendela itu dan data tetap seperti semula.
- **Pratinjau mushaf** menampilkan semua halaman maqra bersusun; cukup digulir ke bawah.

### Pengaman bertingkat (Master Data)
- Kategori kesalahan yang sudah dipakai lembar terkunci: nama dan cakupan bisa langsung disimpan. Kode dan rubrik terkunci. Perubahan potongan atau bidang lewat tombol **Lanjut ke Revisi**.
- Jendela **Revisi** menampilkan potongan lama → baru, tabel dampak (nilai lama → nilai baru per peserta, peringkat yang bergeser), alasan wajib, dan kotak persetujuan. Saat diterapkan, server menghitung ulang lembar terkunci pada babak yang **belum disahkan** dengan perhitungan resmi, lalu mencatatnya di Log Aktivitas. Babak yang sudah disahkan tidak berubah.
- Perbaikan: peringatan "Kategori ini dipakai … lembar yang belum dikunci" tampil dengan tanda petik dan simbol mentah (bug v1.3.0).

### Hasil & Kelulusan
- Tombol kecil **Revisi Hasil** di samping "Babak sudah disahkan". Pilih peserta keluar dan peserta masuk. Peserta masuk mengambil alih **nomor undian dan maqra** peserta keluar di babak berikutnya. Alasan wajib. Arsip hasil lama disimpan di Log Aktivitas. Ditolak bila peserta keluar sudah mulai dinilai di babak berikutnya atau babak berikutnya sudah disahkan. Tanpa SQL manual.
- Babak yang sudah disahkan kini menampilkan status Lolos / Tidak lolos **sesuai hasil resmi yang tersimpan** (termasuk keputusan pleno dan revisi), bukan dihitung ulang dari peringkat.

### Database (20261222_revisions.sql)
- Fungsi baru `revise_error_category` dan `revise_stage_result` (khusus admin; mode pratinjau tidak mengubah data).
- Pemicu kategori dan arsip hasil mengenali jalur revisi resmi; tidak ada pemicu yang dimatikan.

### Tes
- T3-01 s.d. T3-06, dan tes database 97–98 (revisi kategori & revisi hasil).

## 1.3.0 — 22 Desember 2026 (Tahap 2: Master Data & Rubrik)

### Rubrik cabang: satu sumber kebenaran
- Rubrik sebuah cabang **hanya ditentukan oleh Aturan Cabang** (sama dengan database). Label status rubrik tidak lagi ikut menentukan.
- Cadangan "rubrik mirip" dan "rubrik aktif mana pun" dihapus. Cabang tanpa aturan kini jelas bertuliskan **Belum ada rubrik**, bukan diam-diam memakai rubrik cabang lain (penyebab rubrik Ulya/Jamiah tertukar).
- Tombol **Aktifkan** hanya mengubah rubrik itu sendiri; tidak lagi mengarsipkan rubrik lain yang kode cabangnya sama.
- Pilihan bidang di Penugasan Hakim hanya dari rubrik cabangnya; pilihan rubrik di Aturan Cabang hanya rubrik cabang itu (atau rubrik umum); urutan penentu seri hanya dari bidang rubrik terpilih.

### Formulir
- **Buat Rubrik** wajib memilih cabang (tidak lagi otomatis cabang pertama). Rubrik bisa **diubah** (nama, kode, cabang, rujukan); cabang dikunci bila rubrik sudah dipakai lembar terkunci.
- **Kode otomatis** dari nama (mis. Marhalah Ulya Wonosobo → MRH-ULY-WNS); kode kategori dari bidang (TJW-01). Kode tetap bisa diubah dan diperiksa agar tidak kembar.
- Spasi di awal/akhir (dan spasi ganda) nama otomatis dibuang.
- Kategori: pilih **rubrik dulu, lalu bidangnya**.
- Cabang bisa **diubah nama & kodenya**; status cabang diubah lewat tombol dengan konfirmasi.
- Bidang penugasan hakim bisa **diubah**.
- Peringatan bila perubahan menyentuh lembar yang sedang berjalan (potongan kategori, bobot/nilai bidang, ganti rubrik cabang).
- Kuota lolos hanya diatur di tab **Babak** (dihapus dari Aturan Cabang).

### Simpan & hapus
- Simpan, ubah, dan hapus **menunggu jawaban database**. Bila ditolak, formulir tetap terbuka dengan alasan yang jelas (bukan "berhasil" lalu kembali diam-diam).
- Semua hapus memakai **konfirmasi**; bila database menolak (mis. kategori sudah dipakai lembar), alasannya tampil di jendela itu beserta tombol **Nonaktifkan**.

### Kemudahan pengecekan
- **Siap lomba?**: daftar peringatan di atas tab (cabang tanpa rubrik, total nilai rubrik tidak 100, kategori belum terpetakan, bidang tanpa hakim, penugasan dari rubrik lain). Hanya peringatan.
- Aturan Cabang menampilkan kolom **Rubrik**. Rubrik menampilkan **"Dipakai oleh … · N lembar"**.
- Kategori dikelompokkan per rubrik dan bisa **dinonaktifkan**; yang belum terpetakan ditandai.
- Penugasan Hakim dikelompokkan per **Cabang · Babak** beserta rubriknya, dengan penanda bidang tanpa hakim dan bidang dari rubrik lain.

### Tes
- T2-01 s.d. T2-05.

## 1.2.4 — 22 Desember 2026 (Tahap 1: akurasi Hasil & Rekap)

### Pemuatan data
- **Tidak ada lagi data yang terpotong di 1.000 baris.** Semua tabel dimuat bertahap per 1.000 baris sampai habis, jadi aplikasi tetap benar walau pengaturan *Max rows* Supabase kembali ke bawaan. Sebelumnya, setelah lembar penilaian melewati 1.000, sebagian lembar tidak termuat sehingga Rekap dan Hasil & Kelulusan menampilkan lembar "belum terkunci" dan tombol Sahkan terkunci.
- Notifikasi kecil di pojok: **"Memuat data…"** saat pemuatan agak lama, dan **"Sebagian data gagal dimuat"** dengan tombol **Muat ulang** bila ada yang gagal.

### Hasil & Kelulusan
- **Satu sumber: server.** Peringkat, nilai (nilai babak dan nilai gabungan), kelengkapan, calon lolos, dan syarat pengesahan semuanya diambil dari perhitungan server, sehingga yang dilihat sama dengan yang disahkan.
- **Peringatan hakim yang belum mengunci** (lembar draf atau belum dibuka), lengkap dengan nama hakim dan pesertanya, serta **selisih tipis** (≤ 0,05) di batas kelolosan/juara. Hanya peringatan: babak tetap bisa disahkan (mis. juri per tim). Bila hanya ada peringatan, judul kotak menjadi "Perlu diperhatikan sebelum mengesahkan".
- Kolom Kelengkapan menampilkan **"x/y hakim mengunci"**.
- Jendela konfirmasi pengesahan mengulang peringatan dan **wajib dicentang** "Saya sudah memeriksa peringkat di atas bersama dewan hakim."
- Setelah disahkan: tombol **Gugurkan/Loloskan disembunyikan**, peringkat 1–3 diberi **lingkaran emas**.
- Tombol mata membuka **Rekap Nilai** yang langsung tersaring ke peserta itu.

### Rekap Nilai
- **Nilai sementara sama dengan nilai resmi:** lembar draf yang belum punya nilai per bidang kini dihitung dari catatan kesalahannya (cara yang sama dengan saat dikunci). Kasus 98.92 yang berubah menjadi 99.00 setelah dikunci tidak terjadi lagi.
- Nilai dari lembar draf berwarna krem (tanpa tulisan tambahan).
- Semua angka di tabel rata tengah.

### Tes
- TL-01 s.d. TL-07: pemuatan bertahap 2.780 baris, sumber server di Hasil, keputusan manual dewan hakim, deteksi hakim belum mengunci, nilai draf, dan struktur tampilan.

## 1.2.3 — 17 Desember 2026 (Monitoring: admin bisa melihat semua lembar)

- **Monitoring Penilaian:** tombol **Lihat Lembar** kembali tersedia untuk semua peserta yang sudah punya maqra, termasuk yang **belum dimulai** (sebelumnya hanya bertuliskan "Belum ada nilai"). Admin bisa memeriksa mushaf, maqra, dan rubrik sebelum hakim mulai menilai.
- Lembar tetap **hanya lihat** untuk admin (Mode Pemantauan Admin); database tetap menolak nilai dari admin.
- Peserta yang belum punya maqra bertuliskan "Maqra belum ditetapkan".
- Tes UI-07 disesuaikan.

## 1.2.2 — 17 Desember 2026 (Rekap Nilai & swipe halaman mushaf)

### Rekap Nilai
- **Kolom hakim tidak lagi tertutup di tablet.** Kolom Nilai akhir, Status, dan Rincian tidak lagi menempel di kanan; letaknya tetap di akhir tabel. Yang menempel hanya No. dan Peserta di kiri, jadi saat tabel digeser nilai tiap hakim tetap terlihat. Bila tabel lebih lebar dari layar, muncul petunjuk "Geser tabel ke kanan…".
- **Lebar penuh di layar besar.** Batas lebar 1280 px untuk judul dan filter dihapus, sehingga filter dan tabel sama lebar.
- **Status jujur.** Peserta yang cabang/babaknya belum punya penugasan hakim kini berstatus "Hakim belum ditugaskan" (sebelumnya bisa tampil "Lengkap" dengan Nilai akhir "—"), lengkap dengan peringatan dan tombol Buka Penugasan Hakim.
- **Babak yang sudah disahkan** tetapi penugasan hakimnya sudah dicabut kini tetap menampilkan Nilai akhir dari lembar yang dikunci hakim, sama dengan Hasil & Kelulusan. Kelengkapan di Master Data → Babak untuk babak disahkan dihitung dengan cara yang sama (tidak lagi "0/N"). Babak yang masih berjalan tetap wajib memakai penugasan resmi.
- Kotak cari lebih pendek ("Cari nama atau nomor undian"); nama maqra dan nama peserta tidak lagi terpotong.

### Lembar penilaian hakim: ganti halaman dengan swipe
- Saat alat **Geser** aktif, halaman mushaf bisa dibalik dengan menggeser jari ke samping. Arah mengikuti mushaf: **geser ke kanan = halaman berikutnya**. Pena, stabilo, dan penghapus tidak terpengaruh.
- Geseran tegak (scroll), geseran pendek/lambat, dan cubit dua jari tidak membalik halaman. Saat diperbesar, gambar digeser dulu; halaman baru berganti setelah mentok di tepi.
- Tombol halaman ikut arah mushaf: **‹ = halaman berikutnya, › = halaman sebelumnya**. Di laptop: tombol panah **←** berikutnya, **→** sebelumnya.
- Bilah bawah menampilkan "Hal. maqra 1 dari 2" untuk maqra lebih dari satu halaman. Perangkat sentuh menampilkan petunjuk singkat sekali saja.

### Tes
- RS-01 s.d. RS-05: arah swipe & batasnya, tombol keyboard, kelengkapan babak disahkan, struktur Rekap, dan urutan tombol halaman.

## 1.2.1 — 16 Desember 2026 (perbaikan mendesak Nomor Undian)

### Perbaikan
- **Simpan nomor undian gagal di server: "DELETE requires a WHERE clause".** Fungsi database `set_stage_lottery_numbers` mengosongkan tabel sementara dengan `DELETE` tanpa `WHERE`; Supabase memasang pengaman `pg_safeupdate` untuk setiap panggilan API sehingga perintah itu selalu ditolak. Berdampak pada **Import Nomor Undian** dan tombol **Simpan** manual di panel Nomor Undian. Diperbaiki lewat migrasi baru `20261216_fix_lottery_manual_safeupdate.sql` (fungsi sama persis, hanya `DELETE … WHERE true`). **Wajib dijalankan di SQL Editor Supabase.**
- **Berkas Excel buatan program lain tidak terbaca: "Cannot read properties of undefined (reading 'sheets')".** Berkas .xlsx yang ditulis dengan awalan namespace (`<x:workbook>`, `<x:row>`, gaya OpenXML SDK/skrip/konverter) kini dinormalkan dulu sebelum dibaca. Berlaku untuk keempat impor (Peserta, Kafilah, Soal, Nomor Undian).
- Bila migrasi belum dijalankan, pesan error kini menjelaskan migrasi yang perlu dijalankan (bukan pesan teknis mentah).

### Tes
- LI-12: berkas .xlsx berawalan namespace terbaca & tervalidasi.
- LI-13: semua fungsi database (definisi terakhir) bebas `DELETE`/`UPDATE` tanpa `WHERE`, sehingga masalah serupa tertangkap otomatis sebelum rilis.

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
