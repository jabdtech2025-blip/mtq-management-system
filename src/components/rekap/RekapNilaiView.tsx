import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Download,
  Search,
  AlertCircle,
  Eye,
  X,
  Lock,
  Layers,
  CheckCircle2,
  Clock,
  RefreshCw,
  PenLine
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { buildStageOrderLookup, sortParticipantsForDisplay, applyStageLotteryNumbers } from '../../utils/participantSort';
import { buildViewFilterKey, readViewFilters, writeViewFilters } from '../../utils/viewFilterStorage';
import { Participant, JudgeAssessment, AssignedMaqraItem } from '../../types/mtq';
import { aggregateParticipantScores, getActiveRubricFields } from '../../services/scoringEngine';
import { resolveRequiredJudgeIdsForStage } from '../../services/completion';
import { resolveRekapJudgeColumns } from '../../utils/judgeAssignmentLabels';
import { StatusPill, progressTone } from '../ui/StatusPill';
import { ui } from '../ui/formStyles';
import { PageHeader } from '../ui';
import { AppModal } from '../common/AppModal';
import { enrichMaqra, maqraShortLabel, maqraPageLabel } from '../../utils/maqraLabel';

const ALLOWED_REKAP_STATUSES = [
  'Semua Status',
  'Belum Dimulai',
  'Berlangsung',
  'Menunggu Hakim Lain',
  'Lengkap'
] as const;

const DEFAULT_REKAP_FILTERS = {
  selectedStage: 'Semua Babak',
  selectedBranch: 'Semua Cabang',
  selectedKafilah: 'Semua Grup',
  selectedStatus: 'Semua Status'
};

/**
 * Potongan satu kategori kesalahan. Lembar dari database hanya menyimpan jumlah kejadian (errorCounts),
 * jadi bila rincian potongan kosong dihitung ulang dari besaran potongan kategori (dengan batas maksimumnya).
 * null = besaran tidak diketahui.
 */
function categoryDeduction(
  stored: number | undefined,
  count: number,
  category?: { defaultDeduction?: number; maxDeduction?: number }
): number | null {
  if (typeof stored === 'number' && stored > 0) return stored;
  const unit = Number(category?.defaultDeduction);
  if (!category || !Number.isFinite(unit) || unit <= 0) return typeof stored === 'number' ? stored : null;
  let value = Math.round((count * unit + Number.EPSILON) * 100) / 100;
  if (category.maxDeduction !== undefined && category.maxDeduction >= 0) value = Math.min(value, category.maxDeduction);
  return value;
}

export const RekapNilaiView: React.FC = () => {
  const {
    currentTenant,
    participants: rawParticipants,
    stageParticipations,
    assessments,
    users,
    stages,
    judgeAssignments,
    kafilahs,
    errorCategories,
    currentUser,
    reopenAssessment,
    getJudgeAssessment: getJudgeAssessmentFromContext,
    getParticipantProgress,
    getParticipantStageQuestions,
    setSelectedParticipantId,
    setCurrentView,
    getActiveRubricForBranch,
    getFieldCoverageForStage,
    getStageParticipation,
    rubricVersions,
    questions: bankQuestions
  } = useMtq();
  const maqraLabel = (q: AssignedMaqraItem) => maqraShortLabel(enrichMaqra(q, bankQuestions));
  // Nomor undian yang tampil = hasil undian babak (bila sudah diundi)
  const participants = useMemo(
    () => applyStageLotteryNumbers(rawParticipants, stageParticipations),
    [rawParticipants, stageParticipations]
  );

  /**
   * Nilai peserta dihitung sama dengan Hasil & Kelulusan dan server (compute_stage_rankings):
   * nilai tiap bidang dirata-rata dari hakim pemegang bidang itu, lalu dijumlah. Dipakai saat
   * hakim memegang bidang berbeda (mis. Tajwid vs Itqon) atau dewan hakim dibagi beberapa tim.
   * value = nilai final bila lengkap, selain itu nilai sementara.
   */
  const computeParticipantScore = (
    p: Participant,
    questions: AssignedMaqraItem[]
  ): { value: number | null; isFinal: boolean; inProgress: boolean } => {
    const sp = getStageParticipation(p.id, p.stageName);
    const requiredJudgeIds = resolveRequiredJudgeIdsForStage({
      tenantId: currentTenant.id,
      stageId: sp?.stageId || p.stageId,
      stageName: p.stageName,
      branchId: p.branchId,
      branchName: p.branchName,
      judgeAssignments
    });
    const coverage = getFieldCoverageForStage({
      stageId: sp?.stageId || p.stageId,
      stageName: p.stageName,
      branchId: p.branchId,
      branchName: p.branchName,
      requiredJudgeIds
    });
    const rubric = getActiveRubricForBranch(p.branchName, p.branchId);
    const fieldScope =
      coverage && rubric
        ? {
            judgeFieldScope: coverage.judgeFieldScope,
            rubricFields: getActiveRubricFields(rubric).map((f) => ({ name: f.name, maxScore: f.maxScore, weight: f.weight })),
            startingScore: rubric.startingScore ?? 100
          }
        : undefined;
    const tenantAssessments = assessments.filter((a) => a.tenantId === currentTenant.id && a.participantId === p.id);
    const agg = aggregateParticipantScores(
      p.id,
      p.stageName,
      questions,
      requiredJudgeIds,
      tenantAssessments,
      sp?.stageId || p.stageId,
      sp?.id,
      fieldScope
    );
    return {
      value: agg.isFullyFinalized ? agg.averageFinalScore : agg.provisionalScore,
      isFinal: agg.isFullyFinalized,
      inProgress: tenantAssessments.some(
        (a) => a.status === 'in_progress' && questions.some((q) => q.questionId === a.questionId)
      )
    };
  };

  // Data rekap diperbarui otomatis lewat realtime Supabase (lihat MtqContext): setiap lembar nilai yang berubah
  // langsung diterapkan per baris. Tidak ada lagi polling 3 detik yang memuat ulang seluruh data.

  const filterKey = buildViewFilterKey('rekap_nilai', currentTenant.id, currentUser.id);
  const loadedFilterKeyRef = useRef(filterKey);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStage, setSelectedStage] = useState<string>(
    () => readViewFilters(filterKey, DEFAULT_REKAP_FILTERS).selectedStage || 'Semua Babak'
  );
  const [selectedBranch, setSelectedBranch] = useState<string>(
    () => readViewFilters(filterKey, DEFAULT_REKAP_FILTERS).selectedBranch || 'Semua Cabang'
  );
  const [selectedKafilah, setSelectedKafilah] = useState<string>(
    () => readViewFilters(filterKey, DEFAULT_REKAP_FILTERS).selectedKafilah || 'Semua Grup'
  );
  const [selectedStatus, setSelectedStatus] = useState<string>(() => {
    const saved = readViewFilters(filterKey, DEFAULT_REKAP_FILTERS).selectedStatus;
    return (ALLOWED_REKAP_STATUSES as readonly string[]).includes(saved) ? saved : 'Semua Status';
  });
  const [inspectedParticipant, setInspectedParticipant] = useState<Participant | null>(null);
  const [modalSelectedQuestionId, setModalSelectedQuestionId] = useState<string>('');
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const [headerBlockWidth, setHeaderBlockWidth] = useState<number | null>(null);

  // Ukur lebar area <main> agar judul, tombol Ekspor CSV, dan bilah filter tetap sejajar layar
  // saat tabel lebar digulir horizontal, sementara scroll vertikal menyatu penuh di <main>
  useEffect(() => {
    const mainEl = pageContainerRef.current?.closest('main') as HTMLElement | null;
    if (!mainEl) return;

    const updateWidth = () => {
      const w = mainEl.clientWidth;
      if (w > 0) {
        const horizontalPad = window.innerWidth >= 640 ? 64 : 32;
        setHeaderBlockWidth(Math.min(1280, Math.max(280, w - horizontalPad)));
      }
    };

    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(mainEl);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  useEffect(() => {
    if (loadedFilterKeyRef.current !== filterKey) {
      loadedFilterKeyRef.current = filterKey;
      const saved = readViewFilters(filterKey, DEFAULT_REKAP_FILTERS);
      setSelectedStage(saved.selectedStage || 'Semua Babak');
      setSelectedBranch(saved.selectedBranch || 'Semua Cabang');
      setSelectedKafilah(saved.selectedKafilah || 'Semua Grup');
      setSelectedStatus(
        (ALLOWED_REKAP_STATUSES as readonly string[]).includes(saved.selectedStatus)
          ? saved.selectedStatus
          : 'Semua Status'
      );
      return;
    }

    writeViewFilters(filterKey, {
      selectedStage,
      selectedBranch,
      selectedKafilah,
      selectedStatus
    });
  }, [filterKey, selectedStage, selectedBranch, selectedKafilah, selectedStatus]);

  // Reopen Assessment Modal State (Audit Correction Policy)
  const [reopenTarget, setReopenTarget] = useState<{
    participantId: string;
    judgeId: string;
    judgeName: string;
    stageName: string;
    questionId?: string;
  } | null>(null);
  const [reopenReason, setReopenReason] = useState<string>('');
  const [reopenAlert, setReopenAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleConfirmReopen = async () => {
    if (!reopenTarget || !reopenReason.trim()) return;
    const res = await reopenAssessment(
      reopenTarget.participantId,
      reopenTarget.judgeId,
      reopenReason.trim(),
      reopenTarget.stageName,
      reopenTarget.questionId
    );
    if (res.success) {
      setReopenAlert({ type: 'success', message: res.message });
      setReopenTarget(null);
      setReopenReason('');
    } else {
      setReopenAlert({ type: 'error', message: res.message });
    }
  };

  // Available stages from configured stages
  const stageOptions = useMemo(() => {
    const list = stages.map((s) => s.name);
    return ['Semua Babak', ...Array.from(new Set(list))];
  }, [stages]);

  // Cabang lomba yang benar-benar punya peserta pada tenant ini
  const branchOptions = useMemo(() => {
    const list = participants
      .filter((p) => p.tenantId === currentTenant.id)
      .map((p) => p.branchName)
      .filter(Boolean);
    return ['Semua Cabang', ...Array.from(new Set(list)).sort((a, b) => a.localeCompare(b, 'id'))];
  }, [participants, currentTenant.id]);

  // Available kafilahs from active records
  const kafilahOptions = useMemo(() => {
    const list = kafilahs.map((k) => k.name);
    return ['Semua Grup', ...Array.from(new Set(list))];
  }, [kafilahs]);

  // Reset nilai tersimpan jika opsi sudah tidak tersedia (hanya setelah daftar opsi termuat)
  useEffect(() => {
    if (selectedStage !== 'Semua Babak' && stageOptions.length > 1 && !stageOptions.includes(selectedStage)) {
      setSelectedStage('Semua Babak');
    }
  }, [selectedStage, stageOptions]);

  useEffect(() => {
    if (selectedBranch !== 'Semua Cabang' && branchOptions.length > 1 && !branchOptions.includes(selectedBranch)) {
      setSelectedBranch('Semua Cabang');
    }
  }, [selectedBranch, branchOptions]);

  useEffect(() => {
    if (selectedKafilah !== 'Semua Grup' && kafilahOptions.length > 1 && !kafilahOptions.includes(selectedKafilah)) {
      setSelectedKafilah('Semua Grup');
    }
  }, [selectedKafilah, kafilahOptions]);

  // Kolom hakim: HANYA dari penugasan hakim aktif sesuai filter babak & cabang.
  // Hakim yang penugasannya dicabut tetap tampil (ditandai) bila sudah sempat menilai peserta dalam cakupan ini.
  const rubricFieldNameById = useMemo(() => {
    const map = new Map<string, string>();
    rubricVersions.forEach((rv) => rv.fields.forEach((f) => {
      if (f.id && f.name) map.set(f.id, f.name);
    }));
    return map;
  }, [rubricVersions]);

  const activeJudges = useMemo(
    () =>
      resolveRekapJudgeColumns({
        tenantId: currentTenant.id,
        selectedStage,
        selectedBranch,
        assignments: judgeAssignments,
        assessments,
        participants,
        users,
        rubricFieldNameById
      }),
    [currentTenant.id, selectedStage, selectedBranch, judgeAssignments, assessments, participants, users, rubricFieldNameById]
  );

  const openJudgeAssignmentPage = () => {
    try {
      sessionStorage.setItem('mtq_master_tab', 'hakim');
    } catch {
      /* penyimpanan tidak tersedia: tetap buka Master Data */
    }
    setCurrentView('master_data');
  };

  // Filter participants
  // Urut cabang, babak, lalu nomor undian (urutan tampil); dipakai juga untuk ekspor CSV
  const stageOrder = useMemo(() => buildStageOrderLookup(stages), [stages]);
  const filteredParticipants = useMemo(() => {
    return sortParticipantsForDisplay(participants, { stageOrder }).filter((p) => {
      const matchesSearch =
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.participantId.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.lotteryNumber.includes(searchQuery) ||
        p.kafilahName.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStage = selectedStage === 'Semua Babak' || p.stageName === selectedStage;
      const matchesBranch = selectedBranch === 'Semua Cabang' || p.branchName === selectedBranch;
      const matchesKafilah = selectedKafilah === 'Semua Grup' || p.kafilahName === selectedKafilah;

      const progress = getParticipantProgress(p.id, p.stageName);
      const matchesStatus =
        selectedStatus === 'Semua Status' ||
        progress === selectedStatus ||
        p.status === selectedStatus;

      return matchesSearch && matchesStage && matchesBranch && matchesKafilah && matchesStatus;
    });
  }, [participants, stageOrder, searchQuery, selectedStage, selectedBranch, selectedKafilah, selectedStatus, getParticipantProgress, assessments]);

  const getJudgeAssessment = (
    participantId: string,
    judgeId: string,
    stageName?: string,
    questionId?: string
  ) => {
    return getJudgeAssessmentFromContext(participantId, judgeId, stageName, questionId);
  };

  // Export CSV dynamically including all assigned maqras per participant
  const handleExportCSV = () => {
    const headers = [
      'No Undian',
      'ID Peserta',
      'Nama Peserta',
      'Grup',
      'Babak',
      'Kode Maqra',
      'Judul Maqra',
      ...activeJudges.map((j) => `Pengurangan ${j.name} (${j.field})${j.isUnassigned ? ' [tidak lagi ditugaskan]' : ''}`),
      ...activeJudges.map((j) => `Nilai ${j.name} (${j.field})${j.isUnassigned ? ' [tidak lagi ditugaskan]' : ''}`),
      'Rata-rata Maqra',
      'Status Maqra',
      'Rata-rata Keseluruhan',
      'Status Kelengkapan'
    ];

    const rows: string[] = [];

    filteredParticipants.forEach((p) => {
      const stageQuestions = getParticipantStageQuestions(p.id, p.stageName);
      const overallProgress = getParticipantProgress(p.id, p.stageName);

      // Compute participant overall average across all maqras
      let allScoresSum = 0;
      let allScoresCount = 0;
      let allUnitsFinalized = true;

      stageQuestions.forEach((q) => {
        activeJudges.forEach((j) => {
          const asm = getJudgeAssessment(p.id, j.id, p.stageName, q.questionId);
          if (asm && asm.status === 'finalized') {
            allScoresSum += asm.finalScore;
            allScoresCount++;
          } else {
            allUnitsFinalized = false;
            if (asm) {
              allScoresSum += asm.finalScore;
              allScoresCount++;
            }
          }
        });
      });

      const overallScore = computeParticipantScore(p, stageQuestions);
      const participantOverallAvg =
        overallScore.value !== null
          ? `${overallScore.value.toFixed(2)}${!overallScore.isFinal ? ' (Sementara)' : ''}`
          : '-';
      void allScoresSum;
      void allScoresCount;
      void allUnitsFinalized;

      if (stageQuestions.length === 0) {
        rows.push([
          `"${p.lotteryNumber}"`,
          `"${p.participantId}"`,
          `"${p.name.replace(/"/g, '""')}"`,
          `"${p.kafilahName.replace(/"/g, '""')}"`,
          `"${p.stageName}"`,
          `"-"`,
          `"Maqra Belum Ditetapkan"`,
          ...activeJudges.map(() => `"-"`),
          ...activeJudges.map(() => `"-"`),
          `"-"`,
          `"Belum Ditetapkan"`,
          `"-"`,
          `"${overallProgress}"`
        ].join(','));
      } else {
        stageQuestions.forEach((q) => {
          const judgeAssessments = activeJudges.map((j) =>
            getJudgeAssessment(p.id, j.id, p.stageName, q.questionId)
          );
          const deductions = judgeAssessments.map((a) => (a ? `-${a.totalDeductions.toFixed(2)}` : `"-"`));
          const scores = judgeAssessments.map((a) => (a ? `"${a.finalScore.toFixed(2)}"` : `"-"`));
          const validScores = judgeAssessments
            .map((a) => (a ? a.finalScore : null))
            .filter((s): s is number => s !== null);

          const maqraScore = computeParticipantScore(p, [q]);
          const isMaqraFinalized = maqraScore.isFinal;
          void validScores;

          const maqraAvg =
            maqraScore.value !== null
              ? `${maqraScore.value.toFixed(2)}${!isMaqraFinalized ? ' (Sementara)' : ''}`
              : '-';

          const maqraStatus = isMaqraFinalized
            ? 'Selesai'
            : judgeAssessments.some((a) => a?.status === 'in_progress')
            ? 'Berlangsung'
            : 'Menunggu';

          rows.push([
            `"${p.lotteryNumber}"`,
            `"${p.participantId}"`,
            `"${p.name.replace(/"/g, '""')}"`,
            `"${p.kafilahName.replace(/"/g, '""')}"`,
            `"${p.stageName}"`,
            `"${q.code}"`,
            `"${q.title.replace(/"/g, '""')}"`,
            ...deductions,
            ...scores,
            `"${maqraAvg}"`,
            `"${maqraStatus}"`,
            `"${participantOverallAvg}"`,
            `"${overallProgress}"`
          ].join(','));
        });
      }
    });

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `rekap_mtq_${currentTenant.code}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      ref={pageContainerRef}
      className="px-4 pt-4 pb-8 sm:px-8 sm:pt-6 sm:pb-8 w-fit min-w-full"
    >
      <div
        className="mx-auto w-fit"
        style={headerBlockWidth ? { minWidth: `${headerBlockWidth}px` } : undefined}
      >
        {/* Blok Judul, Ekspor CSV, dan Filter: tergulir ke atas saat scroll vertikal, stabil saat scroll horizontal */}
        <div
          className="sticky left-4 sm:left-8 space-y-5 mb-5"
          style={headerBlockWidth ? { width: `${headerBlockWidth}px` } : undefined}
        >
          <PageHeader
            title="Rekap Nilai Real-Time"
            description={
              <>
                {currentTenant.eventName} · {selectedStage === 'Semua Babak' ? 'Seluruh Babak' : `Babak ${selectedStage}`}
                {selectedBranch !== 'Semua Cabang' ? ` · ${selectedBranch}` : ''}
              </>
            }
            actions={
              <button
                onClick={handleExportCSV}
                className={ui.btnPrimary}
              >
                <Download className="w-4 h-4" />
                <span>Ekspor CSV</span>
              </button>
            }
          />

      {/* Filter and Search Bar */}
      <div className="bg-white p-3.5 sm:p-4 rounded-lg border border-slate-200 shadow-sm flex flex-wrap items-center gap-2.5">
        <div className="relative flex-[2] min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nomor undian, nama peserta, atau grup..."
            className="w-full h-10 pl-9 pr-4 text-xs border border-slate-200 hover:border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 text-slate-800 placeholder-slate-400 bg-white transition-all"
          />
        </div>

        <select
          value={selectedStage}
          onChange={(e) => setSelectedStage(e.target.value)}
          className="flex-1 min-w-[140px] h-10 px-3 border border-slate-200 hover:border-slate-300 rounded-lg text-xs outline-none bg-white font-medium text-slate-700 cursor-pointer focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
        >
          {stageOptions.map((stg) => (
            <option key={stg} value={stg}>
              {stg === 'Semua Babak' ? 'Semua Babak' : `Babak ${stg}`}
            </option>
          ))}
        </select>

        <select
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
          aria-label="Saring cabang lomba"
          className="flex-1 min-w-[150px] h-10 px-3 border border-slate-200 hover:border-slate-300 rounded-lg text-xs outline-none bg-white font-medium text-slate-700 cursor-pointer focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
        >
          {branchOptions.map((br) => (
            <option key={br} value={br}>
              {br}
            </option>
          ))}
        </select>

        <select
          value={selectedKafilah}
          onChange={(e) => setSelectedKafilah(e.target.value)}
          className="flex-1 min-w-[160px] h-10 px-3 border border-slate-200 hover:border-slate-300 rounded-lg text-xs outline-none bg-white font-medium text-slate-700 cursor-pointer focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
        >
          {kafilahOptions.map((kaf) => (
            <option key={kaf} value={kaf}>
              {kaf}
            </option>
          ))}
        </select>

        <select
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
          className="flex-1 min-w-[150px] h-10 px-3 border border-slate-200 hover:border-slate-300 rounded-lg text-xs outline-none bg-white font-medium text-slate-700 cursor-pointer focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
        >
          <option value="Semua Status">Semua Status</option>
          <option value="Belum Dimulai">Belum Dimulai</option>
          <option value="Berlangsung">Berlangsung</option>
          <option value="Menunggu Hakim Lain">Menunggu Hakim Lain</option>
          <option value="Lengkap">Lengkap (Final)</option>
        </select>

        {(searchQuery.trim() ||
          selectedStage !== 'Semua Babak' ||
          selectedBranch !== 'Semua Cabang' ||
          selectedKafilah !== 'Semua Grup' ||
          selectedStatus !== 'Semua Status') && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedStage('Semua Babak');
              setSelectedBranch('Semua Cabang');
              setSelectedKafilah('Semua Grup');
              setSelectedStatus('Semua Status');
            }}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 h-10 cursor-pointer transition-colors"
          >
            Reset
          </button>
        )}
      </div>

        </div>

        {activeJudges.length === 0 && (
          <div
            className="sticky left-4 sm:left-8 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
            style={headerBlockWidth ? { width: `${headerBlockWidth}px` } : undefined}
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <p>
                Belum ada hakim yang ditugaskan
                {selectedStage !== 'Semua Babak' ? ` pada babak ${selectedStage}` : ''}
                {selectedBranch !== 'Semua Cabang' ? ` di cabang ${selectedBranch}` : ''}. Kolom nilai hakim akan
                muncul setelah hakim ditugaskan.
              </p>
            </div>
            <button
              type="button"
              onClick={openJudgeAssignmentPage}
              className="self-start sm:self-auto shrink-0 rounded-md bg-white border border-amber-300 px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              Buka Penugasan Hakim
            </button>
          </div>
        )}

        {/* Tabel rekap: kolom per hakim (potongan & nilai), angka rata kanan, status satu baris */}
        {(() => {
          const tableMinWidth = 56 + 210 + 172 + activeJudges.length * 172 + 96 + 140 + 44;
          return (
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
          <table
            className="w-full table-fixed text-left border-separate border-spacing-0 text-[13px]"
            style={{ minWidth: `${tableMinWidth}px` }}
          >
            <colgroup>
              <col className="w-[56px]" />
              <col className="w-[210px]" />
              <col className="w-[172px]" />
              {activeJudges.map((j, jIdx) => (
                <React.Fragment key={`col-${j.id}-${jIdx}`}>
                  <col className="w-[92px]" />
                  <col className="w-[80px]" />
                </React.Fragment>
              ))}
              <col className="w-[96px]" />
              <col className="w-[140px]" />
              <col className="w-[44px]" />
            </colgroup>
            <thead className="sticky top-0 z-30 bg-slate-50">
              <tr className="text-[11px] font-bold uppercase tracking-[0.05em] text-slate-500">
                <th
                  rowSpan={2}
                  className="sticky left-0 z-40 bg-slate-50 px-3 py-2.5 w-[56px] min-w-[56px] max-w-[56px] align-bottom border-b border-slate-200 rounded-tl-lg"
                >
                  No.
                </th>
                <th
                  rowSpan={2}
                  className="sticky left-[56px] z-40 bg-slate-50 px-3 py-2.5 w-[210px] min-w-[210px] max-w-[210px] align-bottom border-b border-slate-200 sticky-col-divider"
                >
                  Peserta
                </th>
                <th rowSpan={2} className="px-3 py-2.5 align-bottom border-b border-slate-200 whitespace-nowrap">
                  Maqra
                </th>
                {activeJudges.map((j, jIdx) => (
                  <th
                    key={`${j.id}-${jIdx}`}
                    colSpan={2}
                    className="px-2.5 pt-2.5 pb-1.5 border-b border-l border-slate-200 text-center align-bottom normal-case tracking-normal"
                  >
                    <span
                      className="block text-[12px] font-bold text-slate-800 leading-snug line-clamp-2 break-words"
                      title={j.name}
                    >
                      {j.name.split(',')[0]}
                    </span>
                    <span
                      className="block text-[11px] font-semibold text-slate-500 truncate mt-0.5"
                      title={j.field}
                    >
                      {j.field}
                    </span>
                    {j.isUnassigned && (
                      <span
                        className="block mt-0.5 text-[10.5px] font-semibold text-amber-700 truncate"
                        title="Penugasan hakim ini sudah dicabut, tetapi ia sudah memberi penilaian. Nilainya tetap ditampilkan."
                      >
                        Tidak lagi ditugaskan
                      </span>
                    )}
                  </th>
                ))}
                <th colSpan={2} className="px-3 pt-2.5 pb-1.5 border-b border-l border-slate-200 text-center align-bottom normal-case tracking-normal text-[12px] text-slate-800">
                  Hasil
                </th>
                <th rowSpan={2} className="px-2 py-2.5 w-[44px] align-bottom border-b border-slate-200 rounded-tr-lg">
                  <span className="sr-only">Rincian</span>
                </th>
              </tr>
              <tr className="text-[11px] font-bold uppercase tracking-[0.05em] text-slate-500">
                {activeJudges.map((j, jIdx) => (
                  <React.Fragment key={`${j.id}-${jIdx}`}>
                    <th className="px-2.5 py-2 text-right border-b border-l border-slate-200 whitespace-nowrap">Potongan</th>
                    <th className="px-2.5 py-2 text-right border-b border-slate-200 whitespace-nowrap">Nilai</th>
                  </React.Fragment>
                ))}
                <th className="px-2.5 py-2 text-right border-b border-l border-slate-200 whitespace-nowrap">Nilai akhir</th>
                <th className="px-3 py-2 border-b border-slate-200 whitespace-nowrap">Status</th>
              </tr>
            </thead>

            <tbody>
              {filteredParticipants.length === 0 ? (
                <tr>
                  <td colSpan={6 + activeJudges.length * 2} className="p-10 text-center text-slate-400">
                    Tidak ada data peserta yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                filteredParticipants.map((p, pIdx) => {
                  const stageQuestions = getParticipantStageQuestions(p.id, p.stageName);
                  const rawProgress = getParticipantProgress(p.id, p.stageName);

                  let totalScoreCount = 0;
                  let finalizedScoreCount = 0;
                  let allFinalized = stageQuestions.length > 0 && activeJudges.length > 0;
                  stageQuestions.forEach((q) => {
                    activeJudges.forEach((j) => {
                      const asm = getJudgeAssessment(p.id, j.id, p.stageName, q.questionId);
                      if (asm && asm.status === 'finalized') {
                        totalScoreCount++;
                        finalizedScoreCount++;
                      } else {
                        allFinalized = false;
                        if (asm) totalScoreCount++;
                      }
                    });
                  });

                  const overallProgress =
                    stageQuestions.length === 0
                      ? 'Maqra Belum Ditetapkan'
                      : allFinalized || rawProgress === 'Lengkap'
                      ? 'Lengkap' // kelengkapan per bidang (mis. dua tim juri): tidak harus semua kolom hakim terisi
                      : rawProgress !== 'Belum Dimulai'
                      ? rawProgress
                      : finalizedScoreCount > 0
                      ? 'Menunggu Hakim Lain'
                      : totalScoreCount > 0
                      ? 'Berlangsung'
                      : rawProgress;

                  const overallScore = computeParticipantScore(p, stageQuestions);
                  const openDetail = (questionId: string) => {
                    setModalSelectedQuestionId(questionId);
                    setInspectedParticipant(p);
                  };

                  const identityCells = (rowSpan: number, first: boolean) =>
                    first ? (
                      <>
                        <td
                          rowSpan={rowSpan}
                          className="sticky left-0 z-10 bg-white group-hover:bg-slate-50 px-3 py-3 w-[56px] min-w-[56px] max-w-[56px] align-top border-b border-slate-100"
                        >
                          <span className="font-mono font-bold text-[15px] text-emerald-800 tabular-nums whitespace-nowrap">{p.lotteryNumber || '–'}</span>
                        </td>
                        <td
                          rowSpan={rowSpan}
                          className="sticky left-[56px] z-10 bg-white group-hover:bg-slate-50 px-3 py-3 w-[210px] min-w-[210px] max-w-[210px] align-top border-b border-slate-100 sticky-col-divider"
                        >
                          <p className="font-semibold text-slate-900 truncate" title={p.name}>{p.name}</p>
                          <p className="text-xs text-slate-500 mt-0.5 truncate" title={`${p.participantId} · ${p.kafilahName}`}>
                            {p.participantId} · {p.kafilahName}
                          </p>
                        </td>
                      </>
                    ) : null;

                  const maqraCell = (raw: AssignedMaqraItem) => {
                    const q = enrichMaqra(raw, bankQuestions);
                    return (
                      <td className="px-3 py-3 border-b border-slate-100 align-top">
                        <span className="block font-semibold text-slate-900 leading-snug truncate" title={maqraShortLabel(q)}>{maqraShortLabel(q)}</span>
                        {q.code && <span className="block mt-1 font-mono text-[11px] font-bold text-emerald-700 whitespace-nowrap">{q.code}</span>}
                      </td>
                    );
                  };

                  const judgeCells = (q: AssignedMaqraItem) =>
                    activeJudges.map((j, jIdx) => {
                      const asm = getJudgeAssessment(p.id, j.id, p.stageName, q.questionId);
                      return (
                        <React.Fragment key={`${j.id}-${jIdx}`}>
                          <td className={`px-2.5 py-3 text-right tabular-nums border-b border-l border-slate-100 align-top whitespace-nowrap ${asm && asm.totalDeductions > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                            {asm ? (asm.totalDeductions > 0 ? `−${asm.totalDeductions.toFixed(2)}` : '0.00') : <span className="text-slate-300">—</span>}
                          </td>
                          <td className="px-2.5 py-3 text-right tabular-nums font-bold text-slate-900 border-b border-slate-100 align-top whitespace-nowrap">
                            {asm ? (
                              <span className={asm.status === 'finalized' ? '' : 'text-slate-500'} title={asm.status === 'finalized' ? 'Terkunci' : 'Belum dikunci'}>
                                {asm.finalScore.toFixed(2)}
                              </span>
                            ) : (
                              <span className="text-slate-300 font-normal">—</span>
                            )}
                          </td>
                        </React.Fragment>
                      );
                    });

                  const scoreCell = (score: { value: number | null; isFinal: boolean }, hasAny: boolean, big: boolean) => (
                    <td className="px-3 py-3 text-right tabular-nums border-b border-l border-slate-100 align-top whitespace-nowrap">
                      {hasAny && score.value !== null ? (
                        <>
                          <span className={`font-extrabold text-emerald-800 ${big ? 'text-base' : 'text-sm'}`}>{score.value.toFixed(2)}</span>
                          {!score.isFinal && <span className="block text-[11px] text-amber-700 font-semibold">Sementara</span>}
                        </>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  );

                  const detailButton = (questionId: string, title: string) => (
                    <td className="px-2 py-3 text-center border-b border-slate-100 align-top">
                      <button
                        type="button"
                        onClick={() => openDetail(questionId)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-800 hover:bg-slate-100 transition-colors cursor-pointer inline-flex"
                        title={title}
                        aria-label={title}
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  );

                  if (stageQuestions.length === 0) {
                    return (
                      <tr key={`${p.id}-${pIdx}`} className="group hover:bg-slate-50/70 transition-colors">
                        {identityCells(1, true)}
                        <td className="px-3 py-3 border-b border-slate-100 align-top">
                          <span className="text-slate-400 whitespace-nowrap">Belum ditetapkan</span>
                        </td>
                        {activeJudges.map((j, jIdx) => (
                          <React.Fragment key={`${j.id}-${jIdx}`}>
                            <td className="px-3 py-3 text-right text-slate-300 border-b border-l border-slate-100">—</td>
                            <td className="px-3 py-3 text-right text-slate-300 border-b border-slate-100">—</td>
                          </React.Fragment>
                        ))}
                        <td className="px-3 py-3 text-right text-slate-300 border-b border-l border-slate-100">—</td>
                        <td className="px-3 py-3 border-b border-slate-100">
                          <StatusPill tone="amber">Maqra belum ditetapkan</StatusPill>
                        </td>
                        <td className="border-b border-slate-100" />
                      </tr>
                    );
                  }

                  if (stageQuestions.length === 1) {
                    const q = stageQuestions[0];
                    const hasAny = activeJudges.some((j) => getJudgeAssessment(p.id, j.id, p.stageName, q.questionId));
                    return (
                      <tr key={`${p.id}-${pIdx}`} className="group hover:bg-slate-50/70 transition-colors">
                        {identityCells(1, true)}
                        {maqraCell(q)}
                        {judgeCells(q)}
                        {scoreCell(overallScore, hasAny, true)}
                        <td className="px-3 py-3 border-b border-slate-100 align-top">
                          <StatusPill tone={progressTone(overallProgress)}>{overallProgress}</StatusPill>
                        </td>
                        {detailButton(q.questionId, 'Lihat rincian penilaian')}
                      </tr>
                    );
                  }

                  // Beberapa maqra: satu baris per maqra + baris akumulasi peserta
                  return (
                    <React.Fragment key={`${p.id}-${pIdx}`}>
                      {stageQuestions.map((q, qIdx) => {
                        const judgeAsms = activeJudges.map((j) => getJudgeAssessment(p.id, j.id, p.stageName, q.questionId));
                        const maqraScore = computeParticipantScore(p, [q]);
                        const maqraStatus = maqraScore.isFinal
                          ? 'Selesai'
                          : judgeAsms.some((a) => a?.status === 'in_progress')
                          ? 'Berlangsung'
                          : 'Menunggu';
                        return (
                          <tr key={`${p.id}-${q.id || q.questionId}-${qIdx}`} className="group hover:bg-slate-50/70 transition-colors">
                            {identityCells(stageQuestions.length + 1, qIdx === 0)}
                            {maqraCell(q)}
                            {judgeCells(q)}
                            {scoreCell(maqraScore, judgeAsms.some(Boolean), false)}
                            <td className="px-3 py-3 border-b border-slate-100 align-top">
                              {maqraStatus === 'Selesai' ? (
                                <span className="text-slate-400">-</span>
                              ) : (
                                <StatusPill tone={progressTone(maqraStatus)}>{maqraStatus}</StatusPill>
                              )}
                            </td>
                            {detailButton(q.questionId, `Rincian maqra ${qIdx + 1}`)}
                          </tr>
                        );
                      })}
                      <tr className="bg-emerald-50/50">
                        <td className="px-3 py-2.5 border-b-2 border-slate-200 text-xs font-bold uppercase tracking-[0.05em] text-emerald-900 whitespace-nowrap">
                          Akumulasi {stageQuestions.length} maqra
                        </td>
                        {activeJudges.map((j, jIdx) => {
                          const judgeScores = stageQuestions
                            .map((q) => getJudgeAssessment(p.id, j.id, p.stageName, q.questionId))
                            .map((a) => (a ? a.finalScore : null))
                            .filter((v): v is number => v !== null);
                          const jAvg = judgeScores.length > 0 ? judgeScores.reduce((x, y) => x + y, 0) / judgeScores.length : null;
                          return (
                            <React.Fragment key={`${j.id}-${jIdx}`}>
                              <td className="px-2.5 py-2.5 border-b-2 border-l border-slate-200 text-right text-[11px] text-slate-400">rata-rata</td>
                              <td className="px-2.5 py-2.5 border-b-2 border-slate-200 text-right tabular-nums font-extrabold text-emerald-950">
                                {jAvg !== null ? jAvg.toFixed(2) : <span className="text-slate-300 font-normal">—</span>}
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td className="px-2.5 py-2.5 border-b-2 border-l border-slate-200 text-right tabular-nums whitespace-nowrap">
                          {overallScore.value !== null ? (
                            <>
                              <span className="font-extrabold text-base text-emerald-800">{overallScore.value.toFixed(2)}</span>
                              {!overallScore.isFinal && <span className="block text-[11px] text-amber-700 font-semibold">Sementara</span>}
                            </>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 border-b-2 border-slate-200">
                          <StatusPill tone={progressTone(overallProgress)}>{overallProgress}</StatusPill>
                        </td>
                        <td className="px-2 py-2.5 border-b-2 border-slate-200 text-center">
                          <button
                            type="button"
                            onClick={() => openDetail(stageQuestions[0]?.questionId || '')}
                            className="p-1.5 rounded-sm text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer inline-flex"
                            title="Buka rincian lengkap"
                            aria-label="Buka rincian lengkap"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
          );
        })()}
      </div>

      {/* Rincian Penilaian Juri per maqra */}
      {inspectedParticipant && (() => {
        const participantQuestions = getParticipantStageQuestions(inspectedParticipant.id, inspectedParticipant.stageName);
        const activeQuestionId = modalSelectedQuestionId || participantQuestions[0]?.questionId || '';
        const activeQuestion =
          participantQuestions.find((q) => q.questionId === activeQuestionId) || participantQuestions[0];
        const asmFor = (judgeId: string, questionId: string) =>
          getJudgeAssessment(inspectedParticipant.id, judgeId, inspectedParticipant.stageName, questionId);
        const participantAssessments = activeJudges.map((j) => asmFor(j.id, activeQuestionId));
        const finalizedJudges = participantAssessments.filter((a) => a?.status === 'finalized').length;
        const hasAnyScore = participantAssessments.some(Boolean);
        const inspectedScore = activeQuestion ? computeParticipantScore(inspectedParticipant, [activeQuestion]) : null;
        const progressPct = activeJudges.length > 0 ? Math.round((finalizedJudges / activeJudges.length) * 100) : 0;
        const maqraState = (questionId: string): 'done' | 'progress' | 'idle' => {
          const list = activeJudges.map((j) => asmFor(j.id, questionId));
          if (list.length > 0 && list.every((a) => a?.status === 'finalized')) return 'done';
          return list.some(Boolean) ? 'progress' : 'idle';
        };
        const pageLabel = (q: AssignedMaqraItem) => maqraPageLabel(q, 'Halaman');

        return (
          <>
            <AppModal
              isOpen
              onClose={() => setInspectedParticipant(null)}
              title={
                <span className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center h-[22px] px-2 rounded-sm bg-blue-50 text-blue-700 text-[11.5px] font-semibold whitespace-nowrap shrink-0">
                    Babak {inspectedParticipant.stageName}
                  </span>
                  <span className="truncate">
                    {inspectedParticipant.lotteryNumber ? `#${inspectedParticipant.lotteryNumber} ` : ''}
                    {inspectedParticipant.name}
                  </span>
                </span>
              }
              subtitle={[
                inspectedParticipant.participantId,
                inspectedParticipant.originInstitution || inspectedParticipant.kafilahName,
                inspectedParticipant.branchName
              ]
                .filter(Boolean)
                .join(' · ')}
              maxWidthClass="max-w-[1000px]"
              footerStart={
                <span className="inline-flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  Tersinkron langsung
                </span>
              }
              footer={
                <button type="button" onClick={() => setInspectedParticipant(null)} className={ui.btnSecondary}>
                  Tutup
                </button>
              }
            >
              <div className="space-y-5" data-testid="judge-breakdown-modal">
                {participantQuestions.length > 1 ? (
                  <div className="flex gap-1 p-1 rounded-md bg-slate-100 overflow-x-auto" role="tablist" aria-label="Pilih maqra">
                    {participantQuestions.map((q, idx) => {
                      const selected = q.questionId === activeQuestionId;
                      const st = maqraState(q.questionId);
                      return (
                        <button
                          key={`${q.id || q.questionId}-${idx}`}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => setModalSelectedQuestionId(q.questionId)}
                          className={`flex-1 min-w-[220px] flex items-center gap-2.5 px-3 h-10 rounded-sm text-left text-[13px] whitespace-nowrap transition-colors cursor-pointer ${
                            selected ? 'bg-white shadow-sm' : 'hover:bg-white/60'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              st === 'done' ? 'bg-emerald-500' : st === 'progress' ? 'bg-amber-500' : 'bg-slate-300'
                            }`}
                          />
                          <b className="font-bold text-slate-900">Maqra {idx + 1}</b>
                          <span className="text-slate-500 truncate">{maqraLabel(q)}</span>
                          {q.code && <span className={`${ui.codeChip} ml-auto`}>{q.code}</span>}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  activeQuestion && (
                    <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
                      {activeQuestion.code && <span className={ui.codeChip}>{activeQuestion.code}</span>}
                      <b className="font-semibold text-slate-900">{maqraLabel(activeQuestion)}</b>
                      <span className="text-slate-500">{pageLabel(activeQuestion)}</span>
                    </div>
                  )
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-slate-200 px-4 py-3.5">
                    <div className="text-[13px] text-slate-500">Dewan hakim</div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-0.5 tabular-nums">{activeJudges.length}</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 px-4 py-3.5">
                    <div className="text-[13px] text-slate-500">Status penilaian maqra</div>
                    <div className="mt-0.5 tabular-nums">
                      <span className="text-2xl font-extrabold text-slate-900">{finalizedJudges}</span>{' '}
                      <span className="text-sm font-semibold text-slate-500">dari {activeJudges.length} selesai</span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${progressPct}%` }} />
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 px-4 py-3.5">
                    <div className="text-[13px] text-slate-500">Nilai maqra (rata-rata bidang)</div>
                    <div className="mt-0.5 tabular-nums">
                      {hasAnyScore && inspectedScore?.value != null ? (
                        <>
                          <span className="text-2xl font-extrabold text-emerald-800">{inspectedScore.value.toFixed(2)}</span>
                          {!inspectedScore.isFinal && (
                            <span className="ml-2 text-xs font-semibold text-amber-700">Sementara</span>
                          )}
                        </>
                      ) : (
                        <span className="text-2xl font-extrabold text-slate-300">—</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 overflow-x-auto">
                  <table className="w-full min-w-[760px] text-[13px]">
                    <thead>
                      <tr className="bg-slate-50 text-[11px] font-bold uppercase tracking-[0.05em] text-slate-500">
                        <th className="px-4 py-2.5 text-left border-b border-slate-200">Dewan hakim</th>
                        <th className="px-4 py-2.5 text-left border-b border-slate-200">Rincian kesalahan</th>
                        <th className="px-4 py-2.5 text-right border-b border-slate-200 whitespace-nowrap">Pengurangan</th>
                        <th className="px-4 py-2.5 text-right border-b border-slate-200">Nilai</th>
                        <th className="px-4 py-2.5 text-left border-b border-slate-200">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeJudges.map((j, jIdx) => {
                        const asm = asmFor(j.id, activeQuestionId);
                        const isFinal = asm?.status === 'finalized';
                        const inProgress = asm?.status === 'in_progress';
                        const activeErrors = Object.entries(asm?.errorCounts || {}).filter(([, count]) => count > 0);
                        const annotationCount = asm ? asm.annotationCount ?? asm.annotations?.length ?? 0 : 0;
                        return (
                          <tr key={`${j.id}-${jIdx}`} className="align-top">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">{j.name}</p>
                              <div className="flex flex-wrap gap-1.5 mt-1.5">
                                <span className={ui.grayChip}>{j.field}</span>
                                {annotationCount > 0 && (
                                  <span className={`${ui.grayChip} gap-1`}>
                                    <PenLine className="w-3 h-3" />
                                    {annotationCount} anotasi
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              {!asm ? (
                                <span className="text-slate-400">Belum mulai menilai</span>
                              ) : activeErrors.length === 0 ? (
                                <span className="text-slate-500">Tidak ada kesalahan</span>
                              ) : (
                                <div className="space-y-1">
                                  {activeErrors.map(([catId, count], catIdx) => {
                                    const categoryObj = errorCategories.find((c) => c.id === catId);
                                    const categoryName = categoryObj ? categoryObj.name : catId.replace('cat-', '').replace(/-/g, ' ');
                                    const deduction = categoryDeduction(asm.deductions?.[catId], count, categoryObj);
                                    return (
                                      <div key={`${catId}-${catIdx}`} className="grid grid-cols-[1fr_auto] gap-4">
                                        <span className="text-slate-700">{categoryName}</span>
                                        <span className="text-slate-500 tabular-nums whitespace-nowrap">
                                          {count}× {deduction !== null ? `· −${deduction.toFixed(2)}` : ''}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </td>
                            <td className={`px-4 py-3 text-right font-bold tabular-nums whitespace-nowrap ${asm && asm.totalDeductions > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                              {asm ? (asm.totalDeductions > 0 ? `−${asm.totalDeductions.toFixed(2)}` : '0.00') : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-extrabold text-[15px] text-slate-900 tabular-nums whitespace-nowrap">
                              {asm ? asm.finalScore.toFixed(2) : <span className="text-slate-300 font-normal">—</span>}
                            </td>
                            <td className="px-4 py-3">
                              {isFinal ? (
                                <div className="flex flex-col items-start gap-1">
                                  <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold whitespace-nowrap">
                                    <Lock className="w-3 h-3" />
                                    Terkunci
                                  </span>
                                  {currentUser.role !== 'judge' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReopenTarget({
                                          participantId: inspectedParticipant.id,
                                          judgeId: j.id,
                                          judgeName: j.name,
                                          stageName: inspectedParticipant.stageName,
                                          questionId: activeQuestionId
                                        })
                                      }
                                      className="text-xs font-semibold text-amber-700 hover:text-amber-900 cursor-pointer"
                                      title="Buka kembali lembar nilai untuk koreksi dewan hakim"
                                    >
                                      Buka kunci
                                    </button>
                                  )}
                                </div>
                              ) : inProgress ? (
                                <StatusPill tone="amber">Sedang menilai</StatusPill>
                              ) : (
                                <StatusPill tone="gray">Belum menilai</StatusPill>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </AppModal>

            {/* Konfirmasi buka kunci lembar penilaian */}
            {reopenTarget && (
              <div className="relative z-[60]">
                <AppModal
                  isOpen
                  onClose={() => {
                    setReopenTarget(null);
                    setReopenReason('');
                    setReopenAlert(null);
                  }}
                  title="Buka Kunci Lembar Penilaian"
                  subtitle="Kebijakan koreksi · tercatat di Audit Log"
                  maxWidthClass="max-w-md"
                  footer={
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setReopenTarget(null);
                          setReopenReason('');
                          setReopenAlert(null);
                        }}
                        className={ui.btnSecondary}
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmReopen}
                        disabled={reopenReason.trim().length < 5}
                        className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        Buka Kunci Lembar
                      </button>
                    </>
                  }
                >
                  <div className="space-y-4">
                    <p className="text-[13px] text-slate-600 leading-relaxed">
                      Anda akan membuka kembali lembar penilaian <strong>{reopenTarget.judgeName}</strong> untuk peserta ini pada babak{' '}
                      {reopenTarget.stageName}. Tindakan ini dicatat permanen di Audit Log.
                    </p>
                    <label className="block">
                      <span className={ui.label}>
                        Alasan pembukaan kembali <span className={ui.required}>*</span>
                      </span>
                      <textarea
                        value={reopenReason}
                        onChange={(e) => setReopenReason(e.target.value)}
                        placeholder="Mis. salah input satu kategori, permohonan resmi dewan hakim"
                        rows={3}
                        className={ui.textarea}
                      />
                    </label>
                    {reopenAlert && reopenAlert.type === 'error' && (
                      <div className="px-3 py-2.5 bg-rose-50 border border-rose-200 rounded-lg text-[13px] text-rose-700">
                        {reopenAlert.message}
                      </div>
                    )}
                  </div>
                </AppModal>
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
};
