/**
 * Pengaturan layar Live publik (Superadmin → Konten Situs → Halaman Live).
 * Disimpan di site_content (key = 'live'); berlaku untuk layar Live semua penyelenggara.
 * Semua nilai punya bawaan, jadi layar tetap tampil normal walau pengaturan belum pernah disimpan.
 */

export type LiveScale = 'kecil' | 'sedang' | 'besar';

export interface LiveSettings {
  attribution: { show: boolean; prefix: string; name: string };
  show: { lottery: boolean; father: boolean; age: boolean; origin: boolean; sponsors: boolean };
  labels: { lottery: string; father: string; age: string; maqra: string; sponsors: string };
  messages: { noSession: string; loading: string; offline: string };
  scale: LiveScale;
}

export const DEFAULT_LIVE_SETTINGS: LiveSettings = {
  attribution: { show: true, prefix: 'Didukung oleh', name: 'Manajemen MTQ' },
  show: { lottery: true, father: true, age: true, origin: true, sponsors: true },
  labels: { lottery: 'Nomor Undian', father: 'Nama Ayah', age: 'Usia', maqra: 'Maqra', sponsors: 'Pendukung' },
  messages: {
    noSession: 'Belum ada sesi live yang berjalan. Halaman ini akan tampil otomatis begitu panitia memulai sesi.',
    loading: 'Memuat…',
    offline: 'Tidak dapat terhubung. Halaman akan mencoba lagi secara otomatis.'
  },
  scale: 'sedang'
};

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
  const d = DEFAULT_LIVE_SETTINGS;
  return {
    attribution: {
      show: bool(a.show, d.attribution.show),
      prefix: typeof a.prefix === 'string' ? a.prefix.replace(/\s+/g, ' ').trim().slice(0, 40) : d.attribution.prefix,
      name: text(a.name, d.attribution.name, 40)
    },
    show: {
      lottery: bool(s.lottery, d.show.lottery),
      father: bool(s.father, d.show.father),
      age: bool(s.age, d.show.age),
      origin: bool(s.origin, d.show.origin),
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
    scale: r.scale === 'kecil' || r.scale === 'besar' || r.scale === 'sedang' ? r.scale : d.scale
  };
}
