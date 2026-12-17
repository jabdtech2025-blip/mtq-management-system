/**
 * Ganti halaman mushaf di lembar penilaian hakim dengan swipe atau tombol panah.
 *
 * Arah mengikuti mushaf (dibaca kanan ke kiri): halaman berikutnya ada di sebelah kiri,
 * jadi menggeser jari ke KANAN (menarik halaman ke kanan) membuka halaman BERIKUTNYA,
 * dan tombol panah kiri (←) berarti halaman berikutnya.
 */
export type MushafPageTurn = 'next' | 'prev';

/** Jarak geser minimum (px) agar dianggap membalik halaman, bukan sentuhan biasa. */
export const SWIPE_MIN_DISTANCE = 60;
/** Geseran harus jauh lebih mendatar daripada tegak (agar scroll ke bawah tidak membalik halaman). */
export const SWIPE_DIRECTION_RATIO = 1.5;
/** Geseran yang terlalu lambat dianggap menggeser/membaca, bukan membalik halaman. */
export const SWIPE_MAX_DURATION_MS = 900;

export function decideMushafSwipe(params: {
  /** Selisih posisi jari mendatar: positif = ke kanan. */
  dx: number;
  /** Selisih posisi jari tegak. */
  dy: number;
  durationMs: number;
  /** Posisi gulir mendatar area mushaf saat jari mulai menyentuh. */
  scrollLeft: number;
  /** Batas gulir mendatar (scrollWidth - clientWidth); 0 bila tidak diperbesar. */
  maxScrollLeft: number;
}): MushafPageTurn | null {
  const { dx, dy, durationMs, scrollLeft, maxScrollLeft } = params;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (Math.abs(dx) < SWIPE_MIN_DISTANCE) return null;
  if (Math.abs(dx) < Math.abs(dy) * SWIPE_DIRECTION_RATIO) return null;
  if (durationMs > SWIPE_MAX_DURATION_MS) return null;

  // Saat diperbesar, geseran menggerakkan gambar dulu; halaman baru berganti bila sudah mentok di tepi.
  const canPan = maxScrollLeft > 1;
  if (dx > 0) {
    if (canPan && scrollLeft > 1) return null;
    return 'next';
  }
  if (canPan && scrollLeft < maxScrollLeft - 1) return null;
  return 'prev';
}

/** Tombol panah keyboard (laptop): ← halaman berikutnya, → halaman sebelumnya. */
export function mushafKeyToPageTurn(key: string): MushafPageTurn | null {
  if (key === 'ArrowLeft') return 'next';
  if (key === 'ArrowRight') return 'prev';
  return null;
}

/** Nomor halaman berikutnya/sebelumnya, dibatasi 1..604. */
export function turnMushafPage(page: number, turn: MushafPageTurn): number {
  return turn === 'next' ? Math.min(604, page + 1) : Math.max(1, page - 1);
}
