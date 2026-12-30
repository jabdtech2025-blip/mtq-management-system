import React, { useState, useMemo, useRef, useEffect } from 'react';
import { TableScroll } from '../ui/TableScroll';
import {
  Plus,
  Search,
  Eye,
  X,
  AlertTriangle,
  Dice5,
  CheckCircle2,
  Edit2,
  Trash2,
  Sparkles,
  RefreshCw,
  Download,
  Upload,
  FileSpreadsheet,
  History,
  ChevronDown,
  ZoomIn,
  ZoomOut,
  BookOpen,
  Shuffle,
  Check,
  Minus,
  Info,
  Lock
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { CompetitionStage, Question } from '../../types/mtq';
import { AppModal } from '../common/AppModal';
import { OnsiteMaqraForm } from '../penilaian/OnsiteMaqraForm';
import { Badge, ConfirmDialog, PageHeader, Tabs } from '../ui';
import { ui } from '../ui/formStyles';
import { StatusPill } from '../ui/StatusPill';
import { plainErrorMessage } from '../../utils/plainError';
import { isSameBranch, stageNamesForBranch } from '../../utils/stageOptions';
import { getKnownLocalMushafAvailability, getMushafPageSources } from '../../services/mushafSource';
import { maqraFullLabel, maqraPageLabel } from '../../utils/maqraLabel';
import { StageLotteryManualPanel } from './StageLotteryManualPanel';
import { formatDateTimeWIB } from '../../utils/dateTime';
import { validateMaqraAssignmentForParticipant } from '../../services/scoringEngine';
import { sortParticipantsByName, applyStageLotteryNumbers } from '../../utils/participantSort';
import { isSameStageId, resolveStageForBranch } from '../../services/stageResolver';
import {
  getAllSurahs,
  getSurah,
  findSurahByName,
  pagesForRange,
  validateMaqraRange,
  getPageVerseRangeSummary
} from '../../services/quranIndex';
import {
  fisherYatesShuffle,
  downloadQuestionExcelTemplate,
  parseWorkbookToRows,
  QUESTION_IMPORT_HEADERS,
  validateQuestionImportRows,
  validateLotteryImportRows,
  downloadLotteryExcelTemplate,
  LOTTERY_IMPORT_HEADERS,
  LotteryImportValidationResult,
  downloadImportErrorReport,
  ImportValidationResult,
  ValidatedQuestionRow
} from '../../utils/excelHelper';



/**
 * Data lama (lokal) hanya menyimpan label gabungan "Cabang Jenjang" atau "Cabang - Jenjang".
 * Cocok bila label persis nama cabang, atau diawali nama cabang diikuti spasi/tanda hubung.
 */
function isLegacyBranchLabelOf(label: string | undefined, branchName: string | undefined): boolean {
  const l = (label || '').trim().toLowerCase();
  const b = (branchName || '').trim().toLowerCase();
  if (!l || !b) return false;
  return l === b || l.startsWith(`${b} - `) || l.startsWith(`${b} `);
}



/** Gambar halaman mushaf dengan sumber cadangan (R2 → lokal → pihak ketiga) dan pesan bila semuanya gagal. */
const MushafPreviewImage: React.FC<{ page: number; zoom: number }> = ({ page, zoom }) => {
  const [hasLocal] = useState<boolean>(() => Boolean(getKnownLocalMushafAvailability()));
  const sources = getMushafPageSources(page, hasLocal);
  const [index, setIndex] = useState(0);
  const src = sources[index];
  if (!src) {
    return (
      <div
        className="mx-auto flex items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-[13px] text-slate-500 text-center px-6"
        style={{ width: `${zoom}%`, maxWidth: zoom <= 100 ? '560px' : undefined, aspectRatio: '1260 / 2038' }}
      >
        Gambar halaman {page} tidak bisa dimuat. Periksa koneksi internet, lalu buka lagi.
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={`Mushaf halaman ${page}`}
      onError={() => setIndex((i) => i + 1)}
      className="block mx-auto h-auto select-none bg-white rounded-md shadow-md border border-slate-200 transition-[width]"
      style={{ width: `${zoom}%`, maxWidth: zoom <= 100 ? '560px' : undefined, aspectRatio: '1260 / 2038' }}
    />
  );
};

const babakLabel = (name: string) => (/^babak\b/i.test((name || '').trim()) ? name : `Babak ${name}`);

export const BankSoalView: React.FC = () => {
  const {
    currentTenant,
    questions,
    addQuestion,
    updateQuestion,
    deleteQuestion,
    participants: rawParticipants,
    stageParticipations,
    addQuestionToParticipant,
    removeQuestionFromParticipant,
    updateParticipantMaqra,
    correctQuestionRange,
    commitLotteryDrawResults,
    drawLotteryServer,
    lotteryDrawLogs,
    importQuestionsBatch,
    stages,
    cabangList,
    assessments,
    importLotteryNumbersBatch
  } = useMtq();
  // Nomor undian yang tampil = nomor undian babak peserta saat ini
  const participants = useMemo(
    () => applyStageLotteryNumbers(rawParticipants, stageParticipations),
    [rawParticipants, stageParticipations]
  );

  const [activeTab, setActiveTab] = useState<'daftar_soal' | 'penetapan_soal' | 'nomor_undian' | 'riwayat_undian'>('daftar_soal');
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('Semua Cabang');
  const [selectedStage, setSelectedStage] = useState('Semua Babak');

  // Active Master Data lists (exclude Nonaktif for new entries)
  const activeCabangList = useMemo(
    () => cabangList.filter((c) => c.status === 'Aktif'),
    [cabangList]
  );
  const activeStages = useMemo(
    () => stages.filter((s) => s.status === 'Aktif' || s.status === 'Menunggu'),
    [stages]
  );

  // Preview Modal
  const [previewQuestion, setPreviewQuestion] = useState<Question | null>(null);
  const [previewZoom, setPreviewZoom] = useState(100);
  const [manualAssignSearch, setManualAssignSearch] = useState('');

  // Manual Assign Modal
  const [manualAssignQuestion, setManualAssignQuestion] = useState<Question | null>(null);
  const [targetParticipantId, setTargetParticipantId] = useState('');
  const [manualAssignFeedback, setManualAssignFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Lottery Draw Workflow Modal
  const [isLotteryModalOpen, setIsLotteryModalOpen] = useState(false);
  const [lotteryStage, setLotteryStage] = useState('Penyisihan');
  const [lotteryBranch, setLotteryBranch] = useState('Semua Cabang');
  const [lotteryQuestionsPerParticipant, setLotteryQuestionsPerParticipant] = useState<number>(1);
  const [lotteryDrawMode, setLotteryDrawMode] = useState<'lottery_number' | 'maqra' | 'both'>('both');
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<string[]>([]);
  const [selectedQuestionPoolIds, setSelectedQuestionPoolIds] = useState<string[]>([]);
  const [isDrawingAnimation, setIsDrawingAnimation] = useState(false);
  const [lotteryDrawResults, setLotteryDrawResults] = useState<{
    participantId: string;
    participantName: string;
    lotteryNumber?: string;
    questionIds: string[];
    questionTitles: string[];
  }[] | null>(null);
  const [lotteryFeedback, setLotteryFeedback] = useState<string>('');
  const [lotteryPartSearch, setLotteryPartSearch] = useState('');
  const [lotteryPoolSearch, setLotteryPoolSearch] = useState('');

  // Excel Import Modal State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importValidation, setImportValidation] = useState<ImportValidationResult<ValidatedQuestionRow> | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [isImportDropdownOpen, setIsImportDropdownOpen] = useState(false);
  // Import Nomor Undian (pola & tampilan sama dengan Import Soal)
  const [isLotteryImportOpen, setIsLotteryImportOpen] = useState(false);
  const [lotteryImportValidation, setLotteryImportValidation] = useState<LotteryImportValidationResult | null>(null);
  const [lotteryImportFileName, setLotteryImportFileName] = useState('');
  const [isLotteryImporting, setIsLotteryImporting] = useState(false);
  const [confirmLotteryStarted, setConfirmLotteryStarted] = useState(false);
  const importDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (importDropdownRef.current && !importDropdownRef.current.contains(e.target as Node)) {
        setIsImportDropdownOpen(false);
      }
    };
    if (isImportDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isImportDropdownOpen]);

  // Add / Edit Form Modal (Cabang, Babak + 114 Surah Index)
  const allSurahs = useMemo(() => getAllSurahs(), []);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [deletingQuestion, setDeletingQuestion] = useState<Question | null>(null);
  const [pendingRelease, setPendingRelease] = useState<{
    participantId: string;
    participantNo: string;
    participantName: string;
    questionId: string;
    questionCode: string;
    questionLabel: string;
    stageName: string;
  } | null>(null);
  const [releaseError, setReleaseError] = useState('');
  const [isReleasing, setIsReleasing] = useState(false);
  const [isSavingQuestion, setIsSavingQuestion] = useState(false);
  const [formCode, setFormCode] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formSurah, setFormSurah] = useState('Maryam');
  const [formSurahNum, setFormSurahNum] = useState(19);
  const [formStartAyah, setFormStartAyah] = useState(1);
  const [formEndAyah, setFormEndAyah] = useState(15);
  const [formPageStart, setFormPageStart] = useState(305);
  const [formPageEnd, setFormPageEnd] = useState(306);
  const [allowManualPageOverride, setAllowManualPageOverride] = useState(false);
  const [formBranchName, setFormBranchName] = useState('');
  const [formStage, setFormStage] = useState('Penyisihan');
  const [formDesc, setFormDesc] = useState('');

  // Babak hanya dari cabang yang dipilih (nama babak berulang di tiap cabang)
  const formStageOptions = useMemo(
    () => stageNamesForBranch(activeStages, formBranchName),
    [activeStages, formBranchName]
  );
  const filterStageOptions = useMemo(
    () => stageNamesForBranch(stages, selectedBranch),
    [stages, selectedBranch]
  );
  const lotteryStageOptions = useMemo(
    () => stageNamesForBranch(stages, lotteryBranch),
    [stages, lotteryBranch]
  );

  // Ganti cabang di formulir: babak yang tidak dimiliki cabang baru diganti babak pertama cabang itu
  useEffect(() => {
    if (!isAddModalOpen) return;
    if (editingQuestion && editingQuestion.stageName === formStage && editingQuestion.branchName === formBranchName) return;
    if (formStageOptions.length > 0 && !formStageOptions.includes(formStage)) {
      setFormStage(formStageOptions[0]);
    }
  }, [formBranchName, formStageOptions, isAddModalOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ganti cabang di filter: babak yang tidak ada di cabang itu dikembalikan ke "Semua Babak"
  useEffect(() => {
    if (selectedStage !== 'Semua Babak' && !filterStageOptions.includes(selectedStage)) {
      setSelectedStage('Semua Babak');
    }
  }, [filterStageOptions]); // eslint-disable-line react-hooks/exhaustive-deps
  const [formError, setFormError] = useState('');

  const selectedSurahInfo = useMemo(
    () => getSurah(Number(formSurahNum)) || findSurahByName(formSurah) || allSurahs[18],
    [formSurahNum, formSurah, allSurahs]
  );

  const liveMaqraValidation = useMemo(
    () =>
      validateMaqraRange({
        surahNumber: Number(formSurahNum),
        surahName: formSurah,
        startAyah: Number(formStartAyah),
        endAyah: Number(formEndAyah),
        pageStart: Number(formPageStart),
        pageEnd: Number(formPageEnd),
        allowManualPageOverride
      }),
    [formSurahNum, formSurah, formStartAyah, formEndAyah, formPageStart, formPageEnd, allowManualPageOverride]
  );

  // Filtered Questions
  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      const matchesSearch =
        q.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        q.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
        q.surahName.toLowerCase().includes(searchQuery.toLowerCase());
      const qBranch = q.branchName || q.branchAndLevel || '';
      const matchesBranch =
        selectedBranch === 'Semua Cabang' || isSameBranch(qBranch, selectedBranch);
      const matchesStage =
        selectedStage === 'Semua Babak' || q.stageName === selectedStage;
      return matchesSearch && matchesBranch && matchesStage;
    });
  }, [questions, searchQuery, selectedBranch, selectedStage]);

  // Assigned Maqra Rows for Tab 2 (Setiap satu maqra satu baris)
  // Jumlah lembar penilaian per maqra. Maqra yang sudah dipakai lembar penilaian terkunci rentangnya (aturan database).
  const sheetsByQuestion = useMemo(() => {
    const map = new Map<string, number>();
    assessments.forEach((a) => {
      if (!a.questionId) return;
      if (currentTenant && a.tenantId !== currentTenant.id) return;
      map.set(a.questionId, (map.get(a.questionId) || 0) + 1);
    });
    return map;
  }, [assessments, currentTenant]);
  const editSheetCount = editingQuestion ? sheetsByQuestion.get(editingQuestion.id) || 0 : 0;
  const [correctingRange, setCorrectingRange] = useState(false);
  const [correctionReason, setCorrectionReason] = useState('');
  const placementLocked = editSheetCount > 0;
  const editingStageFinalized = Boolean(
    editingQuestion &&
      stages.some(
        (st) =>
          st.isFinalized &&
          (st.id === editingQuestion.stageId ||
            (st.name === editingQuestion.stageName && (!st.branchName || st.branchName === editingQuestion.branchName)))
      )
  );
  const rangeLocked = placementLocked && !correctingRange;

  const assignedMaqraRows = useMemo(() => {
    interface MaqraRowItem {
      rowKey: string;
      participantId: string;
      participantNo: string;
      participantName: string;
      kafilahName: string;
      branchName: string;
      levelName: string;
      stageName: string;
      questionId: string;
      questionCode: string;
      questionTitle: string;
      surahDisplay: string;
      pageDisplay: string;
      questionObj?: Question;
    }

    const rows: MaqraRowItem[] = [];

    participants.forEach((p) => {
      if (p.assignedQuestions && p.assignedQuestions.length > 0) {
        p.assignedQuestions.forEach((aq, idx) => {
          const qObj = questions.find((q) => q.id === aq.questionId);
          const code = aq.code || qObj?.code || `MQ-${idx + 1}`;
          const title = aq.title || qObj?.title || 'Maqra Tilawah';
          const surah = aq.surahName
            ? `QS. ${aq.surahName} [${aq.surahNumber || ''}]: ${aq.startAyah || 1} - ${aq.endAyah || 1}`
            : qObj
            ? `QS. ${qObj.surahName} [${qObj.surahNumber}]: ${qObj.startAyah} - ${qObj.endAyah}`
            : '';
          const pStart = aq.pageStart || qObj?.pageStart || aq.pageNumber || qObj?.pageNumber || 1;
          const pEnd = aq.pageEnd || qObj?.pageEnd || aq.pageNumber || qObj?.pageNumber || pStart;
          const pageDisplay = pStart !== pEnd ? `Hal. ${pStart} - ${pEnd}` : `Hal. ${pStart}`;

          rows.push({
            rowKey: `${p.id}-${aq.questionId}-${idx}`,
            participantId: p.id,
            participantNo: p.lotteryNumber || p.participantId,
            participantName: p.name,
            kafilahName: p.kafilahName,
            branchName: p.branchName,
            levelName: p.levelName || '',
            stageName: aq.stageName || p.stageName,
            questionId: aq.questionId,
            questionCode: code,
            questionTitle: title,
            surahDisplay: surah,
            pageDisplay,
            questionObj: qObj
          });
        });
      } else if (p.questionId) {
        const qObj = questions.find((q) => q.id === p.questionId);
        const code = qObj?.code || 'MQ-01';
        const title = p.assignedMaqra || qObj?.title || 'Maqra Tilawah';
        const surah = qObj
          ? `QS. ${qObj.surahName} [${qObj.surahNumber}]: ${qObj.startAyah} - ${qObj.endAyah}`
          : '';
        const pStart = qObj?.pageStart || p.pageNumber || qObj?.pageNumber || 1;
        const pEnd = qObj?.pageEnd || p.pageNumber || qObj?.pageNumber || pStart;
        const pageDisplay = pStart !== pEnd ? `Hal. ${pStart} - ${pEnd}` : `Hal. ${pStart}`;

        rows.push({
          rowKey: `${p.id}-${p.questionId}-single`,
          participantId: p.id,
          participantNo: p.lotteryNumber || p.participantId,
          participantName: p.name,
          kafilahName: p.kafilahName,
          branchName: p.branchName,
          levelName: p.levelName || '',
          stageName: p.stageName,
          questionId: p.questionId,
          questionCode: code,
          questionTitle: title,
          surahDisplay: surah,
          pageDisplay,
          questionObj: qObj
        });
      }
    });

    return rows.filter((r) => {
      const matchesSearch =
        r.participantName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.participantNo.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.questionCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.questionTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.kafilahName.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesBranch =
        selectedBranch === 'Semua Cabang' || isSameBranch(r.branchName, selectedBranch);
      const matchesStage =
        selectedStage === 'Semua Babak' || r.stageName === selectedStage;
      return matchesSearch && matchesBranch && matchesStage;
    });
  }, [participants, questions, searchQuery, selectedBranch, selectedStage]);
  type AssignRow = (typeof assignedMaqraRows)[number];
  const [editAssign, setEditAssign] = useState<AssignRow | null>(null);
  const [addAssignOpen, setAddAssignOpen] = useState(false);
  const [addAssignParticipant, setAddAssignParticipant] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState('');
  const sharedCountOf = (row: AssignRow) =>
    new Set(assignedMaqraRows.filter((r) => r.questionId === row.questionId && r.participantId !== row.participantId).map((r) => r.participantId)).size;

  // Pages list for active preview question — derived from 114-surah 604-page Mushaf index when valid
  const previewPages = useMemo(() => {
    if (!previewQuestion) return [];
    try {
      const computed = pagesForRange(
        previewQuestion.surahNumber,
        previewQuestion.startAyah,
        previewQuestion.endAyah
      );
      if (computed.pages.length > 0) {
        return computed.pages;
      }
    } catch {
      // Fallback to stored pageStart..pageEnd only if surah/ayah is out of bounds
    }
    if (previewQuestion.pageNumbers && previewQuestion.pageNumbers.length > 0) {
      return previewQuestion.pageNumbers;
    }
    const start = previewQuestion.pageStart || previewQuestion.pageNumber || 1;
    const end = previewQuestion.pageEnd || previewQuestion.pageNumber || start;
    const pages: number[] = [];
    for (let p = Math.min(start, end); p <= Math.max(start, end); p++) {
      pages.push(p);
    }
    return pages.length > 0 ? pages : [previewQuestion.pageNumber];
  }, [previewQuestion]);

  // Participants filtered for lottery (by Stage + Branch)
  const eligibleLotteryParticipants = useMemo(() => {
    return participants.filter((p) => {
      const matchStage = !lotteryStage || p.stageName === lotteryStage;
      const matchBranch =
        lotteryBranch === 'Semua Cabang' || isSameBranch(p.branchName, lotteryBranch);
      return matchStage && matchBranch;
    });
  }, [participants, lotteryStage, lotteryBranch]);

  // Babak yang benar-benar diundi (milik cabang terpilih)
  const lotteryStageObj = useMemo(() => {
    if (!lotteryStage || lotteryBranch === 'Semua Cabang') return undefined;
    const branch = cabangList.find((c) => isSameBranch(c.name, lotteryBranch));
    return resolveStageForBranch(stages, {
      tenantId: currentTenant.id,
      stageName: lotteryStage,
      branchId: branch?.id,
      branchName: lotteryBranch
    });
  }, [stages, cabangList, lotteryStage, lotteryBranch, currentTenant.id]);

  /**
   * Alasan soal tidak bisa diundi, memakai aturan yang sama dengan server (draw_lottery_server):
   * status harus Aktif dan soal harus tertaut ke babak milik cabang yang diundi.
   * String kosong = boleh diundi.
   */
  const lotteryQuestionBlockReason = (q: Question): string => {
    if (q.status !== 'Aktif') return `Status soal "${q.status}" (harus Aktif)`;
    if (lotteryStageObj && q.stageId && !isSameStageId(q.stageId, lotteryStageObj.id)) {
      const linked = stages.find((s) => isSameStageId(s.id, q.stageId));
      return linked?.branchName && !isSameBranch(linked.branchName, lotteryBranch)
        ? `Tertaut ke babak ${linked.name} milik cabang ${linked.branchName}`
        : 'Tertaut ke babak lain';
    }
    return '';
  };

  // Soal sesuai nama babak & cabang, dipisah menjadi yang bisa diundi dan yang tidak
  const lotteryQuestionCandidates = useMemo(() => {
    return questions.filter((q) => {
      const matchStage = !lotteryStage || q.stageName === lotteryStage;
      const qBranch = q.branchName || q.branchAndLevel || '';
      const matchBranch =
        lotteryBranch === 'Semua Cabang' || isSameBranch(qBranch, lotteryBranch);
      return matchStage && matchBranch && q.status !== 'Nonaktif';
    });
  }, [questions, lotteryStage, lotteryBranch]);

  const eligibleLotteryQuestions = useMemo(
    () => lotteryQuestionCandidates.filter((q) => !lotteryQuestionBlockReason(q)),
    [lotteryQuestionCandidates, lotteryStageObj, stages] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const blockedLotteryQuestions = useMemo(
    () =>
      lotteryQuestionCandidates
        .map((q) => ({ question: q, reason: lotteryQuestionBlockReason(q) }))
        .filter((x) => x.reason),
    [lotteryQuestionCandidates, lotteryStageObj, stages] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Pilihan pool hanya boleh berisi soal yang benar-benar bisa diundi
  useEffect(() => {
    const allowed = new Set(eligibleLotteryQuestions.map((q) => q.id));
    if (selectedQuestionPoolIds.some((id) => !allowed.has(id))) {
      setSelectedQuestionPoolIds((prev) => prev.filter((id) => allowed.has(id)));
    }
  }, [eligibleLotteryQuestions, selectedQuestionPoolIds]);

  // Pesan galat undian lama dibuang setiap kali pengaturan undian berubah
  useEffect(() => {
    setLotteryFeedback('');
  }, [lotteryStage, lotteryBranch, lotteryDrawMode, lotteryQuestionsPerParticipant]);

  // Initialize lottery participant & question pool selection when opening modal
  const handleOpenLotteryWorkflow = () => {
    setSelectedParticipantIds(eligibleLotteryParticipants.map((p) => p.id));
    setSelectedQuestionPoolIds(eligibleLotteryQuestions.map((q) => q.id));
    setLotteryDrawResults(null);
    setLotteryFeedback('');
    setLotteryPartSearch('');
    setLotteryPoolSearch('');
    setIsLotteryModalOpen(true);
  };

  const syncLotteryPoolsOnFilterChange = (newStage: string, newBranch: string) => {
    const newParts = participants.filter((p) => {
      const matchStage = !newStage || p.stageName === newStage;
      const matchBranch = newBranch === 'Semua Cabang' || isSameBranch(p.branchName, newBranch);
      return matchStage && matchBranch;
    });
    const newQs = questions.filter((q) => {
      const matchStage = !newStage || q.stageName === newStage;
      const qBranch = q.branchName || q.branchAndLevel || '';
      const matchBranch = newBranch === 'Semua Cabang' || isSameBranch(qBranch, newBranch);
      return matchStage && matchBranch && q.status !== 'Nonaktif';
    });
    setSelectedParticipantIds(newParts.map((p) => p.id));
    setSelectedQuestionPoolIds(newQs.map((q) => q.id));
  };

  const handleToggleSelectAllParticipants = () => {
    if (selectedParticipantIds.length === eligibleLotteryParticipants.length) {
      setSelectedParticipantIds([]);
    } else {
      setSelectedParticipantIds(eligibleLotteryParticipants.map((p) => p.id));
    }
  };

  const handleToggleParticipant = (id: string) => {
    setSelectedParticipantIds((prev) =>
      prev.includes(id) ? prev.filter((pId) => pId !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllQuestions = () => {
    if (selectedQuestionPoolIds.length === eligibleLotteryQuestions.length) {
      setSelectedQuestionPoolIds([]);
    } else {
      setSelectedQuestionPoolIds(eligibleLotteryQuestions.map((q) => q.id));
    }
  };

  const handleToggleQuestionPool = (id: string) => {
    setSelectedQuestionPoolIds((prev) =>
      prev.includes(id) ? prev.filter((qId) => qId !== id) : [...prev, id]
    );
  };

  // Run draw simulation using unbiased Fisher-Yates shuffle / server draw
  const handleExecuteDraw = async () => {
    if (selectedParticipantIds.length === 0) {
      setLotteryFeedback('Pilih setidaknya 1 peserta untuk diundi.');
      return;
    }
    if (lotteryDrawMode !== 'lottery_number' && selectedQuestionPoolIds.length === 0) {
      setLotteryFeedback('Pilih setidaknya 1 soal (maqra) dalam Pool Soal untuk diundi.');
      return;
    }

    const selectedParts = participants.filter((p) => selectedParticipantIds.includes(p.id));
    const unverifiedPart = selectedParts.find(
      (p) => p.verificationStatus && p.verificationStatus !== 'Diverifikasi'
    );
    if (unverifiedPart) {
      setLotteryFeedback(
        `PARTICIPANT_NOT_VERIFIED: Peserta "${unverifiedPart.name}" (${unverifiedPart.participantId}) belum diverifikasi berkasnya (status: ${unverifiedPart.verificationStatus}). Verifikasi berkas terlebih dahulu di menu Kafilah & Peserta.`
      );
      return;
    }

    setIsDrawingAnimation(true);
    setLotteryFeedback('');

    try {
      const drawRes = await drawLotteryServer({
        stageName: lotteryStage,
        branchName: lotteryBranch !== 'Semua Cabang' ? lotteryBranch : undefined,
        participantIds: selectedParticipantIds,
        questionPoolIds: selectedQuestionPoolIds,
        questionsPerParticipant: lotteryQuestionsPerParticipant,
        drawMode: lotteryDrawMode
      });

      if (!drawRes.success) {
        setLotteryFeedback(drawRes.message);
        setIsDrawingAnimation(false);
        return;
      }

      setLotteryDrawResults(drawRes.results || []);
      setIsDrawingAnimation(false);
    } catch (err) {
      setLotteryFeedback(err instanceof Error ? err.message : 'Gagal mengeksekusi undian');
      setIsDrawingAnimation(false);
    }
  };

  // Confirm and persist draw to MTQ Context — 100% IDENTICAL to preview, NO re-randomization!
  const handleConfirmPersistDraw = () => {
    if (!lotteryDrawResults || lotteryDrawResults.length === 0) return;

    const res = commitLotteryDrawResults(lotteryDrawResults, lotteryStage, {
      questionPoolIds: selectedQuestionPoolIds,
      branchName: lotteryBranch !== 'Semua Cabang' ? lotteryBranch : undefined,
    });

    if (res.success) {
      setIsLotteryModalOpen(false);
      setLotteryDrawResults(null);
      setFeedbackMessage({ type: 'success', text: res.message });
    } else {
      setLotteryFeedback(res.message);
    }
  };

  // Open Add Question
  const handleOpenAdd = () => {
    const defaultCabang = activeCabangList[0]?.name || cabangList[0]?.name || '';
    const defaultStage =
      stageNamesForBranch(activeStages, defaultCabang)[0] || activeStages[0]?.name || 'Penyisihan';

    setEditingQuestion(null);
    setCorrectingRange(false);
    setCorrectionReason('');
    setFormCode(`MQ-TLW-${String(questions.length + 1).padStart(2, '0')}`);
    setFormTitle('Maqra Baru: QS. Maryam [19]: 1 - 15');
    setFormSurah('Maryam');
    setFormSurahNum(19);
    setFormStartAyah(1);
    setFormEndAyah(15);
    setFormPageStart(305);
    setFormPageEnd(306);
    setAllowManualPageOverride(false);
    setFormBranchName(defaultCabang);
    setFormStage(defaultStage);
    setFormDesc('');
    setFormError('');
    setIsAddModalOpen(true);
  };

  // Open Edit Question
  const handleOpenEdit = (q: Question) => {
    const matchedCabang =
      q.branchName ||
      cabangList.find((c) => q.branchAndLevel.includes(c.name))?.name ||
      q.branchAndLevel ||
      activeCabangList[0]?.name ||
      'Tilawah Dewasa Putra';

    const resolvedSurah = getSurah(q.surahNumber) || findSurahByName(q.surahName);
    const check = validateMaqraRange({
      surahNumber: resolvedSurah?.number || q.surahNumber,
      surahName: resolvedSurah?.nameLatin || q.surahName,
      startAyah: q.startAyah,
      endAyah: q.endAyah,
      pageStart: q.pageStart || q.pageNumber,
      pageEnd: q.pageEnd || q.pageNumber,
      allowManualPageOverride: true
    });

    setEditingQuestion(q);
    setCorrectingRange(false);
    setCorrectionReason('');
    setFormCode(q.code);
    setFormTitle(q.title);
    setFormSurah(resolvedSurah?.nameLatin || q.surahName);
    setFormSurahNum(resolvedSurah?.number || q.surahNumber);
    setFormStartAyah(q.startAyah);
    setFormEndAyah(q.endAyah);
    setFormPageStart(q.pageStart || q.pageNumber);
    setFormPageEnd(q.pageEnd || q.pageNumber);
    setAllowManualPageOverride(check.warnings.length > 0);
    setFormBranchName(matchedCabang);
    setFormStage(q.stageName);
    setFormDesc(q.description || '');
    setFormError('');
    setIsAddModalOpen(true);
  };

  const syncCalculatedPages = (nextSurahNum: number, nextStartAyah: number, nextEndAyah: number) => {
    if (allowManualPageOverride) return;
    try {
      const range = pagesForRange(nextSurahNum, nextStartAyah, nextEndAyah);
      setFormPageStart(range.pageStart);
      setFormPageEnd(range.pageEnd);
    } catch {
      // Keep current page inputs if ayah is temporarily out of range while typing
    }
  };

  // Save Add / Edit
  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (isSavingQuestion) return;

    if (!formCode || !formTitle) {
      setFormError('Kode dan Judul Maqra wajib diisi.');
      return;
    }

    // Maqra yang sudah dipakai lembar penilaian: hanya kode, judul, dan catatan yang disimpan.
    if (editingQuestion && rangeLocked) {
      setIsSavingQuestion(true);
      const res = await updateQuestion(editingQuestion.id, {
        code: formCode.toUpperCase(),
        title: formTitle,
        description: formDesc
      });
      setIsSavingQuestion(false);
      if (res && !res.success) {
        setFormError(`Gagal menyimpan: ${plainErrorMessage(res.message)}`);
        return;
      }
      setFeedbackMessage({ type: 'success', text: `Soal ${formCode.toUpperCase()} berhasil diperbarui.` });
      setIsAddModalOpen(false);
      return;
    }

    const validation = validateMaqraRange({
      surahNumber: Number(formSurahNum),
      surahName: formSurah,
      startAyah: Number(formStartAyah),
      endAyah: Number(formEndAyah),
      pageStart: Number(formPageStart),
      pageEnd: Number(formPageEnd),
      allowManualPageOverride
    });

    if (!validation.valid) {
      setFormError(validation.errors.join(' '));
      return;
    }

    const startP = allowManualPageOverride ? Number(formPageStart) : validation.computedPageStart;
    const endP = allowManualPageOverride ? Number(formPageEnd) : validation.computedPageEnd;
    const pageNums: number[] = [];
    for (let p = startP; p <= endP; p++) {
      pageNums.push(p);
    }

    // v1.6.1: koreksi rentang maqra yang sudah dinilai (alasan wajib, tercatat di Log Aktivitas)
    if (editingQuestion && placementLocked && correctingRange) {
      if (correctionReason.trim().length < 5) {
        setFormError('Alasan koreksi wajib diisi (minimal 5 huruf).');
        return;
      }
      const rangeChanged =
        Number(formSurahNum) !== editingQuestion.surahNumber ||
        Number(formStartAyah) !== editingQuestion.startAyah ||
        Number(formEndAyah) !== editingQuestion.endAyah ||
        startP !== (editingQuestion.pageStart || editingQuestion.pageNumber) ||
        endP !== (editingQuestion.pageEnd || editingQuestion.pageNumber);
      setIsSavingQuestion(true);
      if (rangeChanged) {
        const corr = await correctQuestionRange(
          editingQuestion.id,
          { surahNumber: Number(formSurahNum), surahName: formSurah, startAyah: Number(formStartAyah), endAyah: Number(formEndAyah), pageStart: startP, pageEnd: endP },
          correctionReason
        );
        if (!corr.success) {
          setIsSavingQuestion(false);
          setFormError(corr.message);
          return;
        }
      }
      const res = await updateQuestion(editingQuestion.id, { code: formCode.toUpperCase(), title: formTitle, description: formDesc });
      setIsSavingQuestion(false);
      if (res && !res.success) {
        setFormError(`Gagal menyimpan: ${plainErrorMessage(res.message)}`);
        return;
      }
      setFeedbackMessage({ type: 'success', text: `Soal ${formCode.toUpperCase()} berhasil dikoreksi.` });
      setIsAddModalOpen(false);
      return;
    }

    if (!formStage) {
      setFormError(
        `Cabang "${formBranchName}" belum memiliki babak. Buat babaknya di Master Data & Rubrik > Babak Musabaqah.`
      );
      return;
    }

    const matchedBranch = cabangList.find((c) => c.name === formBranchName);
    const combinedBranchAndLevel = formBranchName;

    setIsSavingQuestion(true);
    let persisted: Awaited<ReturnType<typeof updateQuestion>>;
    if (editingQuestion) {
      persisted = await updateQuestion(editingQuestion.id, {
        code: formCode.toUpperCase(),
        title: formTitle,
        surahName: validation.surahNameLatin || formSurah,
        surahNumber: validation.surahNumber || Number(formSurahNum),
        startAyah: Number(formStartAyah),
        endAyah: Number(formEndAyah),
        pageNumber: startP,
        pageStart: startP,
        pageEnd: endP,
        pageNumbers: pageNums,
        branchId: matchedBranch?.id,
        branchName: formBranchName,
        branchAndLevel: combinedBranchAndLevel,
        stageName: formStage,
        status: 'Aktif',
        description: formDesc
      });
    } else {
      persisted = await addQuestion({
        code: formCode.toUpperCase(),
        title: formTitle,
        surahName: validation.surahNameLatin || formSurah,
        surahNumber: validation.surahNumber || Number(formSurahNum),
        startAyah: Number(formStartAyah),
        endAyah: Number(formEndAyah),
        pageNumber: startP,
        pageStart: startP,
        pageEnd: endP,
        pageNumbers: pageNums,
        branchId: matchedBranch?.id,
        branchName: formBranchName,
        branchAndLevel: combinedBranchAndLevel,
        stageName: formStage,
        status: 'Aktif',
        description: formDesc
      });
    }
    setIsSavingQuestion(false);
    if (persisted && !persisted.success) {
      setFormError(`Gagal menyimpan: ${plainErrorMessage(persisted.message)}`);
      return;
    }
    setFeedbackMessage({
      type: 'success',
      text: editingQuestion
        ? `Soal ${formCode.toUpperCase()} berhasil diperbarui.`
        : `Soal ${formCode.toUpperCase()} berhasil ditambahkan.`
    });
    setIsAddModalOpen(false);
  };

  // Excel Import handlers
  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const rows = await parseWorkbookToRows(buffer, QUESTION_IMPORT_HEADERS);
      if (rows.length === 0) {
        setImportValidation(null);
        setFeedbackMessage({ type: 'error', text: 'Berkas tidak berisi baris data soal.' });
        return;
      }
      const validation = validateQuestionImportRows(rows, {
        cabangList,
        stages,
        existingQuestions: questions,
        tenantId: currentTenant.id
      });
      setImportValidation(validation);
    } catch (err) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file Excel Bank Soal.'
      });
    }
  };

  const handleCommitExcelImport = async () => {
    if (!importValidation || importValidation.validRows.length === 0) return;
    setIsImporting(true);
    try {
      const res = await importQuestionsBatch(importValidation.validRows);
      const errDetail = res.errors.length > 0 ? ` (${res.errors.slice(0, 2).join('; ')})` : '';
      setFeedbackMessage({
        type: res.succeeded > 0 && res.failed === 0 ? 'success' : 'error',
        text: `Berhasil mengimpor ${res.succeeded} dari ${res.total} soal / maqra.${res.failed > 0 ? ` Gagal: ${res.failed}${errDetail}` : ''}`
      });
      if (res.succeeded > 0 && res.failed === 0) {
        setIsImportModalOpen(false);
        setImportValidation(null);
        setImportFileName('');
      }
    } finally {
      setIsImporting(false);
    }
  };

  // ---- Import Nomor Undian ----
  const handleLotteryFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLotteryImportFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const rows = await parseWorkbookToRows(buffer, LOTTERY_IMPORT_HEADERS);
      if (rows.length === 0) {
        setLotteryImportValidation(null);
        setFeedbackMessage({ type: 'error', text: 'Berkas tidak berisi baris data nomor undian.' });
        return;
      }
      setLotteryImportValidation(
        validateLotteryImportRows(rows, {
          cabangList,
          stages,
          stageParticipations,
          participants: rawParticipants,
          tenantId: currentTenant.id
        })
      );
    } catch (err) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file Excel nomor undian.'
      });
    }
  };

  // Babak yang penilaiannya sudah berjalan (perubahan nomor undian = koreksi; perlu konfirmasi)
  const lotteryImportStartedStages = useMemo(() => {
    if (!lotteryImportValidation) return [] as string[];
    const ids = Array.from(new Set(lotteryImportValidation.validRows.map((r) => r.stageId)));
    return ids
      .filter((stageId) => {
        const spIds = new Set(
          lotteryImportValidation.validRows.filter((r) => r.stageId === stageId).map((r) => r.stageParticipationId)
        );
        const st = stages.find((x) => x.id === stageId);
        return assessments.some(
          (a) =>
            a.tenantId === currentTenant.id &&
            (a.stageId === stageId ||
              (st && a.stageName === st.name && stageParticipations.some((sp) => spIds.has(sp.id) && sp.participantId === a.participantId)))
        );
      })
      .map((stageId) => {
        const r = lotteryImportValidation.validRows.find((x) => x.stageId === stageId)!;
        return `${r.stageName} (${r.branchName})`;
      });
  }, [lotteryImportValidation, stages, assessments, stageParticipations, currentTenant.id]);

  const handleCommitLotteryImport = async () => {
    if (!lotteryImportValidation || lotteryImportValidation.validRows.length === 0) return;
    if (lotteryImportStartedStages.length > 0 && !confirmLotteryStarted) {
      setConfirmLotteryStarted(true);
      return;
    }
    setConfirmLotteryStarted(false);
    setIsLotteryImporting(true);
    try {
      const res = await importLotteryNumbersBatch(lotteryImportValidation.validRows);
      const errDetail = res.errors.length > 0 ? ` (${res.errors.slice(0, 2).join('; ')})` : '';
      setFeedbackMessage({
        type: res.succeeded > 0 && res.failed === 0 ? 'success' : 'error',
        text: `Berhasil mengimpor ${res.succeeded} dari ${res.total} nomor undian.${res.failed > 0 ? ` Gagal: ${res.failed}${errDetail}` : ''}`
      });
      if (res.succeeded > 0 && res.failed === 0) {
        setIsLotteryImportOpen(false);
        setLotteryImportValidation(null);
        setLotteryImportFileName('');
      }
    } finally {
      setIsLotteryImporting(false);
    }
  };

  // Open Single Question Manual Assignment (P0-03: 3D relational filter for candidate participants)
  // Label lama "Cabang Jenjang": ambil cabang terdaftar dengan awalan terpanjang yang cocok
  const legacyBranchOf = (label?: string) => {
    const matches = cabangList
      .map((c) => c.name)
      .filter((name) => isLegacyBranchLabelOf(label, name))
      .sort((a, b) => b.length - a.length);
    return matches[0] || label || '';
  };

  // Calon penerima soal: hanya peserta di cabang & babak soal itu, urut nama A–Z
  const getManualAssignCandidates = (q: Question) =>
    sortParticipantsByName(
      participants.filter((p) => {
        const sameBranch =
          q.branchId && p.branchId
            ? q.branchId === p.branchId
            : q.branchName
            ? isSameBranch(p.branchName, q.branchName)
            : isSameBranch(p.branchName, legacyBranchOf(q.branchAndLevel));
        const sameStage = !q.stageName || p.stageName === q.stageName;
        return sameBranch && sameStage;
      })
    );

  const manualAssignCandidates = useMemo(
    () => (manualAssignQuestion ? getManualAssignCandidates(manualAssignQuestion) : []),
    [manualAssignQuestion, participants] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    setPreviewZoom(100);
  }, [previewQuestion]);

  const handleOpenManualAssign = (q: Question) => {
    setManualAssignQuestion(q);
    setManualAssignSearch('');
    const candidates = getManualAssignCandidates(q);
    const firstEligible = candidates.find((p) => {
      const existingStageQIds = (p.assignedQuestions || [])
        .filter((aq) => !aq.stageName || aq.stageName === q.stageName)
        .map((aq) => aq.questionId);
      return validateMaqraAssignmentForParticipant(p, q, q.stageName, existingStageQIds).valid;
    });
    setTargetParticipantId(firstEligible?.id || '');
    setManualAssignFeedback(null);
  };

  const handleAddQuestionToParticipant = () => {
    if (!manualAssignQuestion || !targetParticipantId) return;

    const targetPart = participants.find((p) => p.id === targetParticipantId);
    if (!targetPart) return;

    const res = addQuestionToParticipant(
      targetParticipantId,
      manualAssignQuestion.id,
      manualAssignQuestion.stageName
    );

    if (res.success) {
      setManualAssignFeedback({
        type: 'success',
        message: res.message
      });
    } else {
      setManualAssignFeedback({
        type: 'error',
        message: res.message
      });
    }
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Bank Soal & Maqra"
        description="Maqra per cabang dan babak, penetapan, serta undian."
        actions={
          <>
            {/* Unified Single Import Dropdown Button (Item 11) */}
          <div className="relative" ref={importDropdownRef}>
            <button
              type="button"
              onClick={() => setIsImportDropdownOpen(!isImportDropdownOpen)}
              data-testid="import-dropdown-btn"
              className={ui.btnSecondary}
            >
              <Upload className="w-4 h-4" />
              <span>Import</span>
              <ChevronDown className="w-4 h-4 text-slate-500" />
            </button>

            {isImportDropdownOpen && (
              <div className="absolute left-0 lg:left-auto lg:right-0 mt-1.5 w-60 bg-white rounded-md shadow-lg border border-slate-200 py-1.5 z-40" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="open-question-import-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    setImportValidation(null);
                    setImportFileName('');
                    setIsImportModalOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Import Soal Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="download-question-template-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    downloadQuestionExcelTemplate({ cabangList, stages });
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>Download Template Soal</span>
                </button>
                <div className="my-1.5 border-t border-slate-100" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  data-testid="open-lottery-import-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    setLotteryImportValidation(null);
                    setLotteryImportFileName('');
                    setConfirmLotteryStarted(false);
                    setIsLotteryImportOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Import Nomor Undian (.xlsx)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="download-lottery-template-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    void downloadLotteryExcelTemplate({
                      stages,
                      stageParticipations,
                      participants: rawParticipants,
                      tenantId: currentTenant.id,
                      branchName: selectedBranch !== 'Semua Cabang' ? selectedBranch : undefined,
                      stageName: selectedStage !== 'Semua Babak' ? selectedStage : undefined
                    });
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>Download Template Undian</span>
                </button>
              </div>
            )}
          </div>

          <button
            onClick={handleOpenLotteryWorkflow}
            data-testid="open-lottery-modal-btn"
            className={ui.btnSecondary}
          >
            <Shuffle className="w-4 h-4" />
            <span>Undian</span>
          </button>

          <button
            onClick={handleOpenAdd}
            data-testid="add-question-btn"
            className={ui.btnPrimary}
          >
            <Plus className="w-4 h-4" />
            <span>Tambah</span>
          </button>
          </>
        }
      />

      {/* Feedback Banner */}
      {feedbackMessage && (
        <div
          className={`px-4 py-3 rounded-lg border flex items-center justify-between text-[13px] font-medium ${
            feedbackMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-700" />
            )}
            <span>{feedbackMessage.text}</span>
          </div>
          <button
            onClick={() => setFeedbackMessage(null)}
            aria-label="Tutup pesan"
            className="p-2 -m-1 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Tabs Navigation */}
      <div>
        <Tabs
          ariaLabel="Bagian Bank Soal & Undian"
          activeTab={activeTab}
          onChange={(id) =>
            setActiveTab(id as 'daftar_soal' | 'penetapan_soal' | 'nomor_undian' | 'riwayat_undian')
          }
          items={[
            { id: 'daftar_soal', label: 'Daftar Maqra' },
            { id: 'penetapan_soal', label: 'Penetapan' },
            { id: 'nomor_undian', label: 'Nomor Undian', testId: 'tab-nomor-undian' },
            { id: 'riwayat_undian', label: 'Riwayat Undian', testId: 'tab-riwayat-undian' }
          ]}
        />
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-[2] min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Cari di tab ini"
            placeholder={
              activeTab === 'daftar_soal'
                ? 'Cari kode, surah, atau judul'
                : activeTab === 'penetapan_soal'
                ? 'Cari peserta, nomor undian, atau kode maqra'
                : activeTab === 'nomor_undian'
                ? 'Cari peserta, kode, kafilah, atau nomor undian'
                : 'Cari babak, cabang, atau peserta'
            }
            className={`${ui.input} pl-9 pr-4`}
          />
        </div>

        <select aria-label="Filter cabang"
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
          className={`${ui.control} flex-1 min-w-[170px] cursor-pointer`}
        >
          <option value="Semua Cabang">Semua Cabang</option>
          {cabangList.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>

        <select aria-label="Filter babak"
          value={selectedStage}
          onChange={(e) => setSelectedStage(e.target.value)}
          className={`${ui.control} flex-1 min-w-[150px] cursor-pointer`}
        >
          <option value="Semua Babak">Semua Babak</option>
          {filterStageOptions.map((name) => (
            <option key={name} value={name}>
              Babak {name}
            </option>
          ))}
        </select>

        {(searchQuery.trim() || selectedBranch !== 'Semua Cabang' || selectedStage !== 'Semua Babak') && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedBranch('Semua Cabang');
              setSelectedStage('Semua Babak');
            }}
            className="text-[13px] font-semibold text-slate-500 hover:text-slate-800 px-2.5 h-10 cursor-pointer transition-colors"
          >
            Reset
          </button>
        )}
      </div>

      {/* Tab 1: Questions Table */}
      {activeTab === 'daftar_soal' && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
          {/* Ponsel: kartu per maqra, aksi selalu terlihat */}
          <div className="md:hidden divide-y divide-slate-100" data-testid="bank-soal-mobile-cards">
            {filteredQuestions.length === 0 ? (
              <p className="p-8 text-center text-slate-500 text-[13px]">Tidak ada maqra yang cocok.</p>
            ) : (
              filteredQuestions.map((q, idx) => {
                const assignedCount = participants.filter(
                  (p) => p.questionId === q.id || !!p.assignedQuestions?.some((aq) => aq.questionId === q.id)
                ).length;
                const customTitle =
                  q.title && q.surahName && !q.title.toLowerCase().includes(q.surahName.toLowerCase()) ? q.title : '';
                return (
                  <div key={`m-${q.id}-${idx}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className={ui.codeChip}>{q.code}</span>
                        <p className="font-semibold text-sm text-slate-900 mt-1.5">{maqraFullLabel(q)}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {[customTitle, maqraPageLabel(q), q.branchName || q.branchAndLevel, q.stageName].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        {q.status === 'Perlu Verifikasi' ? (
                          <StatusPill tone="amber">Perlu verifikasi</StatusPill>
                        ) : assignedCount > 0 ? (
                          <StatusPill tone="green">Ditetapkan</StatusPill>
                        ) : (
                          <StatusPill tone="gray">Belum ditetapkan</StatusPill>
                        )}
                        {assignedCount > 0 && <p className="text-xs text-slate-500 mt-1">{assignedCount} peserta</p>}
                        {(sheetsByQuestion.get(q.id) || 0) > 0 && (
                          <p className="text-xs text-slate-500 mt-1 whitespace-nowrap inline-flex items-center gap-1" data-testid="maqra-locked-badge">
                            <Lock className="w-3 h-3" /> Terkunci · {sheetsByQuestion.get(q.id)} lembar
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button type="button" onClick={() => handleOpenManualAssign(q)} className={`${ui.btnSmall} !h-10`}>
                        Tetapkan
                      </button>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => setPreviewQuestion(q)} className={`${ui.iconBtn} !w-10 !h-10`} title="Pratinjau Mushaf" aria-label="Pratinjau Mushaf">
                          <Eye className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => handleOpenEdit(q)} className={`${ui.iconBtn} !w-10 !h-10`} title="Edit Maqra" aria-label="Edit Maqra">
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => setDeletingQuestion(q)} className={`${ui.iconBtnDanger} !w-10 !h-10`} title="Hapus Maqra" aria-label="Hapus Maqra">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <TableScroll className="hidden md:block">
            <table className="w-full text-left border-collapse min-w-[760px] text-[13px]">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 text-[11px] font-bold uppercase tracking-[0.05em]">
                <tr>
                  <th className="px-5 py-2.5 w-28 whitespace-nowrap">Kode</th>
                  <th className="px-4 py-2.5">Maqra</th>
                  <th className="px-4 py-2.5">Cabang · Babak</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Penetapan</th>
                  <th className="relative px-5 py-2.5"><span className="sr-only">Aksi</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {filteredQuestions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500">
                      Tidak ada maqra yang cocok.
                    </td>
                  </tr>
                ) : (
                  filteredQuestions.map((q, idx) => {
                    const assignedParts = participants.filter((p) => {
                      if (p.questionId === q.id) return true;
                      if (p.assignedQuestions?.some((aq) => aq.questionId === q.id)) return true;
                      return false;
                    });
                    const customTitle =
                      q.title && q.surahName && !q.title.toLowerCase().includes(q.surahName.toLowerCase()) ? q.title : '';
                    return (
                      <tr key={`${q.id}-${idx}`} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3">
                          <span className={ui.codeChip}>{q.code}</span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{maqraFullLabel(q)}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {[customTitle, maqraPageLabel(q)].filter(Boolean).join(' · ')}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-slate-800 whitespace-nowrap">{q.branchName || q.branchAndLevel}</p>
                          <p className="text-xs text-slate-500 mt-0.5">{q.stageName}</p>
                        </td>
                        <td className="px-4 py-3">
                          {q.status === 'Perlu Verifikasi' ? (
                            <StatusPill tone="amber">Perlu verifikasi</StatusPill>
                          ) : assignedParts.length > 0 ? (
                            <StatusPill tone="green">Ditetapkan</StatusPill>
                          ) : (
                            <StatusPill tone="gray">Belum ditetapkan</StatusPill>
                          )}
                          {assignedParts.length > 0 && (
                            <p className="text-xs text-slate-500 mt-1">{assignedParts.length} peserta</p>
                          )}
                          {(sheetsByQuestion.get(q.id) || 0) > 0 && (
                            <p className="text-xs text-slate-500 mt-1 whitespace-nowrap flex items-center gap-1" data-testid="maqra-locked-badge">
                              <Lock className="w-3 h-3" /> Terkunci · {sheetsByQuestion.get(q.id)} lembar
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenManualAssign(q)}
                              className={ui.btnSmall}
                              title="Tetapkan ke Peserta"
                            >
                              Tetapkan
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreviewQuestion(q)}
                              className={ui.iconBtn}
                              title="Pratinjau Mushaf"
                              aria-label="Pratinjau Mushaf"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(q)}
                              className={ui.iconBtn}
                              title="Edit Maqra"
                              aria-label="Edit Maqra"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingQuestion(q)}
                              className={ui.iconBtnDanger}
                              title="Hapus Maqra"
                              aria-label="Hapus Maqra"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}

      {/* Tab 2: Penetapan Soal Table (Satu Maqra Satu Baris) */}
      {activeTab === 'penetapan_soal' && (
        <div className="flex justify-end">
          <button type="button" onClick={() => setAddAssignOpen(true)} className={ui.btnSecondary} data-testid="assign-add">
            <Plus className="w-4 h-4" /> Tambah Maqra Peserta
          </button>
        </div>
      )}
      {activeTab === 'penetapan_soal' && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
          {/* Ponsel: kartu per penetapan */}
          <div className="md:hidden divide-y divide-slate-100" data-testid="penetapan-mobile-cards">
            {assignedMaqraRows.length === 0 ? (
              <p className="p-8 text-center text-slate-500 text-[13px]">Belum ada maqra yang ditetapkan.</p>
            ) : (
              assignedMaqraRows.map((row) => (
                <div key={`m-${row.rowKey}`} className="p-4 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <span className={`${ui.lotteryNo} text-[15px] leading-6`}>{row.participantNo || '—'}</span>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 leading-6">{row.participantName}</p>
                      <p className="text-xs text-slate-500">{[row.kafilahName, row.branchName, row.stageName].filter(Boolean).join(' · ')}</p>
                    </div>
                  </div>
                  <div className="bg-slate-50 rounded-md px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={ui.codeChip}>{row.questionCode}</span>
                      <span className="font-semibold text-[13px] text-slate-900">
                        {row.questionObj ? maqraFullLabel(row.questionObj) : row.questionTitle}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{(row.questionObj && maqraPageLabel(row.questionObj)) || row.pageDisplay}</p>
                  </div>
                  <div className="flex items-center justify-end gap-1">
                    {row.questionObj && (
                      <button type="button" onClick={() => setPreviewQuestion(row.questionObj!)} className={`${ui.iconBtn} !w-10 !h-10`} title="Pratinjau Mushaf" aria-label="Pratinjau Mushaf">
                        <Eye className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditAssign(row)}
                      className={`${ui.iconBtn} !w-10 !h-10`}
                      title="Ubah maqra peserta ini"
                      aria-label="Ubah maqra peserta ini"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReleaseError('');
                        setPendingRelease({
                          participantId: row.participantId,
                          participantNo: row.participantNo,
                          participantName: row.participantName,
                          questionId: row.questionId,
                          questionCode: row.questionCode,
                          questionLabel: row.questionObj ? maqraFullLabel(row.questionObj) : row.questionTitle,
                          stageName: row.stageName
                        });
                      }}
                      className={`${ui.iconBtnDanger} !w-10 !h-10`}
                      title="Lepas penetapan maqra"
                      aria-label="Lepas penetapan maqra"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <TableScroll className="hidden md:block">
            <table className="w-full text-left border-collapse min-w-[760px] text-[13px]">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 text-[11px] font-bold uppercase tracking-[0.05em]">
                <tr>
                  <th className="px-5 py-2.5 w-20 whitespace-nowrap">No.</th>
                  <th className="px-4 py-2.5 min-w-[200px]">Peserta</th>
                  <th className="px-4 py-2.5">Maqra</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Babak</th>
                  <th className="relative px-5 py-2.5 w-24"><span className="sr-only">Aksi</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {assignedMaqraRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500">
                      Belum ada maqra yang ditetapkan.
                    </td>
                  </tr>
                ) : (
                  assignedMaqraRows.map((row) => (
                    <tr key={row.rowKey} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3">
                        <span className={`${ui.lotteryNo} text-[15px]`}>{row.participantNo || '–'}</span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{row.participantName}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {row.kafilahName} · {row.branchName}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={ui.codeChip}>{row.questionCode}</span>
                          <span className="font-semibold text-slate-900">
                            {row.questionObj ? maqraFullLabel(row.questionObj) : row.questionTitle}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {(row.questionObj && maqraPageLabel(row.questionObj)) || row.pageDisplay}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{row.stageName}</td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {row.questionObj && (
                            <button
                              type="button"
                              onClick={() => setPreviewQuestion(row.questionObj!)}
                              className={ui.iconBtn}
                              title="Pratinjau Mushaf" aria-label="Pratinjau Mushaf">
                              <Eye className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditAssign(row)}
                            className={ui.iconBtn}
                            title="Ubah maqra peserta ini"
                            aria-label="Ubah maqra peserta ini"
                            data-testid="assign-edit"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReleaseError('');
                              setPendingRelease({
                                participantId: row.participantId,
                                participantNo: row.participantNo,
                                participantName: row.participantName,
                                questionId: row.questionId,
                                questionCode: row.questionCode,
                                questionLabel: row.questionObj ? maqraFullLabel(row.questionObj) : row.questionTitle,
                                stageName: row.stageName
                              });
                            }}
                            className={ui.iconBtnDanger}
                            title="Lepas penetapan maqra"
                            aria-label="Lepas penetapan maqra"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}

      {/* Tab: Nomor Undian per babak (atur manual) */}
      {activeTab === 'nomor_undian' && (
        <StageLotteryManualPanel branchName={selectedBranch} stageName={selectedStage} searchQuery={searchQuery} />
      )}

      {/* Tab 3: Riwayat & Audit Undian Maqra */}
      {activeTab === 'riwayat_undian' && (
        <div className="space-y-4">
          {lotteryDrawLogs.length === 0 ? (
            <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-slate-500 text-xs">
              Belum ada riwayat eksekusi undian maqra pada penyelenggaraan ini.
            </div>
          ) : (
            lotteryDrawLogs
              .filter((log) => {
                if (selectedBranch !== 'Semua Cabang' && log.branchName && log.branchName !== selectedBranch) {
                  return false;
                }
                if (selectedStage !== 'Semua Babak' && log.stageName !== selectedStage) {
                  return false;
                }
                if (!searchQuery.trim()) return true;
                const q = searchQuery.toLowerCase();
                return (
                  log.stageName.toLowerCase().includes(q) ||
                  (log.branchName || '').toLowerCase().includes(q) ||
                  (log.levelName || '').toLowerCase().includes(q) ||
                  log.actorName.toLowerCase().includes(q) ||
                  log.drawResults.some(
                    (r) =>
                      r.participantName.toLowerCase().includes(q) ||
                      r.assignedQuestionCodes.some((c) => c.toLowerCase().includes(q))
                  )
                );
              })
              .map((log) => (
                <div
                  key={log.id}
                  className="bg-white rounded-lg border border-slate-200 overflow-hidden"
                >
                  {/* Header Card */}
                  <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-xs font-bold">
                        Undian v{log.drawVersion}
                      </span>
                      <span className="font-bold text-xs text-slate-900">
                        Babak {log.stageName}
                      </span>
                      {log.branchName && (
                        <span className="text-xs px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 font-medium">
                          {log.branchName}
                        </span>
                      )}
                      {log.levelName && (
                        <span className="text-xs px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 font-medium">
                          {log.levelName}
                        </span>
                      )}
                      <span className="text-xs text-slate-500">
                        · {log.participantIds.length} Peserta · Mode:{' '}
                        <strong>
                          {log.drawMode === 'lottery_number'
                            ? 'Nomor Tampil Saja'
                            : log.drawMode === 'maqra'
                            ? 'Maqra Saja'
                            : 'Nomor & Maqra'}
                        </strong>
                      </span>
                      {log.seedSha256 && (
                        <span
                          className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded truncate max-w-[200px]"
                          title={`SHA-256 Seed: ${log.seedSha256}`}
                        >
                          SHA: {log.seedSha256.slice(0, 12)}...
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-500">
                      Oleh <span className="font-semibold text-slate-800">{log.actorName}</span> ·{' '}
                      {formatDateTimeWIB(log.createdAt)}
                    </div>
                  </div>

                  {/* Structured Results Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-500 bg-white text-xs font-semibold">
                          <th className="px-5 py-2.5 w-14">No</th>
                          <th className="px-5 py-2.5">Nama Peserta</th>
                          <th className="px-5 py-2.5">Kode Maqra Ditugaskan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {log.drawResults.map((r, i) => (
                          <tr
                            key={`${log.id}-${r.participantId}-${i}`}
                            className="hover:bg-slate-50/50 transition-colors"
                          >
                            <td className="px-5 py-2.5 text-slate-500">
                              {i + 1}
                            </td>
                            <td className="px-5 py-2.5 font-semibold text-slate-900">
                              {r.participantName}
                            </td>
                            <td className="px-5 py-2.5">
                              <div className="flex flex-wrap gap-1.5">
                                {r.assignedQuestionCodes.map((qt, qi) => (
                                  <span
                                    key={qi}
                                    className="text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80 px-2 py-0.5 rounded"
                                  >
                                    {qt}
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
          )}
        </div>
      )}

      {/* Manual Multi-Question Assignment Modal */}
      {manualAssignQuestion && (() => {
        const q = manualAssignQuestion;
        const sameStageItems = (p: (typeof participants)[number]) =>
          (p.assignedQuestions || []).filter((aq) => !aq.stageName || aq.stageName === q.stageName);
        const hasThis = (p: (typeof participants)[number]) =>
          (p.questionId === q.id && (!p.stageName || p.stageName === q.stageName)) ||
          sameStageItems(p).some((aq) => aq.questionId === q.id);
        const owners = participants.filter(
          (p) => (p.stageName === q.stageName || !p.stageName) && hasThis(p)
        );
        const needle = manualAssignSearch.trim().toLowerCase();
        const candidates = manualAssignCandidates.filter(
          (p) =>
            !hasThis(p) &&
            (!needle ||
              p.name.toLowerCase().includes(needle) ||
              (p.participantId || '').toLowerCase().includes(needle) ||
              (p.lotteryNumber || '').toLowerCase().includes(needle) ||
              (p.kafilahName || '').toLowerCase().includes(needle))
        );
        const pageStart = q.pageStart || q.pageNumber;
        const pageEnd = q.pageEnd || q.pageNumber;
        return (
          <AppModal
            isOpen
            onClose={() => setManualAssignQuestion(null)}
            title="Tetapkan Maqra ke Peserta"
            subtitle={[q.stageName, q.branchName || q.branchAndLevel].filter(Boolean).join(' · ')}
            size="md"
            footer={
              <>
                <button type="button" onClick={() => setManualAssignQuestion(null)} className={ui.btnSecondary}>
                  Selesai
                </button>
                <button
                  type="button"
                  onClick={handleAddQuestionToParticipant}
                  disabled={!targetParticipantId || !candidates.some((c) => c.id === targetParticipantId)}
                  className={ui.btnPrimary}
                  data-testid="manual-assign-add-btn"
                >
                  <Plus className="w-4 h-4" />
                  Tambahkan
                </button>
              </>
            }
          >
            <div className="space-y-5">
              <div className="flex items-start gap-3.5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="w-11 h-11 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[15px] text-slate-900">{q.title}</span>
                    <span className={ui.codeChip}>{q.code}</span>
                  </div>
                  <p className="text-[13px] text-slate-500 mt-1">
                    QS. {q.surahName} ({q.surahNumber}): {q.startAyah}–{q.endAyah} ·{' '}
                    {pageStart === pageEnd ? `Halaman ${pageStart}` : `Halaman ${pageStart}–${pageEnd}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewQuestion(q)}
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700 hover:text-emerald-900 whitespace-nowrap cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  Lihat mushaf
                </button>
              </div>

              <div>
                <div className={`${ui.sectionLabel} mb-2`}>Sudah memiliki maqra ini · {owners.length}</div>
                {owners.length === 0 ? (
                  <p className="text-[13px] text-slate-500 rounded-lg border border-dashed border-slate-200 px-4 py-3">
                    Belum ada peserta yang memegang maqra ini di babak {q.stageName}.
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-44 overflow-y-auto">
                    {owners.map((p, idx) => (
                      <div key={`${p.id}-${idx}`} className="flex items-center gap-3 px-3 py-2.5">
                        <span className="w-9 h-9 rounded-sm bg-emerald-50 flex items-center justify-center text-[13px] shrink-0">
                          <span className={ui.lotteryNo}>{p.lotteryNumber || '–'}</span>
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-sm text-slate-900 truncate">{p.name}</div>
                          <div className="text-xs text-slate-500 truncate">
                            {[p.participantId, p.originInstitution || p.kafilahName].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await removeQuestionFromParticipant(p.id, q.id, q.stageName);
                            setManualAssignFeedback({ type: res.success ? 'success' : 'error', message: res.message });
                          }}
                          className={ui.iconBtnDanger}
                          title="Lepas maqra ini dari peserta"
                          aria-label={`Lepas maqra dari ${p.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className={`${ui.sectionLabel} mb-2`}>Tambahkan peserta</div>
                <div className="rounded-lg border border-slate-300 focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20 overflow-hidden">
                  <div className="flex items-center gap-2.5 px-3 h-11 border-b border-slate-100">
                    <Search className="w-4 h-4 text-slate-500 shrink-0" />
                    <input
                      type="text"
                      value={manualAssignSearch}
                      onChange={(e) => setManualAssignSearch(e.target.value)}
                      placeholder="Cari nama, kode, nomor undian, atau kafilah"
                      aria-label="Cari peserta"
                      className="flex-1 min-w-0 text-sm bg-transparent outline-none placeholder:text-slate-400"
                    />
                    <span className="text-xs text-slate-500 whitespace-nowrap">{manualAssignCandidates.length} peserta</span>
                  </div>
                  <div className="max-h-56 overflow-y-auto" role="listbox" aria-label="Calon peserta">
                    {candidates.length === 0 ? (
                      <p className="px-4 py-5 text-center text-[13px] text-slate-500">
                        {manualAssignCandidates.length === 0
                          ? 'Belum ada peserta di cabang & babak ini.'
                          : 'Tidak ada peserta yang cocok.'}
                      </p>
                    ) : (
                      candidates.map((p, idx) => {
                        const count = sameStageItems(p).length || (p.questionId && p.stageName === q.stageName ? 1 : 0);
                        const selected = p.id === targetParticipantId;
                        return (
                          <button
                            type="button"
                            role="option"
                            aria-selected={selected}
                            key={`${p.id}-${idx}`}
                            onClick={() => setTargetParticipantId(p.id)}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors cursor-pointer ${
                              selected ? 'bg-emerald-50' : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className="w-9 h-9 rounded-sm bg-emerald-50 flex items-center justify-center text-[13px] shrink-0">
                              <span className={ui.lotteryNo}>{p.lotteryNumber || '–'}</span>
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-sm text-slate-900 truncate">{p.name}</div>
                              <div className="text-xs text-slate-500 truncate">
                                {[p.participantId, p.originInstitution || p.kafilahName].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                            {count === 0 ? (
                              <span className="inline-flex items-center h-[22px] px-2 rounded-sm bg-amber-50 text-amber-700 text-xs font-semibold whitespace-nowrap">
                                Belum ada maqra
                              </span>
                            ) : (
                              <span className={ui.grayChip}>{count} maqra</span>
                            )}
                            {selected && <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  Hanya peserta cabang dan babak yang sama. Pilih satu peserta, lalu tekan Tambahkan.
                </p>
              </div>

              {manualAssignFeedback && (
                <div
                  className={`px-3 py-2.5 rounded-lg text-[13px] flex items-center gap-2 ${
                    manualAssignFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {manualAssignFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{manualAssignFeedback.message}</span>
                </div>
              )}
            </div>
          </AppModal>
        );
      })()}

      {/* Pratinjau Mushaf: semua halaman maqra bersusun (gulir ke bawah), dengan zoom */}
      {previewQuestion && (() => {
        const q = previewQuestion;
        const total = previewPages.length;
        const firstSummary = previewPages[0] ? getPageVerseRangeSummary(previewPages[0]) : null;
        const pageStart = q.pageStart || q.pageNumber;
        const pageEnd = q.pageEnd || q.pageNumber;
        const zoomControls = (minZoom: number, btnClass: string, wrapClass: string, labelClass: string) => (
          <div className={wrapClass}>
            <button
              type="button"
              onClick={() => setPreviewZoom((z) => Math.max(minZoom, z - 25))}
              disabled={previewZoom <= minZoom}
              className={btnClass}
              aria-label="Perkecil"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className={labelClass}>{previewZoom}%</span>
            <button
              type="button"
              onClick={() => setPreviewZoom((z) => Math.min(200, z + 25))}
              disabled={previewZoom >= 200}
              className={btnClass}
              aria-label="Perbesar"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        );
        return (
          <div className="relative z-[60]">
            <AppModal
              isOpen
              onClose={() => setPreviewQuestion(null)}
              title={
                <span className="flex items-center gap-2 min-w-0">
                  <span className={ui.codeChip}>{q.code}</span>
                  <span className="truncate">{q.title}</span>
                </span>
              }
              subtitle={`QS. ${q.surahName} (${q.surahNumber}): ${q.startAyah}–${q.endAyah} · ${
                pageStart === pageEnd ? `Halaman ${pageStart}` : `Halaman ${pageStart}–${pageEnd}`
              }`}
              size="md"
              bodyClassName="bg-slate-100 p-3 sm:p-5"
              headerExtra={
                <div className="hidden sm:flex items-center gap-2">
                  {zoomControls(
                    75,
                    'px-2 h-full text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer',
                    'flex items-center h-9 rounded-[10px] border border-slate-200 bg-white',
                    'w-11 text-center text-xs font-bold text-slate-800'
                  )}
                </div>
              }
              footerStart={
                total > 1 ? (
                  <span>{total} halaman · gulir ke bawah untuk halaman berikutnya</span>
                ) : firstSummary ? (
                  <span>
                    Halaman {previewPages[0]} memuat {firstSummary.label}
                  </span>
                ) : (
                  <span>Mushaf Madinah</span>
                )
              }
              footer={
                <>
                  <div className="flex sm:hidden flex-wrap items-center gap-1.5 mr-auto">
                    {zoomControls(50, ui.btnSmall, 'inline-flex items-center gap-1', 'text-xs font-bold px-1')}
                  </div>
                  <button type="button" onClick={() => setPreviewQuestion(null)} className={ui.btnSecondary}>
                    Tutup
                  </button>
                </>
              }
            >
              {total > 0 ? (
                <div className="overflow-auto space-y-6" data-testid="mushaf-preview-stack">
                  {previewPages.map((pageNum) => {
                    const summary = getPageVerseRangeSummary(pageNum);
                    return (
                      <div key={pageNum} className="space-y-2" data-testid="mushaf-preview-page">
                        {total > 1 && (
                          <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                            <span className="font-semibold text-slate-700">Halaman {pageNum}</span>
                            {summary && <span className="truncate">{summary.label}</span>}
                          </div>
                        )}
                        <MushafPreviewImage page={pageNum} zoom={previewZoom} />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-center text-sm text-slate-500 py-10">Halaman mushaf tidak tersedia.</p>
              )}
            </AppModal>
          </div>
        );
      })()}

      {/* Undian Nomor Tampil & Maqra: tahap pengaturan lalu tahap hasil (belum disimpan) */}
      {isLotteryModalOpen && (() => {
        const needsPool = lotteryDrawMode !== 'lottery_number';
        const partNeedle = lotteryPartSearch.trim().toLowerCase();
        const poolNeedle = lotteryPoolSearch.trim().toLowerCase();
        const shownParts = eligibleLotteryParticipants.filter(
          (p) =>
            !partNeedle ||
            p.name.toLowerCase().includes(partNeedle) ||
            (p.lotteryNumber || '').toLowerCase().includes(partNeedle) ||
            (p.participantId || '').toLowerCase().includes(partNeedle) ||
            (p.originInstitution || p.kafilahName || '').toLowerCase().includes(partNeedle)
        );
        const shownPool = eligibleLotteryQuestions.filter(
          (q) =>
            !poolNeedle ||
            q.code.toLowerCase().includes(poolNeedle) ||
            q.title.toLowerCase().includes(poolNeedle) ||
            (q.surahName || '').toLowerCase().includes(poolNeedle)
        );
        const allParts = selectedParticipantIds.length > 0 && selectedParticipantIds.length === eligibleLotteryParticipants.length;
        const someParts = selectedParticipantIds.length > 0 && !allParts;
        const allPool = selectedQuestionPoolIds.length > 0 && selectedQuestionPoolIds.length === eligibleLotteryQuestions.length;
        const somePool = selectedQuestionPoolIds.length > 0 && !allPool;
        const needed = selectedParticipantIds.length * lotteryQuestionsPerParticipant;
        const poolShort = needsPool && selectedQuestionPoolIds.length < needed;
        const selectedPartSet = new Set(selectedParticipantIds);
        const lotteryLocked = assessments.some(
          (a) => a.tenantId === currentTenant.id && a.stageName === lotteryStage && selectedPartSet.has(a.participantId)
        );
        const canDraw =
          !isDrawingAnimation &&
          !lotteryLocked &&
          selectedParticipantIds.length > 0 &&
          (!needsPool || (selectedQuestionPoolIds.length > 0 && !poolShort));
        const questionById = new Map(questions.map((q) => [q.id, q]));
        const sortedResults = lotteryDrawResults
          ? [...lotteryDrawResults].sort((x, y) => {
              const lx = (x.lotteryNumber || '').trim();
              const ly = (y.lotteryNumber || '').trim();
              if (!lx && !ly) return x.participantName.localeCompare(y.participantName, 'id');
              if (!lx) return 1;
              if (!ly) return -1;
              return lx.localeCompare(ly, 'id', { numeric: true });
            })
          : null;
        const checkbox = (state: 'on' | 'off' | 'mixed') => (
          <span
            className={`w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center shrink-0 transition-colors ${
              state === 'off' ? 'border-slate-300 bg-white' : 'border-emerald-800 bg-emerald-800 text-white'
            }`}
            aria-hidden
          >
            {state === 'on' && <Check className="w-3 h-3" strokeWidth={3} />}
            {state === 'mixed' && <Minus className="w-3 h-3" strokeWidth={3} />}
          </span>
        );
        const scopeLabel = [lotteryStage, lotteryBranch !== 'Semua Cabang' ? lotteryBranch : 'Semua cabang'].join(' · ');

        if (sortedResults) {
          return (
            <AppModal
              isOpen
              onClose={() => setIsLotteryModalOpen(false)}
              title="Hasil Undian · Belum Disimpan"
              subtitle={`${scopeLabel} · ${sortedResults.length} peserta`}
              size="lg"
              footerStart={<span>Diurutkan menurut nomor tampil</span>}
              footer={
                <>
                  <button
                    type="button"
                    onClick={handleExecuteDraw}
                    disabled={isDrawingAnimation}
                    className={ui.btnSecondary}
                  >
                    <Shuffle className={`w-4 h-4 ${isDrawingAnimation ? 'animate-spin' : ''}`} />
                    Acak Ulang
                  </button>
                  <button type="button" onClick={() => setLotteryDrawResults(null)} className={ui.btnSecondary}>
                    Kembali
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmPersistDraw}
                    disabled={sortedResults.length === 0}
                    data-testid="commit-lottery-draw-btn"
                    className={ui.btnPrimary}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Simpan Hasil Undian
                  </button>
                </>
              }
            >
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-600">
                  <Info className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" />
                  <span>
                    Periksa hasilnya, lalu tekan <b className="text-slate-900">Simpan Hasil Undian</b>. Hasil yang disimpan sama persis
                    dengan yang tampil di sini dan tercatat di Riwayat Undian.
                  </span>
                </div>
                {lotteryFeedback && (
                  <div className="px-3 py-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-[13px] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{plainErrorMessage(lotteryFeedback)}</span>
                  </div>
                )}
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13px]">
                      <thead className="bg-slate-50">
                        <tr className="text-left">
                          {(sortedResults.some((r) => r.questionIds.length > 0)
                            ? ['No. tampil', 'Peserta', 'Kode maqra', 'Maqra']
                            : ['No. tampil', 'Peserta']
                          ).map((h) => (
                            <th key={h} className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-[0.05em] text-slate-500 whitespace-nowrap border-b border-slate-200">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sortedResults.map((res, idx) => {
                          const qs = res.questionIds.map((id) => questionById.get(id));
                          return (
                            <tr key={`${res.participantId}-${idx}`} className="border-b border-slate-100 last:border-b-0">
                              <td className="px-4 py-2.5 w-28">
                                <span className={`${ui.lotteryNo} text-sm`}>
                                  {res.lotteryNumber || '–'}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 font-semibold text-slate-900">{res.participantName}</td>
                              {sortedResults.some((r) => r.questionIds.length > 0) && (<>
                              <td className="px-4 py-2.5">
                                <div className="flex flex-wrap gap-1">
                                  {res.questionIds.length === 0 ? (
                                    <span className="text-slate-300">—</span>
                                  ) : (
                                    qs.map((q, i) => (
                                      <span key={i} className={ui.codeChip}>
                                        {q?.code || res.questionTitles[i]}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-slate-500">
                                {res.questionIds.length === 0
                                  ? 'Maqra tidak diundi'
                                  : qs
                                      .map((q, i) =>
                                        q
                                          ? `${q.surahName} ${q.startAyah}–${q.endAyah} · Hal. ${q.pageStart || q.pageNumber}`
                                          : res.questionTitles[i]
                                      )
                                      .join('; ')}
                              </td>
                              </>)}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </AppModal>
          );
        }

        return (
          <AppModal
            isOpen
            onClose={() => setIsLotteryModalOpen(false)}
            isBusy={isDrawingAnimation}
            title="Undian Nomor Tampil & Maqra"
            subtitle="Setiap undian tercatat di Riwayat Undian."
            size="lg"
            footerStart={
              <span>
                {lotteryLocked
                  ? `Babak ${lotteryStage} sudah mulai dinilai, jadi undiannya terkunci.`
                  : 'Undian terkunci otomatis setelah penilaian babak dimulai.'}
              </span>
            }
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setIsLotteryModalOpen(false)}
                  disabled={isDrawingAnimation}
                  className={ui.btnSecondary}
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleExecuteDraw}
                  disabled={!canDraw}
                  data-testid="execute-lottery-draw-btn"
                  className={ui.btnPrimary}
                >
                  <Shuffle className={`w-4 h-4 ${isDrawingAnimation ? 'animate-spin' : ''}`} />
                  {isDrawingAnimation ? 'Mengundi…' : 'Acak Sekarang'}
                </button>
              </>
            }
          >
            <div className="space-y-5">
              {lotteryLocked && (
                <div
                  className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] leading-relaxed text-rose-800"
                  data-testid="lottery-locked"
                >
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>
                    <b>Undian terkunci.</b> Penilaian Babak {lotteryStage} sudah dimulai, jadi nomor tampil dan maqra tidak bisa diundi
                    ulang. Pilih babak lain untuk mengundi.
                  </span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1.7fr_auto_auto] gap-4 items-end">
                <label className="block min-w-0">
                  <span className={ui.label}>Babak</span>
                  <select
                    value={lotteryStage}
                    onChange={(e) => {
                      const newStg = e.target.value;
                      setLotteryStage(newStg);
                      setLotteryDrawResults(null);
                      setLotteryFeedback('');
                      syncLotteryPoolsOnFilterChange(newStg, lotteryBranch);
                    }}
                    className={ui.input}
                  >
                    {lotteryStageOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>Cabang</span>
                  <select aria-label="Filter cabang"
                    value={lotteryBranch}
                    onChange={(e) => {
                      const newBr = e.target.value;
                      const branchStages = stageNamesForBranch(stages, newBr);
                      const nextStage =
                        branchStages.includes(lotteryStage) || branchStages.length === 0 ? lotteryStage : branchStages[0];
                      setLotteryBranch(newBr);
                      setLotteryStage(nextStage);
                      setLotteryDrawResults(null);
                      setLotteryFeedback('');
                      syncLotteryPoolsOnFilterChange(nextStage, newBr);
                    }}
                    className={ui.input}
                  >
                    <option value="Semua Cabang">Semua Cabang</option>
                    {cabangList.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="min-w-0">
                  <span className={ui.label}>Yang diundi</span>
                  <div className="flex h-10 rounded-md bg-slate-100 p-1" role="radiogroup" aria-label="Yang diundi">
                    {(
                      [
                        ['lottery_number', 'No. tampil'],
                        ['maqra', 'Maqra'],
                        ['both', 'Keduanya']
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={lotteryDrawMode === key}
                        onClick={() => {
                          setLotteryDrawMode(key);
                          setLotteryDrawResults(null);
                        }}
                        className={`flex-1 px-2 sm:px-3 rounded-sm text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          lotteryDrawMode === key ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className={ui.label}>Maqra / peserta</span>
                  <div className={`flex items-center h-10 rounded-md border border-slate-300 bg-white w-36 ${!needsPool ? 'opacity-50' : ''}`}>
                    <button
                      type="button"
                      disabled={!needsPool || lotteryQuestionsPerParticipant <= 1}
                      onClick={() => {
                        setLotteryQuestionsPerParticipant((n) => Math.max(1, n - 1));
                        setLotteryDrawResults(null);
                      }}
                      className="w-10 h-full border-r border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      aria-label="Kurangi maqra per peserta"
                    >
                      <Minus className="w-3.5 h-3.5 mx-auto" />
                    </button>
                    <span className="flex-1 text-center font-bold text-sm" data-testid="lottery-questions-per-participant">
                      {lotteryQuestionsPerParticipant}
                    </span>
                    <button
                      type="button"
                      disabled={!needsPool || lotteryQuestionsPerParticipant >= 3}
                      onClick={() => {
                        setLotteryQuestionsPerParticipant((n) => Math.min(3, n + 1));
                        setLotteryDrawResults(null);
                      }}
                      className="w-10 h-full border-l border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      aria-label="Tambah maqra per peserta"
                    >
                      <Plus className="w-3.5 h-3.5 mx-auto" />
                    </button>
                  </div>
                </div>
              </div>

              <div className={`grid grid-cols-1 gap-4 ${needsPool ? 'md:grid-cols-2' : ''}`}>
                {/* Peserta */}
                <div className="rounded-lg border border-slate-200 overflow-hidden flex flex-col min-w-0 self-start w-full">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 bg-slate-50 border-b border-slate-200">
                    <button
                      type="button"
                      onClick={handleToggleSelectAllParticipants}
                      className="flex items-center gap-2.5 cursor-pointer"
                      aria-label={allParts ? 'Batalkan semua peserta' : 'Pilih semua peserta'}
                    >
                      {checkbox(allParts ? 'on' : someParts ? 'mixed' : 'off')}
                      <span className="font-bold text-sm text-slate-900">Peserta</span>
                    </button>
                    <span className="text-xs text-slate-500 whitespace-nowrap">
                      {selectedParticipantIds.length} dari {eligibleLotteryParticipants.length} dipilih
                    </span>
                  </div>
                  <div className="px-4 pt-3 pb-1">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3 pointer-events-none" />
                      <input
                        value={lotteryPartSearch}
                        onChange={(e) => setLotteryPartSearch(e.target.value)}
                        placeholder="Cari peserta"
                        aria-label="Cari peserta undian"
                        className={`${ui.input} pl-9`}
                      />
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {shownParts.length === 0 ? (
                      <div className="p-5 text-center text-[13px] text-slate-500">Tidak ada peserta sesuai filter ini.</div>
                    ) : (
                      shownParts.map((p, idx) => {
                        const isSelected = selectedParticipantIds.includes(p.id);
                        const unverified = p.verificationStatus && p.verificationStatus !== 'Diverifikasi';
                        return (
                          <button
                            type="button"
                            key={`${p.id}-${idx}`}
                            onClick={() => handleToggleParticipant(p.id)}
                            aria-pressed={isSelected}
                            className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 cursor-pointer"
                          >
                            {checkbox(isSelected ? 'on' : 'off')}
                            <span className={`${ui.lotteryNo} text-[13px] min-w-9 whitespace-nowrap shrink-0`}>
                              {p.lotteryNumber ? `#${p.lotteryNumber}` : '–'}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block font-semibold text-[13px] text-slate-900 truncate">{p.name}</span>
                              <span className="block text-xs text-slate-500 truncate">
                                {p.originInstitution || p.kafilahName || p.branchName}
                              </span>
                            </span>
                            {unverified && <StatusPill tone="amber">Belum diverifikasi</StatusPill>}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Pool maqra */}
                {needsPool && (
                  <div className="rounded-lg border border-slate-200 overflow-hidden flex flex-col min-w-0 self-start w-full">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 bg-slate-50 border-b border-slate-200">
                      <button
                        type="button"
                        onClick={handleToggleSelectAllQuestions}
                        className="flex items-center gap-2.5 cursor-pointer"
                        aria-label={allPool ? 'Batalkan semua maqra' : 'Pilih semua maqra'}
                      >
                        {checkbox(allPool ? 'on' : somePool ? 'mixed' : 'off')}
                        <span className="font-bold text-sm text-slate-900 whitespace-nowrap">Pool maqra</span>
                      </button>
                      <span className="text-xs text-slate-500 whitespace-nowrap">
                        {selectedQuestionPoolIds.length} dari {eligibleLotteryQuestions.length} dipilih
                      </span>
                    </div>
                    {eligibleLotteryQuestions.length > 6 && (
                      <div className="px-4 pt-3 pb-1">
                        <div className="relative">
                          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3 pointer-events-none" />
                          <input
                            value={lotteryPoolSearch}
                            onChange={(e) => setLotteryPoolSearch(e.target.value)}
                            placeholder="Cari maqra"
                            aria-label="Cari maqra undian"
                            className={`${ui.input} pl-9`}
                          />
                        </div>
                      </div>
                    )}
                    <div data-testid="lottery-question-pool-list" className="divide-y divide-slate-100">
                      {shownPool.length === 0 ? (
                        <div className="p-5 text-center text-[13px] text-slate-500">
                          {blockedLotteryQuestions.length > 0 && eligibleLotteryQuestions.length === 0
                            ? 'Tidak ada maqra yang bisa diundi. Lihat keterangan di bawah.'
                            : 'Tidak ada maqra aktif sesuai filter ini.'}
                        </div>
                      ) : (
                        shownPool.map((q, idx) => {
                          const isSelected = selectedQuestionPoolIds.includes(q.id);
                          return (
                            <button
                              type="button"
                              key={`${q.id}-${idx}`}
                              onClick={() => handleToggleQuestionPool(q.id)}
                              aria-pressed={isSelected}
                              className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 cursor-pointer"
                            >
                              {checkbox(isSelected ? 'on' : 'off')}
                              <span className={`${ui.codeChip} shrink-0`}>{q.code}</span>
                              <span className="min-w-0 flex-1 font-semibold text-[13px] text-slate-900 truncate">{q.title}</span>
                              <span className="text-xs text-slate-500 whitespace-nowrap">Hal. {q.pageStart || q.pageNumber}</span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {lotteryFeedback ? (
                <div className="px-4 py-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-[13px] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{plainErrorMessage(lotteryFeedback)}</span>
                </div>
              ) : lotteryLocked ? null : (
                <div
                  className={`px-4 py-3 rounded-lg text-[13px] flex items-center gap-2.5 border ${
                    poolShort || selectedParticipantIds.length === 0
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  }`}
                  data-testid="lottery-summary"
                >
                  {poolShort || selectedParticipantIds.length === 0 ? (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  )}
                  {selectedParticipantIds.length === 0 ? (
                    <span>Pilih minimal satu peserta.</span>
                  ) : needsPool ? (
                    <span>
                      <b>
                        {selectedParticipantIds.length} peserta × {lotteryQuestionsPerParticipant} maqra = {needed} maqra
                      </b>{' '}
                      dibutuhkan, {selectedQuestionPoolIds.length} tersedia di pool.{' '}
                      {poolShort ? 'Pool kurang: tambah maqra ke pool atau kurangi maqra per peserta.' : 'Siap diundi.'}
                    </span>
                  ) : (
                    <span>
                      <b>{selectedParticipantIds.length} peserta</b> akan mendapat nomor tampil acak. Maqra tidak berubah.
                    </span>
                  )}
                </div>
              )}
              {needsPool && blockedLotteryQuestions.length > 0 && (
                <details data-testid="lottery-blocked-questions" className="px-4 py-3 rounded-lg bg-slate-50 border border-slate-200 text-[13px] text-slate-700 space-y-1">
                  <summary className="font-semibold cursor-pointer">{blockedLotteryQuestions.length} maqra tidak ikut diundi (lihat alasannya)</summary>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {blockedLotteryQuestions.slice(0, 20).map(({ question, reason }) => (
                      <li key={question.id}>
                        <span className={ui.codeChip}>{question.code}</span> {reason}
                      </li>
                    ))}
                  </ul>
                  <p className="text-slate-500">Buka maqranya, lalu simpan ulang dengan cabang dan babak yang benar.</p>
                </details>
              )}

            </div>
          </AppModal>
        );
      })()}

      {/* Add / Edit Question Modal (Cabang & Babak) */}
      {isAddModalOpen && (
        <AppModal
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          title={editingQuestion ? 'Edit Maqra' : 'Tambah Maqra'}
          subtitle="Pilih cabang dan babak dari Master Data. Golongan menjadi bagian dari nama cabang."
          size="md"
          footer={
            <>
              <button type="button" onClick={() => setIsAddModalOpen(false)} className={ui.btnSecondary}>
                Batal
              </button>
              <button type="submit" form="question-form" className={ui.btnPrimary} disabled={isSavingQuestion}>
                {editingQuestion ? <CheckCircle2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editingQuestion ? 'Simpan Perubahan' : 'Simpan Maqra'}
              </button>
            </>
          }
        >
          <form id="question-form" onSubmit={handleSaveQuestion} className="space-y-5">
            {formError && (
              <div className="px-3 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-[13px] rounded-lg flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <section className="space-y-3">
              <h4 className={ui.sectionTitle}>
                <span className={ui.sectionNumber}>1</span>
                Rentang ayat
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr] gap-3">
                <label className="block col-span-2 sm:col-span-1 min-w-0">
                  <span className={ui.label}>
                    Surah <span className={ui.required}>*</span>
                  </span>
                  <select
                    value={formSurahNum}
                    onChange={(e) => {
                      const num = Number(e.target.value);
                      const sInfo = getSurah(num);
                      if (sInfo) {
                        const clampedStart = Math.min(Math.max(1, formStartAyah), sInfo.verseCount);
                        const clampedEnd = Math.min(Math.max(clampedStart, formEndAyah), sInfo.verseCount);
                        setFormSurahNum(sInfo.number);
                        setFormSurah(sInfo.nameLatin);
                        setFormStartAyah(clampedStart);
                        setFormEndAyah(clampedEnd);
                        syncCalculatedPages(sInfo.number, clampedStart, clampedEnd);
                      }
                    }}
                    required
                    disabled={rangeLocked}
                    aria-label="Surah"
                    className={ui.input}
                  >
                    {allSurahs.map((s) => (
                      <option key={s.number} value={s.number}>
                        {s.number} · {s.nameLatin}
                      </option>
                    ))}
                  </select>
                  <span className={ui.help}>
                    {selectedSurahInfo.verseCount} ayat · hal. {selectedSurahInfo.pageStart}–{selectedSurahInfo.pageEnd}
                  </span>
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Ayat awal <span className={ui.required}>*</span>
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={selectedSurahInfo.verseCount}
                    value={formStartAyah}
                    onChange={(e) => {
                      const nextStart = Number(e.target.value);
                      const nextEnd = formEndAyah < nextStart ? nextStart : formEndAyah;
                      setFormStartAyah(nextStart);
                      if (formEndAyah < nextStart) setFormEndAyah(nextStart);
                      syncCalculatedPages(Number(formSurahNum), nextStart, nextEnd);
                    }}
                    required
                    disabled={rangeLocked}
                    aria-label="Ayat awal"
                    className={`${ui.input} tabular-nums`}
                  />
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Ayat akhir <span className={ui.required}>*</span>
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={selectedSurahInfo.verseCount}
                    value={formEndAyah}
                    onChange={(e) => {
                      const nextEnd = Number(e.target.value);
                      setFormEndAyah(nextEnd);
                      syncCalculatedPages(Number(formSurahNum), Number(formStartAyah), nextEnd);
                    }}
                    required
                    disabled={rangeLocked}
                    aria-label="Ayat akhir"
                    className={`${ui.input} tabular-nums`}
                  />
                </label>
              </div>

              {!allowManualPageOverride ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[13px] text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    <b>
                      {formPageStart === formPageEnd ? `Halaman ${formPageStart}` : `Halaman ${formPageStart}–${formPageEnd}`}
                    </b>{' '}
                    · dihitung otomatis dari Mushaf Madinah
                  </span>
                  {!rangeLocked && <button
                    type="button"
                    onClick={() => setAllowManualPageOverride(true)}
                    className="ml-auto text-[12.5px] font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer"
                  >
                    Atur halaman manual
                  </button>}
                </div>
              ) : (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-[13px] text-amber-900">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Halaman manual · standar Mushaf Madinah: hal. {liveMaqraValidation.computedPageStart}–
                      {liveMaqraValidation.computedPageEnd}
                    </span>
                    {!rangeLocked && <button
                      type="button"
                      onClick={() => {
                        setAllowManualPageOverride(false);
                        try {
                          const range = pagesForRange(Number(formSurahNum), Number(formStartAyah), Number(formEndAyah));
                          setFormPageStart(range.pageStart);
                          setFormPageEnd(range.pageEnd);
                        } catch {
                          // Abaikan bila rentang belum valid
                        }
                      }}
                      className="ml-auto text-[12.5px] font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer"
                    >
                      Pakai halaman otomatis
                    </button>}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className={ui.label}>Halaman awal (1–604)</span>
                      <input
                        type="number"
                        min={1}
                        max={604}
                        value={formPageStart}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setFormPageStart(v);
                          if (formPageEnd < v) setFormPageEnd(v);
                        }}
                        required
                        disabled={rangeLocked}
                        aria-label="Halaman awal"
                        className={`${ui.input} tabular-nums`}
                      />
                    </label>
                    <label className="block">
                      <span className={ui.label}>Halaman akhir (1–604)</span>
                      <input
                        type="number"
                        min={1}
                        max={604}
                        value={formPageEnd}
                        onChange={(e) => setFormPageEnd(Number(e.target.value))}
                        required
                        disabled={rangeLocked}
                        aria-label="Halaman akhir"
                        className={`${ui.input} tabular-nums`}
                      />
                    </label>
                  </div>
                </div>
              )}

              {rangeLocked && (
                <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center gap-2" data-testid="maqra-range-locked">
                  <span className="flex-1">
                    <Lock className="inline w-3.5 h-3.5 -mt-0.5 mr-1" />
                    Rentang ayat &amp; halaman terkunci karena maqra ini sudah dipakai <b>{editSheetCount} lembar penilaian</b>.
                  </span>
                  {!editingStageFinalized && (
                    <button type="button" className={ui.btnSecondary} onClick={() => setCorrectingRange(true)} data-testid="maqra-correct-range">
                      Koreksi Rentang
                    </button>
                  )}
                </div>
              )}
              {placementLocked && correctingRange && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-2" data-testid="maqra-correction">
                  <p className="text-xs text-amber-900">
                    Maqra ini sudah dipakai <b>{editSheetCount} lembar penilaian</b>. Rentang baru langsung terlihat di lembar hakim dan
                    layar Live. Nilai dan catatan kesalahan yang sudah ada tidak berubah. Koreksi tercatat di Log Aktivitas.
                  </p>
                  <label className="block">
                    <span className={ui.label}>
                      Alasan koreksi <span className={ui.required}>*</span>
                    </span>
                    <textarea
                      value={correctionReason}
                      onChange={(e) => setCorrectionReason(e.target.value)}
                      rows={2}
                      maxLength={300}
                      placeholder="mis. Salah ketik ayat selesai, seharusnya 17"
                      className={ui.input}
                      data-testid="maqra-correction-reason"
                    />
                  </label>
                </div>
              )}

              {!rangeLocked && liveMaqraValidation.warnings.length > 0 && (
                <div className="px-3 py-2.5 bg-amber-50 border border-amber-200 text-amber-800 text-[13px] rounded-lg flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{liveMaqraValidation.warnings.join(' ')}</span>
                </div>
              )}
            </section>

            <div className="h-px bg-slate-100" />

            <section className="space-y-3">
              <h4 className={ui.sectionTitle}>
                <span className={ui.sectionNumber}>2</span>
                Penempatan &amp; identitas
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Cabang <span className={ui.required}>*</span>
                  </span>
                  <select
                    value={formBranchName}
                    onChange={(e) => setFormBranchName(e.target.value)}
                    required
                    disabled={placementLocked}
                    aria-label="Cabang"
                    className={ui.input}
                  >
                    {activeCabangList.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                    {editingQuestion && formBranchName && !activeCabangList.some((c) => c.name === formBranchName) && (
                      <option value={formBranchName}>{formBranchName} (Historis)</option>
                    )}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Babak <span className={ui.required}>*</span>
                  </span>
                  <select value={formStage} onChange={(e) => setFormStage(e.target.value)} disabled={placementLocked} aria-label="Babak" className={ui.input}>
                    {formStageOptions.length === 0 && <option value="">Cabang ini belum punya babak</option>}
                    {formStageOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    {editingQuestion && formStage && !formStageOptions.includes(formStage) && (
                      <option value={formStage}>{formStage} (Historis)</option>
                    )}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Kode maqra <span className={ui.required}>*</span>
                  </span>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    required
                    aria-label="Kode maqra"
                    className={`${ui.input} font-mono placeholder:font-sans`}
                    placeholder="MQ-TLW-05"
                  />
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Judul <span className={ui.required}>*</span>
                  </span>
                  <input
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    required
                    aria-label="Judul maqra"
                    className={ui.input}
                    placeholder="Maryam 16–30"
                  />
                </label>
              </div>
              <label className="block">
                <span className={ui.label}>Catatan untuk hakim</span>
                <textarea
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  rows={2}
                  aria-label="Catatan untuk hakim"
                  className={ui.textarea}
                  placeholder="Mis. instruksi pembacaan atau nada awal (opsional)"
                />
              </label>
            </section>
          </form>
        </AppModal>
      )}

      {/* Modal Import Excel Bank Soal */}
      {isImportModalOpen && (
        <AppModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          isBusy={isImporting}
          title="Import Bank Soal dari Excel"
          subtitle="Cabang, babak, dan halaman mushaf diperiksa sebelum disimpan."
          size="md"
          footerStart={
            importValidation && importValidation.errors.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  downloadImportErrorReport(importValidation.errors, 'Error_Import_Bank_Soal_MTQ.xlsx')
                }
                className={`${ui.btnSmallDanger} text-rose-700`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Laporan Baris Error ({importValidation.errors.length})</span>
              </button>
            ) : undefined
          }
          footer={
            <>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!importValidation || importValidation.validRows.length === 0 || isImporting}
                onClick={handleCommitExcelImport}
                data-testid="commit-question-import-btn"
                className={ui.btnPrimary}
              >
                {isImporting
                  ? 'Mengimpor…'
                  : importValidation && importValidation.validRows.length > 0
                  ? `Simpan ${importValidation.validRows.length} Maqra`
                  : 'Simpan'}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="px-5 py-5 border-2 border-dashed border-slate-200 rounded-lg flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left">
              <div className="w-12 h-12 rounded-md bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0 text-[13px] text-slate-600">
                <p className="text-sm font-semibold text-slate-900 break-words">{importFileName || 'Pilih file .xlsx atau .csv'}</p>
                <p>Gunakan Template Bank Soal. Nama cabang dan babak harus sama dengan Master Data, dan babak harus milik cabangnya.</p>
              </div>
              <label className={`${ui.btnSecondary} shrink-0`}>
                <Upload className="w-4 h-4" />
                Pilih File
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(e) => {
                    void handleExcelFileChange(e);
                    e.target.value = '';
                  }}
                  data-testid="question-excel-file-input"
                  className="hidden"
                />
              </label>
            </div>

            {importValidation && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block">Total Baris Dibaca</span>
                    <span className="text-base font-extrabold text-slate-900">
                      {importValidation.totalRows}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 block">Soal Valid (Siap Impor)</span>
                    <span className="text-base font-extrabold text-emerald-900">
                      {importValidation.validRows.length}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
                    <span className="text-rose-700 block">Baris Ditolak / Error</span>
                    <span className="text-base font-extrabold text-rose-900">
                      {importValidation.errors.length}
                    </span>
                  </div>
                </div>

                {importValidation.errors.length > 0 && (
                  <div className="border border-rose-200 rounded-lg overflow-hidden">
                    <div className="bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900 border-b border-rose-200">
                      Detail Baris Ditolak ({importValidation.errors.length})
                    </div>
                    <div className="divide-y divide-rose-100 text-[13px]">
                      {importValidation.errors.map((err, i) => (
                        <div key={i} className="px-3 py-2 flex items-start gap-2 text-rose-800">
                          <span className="font-bold shrink-0">Baris #{err.rowNumber}:</span>
                          <span>
                            <strong>{err.identifier}</strong> — {err.reasons.join(' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {importValidation.validRows.length > 0 && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 border-b border-slate-200">
                      Pratinjau Soal Valid ({importValidation.validRows.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[13px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-1.5 px-3">Kode</th>
                            <th className="py-1.5 px-3">Judul Maqra</th>
                            <th className="py-1.5 px-3">Halaman</th>
                            <th className="py-1.5 px-3">Cabang</th>
                            <th className="py-1.5 px-3">Babak</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importValidation.validRows.slice(0, 20).map((r, i) => (
                            <tr key={i}>
                              <td className="py-1.5 px-3 font-mono font-bold text-emerald-700">
                                {r.code}
                              </td>
                              <td className="py-1.5 px-3 font-semibold text-slate-900">{r.title}</td>
                              <td className="py-1.5 px-3">
                                {r.pageStart}-{r.pageEnd}
                              </td>
                              <td className="py-1.5 px-3">{r.branchName}</td>
                              <td className="py-1.5 px-3">{r.stageName}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </AppModal>
      )}

      {/* Modal Import Nomor Undian (pola sama dengan Import Soal) */}
      {isLotteryImportOpen && (
        <AppModal
          isOpen={isLotteryImportOpen}
          onClose={() => setIsLotteryImportOpen(false)}
          isBusy={isLotteryImporting}
          title="Import Nomor Undian dari Excel"
          subtitle="Cabang, babak, peserta, dan nomor kembar diperiksa sebelum disimpan."
          size="md"
          footerStart={
            lotteryImportValidation && lotteryImportValidation.errors.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  downloadImportErrorReport(lotteryImportValidation.errors, 'Error_Import_Nomor_Undian_MTQ.xlsx')
                }
                className={`${ui.btnSmallDanger} text-rose-700`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Laporan Baris Error ({lotteryImportValidation.errors.length})</span>
              </button>
            ) : undefined
          }
          footer={
            <>
              <button
                type="button"
                onClick={() => setIsLotteryImportOpen(false)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!lotteryImportValidation || lotteryImportValidation.validRows.length === 0 || isLotteryImporting}
                onClick={() => void handleCommitLotteryImport()}
                data-testid="commit-lottery-import-btn"
                className={ui.btnPrimary}
              >
                {isLotteryImporting
                  ? 'Mengimpor…'
                  : lotteryImportValidation && lotteryImportValidation.validRows.length > 0
                  ? `Simpan ${lotteryImportValidation.validRows.length} Nomor Undian`
                  : 'Simpan'}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="px-5 py-5 border-2 border-dashed border-slate-200 rounded-lg flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left">
              <div className="w-12 h-12 rounded-md bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0 text-[13px] text-slate-600">
                <p className="text-sm font-semibold text-slate-900 break-words">{lotteryImportFileName || 'Pilih file .xlsx atau .csv'}</p>
                <p>Gunakan Template Undian. Isi kolom Nomor_Undian; baris yang kosong tidak diubah.</p>
              </div>
              <label className={`${ui.btnSecondary} shrink-0`}>
                <Upload className="w-4 h-4" />
                Pilih File
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(e) => {
                    void handleLotteryFileChange(e);
                    e.target.value = '';
                  }}
                  data-testid="lottery-excel-file-input"
                  className="hidden"
                />
              </label>
            </div>

            {lotteryImportValidation && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block">Total Baris Dibaca</span>
                    <span className="text-base font-extrabold text-slate-900" data-testid="lottery-import-total">
                      {lotteryImportValidation.totalRows}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 block">Siap Disimpan</span>
                    <span className="text-base font-extrabold text-emerald-900" data-testid="lottery-import-valid">
                      {lotteryImportValidation.validRows.length}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
                    <span className="text-rose-700 block">Baris Ditolak / Error</span>
                    <span className="text-base font-extrabold text-rose-900" data-testid="lottery-import-invalid">
                      {lotteryImportValidation.errors.length}
                    </span>
                  </div>
                </div>

                {(lotteryImportValidation.unchangedCount > 0 || lotteryImportValidation.skippedBlankCount > 0) && (
                  <p className="text-xs text-slate-500" data-testid="lottery-import-skipped">
                    {[
                      lotteryImportValidation.unchangedCount > 0
                        ? `${lotteryImportValidation.unchangedCount} baris sama dengan nomor sekarang`
                        : '',
                      lotteryImportValidation.skippedBlankCount > 0
                        ? `${lotteryImportValidation.skippedBlankCount} baris tanpa nomor dilewati`
                        : ''
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    .
                  </p>
                )}

                {lotteryImportStartedStages.length > 0 && (
                  <div
                    className="px-3 py-2.5 rounded-lg border bg-amber-50 border-amber-200 text-xs text-amber-800 flex items-start gap-2"
                    data-testid="lottery-import-started-warning"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span>
                      Penilaian sudah berjalan di {lotteryImportStartedStages.join(', ')}. Ubah nomor undian hanya untuk koreksi.
                    </span>
                  </div>
                )}

                {lotteryImportValidation.errors.length > 0 && (
                  <div className="border border-rose-200 rounded-lg overflow-hidden">
                    <div className="bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900 border-b border-rose-200">
                      Detail Baris Ditolak ({lotteryImportValidation.errors.length})
                    </div>
                    <div className="divide-y divide-rose-100 text-[13px]">
                      {lotteryImportValidation.errors.map((err, i) => (
                        <div key={i} className="px-3 py-2 flex items-start gap-2 text-rose-800">
                          <span className="font-bold shrink-0">Baris #{err.rowNumber}:</span>
                          <span>
                            <strong>{err.identifier}</strong> — {err.reasons.join(' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {lotteryImportValidation.validRows.length > 0 && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 border-b border-slate-200">
                      Pratinjau Nomor Undian ({lotteryImportValidation.validRows.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[13px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-1.5 px-3">Nomor</th>
                            <th className="py-1.5 px-3">Peserta</th>
                            <th className="py-1.5 px-3">Cabang</th>
                            <th className="py-1.5 px-3">Babak</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {lotteryImportValidation.validRows.slice(0, 20).map((r, i) => (
                            <tr key={i}>
                              <td className="py-1.5 px-3 whitespace-nowrap">
                                {r.previousNumber ? (
                                  <span className="text-slate-500 line-through mr-1.5">{r.previousNumber}</span>
                                ) : null}
                                <span className="font-mono font-bold text-emerald-700">{r.lotteryNumber}</span>
                              </td>
                              <td className="py-1.5 px-3 font-semibold text-slate-900">
                                {r.participantName}
                                <span className="block text-xs font-normal text-slate-500">{r.participantCode}</span>
                              </td>
                              <td className="py-1.5 px-3">{r.branchName}</td>
                              <td className="py-1.5 px-3">{r.stageName}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </AppModal>
      )}

      <ConfirmDialog
        isOpen={confirmLotteryStarted}
        onClose={() => setConfirmLotteryStarted(false)}
        onConfirm={() => void handleCommitLotteryImport()}
        title="Simpan Nomor Undian?"
        description={
          <>
            Penilaian sudah berjalan di <strong>{lotteryImportStartedStages.join(', ')}</strong>. Nomor undian peserta
            akan diganti dan tercatat di log aktivitas.
          </>
        }
        confirmLabel="Ya, Simpan"
        variant="warning"
        isLoading={isLotteryImporting}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingRelease)}
        onClose={() => {
          if (isReleasing) return;
          setPendingRelease(null);
          setReleaseError('');
        }}
        onConfirm={async () => {
          if (!pendingRelease) return;
          setIsReleasing(true);
          const res = await removeQuestionFromParticipant(
            pendingRelease.participantId,
            pendingRelease.questionId,
            pendingRelease.stageName
          );
          setIsReleasing(false);
          if (!res.success) {
            setReleaseError(res.message);
            return;
          }
          setFeedbackMessage({ type: 'success', text: `Maqra ${pendingRelease.questionCode} dilepas dari ${pendingRelease.participantName} di ${babakLabel(pendingRelease.stageName)}.` });
          setPendingRelease(null);
        }}
        title="Lepas maqra dari peserta?"
        description={
          pendingRelease ? (
            <>
              Maqra{' '}
              <strong>
                {pendingRelease.questionCode} · {pendingRelease.questionLabel}
              </strong>{' '}
              akan dilepas dari{' '}
              <strong>
                #{pendingRelease.participantNo} {pendingRelease.participantName}
              </strong>{' '}
              di <strong>{babakLabel(pendingRelease.stageName)}</strong>.
            </>
          ) : null
        }
        confirmLabel="Lepas maqra"
        variant="danger"
        isLoading={isReleasing}
        confirmDisabled={Boolean(releaseError)}
      >
        {releaseError && (
          <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900" data-testid="release-maqra-error">
            <p className="font-bold">Gagal melepas</p>
            <p className="mt-0.5">{releaseError}</p>
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={Boolean(deletingQuestion)}
        onClose={() => setDeletingQuestion(null)}
        onConfirm={async () => {
          if (!deletingQuestion) return;
          const res = await deleteQuestion(deletingQuestion.id);
          setFeedbackMessage({
            type: res.success ? 'success' : 'error',
            text: res.message
          });
          setDeletingQuestion(null);
        }}
        title="Hapus Soal Maqra?"
        description={
          deletingQuestion ? (
            <>
              Maqra <strong className="font-mono">{deletingQuestion.code}</strong> —{' '}
              <strong>{deletingQuestion.title}</strong> akan dihapus dari Bank Soal. Tindakan ini tidak dapat
              dibatalkan.
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus Maqra"
        variant="danger"
      />
      <AppModal
        isOpen={Boolean(editAssign)}
        onClose={() => {
          if (assignBusy) return;
          setEditAssign(null);
          setAssignError('');
        }}
        title="Ubah Maqra Peserta"
        subtitle={editAssign ? `${editAssign.participantNo ? `#${editAssign.participantNo} ` : ''}${editAssign.participantName} · ${editAssign.stageName}` : undefined}
      >
        {editAssign && (
          <OnsiteMaqraForm
            submitLabel="Simpan Perubahan"
            initial={
              editAssign.questionObj
                ? { surahNumber: editAssign.questionObj.surahNumber, startAyah: editAssign.questionObj.startAyah, endAyah: editAssign.questionObj.endAyah }
                : undefined
            }
            reasonRequired
            sharedWith={sharedCountOf(editAssign)}
            busy={assignBusy}
            error={assignError}
            onSubmit={async (v, meta) => {
              setAssignBusy(true);
              setAssignError('');
              const res = await updateParticipantMaqra({
                participantId: editAssign.participantId,
                stageName: editAssign.stageName,
                action: 'change',
                questionId: editAssign.questionId,
                range: { surahNumber: v.surahNumber, surahName: v.surahName, startAyah: v.startAyah, endAyah: v.endAyah, pageStart: v.pageStart, pageEnd: v.pageEnd },
                scope: meta.scope,
                reason: meta.reason
              });
              setAssignBusy(false);
              if (!res.success) {
                setAssignError(res.message);
                return;
              }
              setFeedbackMessage({ type: 'success', text: res.message });
              setEditAssign(null);
            }}
            onCancel={() => {
              setEditAssign(null);
              setAssignError('');
            }}
          />
        )}
      </AppModal>
      <AppModal
        isOpen={addAssignOpen}
        onClose={() => {
          if (assignBusy) return;
          setAddAssignOpen(false);
          setAssignError('');
        }}
        title="Tambah Maqra Peserta"
        subtitle="Maqra baru untuk satu peserta, langsung tersimpan di Bank Soal."
      >
        <div className="space-y-3">
          <label className="block">
            <span className={ui.label}>Peserta</span>
            <select value={addAssignParticipant} onChange={(e) => setAddAssignParticipant(e.target.value)} className={ui.input} data-testid="assign-add-participant">
              <option value="">Pilih peserta</option>
              {participants
                .filter((p) => selectedBranch === 'Semua Cabang' || p.branchName === selectedBranch)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.lotteryNumber ? `#${p.lotteryNumber} ` : ''}
                    {p.name} · {p.branchName} · {p.stageName}
                  </option>
                ))}
            </select>
          </label>
          <OnsiteMaqraForm
            submitLabel="Tambah Maqra"
            busy={assignBusy}
            error={assignError}
            onSubmit={async (v) => {
              const p = participants.find((x) => x.id === addAssignParticipant);
              if (!p) {
                setAssignError('Pilih peserta terlebih dahulu.');
                return;
              }
              setAssignBusy(true);
              setAssignError('');
              const res = await updateParticipantMaqra({
                participantId: p.id,
                stageName: p.stageName,
                action: 'add',
                range: { surahNumber: v.surahNumber, surahName: v.surahName, startAyah: v.startAyah, endAyah: v.endAyah, pageStart: v.pageStart, pageEnd: v.pageEnd }
              });
              setAssignBusy(false);
              if (!res.success) {
                setAssignError(res.message);
                return;
              }
              setFeedbackMessage({ type: 'success', text: res.message });
              setAddAssignOpen(false);
              setAddAssignParticipant('');
            }}
            onCancel={() => {
              setAddAssignOpen(false);
              setAssignError('');
            }}
          />
        </div>
      </AppModal>
    </div>
  );
};
