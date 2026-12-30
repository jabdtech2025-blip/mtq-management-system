import { stageNamesForBranch } from '../../utils/stageOptions';
import { TableScroll } from '../ui/TableScroll';
import { stageBelongsToBranch } from '../../services/stageResolver';
import { buildStageOrderLookup, sortParticipantsForDisplay, applyStageLotteryNumbers } from '../../utils/participantSort';
import { buildViewFilterKey, readViewFilters, writeViewFilters } from '../../utils/viewFilterStorage';
import { resolveRequiredJudgeIdsForStage } from '../../services/completion';
import { selectAssignedJudges } from '../../utils/judgeAssignmentLabels';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Search, Eye, ArrowRight, Info } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { PageHeader, Card, Input, Select, EmptyState } from '../ui';
import { StatusPill } from '../ui/StatusPill';
import { ui } from '../ui/formStyles';
import { enrichMaqra, maqraFullLabel, maqraPageLabel } from '../../utils/maqraLabel';

const ALLOWED_PENILAIAN_STATUS_FILTERS = [
  'Semua Status',
  'Berlangsung',
  'Final',
  'Menunggu',
  'Belum Dinilai Siapa Pun',
  'Dinilai Juri Lain'
] as const;

const DEFAULT_PENILAIAN_FILTERS = {
  statusFilter: 'Semua Status',
  branchFilter: 'Semua Cabang',
  stageFilter: 'Semua Babak',
  adminSelectedJudgeId: ''
};

export const PenilaianHakimListView: React.FC = () => {
  const {
    currentTenant,
    currentUser,
    users,
    participants: rawParticipants,
    stageParticipations,
    judgeAssignments,
    assessments,
    getParticipantStageQuestions,
    setSelectedParticipantId,
    setMonitoringJudgeId,
    setCurrentView,
    cabangList,
    stages,
    getFieldCoverageForStage,
    questions: bankQuestions
  } = useMtq();
  // Nomor undian yang tampil = hasil undian babak (bila sudah diundi)
  const participants = useMemo(
    () => applyStageLotteryNumbers(rawParticipants, stageParticipations),
    [rawParticipants, stageParticipations]
  );

  const filterKey = buildViewFilterKey('penilaian_hakim', currentTenant.id, currentUser.id);
  const loadedFilterKeyRef = useRef(filterKey);

  const tenantBranchNames = useMemo(() => {
    const names = (cabangList || [])
      .filter((c) => (!c.tenantId || c.tenantId === currentTenant.id) && c.status !== 'Nonaktif')
      .map((c) => c.name)
      .filter(Boolean);
    return Array.from(new Set(names));
  }, [cabangList, currentTenant.id]);


  const tenantJudges = useMemo(() => {
    return users.filter((u) => u.role === 'judge' && u.tenantId === currentTenant.id);
  }, [users, currentTenant.id]);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(() => {
    const saved = readViewFilters(filterKey, DEFAULT_PENILAIAN_FILTERS).statusFilter;
    return (ALLOWED_PENILAIAN_STATUS_FILTERS as readonly string[]).includes(saved)
      ? saved
      : 'Semua Status';
  });
  const [branchFilter, setBranchFilter] = useState<string>(
    () => readViewFilters(filterKey, DEFAULT_PENILAIAN_FILTERS).branchFilter || 'Semua Cabang'
  );
  const [stageFilter, setStageFilter] = useState<string>(
    () => readViewFilters(filterKey, DEFAULT_PENILAIAN_FILTERS).stageFilter || 'Semua Babak'
  );
  // Babak mengikuti cabang terpilih; satu nama babak tampil sekali
  const tenantStageNames = useMemo(
    () =>
      stageNamesForBranch(
        (stages || []).filter((s) => !s.tenantId || s.tenantId === currentTenant.id),
        branchFilter
      ),
    [stages, currentTenant.id, branchFilter]
  );
  const [adminSelectedJudgeId, setAdminSelectedJudgeId] = useState<string>(() => {
    if (currentUser.role === 'judge') return currentUser.id;
    const savedJudgeId = readViewFilters(filterKey, DEFAULT_PENILAIAN_FILTERS).adminSelectedJudgeId;
    if (savedJudgeId && (tenantJudges.length === 0 || tenantJudges.some((j) => j.id === savedJudgeId))) {
      return savedJudgeId;
    }
    return tenantJudges[0]?.id || '';
  });

  // Muat ulang filter jika tenant atau user berubah; simpan perubahan filter ke sessionStorage tab ini
  useEffect(() => {
    if (loadedFilterKeyRef.current !== filterKey) {
      loadedFilterKeyRef.current = filterKey;
      const saved = readViewFilters(filterKey, DEFAULT_PENILAIAN_FILTERS);
      setStatusFilter(
        (ALLOWED_PENILAIAN_STATUS_FILTERS as readonly string[]).includes(saved.statusFilter)
          ? saved.statusFilter
          : 'Semua Status'
      );
      setBranchFilter(saved.branchFilter || 'Semua Cabang');
      setStageFilter(saved.stageFilter || 'Semua Babak');
      if (currentUser.role === 'judge') {
        setAdminSelectedJudgeId(currentUser.id);
      } else {
        const nextJudgeId =
          saved.adminSelectedJudgeId &&
          (tenantJudges.length === 0 || tenantJudges.some((j) => j.id === saved.adminSelectedJudgeId))
            ? saved.adminSelectedJudgeId
            : tenantJudges[0]?.id || '';
        setAdminSelectedJudgeId(nextJudgeId);
      }
      return;
    }

    writeViewFilters(filterKey, {
      statusFilter,
      branchFilter,
      stageFilter,
      adminSelectedJudgeId: currentUser.role === 'judge' ? '' : adminSelectedJudgeId
    });
  }, [filterKey, statusFilter, branchFilter, stageFilter, adminSelectedJudgeId, currentUser.role, currentUser.id, tenantJudges]);

  // Reset otomatis jika cabang tersimpan sudah tidak aktif/dihapus (hanya setelah daftar cabang termuat)
  useEffect(() => {
    if (
      branchFilter !== 'Semua Cabang' &&
      tenantBranchNames.length > 0 &&
      !tenantBranchNames.includes(branchFilter)
    ) {
      setBranchFilter('Semua Cabang');
    }
  }, [branchFilter, tenantBranchNames]);

  // Reset otomatis jika babak tersimpan sudah tidak tersedia (hanya setelah daftar babak termuat)
  useEffect(() => {
    if (
      stageFilter !== 'Semua Babak' &&
      tenantStageNames.length > 0 &&
      !tenantStageNames.includes(stageFilter)
    ) {
      setStageFilter('Semua Babak');
    }
  }, [stageFilter, tenantStageNames]);

  // Pilihan hakim di Monitoring: hanya hakim yang ditugaskan (sesuai filter cabang & babak)
  const assignedJudges = useMemo(
    () =>
      selectAssignedJudges({
        judges: tenantJudges,
        assignments: judgeAssignments,
        tenantId: currentTenant.id,
        branchName: branchFilter,
        stageName: stageFilter
      }),
    [tenantJudges, judgeAssignments, currentTenant.id, branchFilter, stageFilter]
  );

  // Reset otomatis jika hakim monitoring tersimpan tidak ditugaskan pada filter ini
  useEffect(() => {
    if (currentUser.role === 'judge' || assignedJudges.length === 0) return;
    if (!assignedJudges.some((j) => j.id === adminSelectedJudgeId)) {
      setAdminSelectedJudgeId(assignedJudges[0].id);
      setMonitoringJudgeId(assignedJudges[0].id);
    }
  }, [currentUser.role, assignedJudges, adminSelectedJudgeId, setMonitoringJudgeId]);

  const activeJudgeId = currentUser.role === 'judge' ? currentUser.id : adminSelectedJudgeId;
  const activeJudge = users.find((u) => u.id === activeJudgeId) || {
    id: activeJudgeId,
    name: 'Dewan Hakim',
    judgeField: 'Dewan Hakim Penilai',
    mimbarLocation: 'Mimbar Utama'
  };

  const myAssignments = useMemo(() => {
    return judgeAssignments.filter(
      (ja) => ja.tenantId === currentTenant.id && ja.judgeId === activeJudgeId
    );
  }, [judgeAssignments, currentTenant.id, activeJudgeId]);

  const assignedParticipants = useMemo(() => {
    const judgeProfile = users.find((u) => u.id === activeJudgeId);
    if (myAssignments.length === 0 && !judgeProfile?.assignedBranch) {
      return [];
    }

    return participants.filter((p) => {
      if (p.tenantId !== currentTenant.id) return false;
      if (myAssignments.length > 0) {
        return myAssignments.some((ja) => {
          const matchesStage = !ja.stageName || ja.stageName === p.stageName;
          if (ja.status === 'Nonaktif') return false;
          // Cocokkan cabang dengan ID, atau nama persis. Potongan nama tidak dipakai agar cabang yang
          // namanya saling memuat ("Tahfizh 1 Juz" vs "Tahfizh 1 Juz dan Tilawah") tidak tertukar.
          const isAllBranches = !ja.branchName || ja.branchName === 'Semua Cabang';
          const matchesBranch =
            isAllBranches ||
            (ja.branchId && p.branchId
              ? stageBelongsToBranch({ id: '', name: '', branchId: ja.branchId }, { branchId: p.branchId })
              : ja.branchName.trim().toLowerCase() === p.branchName.trim().toLowerCase());
          return matchesStage && matchesBranch;
        });
      }
      if (judgeProfile?.assignedBranch) {
        const matchesStage = !judgeProfile.assignedStage || judgeProfile.assignedStage === p.stageName;
        // Nama cabang harus persis sama (cabang bernama mirip tidak boleh tertukar)
        const matchesBranch =
          p.branchName.trim().toLowerCase() === judgeProfile.assignedBranch.trim().toLowerCase();
        return matchesStage && matchesBranch;
      }
      return false;
    });
  }, [participants, myAssignments, users, activeJudgeId, currentTenant.id]);

  const participantsWithJudgeState = useMemo(() => {
    return assignedParticipants.map((p) => {
      const stageQuestions = getParticipantStageQuestions(p.id, p.stageName);
      const judgeQuestionAssessments = stageQuestions.map((q) => {
        return assessments.find(
          (a) =>
            a.tenantId === currentTenant.id &&
            a.participantId === p.id &&
            a.judgeId === activeJudgeId &&
            (a.stageName === p.stageName || !a.stageName) &&
            a.questionId === q.questionId
        );
      });

      const finalizedAsms = judgeQuestionAssessments.filter((a) => a?.status === 'finalized');
      const inProgressAsms = judgeQuestionAssessments.filter((a) => a?.status === 'in_progress');

      const finalizedCount = finalizedAsms.length;
      const totalQuestions = stageQuestions.length;

      let status = 'not_started';
      if (totalQuestions === 0) {
        status = 'no_maqra';
      } else if (finalizedCount === totalQuestions && totalQuestions > 0) {
        status = 'finalized';
      } else if (finalizedCount > 0 || inProgressAsms.length > 0) {
        status = 'in_progress';
      }

      // Penilaian juri lain (mis. tim juri lain) untuk peserta ini pada babak yang sama.
      // "Sudah dinilai juri lain" = semua bidang hakim ini, di setiap maqra, sudah punya lembar final
      // dari juri lain yang memegang bidang itu.
      const stageJudgeIds = resolveRequiredJudgeIdsForStage({
        tenantId: currentTenant.id,
        stageId: p.stageId,
        stageName: p.stageName,
        branchId: p.branchId,
        branchName: p.branchName,
        judgeAssignments
      });
      const coverage = getFieldCoverageForStage({
        stageId: p.stageId,
        stageName: p.stageName,
        branchId: p.branchId,
        branchName: p.branchName,
        requiredJudgeIds: stageJudgeIds
      });
      const myFields: string[] | null = coverage
        ? coverage.judgeFieldScope[activeJudgeId] ?? null
        : null;
      const holdsField = (judgeId: string, field: string) => {
        const scope = coverage?.judgeFieldScope[judgeId];
        return !scope || scope.some((f) => f.trim().toLowerCase() === field.trim().toLowerCase());
      };
      const otherStageAssessments = assessments.filter(
        (a) =>
          a.tenantId === currentTenant.id &&
          a.participantId === p.id &&
          a.judgeId !== activeJudgeId &&
          (a.stageName === p.stageName || !a.stageName)
      );
      const otherFinalized = otherStageAssessments.filter((a) => a.status === 'finalized');
      const fieldsToCheck = myFields || coverage?.fieldNames || [];
      const coveredByOthers =
        totalQuestions > 0 &&
        fieldsToCheck.length > 0 &&
        stageQuestions.every((q) =>
          fieldsToCheck.every((field) =>
            otherFinalized.some((a) => a.questionId === q.questionId && holdsField(a.judgeId, field))
          )
        );
      const otherJudgeNames = Array.from(
        new Set(
          otherFinalized
            .filter((a) => fieldsToCheck.length === 0 || fieldsToCheck.some((field) => holdsField(a.judgeId, field)))
            .map((a) => users.find((u) => u.id === a.judgeId)?.name || a.judgeName || 'Hakim lain')
        )
      );
      const assessedByAnyone =
        finalizedCount > 0 || inProgressAsms.length > 0 || otherStageAssessments.length > 0;

      let score = '--';
      if (finalizedCount > 0) {
        const sum = finalizedAsms.reduce((acc, curr) => acc + (curr?.finalScore || 0), 0);
        score = (sum / finalizedCount).toFixed(2);
      }

      return {
        ...p,
        stageQuestions,
        finalizedCount,
        totalQuestions,
        judgeScore: score,
        judgeStatus: status,
        coveredByOthers,
        otherJudgeNames,
        assessedByAnyone
      };
    });
  }, [assignedParticipants, assessments, currentTenant.id, activeJudgeId, getParticipantStageQuestions, judgeAssignments, users, getFieldCoverageForStage]);

  // Urut cabang, babak, lalu nomor undian (urutan tampil) agar sama dengan urutan maju peserta
  const stageOrder = useMemo(() => buildStageOrderLookup(stages), [stages]);
  const sortedParticipants = useMemo(
    () => sortParticipantsForDisplay(participantsWithJudgeState, { stageOrder }),
    [participantsWithJudgeState, stageOrder]
  );

  const filteredParticipants = sortedParticipants.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.participantId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.lotteryNumber.includes(searchQuery) ||
      p.kafilahName.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus =
      statusFilter === 'Semua Status' ||
      (statusFilter === 'Final' && p.judgeStatus === 'finalized') ||
      (statusFilter === 'Berlangsung' && p.judgeStatus === 'in_progress') ||
      (statusFilter === 'Menunggu' && (p.judgeStatus === 'not_started' || p.judgeStatus === 'no_maqra')) ||
      (statusFilter === 'Belum Dinilai Siapa Pun' && !p.assessedByAnyone && p.judgeStatus !== 'no_maqra') ||
      (statusFilter === 'Dinilai Juri Lain' && p.coveredByOthers && p.judgeStatus === 'not_started');

    const matchesBranch =
      branchFilter === 'Semua Cabang' || p.branchName === branchFilter;

    const matchesStage =
      stageFilter === 'Semua Babak' || p.stageName === stageFilter;

    return matchesSearch && matchesStatus && matchesBranch && matchesStage;
  });

  const totalAssigned = assignedParticipants.length;
  const totalFinal = participantsWithJudgeState.filter(
    (p) => p.judgeStatus === 'finalized'
  ).length;
  const totalInProgress = participantsWithJudgeState.filter(
    (p) => p.judgeStatus === 'in_progress'
  ).length;
  const totalPending = participantsWithJudgeState.filter(
    (p) => p.judgeStatus === 'not_started' || p.judgeStatus === 'no_maqra'
  ).length;

  const handleOpenScoring = (participantId: string) => {
    setSelectedParticipantId(participantId);
    if (currentUser.role !== 'judge') {
      setMonitoringJudgeId(activeJudgeId);
    }
    setCurrentView('penilaian_dual_panel');
  };

  const isJudgeUser = currentUser.role === 'judge';

  /** Tombol aksi per peserta. Admin hanya dapat melihat lembar (tidak mengisi nilai). */
  const renderAction = (p: (typeof filteredParticipants)[number], variant: 'table' | 'card') => {
    const isFinal = p.judgeStatus === 'finalized';
    const isInProgress = p.judgeStatus === 'in_progress';
    const big = variant === 'card' ? ' w-full !h-12 !text-[15px] !rounded-md' : '';
    if (!isJudgeUser) {
      // Admin boleh membuka lembar semua peserta yang sudah punya maqra (termasuk yang belum dinilai)
      // untuk memeriksa mushaf, maqra, dan rubrik. Lembar tetap hanya-lihat (database juga menolak
      // nilai dari admin).
      if (p.totalQuestions === 0) {
        return <span className="text-xs text-slate-500 whitespace-nowrap">Maqra belum ditetapkan</span>;
      }
      return (
        <button
          type="button"
          onClick={() => handleOpenScoring(p.id)}
          className={`${ui.btnSmall}${big}`}
          title={isFinal || isInProgress ? undefined : 'Hakim belum mulai menilai; lembar tampil kosong'}
        >
          <Eye className="w-4 h-4" aria-hidden="true" />
          Lihat Lembar
        </button>
      );
    }
    if (p.totalQuestions === 0) {
      return (
        <button type="button" onClick={() => handleOpenScoring(p.id)} className={`${ui.btnSmall}${big}`}>
          Tetapkan Maqra
        </button>
      );
    }
    if (p.totalQuestions === 0) {
      return (
        <button type="button" disabled className={`${ui.btnSmall}${big}`} title="Peserta belum memiliki maqra pada babak ini">
          Mulai Menilai
        </button>
      );
    }
    if (isFinal) {
      return (
        <button type="button" onClick={() => handleOpenScoring(p.id)} className={`${ui.btnSmall}${big}`}>
          Lihat Lembar
        </button>
      );
    }
    return (
      <button type="button" onClick={() => handleOpenScoring(p.id)} className={`${ui.btnSmallPrimary}${big}`}>
        {isInProgress ? 'Lanjut Menilai' : 'Mulai Menilai'}
        {variant === 'card' && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
      </button>
    );
  };

  const renderStatus = (p: (typeof filteredParticipants)[number]) =>
    p.judgeStatus === 'no_maqra' ? (
      <StatusPill tone="gray">Menunggu maqra</StatusPill>
    ) : p.judgeStatus === 'finalized' ? (
      <StatusPill tone="green">Selesai</StatusPill>
    ) : p.judgeStatus === 'in_progress' ? (
      <StatusPill tone="amber">{isJudgeUser ? 'Sedang menilai' : 'Sedang dinilai'}</StatusPill>
    ) : p.coveredByOthers ? (
      <StatusPill tone="blue">Dinilai hakim lain</StatusPill>
    ) : (
      <StatusPill tone="gray">Belum dimulai</StatusPill>
    );

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title={currentUser.role === 'judge' ? 'Daftar Penugasan Penilaian Peserta' : 'Monitoring Penilaian Dewan Hakim'}
        description={
          <>
            {currentUser.role === 'judge' ? 'Dewan Hakim' : 'Menampilkan penugasan hakim'}:{' '}
            <span className="font-semibold text-slate-800">{activeJudge.name}</span> ·{' '}
            {activeJudge.judgeField || 'Bidang Penilaian'} · {activeJudge.mimbarLocation || 'Mimbar Utama'}
          </>
        }
      />

      {!isJudgeUser && (
        <div className="flex items-start gap-2.5 rounded-md border border-sky-200 bg-sky-50 px-3.5 py-3 text-[13px] text-sky-900" data-testid="monitoring-view-only-note">
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-sky-700" aria-hidden="true" />
          <p>
            <span className="font-semibold">Hanya melihat.</span> Nilai hanya dapat diisi oleh hakim yang ditugaskan. Admin dapat membuka lembar untuk memeriksa.
          </p>
        </div>
      )}

      {/* Ringkasan */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(
          [
            ['Ditugaskan', totalAssigned, 'peserta', 'text-slate-900'],
            ['Selesai', totalFinal, 'lembar terkunci', 'text-emerald-700'],
            ['Sedang dinilai', totalInProgress, 'belum dikunci', 'text-amber-700'],
            ['Belum dimulai', totalPending, 'menunggu tampil', 'text-slate-900']
          ] as const
        ).map(([label, value, sub, tone]) => (
          <div key={label} className="bg-white rounded-lg border border-slate-200 px-4 py-3.5">
            <div className="text-xs font-semibold text-slate-500">{label}</div>
            <div className={`text-2xl font-extrabold tabular-nums mt-0.5 ${tone}`}>{value}</div>
            <div className="text-xs text-slate-500">{sub}</div>
          </div>
        ))}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3.5 sm:p-4 rounded-lg border border-slate-200 flex flex-wrap items-center gap-2.5">
        <Input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nomor undian, nama peserta, atau kafilah..."
          leftIcon={<Search className="w-4 h-4" />}
          containerClassName="flex-[2] min-w-[220px]"
        />

        {currentUser.role !== 'judge' && assignedJudges.length === 0 && (
          <div className="flex-1 min-w-[180px] text-xs text-slate-500 self-center" data-testid="monitoring-no-assigned-judge">
            Belum ada hakim yang ditugaskan pada cabang/babak ini.
          </div>
        )}
        {currentUser.role !== 'judge' && assignedJudges.length > 0 && (
          <Select
            value={adminSelectedJudgeId}
            onChange={(e) => {
              setAdminSelectedJudgeId(e.target.value);
              setMonitoringJudgeId(e.target.value);
            }}
            aria-label="Pilih Dewan Hakim"
            title="Pilih Dewan Hakim"
            containerClassName="flex-1 min-w-[260px]"
          >
            {assignedJudges.map((j) => (
              <option key={j.id} value={j.id} title={j.name}>
                {j.name}
              </option>
            ))}
          </Select>
        )}

        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Status Penilaian"
          containerClassName="flex-1 min-w-[150px]"
        >
          <option value="Semua Status">Semua Status</option>
          <option value="Berlangsung">Sedang dinilai</option>
          <option value="Final">Selesai</option>
          <option value="Menunggu">Belum dimulai</option>
          <option value="Belum Dinilai Siapa Pun">Belum dinilai hakim mana pun</option>
          <option value="Dinilai Juri Lain">Sudah dinilai hakim lain</option>
        </Select>

        <Select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          aria-label="Cabang"
          containerClassName="flex-1 min-w-[160px]"
        >
          <option value="Semua Cabang">Semua Cabang</option>
          {tenantBranchNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>

        <Select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          aria-label="Babak"
          containerClassName="flex-1 min-w-[140px]"
        >
          <option value="Semua Babak">Semua Babak</option>
          {tenantStageNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>

        {(searchQuery.trim() ||
          statusFilter !== 'Semua Status' ||
          branchFilter !== 'Semua Cabang' ||
          stageFilter !== 'Semua Babak') && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('Semua Status');
              setBranchFilter('Semua Cabang');
              setStageFilter('Semua Babak');
            }}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 h-10 cursor-pointer transition-colors"
          >
            Reset
          </button>
        )}
      </div>

      {/* Participants Assignment Table (min 14px text-sm for scoring table rows) */}
      <Card noPadding>
        {filteredParticipants.length === 0 ? (
          <EmptyState
            title="Belum ada peserta yang ditugaskan kepada Anda untuk babak dan cabang ini."
            description="Silakan hubungi administrator MTQ untuk konfigurasi penugasan dewan hakim."
            className="border-0 rounded-none"
          />
        ) : (
          <>
          {/* Ponsel: satu kartu per peserta, tombol aksi selalu terlihat */}
          <div className="md:hidden divide-y divide-slate-100" data-testid="penilaian-mobile-cards">
            {filteredParticipants.map((p, pIdx) => (
              <div key={`m-${p.id}-${pIdx}`} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex items-start gap-2.5">
                    <span className="font-bold text-[15px] text-emerald-800 tabular-nums font-mono leading-6">{p.lotteryNumber || '—'}</span>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 leading-6">{p.name}</p>
                      <p className="text-xs text-slate-500">{[p.participantId, p.kafilahName].filter(Boolean).join(' · ')}</p>
                      {(branchFilter === 'Semua Cabang' || stageFilter === 'Semua Babak') && (
                        <p className="text-xs text-slate-500">{p.branchName} · {p.stageName}</p>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right space-y-1">
                    {renderStatus(p)}
                    {p.judgeScore !== '--' && <p className="text-sm font-extrabold tabular-nums text-slate-900">{p.judgeScore}</p>}
                  </div>
                </div>
                {p.totalQuestions > 0 ? (
                  <div className="bg-slate-50 rounded-md px-3 py-2.5 space-y-1.5">
                    {p.stageQuestions.map((raw, qIdx) => {
                      const q = enrichMaqra(raw, bankQuestions);
                      return (
                        <p key={`${q.id || q.questionId}-${qIdx}`} className="text-[13px]">
                          <span className="font-semibold text-slate-800">{maqraFullLabel(q)}</span>
                          {maqraPageLabel(q) && <span className="text-slate-500"> · {maqraPageLabel(q)}</span>}
                        </p>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Maqra belum ditetapkan</p>
                )}
                {p.otherJudgeNames.length > 0 && p.judgeStatus !== 'no_maqra' && (
                  <p className="text-xs text-slate-500">Dinilai juga: {p.otherJudgeNames.join(', ')}</p>
                )}
                <div>{renderAction(p, 'card')}</div>
              </div>
            ))}
          </div>
          <TableScroll className="hidden md:block">
            <table className="w-full text-left border-collapse text-[13px] min-w-[860px]">
              <thead className="bg-slate-50 text-[11px] text-slate-500 font-bold uppercase tracking-[0.05em]">
                <tr>
                  <th className="py-2.5 px-4 w-[84px] border-b border-slate-200">No.</th>
                  <th className="py-2.5 px-4 border-b border-slate-200">Peserta</th>
                  <th className="py-2.5 px-4 border-b border-slate-200">Maqra</th>
                  <th className="py-2.5 px-4 border-b border-slate-200 w-[200px]">{currentUser.role === 'judge' ? 'Status saya' : 'Status hakim'}</th>
                  <th className="py-2.5 px-4 border-b border-slate-200 text-right w-[90px]">{currentUser.role === 'judge' ? 'Nilai saya' : 'Nilai'}</th>
                  <th className="relative py-2.5 px-4 border-b border-slate-200 w-[160px]"><span className="sr-only">Aksi</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {filteredParticipants.map((p, pIdx) => {
                  const maqraCountLabel = p.totalQuestions > 0 ? `${p.finalizedCount}/${p.totalQuestions} maqra` : '';
                  return (
                    <tr key={`${p.id}-${pIdx}`} className="hover:bg-slate-50/70 transition-colors align-top">
                      <td className="py-3 px-4">
                        <span className="font-bold text-[15px] text-emerald-800 tabular-nums whitespace-nowrap">{p.lotteryNumber || '–'}</span>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {[p.participantId, p.kafilahName].filter(Boolean).join(' · ')}
                        </p>
                        {(branchFilter === 'Semua Cabang' || stageFilter === 'Semua Babak') && (
                          <p className="text-xs text-slate-500 mt-0.5">
                            {p.branchName} · {p.stageName}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {p.totalQuestions === 0 ? (
                          <span className="text-slate-500">Belum ditetapkan</span>
                        ) : (
                          <div className="space-y-2">
                            {p.stageQuestions.map((raw, qIdx) => {
                              const q = enrichMaqra(raw, bankQuestions);
                              return (
                                <div key={`${q.id || q.questionId}-${qIdx}`}>
                                  <p className="font-semibold text-slate-900">{maqraFullLabel(q)}</p>
                                  <p className="text-xs text-slate-500 mt-0.5 whitespace-nowrap">
                                    {[maqraPageLabel(q), q.code].filter(Boolean).join(' · ')}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {renderStatus(p)}
                        {maqraCountLabel && <p className="text-xs text-slate-500 mt-1">{maqraCountLabel}</p>}
                        {p.otherJudgeNames.length > 0 && p.judgeStatus !== 'no_maqra' && (
                          <p className="mt-1 text-xs text-slate-500" data-testid="other-judges-note">
                            Dinilai juga: {p.otherJudgeNames.join(', ')}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-extrabold text-sm tabular-nums text-slate-900 whitespace-nowrap">
                        {p.judgeScore === '--' ? <span className="text-slate-300 font-normal">—</span> : p.judgeScore}
                      </td>
                      <td className="py-3 px-4 text-right">{renderAction(p, 'table')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
          </>
        )}
      </Card>
    </div>
  );
};
