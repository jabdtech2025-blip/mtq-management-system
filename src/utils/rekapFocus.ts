/**
 * Titipan fokus untuk halaman Rekap Nilai: dipakai tombol mata di Hasil & Kelulusan agar Rekap
 * langsung tersaring ke peserta itu (babak & cabang yang sama). Dibaca saat Rekap dibuka lalu dihapus.
 */
export interface RekapFocus {
  query: string;
  stageName?: string;
  branchName?: string;
}

const KEY = 'mtq_rekap_focus';

export function setRekapFocus(focus: RekapFocus): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(focus));
  } catch {
    /* penyimpanan sesi tidak tersedia: Rekap dibuka tanpa saringan */
  }
}

export function clearRekapFocus(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* abaikan */
  }
}

export function peekRekapFocus(): RekapFocus | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RekapFocus;
    return parsed && typeof parsed.query === 'string' ? parsed : null;
  } catch {
    return null;
  }
}
