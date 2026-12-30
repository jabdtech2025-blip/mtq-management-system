import { stageNamesForBranch } from '../../utils/stageOptions';
import { TableScroll } from '../ui/TableScroll';
import React, { useState, useMemo, useEffect, useRef, useLayoutEffect } from 'react';
import {
  Award,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  Check,
  Lock,
  ChevronRight,
  Users,
  Trophy,
  Medal,
  Scale,
  X,
  FileCheck2,
  RefreshCw,
  Eye,
  Search,
  Download,
  ChevronDown,
  Printer
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { Participant } from '../../types/mtq';
import { RankingService } from '../../services/rankingService';
import {
  mergeServerRankings,
  parseServerRankings,
  type ServerRankingMeta,
  type ServerRankingRow
} from '../../services/serverRankingMerge';
import { resolveSnapshotForStage } from '../../services/stageResolver';
import { supabaseDataService } from '../../services/supabaseDataService';
import { buildViewFilterKey, readViewFilters, writeViewFilters } from '../../utils/viewFilterStorage';
import { collectJudgeLockStatus, formatUnlockedJudgesForLog } from '../../utils/unsavedSheets';
import { setRekapFocus } from '../../utils/rekapFocus';
import { buildCombinedScoringContext } from '../../utils/combinedScoring';
import { ConfirmDialog, Modal, Badge, Button, Select, Textarea, Input, Card, PageHeader, StatCard } from '../ui';
import { ui } from '../ui/formStyles';
import { formatDateTimeWIB } from '../../utils/dateTime';
import { StatusPill } from '../ui/StatusPill';
import { PrintResultsModal } from './PrintResultsModal';
import type { ResultsDocRow } from '../../print/resultsDocument';
import { exportFilename, exportSheetsExcel } from '../../utils/excelHelper';
import { exportEventWorkbook } from '../../print/eventExport';

const DEFAULT_HASIL_FILTERS = {
  selectedStageName: '',
  selectedBranch: 'Semua Cabang'
};

export const HasilKelulusanView: React.FC = () => {
  const {
    currentTenant,
    currentUser,
    participants,
    stageParticipations,
    assessments,
    stages,
    stageSnapshots,
    loadStageSnapshotRankings,
    judgeAssignments,
    competitionRules,
    rubricVersions,
    users,
    getParticipantProgress,
    getParticipantStageQuestions,
    advanceQualifiers,
    setCurrentView,
    setSelectedParticipantId,
    refreshSupabaseConnection,
    reviseStageResult,
    kafilahs,
    errorCategories,
    activityLogs,
    isOfflineDemoSimulation
  } = useMtq();

  // Sekali muat ulang saat halaman Hasil & Kelulusan dibuka (data pengesahan harus paling mutakhir).
  // Pembaruan selanjutnya datang lewat realtime Supabase; tidak ada polling berkala.
  useEffect(() => {
    void refreshSupabaseConnection();
  }, []);

  // Deduplikasi nama babak untuk pilihan dropdown babak, namun resolusi objek babak tetap spesifik per cabang (P0-02)
  const tenantStages = useMemo(
    () => stages.filter((s) => s.tenantId === currentTenant.id),
    [stages, currentTenant.id]
  );

  const uniqueStages = useMemo(() => {
    const map = new Map<string, (typeof tenantStages)[number]>();
    tenantStages.forEach((stg) => {
      const existing = map.get(stg.name);
      if (!existing) {
        map.set(stg.name, stg);
        return;
      }
      const existingHasSp = stageParticipations.some(
        (sp) => sp.tenantId === currentTenant.id && sp.stageId === existing.id
      );
      const candidateHasSp = stageParticipations.some(
        (sp) => sp.tenantId === currentTenant.id && sp.stageId === stg.id
      );
      if ((candidateHasSp && !existingHasSp) || (stg.status === 'Aktif' && existing.status !== 'Aktif')) {
        map.set(stg.name, stg);
      }
    });
    return Array.from(map.values()).sort((a, b) => a.order - b.order);
  }, [tenantStages, stageParticipations, currentTenant.id]);

  // Active stage selector - otomatis memilih babak yang sedang berjalan (status 'Aktif'),
  // atau babak paling terakhir apabila semua babak telah selesai
  const defaultRunningStage = useMemo(() => {
    if (uniqueStages.length === 0) return undefined;
    const activeStage = uniqueStages.find((s) => s.status === 'Aktif' && !s.isFinalized);
    if (activeStage) return activeStage;
    const anyActive = uniqueStages.find((s) => s.status === 'Aktif');
    if (anyActive) return anyActive;
    const allFinished = uniqueStages.every((s) => s.status === 'Selesai' || s.isFinalized);
    if (allFinished) return uniqueStages[uniqueStages.length - 1];
    return uniqueStages[0];
  }, [uniqueStages]);

  const filterKey = buildViewFilterKey('hasil_kelulusan', currentTenant.id, currentUser.id);
  const loadedFilterKeyRef = useRef(filterKey);

  const [selectedStageName, setSelectedStageName] = useState<string>(() => {
    const saved = readViewFilters(filterKey, DEFAULT_HASIL_FILTERS).selectedStageName;
    return saved || defaultRunningStage?.name || '';
  });

  // Selected branch filter for multi-branch isolation & participant search query
  const [selectedBranch, setSelectedBranch] = useState<string>(
    () => readViewFilters(filterKey, DEFAULT_HASIL_FILTERS).selectedBranch || 'Semua Cabang'
  );
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Muat ulang filter jika tenant/user berubah; simpan pilihan babak & cabang ke sessionStorage
  useEffect(() => {
    if (loadedFilterKeyRef.current !== filterKey) {
      loadedFilterKeyRef.current = filterKey;
      const saved = readViewFilters(filterKey, DEFAULT_HASIL_FILTERS);
      setSelectedStageName(saved.selectedStageName || defaultRunningStage?.name || '');
      setSelectedBranch(saved.selectedBranch || 'Semua Cabang');
      return;
    }

    if (!selectedStageName) return;
    writeViewFilters(filterKey, {
      selectedStageName,
      selectedBranch
    });
  }, [filterKey, selectedStageName, selectedBranch, defaultRunningStage?.name]);

  // Hanya terapkan babak default jika belum ada pilihan tersimpan yang cocok pada daftar babak tenant ini.
  // useLayoutEffect: koreksi diterapkan sebelum layar digambar agar isi halaman tidak melompat.
  useLayoutEffect(() => {
    if (uniqueStages.length === 0 || !defaultRunningStage?.name) return;
    const stageExists = uniqueStages.some((s) => s.name === selectedStageName);
    if (!stageExists) {
      setSelectedStageName(defaultRunningStage.name);
    }
  }, [uniqueStages, defaultRunningStage?.name, selectedStageName]);

  // Active stage participations for current tenant & stage
  const currentStageParticipations = useMemo(() => {
    return stageParticipations.filter(
      (sp) => sp.tenantId === currentTenant.id && sp.stageName === selectedStageName
    );
  }, [stageParticipations, currentTenant.id, selectedStageName]);

  const branchOptions = useMemo(() => {
    const branchSet = new Set<string>();
    currentStageParticipations.forEach((sp) => {
      if (sp.branchName && sp.branchName !== 'Semua Cabang') {
        branchSet.add(sp.branchName);
      }
      const partObj = participants.find(
        (p) => p.id === sp.participantId && p.tenantId === currentTenant.id
      );
      if (partObj?.branchName && partObj.branchName !== 'Semua Cabang') {
        branchSet.add(partObj.branchName);
      }
    });
    participants.forEach((p) => {
      if (
        p.tenantId === currentTenant.id &&
        p.stageName === selectedStageName &&
        p.branchName &&
        p.branchName !== 'Semua Cabang'
      ) {
        branchSet.add(p.branchName);
      }
    });
    tenantStages.forEach((s) => {
      if (s.name === selectedStageName && s.branchName && s.branchName !== 'Semua Cabang') {
        branchSet.add(s.branchName);
      }
    });
    return ['Semua Cabang', ...Array.from(branchSet)];
  }, [currentStageParticipations, participants, tenantStages, currentTenant.id, selectedStageName]);

  // Default ke cabang pertama agar pengesahan (yang wajib per cabang) langsung dapat dilakukan,
  // namun tunggu sampai opsi cabang termuat agar cabang tersimpan tidak terhapus saat hidrasi awal.
  // useLayoutEffect: pilihan cabang ditetapkan sebelum layar digambar (mencegah layout shift).
  useLayoutEffect(() => {
    if (branchOptions.length <= 1) return;
    if (!branchOptions.includes(selectedBranch)) {
      setSelectedBranch(branchOptions[1] || 'Semua Cabang');
    } else if (selectedBranch === 'Semua Cabang' && branchOptions.length > 2) {
      setSelectedBranch(branchOptions[1]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchOptions.join('|')]);

  // Effective branch when only 1 active branch exists or specific branch is selected
  const effectiveBranchName = useMemo(() => {
    if (selectedBranch !== 'Semua Cabang') return selectedBranch;
    if (branchOptions.length === 2) return branchOptions[1];
    return undefined;
  }, [selectedBranch, branchOptions]);

  // Pilihan babak di dropdown mengikuti cabang terpilih (babak terpilih tetap ditampilkan agar tidak hilang)
  const stageOptionsForBranch = useMemo(() => {
    if (!effectiveBranchName) return uniqueStages;
    const allowed = new Set(stageNamesForBranch(tenantStages, effectiveBranchName));
    return uniqueStages.filter((stg) => allowed.has(stg.name) || stg.name === selectedStageName);
  }, [uniqueStages, tenantStages, effectiveBranchName, selectedStageName]);

  // P0-02: Resolve currentStage and nextStage strictly scoped to the active branch
  // Prioritize stages that actually have participations or assessments over unused duplicate stage rows
  const currentStage = useMemo(() => {
    const candidates = tenantStages.filter((s) => s.name === selectedStageName);
    const activeStageIds = new Set<string>();
    currentStageParticipations.forEach((sp) => {
      if (!effectiveBranchName) {
        if (sp.stageId) activeStageIds.add(sp.stageId);
        return;
      }
      const partObj = participants.find(
        (p) => p.id === sp.participantId && p.tenantId === currentTenant.id
      );
      const pBr =
        (sp.branchName && sp.branchName !== 'Semua Cabang' ? sp.branchName : partObj?.branchName) ||
        sp.branchName;
      if (!pBr || pBr === effectiveBranchName) {
        if (sp.stageId) activeStageIds.add(sp.stageId);
      }
    });
    assessments.forEach((a) => {
      if (a.tenantId === currentTenant.id && a.stageName === selectedStageName && a.stageId) {
        activeStageIds.add(a.stageId);
      }
    });

    if (effectiveBranchName) {
      const activeBranchSpecific = candidates.find(
        (s) => s.branchName === effectiveBranchName && activeStageIds.has(s.id)
      );
      if (activeBranchSpecific) return activeBranchSpecific;

      const branchSpecific = candidates.find(
        (s) => s.branchName === effectiveBranchName
      );
      if (branchSpecific) return branchSpecific;

      const activeShared = candidates.find(
        (s) =>
          (!s.branchName || s.branchName === 'Semua Cabang') &&
          activeStageIds.has(s.id)
      );
      if (activeShared) return activeShared;

      const anyShared = candidates.find(
        (s) => !s.branchName || s.branchName === 'Semua Cabang'
      );
      if (anyShared) return anyShared;

      // Jangan jatuh ke babak milik cabang lain ketika cabang spesifik sudah dipilih
      return undefined;
    }

    return (
      candidates.find((s) => activeStageIds.has(s.id)) ||
      uniqueStages.find((s) => s.name === selectedStageName) ||
      candidates[0] ||
      uniqueStages[0] ||
      stages[0]
    );
  }, [
    tenantStages,
    uniqueStages,
    stages,
    selectedStageName,
    effectiveBranchName,
    currentStageParticipations,
    participants,
    assessments,
    currentTenant.id
  ]);

  const nextStage = useMemo(() => {
    if (!currentStage) return null;
    const candidateStages = tenantStages.filter((s) => {
      if (s.order <= currentStage.order || s.name === currentStage.name) return false;
      if (effectiveBranchName) {
        return (
          s.branchName === effectiveBranchName ||
          (currentStage.branchId && s.branchId === currentStage.branchId) ||
          !s.branchName ||
          s.branchName === 'Semua Cabang'
        );
      }
      if (currentStage.branchId && s.branchId) {
        return s.branchId === currentStage.branchId;
      }
      if (currentStage.branchName && currentStage.branchName !== 'Semua Cabang' && s.branchName && s.branchName !== 'Semua Cabang') {
        return s.branchName === currentStage.branchName;
      }
      return true;
    });
    // Utamakan babak yang spesifik pada cabang yang sama terlebih dahulu
    return (
      candidateStages.sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        const aExact = effectiveBranchName && a.branchName === effectiveBranchName ? 0 : 1;
        const bExact = effectiveBranchName && b.branchName === effectiveBranchName ? 0 : 1;
        return aExact - bExact;
      })[0] || null
    );
  }, [tenantStages, currentStage, effectiveBranchName]);

  const currentStageSnapshot = useMemo(() => {
    if (!currentStage) return undefined;
    return resolveSnapshotForStage(stageSnapshots, {
      tenantId: currentTenant.id,
      stage: currentStage,
      branchName: effectiveBranchName
    });
  }, [stageSnapshots, currentTenant.id, currentStage, effectiveBranchName]);

  // Hemat egress: daftar peringkat snapshot resmi diunduh hanya saat halaman ini menampilkannya
  const pendingSnapshotId =
    currentStageSnapshot && currentStageSnapshot.rankingsLoaded === false ? currentStageSnapshot.id : undefined;
  const loadSnapshotRef = useRef(loadStageSnapshotRankings);
  loadSnapshotRef.current = loadStageSnapshotRankings;
  useEffect(() => {
    if (pendingSnapshotId) void loadSnapshotRef.current(pendingSnapshotId);
  }, [pendingSnapshotId]);

  // Nilai juara gabungan babak ini (null = nilai babak ini saja). Nilai babak sumber dari snapshot resmi.
  const combinedScoring = useMemo(
    () =>
      effectiveBranchName
        ? buildCombinedScoringContext({ stage: currentStage, stages: tenantStages, snapshots: stageSnapshots })
        : null,
    [effectiveBranchName, currentStage, tenantStages, stageSnapshots]
  );
  const combinedSnapshotIdsKey = (combinedScoring?.snapshotIdsToLoad || []).join(',');
  useEffect(() => {
    if (!combinedSnapshotIdsKey) return;
    combinedSnapshotIdsKey.split(',').forEach((id) => void loadSnapshotRef.current(id));
  }, [combinedSnapshotIdsKey]);

  // Manual overrides state: { [participantId]: boolean } and reasons { [participantId]: string }
  const [manualOverrides, setManualOverrides] = useState<Record<string, boolean>>({});
  const [overrideReasons, setOverrideReasons] = useState<Record<string, string>>({});
  const [overrideModalParticipant, setOverrideModalParticipant] = useState<Participant | null>(null);
  const [tempReasonText, setTempReasonText] = useState('');
  const [tempOverrideValue, setTempOverrideValue] = useState(true);

  // Confirmation modal & feedback
  const [isConfirmAdvancementOpen, setIsConfirmAdvancementOpen] = useState(false);
  // Persetujuan admin untuk tetap mengesahkan walau ada lembar penilaian yang belum disimpan hakim
  const [reviewAcknowledged, setReviewAcknowledged] = useState(false);
  useEffect(() => {
    if (isConfirmAdvancementOpen) setReviewAcknowledged(false);
  }, [isConfirmAdvancementOpen]);
  const [advancementSuccessMessage, setAdvancementSuccessMessage] = useState('');
  const [advancementErrorMessage, setAdvancementErrorMessage] = useState('');

  // v1.4.0 Revisi Hasil Pengesahan (babak yang sudah disahkan)
  const [isRevisionOpen, setIsRevisionOpen] = useState(false);
  const [revisionOutId, setRevisionOutId] = useState('');
  const [revisionInId, setRevisionInId] = useState('');
  const [revisionReason, setRevisionReason] = useState('');
  const [revisionAck, setRevisionAck] = useState(false);
  const [revisionPreview, setRevisionPreview] = useState<{
    ok: boolean;
    message: string;
    nextStageName?: string;
    nextLotteryNumber?: string;
    nextMaqraCount?: number;
  } | null>(null);
  const [revisionSaving, setRevisionSaving] = useState(false);
  const [revisionError, setRevisionError] = useState('');

  // Quota configuration (P1-04: Centralized from branch-specific CompetitionStage)
  const quota = currentStage?.qualificationQuota || 3;

  // P0-01: Per-branch grouped evaluation when "Semua Cabang" is selected across multiple branches
  const branchGroups = useMemo(() => {
    return RankingService.evaluateStageByBranches({
      tenantId: currentTenant.id,
      stageName: selectedStageName,
      stages,
      participations: stageParticipations,
      participants,
      assessments,
      judgeAssignments,
      stageQuestionsGetter: getParticipantStageQuestions,
      manualOverrides,
      overrideReasons,
      customRuleConfigs: competitionRules,
      customRubricVersions: rubricVersions,
      stageSnapshots
    });
  }, [
    stageSnapshots,
    currentTenant.id,
    selectedStageName,
    stageParticipations,
    participants,
    assessments,
    judgeAssignments,
    stages,
    getParticipantStageQuestions,
    manualOverrides,
    overrideReasons,
    competitionRules,
    rubricVersions
  ]);

  // ===========================================================================
  // Peringkat resmi dari server (compute_stage_rankings) & resolusi seri pleno.
  // Server adalah sumber kebenaran: seri penuh pada batas kuota / podium juara
  // wajib diputuskan admin (urutan + alasan) dan dikirim sebagai p_tie_resolution.
  // ===========================================================================
  type ServerRankRow = ServerRankingRow & { score: number | null };
  const isLiveRanking = supabaseDataService.isLive();
  const [serverRankings, setServerRankings] = useState<ServerRankRow[] | null>(null);
  const [serverRankingMeta, setServerRankingMeta] = useState<ServerRankingMeta | null>(null);
  const [serverRankingError, setServerRankingError] = useState('');
  const finalizedAssessmentKey = useMemo(
    () =>
      `${assessments.filter((a) => a.status === 'finalized').length}:${stageParticipations.length}`,
    [assessments, stageParticipations]
  );

  useEffect(() => {
    let cancelled = false;
    if (!isLiveRanking || !currentStage?.id || !effectiveBranchName || currentStage.isFinalized) {
      setServerRankings(null);
      setServerRankingMeta(null);
      setServerRankingError('');
      return;
    }
    void supabaseDataService.computeStageRankingsRpc(currentStage.id).then((res) => {
      if (cancelled) return;
      if (!res.success) {
        setServerRankings(null);
        setServerRankingMeta(null);
        setServerRankingError(res.message);
        return;
      }
      const parsed = parseServerRankings(res.data);
      setServerRankings(
        parsed.rows.map((r) => ({ ...r, score: parsed.meta.hasCombinedScoring ? r.combinedScore : r.stageScore }))
      );
      setServerRankingMeta(parsed.meta);
      setServerRankingError('');
    });
    return () => {
      cancelled = true;
    };
  }, [isLiveRanking, currentStage?.id, currentStage?.isFinalized, effectiveBranchName, finalizedAssessmentKey]);

  const serverRankMap = useMemo(() => {
    const map = new Map<string, ServerRankRow>();
    (serverRankings || []).forEach((r) => map.set(r.participantId, r));
    return map;
  }, [serverRankings]);

  // Use centralized RankingService for scoring, multi-maqra aggregation, and official tie-break resolution
  const clientEvaluation = useMemo(() => {
    return RankingService.evaluateStageParticipants({
      tenantId: currentTenant.id,
      stageId: effectiveBranchName ? currentStage?.id : undefined,
      stageName: selectedStageName,
      branchId: effectiveBranchName ? currentStage?.branchId : undefined,
      branchName: effectiveBranchName,
      participations: stageParticipations,
      participants,
      assessments,
      judgeAssignments,
      stageQuestionsGetter: getParticipantStageQuestions,
      quota,
      manualOverrides,
      overrideReasons,
      customRuleConfigs: competitionRules,
      customRubricVersions: rubricVersions,
      isFinalStage: Boolean(currentStage) && !nextStage,
      championCount: currentStage?.championCount || 3,
      combinedScoring
    });
  }, [
    combinedScoring,
    nextStage,
    currentStage,
    currentTenant.id,
    currentStage?.id,
    currentStage?.branchId,
    selectedStageName,
    effectiveBranchName,
    stageParticipations,
    participants,
    assessments,
    judgeAssignments,
    getParticipantStageQuestions,
    quota,
    manualOverrides,
    overrideReasons,
    competitionRules,
    rubricVersions
  ]);

  // Satu sumber: bila peringkat server tersedia, nilai/kelengkapan/urutan diambil dari server.
  const serverMerged = useMemo(() => {
    if (!serverRankings || !serverRankingMeta) return null;
    return mergeServerRankings(clientEvaluation.evaluatedParticipants, serverRankings, serverRankingMeta, {
      quota,
      manualOverrides,
      overrideReasons
    });
  }, [clientEvaluation, serverRankings, serverRankingMeta, quota, manualOverrides, overrideReasons]);

  const {
    podiumTies,
    boundaryTie: hasBoundaryTie,
    unresolvedTiesCount
  } = clientEvaluation;
  // Babak yang sudah disahkan: status Lolos / Tidak lolos mengikuti hasil resmi yang tersimpan
  // (termasuk keputusan pleno dan Revisi Hasil), bukan dihitung ulang dari peringkat.
  const officialQualified = useMemo(() => {
    if (!currentStage?.isFinalized || !nextStage) return null;
    const map = new Map<string, boolean>();
    stageParticipations
      .filter((sp) => sp.stageId === currentStage.id)
      .forEach((sp) => map.set(sp.participantId, Boolean(sp.isQualified)));
    return map.size > 0 ? map : null;
  }, [currentStage?.isFinalized, currentStage?.id, nextStage, stageParticipations]);
  const evaluatedParticipants = useMemo(() => {
    const base = serverMerged ? serverMerged.evaluatedParticipants : clientEvaluation.evaluatedParticipants;
    if (!officialQualified) return base;
    return base.map((item) =>
      officialQualified.has(item.participant.id)
        ? { ...item, isQualified: officialQualified.get(item.participant.id)!, isOverridden: false, hasOverrideConflict: false }
        : item
    );
  }, [serverMerged, clientEvaluation, officialQualified]);
  const allAssessmentsFinalized = serverMerged ? serverMerged.allFinalized : clientEvaluation.allFinalized;
  const incompleteCount = serverMerged ? serverMerged.incompleteCount : clientEvaluation.incompleteCount;
  const serverCanFinalize = serverMerged?.canFinalize;
  const canFinalize = typeof serverCanFinalize === 'boolean' ? serverCanFinalize : clientEvaluation.canFinalize;
  const blockingReason = serverCanFinalize === true ? undefined : clientEvaluation.blockingReason;
  const blockingReasonDetail = serverCanFinalize === true ? null : clientEvaluation.blockingReasonDetail;

  const incompleteParticipants = useMemo(() => {
    return evaluatedParticipants.filter((item) => !item.isFullyFinalized);
  }, [evaluatedParticipants]);

  const rankedParticipants = evaluatedParticipants;


  const championCount = currentStage?.championCount || 3;

  // S4: nomor undian yang berlaku di babak ini (hasil undian babak), bukan nomor pendaftaran awal
  const stageLotteryOf = (participantId: string) =>
    evaluatedParticipants.find((e) => e.participant.id === participantId)?.participation?.lotteryNumber;

  const criticalTieGroups = useMemo(() => {
    if (!serverRankings) return [];
    const groups = new Map<number, ServerRankRow[]>();
    serverRankings
      .filter((r) => r.isTied && r.rank !== null)
      .forEach((r) => {
        const list = groups.get(r.rank as number) || [];
        list.push(r);
        groups.set(r.rank as number, list);
      });
    return Array.from(groups.entries())
      .map(([rank, rows]) => {
        const sorted = rows.slice().sort((a, b) => a.displayOrder - b.displayOrder);
        return {
          rank,
          rows: sorted,
          minOrder: sorted[0].displayOrder,
          maxOrder: sorted[sorted.length - 1].displayOrder
        };
      })
      .filter((g) => (nextStage ? g.minOrder <= quota && g.maxOrder > quota : g.rank <= championCount))
      .sort((a, b) => a.rank - b.rank);
  }, [serverRankings, nextStage, quota, championCount]);

  // Peserta yang berada dalam kelompok seri yang MENENTUKAN (butuh keputusan sidang pleno).
  // Sumber utama: peringkat server; cadangan: evaluasi di layar.
  const decisiveTieIds = useMemo(() => {
    const ids = new Set<string>();
    if (serverRankings) {
      criticalTieGroups.forEach((g) => g.rows.forEach((r) => ids.add(r.participantId)));
    } else {
      evaluatedParticipants.forEach((ep) => {
        if (ep.isDecisiveTie) ids.add(ep.participant.id);
      });
    }
    return ids;
  }, [serverRankings, criticalTieGroups, evaluatedParticipants]);

  const [tieOrder, setTieOrder] = useState<Record<string, number>>({});
  const [tieReasons, setTieReasons] = useState<Record<number, string>>({});
  const [appliedTieGroups, setAppliedTieGroups] = useState<Record<number, boolean>>({});

  useEffect(() => {
    setTieOrder({});
    setTieReasons({});
    setAppliedTieGroups({});
  }, [currentStage?.id]);

  const isTieGroupValid = (group: { rank: number; rows: ServerRankRow[] }) => {
    const positions = group.rows.map((r) => tieOrder[r.participantId]);
    const allSet = positions.every((pos) => Number.isInteger(pos) && pos >= 1 && pos <= group.rows.length);
    const distinct = new Set(positions).size === group.rows.length;
    return allSet && distinct && (tieReasons[group.rank] || '').trim().length >= 5;
  };

  const unresolvedCriticalTies = criticalTieGroups.filter((g) => !appliedTieGroups[g.rank]);

  const handleApplyTieResolution = (group: { rank: number; rows: ServerRankRow[]; minOrder: number }) => {
    if (!isTieGroupValid(group)) return;
    const reason = `Keputusan pleno seri peringkat #${group.rank}: ${(tieReasons[group.rank] || '').trim()}`;
    const winnersInGroup = nextStage ? Math.max(0, quota - (group.minOrder - 1)) : 0;
    const nextOverrides: Record<string, boolean> = {};
    const nextReasons: Record<string, string> = {};
    group.rows.forEach((r) => {
      const position = tieOrder[r.participantId];
      const evaluated = evaluatedParticipants.find((e) => e.participant.id === r.participantId);
      nextOverrides[r.participantId] = nextStage ? position <= winnersInGroup : Boolean(evaluated?.isQualified);
      nextReasons[r.participantId] = reason;
    });
    setManualOverrides((prev) => ({ ...prev, ...nextOverrides }));
    setOverrideReasons((prev) => ({ ...prev, ...nextReasons }));
    setAppliedTieGroups((prev) => ({ ...prev, [group.rank]: true }));
  };

  const buildTieResolutionPayload = (): Record<string, number> => {
    const payload: Record<string, number> = {};
    criticalTieGroups
      .filter((g) => appliedTieGroups[g.rank])
      .forEach((g) => {
        g.rows.forEach((r) => {
          payload[r.participantId] = tieOrder[r.participantId];
        });
      });
    return payload;
  };

  // Stage overall progress status
  const stageStatusBadge = useMemo(() => {
    if (currentStage?.isFinalized) {
      return {
        label: 'Hasil Babak Difinalisasi & Lolos',
        variant: 'emerald',
        description: 'Kelulusan babak ini telah ditetapkan secara resmi.'
      };
    }
    if (!allAssessmentsFinalized) {
      return {
        label: 'Penilaian Belum Lengkap (Peringkat Sementara)',
        variant: 'amber',
        description:
          blockingReasonDetail?.message ||
          blockingReason ||
          `Terdapat ${incompleteCount} peserta yang penilaiannya belum difinalisasi seluruh juri.`
      };
    }
    if (hasBoundaryTie) {
      return {
        label: 'Siap Diverifikasi (Perlu Putusan Seri)',
        variant: 'rose',
        description: 'Penilaian lengkap, namun ada nilai kembar pada batas kuota Top-' + quota + '.'
      };
    }
    return {
      label: 'Siap Diverifikasi & Difinalisasi',
      variant: 'blue',
      description: 'Seluruh peserta telah dinilai lengkap oleh dewan hakim dan siap diverifikasi.'
    };
  }, [
    currentStage?.isFinalized,
    allAssessmentsFinalized,
    blockingReasonDetail,
    blockingReason,
    incompleteCount,
    hasBoundaryTie,
    quota
  ]);

  const qualifiedParticipants = evaluatedParticipants.filter((p) => p.isQualified);

  const filteredEvaluatedParticipants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return evaluatedParticipants;
    return evaluatedParticipants.filter((item) => {
      const p = item.participant;
      const lottery = String(item.participation?.lotteryNumber || '').toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.participantId.toLowerCase().includes(q) ||
        p.kafilahName.toLowerCase().includes(q) ||
        lottery.includes(q)
      );
    });
  }, [evaluatedParticipants, searchQuery]);

  const revisionQualified = useMemo(
    () => evaluatedParticipants.filter((x) => x.isQualified).sort((a, b) => a.rank - b.rank),
    [evaluatedParticipants]
  );
  const revisionNotQualified = useMemo(
    () =>
      evaluatedParticipants
        .filter((x) => !x.isQualified && x.participant.verificationStatus !== 'Ditolak')
        .sort((a, b) => a.rank - b.rank),
    [evaluatedParticipants]
  );
  const canReviseResult =
    Boolean(currentStage?.isFinalized && nextStage && effectiveBranchName) &&
    ['admin', 'superadmin'].includes(String(currentUser?.role || '').toLowerCase()) &&
    revisionQualified.length > 0 &&
    revisionNotQualified.length > 0;

  const openRevision = () => {
    setRevisionOutId(revisionQualified[revisionQualified.length - 1]?.participant.id || '');
    setRevisionInId(revisionNotQualified[0]?.participant.id || '');
    setRevisionReason('');
    setRevisionAck(false);
    setRevisionError('');
    setRevisionPreview(null);
    setIsRevisionOpen(true);
  };

  useEffect(() => {
    if (!isRevisionOpen || !currentStage?.id || !revisionOutId || !revisionInId) return;
    let alive = true;
    setRevisionPreview(null);
    void reviseStageResult({
      stageId: currentStage.id,
      outParticipantId: revisionOutId,
      inParticipantId: revisionInId,
      reason: '',
      apply: false
    }).then((res) => {
      if (!alive) return;
      setRevisionPreview({
        ok: res.success,
        message: res.message,
        nextStageName: res.nextStageName,
        nextLotteryNumber: res.nextLotteryNumber,
        nextMaqraCount: res.nextMaqraCount
      });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRevisionOpen, currentStage?.id, revisionOutId, revisionInId]);

  const handleApplyRevision = async () => {
    if (!currentStage?.id) return;
    setRevisionError('');
    setRevisionSaving(true);
    const res = await reviseStageResult({
      stageId: currentStage.id,
      outParticipantId: revisionOutId,
      inParticipantId: revisionInId,
      reason: revisionReason.trim(),
      apply: true
    });
    setRevisionSaving(false);
    if (!res.success) {
      setRevisionError(res.message);
      return;
    }
    setIsRevisionOpen(false);
    setAdvancementErrorMessage('');
    setAdvancementSuccessMessage(res.message);
  };

  // Manual Override Handler
  const handleOpenOverride = (p: Participant, currentQualified: boolean) => {
    setOverrideModalParticipant(p);
    setTempOverrideValue(!currentQualified);
    setTempReasonText(overrideReasons[p.id] || '');
  };

  const handleSaveOverride = (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideModalParticipant || !tempReasonText.trim()) return;

    setManualOverrides((prev) => ({
      ...prev,
      [overrideModalParticipant.id]: tempOverrideValue
    }));
    setOverrideReasons((prev) => ({
      ...prev,
      [overrideModalParticipant.id]: tempReasonText.trim()
    }));

    setOverrideModalParticipant(null);
  };

  const handleResetOverride = (participantId: string) => {
    setManualOverrides((prev) => {
      const copy = { ...prev };
      delete copy[participantId];
      return copy;
    });
    setOverrideReasons((prev) => {
      const copy = { ...prev };
      delete copy[participantId];
      return copy;
    });
  };

  // P0-02 & P1-05: Confirm Advancement to Next Stage OR Finalize Championship with explicit stageId, nextStageId, branchId, branchName, and manualOverrides
  // Lembar yang sudah dibuka hakim tetapi belum dikunci: nilainya TIDAK ikut dihitung saat babak disahkan
  // Hakim yang belum mengunci lembar (draf atau belum dibuka). Hanya peringatan: babak tetap bisa disahkan
  // (mis. sistem juri per tim); nilai peserta dihitung dari hakim yang sudah mengunci.
  const judgeLock = useMemo(
    () =>
      collectJudgeLockStatus({
        tenantId: currentTenant.id,
        stageId: currentStage?.id,
        stageName: selectedStageName,
        branchId: currentStage?.branchId,
        entries: evaluatedParticipants,
        assessments,
        users,
        judgeAssignments
      }),
    [currentTenant.id, currentStage?.id, currentStage?.branchId, selectedStageName, evaluatedParticipants, assessments, users, judgeAssignments]
  );
  const hasUnlockedJudges = judgeLock.groups.length > 0 && !currentStage?.isFinalized;

  // Selisih tipis (> 0 dan <= 0,05) tepat di batas kelolosan / posisi juara: peringatan untuk dewan hakim.
  const thinMargin = useMemo(() => {
    const boundary = nextStage ? quota : championCount;
    if (!Number.isInteger(boundary) || boundary <= 0 || evaluatedParticipants.length <= boundary) return null;
    const inside = evaluatedParticipants[boundary - 1];
    const outside = evaluatedParticipants[boundary];
    if (inside?.displayScore == null || outside?.displayScore == null) return null;
    const diff = Math.round((inside.displayScore - outside.displayScore) * 100) / 100;
    return diff > 0 && diff <= 0.05 ? { boundary, diff } : null;
  }, [evaluatedParticipants, nextStage, quota, championCount]);
  // ---------- Cetak & Unduh Excel ----------
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isExportMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (!exportMenuRef.current?.contains(e.target as Node)) setIsExportMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setIsExportMenuOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [isExportMenuOpen]);

  const docFields = useMemo(
    () =>
      Array.from(new Set(rankedParticipants.flatMap((item) => Object.keys(item.fieldScores || {})))).sort((a, b) =>
        a.localeCompare(b, 'id')
      ),
    [rankedParticipants]
  );
  const docRows = useMemo<ResultsDocRow[]>(
    () =>
      rankedParticipants.map((item) => {
        const p = item.participant;
        const championRank = item.championRank ?? item.participation?.championRank;
        const status = !item.isFullyFinalized
          ? 'Menunggu penilaian'
          : nextStage
          ? item.isQualified
            ? 'Lolos'
            : '—'
          : item.championTitle || (championRank ? `Juara ${championRank}` : '—');
        return {
          rank: item.isFullyFinalized ? serverRankMap.get(p.id)?.rank ?? item.rank : null,
          lottery: item.participation?.lotteryNumber || '',
          name: p.name,
          kafilah: p.kafilahName,
          score: item.displayScore,
          fieldScores: item.fieldScores || {},
          status,
          championRank: !nextStage && item.isFullyFinalized && championRank ? championRank : undefined,
          isQualified: item.isQualified
        };
      }),
    [rankedParticipants, nextStage, serverRankMap]
  );
  const docBranchName = effectiveBranchName || currentStage?.branchName || 'Semua Cabang';

  const handleExportStageExcel = async () => {
    setIsExportMenuOpen(false);
    setExportBusy(true);
    try {
      await exportSheetsExcel(
        [
          {
            name: `${selectedStageName} ${docBranchName}`,
            rows: [
              ['Peringkat', 'No. Undian', 'ID Peserta', 'Nama Peserta', 'Kafilah', ...docFields, 'Nilai Akhir', 'Status'],
              ...rankedParticipants.map((item, i) => {
                const r = docRows[i];
                return [
                  r.rank ?? '',
                  r.lottery,
                  item.participant.participantId,
                  r.name,
                  r.kafilah,
                  ...docFields.map((f) => (typeof r.fieldScores[f] === 'number' ? Number(r.fieldScores[f].toFixed(2)) : '')),
                  r.score === null ? '' : Number(r.score.toFixed(2)),
                  r.status
                ];
              })
            ],
            textColumns: [2, 3]
          }
        ],
        exportFilename('Hasil', currentTenant.code, `${docBranchName}_${selectedStageName}`)
      );
    } finally {
      setExportBusy(false);
    }
  };
  const handleExportEventExcel = async () => {
    setIsExportMenuOpen(false);
    setExportBusy(true);
    try {
      await exportEventWorkbook({
        tenant: currentTenant,
        kafilahs,
        participants,
        stages,
        stageParticipations,
        assessments,
        errorCategories,
        activityLogs
      });
    } finally {
      setExportBusy(false);
    }
  };

  const thinMarginText = thinMargin
    ? `Peringkat ${thinMargin.boundary} dan ${thinMargin.boundary + 1} hanya berselisih ${thinMargin.diff.toFixed(2).replace('.', ',')}.`
    : '';

  const handleConfirmAdvancement = async () => {
    if (!reviewAcknowledged) return;
    if (hasUnlockedJudges) {
      // Jejak audit: admin mengesahkan walau ada lembar yang belum disimpan (gagal mencatat tidak menghalangi)
      try {
        await supabaseDataService.appendAuditLog({
          id: '',
          timestamp: new Date().toISOString(),
          actor: currentUser.name,
          action: 'RATIFICATION_UNLOCKED_JUDGES_ACKNOWLEDGED',
          target: `Babak ${selectedStageName}${effectiveBranchName ? ` · ${effectiveBranchName}` : ''}`,
          tenantName: currentTenant.name,
          tenantId: currentTenant.id,
          summary: `Pengesahan dengan hakim yang belum mengunci lembar (${judgeLock.participantCount} peserta): ${formatUnlockedJudgesForLog(judgeLock)}`,
          reason: 'Admin mencentang konfirmasi: nilai peserta dihitung dari hakim yang sudah mengunci.',
          outcome: 'Warning'
        });
      } catch {
        /* pencatatan log bersifat tambahan */
      }
    }
    const qualifiedIds = qualifiedParticipants.map((item) => item.participant.id);
    const targetNextStage = nextStage ? nextStage.name : '';
    const result = await advanceQualifiers({
      currentStageId: currentStage?.id,
      currentStageName: selectedStageName,
      nextStageId: nextStage?.id,
      nextStageName: targetNextStage,
      branchId: currentStage?.branchId,
      branchName: effectiveBranchName || currentStage?.branchName,
      qualifiedParticipantIds: qualifiedIds,
      manualOverrides,
      overrideReasons,
      tieResolution: buildTieResolutionPayload()
    });

    setIsConfirmAdvancementOpen(false);
    if (result.success) {
      setAdvancementSuccessMessage(result.message);
      setAdvancementErrorMessage('');
    } else {
      setAdvancementErrorMessage(result.message);
      setAdvancementSuccessMessage('');
    }
  };


  type HasilItem = (typeof filteredEvaluatedParticipants)[number];
  const renderHasilScore = (item: HasilItem) => (<>
                        {item.isFullyFinalized && item.averageFinalScore !== null ? (
                          <span className="font-extrabold text-[15px] text-slate-900">{item.averageFinalScore.toFixed(2)}</span>
                        ) : item.provisionalScore !== null ? (
                          <div>
                            <span className="font-semibold text-slate-500">{item.provisionalScore.toFixed(2)}</span>
                            <span className="block text-xs font-semibold text-amber-700">Sementara</span>
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </>);
  const renderHasilCompleteness = (item: HasilItem) => (<>
                        {(() => {
                          const useFields = (item.requiredFieldUnits ?? 0) > 0;
                          const done = useFields ? item.coveredFieldUnits ?? 0 : item.finalizedJudgeCount;
                          const total = useFields ? item.requiredFieldUnits ?? 0 : item.totalAssignedJudges;
                          const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                          const lock = judgeLock.perParticipant[item.participant.id];
                          return (
                            <div>
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${done >= total && total > 0 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                                  {done}/{total} {useFields ? 'bidang' : 'hakim'}
                                </span>
                              </div>
                              {useFields && lock && lock.total > 0 && (
                                <p
                                  className={`text-xs tabular-nums whitespace-nowrap mt-1 ${
                                    lock.locked >= lock.total ? 'text-slate-500' : 'text-amber-700 font-semibold'
                                  }`}
                                  data-testid="judge-lock-count"
                                >
                                  {lock.locked}/{lock.total} hakim mengunci
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </>);
  const renderHasilStatus = (item: HasilItem) => (<>
                        {officialQualified ? (
                          item.isQualified ? (
                            <StatusPill tone="green">Lolos</StatusPill>
                          ) : (
                            <StatusPill tone="gray">Tidak lolos</StatusPill>
                          )
                        ) : item.isOverridden ? (
                          <StatusPill tone={item.isQualified ? 'green' : 'red'}>
                            {item.isQualified ? 'Lolos (manual)' : 'Gugur (manual)'}
                          </StatusPill>
                        ) : !allAssessmentsFinalized ? (
                          item.isQualified ? (
                            <StatusPill tone="amber">Calon lolos</StatusPill>
                          ) : (
                            <StatusPill tone="gray">Menunggu penilaian</StatusPill>
                          )
                        ) : item.isQualified ? (
                          <StatusPill tone="green">Lolos</StatusPill>
                        ) : (
                          <StatusPill tone="gray">Tidak lolos</StatusPill>
                        )}
                      </>);
  const renderHasilActions = (item: HasilItem, p: HasilItem['participant']) => (<>
                        <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setRekapFocus({
                              query: p.participantId || p.name,
                              stageName: selectedStageName,
                              branchName: effectiveBranchName || undefined
                            });
                            setCurrentView('rekap_nilai');
                          }}
                          className={ui.iconBtn}
                          title="Lihat di Rekap Nilai"
                          aria-label={`Lihat nilai ${p.name} di Rekap Nilai`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {!currentStage?.isFinalized && (<>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleOpenOverride(p, item.isQualified)}
                        >
                          {item.isQualified ? 'Gugurkan' : 'Loloskan'}
                        </Button>
                        {item.isOverridden && (
                          <button
                            type="button"
                            onClick={() => handleResetOverride(p.id)}
                            aria-label="Reset override ke peringkat asli"
                            className={ui.iconBtnDanger}
                            title="Reset Override ke Peringkat Asli"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                        )}
                        </>)}
                        </div>
                      </>);

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Hasil & Kelulusan"
        description="Peringkat peserta dan pengesahan yang lolos."
        actions={
          <div className="flex flex-wrap gap-2.5">
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                className={ui.btnSecondary}
                onClick={() => setIsExportMenuOpen((v) => !v)}
                disabled={exportBusy}
                aria-haspopup="menu"
                aria-expanded={isExportMenuOpen}
                data-testid="hasil-export-excel"
              >
                <Download className="w-4 h-4" />
                <span>{exportBusy ? 'Menyiapkan…' : 'Unduh Excel'}</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {isExportMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 z-30 w-[290px] rounded-xl border border-slate-200 bg-white shadow-lg p-1.5"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExportStageExcel()}
                    disabled={rankedParticipants.length === 0}
                    className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                    data-testid="hasil-export-stage"
                  >
                    <span className="block text-sm font-semibold text-slate-900">Hasil babak ini</span>
                    <span className="block text-xs text-slate-500 mt-0.5">Peringkat, nilai per bidang, status lolos</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExportEventExcel()}
                    className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                    data-testid="hasil-export-event"
                  >
                    <span className="block text-sm font-semibold text-slate-900">Semua data acara</span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      Satu berkas: kafilah, peserta, maqra, nilai hakim, rekap, hasil, log
                    </span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => setIsPrintOpen(true)}
              disabled={!currentStage || rankedParticipants.length === 0}
              data-testid="hasil-print"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak</span>
            </button>
          </div>
        }
      />
      {currentStage && (
        <PrintResultsModal
          isOpen={isPrintOpen}
          onClose={() => setIsPrintOpen(false)}
          tenantId={currentTenant.id}
          useDb={supabaseDataService.isLive() && !isOfflineDemoSimulation}
          rows={docRows}
          base={{
            tenant: {
              name: currentTenant.name,
              eventName: currentTenant.eventName,
              region: currentTenant.region,
              edition: currentTenant.edition,
              period: currentTenant.period,
              logoUrl: currentTenant.logoUrl
            },
            branchName: docBranchName,
            stageName: selectedStageName,
            nextStageName: nextStage?.name,
            quota: nextStage ? quota : undefined,
            isFinalized: Boolean(currentStage.isFinalized),
            rows: docRows,
            fields: docFields
          }}
        />
      )}

      {/* Alerts for feedback */}
      {advancementSuccessMessage && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between text-[13px] text-emerald-900">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <p className="font-medium">{advancementSuccessMessage}</p>
          </div>
          <button
            type="button"
            onClick={() => setAdvancementSuccessMessage('')}
            aria-label="Tutup pesan sukses"
            className="p-1 text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {advancementErrorMessage && (
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-between text-[13px] text-rose-900">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            <p className="font-medium">{advancementErrorMessage}</p>
          </div>
          <button
            type="button"
            onClick={() => setAdvancementErrorMessage('')}
            aria-label="Tutup pesan kesalahan"
            className="p-1 text-rose-700 hover:text-rose-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Three KPI Summary Cards at the Top */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard
          label="Penilaian lengkap"
          value={`${rankedParticipants.filter((item) => item.isFullyFinalized).length} / ${evaluatedParticipants.length}`}
          subtitle={
            allAssessmentsFinalized ? (
              'Semua peserta sudah dinilai lengkap'
            ) : blockingReasonDetail?.code === 'NO_JUDGES' || blockingReasonDetail?.code === 'NO_MAQRA' ? (
              <span className="text-amber-700">{blockingReasonDetail.message}</span>
            ) : blockingReasonDetail?.code === 'NO_PARTICIPANTS' ? (
              blockingReasonDetail.message
            ) : (
              `${incompleteCount} peserta belum lengkap dinilai`
            )
          }
          icon={<ShieldCheck />}
          tone={allAssessmentsFinalized ? 'emerald' : 'amber'}
        />

        <StatCard
          label="Kuota lolos"
          value={quota}
          subtitle={nextStage ? `ke babak ${nextStage.name}` : 'juara akhir'}
        />

        <StatCard
          label="Calon lolos"
          value={qualifiedParticipants.length}
          subtitle={
            Object.keys(manualOverrides).length > 0
              ? `${Object.keys(manualOverrides).length} diatur manual`
              : allAssessmentsFinalized
              ? 'Sesuai peringkat'
              : 'Sementara, menunggu penilaian'
          }
        />
      </div>

      {/* 2. Dedicated Filter Section Below KPI Cards: Search Bar Nama -> Cabang -> Babak */}
      <div className="flex flex-wrap items-center gap-2.5">
        <Input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nama, nomor undian, atau kafilah"
          leftIcon={<Search className="w-4 h-4" />}
          containerClassName="flex-[2] min-w-[240px]"
        />

        <Select
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
          aria-label="Pilih Cabang Lomba"
          containerClassName="flex-1 min-w-[240px]"
        >
          {branchOptions.map((br) => (
            <option key={br} value={br}>
              {br}
            </option>
          ))}
        </Select>

        <Select
          value={selectedStageName}
          onChange={(e) => {
            setSelectedStageName(e.target.value);
            setAdvancementSuccessMessage('');
          }}
          aria-label="Pilih Babak"
          containerClassName="flex-1 min-w-[160px]"
        >
          {stageOptionsForBranch.map((stg) => (
            <option key={stg.id} value={stg.name}>
              Babak {stg.name}
            </option>
          ))}
        </Select>
      </div>

      {/* Tie Alert Notice (only shown when Sidang Pleno panel is not already displayed) */}
      {hasBoundaryTie && (currentStage?.isFinalized || criticalTieGroups.length === 0) && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-[13px] text-rose-900">
          <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Nilai seri di batas kuota (Top {quota})</p>
            <p className="mt-0.5">Pelolosan otomatis ditahan. Atur manual dengan berita acara dewan hakim.</p>
          </div>
        </div>
      )}

      {/* Championship Podium for Final Round when finalized */}
      {!nextStage && currentStage?.isFinalized && rankedParticipants.length > 0 && (
        <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-slate-900 rounded-xl p-6 text-white shadow-lg space-y-5 border border-emerald-700/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-800/80 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-amber-400 text-slate-950 flex items-center justify-center shadow-md">
                <Trophy className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-white">Podium Pemenang & Juara Resmi MTQ</h3>
                <p className="text-xs text-emerald-200">
                  Keputusan Dewan Hakim telah disahkan secara resmi untuk Babak {selectedStageName} · Cabang {currentStage?.branchName}
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-800/80 text-emerald-200 border border-emerald-600/40 text-xs">
              <Check className="w-3.5 h-3.5 text-emerald-300" />
              <span>Final & Mengikat (Snapshot Resmi)</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            {(() => {
              const maxChamp = currentStage?.championCount || 3;
              const snapRankings = currentStageSnapshot?.rankings || [];
              const podiumItems =
                snapRankings.length > 0
                  ? snapRankings
                      .slice()
                      .sort((a, b) => a.rank - b.rank)
                      .slice(0, maxChamp)
                      .map((sr) => {
                        const partMatch = participants.find((p) => p.id === sr.participantId);
                        return {
                          id: sr.participantId,
                          name: sr.participantName || partMatch?.name || 'Peserta',
                          kafilahName: sr.kafilahName || partMatch?.kafilahName || '-',
                          lotteryNumber: sr.lotteryNumber || '-',
                          participantCode: partMatch?.participantId || sr.participantId,
                          score: sr.totalScore,
                          rank: sr.championRank || sr.rank,
                          title: sr.championTitle || `Juara ${sr.rank}`
                        };
                      })
                  : rankedParticipants.slice(0, maxChamp).map((item, idx) => ({
                      id: item.participant.id,
                      name: item.participant.name,
                      kafilahName: item.participant.kafilahName,
                      lotteryNumber: item.participation?.lotteryNumber || '-',
                      participantCode: item.participant.participantId,
                      score: item.displayScore,
                      rank: item.championRank || idx + 1,
                      title: item.championTitle || `Juara ${idx + 1}`
                    }));

              const romanLabels = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

              return podiumItems.map((item, idx) => {
                const roman = romanLabels[idx] || String(idx + 1);
                const displayTitle = `${item.title} (Terbaik ${roman})`;
                const medalIcon =
                  idx === 0 ? (
                    <Medal className="w-6 h-6 text-amber-300" />
                  ) : idx === 1 ? (
                    <Medal className="w-6 h-6 text-slate-200" />
                  ) : idx === 2 ? (
                    <Medal className="w-6 h-6 text-amber-500" />
                  ) : (
                    <Award className="w-6 h-6 text-emerald-300" />
                  );
                const cardBg =
                  idx === 0
                    ? 'bg-amber-500/20 border-amber-400/60'
                    : idx === 1
                    ? 'bg-slate-500/20 border-slate-300/40'
                    : 'bg-amber-700/20 border-amber-600/40';
                return (
                  <div
                    key={`${item.id}-${idx}`}
                    className={`rounded-lg border p-4 ${cardBg} flex flex-col items-center text-center space-y-2 shadow-sm`}
                  >
                    <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                      {medalIcon}
                    </div>
                    <span className="font-bold text-xs uppercase tracking-wider text-amber-300">{displayTitle}</span>
                    <div className="font-extrabold text-base text-white">{item.name}</div>
                    <div className="text-xs text-emerald-200">{item.kafilahName}</div>
                    <div className="text-xs font-mono tabular-nums text-emerald-300">
                      Undian #{item.lotteryNumber} · {item.participantCode}
                    </div>
                    <div className="mt-2 px-3 py-1 rounded-md bg-emerald-950/80 border border-emerald-600/50 text-sm font-extrabold tabular-nums text-amber-300">
                      Skor Akhir: {item.score !== null && item.score !== undefined ? Number(item.score).toFixed(2) : '—'}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* P0-01: Per-Branch Isolated Group Cards when "Semua Cabang" has >1 branch */}
      {selectedBranch === 'Semua Cabang' && branchGroups.length > 1 && (
        <div className="space-y-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Pilih cabang</h3>
            <p className="text-[13px] text-slate-500 mt-0.5">Setiap cabang diperingkat dan disahkan terpisah.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {branchGroups.map((grp) => (
              <div
                key={`${grp.branchId || grp.branchName}`}
                className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[13px] text-slate-900 truncate">{grp.branchName}</span>
                    <span className={ui.grayChip}>Kuota {grp.quota}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 tabular-nums">
                    {grp.evaluation.evaluatedParticipants.filter((p) => p.isFullyFinalized).length}/
                    {grp.evaluation.evaluatedParticipants.length} lengkap ·{' '}
                    {grp.evaluation.evaluatedParticipants.filter((p) => p.isQualified).length} calon lolos
                  </p>
                </div>
                <Button size="sm" variant="secondary" fullWidth onClick={() => setSelectedBranch(grp.branchName)}>
                  Kelola cabang ini
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Hal yang menahan pengesahan (DESIGN.md §4.10: daftar bernomor, bukan teks merah rata kanan) */}
      {!currentStage?.isFinalized &&
        (() => {
          const isMultiBranchBlocked = selectedBranch === 'Semua Cabang' && branchOptions.length > 2;
          const items: { key: string; title: React.ReactNode; detail?: React.ReactNode; action?: { label: string; onClick: () => void } }[] = [];
          if (isMultiBranchBlocked) {
            items.push({ key: 'branch', title: 'Pilih satu cabang sebelum mengesahkan.' });
          }
          if (!allAssessmentsFinalized) {
            items.push({
              key: 'incomplete',
              title: blockingReasonDetail?.message || blockingReason || `${incompleteCount} peserta belum dinilai lengkap.`,
              detail: 'Setiap bidang rubrik wajib dinilai minimal satu hakim pemegang bidang itu.',
              action: { label: 'Lihat di Monitoring', onClick: () => setCurrentView('penilaian_hakim') }
            });
          }
          if (allAssessmentsFinalized && unresolvedCriticalTies.length > 0) {
            items.push({
              key: 'ties',
              title: `${unresolvedCriticalTies.length} kelompok nilai seri wajib diputuskan sidang pleno.`,
              detail: 'Isi keputusan pleno di panel nilai seri pada tabel di bawah.'
            });
          } else if (allAssessmentsFinalized && !canFinalize && !isMultiBranchBlocked) {
            items.push({ key: 'other', title: blockingReason || 'Selesaikan nilai seri atau kelengkapan hakim terlebih dahulu.' });
          }
          const blockerCount = items.length;
          // Peringatan (tidak menghalangi pengesahan)
          if (hasUnlockedJudges) {
            items.push({
              key: 'unlocked',
              title: 'Ada hakim yang belum mengunci lembar penilaian.',
              detail: (
                <span data-testid="unlocked-judges-warning" role="alert">
                  {judgeLock.groups.map((g) => (
                    <span key={g.judgeId} className="block">
                      {g.judgeName} ({g.judgeField}):{' '}
                      {g.items
                        .slice(0, 5)
                        .map((i) => `#${i.lotteryNumber} ${i.participantName}`)
                        .join(', ')}
                      {g.items.length > 5 ? `, +${g.items.length - 5} lainnya` : ''}
                    </span>
                  ))}
                  <span className="block mt-1">
                    Nilai peserta ini dihitung dari hakim yang sudah mengunci. Bila memakai juri per tim, abaikan peringatan ini.
                  </span>
                </span>
              ),
              action: { label: 'Lihat di Rekap', onClick: () => setCurrentView('rekap_nilai') }
            });
          }
          if (thinMargin) {
            items.push({
              key: 'thin-margin',
              title: nextStage ? 'Selisih nilai di batas kelolosan sangat tipis.' : 'Selisih nilai di batas juara sangat tipis.',
              detail: `${thinMarginText} Sebaiknya diperiksa dewan hakim.`
            });
          }
          if (items.length === 0) return null;
          return (
            <div className="rounded-lg border border-amber-200 bg-white overflow-hidden" data-testid="ratification-blockers">
              <div className="flex items-center gap-2.5 px-4 py-3 bg-amber-50 border-b border-amber-200 text-[13px] font-bold text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {blockerCount > 0
                  ? `Babak belum bisa disahkan · ${items.length} hal perlu diselesaikan`
                  : `Perlu diperhatikan sebelum mengesahkan · ${items.length} hal`}
              </div>
              {items.map((it, i) => (
                <div key={it.key} className="flex flex-wrap sm:flex-nowrap items-start gap-x-3 gap-y-1.5 px-4 py-3 text-[13px] border-t border-amber-100 first:border-t-0">
                  <span className="w-[22px] h-[22px] rounded-sm bg-amber-50 text-amber-700 flex items-center justify-center text-xs font-bold shrink-0">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1 basis-[calc(100%-34px)] sm:basis-auto">
                    <p className="font-semibold text-slate-900">{it.title}</p>
                    {it.detail && <div className="text-xs text-slate-500 mt-0.5">{it.detail}</div>}
                  </div>
                  {it.action && (
                    <button
                      type="button"
                      onClick={it.action.onClick}
                      className="ml-[34px] sm:ml-0 inline-flex items-center min-h-10 text-[13px] font-semibold text-emerald-700 hover:text-emerald-900 whitespace-nowrap cursor-pointer"
                    >
                      {it.action.label} →
                    </button>
                  )}
                </div>
              ))}
            </div>
          );
        })()}

      {/* Tabel peringkat */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Peringkat babak {selectedStageName}</h3>
            <p className="text-[13px] text-slate-500 mt-0.5">
              {effectiveBranchName || (branchGroups.length > 1 ? 'Tiap cabang terpisah' : currentStage?.branchName)}
            </p>
          </div>

          <div>
            {currentStage?.isFinalized ? (
              <div className="flex items-center gap-2">
                <StatusPill tone="green">{nextStage ? 'Babak sudah disahkan' : 'Juara sudah disahkan'}</StatusPill>
                {canReviseResult && (
                  <button type="button" onClick={openRevision} className={ui.btnSmall} data-testid="open-result-revision">
                    Revisi Hasil
                  </button>
                )}
              </div>
            ) : (() => {
              const isMultiBranchBlocked = selectedBranch === 'Semua Cabang' && branchOptions.length > 2;
              const isButtonDisabled =
                !allAssessmentsFinalized || !canFinalize || isMultiBranchBlocked || unresolvedCriticalTies.length > 0;
              const buttonLabel = nextStage ? `Sahkan & Loloskan ke ${nextStage.name}` : 'Sahkan Juara';
              return (
                <Button
                  variant="primary"
                  size="md"
                  disabled={isButtonDisabled}
                  onClick={() => !isButtonDisabled && setIsConfirmAdvancementOpen(true)}
                  title={isButtonDisabled ? 'Selesaikan hal yang tercantum di atas terlebih dahulu' : buttonLabel}
                  leftIcon={
                    isButtonDisabled ? (
                      <Lock className="w-4 h-4" />
                    ) : nextStage ? (
                      <FileCheck2 className="w-4 h-4" />
                    ) : (
                      <Trophy className="w-4 h-4" />
                    )
                  }
                >
                  {buttonLabel}
                </Button>
              );
            })()}
          </div>
        </div>

        {!currentStage?.isFinalized && effectiveBranchName && (
          <div className="px-5 py-2 border-b border-slate-100 text-xs text-slate-500 bg-slate-50">
            {serverRankings
              ? 'Peringkat resmi dari server.'
              : isLiveRanking
              ? `Peringkat server belum tersedia${serverRankingError ? `: ${serverRankingError}` : ''}. Tampilan di bawah adalah perkiraan.`
              : 'Mode demo: peringkat di bawah perkiraan dari perangkat ini.'}
          </div>
        )}

        {/* Prominent Panel Keputusan Sidang Pleno: Nilai Seri */}
        {!currentStage?.isFinalized && criticalTieGroups.length > 0 && (
          <div className="m-4 rounded-lg border-2 border-rose-300 bg-rose-50/90 p-4 md:p-5 space-y-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant="danger">Wajib Diputuskan Sidang Pleno</Badge>
                  <h4 className="text-sm md:text-base font-extrabold text-rose-950">
                    Keputusan Sidang Pleno: Nilai Seri
                  </h4>
                </div>
                <p className="text-xs text-rose-900 mt-1 leading-relaxed">
                  Nilai identik pada seluruh kriteria tie-break
                  {nextStage ? ' di batas kuota kelulusan' : ' di posisi juara'}. Tentukan urutan dan alasan keputusan
                  pleno (min. 5 karakter) untuk dicatat di log audit.
                </p>
              </div>
            </div>
            {criticalTieGroups.map((group) => {
              const valid = isTieGroupValid(group);
              const applied = Boolean(appliedTieGroups[group.rank]);
              return (
                <div key={group.rank} className="rounded-md border border-rose-200 bg-white p-4 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">
                      Seri pada peringkat #{group.rank} ({group.rows.length} peserta, nilai{' '}
                      <span className="tabular-nums">
                        {group.rows[0]?.score !== null && group.rows[0]?.score !== undefined
                          ? group.rows[0].score.toFixed(2)
                          : '—'}
                      </span>
                      )
                    </p>
                    {applied && <Badge variant="success">Keputusan Diterapkan</Badge>}
                  </div>
                  <div className="space-y-2">
                    {group.rows.map((r) => {
                      const part = participants.find((pp) => pp.id === r.participantId);
                      return (
                        <label key={r.participantId} className="flex items-center justify-between gap-3 text-sm p-2 rounded-sm bg-slate-50 border border-slate-200/70">
                          <span className="font-medium text-slate-800">
                            <span className="font-mono tabular-nums font-bold">
                              #{stageLotteryOf(r.participantId) || '-'}
                            </span>{' '}
                            {part?.name || r.participantId}
                          </span>
                          <select
                            value={tieOrder[r.participantId] ?? ''}
                            disabled={applied}
                            onChange={(e) =>
                              setTieOrder((prev) => ({ ...prev, [r.participantId]: Number(e.target.value) }))
                            }
                            aria-label={`Urutan keputusan pleno untuk ${part?.name || r.participantId}`}
                            className={ui.control}
                          >
                            <option value="">Pilih urutan</option>
                            {group.rows.map((_, i) => (
                              <option key={i + 1} value={i + 1}>
                                Urutan {i + 1} (peringkat #{group.rank + i})
                              </option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                  <Textarea
                    value={tieReasons[group.rank] || ''}
                    disabled={applied}
                    onChange={(e) => setTieReasons((prev) => ({ ...prev, [group.rank]: e.target.value }))}
                    placeholder="Alasan / dasar keputusan sidang pleno (mis. hasil penampilan ulang)"
                    rows={2}
                  />
                  <div className="flex items-center justify-end gap-2">
                    {applied ? (
                      <>
                        <span className="text-xs font-bold text-emerald-700">Keputusan diterapkan</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setAppliedTieGroups((prev) => ({ ...prev, [group.rank]: false }))}
                        >
                          Ubah
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={!valid}
                        onClick={() => handleApplyTieResolution(group)}
                      >
                        Terapkan Keputusan Pleno
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {combinedScoring && (
          <div
            className="mx-4 mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900"
            data-testid="combined-scoring-info"
          >
            <span className="font-bold">Nilai Juara Gabungan:</span> {combinedScoring.formula}. Peringkat dan juara memakai
            nilai gabungan; bila sama, nilai babak {combinedScoring.stageName} yang lebih tinggi didahulukan.
            {combinedScoring.pendingStageNames.length > 0 && (
              <span className="block mt-1 font-semibold text-rose-700">
                Babak {combinedScoring.pendingStageNames.join(', ')} belum disahkan, sehingga nilai gabungan belum lengkap
                dan babak ini belum bisa disahkan.
              </span>
            )}
          </div>
        )}
        {/* Ponsel: kartu per peserta */}
        <div className="md:hidden divide-y divide-slate-100 border-t border-slate-100" data-testid="hasil-mobile-cards">
          {filteredEvaluatedParticipants.length === 0 ? (
            <p className="p-8 text-center text-slate-500 text-[13px]">
              {searchQuery.trim()
                ? 'Tidak ada peserta yang sesuai dengan pencarian.'
                : `Belum ada peserta di babak ${selectedStageName}.`}
            </p>
          ) : (
            filteredEvaluatedParticipants.map((item, idx) => {
              const p = item.participant;
              const rank = item.isFullyFinalized ? serverRankMap.get(p.id)?.rank ?? item.rank : null;
              return (
                <div key={`m-${p.id}-${idx}`} className="p-4 space-y-3 text-[13px]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 shrink-0 rounded-full inline-flex items-center justify-center text-base font-extrabold tabular-nums ${
                          currentStage?.isFinalized && rank !== null && rank <= 3
                            ? 'bg-amber-100 border border-amber-300 text-amber-900'
                            : 'bg-slate-100 text-slate-900'
                        }`}
                        title="Peringkat"
                        aria-label={rank ? `Peringkat ${rank}` : 'Peringkat belum ada'}
                      >
                        {rank ?? '—'}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900">
                          <span className={`${ui.lotteryNo} mr-1.5`}>{item.participation?.lotteryNumber || '—'}</span>
                          {p.name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">{[p.participantId, p.kafilahName].filter(Boolean).join(' · ')}</p>
                        {item.isOverridden && <p className="text-xs text-slate-600 mt-0.5 italic">Diatur manual: {item.overrideReason}</p>}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {combinedScoring ? (
                        <span className={`font-extrabold text-[15px] tabular-nums ${item.isFullyFinalized ? 'text-emerald-800' : 'text-slate-500'}`}>
                          {item.displayScore !== null ? item.displayScore.toFixed(2) : '—'}
                        </span>
                      ) : (
                        renderHasilScore(item)
                      )}
                    </div>
                  </div>
                  <div>{renderHasilCompleteness(item)}</div>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>{renderHasilStatus(item)}</div>
                    <div className="[&_button]:min-h-10 [&_button]:min-w-10">{renderHasilActions(item, p)}</div>
                  </div>
                </div>
              );
            })
          )}
        </div>
        <TableScroll className="hidden md:block">
          <table className="w-full text-left border-collapse min-w-[760px] text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5 w-20">Peringkat</th>
                <th className="hidden xl:table-cell px-4 py-2.5 w-16">No.</th>
                <th className="px-4 py-2.5">Peserta</th>
                {combinedScoring?.sources.map((src) => (
                  <th key={src.stageId} className="px-3 py-2.5 text-right">
                    {src.stageName} ×{String(src.weight).replace('.', ',')}
                  </th>
                ))}
                <th className="px-4 py-2.5 text-right">
                  {combinedScoring
                    ? `${combinedScoring.stageName} ×${String(combinedScoring.selfWeight).replace('.', ',')}`
                    : 'Nilai akhir'}
                </th>
                {combinedScoring && <th className="px-4 py-2.5 text-right">Nilai gabungan</th>}
                <th className="hidden xl:table-cell px-4 py-2.5 w-[180px]">Kelengkapan</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="relative px-5 py-2.5"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEvaluatedParticipants.length === 0 ? (
                <tr>
                  <td
                    colSpan={9 + (combinedScoring ? combinedScoring.sources.length + 1 : 0)}
                    className="p-8 text-center text-slate-500 text-xs"
                  >
                    {searchQuery.trim()
                      ? 'Tidak ada peserta yang sesuai dengan pencarian.'
                      : `Belum ada peserta di babak ${selectedStageName}.`}
                  </td>
                </tr>
              ) : (
                filteredEvaluatedParticipants.map((item, idx) => {
                  const p = item.participant;

                  return (
                    <tr
                      key={`${p.id}-${idx}`}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      {/* Rank */}
                      <td className="px-5 py-3 tabular-nums font-extrabold text-[15px] text-slate-900">
                        {item.isFullyFinalized ? (
                          currentStage?.isFinalized && (serverRankMap.get(p.id)?.rank ?? item.rank) <= 3 ? (
                            <span
                              className="w-8 h-8 inline-flex items-center justify-center rounded-full bg-amber-100 border border-amber-300 text-amber-900"
                              data-testid="rank-gold"
                            >
                              {serverRankMap.get(p.id)?.rank ?? item.rank}
                            </span>
                          ) : (
                            serverRankMap.get(p.id)?.rank ?? item.rank
                          )
                        ) : (
                          <span className="text-slate-300 font-normal">—</span>
                        )}
                        {serverRankMap.get(p.id)?.isTied && (
                          <span
                            className={`block text-xs font-bold ${decisiveTieIds.has(p.id) ? 'text-rose-700' : 'text-slate-500'}`}
                          >
                            Seri
                          </span>
                        )}
                      </td>

                      {/* Lottery */}
                      <td className="hidden xl:table-cell px-4 py-3">
                        <span className={`${ui.lotteryNo} text-[15px]`}>{item.participation?.lotteryNumber || '–'}</span>
                      </td>

                      {/* Participant identity */}
                      <td className="px-4 py-3 min-w-[200px]">
                        <p className="font-semibold text-slate-900">
                          <span className={`${ui.lotteryNo} mr-1.5 xl:hidden`}>{item.participation?.lotteryNumber || '—'}</span>
                          {p.name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {p.participantId} · {p.kafilahName}
                        </p>
                        {item.hasUnresolvedTie ? (
                          decisiveTieIds.has(p.id) && !item.isOverridden ? (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <StatusPill tone="red">Nilai seri</StatusPill>
                              <span className="text-xs text-rose-700">Perlu keputusan pleno</span>
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500 mt-0.5">
                              {decisiveTieIds.has(p.id)
                                ? 'Seri — sudah diputuskan melalui override'
                                : 'Seri — berbagi peringkat, tidak memengaruhi kelulusan'}
                            </p>
                          )
                        ) : (
                          item.tieBreakResolvedBy && (
                            <p className="text-xs text-emerald-800 font-semibold mt-0.5 flex items-center gap-1">
                              <Scale className="w-3.5 h-3.5 shrink-0" />
                              <span>{item.tieBreakResolvedBy}</span>
                            </p>
                          )
                        )}
                        {item.isOverridden && (
                          <p className="text-xs text-slate-600 mt-0.5 italic">
                            Diatur manual: {item.overrideReason}
                          </p>
                        )}
                      </td>

                      {/* Nilai babak sumber (nilai juara gabungan) */}
                      {combinedScoring?.sources.map((src) => {
                        const comp = item.combinedComponents?.find((c) => c.stageId === src.stageId);
                        return (
                          <td key={src.stageId} className="px-3 py-3 text-right tabular-nums">
                            {comp && comp.score !== null ? (
                              <span className="font-semibold text-slate-700">{comp.score.toFixed(2)}</span>
                            ) : (
                              <span
                                className="text-xs font-semibold text-rose-700"
                                title="Peserta tidak punya nilai resmi di babak ini; dihitung 0"
                              >
                                {src.ratified ? 'Tidak ada (0)' : 'Belum disahkan'}
                              </span>
                            )}
                          </td>
                        );
                      })}

                      {/* Score */}
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{renderHasilScore(item)}</td>

                      {combinedScoring && (
                        <td className="px-4 py-3 text-right tabular-nums" data-testid="combined-score-cell">
                          <span
                            className={`font-extrabold text-[15px] ${item.isFullyFinalized ? 'text-emerald-800' : 'text-slate-500'}`}
                          >
                            {item.displayScore !== null ? item.displayScore.toFixed(2) : '—'}
                          </span>
                          {!item.isFullyFinalized && (
                            <span className="block text-xs font-semibold text-amber-700">Sementara</span>
                          )}
                        </td>
                      )}

                      {/* Completeness */}
                      <td className="hidden xl:table-cell px-4 py-3">{renderHasilCompleteness(item)}</td>

                      {/* Qualification status with semantic Badge */}
                      <td className="px-4 py-3 min-w-[180px]">
                        {renderHasilStatus(item)}
                        <div className="xl:hidden mt-1.5 w-[140px]">{renderHasilCompleteness(item)}</div>
                      </td>

                      {/* Manual Override Action */}
                      <td className="px-5 py-3">{renderHasilActions(item, p)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TableScroll>
      </div>

      {/* Kelulusan manual dengan alasan wajib */}
      <Modal
        isOpen={Boolean(overrideModalParticipant)}
        onClose={() => setOverrideModalParticipant(null)}
        title="Atur kelulusan manual"
        subtitle={overrideModalParticipant ? `${overrideModalParticipant.name} · ${selectedStageName}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOverrideModalParticipant(null)}>
              Batal
            </Button>
            <Button type="submit" form="form-kelulusan-manual" variant="primary">
              Simpan Keputusan
            </Button>
          </>
        }
      >
        {overrideModalParticipant && (
          <form id="form-kelulusan-manual" onSubmit={handleSaveOverride} className="space-y-4">
            <div>
              <span className={ui.label}>
                Keputusan <span className={ui.required}>*</span>
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-slate-100" role="radiogroup" aria-label="Keputusan kelulusan">
                {(
                  [
                    [true, 'Lolos'],
                    [false, 'Tidak lolos']
                  ] as const
                ).map(([value, label]) => {
                  const active = tempOverrideValue === value;
                  return (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setTempOverrideValue(value)}
                      className={`h-9 rounded-sm text-[13px] font-semibold cursor-pointer transition-colors ${
                        active
                          ? `bg-white shadow-sm ${value ? 'text-emerald-800' : 'text-rose-700'}`
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <span className="block text-xs text-slate-500 mt-1">Lolos berarti peserta maju ke babak berikutnya.</span>
            </div>

            <label className="block">
              <span className={ui.label}>
                Alasan / berita acara dewan hakim <span className={ui.required}>*</span>
              </span>
              <textarea
                value={tempReasonText}
                onChange={(e) => setTempReasonText(e.target.value)}
                required
                rows={3}
                placeholder="Mis. keputusan sidang pleno dewan hakim pada poin seri"
                className={ui.textarea}
              />
              <span className="block text-xs text-slate-500 mt-1">Tercatat di Audit Log.</span>
            </label>
          </form>
        )}
      </Modal>

      {/* ConfirmDialog for Stage Advancement OR Championship Finalization */}
      <ConfirmDialog
        isOpen={isConfirmAdvancementOpen}
        onClose={() => setIsConfirmAdvancementOpen(false)}
        onConfirm={handleConfirmAdvancement}
        variant="primary"
        title={
          nextStage
            ? 'Konfirmasi Pelolosan Babak'
            : 'Pengesahan Juara & Selesaikan Musabaqah'
        }
        description={
          nextStage ? (
            <>
              Sebanyak <strong>{qualifiedParticipants.length} peserta</strong> di bawah ini akan diloloskan ke{' '}
              <strong>Babak {nextStage.name}</strong>:
            </>
          ) : (
            <>
              Dewan Hakim akan mengesahkan secara resmi hasil penilaian Babak {selectedStageName} dan menetapkan juara podium berikut:
            </>
          )
        }
        confirmLabel={nextStage ? 'Ya, Loloskan Peserta' : 'Sahkan Juara Sekarang'}
        cancelLabel="Batal"
        confirmDisabled={!reviewAcknowledged}
      >
        {(hasUnlockedJudges || thinMargin) && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 space-y-1.5 text-xs text-amber-900" data-testid="ratification-warnings">
            <p className="flex items-start gap-1.5 font-bold">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Masih ada {(hasUnlockedJudges ? 1 : 0) + (thinMargin ? 1 : 0)} hal yang perlu diperhatikan</span>
            </p>
            {hasUnlockedJudges && (
              <p>
                {hasUnlockedJudges && thinMargin ? '1. ' : ''}Ada hakim yang belum mengunci lembar:{' '}
                {judgeLock.groups
                  .map(
                    (g) =>
                      `${g.judgeName} (${g.items
                        .slice(0, 3)
                        .map((i) => `#${i.lotteryNumber} ${i.participantName}`)
                        .join(', ')}${g.items.length > 3 ? `, +${g.items.length - 3} lainnya` : ''})`
                  )
                  .join('; ')}
                .
              </p>
            )}
            {thinMargin && (
              <p>
                {hasUnlockedJudges ? '2. ' : ''}
                {thinMarginText}
              </p>
            )}
          </div>
        )}
        {combinedScoring && (
          <p className="text-xs font-semibold text-emerald-900">
            Nilai di bawah adalah Nilai Juara Gabungan: {combinedScoring.formula}.
          </p>
        )}
        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 space-y-1 text-[13px]">
          {(nextStage ? qualifiedParticipants : evaluatedParticipants).map((item, idx) => (
            <div
              key={`${item.participant.id}-${idx}`}
              className="flex justify-between py-1 border-b border-slate-100 last:border-0"
            >
              <span className="font-semibold text-slate-900">
                {idx + 1}. #{item.participation?.lotteryNumber || '-'} {item.participant.name}
                {!nextStage && idx < 3 ? ` (${idx === 0 ? 'Juara 1' : idx === 1 ? 'Juara 2' : 'Juara 3'})` : ''}
              </span>
              <span className="tabular-nums text-emerald-800 font-bold">
                {item.displayScore !== null ? item.displayScore.toFixed(2) : '—'}
              </span>
            </div>
          ))}
        </div>
        <label className="flex items-start gap-2 text-[13px] font-semibold text-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={reviewAcknowledged}
            onChange={(e) => setReviewAcknowledged(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-emerald-700"
            data-testid="ratification-review-ack"
          />
          <span>Saya sudah memeriksa peringkat di atas bersama dewan hakim.</span>
        </label>
        <p className="text-xs text-slate-500 leading-relaxed">
          {nextStage
            ? `Peserta yang lolos akan memasuki Babak ${nextStage.name} dengan paket maqra dan lembar penilaian baru. Rekam jejak babak sebelumnya tetap tersimpan rapi.`
            : 'Pengesahan ini bersifat final dan mengikat. Rekam jejak nilai, peringkat podium, dan riwayat seluruh babak akan dibekukan secara permanen.'}
        </p>
      </ConfirmDialog>

      {/* v1.4.0 Revisi Hasil Pengesahan */}
      {isRevisionOpen && currentStage && (() => {
        const outItem = revisionQualified.find((x) => x.participant.id === revisionOutId);
        const inItem = revisionNotQualified.find((x) => x.participant.id === revisionInId);
        const label = (x: (typeof evaluatedParticipants)[number]) =>
          `#${x.participation?.lotteryNumber || x.participant.lotteryNumber || '–'} ${x.participant.name} · peringkat ${x.rank}`;
        const finalizedLabel = currentStage.finalizedAt ? formatDateTimeWIB(currentStage.finalizedAt) : '-';
        const previewOk = Boolean(revisionPreview?.ok);
        const nextName = revisionPreview?.nextStageName || nextStage?.name || '';
        const canSave = previewOk && revisionReason.trim().length >= 10 && revisionAck && !revisionSaving;
        return (
          <Modal
            isOpen
            onClose={() => {
              if (!revisionSaving) setIsRevisionOpen(false);
            }}
            title="Revisi Hasil Pengesahan"
            subtitle={`${effectiveBranchName} · Babak ${currentStage.name}${finalizedLabel !== '-' ? ` (disahkan ${finalizedLabel})` : ''}`}
            isBusy={revisionSaving}
            size="md"
            footer={
              <>
                <Button variant="secondary" onClick={() => setIsRevisionOpen(false)} disabled={revisionSaving}>
                  Batal
                </Button>
                <Button variant="primary" onClick={handleApplyRevision} disabled={!canSave} loading={revisionSaving} data-testid="apply-result-revision">
                  Simpan Revisi
                </Button>
              </>
            }
          >
            <div className="space-y-4" data-testid="result-revision-modal">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Peserta keluar (gugur) <span className={ui.required}>*</span>
                  </span>
                  <select value={revisionOutId} onChange={(e) => setRevisionOutId(e.target.value)} className={ui.input} data-testid="revision-out">
                    {revisionQualified.map((x) => (
                      <option key={x.participant.id} value={x.participant.id}>
                        {label(x)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Peserta masuk (lolos) <span className={ui.required}>*</span>
                  </span>
                  <select value={revisionInId} onChange={(e) => setRevisionInId(e.target.value)} className={ui.input} data-testid="revision-in">
                    {revisionNotQualified.map((x) => (
                      <option key={x.participant.id} value={x.participant.id}>
                        {label(x)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {revisionPreview === null ? (
                <p className="text-xs text-slate-500">Memeriksa…</p>
              ) : previewOk ? (
                <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700" data-testid="result-revision-preview">
                  <p className="font-bold text-slate-900">Yang akan berubah</p>
                  <ul className="list-disc pl-4 mt-1 space-y-0.5">
                    <li>
                      {outItem?.participant.name} menjadi <b>Tidak lolos</b>; {inItem?.participant.name} menjadi <b>Lolos</b>.
                    </li>
                    <li>
                      Di Babak {nextName}, {inItem?.participant.name} mengambil{' '}
                      {revisionPreview.nextLotteryNumber ? (
                        <>
                          nomor undian <b>{revisionPreview.nextLotteryNumber}</b> dan{' '}
                        </>
                      ) : null}
                      <b>{revisionPreview.nextMaqraCount ?? 0} maqra</b> yang sudah ditetapkan untuk {outItem?.participant.name}.
                    </li>
                    <li>Hasil pengesahan lama tetap tersimpan di riwayat.</li>
                  </ul>
                </div>
              ) : (
                <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900" role="alert">
                  {revisionPreview.message}
                </div>
              )}

              <label className="block">
                <span className={ui.label}>
                  Alasan revisi <span className={ui.required}>*</span>
                </span>
                <textarea
                  rows={3}
                  value={revisionReason}
                  onChange={(e) => setRevisionReason(e.target.value)}
                  className={ui.textarea}
                  placeholder="Mis. kelalaian admin saat pengesahan"
                  data-testid="revision-reason"
                />
                <span className="block text-xs text-slate-500 mt-1">Tercatat di Log Aktivitas.</span>
              </label>

              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                Revisi ditolak bila peserta keluar sudah mulai dinilai di Babak {nextName}.
              </div>

              <label className="flex items-start gap-2 text-[13px] font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={revisionAck}
                  onChange={(e) => setRevisionAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-700"
                  data-testid="revision-ack"
                />
                <span>Saya sudah memeriksa perubahan ini bersama dewan hakim.</span>
              </label>

              {revisionError && (
                <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert">
                  {revisionError}
                </div>
              )}
            </div>
          </Modal>
        );
      })()}
    </div>
  );
};
