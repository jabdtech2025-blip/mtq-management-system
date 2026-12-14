/**
 * Ubah label status koneksi teknis (mis. "Tersambung ke Supabase (xxxx.supabase.co · Auth & RLS Aktif)")
 * menjadi kalimat awam untuk panitia & hakim. Detail teknis tetap tersedia di halaman Kesehatan Platform (superadmin).
 */
export function friendlyConnectionStatus(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\bSupabase Auth\b/gi, 'server')
    .replace(/\bSupabase\b/gi, 'server')
    .replace(/\bAuth\b/g, 'login')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
