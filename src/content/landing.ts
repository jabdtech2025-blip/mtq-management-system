/**
 * Seluruh teks landing page ada di sini (bukan di JSX), supaya nanti bisa
 * diganti CMS tanpa mengubah komponen. Ubah isi di file ini saja.
 */

export interface LandingContact {
  address: string;
  email: string;
  whatsappNumber: string; // format internasional tanpa '+', mis. 6282134342089
  whatsappDisplay: string;
  whatsappMessage: string;
  /** Pesan pembuka WhatsApp untuk tombol "Minta Akses Demo". */
  demoMessage: string;
}

/** Ilustrasi antarmuka mini (dibuat dengan kode, bukan tangkapan layar) untuk kartu "Tiga tantangan". */
export type ChallengeVisual = 'rekap' | 'hitung' | 'log';
/** Tampilan mini untuk tiap langkah di bagian Tahapan. */
export type StepScreen = 'siapkan' | 'peserta' | 'maqra' | 'nilai' | 'rekap' | 'sahkan';
/** Ikon kartu fitur. */
export type FeatureIcon = 'mushaf' | 'tablet' | 'grafik' | 'kunci' | 'layar' | 'excel' | 'pengguna' | 'awan';

export interface LandingChallenge {
  title: string;
  body: string;
  visual: ChallengeVisual;
}

export interface LandingStep {
  title: string;
  body: string;
  screen: StepScreen;
}

export interface LandingFeature {
  icon: FeatureIcon;
  title: string;
  body: string;
}

export interface LandingFaq {
  question: string;
  answer: string;
}

export interface LandingPlan {
  name: string;
  price: string;
  unit: string;
  description: string;
  /** Label sorotan di atas kartu (mis. "Paling hemat"). Kosong = tanpa label. */
  badge: string;
  features: string[];
}

export interface LandingTutorial {
  topic: TutorialTopicKey;
  title: string;
  /** Alamat video (mis. YouTube). Kosong = belum ada video; tidak ditampilkan. */
  url: string;
}

export type TutorialTopicKey = 'mulai' | 'master_data' | 'peserta' | 'hakim' | 'maqra' | 'penilaian' | 'rekap' | 'hasil';

export interface LandingTestimonial {
  quote: string;
  name: string;
  role: string;
}

export interface LandingContent {
  brand: { name: string; tagline: string; markCaption: string };
  nav: { label: string; href: string }[];
  hero: {
    chip: string;
    title: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    highlights: string[];
    backgroundImage: string;
  };
  background: { chip: string; title: string; body: string; cards: LandingChallenge[] };
  roles: { chip: string; title: string; items: { title: string; body: string }[] };
  steps: { chip: string; title: string; body: string; items: LandingStep[] };
  features: { chip: string; title: string; body: string; items: LandingFeature[] };
  integrity: {
    chip: string;
    title: string;
    body: string;
    points: string[];
    logImage: string;
    logImageAlt: string;
    logWindowTitle: string;
    lockBadgeTitle: string;
    lockBadgeBody: string;
  };
  pricing: {
    chip: string;
    title: string;
    body: string;
    linkLabel: string;
    plans: LandingPlan[];
    pageTitle: string;
    pageBody: string;
    orderTitle: string;
    orderSteps: string[];
    orderCta: string;
    faqTitle: string;
    faq: LandingFaq[];
    note: string;
  };
  testimonials: { chip: string; title: string; quotes: LandingTestimonial[] };
  tutorials: { title: string; videos: LandingTutorial[] };
  faq: { title: string; items: LandingFaq[]; contactPrompt: string };
  cta: { title: string; body: string; primary: string; secondary: string };
  footer: { about: string; copyright: string };
  contact: LandingContact;
}

export const landingContent: LandingContent = {
  brand: {
    name: 'Manajemen MTQ',
    tagline: 'Musabaqah Digital',
    markCaption: 'MUSABAQAH · DIGITAL'
  },
  nav: [
    { label: 'Beranda', href: '#beranda' },
    { label: 'Fitur', href: '#fitur' },
    { label: 'Tahapan', href: '#tahapan' },
    { label: 'Integritas', href: '#integritas' },
    { label: 'Harga', href: '#harga' },
    { label: 'Tanya Jawab', href: '#tanya-jawab' }
  ],
  hero: {
    chip: 'Sistem Penilaian Musabaqah · MTQ, MHQ & STQ',
    title: 'Penilaian yang tertib, hasil yang dapat dipertanggungjawabkan.',
    subtitle:
      'Untuk panitia musabaqah pondok, sekolah, kampus, dan lembaga: dari persiapan rubrik sampai pengesahan juara, setiap keputusan terekam dan dapat dipertanggungjawabkan.',
    primaryCta: 'Minta Akses Demo',
    secondaryCta: 'Lihat Harga',
    highlights: ['Mushaf Madinah 604 halaman', 'Nilai dihitung server', 'Hasil terkunci setelah disahkan'],
    backgroundImage: '/landing/hero-podium.webp'
  },
  background: {
    chip: 'Latar Belakang',
    title: 'Tiga tantangan yang kami jawab',
    body: 'Rekapitulasi manual memakan waktu, rawan salah hitung, dan sulit dipertanggungjawabkan saat ada keberatan.',
    cards: [
      {
        title: 'Waktu rekapitulasi',
        body: 'Nilai tersedia saat hakim mengunci lembar, tanpa menyalin ulang dari kertas.',
        visual: 'rekap'
      },
      {
        title: 'Ketepatan perhitungan',
        body: 'Potongan dan peringkat dihitung server sesuai rubrik yang ditetapkan panitia.',
        visual: 'hitung'
      },
      {
        title: 'Akuntabilitas keputusan',
        body: 'Undian, koreksi, dan pengesahan terekam lengkap untuk menjawab keberatan.',
        visual: 'log'
      }
    ]
  },
  roles: {
    chip: 'Pengguna',
    title: 'Peran yang jelas, wewenang yang terbatas',
    items: [
      {
        title: 'Panitia Penyelenggara',
        body: 'Mengelola peserta, rubrik, bank soal, undian, pemantauan penilaian, dan pengesahan hasil.'
      },
      {
        title: 'Dewan Hakim',
        body: 'Menilai peserta pada babak dan bidang yang ditugaskan; tidak dapat mengubah lembar hakim lain.'
      },
      {
        title: 'Kafilah & Penonton',
        body: 'Mengikuti nomor tampil dan maqra peserta lewat layar Live, tanpa perlu akun.'
      }
    ]
  },
  steps: {
    chip: 'Tahapan',
    title: 'Enam langkah dari persiapan sampai juara',
    body: 'Alur kerja panitia dan dewan hakim di dalam aplikasi, dari persiapan sampai pengumuman juara.',
    items: [
      {
        title: 'Siapkan lomba',
        body: 'Cabang, rubrik dan bidang, kategori kesalahan, babak serta kuota lolos.',
        screen: 'siapkan'
      },
      {
        title: 'Peserta & dewan hakim',
        body: 'Input atau impor Excel kafilah dan peserta; buat akun hakim dan tugaskan per bidang.',
        screen: 'peserta'
      },
      {
        title: 'Maqra & nomor tampil',
        body: 'Maqra dari Mushaf Madinah 604 halaman; tetapkan maqra dan nomor tampil tiap babak.',
        screen: 'maqra'
      },
      {
        title: 'Penilaian di tablet',
        body: 'Hakim melihat halaman mushaf maqra peserta, mengetuk setiap kesalahan, lalu mengunci lembar.',
        screen: 'nilai'
      },
      {
        title: 'Pantau & rekap',
        body: 'Panitia melihat hakim yang belum selesai dan rekap nilai yang terus diperbarui.',
        screen: 'rekap'
      },
      {
        title: 'Sahkan & umumkan',
        body: 'Peringkat disahkan, peserta lolos ke babak berikutnya, dan nomor tampil serta maqra dipandu lewat layar Live.',
        screen: 'sahkan'
      }
    ]
  },
  features: {
    chip: 'Fitur',
    title: 'Kelengkapan untuk penyelenggaraan resmi',
    body: 'Semua yang dibutuhkan panitia dan dewan hakim di hari lomba, dalam satu aplikasi.',
    items: [
      {
        icon: 'mushaf',
        title: 'Mushaf Madinah di lembar hakim',
        body: 'Halaman maqra peserta terbuka otomatis, lengkap 604 halaman.'
      },
      {
        icon: 'tablet',
        title: 'Penilaian per bidang',
        body: 'Hakim hanya mengisi bidang tugasnya; nilai bidang dirata-rata dari hakim pemegangnya.'
      },
      {
        icon: 'grafik',
        title: 'Rekap & peringkat real-time',
        body: 'Peringkat dihitung server dan diperbarui saat lembar dikunci.'
      },
      {
        icon: 'kunci',
        title: 'Pengaman & revisi tercatat',
        body: 'Lembar terkunci tidak bisa diubah; koreksi wajib beralasan dan masuk Log Aktivitas.'
      },
      {
        icon: 'layar',
        title: 'Layar Live untuk penonton',
        body: 'Nomor tampil dan maqra peserta di layar aula, tanpa akun. Nilai tidak pernah ditampilkan.'
      },
      {
        icon: 'excel',
        title: 'Impor & ekspor Excel',
        body: 'Kafilah, peserta, maqra, dan nomor undian bisa diimpor sekaligus.'
      }
    ]
  },
  integrity: {
    chip: 'Integritas',
    title: 'Aturan dijaga di tingkat database',
    body: 'Berlaku untuk seluruh peran, termasuk admin, sehingga tidak dapat dilewati dari aplikasi.',
    points: [
      'Hasil yang disahkan dibekukan permanen',
      'Setiap tindakan penting tercatat',
      'Hakim hanya menilai bidang tugasnya',
      'Data antar-penyelenggara terpisah',
      'Koreksi hanya oleh admin, dengan alasan',
      'Tetap berjalan saat koneksi putus sesaat'
    ],
    logImage: '/landing/app-log.webp',
    logImageAlt: 'Log aktivitas berisi tindakan pengguna, modul, dan rincian yang tercatat permanen',
    logWindowTitle: 'Log Aktivitas · permanen',
    lockBadgeTitle: 'Hasil Babak Final terkunci',
    lockBadgeBody: 'Snapshot resmi · tidak dapat diubah'
  },
  pricing: {
    chip: 'Harga',
    title: 'Harga jelas, dihitung per acara',
    body: 'Minta akses demo gratis dulu. Pilih paket per acara, atau paket Musim untuk beberapa acara sekaligus.',
    linkLabel: 'Lihat detail harga',
    plans: [
      {
        name: 'Acara',
        price: 'Rp 750.000',
        unit: 'per acara',
        description: 'Untuk satu acara hingga 100 peserta.',
        badge: '',
        features: ['Semua cabang & babak', 'Penilaian hakim di tablet', 'Rekap, hasil & pengesahan', 'Live score & cetak hasil']
      },
      {
        name: 'Acara Besar',
        price: 'Rp 1.250.000',
        unit: 'per acara',
        description: 'Untuk satu acara lebih dari 100 peserta.',
        badge: '',
        features: ['Semua isi paket Acara', 'Peserta tanpa batas', 'Impor peserta & maqra dari Excel', 'Bantuan WhatsApp saat acara']
      },
      {
        name: 'Musim',
        price: 'Rp 3.000.000',
        unit: '5 acara · 12 bulan',
        description: 'Untuk penyelenggara dengan beberapa jenjang dalam satu musim.',
        badge: 'Paling hemat',
        features: ['Semua isi paket Acara Besar', 'Sekitar Rp 600 rb per acara', 'Data antarjenjang tersimpan', 'Prioritas bantuan']
      },
      {
        name: 'Pendampingan',
        price: 'Rp 500.000',
        unit: 'per hari + transport',
        description: 'Operator kami hadir di lokasi pada hari lomba.',
        badge: '',
        features: ['Persiapan rubrik sesuai juknis', 'Pelatihan singkat dewan hakim', 'Operator di lokasi', 'Bisa ditambahkan ke paket apa pun']
      }
    ],
    pageTitle: 'Harga',
    pageBody:
      'Bayar per acara, atau ambil paket Musim untuk beberapa acara dalam setahun. Tanpa biaya pendaftaran. Minta akses demo gratis sebelum memilih.',
    orderTitle: 'Cara memesan',
    orderSteps: [
      'Minta akses demo untuk memastikan alurnya cocok.',
      'Hubungi kami lewat WhatsApp: sebutkan nama acara, tanggal, dan perkiraan jumlah peserta.',
      'Lakukan pembayaran sesuai paket yang dipilih.',
      'Akun penyelenggara Anda diaktifkan dan siap disiapkan.'
    ],
    orderCta: 'Hubungi via WhatsApp',
    faqTitle: 'Pertanyaan seputar harga',
    faq: [
      {
        question: 'Apa yang dihitung sebagai satu acara?',
        answer: 'Satu penyelenggaraan musabaqah pada tanggal dan lokasi tertentu, dengan semua cabang dan babaknya.'
      },
      {
        question: 'Apakah ada biaya untuk dewan hakim atau peserta?',
        answer: 'Tidak. Akun hakim dan data peserta sudah termasuk dalam paket.'
      },
      {
        question: 'Bagaimana bila jumlah peserta melebihi 100?',
        answer: 'Paket akan disesuaikan ke Acara Besar dengan membayar selisihnya.'
      },
      {
        question: 'Apakah data acara tetap tersimpan?',
        answer: 'Ya. Hasil, rekap, dan log aktivitas tetap bisa dibuka setelah acara selesai.'
      }
    ],
    note: 'Harga dapat berubah. Harga terbaru selalu tercantum di halaman ini.'
  },
  testimonials: {
    chip: 'Testimoni',
    title: 'Kata penyelenggara',
    quotes: []
  },
  tutorials: {
    title: 'Video Tutorial',
    videos: [
      { topic: 'mulai', title: 'Mengenal Manajemen MTQ', url: '' },
      { topic: 'master_data', title: 'Menyiapkan cabang, rubrik & babak', url: '' },
      { topic: 'peserta', title: 'Mendaftarkan kafilah & peserta', url: '' },
      { topic: 'hakim', title: 'Membuat akun & menugaskan hakim', url: '' },
      { topic: 'maqra', title: 'Maqra & nomor tampil', url: '' },
      { topic: 'penilaian', title: 'Menilai di tablet (Dewan Hakim)', url: '' },
      { topic: 'rekap', title: 'Memantau penilaian & rekap', url: '' },
      { topic: 'hasil', title: 'Mengesahkan hasil & layar Live', url: '' }
    ]
  },
  faq: {
    title: 'Pertanyaan yang sering diajukan',
    items: [
      {
        question: 'Berapa biayanya?',
        answer:
          'Mulai Rp 750.000 per acara hingga 100 peserta. Ada juga paket Acara Besar, paket Musim untuk beberapa acara, dan pendampingan di lokasi. Rinciannya ada di halaman Harga.'
      },
      {
        question: 'Apakah bisa dicoba sebelum membayar?',
        answer:
          'Bisa. Minta akses demo lewat WhatsApp; kami kirimkan tautan untuk mencoba aplikasi dengan data contoh, gratis.'
      },
      {
        question: 'Apakah peserta perlu membuat akun?',
        answer: 'Tidak. Akun hanya untuk panitia dan dewan hakim, dibuat atau diundang oleh administrator.'
      },
      {
        question: 'Perangkat apa yang dibutuhkan dewan hakim?',
        answer: 'Tablet atau laptop dengan browser modern. Tidak perlu memasang aplikasi tambahan.'
      },
      {
        question: 'Bagaimana bila koneksi internet terputus?',
        answer: 'Perubahan disimpan sementara di perangkat dan dikirim otomatis saat koneksi pulih.'
      },
      {
        question: 'Apakah rubrik dapat mengikuti juknis setempat?',
        answer:
          'Dapat. Bidang, nilai maksimum, bobot potongan, dan kuota ditetapkan panitia. Cabang yang memakai rubrik lain dapat diberi aturan cabang sendiri.'
      },
      {
        question: 'Bagaimana penanganan nilai seri?',
        answer:
          'Nilai yang sama di batas kuota kelulusan atau di posisi juara diputuskan dalam sidang pleno. Bila juknis menetapkan urutan penentu nilai seri, panitia dapat mengaturnya per cabang.'
      },
      {
        question: 'Apakah hasil dapat diubah setelah disahkan?',
        answer:
          'Tidak. Hasil yang disahkan bersifat final dan mengikat; koreksi hanya dapat dilakukan sebelum pengesahan.'
      }
    ],
    contactPrompt: 'Masih ada pertanyaan? Hubungi kami lewat WhatsApp'
  },
  cta: {
    title: 'Mulai gunakan untuk penyelenggaraan berikutnya',
    body: 'Minta akses demo gratis, lalu hubungi kami untuk membuka akun acara Anda.',
    primary: 'Minta Akses Demo',
    secondary: 'Lihat Harga'
  },
  footer: {
    about: 'Platform penilaian dan manajemen musabaqah untuk penyelenggaraan MTQ, MHQ, dan STQ.',
    copyright: 'Manajemen MTQ. Seluruh hak dilindungi.'
  },
  contact: {
    address: 'Kalibagor, Banyumas, Jawa Tengah',
    email: 'admin@mtqsystem.web.id',
    whatsappNumber: '6282134342089',
    whatsappDisplay: '+62 821-3434-2089',
    whatsappMessage: "Assalamu'alaikum, saya ingin informasi tentang Manajemen MTQ.",
    demoMessage: "Assalamu'alaikum, saya ingin mencoba demo Manajemen MTQ. Nama lembaga/acara: "
  }
};

export const whatsappLink = (contact: LandingContact, message: string = contact.whatsappMessage): string =>
  `https://wa.me/${contact.whatsappNumber}?text=${encodeURIComponent(message)}`;

/** Tautan WhatsApp untuk meminta akses demo (demo hanya lewat tautan undangan). */
export const demoRequestLink = (contact: LandingContact): string => whatsappLink(contact, contact.demoMessage || contact.whatsappMessage);

/* -------------------------------------------------------------------------- */
/*  CMS ringan: penggabungan isi dari Superadmin (tabel site_content) dengan   */
/*  isi bawaan di atas. Field yang kosong / tidak ada => memakai bawaan.        */
/* -------------------------------------------------------------------------- */

/** Nama field berisi URL gambar. Bila dikosongkan, gambar bawaan dari repo dipakai. */
export const LANDING_IMAGE_KEYS = new Set(['backgroundImage', 'logImage']);

/** Field berisi alamat tautan (video). Hanya https:// atau path situs yang diterima. */
export const LANDING_URL_KEYS = new Set(['url']);

/** Field pilihan: nilai dari CMS hanya diterima bila termasuk pilihan ini. */
export const LANDING_CHOICES: Record<string, Array<{ value: string; label: string }>> = {
  visual: [
    { value: 'rekap', label: 'Rekap nilai hakim' },
    { value: 'hitung', label: 'Perhitungan nilai' },
    { value: 'log', label: 'Log aktivitas' }
  ],
  screen: [
    { value: 'siapkan', label: 'Master Data & rubrik' },
    { value: 'peserta', label: 'Peserta & hakim' },
    { value: 'maqra', label: 'Maqra & nomor tampil' },
    { value: 'nilai', label: 'Lembar penilaian hakim' },
    { value: 'rekap', label: 'Pantau & rekap' },
    { value: 'sahkan', label: 'Pengesahan & layar Live' }
  ],
  topic: [
    { value: 'mulai', label: 'Dashboard (mulai)' },
    { value: 'master_data', label: 'Master Data & Rubrik' },
    { value: 'peserta', label: 'Kafilah & Peserta' },
    { value: 'hakim', label: 'Pengguna & Hakim' },
    { value: 'maqra', label: 'Bank Soal & Maqra' },
    { value: 'penilaian', label: 'Penilaian Dewan Hakim' },
    { value: 'rekap', label: 'Monitoring & Rekap' },
    { value: 'hasil', label: 'Hasil & Kelulusan' }
  ],
  icon: [
    { value: 'mushaf', label: 'Mushaf' },
    { value: 'tablet', label: 'Tablet' },
    { value: 'grafik', label: 'Grafik' },
    { value: 'kunci', label: 'Gembok' },
    { value: 'layar', label: 'Layar' },
    { value: 'excel', label: 'Berkas Excel' },
    { value: 'pengguna', label: 'Pengguna' },
    { value: 'awan', label: 'Awan / sinkron' }
  ]
};

/** Contoh item untuk daftar yang bawaannya kosong (dipakai saat menambah item & menggabungkan isi CMS). */
export const LANDING_ARRAY_TEMPLATES: Record<string, unknown> = {
  quotes: { quote: '', name: '', role: '' }
};

/** Bagian yang tidak boleh diubah lewat CMS (struktur navigasi & identitas teknis). */
export const LANDING_LOCKED_KEYS = new Set(['nav', 'markCaption']);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** URL gambar yang diizinkan: https:// atau path situs (/…). */
export const isSafeImageUrl = (v: unknown): v is string =>
  typeof v === 'string' && /^(https:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]*)$/i.test(v.trim());

function mergeValue(base: unknown, override: unknown, key: string, fallbackItem?: unknown): unknown {
  if (LANDING_LOCKED_KEYS.has(key)) return base;
  if (override === undefined || override === null) return base;

  if (LANDING_IMAGE_KEYS.has(key)) {
    return isSafeImageUrl(override) ? override.trim() : base;
  }
  if (LANDING_URL_KEYS.has(key)) {
    if (typeof override !== 'string') return base;
    if (override.trim() === '') return '';
    return isSafeImageUrl(override) ? override.trim() : base;
  }
  if (LANDING_CHOICES[key]) {
    return typeof override === 'string' && LANDING_CHOICES[key].some((c) => c.value === override) ? override : base;
  }
  if (typeof base === 'string') {
    return typeof override === 'string' && override.trim() !== '' ? override : base;
  }
  if (Array.isArray(base)) {
    if (!Array.isArray(override)) return base;
    const template = base[0] ?? fallbackItem ?? LANDING_ARRAY_TEMPLATES[key];
    if (template === undefined) return base;
    return override
      .map((item, idx) => {
        const baseItem = base[idx] ?? template;
        if (typeof baseItem === 'string') return typeof item === 'string' && item.trim() !== '' ? item : null;
        return mergeValue(baseItem, item, String(idx), template);
      })
      .filter((item) => item !== null);
  }
  if (isPlainObject(base)) {
    if (!isPlainObject(override)) return base;
    const result: Record<string, unknown> = {};
    Object.keys(base).forEach((k) => {
      result[k] = mergeValue(base[k], override[k], k, isPlainObject(fallbackItem) ? fallbackItem[k] : undefined);
    });
    return result;
  }
  return base;
}

/** Gabungkan isi CMS ke isi bawaan. Struktur selalu mengikuti bawaan, jadi isi CMS yang rusak tidak merusak halaman. */
export function mergeLandingContent(override: unknown, base: LandingContent = landingContent): LandingContent {
  if (!isPlainObject(override)) return base;
  return mergeValue(base, override, '') as LandingContent;
}

/**
 * Bagian isi yang benar-benar diubah Superadmin (selisih terhadap bawaan). Hanya selisih ini yang disimpan,
 * sehingga teks bawaan yang diperbarui di versi berikutnya tetap tampil untuk bagian yang tidak diubah.
 * Daftar disimpan utuh bila berbeda dari bawaan (urutan & jumlah item ikut tersimpan).
 */
export function diffFromDefault(content: unknown, base: unknown = landingContent, key = ''): unknown {
  if (LANDING_LOCKED_KEYS.has(key)) return undefined;
  if (Array.isArray(base) || Array.isArray(content)) {
    return JSON.stringify(content) === JSON.stringify(base) ? undefined : content;
  }
  if (isPlainObject(base)) {
    if (!isPlainObject(content)) return undefined;
    const out: Record<string, unknown> = {};
    Object.keys(base).forEach((k) => {
      const d = diffFromDefault(content[k], base[k], k);
      if (d !== undefined) out[k] = d;
    });
    return Object.keys(out).length ? out : key === '' ? {} : undefined;
  }
  if (typeof content === 'string') {
    if (content.trim() === '' || content === base) return undefined;
    return content;
  }
  return undefined;
}
