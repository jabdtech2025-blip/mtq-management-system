/**
 * Nomor undian babak (stage_participations.lottery_number): validasi untuk atur manual.
 * Aturan sama dengan RPC set_stage_lottery_numbers (migrasi 20261201).
 */

export const LOTTERY_NUMBER_PATTERN = /^[0-9A-Za-z-]+$/;

export function lotteryNumberError(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (v.length > 10) return 'Maksimal 10 karakter.';
  if (!LOTTERY_NUMBER_PATTERN.test(v)) return 'Hanya angka, huruf, atau tanda -.';
  return null;
}

/** Nomor yang dipakai lebih dari satu peserta (setelah perubahan diterapkan). */
export function findDuplicateLotteryNumbers(
  stageParticipations: ReadonlyArray<{ id: string; lotteryNumber?: string }>,
  entries: ReadonlyArray<{ stageParticipationId: string; lotteryNumber: string }>
): Set<string> {
  const next = new Map(entries.map((e) => [e.stageParticipationId, e.lotteryNumber.trim()]));
  const count = new Map<string, number>();
  stageParticipations.forEach((sp) => {
    const n = next.has(sp.id) ? next.get(sp.id)! : (sp.lotteryNumber || '').trim();
    if (!n) return;
    const key = n.toLowerCase();
    count.set(key, (count.get(key) || 0) + 1);
  });
  return new Set(Array.from(count.entries()).filter(([, c]) => c > 1).map(([n]) => n));
}

export function validateStageLotteryEntries(
  stageParticipations: ReadonlyArray<{ id: string; lotteryNumber?: string }>,
  entries: ReadonlyArray<{ stageParticipationId: string; lotteryNumber: string }>
): { valid: boolean; message: string } {
  const ids = new Set(stageParticipations.map((sp) => sp.id));
  for (const e of entries) {
    if (!ids.has(e.stageParticipationId)) return { valid: false, message: 'Peserta tidak terdaftar pada babak ini.' };
    const err = lotteryNumberError(e.lotteryNumber);
    if (err) return { valid: false, message: `Nomor undian "${e.lotteryNumber.trim()}" tidak valid: ${err}` };
  }
  const dup = findDuplicateLotteryNumbers(stageParticipations, entries);
  if (dup.size > 0) {
    return { valid: false, message: `Nomor undian ${Array.from(dup).map((d) => `"${d}"`).join(', ')} dipakai lebih dari satu peserta.` };
  }
  return { valid: true, message: '' };
}

/** Isi berurutan 01, 02, ... (lebar minimal 2 digit) sesuai urutan daftar. */
export function sequentialLotteryNumbers(count: number): string[] {
  const width = Math.max(2, String(count).length);
  return Array.from({ length: count }, (_, i) => String(i + 1).padStart(width, '0'));
}
