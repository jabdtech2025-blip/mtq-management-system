import type { CompetitionStage } from '../types/mtq';

/** Cabang sama persis (abaikan huruf besar/kecil); toleran format lama "Cabang - Jenjang". */
export function isSameBranch(value: string | undefined, target: string): boolean {
  const a = (value || '').trim().toLowerCase();
  const b = (target || '').trim().toLowerCase();
  if (!a || !b) return false;
  return a === b || a.startsWith(`${b} - `);
}

/**
 * Nama babak unik milik cabang tertentu (plus babak umum), urut sesuai urutan babak.
 * Dipakai semua filter "Babak" agar satu nama babak tampil sekali dan mengikuti cabang terpilih.
 * `branchName` kosong / "Semua Cabang" / "ALL" = semua cabang.
 */
export function stageNamesForBranch(list: CompetitionStage[], branchName?: string): string[] {
  const allBranches = !branchName || branchName === 'Semua Cabang' || branchName === 'ALL';
  const names = list
    .filter(
      (s) =>
        !!s.name &&
        (allBranches ||
          !s.branchName ||
          s.branchName === 'Semua Cabang' ||
          isSameBranch(s.branchName, branchName as string))
    )
    .slice()
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .map((s) => s.name);
  return Array.from(new Set(names));
}
