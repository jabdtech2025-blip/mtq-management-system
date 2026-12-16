/**
 * Label kelompok peserta yang dipakai di seluruh layar (menu, judul, kolom, pesan).
 * Mengikuti pengaturan event (group_label); bagian sebelum "/" saja, bawaan "Kafilah".
 * Contoh: "Kafilah / Utusan" → "Kafilah".
 */
export function groupLabelOf(tenant?: { groupLabel?: string | null } | null): string {
  const raw = (tenant?.groupLabel || '').split('/')[0].trim();
  return raw || 'Kafilah';
}

/** Nama menu/halaman pendaftaran, mis. "Kafilah & Peserta". */
export function registrationTitleOf(tenant?: { groupLabel?: string | null } | null): string {
  return `${groupLabelOf(tenant)} & Peserta`;
}
