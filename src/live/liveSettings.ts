/**
 * Pengaturan layar Live publik (Superadmin → Konten Situs → Halaman Live).
 * Disimpan di site_content (key = 'live'); berlaku untuk layar Live semua penyelenggara.
 * Semua nilai punya bawaan, jadi layar tetap tampil normal walau pengaturan belum pernah disimpan.
 */

export type LiveScale = 'kecil' | 'sedang' | 'besar';
export type LiveBackgroundPreset = 'hijau' | 'biru' | 'hitam' | 'gambar';

/** Gaya sajian layar Live; warna & susunannya sudah ditentukan per gaya (index.css + LivePresetCard). */
export type LiveStyle = 'klasik' | 'gading' | 'panggung' | 'zamrud';
export const LIVE_STYLES: Array<{ id: LiveStyle; label: string; desc: string }> = [
  { id: 'klasik', label: 'Klasik', desc: 'Kaca bermotif, latar bisa dipilih' },
  { id: 'gading', label: 'Gading', desc: 'Terang, untuk ruangan berlampu' },
  { id: 'panggung', label: 'Panggung', desc: 'Gelap, teks di tengah' },
  { id: 'zamrud', label: 'Zamrud', desc: 'Hijau polos, nama besar' }
];

export interface LiveCoverSettings {
  /** Teks kecil di atas nama acara, mis. "Selamat datang di" (boleh kosong) */
  greeting: string;
  show: { logo: boolean; eventName: boolean; details: boolean; session: boolean; clock: boolean; sponsors: boolean };
}

export interface LiveSettings {
  style: LiveStyle;
  attribution: { show: boolean; prefix: string; name: string };
  show: {
    lottery: boolean;
    name: boolean;
    father: boolean;
    age: boolean;
    origin: boolean;
    branch: boolean;
    maqra: boolean;
    maqraLabel: boolean;
    sponsors: boolean;
  };
  labels: { lottery: string; father: string; age: string; maqra: string; sponsors: string };
  messages: { noSession: string; loading: string; offline: string };
  scale: LiveScale;
  /** Latar layar: warna bawaan atau gambar (tautan https:// / data URI hasil unggah) */
  background: {
    preset: LiveBackgroundPreset;
    imageUrl: string;
    /** Kegelapan lapisan di atas gambar latar, 0–90 (%). Makin tinggi makin gelap. */
    overlay: number;
  };
  /** Layar pembuka: tampil saat sesi dimulai dan saat panitia mengalihkan layar (mis. istirahat) */
  cover: LiveCoverSettings;
}

export const DEFAULT_LIVE_SETTINGS: LiveSettings = {
  style: 'klasik',
  attribution: { show: true, prefix: 'Didukung oleh', name: 'Manajemen MTQ' },
  show: {
    lottery: true,
    name: true,
    father: true,
    age: true,
    origin: true,
    branch: true,
    maqra: true,
    maqraLabel: true,
    sponsors: true
  },
  labels: { lottery: 'Nomor Undian', father: 'Nama Ayah', age: 'Usia', maqra: 'Maqra', sponsors: 'Pendukung' },
  messages: {
    noSession: 'Belum ada sesi live yang berjalan. Halaman ini akan tampil otomatis begitu panitia memulai sesi.',
    loading: 'Memuat…',
    offline: 'Tidak dapat terhubung. Halaman akan mencoba lagi secara otomatis.'
  },
  scale: 'sedang',
  background: { preset: 'hijau', imageUrl: '', overlay: 75 },
  cover: {
    greeting: 'Selamat datang di',
    show: { logo: true, eventName: true, details: true, session: true, clock: true, sponsors: true }
  }
};

/** Batas panjang gambar latar (data URI hasil unggah diperkecil di peramban). */
export const LIVE_BACKGROUND_MAX_LENGTH = 450_000;

const BG_HTTPS_RE = /^https:\/\/[^\s"'<>()]+$/i;
const BG_DATA_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const BG_LOCAL_RE = /^\/[A-Za-z0-9._\-/]+$/;

/** Gambar latar yang aman dipakai di CSS url(); selain itu string kosong. */
export function safeLiveBackgroundUrl(value: unknown): string {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v || v.length > LIVE_BACKGROUND_MAX_LENGTH) return '';
  return BG_HTTPS_RE.test(v) || BG_DATA_RE.test(v) || BG_LOCAL_RE.test(v) ? v : '';
}

/** Motif bintang samar (sama dengan layar Live sejak awal). */
export const LIVE_STAR_PATTERN = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><g fill='none' stroke='#a7f3d0' stroke-opacity='0.06' stroke-width='1.3'><rect x='38' y='38' width='44' height='44'/><rect x='38' y='38' width='44' height='44' transform='rotate(45 60 60)'/><circle cx='60' cy='60' r='9'/></g></svg>"
)}")`;

export const LIVE_BACKGROUND_PRESETS: Array<{ id: LiveBackgroundPreset; label: string; swatch: string }> = [
  { id: 'hijau', label: 'Hijau', swatch: 'linear-gradient(135deg,#065f46 0%,#022c22 100%)' },
  { id: 'biru', label: 'Biru malam', swatch: 'linear-gradient(135deg,#1e3a8a 0%,#0b1533 100%)' },
  { id: 'hitam', label: 'Hitam', swatch: '#0b0f0e' },
  { id: 'gambar', label: 'Gambar', swatch: '' }
];

/**
 * CSS latar layar Live. Gambar diberi lapisan gelap agar tulisan putih tetap terbaca;
 * pilihan "Gambar" tanpa gambar yang sah kembali ke hijau.
 */
export function liveBackgroundStyle(bg: LiveSettings['background']): { background: string; pattern: boolean } {
  const image = safeLiveBackgroundUrl(bg.imageUrl);
  if (bg.preset === 'gambar' && image) {
    const o = Math.min(90, Math.max(0, Number.isFinite(bg.overlay) ? bg.overlay : 75)) / 100;
    const bottom = Math.min(0.95, o + 0.1);
    return {
      background: `linear-gradient(rgba(2,20,18,${o.toFixed(2)}),rgba(2,20,18,${bottom.toFixed(2)})), url("${image}") center / cover no-repeat, #022c22`,
      pattern: false
    };
  }
  if (bg.preset === 'biru') return { background: 'linear-gradient(135deg,#1e3a8a 0%,#172554 48%,#0b1533 100%)', pattern: true };
  if (bg.preset === 'hitam') return { background: 'linear-gradient(135deg,#111816 0%,#0b0f0e 100%)', pattern: false };
  return { background: 'linear-gradient(135deg,#065f46 0%,#064e3b 48%,#022c22 100%)', pattern: true };
}

/** Pengali ukuran huruf/logo untuk setiap pilihan ukuran tampilan. */
export const LIVE_SCALE_FACTOR: Record<LiveScale, number> = { kecil: 0.85, sedang: 1, besar: 1.18 };

const text = (v: unknown, fallback: string, max: number): string => {
  if (typeof v !== 'string') return fallback;
  const t = v.replace(/\s+/g, ' ').trim().slice(0, max);
  return t || fallback;
};
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Gabungkan isi tersimpan dengan bawaan; nilai yang tidak valid memakai bawaan. */
export function normalizeLiveSettings(raw: unknown): LiveSettings {
  const r = obj(raw);
  const a = obj(r.attribution);
  const s = obj(r.show);
  const l = obj(r.labels);
  const m = obj(r.messages);
  const bg = obj(r.background);
  const c = obj(r.cover);
  const cs = obj(c.show);
  const d = DEFAULT_LIVE_SETTINGS;
  const preset = bg.preset === 'biru' || bg.preset === 'hitam' || bg.preset === 'gambar' || bg.preset === 'hijau' ? bg.preset : d.background.preset;
  return {
    style: LIVE_STYLES.some((x) => x.id === r.style) ? (r.style as LiveStyle) : d.style,
    attribution: {
      show: bool(a.show, d.attribution.show),
      prefix: typeof a.prefix === 'string' ? a.prefix.replace(/\s+/g, ' ').trim().slice(0, 40) : d.attribution.prefix,
      name: text(a.name, d.attribution.name, 40)
    },
    show: {
      lottery: bool(s.lottery, d.show.lottery),
      name: bool(s.name, d.show.name),
      father: bool(s.father, d.show.father),
      age: bool(s.age, d.show.age),
      origin: bool(s.origin, d.show.origin),
      branch: bool(s.branch, d.show.branch),
      maqra: bool(s.maqra, d.show.maqra),
      maqraLabel: bool(s.maqraLabel, d.show.maqraLabel),
      sponsors: bool(s.sponsors, d.show.sponsors)
    },
    labels: {
      lottery: text(l.lottery, d.labels.lottery, 30),
      father: text(l.father, d.labels.father, 30),
      age: text(l.age, d.labels.age, 30),
      maqra: text(l.maqra, d.labels.maqra, 30),
      sponsors: text(l.sponsors, d.labels.sponsors, 30)
    },
    messages: {
      noSession: text(m.noSession, d.messages.noSession, 240),
      loading: text(m.loading, d.messages.loading, 80),
      offline: text(m.offline, d.messages.offline, 240)
    },
    scale: r.scale === 'kecil' || r.scale === 'besar' || r.scale === 'sedang' ? r.scale : d.scale,
    background: {
      preset,
      imageUrl: safeLiveBackgroundUrl(bg.imageUrl),
      overlay:
        typeof bg.overlay === 'number' && Number.isFinite(bg.overlay)
          ? Math.min(90, Math.max(0, Math.round(bg.overlay)))
          : d.background.overlay
    },
    cover: {
      greeting: typeof c.greeting === 'string' ? c.greeting.replace(/\s+/g, ' ').trim().slice(0, 60) : d.cover.greeting,
      show: {
        logo: bool(cs.logo, d.cover.show.logo),
        eventName: bool(cs.eventName, d.cover.show.eventName),
        details: bool(cs.details, d.cover.show.details),
        session: bool(cs.session, d.cover.show.session),
        clock: bool(cs.clock, d.cover.show.clock),
        sponsors: bool(cs.sponsors, d.cover.show.sponsors)
      }
    }
  };
}
