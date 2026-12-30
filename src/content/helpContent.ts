import type { TutorialTopicKey } from './landing';

/**
 * Bantuan per halaman (tombol "?" di samping judul halaman) dan kiat Dewan Hakim.
 * Isi ini juga menjadi bahan jawaban Asisten AI (lihat scripts/build-ai-knowledge.ts),
 * jadi tulislah sesuai tampilan aplikasi yang sebenarnya.
 */

export interface PageHelp {
  /** Judul halaman seperti di menu. */
  title: string;
  /** Satu-dua kalimat: untuk apa halaman ini. */
  intro: string;
  /** Langkah singkat (3–6 butir). */
  steps: string[];
  /** Halaman Panduan lengkap. */
  guideHref: string;
  /** Kunci video tutorial (Konten Situs → Video Tutorial). */
  video?: TutorialTopic;
}

export type TutorialTopic = TutorialTopicKey;

/** Bantuan untuk Admin / Panitia, per halaman (kunci = id halaman di aplikasi). */
export const ADMIN_HELP: Record<string, PageHelp> = {
  dashboard: {
    title: 'Dashboard',
    intro: 'Ringkasan acara: jumlah peserta, babak yang berjalan, dan kemajuan penilaian. Kartu Persiapan Acara menunjukkan langkah yang belum selesai.',
    steps: [
      'Kerjakan langkah di kartu Persiapan Acara dari atas; tiap langkah punya tautan ke halamannya.',
      'Pantau kartu ringkasan untuk melihat peserta, hakim, dan penilaian yang sudah masuk.',
      'Pada hari lomba, buka Monitoring Penilaian dan Rekap Nilai Real-Time dari menu.'
    ],
    guideHref: '/panduan/admin',
    video: 'mulai'
  },
  master_data: {
    title: 'Master Data & Rubrik',
    intro: 'Halaman ini menentukan apa yang dinilai: cabang lomba, rubrik dan bidangnya, kategori kesalahan, babak, serta hakim yang memegang tiap bidang.',
    steps: [
      'Tab Cabang: tambah cabang (mis. Hifzh 10 Juz Putra). Kodenya terisi otomatis.',
      'Tab Rubrik: buat rubrik, lalu tambahkan bidang beserta nilai maksimalnya. Rubrik pertama otomatis menjadi rubrik bawaan untuk semua cabang.',
      'Tab Kategori: tambahkan kategori kesalahan dan besar potongannya untuk tiap bidang. Bisa disalin dari rubrik lain.',
      'Tab Aturan Cabang (opsional): hanya untuk cabang yang memakai rubrik lain atau urutan penentu nilai seri dari juknis. Tanpa aturan cabang, nilai seri di batas kuota atau posisi juara diputuskan sidang pleno.',
      'Tab Babak: atur babak dan kuota lolos.',
      'Tab Penugasan Hakim: tugaskan hakim ke bidang pada babak tertentu.',
      'Kotak "Siap lomba?" di atas tab menunjukkan hal yang masih kurang.'
    ],
    guideHref: '/panduan/admin',
    video: 'master_data'
  },
  user_management: {
    title: 'Pengguna & Hakim',
    intro: 'Membuat akun admin dan dewan hakim. Setiap akun menerima email undangan untuk mengatur kata sandi.',
    steps: [
      'Tekan Tambah Pengguna, isi nama, email, dan peran (Admin atau Dewan Hakim).',
      'Hakim menerima email undangan; minta mereka membuka email itu dan mengatur kata sandi.',
      'Bila hakim lupa kata sandi, kirim email reset dari baris akunnya.',
      'Penugasan hakim ke bidang dilakukan di Master Data → tab Penugasan Hakim.'
    ],
    guideHref: '/panduan/admin',
    video: 'hakim'
  },
  kafilah: {
    title: 'Kafilah & Peserta',
    intro: 'Daftar kafilah (utusan/lembaga) dan pesertanya per cabang.',
    steps: [
      'Tambah kafilah satu per satu, atau unduh Template Kafilah lalu Import Kafilah (.xlsx).',
      'Tambah peserta, atau unduh Template Peserta lalu Import Peserta (.xlsx).',
      'Ubah status berkas peserta menjadi Diverifikasi atau Ditolak. Hanya peserta Diverifikasi yang dapat diundi.',
      'Ekspor peserta ke Excel bila perlu dilengkapi, lalu impor kembali untuk memperbarui.'
    ],
    guideHref: '/panduan/admin',
    video: 'peserta'
  },
  bank_soal: {
    title: 'Bank Soal & Maqra',
    intro: 'Menyiapkan maqra dari Mushaf Madinah dan menetapkan maqra serta nomor tampil peserta di setiap babak.',
    steps: [
      'Tambah maqra (surat, ayat, halaman) atau Import Soal Excel (.xlsx) dari template.',
      'Tekan Undian, pilih babak dan cabang, lalu Mulai Pengundian Acak dan Terapkan & Simpan Hasil Undian.',
      'Nomor tampil juga bisa diisi manual atau lewat Import Nomor Undian (.xlsx).',
      'Hanya soal berstatus Aktif dan peserta Diverifikasi yang ikut diundi.',
      'Maqra yang sudah dipakai di lembar hakim terkunci dan tidak bisa diubah.'
    ],
    guideHref: '/panduan/admin',
    video: 'maqra'
  },
  penilaian_hakim: {
    title: 'Monitoring Penilaian',
    intro: 'Memantau kemajuan dewan hakim di babak yang berjalan: siapa yang sudah menilai dan siapa yang belum mengunci lembar.',
    steps: [
      'Pilih cabang dan babak yang sedang berjalan.',
      'Lihat hakim yang belum selesai; ingatkan mereka untuk menekan Simpan Penilaian.',
      'Buka lembar peserta untuk melihat catatan kesalahan dari setiap hakim.'
    ],
    guideHref: '/panduan/admin',
    video: 'rekap'
  },
  rekap_nilai: {
    title: 'Rekap Nilai Real-Time',
    intro: 'Nilai setiap peserta dari semua hakim, diperbarui otomatis saat hakim menyimpan penilaian.',
    steps: [
      'Pilih cabang dan babak.',
      'Angka berwarna krem adalah nilai sementara (lembar belum dikunci hakim).',
      'Tekan baris peserta untuk melihat rincian per hakim dan per bidang.',
      'Tekan Unduh Excel untuk mengunduh rekap, lengkap dengan potongan dan nilai tiap hakim.'
    ],
    guideHref: '/panduan/admin',
    video: 'rekap'
  },
  hasil_kelulusan: {
    title: 'Hasil & Kelulusan',
    intro: 'Peringkat resmi babak dan pengesahan. Setelah disahkan, hasil dibekukan dan peserta yang lolos masuk babak berikutnya.',
    steps: [
      'Pilih cabang dan babak; pastikan semua peserta sudah dinilai lengkap.',
      'Bila ada nilai seri di batas kuota atau posisi juara, putuskan dalam sidang pleno.',
      'Tekan tombol Sahkan (atau Sahkan Juara di babak final) dan konfirmasi.',
      'Koreksi setelah disahkan hanya lewat Revisi Hasil, dengan alasan yang tercatat.',
      'Tekan Cetak untuk daftar peringkat, daftar juara, atau berita acara pengesahan (bisa disimpan sebagai PDF). Unduh Excel berisi hasil babak ini atau semua data acara.'
    ],
    guideHref: '/panduan/admin',
    video: 'hasil'
  },
  live_scoring: {
    title: 'Live Publik',
    intro: 'Mengatur layar Live untuk aula dan penonton: layar pembuka, nomor tampil, maqra peserta, dan pengumuman juara di alamat /live/<kode penyelenggara>. Nilai peserta yang sedang tampil tidak pernah ditampilkan.',
    steps: [
      'Pilih cabang dan babak, lalu tekan Mulai Sesi Live. Layar pembuka tampil lebih dulu.',
      'Buka alamat layar Live di komputer yang tersambung ke proyektor.',
      'Pilih Peserta untuk menampilkan peserta, atau Layar Pembuka saat jeda (boleh ditambah pesan, mis. waktu istirahat).',
      'Atur peserta yang sedang tampil dan maqra yang ditampilkan dari halaman ini.',
      'Setelah babak final disahkan, pilih Pengumuman Juara. Daftar juara hanya terlihat oleh Anda; tekan Tampilkan di baris juara yang ingin ditampilkan (Juara 1 meminta konfirmasi). Nilai dan asal kafilah bisa ditampilkan atau tidak.'
    ],
    guideHref: '/panduan/admin'
  },
  log_aktivitas: {
    title: 'Log Aktivitas',
    intro: 'Catatan permanen setiap tindakan penting: undian, penguncian lembar, revisi, dan pengesahan.',
    steps: [
      'Gunakan pencarian dan filter untuk menemukan tindakan tertentu.',
      'Setiap baris mencatat waktu, pengguna, dan rinciannya; catatan tidak bisa diubah.',
      'Pakai log ini untuk menjawab keberatan setelah lomba.'
    ],
    guideHref: '/panduan/admin'
  }
};

/** Bantuan untuk Dewan Hakim. */
export const JUDGE_HELP: Record<string, PageHelp> = {
  penilaian_hakim: {
    title: 'Peserta Saya',
    intro: 'Daftar peserta yang menjadi tugas Anda di babak yang berjalan.',
    steps: [
      'Pilih peserta yang sedang tampil.',
      'Tekan tombol untuk membuka lembar mushaf dan penilaian.',
      'Peserta yang sudah Anda kunci ditandai selesai.'
    ],
    guideHref: '/panduan/hakim',
    video: 'penilaian'
  },
  penilaian_dual_panel: {
    title: 'Penilaian Mushaf',
    intro: 'Mushaf di kiri membuka halaman maqra peserta; kategori kesalahan bidang Anda ada di kanan.',
    steps: [
      'Ketuk + setiap kali peserta keliru, − bila salah ketuk. Nilai tersimpan otomatis.',
      'Geser mushaf atau pakai tombol panah untuk pindah halaman.',
      'Setelah peserta selesai, tekan Simpan Penilaian lalu konfirmasi. Lembar yang terkunci tidak bisa diubah lagi.',
      'Menyimpan penilaian wajib dalam keadaan online.'
    ],
    guideHref: '/panduan/hakim',
    video: 'penilaian'
  },
  rekap_nilai: {
    title: 'Rekap / Riwayat Nilai',
    intro: 'Nilai yang sudah Anda berikan pada babak ini.',
    steps: ['Pilih babak untuk melihat riwayat nilai Anda.', 'Lembar yang sudah dikunci tidak bisa diubah dari sini.'],
    guideHref: '/panduan/hakim',
    video: 'penilaian'
  }
};

/** Kiat singkat yang muncul sekali saat hakim pertama kali membuka lembar penilaian. */
export const JUDGE_TIPS: Array<{ title: string; body: string }> = [
  {
    title: 'Catat setiap kesalahan',
    body: 'Ketuk + pada kategori kesalahan setiap kali peserta keliru, atau − bila salah ketuk. Nilai tersimpan otomatis.'
  },
  {
    title: 'Mushaf sudah di halaman maqra',
    body: 'Mushaf di sebelah kiri membuka halaman maqra peserta. Geser atau pakai tombol panah untuk pindah halaman.'
  },
  {
    title: 'Kunci setelah selesai',
    body: 'Setelah peserta selesai, tekan Simpan Penilaian lalu konfirmasi. Lembar yang terkunci tidak bisa diubah lagi, dan menyimpan wajib dalam keadaan online.'
  }
];

/** Ilustrasi di tur pengenalan: gambar hero landing page, ilustrasi kecil, atau tampilan mini langkah landing page. */
export type TourIllustration = 'hero' | 'checklist' | 'userForm' | 'siapkan' | 'peserta' | 'maqra' | 'rekap' | 'sahkan';

export interface TourStep {
  title: string;
  /** Kelompok menu (Ringkasan, Persiapan, ...). Kosong untuk langkah sambutan. */
  group?: string;
  body: string;
  hint?: string;
  illustration: TourIllustration;
  /** Menu di samping yang disorot (id halaman). */
  nav: string[];
}

/** Tur pengenalan untuk Admin / Panitia: 8 langkah, mengikuti urutan kerja dan menu di samping. */
export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Selamat datang di Manajemen MTQ',
    body: 'Kami kenalkan halaman-halaman utama dalam 8 langkah singkat, sesuai urutan kerja panitia.',
    hint: 'Tur ini bisa dibuka lagi kapan saja dari panel bantuan ? di Dashboard.',
    illustration: 'hero',
    nav: []
  },
  {
    title: 'Dashboard',
    group: 'Ringkasan',
    body: 'Ringkasan acara: peserta, babak yang berjalan, dan kemajuan penilaian. Kartu Persiapan Acara menunjukkan langkah yang belum selesai.',
    illustration: 'checklist',
    nav: ['dashboard']
  },
  {
    title: 'Master Data & Rubrik',
    group: 'Persiapan',
    body: 'Tentukan apa yang dinilai: cabang, rubrik dan bidang, kategori kesalahan, aturan cabang (opsional), babak dan kuota lolos, serta penugasan hakim.',
    illustration: 'siapkan',
    nav: ['master_data']
  },
  {
    title: 'Pengguna & Hakim',
    group: 'Persiapan',
    body: 'Buat akun admin dan dewan hakim. Setiap akun menerima email undangan untuk mengatur kata sandi.',
    illustration: 'userForm',
    nav: ['user_management']
  },
  {
    title: 'Kafilah & Peserta',
    group: 'Pendaftaran',
    body: 'Daftarkan kafilah dan peserta, manual atau impor Excel, lalu tandai berkasnya Diverifikasi. Hanya peserta terverifikasi yang ikut diundi.',
    illustration: 'peserta',
    nav: ['kafilah']
  },
  {
    title: 'Bank Soal & Maqra',
    group: 'Persiapan',
    body: 'Siapkan maqra dari Mushaf Madinah, lalu undi atau isi nomor tampil dan maqra setiap peserta.',
    illustration: 'maqra',
    nav: ['bank_soal']
  },
  {
    title: 'Hari lomba',
    group: 'Pelaksanaan',
    body: 'Dewan hakim menilai di tablet. Pantau lembar yang belum dikunci di Monitoring Penilaian, lihat nilai masuk di Rekap Nilai Real-Time, dan tampilkan nomor tampil serta maqra di layar aula lewat menu Live Publik.',
    illustration: 'rekap',
    nav: ['penilaian_hakim', 'rekap_nilai', 'live_scoring']
  },
  {
    title: 'Hasil & Log Aktivitas',
    group: 'Hasil · Audit',
    body: 'Sahkan hasil setiap babak; peserta yang lolos otomatis masuk babak berikutnya. Setiap keputusan tercatat permanen di Log Aktivitas.',
    illustration: 'sahkan',
    nav: ['hasil_kelulusan', 'log_aktivitas']
  }
];
