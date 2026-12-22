import type { EvaluatedParticipantStage } from './rankingService';

/** Satu baris hasil compute_stage_rankings (server), sudah dipetakan ke camelCase. */
export interface ServerRankingRow {
  participantId: string;
  rank: number | null;
  displayOrder: number;
  isTied: boolean;
  /** Nilai babak ini (tanpa nilai gabungan). */
  stageScore: number | null;
  /** Nilai gabungan bila babak memakai Nilai Juara Gabungan; selain itu null. */
  combinedScore: number | null;
  isComplete: boolean;
  coveredUnits: number | null;
  requiredUnits: number | null;
  fieldScores: Record<string, number>;
}

export interface ServerRankingMeta {
  canFinalize: boolean | null;
  allFinalized: boolean | null;
  hasCombinedScoring: boolean;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

/** Memetakan jawaban RPC compute_stage_rankings menjadi baris & meta yang dipakai halaman Hasil. */
export function parseServerRankings(data: unknown): { rows: ServerRankingRow[]; meta: ServerRankingMeta } {
  const d = (data || {}) as Record<string, unknown>;
  const raw = Array.isArray(d.rankings) ? (d.rankings as Array<Record<string, unknown>>) : [];
  const hasCombinedScoring = Boolean(d.combined_scoring);
  const rows = raw.map((r) => {
    const computed = num(r.computed_score);
    const stage = num(r.stage_score);
    const fieldScores: Record<string, number> = {};
    Object.entries((r.field_scores || {}) as Record<string, unknown>).forEach(([k, v]) => {
      const n = num(v);
      if (n !== null) fieldScores[k] = n;
    });
    return {
      participantId: String(r.participant_id),
      rank: num(r.rank),
      displayOrder: Number(r.display_order),
      isTied: Boolean(r.is_tied),
      stageScore: hasCombinedScoring ? stage ?? computed : computed,
      combinedScore: hasCombinedScoring ? num(r.combined_score) : null,
      isComplete: Boolean(r.is_complete),
      coveredUnits: num(r.covered_units),
      requiredUnits: num(r.required_units),
      fieldScores
    };
  });
  return {
    rows,
    meta: {
      canFinalize: typeof d.can_finalize === 'boolean' ? (d.can_finalize as boolean) : null,
      allFinalized: typeof d.all_finalized === 'boolean' ? (d.all_finalized as boolean) : null,
      hasCombinedScoring
    }
  };
}

/**
 * Halaman Hasil memakai SATU sumber: server. Nilai, kelengkapan, urutan, dan calon lolos diambil
 * dari compute_stage_rankings; data dari perangkat hanya dipakai untuk identitas peserta & maqra.
 * Keputusan manual dewan hakim (override) tetap berlaku seperti sebelumnya.
 */
export function mergeServerRankings(
  clientItems: EvaluatedParticipantStage[],
  rows: ServerRankingRow[],
  meta: ServerRankingMeta,
  opts: { quota: number; manualOverrides: Record<string, boolean>; overrideReasons: Record<string, string> }
): {
  evaluatedParticipants: EvaluatedParticipantStage[];
  allFinalized: boolean;
  incompleteCount: number;
  canFinalize: boolean | null;
} {
  const byId = new Map(rows.map((r) => [r.participantId, r]));
  const ordered = clientItems
    .slice()
    .sort((a, b) => {
      const ra = byId.get(a.participant.id);
      const rb = byId.get(b.participant.id);
      const oa = ra ? ra.displayOrder : Number.MAX_SAFE_INTEGER;
      const ob = rb ? rb.displayOrder : Number.MAX_SAFE_INTEGER;
      return oa - ob;
    });

  const allComplete =
    meta.allFinalized ?? (ordered.length > 0 && ordered.every((it) => byId.get(it.participant.id)?.isComplete));
  const isQuotaValid = Number.isInteger(opts.quota) && opts.quota > 0;

  const merged = ordered.map((item, index) => {
    const row = byId.get(item.participant.id);
    if (!row) return { ...item, rank: index + 1 };
    const stageScore = row.stageScore;
    const displayScore = meta.hasCombinedScoring ? row.combinedScore : stageScore;
    const position = index + 1;
    const autoQualified = Boolean(isQuotaValid && allComplete && row.isComplete && position <= opts.quota);
    const isOverridden = opts.manualOverrides[item.participant.id] !== undefined;
    const isQualified = isOverridden ? Boolean(opts.manualOverrides[item.participant.id]) : autoQualified;
    return {
      ...item,
      rank: position,
      displayScore,
      averageFinalScore: row.isComplete ? stageScore : null,
      provisionalScore: row.isComplete ? null : stageScore,
      fieldScores: Object.keys(row.fieldScores).length > 0 ? row.fieldScores : item.fieldScores,
      isFullyFinalized: row.isComplete,
      coveredFieldUnits: row.coveredUnits ?? item.coveredFieldUnits,
      requiredFieldUnits: row.requiredUnits ?? item.requiredFieldUnits,
      stageScore: meta.hasCombinedScoring ? stageScore : item.stageScore,
      combinedComponents: item.combinedComponents?.map((c) => (c.isCurrent ? { ...c, score: stageScore, missing: stageScore === null } : c)),
      autoQualified,
      isQualified,
      isOverridden,
      hasOverrideConflict: isOverridden && isQualified !== autoQualified,
      overrideReason: (opts.overrideReasons[item.participant.id] || '').trim(),
      hasUnresolvedTie: row.isTied
    };
  });

  return {
    evaluatedParticipants: merged,
    allFinalized: Boolean(allComplete),
    incompleteCount: merged.filter((it) => !it.isFullyFinalized).length,
    canFinalize: meta.canFinalize
  };
}
