/** Label bahasa biasa untuk kode aksi audit (DESIGN.md §5: tidak menampilkan kode internal). */
const AUDIT_ACTION_LABELS: Record<string, string> = {
  TENANT_CREATE: 'Penyelenggara dibuat',
  USER_ASSIGN: 'Admin ditetapkan',
  JUDGE_PANEL_SETUP: 'Penugasan hakim',
  JUDGE_RELEASED: 'Penugasan hakim dilepas',
  MAQRA_LOTTERY: 'Undian maqra',
  MAQRA_LOTTERY_COMMITTED: 'Hasil undian disimpan',
  LOTTERY_DRAW_COMMITTED: 'Hasil undian disimpan',
  LOTTERY_MANUAL_SET: 'Nomor undian diatur manual',
  SUPERVISION_STARTED: 'Supervisi dimulai',
  SUPERVISION_ENDED: 'Supervisi diakhiri',
  STAGE_QUALIFICATION_ADVANCE: 'Peserta diloloskan',
  STAGE_FINALIZED: 'Babak disahkan',
  STAGE_RESULT_REVISED: 'Hasil pengesahan direvisi',
  ERROR_CATEGORY_REVISED: 'Kategori kesalahan direvisi',
  STAGE_CONFIG_CHANGED: 'Pengaturan babak diubah',
  CHAMPIONSHIP_FINALIZED: 'Juara disahkan',
  RATIFICATION_UNSAVED_SHEETS_ACKNOWLEDGED: 'Pengesahan dengan lembar belum disimpan',
  SITE_SETTINGS_UPDATED: 'Pengaturan situs diubah',
  PARTICIPANT_VERIFIED: 'Peserta diverifikasi',
  PARTICIPANT_VERIFICATION_UPDATED: 'Verifikasi peserta diubah',
  PARTICIPANT_DELETED: 'Peserta dihapus',
  INITIAL_SUPERADMIN_BOOTSTRAPPED: 'Superadmin pertama dibuat',
  ASSESSMENT_FINALIZED: 'Penilaian dikunci',
  ASSESSMENT_REOPENED: 'Penilaian dibuka kembali',
  MAQRA_ADDED: 'Maqra peserta ditambahkan',
  MAQRA_CHANGED: 'Maqra peserta diubah',
  MAQRA_REMOVED: 'Maqra peserta dihapus',
  QUESTION_RANGE_CORRECTED: 'Rentang soal dikoreksi',
  LIVE_SESSION_STARTED: 'Sesi live dimulai',
  LIVE_SESSION_STOPPED: 'Sesi live dihentikan',
  USER_MEMBERSHIP_UPSERTED: 'Keanggotaan akun diubah',
  USER_MOVED_IN: 'Akun dipindahkan masuk',
  USER_MOVED_OUT: 'Akun dipindahkan keluar'
};

/** Ubah kode seperti "TENANT_CREATE" menjadi label; teks biasa dikembalikan apa adanya. */
export function auditActionLabel(action: string | undefined | null): string {
  const raw = (action || '').trim();
  if (!raw) return '—';
  if (AUDIT_ACTION_LABELS[raw]) return AUDIT_ACTION_LABELS[raw];
  if (/^[A-Z0-9]+(_[A-Z0-9]+)+$/.test(raw)) {
    const words = raw.toLowerCase().split('_').join(' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return raw;
}
