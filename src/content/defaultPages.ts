/**
 * Isi BAWAAN halaman publik (dipakai bila Superadmin belum membuat/menerbitkan versi sendiri di menu Konten Situs).
 *
 * PENTING: Kebijakan Privasi & Ketentuan Penggunaan di bawah adalah DRAF AWAL dan perlu ditinjau oleh pihak yang
 * memahami hukum (antara lain UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi) sebelum dianggap final.
 */

export type SitePageCategory = 'panduan' | 'kebijakan' | 'lainnya';

export interface SitePage {
  id?: string;
  slug: string;
  title: string;
  summary: string;
  category: SitePageCategory;
  bodyMd: string;
  status: 'draft' | 'published';
  effectiveDate?: string; // YYYY-MM-DD
  sortOrder: number;
  showInFooter: boolean;
  updatedAt?: string;
  /** true bila isi berasal dari bawaan aplikasi (belum disimpan di database) */
  isDefault?: boolean;
}

const CONTACT_EMAIL = 'admin@mtqsystem.web.id';

export const DEFAULT_SITE_PAGES: SitePage[] = [
  {
    slug: 'panduan/hakim',
    title: 'Panduan Dewan Hakim',
    summary: 'Cara masuk, membuka lembar penilaian, mencatat kesalahan, dan mengunci nilai.',
    category: 'panduan',
    status: 'published',
    sortOrder: 10,
    showInFooter: false,
    isDefault: true,
    bodyMd: `Panduan ini untuk **Dewan Hakim** yang menilai peserta melalui aplikasi Manajemen MTQ. Bacalah sebelum hari lomba dan cobalah masuk ke aplikasi setidaknya sekali.

## 1. Sebelum hari lomba

- Pastikan Anda sudah menerima **email undangan** dan telah mengatur kata sandi. Bila belum, hubungi panitia.
- Gunakan tablet atau laptop dengan browser terbaru. Layar minimal 10 inci sangat disarankan agar mushaf dan lembar penilaian terbaca jelas.
- Untuk pengalaman terbaik, pasang aplikasi melalui **Instal Aplikasi Manajemen MTQ** di menu akun Anda. Aplikasi tetap dapat dipakai dari browser.
- Pastikan baterai penuh dan perangkat terhubung ke internet.
- Tanyakan kepada panitia **babak, cabang, dan bidang** yang Anda pegang, serta **peserta mana** yang menjadi bagian Anda bila dewan hakim dibagi beberapa tim.

## 2. Masuk ke aplikasi

1. Buka halaman **Masuk**, lalu isi email dan kata sandi Anda.
2. Bila lupa kata sandi, pilih **Lupa kata sandi?** dan ikuti tautan yang dikirim ke email Anda.
3. Setelah masuk, menu yang tampil adalah **Peserta Saya**, **Penilaian Mushaf**, dan **Rekap / Riwayat Nilai**.

Jangan meminjamkan akun Anda kepada siapa pun. Setiap nilai tercatat atas nama pemilik akun.

## 3. Peserta Saya

Halaman **Peserta Saya** menampilkan peserta pada babak dan cabang yang ditugaskan kepada Anda, **diurutkan menurut nomor tampil**.

- Status menunjukkan kemajuan penilaian Anda untuk setiap peserta: Belum Dimulai, Berlangsung, atau Final.
- Tanda **Dinilai hakim lain** muncul bila bidang Anda untuk peserta itu sudah dinilai juri lain, misalnya juri dari tim lain.
- Gunakan filter **Belum Dinilai Siapa Pun** untuk melihat peserta yang belum dinilai oleh juri mana pun, atau **Sudah dinilai hakim lain**.
- Gunakan kolom pencarian untuk mencari nomor tampil, nama peserta, atau kafilah.

Tekan **Mulai Menilai**, **Lanjut Menilai**, atau **Lihat Lembar** untuk membuka lembar penilaian peserta.

## 4. Lembar penilaian

Lembar penilaian terdiri dari dua bagian.

### Mushaf

- Mushaf Madinah otomatis membuka halaman maqra peserta.
- Bila maqra melewati beberapa halaman, gunakan tombol halaman sebelumnya dan berikutnya, atau **usap layar** ke kiri/kanan di tablet (arah halaman mengikuti mushaf).
- Perbesar atau perkecil tampilan sesuai kebutuhan.
- Untuk menandai bacaan, pilih **Pena Koreksi** atau **Stabilo Transparan**. Gunakan **Penghapus** atau **Undo** untuk membatalkan coretan, dan kembali ke mode **Geser** untuk menggulir mushaf.
- Coretan tersimpan otomatis bersama lembar penilaian Anda.

Tampilan mushaf di aplikasi adalah alat bantu. Bila ada keraguan, gunakan mushaf cetak resmi yang disediakan panitia sebagai rujukan.

### Menetapkan maqra

- Bila peserta belum punya maqra, tombol di daftar **Peserta Saya** menjadi **Tetapkan Maqra**. Pilih surah, ayat mulai, dan ayat selesai di panel mushaf; halaman terisi otomatis.
- Untuk maqra berikutnya (misalnya soal kedua), tekan **+ Tambah** di kartu peserta.
- Maqra yang Anda tetapkan langsung terlihat oleh hakim lain dan di layar Live Publik, dan tercatat untuk panitia.
- Hakim tidak dapat mengubah atau menghapus maqra. Bila ada maqra yang salah, sampaikan kepada panitia; panitia yang memperbaikinya dengan alasan tercatat.
- Bila maqra diubah oleh hakim lain atau panitia saat Anda membuka lembar, muncul pemberitahuan singkat dan mushaf menyesuaikan.

### Kategori kesalahan

- Tekan **+** untuk menambah satu kesalahan dan **−** untuk mengurangi pada kategori yang sesuai.
- Anda hanya dapat menambah kesalahan pada kategori yang termasuk **bidang tugas Anda**. Bila Anda memegang dua bidang, kategori kedua bidang ditampilkan.
- **Total pengurangan** dan **nilai akhir** lembar Anda diperbarui otomatis.
- Bila peserta memiliki lebih dari satu maqra, setiap maqra dinilai pada lembar tersendiri. Pastikan Anda berada di maqra yang benar.

## 5. Mengunci nilai

1. Setelah peserta selesai membaca, periksa kembali catatan kesalahan Anda.
2. Tekan **Simpan Penilaian**, lalu konfirmasi.
3. Lembar berubah menjadi **Terkunci (Final)**.

Hal penting tentang penguncian:

- Penguncian **wajib dalam keadaan online**.
- Nilai resmi dihitung ulang oleh server berdasarkan kesalahan yang Anda catat.
- Lembar yang sudah dikunci **tidak dapat diubah oleh hakim**. Bila ada kekeliruan, sampaikan kepada admin. Admin dapat membuka kunci lembar sebelum babak disahkan, dengan alasan tertulis yang tercatat permanen, lalu Anda memperbaiki dan mengunci ulang.

## 6. Bekerja dalam tim juri

Bila panitia membagi dewan hakim menjadi beberapa tim:

- Nilailah **hanya peserta bagian tim Anda** sesuai pembagian dari panitia.
- Aplikasi tidak membatasi peserta yang dapat Anda buka. Periksa tanda **Dinilai hakim lain** sebelum mulai menilai agar satu peserta tidak dinilai dua kali pada bidang yang sama.
- Peserta dianggap lengkap bila setiap bidang sudah dinilai oleh satu juri pemegang bidang itu. Anda tidak perlu menilai peserta tim lain.

## 7. Bila koneksi terputus

- Catatan kesalahan tetap tersimpan di perangkat dan dikirim otomatis saat tersambung kembali.
- Lanjutkan menilai seperti biasa. Hindari menutup browser atau menghapus data browser sebelum koneksi pulih.
- Bila muncul jendela **Gagal menyinkronkan**, baca alasannya, lalu pilih **Coba lagi**. Pilih **Buang perubahan ini** hanya bila Anda yakin perubahan tersebut memang tidak diperlukan.
- Penguncian nilai harus menunggu koneksi pulih.

## 8. Rekap dan riwayat nilai

Menu **Rekap / Riwayat Nilai** menampilkan rekap nilai dan riwayat lembar penilaian pada babak yang Anda pegang. Peringkat sementara dan pengesahan hasil hanya dikelola admin, untuk menjaga independensi dewan hakim sebelum hasil disahkan.

## 9. Etika dan hal yang perlu dihindari

- Menilai secara jujur dan mandiri berdasarkan bacaan peserta.
- Tidak membicarakan nilai dengan peserta, pendamping, atau pihak lain sebelum hasil diumumkan.
- Tidak memotret atau menyebarkan layar lembar penilaian dan data peserta.
- Tidak menilai di luar babak, cabang, dan bidang yang ditugaskan.
- Keluar dari aplikasi bila memakai perangkat bersama.

## 10. Bila terjadi kendala

- **Lembar tampil Hanya Baca**: Anda belum ditugaskan pada babak, cabang, atau bidang ini. Hubungi panitia.
- **Kategori kesalahan tidak muncul**: kategori untuk bidang Anda belum terhubung di rubrik cabang. Hubungi panitia.
- **Maqra belum ditetapkan**: peserta belum memiliki soal. Hubungi panitia.
- **Tidak dapat mengunci nilai**: pastikan perangkat terhubung ke internet, lalu coba lagi.

Butuh bantuan? Hubungi panitia penyelenggara atau [${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL}).`
  },
  {
    slug: 'panduan/admin',
    title: 'Panduan Admin Penyelenggara',
    summary: 'Langkah lengkap panitia dari persiapan data, rubrik bawaan, penugasan dewan hakim, undian, layar Live, pengesahan, cetak hasil, hingga pengumuman juara.',
    category: 'panduan',
    status: 'published',
    sortOrder: 20,
    showInFooter: false,
    isDefault: true,
    bodyMd: `Panduan ini untuk **Admin MTQ**, yaitu panitia yang mengelola penyelenggaraan musabaqah di aplikasi Manajemen MTQ. Ikuti bagiannya secara berurutan: setiap tahap memerlukan data dari tahap sebelumnya.

> Ringkasnya: siapkan cabang dan babak, siapkan rubrik, daftarkan kafilah dan peserta, verifikasi berkas, siapkan bank soal, tugaskan dewan hakim, lakukan undian, pantau penilaian, sahkan hasil babak sampai juara, lalu cetak hasil dan umumkan juara.

## 1. Masuk ke aplikasi

1. Buka halaman **Masuk** dan gunakan email serta kata sandi yang Anda terima dari pengelola platform.
2. Bila lupa kata sandi, pilih **Lupa kata sandi?** dan ikuti tautan yang dikirim ke email Anda.
3. Setelah masuk, menu di sebelah kiri dikelompokkan menjadi Ringkasan, Persiapan, Pendaftaran, Pelaksanaan, Hasil, dan Audit.
4. Saat pertama masuk, tur pengenalan singkat memperkenalkan halaman-halaman utama. Tur ini dapat diulang dari tombol bantuan **(?)** di Dashboard.

Satu akun admin hanya dapat melihat dan mengubah data penyelenggaraannya sendiri. Jangan membagikan akun kepada orang lain; setiap perubahan tercatat atas nama pemilik akun.

## 2. Siapkan cabang lomba

Buka **Master Data & Rubrik**, lalu tab **Cabang**.

- Buat satu cabang untuk setiap kombinasi cabang, golongan, dan jenis kelamin. Contoh: **Tilawah Anak Putra**, **Tilawah Anak Putri**, **Tahfizh 10 Juz Putra**.
- Aplikasi tidak memakai kolom jenjang terpisah. Golongan dan jenis kelamin cukup ditulis di nama cabang.
- Tulis nama cabang dengan konsisten. Nama ini dipakai saat mengimpor peserta dan soal, dan harus sama persis.

## 3. Siapkan babak untuk setiap cabang

Tetap di **Master Data & Rubrik**, buka tab **Babak**.

- Setiap cabang memiliki babaknya sendiri. Tekan **Tambah Babak**, lalu pilih cabangnya.
- Isi nama babak (misalnya Penyisihan, Semifinal, Final), **urutan** (Penyisihan = 1, Final = 2), **kuota lolos**, dan **jumlah juara** untuk babak terakhir.
- Nama babak boleh sama di beberapa cabang. Babak "Final" cabang A dan "Final" cabang B adalah dua babak yang berbeda.
- Cabang yang **belum punya babak** ditandai di bawah daftar. Peserta, soal, dan hakim untuk cabang itu belum dapat didaftarkan sampai babaknya dibuat.

Setelah ada lembar penilaian, nama, cabang, dan urutan babak terkunci. Kuota lolos dan jumlah juara masih bisa dikoreksi sampai babak disahkan, dan setiap perubahan tercatat di Log Aktivitas.

## 4. Siapkan rubrik dan kategori kesalahan

Masih di **Master Data & Rubrik**:

- **Rubrik**: daftar bidang penilaian beserta nilai maksimalnya (misalnya Tajwid, Fashahah, Lagu, Suara, atau Tahfizh). Total nilai maksimal harus sesuai nilai awal rubrik.
- **Rubrik bawaan**: rubrik pertama yang dibuat otomatis menjadi rubrik bawaan dan dipakai **semua cabang**. Untuk mengganti, tekan **Jadikan rubrik bawaan** pada rubrik lain.
- **Kategori**: jenis kesalahan yang dicatat dewan hakim beserta besar pengurangannya. Setiap kategori **wajib terhubung ke satu bidang**. Kategori yang tidak terhubung tidak bisa dipakai.
- **Aturan Cabang (opsional)**: hanya untuk cabang yang memakai **rubrik lain** atau **urutan penentu nilai seri** sesuai juknis (misalnya Tajwid lebih dulu). Cabang tanpa aturan cabang memakai rubrik bawaan, dan nilai yang sama di batas kuota lolos atau posisi juara diputuskan dalam **sidang pleno**.

Kotak **Siap lomba?** di Master Data menunjukkan hal yang masih kurang, misalnya cabang yang belum punya rubrik atau bidang yang belum dipegang hakim.

Selesaikan bagian ini **sebelum** penilaian dimulai. Mengubah rubrik di tengah lomba dapat membuat nilai antarpeserta tidak sebanding.

## 5. Daftarkan kafilah

Buka **Kafilah & Peserta**.

- Tambahkan kafilah satu per satu dengan tombol **Tambah Kafilah**, atau impor sekaligus melalui **Impor > Unduh Templat Kafilah**, lalu **Impor Kafilah (.xlsx)**.
- Kolom templat: Kode, Nama, Wilayah, Penanggung Jawab, Telepon, dan Status.
- Kafilah dengan **kode yang sudah ada akan diperbarui**, bukan digandakan. Kode baru akan ditambahkan.

## 6. Daftarkan peserta

Di **Kafilah & Peserta**, gunakan **Impor > Unduh Templat Peserta**, isi templat, lalu **Impor Peserta (.xlsx)**. Peserta juga dapat ditambahkan satu per satu dengan **Tambah Peserta**.

- Kolom **Cabang** harus sama persis dengan nama cabang di Master Data.
- Kolom **Babak** harus berupa babak yang sudah dibuat **untuk cabang itu**.
- Kolom **Kafilah** harus sesuai nama atau kode kafilah yang sudah terdaftar.
- Aplikasi menerima file .xlsx dan .csv, termasuk file dengan beberapa sheet, baris judul di atas tabel, atau format "Format as Table". File .xls lama harus disimpan ulang sebagai .xlsx.
- Sebelum disimpan, aplikasi menampilkan **pratinjau**. Baris yang bermasalah ditolak beserta alasan dan nomor baris Excel-nya; unduh laporan galat untuk memperbaikinya.
- Data peserta disimpan setelah database benar-benar menerimanya. Bila ada baris yang gagal tersimpan, aplikasi menampilkannya.

Data peserta di bawah 18 tahun hanya boleh dimasukkan setelah penyelenggara memperoleh persetujuan orang tua atau wali. Lihat **Kebijakan Privasi**.

## 7. Verifikasi berkas peserta

Di **Kafilah & Peserta**, setiap peserta memiliki status berkas: **Diajukan**, **Diverifikasi**, atau **Ditolak**.

- Periksa kelengkapan berkas di luar aplikasi sesuai ketentuan lomba, lalu tekan **Verifikasi**. Untuk menolak, buka menu **⋯** pada baris peserta dan pilih **Tolak berkas**.
- Hanya peserta **Diverifikasi** yang dapat diundi. Peserta yang masih Diajukan menghalangi undian.
- Peserta **Ditolak** tidak diundi, tidak dinilai, dan tidak ikut peringkat.
- Setelah penilaian babak berjalan, status verifikasi peserta di babak itu terkunci.

## 8. Siapkan bank soal (maqra)

Buka **Bank Soal & Maqra**, tab **Daftar Maqra**.

- Tambahkan soal dengan tombol **Tambah**, atau impor melalui **Impor Soal Excel (.xlsx)**. Isi kode maqra, surah, ayat mulai dan selesai, halaman Mushaf Madinah, cabang, dan babak.
- Saat memilih cabang pada formulir, daftar babak hanya menampilkan babak milik cabang itu.
- Aplikasi memeriksa rentang ayat dan halaman terhadap Mushaf Madinah (halaman 1 sampai 604).
- Hanya soal berstatus **Aktif** yang dapat diundi.
- Setelah sebuah soal dipakai pada lembar penilaian, rentang ayat dan halamannya terkunci. Bila ternyata salah input, buka soal itu lalu pilih **Koreksi Rentang**. Alasan wajib diisi, perubahan berlaku untuk semua peserta yang memakai soal itu, dan tercatat di Log Aktivitas. Nilai yang sudah ada tidak berubah.

### Maqra peserta: tambah, ubah, atau hapus

Maqra tidak harus disiapkan sebelum lomba. Bila maqra ditetapkan di tempat, atau ada maqra yang perlu diganti, buka tab **Penetapan**:

- **Tambah Maqra Peserta**: pilih peserta, lalu isi surah, ayat mulai, dan ayat selesai. Halaman mushaf terisi otomatis.
- Menu **⋯** pada baris peserta, lalu **Ubah maqra**, untuk mengubah maqranya. Alasan wajib diisi. Bila soal itu juga dipakai peserta lain, pilih **Ganti untuk peserta ini saja** atau **Perbaiki untuk semua**.
- Dewan hakim yang bertugas dapat **menambah** maqra langsung dari lembar penilaian (misalnya maqra yang ditentukan di tempat). Mengubah dan menghapus hanya dapat dilakukan admin di sini.
- Maqra yang sudah dinilai tidak dapat dihapus, hanya diubah. Nilai dan catatan kesalahan yang sudah ada tetap tersimpan.
- Maqra yang baru ditetapkan langsung tampil di layar Live Publik bila peserta itu sedang tampil.
- Setelah babak disahkan, maqra tidak dapat diubah lagi.

## 9. Buat akun dan tugaskan dewan hakim

### Membuat akun

Buka **Pengguna & Hakim**, lalu **Tambah Pengguna**. Isi nama lengkap, email, dan peran **Dewan Hakim**. Hakim akan menerima email untuk mengaktifkan akun, atau Anda dapat mengisi kata sandi awal minimal 8 karakter.

### Menugaskan hakim

Buka **Master Data & Rubrik**, tab **Penugasan Hakim**, lalu **Tambah Penugasan**. Setiap penugasan berisi satu hakim, satu babak, satu cabang, dan **bidang penilaian** yang dipegangnya.

- Satu hakim boleh memegang lebih dari satu bidang. Tambahkan satu penugasan untuk setiap bidang.
- **Setiap bidang rubrik wajib dipegang minimal satu hakim.** Bila ada bidang tanpa hakim, babak tidak dapat disahkan.
- Penugasan dibuat terpisah untuk setiap babak. Hakim Penyisihan tidak otomatis menjadi hakim Final.
- Hakim yang tidak ditugaskan pada babak dan cabang tertentu hanya dapat melihat lembar penilaiannya dalam mode baca.

### Dewan hakim dibagi beberapa tim

Bila peserta banyak, dewan hakim dapat dibagi menjadi beberapa tim dalam satu babak. Contoh: Tim A dan Tim B masing-masing memiliki satu Juri Tajwid dan satu Juri Itqon.

1. Tugaskan semua juri dari kedua tim ke babak yang sama, masing-masing dengan bidangnya.
2. Bagi peserta antartim di luar aplikasi, misalnya nomor tampil 1 sampai 20 untuk Tim A dan 21 sampai 40 untuk Tim B, lalu sampaikan kepada para juri.
3. Setiap peserta cukup dinilai oleh satu tim. Peserta dianggap **lengkap** bila setiap bidang pada setiap maqra sudah memiliki lembar final dari minimal satu juri pemegang bidang itu.
4. Peringkat tetap digabung dalam satu cabang.

Aplikasi tidak membatasi juri mana menilai peserta mana. Bila satu peserta tidak sengaja dinilai oleh dua juri pada bidang yang sama, nilai bidang itu dirata-rata. Hal ini tidak salah hitung, tetapi sebaiknya dihindari agar standar penilaian seragam.

## 10. Lakukan undian

Nomor tampil dan maqra ditentukan **per babak** di **Bank Soal & Maqra**.

1. Tekan tombol **Undian**, lalu pilih **cabang** dan **babak**. Undian dijalankan per cabang.
2. Pada **Yang diundi**, pilih **No. tampil**, **Maqra**, atau **Keduanya**, lalu atur jumlah **maqra per peserta**.
3. Periksa daftar peserta dan daftar maqra yang ikut diundi. Maqra yang tidak dapat diundi ditampilkan beserta alasannya, misalnya karena statusnya belum Aktif.
4. Tekan **Acak Sekarang**, periksa hasilnya (bisa **Acak Ulang**), lalu tekan **Simpan Hasil Undian**.

Setiap undian tercatat di tab **Riwayat Undian** sehingga dapat ditelusuri. Setelah penilaian dewan hakim pada babak itu dimulai, undian babak tersebut terkunci.

- Nomor tampil yang sudah ditentukan di luar aplikasi dapat dimasukkan lewat tab **Nomor Undian**, tombol **Impor Nomor Undian (.xlsx)**.
- Untuk menetapkan maqra secara manual, buka menu **⋯** pada baris maqra lalu pilih **Tetapkan ke peserta**, atau tab **Penetapan**.

## 11. Pantau penilaian

- **Monitoring Penilaian** menampilkan peserta dan status lembar nilai setiap hakim, diurutkan menurut cabang, babak, dan nomor tampil.
- **Rekap Nilai Real-Time** menampilkan nilai per hakim dan nilai peserta. Angka abu-abu adalah nilai sementara (lembar belum dikunci hakim). Tekan **Unduh Excel** untuk mengunduh rekap lengkap dengan potongan dan nilai tiap hakim.
- **Dashboard** merangkum peserta yang belum dimulai, berlangsung, menunggu hakim lain, dan lengkap.

Nilai peserta dihitung dengan cara yang sama di semua halaman. Nilai setiap bidang adalah rata-rata dari hakim yang memegang bidang itu, lalu nilai bidang dijumlahkan menjadi nilai akhir.

## 12. Layar Live untuk aula dan penonton

Buka **Live Publik**. Alamat layar publik (/live/kode-penyelenggara) dapat dibuka di komputer yang tersambung ke proyektor, tanpa akun.

1. Pilih cabang dan babak, lalu tekan **Mulai Sesi Live**. **Layar pembuka** tampil lebih dulu: logo, nama acara, cabang dan babak.
2. Pilih **Peserta** untuk menampilkan peserta yang sedang tampil. Gunakan **Sebelumnya** / **Berikutnya** (atau tombol panah) untuk berpindah peserta, dan tampilkan maqranya bila perlu.
3. Saat jeda, pilih **Layar Pembuka** dan isi pesan singkat, misalnya "Istirahat · dilanjutkan pukul 13.30".
4. Tekan **Hentikan Sesi** setelah selesai. Data di layar publik langsung hilang.

Layar Live menampilkan nomor tampil dan maqra. **Nilai peserta yang sedang tampil tidak pernah ditampilkan.**

## 13. Koreksi lembar yang sudah dikunci

Lembar yang sudah dikunci hakim tidak dapat diubah. Bila ada kekeliruan **sebelum babak disahkan**:

1. Buka **Rekap Nilai Real-Time**, lalu buka rincian peserta.
2. Pada lembar hakim yang perlu dikoreksi, pilih **Buka Kunci**.
3. Tulis alasan koreksi dengan jelas, lalu konfirmasi.

Hakim kemudian dapat memperbaiki dan mengunci ulang lembarnya. Setiap pembukaan kunci tercatat permanen di Log Aktivitas.

## 14. Sahkan hasil babak

Buka **Hasil & Kelulusan**, lalu pilih cabang dan babak.

- Kolom **Kelengkapan Penilaian** menunjukkan berapa bidang yang sudah dinilai untuk setiap peserta.
- Babak hanya dapat disahkan bila semua peserta (kecuali yang Ditolak) sudah memiliki maqra, setiap bidang rubrik dipegang minimal satu hakim, dan setiap bidang setiap peserta sudah dinilai.
- Peserta dengan peringkat teratas sesuai kuota otomatis ditandai lolos. Anda dapat meloloskan atau menggugurkan peserta secara manual dengan alasan tertulis.
- Bila nilai akhir peserta sama di batas kuota lolos atau posisi juara (dan tidak terselesaikan oleh urutan penentu di Aturan Cabang, bila ada), keputusan **sidang pleno** dewan hakim wajib dicatat beserta urutan dan alasannya sebelum babak dapat disahkan.
- Tekan **Sahkan & Loloskan ke** babak berikutnya untuk memindahkan peserta yang lolos.
- Koreksi kelulusan setelah babak disahkan hanya lewat tombol **Revisi Hasil**, dengan alasan yang tercatat.

## 15. Sahkan juara

Pada babak terakhir (biasanya Final), tombolnya menjadi **Sahkan Juara**.

- Jumlah juara mengikuti pengaturan babak.
- Hasil yang sudah disahkan tercatat permanen sebagai arsip resmi.
- Podium pemenang tampil di halaman Hasil & Kelulusan.

## 16. Cetak dan unduh hasil

Di **Hasil & Kelulusan**:

- **Cetak**: pilih **Daftar peringkat**, **Daftar juara**, atau **Berita acara pengesahan**. Atur apakah nilai akhir, nilai per bidang, dan asal kafilah ikut tampil, lalu isi penanda tangan, tempat, dan tanggal. Penanda tangan dan tempat diingat untuk cetakan berikutnya. Di jendela cetak, pilih kertas **A4**, aktifkan **Grafis latar** agar logo tercetak, atau pilih **Simpan sebagai PDF**.
- Babak yang belum disahkan dicetak dengan tanda **DRAF**.
- **Unduh Excel**: pilih **Hasil babak ini** (peringkat, nilai per bidang, status) atau **Semua data acara** (satu berkas berisi kafilah, peserta, nomor dan maqra, nilai tiap hakim, hasil, dan log aktivitas) untuk arsip panitia.

## 17. Umumkan juara di layar Live

Setelah babak final **disahkan**:

1. Di **Live Publik**, pilih babak final tersebut dan tekan **Mulai Sesi Live**.
2. Pilih **Pengumuman Juara**. Podium di layar publik masih tertutup.
3. Daftar juara hanya terlihat oleh Anda. Tekan **Tampilkan** pada baris juara yang ingin diumumkan, dalam urutan apa pun. **Juara 1** meminta konfirmasi sekali lagi. Tekan **Sembunyikan** bila keliru.
4. Centang **Tampilkan nilai** atau **Tampilkan asal kafilah** sesuai kebutuhan.

Nama juara yang belum ditampilkan tidak dikirim ke layar publik, sehingga tidak dapat diintip penonton.

## 18. Log Aktivitas

**Log Aktivitas** mencatat tindakan penting: perubahan data, undian, perubahan maqra, pembukaan kunci lembar, pengesahan babak, dan kunjungan pengelola platform dalam Mode Supervisi beserta alasannya. Catatan ini tidak dapat diubah atau dihapus.

Kegiatan yang jarang terjadi saat lomba muncul di kotak **Catatan untuk ditinjau** di bagian atas halaman, dan jumlahnya tampil sebagai angka di menu Log Aktivitas. Contohnya maqra yang diubah setelah dinilai, maqra hasil undian yang diganti, atau lembar yang dibuka kuncinya berulang kali. Biasanya ada alasan yang wajar; cek bersama panitia, lalu tekan **Sudah dicek**.

## 19. Bila terjadi kendala

- **Impor ditolak dengan pesan cabang belum memiliki babak**: buat babaknya di Master Data & Rubrik, tab Babak, lalu impor ulang.
- **Cabang belum punya rubrik**: jadikan salah satu rubrik sebagai rubrik bawaan di tab Rubrik, atau buat Aturan Cabang untuk cabang itu.
- **Undian menyatakan soal tidak mencukupi**: periksa keterangan di bawah daftar maqra. Pastikan maqra berstatus Aktif dan terdaftar pada cabang dan babak yang benar.
- **Babak tidak dapat disahkan karena ada bidang tanpa hakim**: tambahkan penugasan hakim untuk bidang tersebut.
- **Babak tidak dapat disahkan karena penilaian belum lengkap**: buka Monitoring Penilaian dan cari peserta yang bidangnya belum dinilai.
- **Pengumuman Juara tidak bisa dipilih**: babak final belum disahkan.
- **Muncul jendela Gagal menyinkronkan**: baca alasannya, lalu pilih Coba lagi. Bila alasannya menyatakan data ditolak, perbaiki datanya terlebih dahulu.
- **Koneksi terputus**: perubahan disimpan di perangkat dan dikirim otomatis saat tersambung kembali. Pengesahan babak dan penguncian nilai tetap memerlukan koneksi.

Butuh bantuan? Hubungi [${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL}).`
  },
  {
    slug: 'privasi',
    title: 'Kebijakan Privasi',
    summary: 'Data apa yang kami olah, untuk apa, berapa lama, dan hak Anda.',
    category: 'kebijakan',
    status: 'published',
    effectiveDate: '2026-11-19',
    sortOrder: 90,
    showInFooter: true,
    isDefault: true,
    bodyMd: `> Draf awal. Mohon ditinjau oleh pihak yang memahami peraturan pelindungan data pribadi sebelum dinyatakan final.

## 1. Siapa kami
**Manajemen MTQ** (mtqsystem.web.id) adalah platform penilaian digital dan manajemen musabaqah yang digunakan oleh **penyelenggara** MTQ/STQ (misalnya LPTQ atau panitia). Penyelenggara menentukan data peserta apa yang dikumpulkan dan untuk apa; pengelola platform memproses data tersebut atas nama penyelenggara.

## 2. Data yang diolah
- **Peserta:** nama, nama ayah/wali, tanggal lahir, jenis kelamin, asal daerah/lembaga, kafilah/utusan, cabang lomba, nomor undian, maqra, nilai, dan status kelulusan.
- **Panitia, admin, dan dewan hakim:** nama, email, peran, penugasan, serta catatan aktivitas di aplikasi (log audit).
- **Data teknis:** alamat IP, jenis perangkat/browser, dan catatan akses yang dicatat otomatis oleh penyedia layanan hosting dan database.

## 3. Tujuan pengolahan
- Menyelenggarakan musabaqah: pendaftaran, verifikasi, undian, penilaian, rekapitulasi, dan pengesahan hasil.
- Menjaga akuntabilitas: mencatat siapa melakukan apa dan kapan (log audit).
- Menjaga keamanan dan keandalan layanan.

Data **tidak dijual** dan **tidak dipakai untuk iklan**.

## 4. Siapa yang dapat mengakses
- **Penyelenggara** (admin) — data penyelenggaraannya sendiri.
- **Dewan hakim** — data peserta pada babak dan bidang yang ditugaskan.
- **Pengelola platform** — untuk dukungan teknis dan pemeliharaan, terbatas pada yang diperlukan.
- **Penyedia layanan** — penyimpanan database dan hosting aplikasi, yang dapat berlokasi di luar Indonesia.

Hasil yang telah disahkan dapat diumumkan oleh penyelenggara sesuai ketentuan lomba.

**Layar Live Publik.** Penyelenggara dapat menayangkan peserta yang sedang tampil di halaman publik (alamat /live/kode-penyelenggara) yang bisa dibuka siapa pun tanpa login. Data yang tampil hanya nama penyelenggara, cabang/marhalah, babak, nomor undian, nama lengkap, nama ayah, usia (dalam tahun; tanggal lahir tidak ditampilkan), dan asal (kafilah/instansi). Maqra (surat, ayat, halaman mushaf) dirahasiakan dan baru tampil bila panitia menampilkannya saat peserta membaca. **Nilai tidak pernah ditampilkan.** Data ini tampil hanya selama sesi berlangsung dan langsung dihapus dari halaman publik ketika sesi dihentikan. Penyelenggara dapat menyembunyikan nama peserta. Banyak peserta MTQ masih anak-anak, sehingga penyelenggara bertanggung jawab memberi tahu peserta dan orang tua/wali bahwa nama akan ditayangkan, dan wajib menyembunyikan nama bila ada keberatan.

## 5. Penyimpanan dan keamanan
- Akses dibatasi per peran dan per penyelenggara di tingkat database.
- Koneksi terenkripsi (HTTPS).
- Hasil yang disahkan bersifat permanen sebagai arsip resmi penyelenggaraan.
- Data disimpan selama diperlukan untuk penyelenggaraan dan arsip, sesuai keputusan penyelenggara.

## 6. Hak Anda
Anda dapat meminta akses, perbaikan, atau penghapusan data pribadi Anda. Permintaan terkait data peserta diajukan kepada **penyelenggara** lomba; permintaan lain dapat dikirim ke ${CONTACT_EMAIL}. Beberapa data (misalnya hasil yang telah disahkan dan log audit) mungkin perlu dipertahankan untuk kepentingan akuntabilitas.

## 7. Perubahan kebijakan
Kebijakan ini dapat diperbarui. Tanggal berlaku tercantum di halaman ini.

## 8. Kontak
${CONTACT_EMAIL}`
  },
  {
    slug: 'ketentuan',
    title: 'Ketentuan Penggunaan',
    summary: 'Aturan penggunaan platform bagi penyelenggara, panitia, dan dewan hakim.',
    category: 'kebijakan',
    status: 'published',
    effectiveDate: '2026-11-19',
    sortOrder: 91,
    showInFooter: true,
    isDefault: true,
    bodyMd: `> Draf awal. Mohon ditinjau sebelum dinyatakan final.

## 1. Penerimaan
Dengan menggunakan Manajemen MTQ, Anda menyetujui ketentuan ini.

## 2. Akun
- Akun hanya untuk panitia, admin, dan dewan hakim yang **diundang**. Pendaftaran mandiri tidak tersedia.
- Jaga kerahasiaan kata sandi. Setiap tindakan dengan akun Anda tercatat atas nama Anda.
- Segera hubungi penyelenggara bila akun Anda digunakan tanpa izin.

## 3. Kewajiban pengguna
- Mengisi data dengan benar dan sesuai kewenangan.
- Dewan hakim menilai secara jujur, hanya pada babak dan bidang yang ditugaskan.
- Tidak mencoba mengakses data penyelenggara lain atau melewati pembatasan sistem.

## 4. Hasil dan koreksi
- Nilai yang dikunci hakim dan hasil yang disahkan tercatat permanen.
- Koreksi hanya dapat dilakukan sebelum pengesahan, oleh admin, dengan alasan tertulis.
- Keputusan sidang pleno dewan hakim bersifat final sesuai ketentuan penyelenggara.

## 5. Ketersediaan layanan
Kami berupaya menjaga layanan tetap berjalan, termasuk saat koneksi terputus sesaat, namun tidak menjamin layanan bebas gangguan. Penyelenggara disarankan menyiapkan prosedur cadangan.

## 6. Data pribadi
Pengolahan data pribadi mengikuti **Kebijakan Privasi**.

## 7. Perubahan
Ketentuan ini dapat diperbarui. Tanggal berlaku tercantum di halaman ini.

## 8. Kontak
${CONTACT_EMAIL}`
  }
];

export const findDefaultPage = (slug: string): SitePage | undefined =>
  DEFAULT_SITE_PAGES.find((p) => p.slug === slug);

/** Gabungkan halaman dari database dengan bawaan: versi database menang untuk slug yang sama. */
export function mergeWithDefaultPages(dbPages: SitePage[]): SitePage[] {
  const bySlug = new Map<string, SitePage>();
  DEFAULT_SITE_PAGES.forEach((p) => bySlug.set(p.slug, p));
  dbPages.forEach((p) => bySlug.set(p.slug, p));
  return Array.from(bySlug.values()).sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
}


export { pageHref, slugFromPath } from './publicRoutes';
