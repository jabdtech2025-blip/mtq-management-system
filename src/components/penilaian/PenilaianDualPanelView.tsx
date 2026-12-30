import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { formatDeduction } from '../../utils/numberFormat';
import { applyStageLotteryNumbers } from '../../utils/participantSort';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  PenTool,
  Highlighter,
  Eraser,
  Undo2,
  Trash2,
  Lock,
  Save,
  ChevronDown,
  Clock,
  CheckCircle,
  AlertTriangle,
  Minus,
  Plus,
  RotateCcw,
  Menu,
  ShieldCheck,
  Check,
  RefreshCw,
  Hand
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { useResizablePanel } from '../../hooks/useResizablePanel';
import { Modal, ConfirmDialog } from '../ui';
import { ageFromBirthDate } from '../../utils/birthDate';
import { CanvasStroke, NormalizedPoint, AssignedMaqraItem } from '../../types/mtq';
import {
  calculateAssessmentScore,
  getActiveRubricFields,
  judgeScopeIncludesField,
  resolveCategoryField,
  resolveJudgeFieldScope
} from '../../services/scoringEngine';
import {
  detectLocalMushaf,
  getKnownLocalMushafAvailability,
  getMushafPageSources,
  prefetchMushafPages
} from '../../services/mushafSource';
import { ui } from '../ui/formStyles';
import { OnsiteMaqraForm, type OnsiteMaqraValue } from './OnsiteMaqraForm';
import { decideMushafSwipe, mushafKeyToPageTurn, turnMushafPage, type MushafPageTurn } from '../../utils/mushafPageTurn';

/** Label maqra lengkap: "QS. At-Taghabun (64): 1–9 · Hal. 556" */
const formatMaqraLabel = (q: AssignedMaqraItem): string => {
  if (!q.surahName) return q.title || q.code || 'Maqra';
  const surah = `QS. ${q.surahName}${q.surahNumber ? ` (${q.surahNumber})` : ''}`;
  const ayat =
    q.startAyah !== undefined && q.startAyah !== null
      ? `: ${q.startAyah}${q.endAyah !== undefined && q.endAyah !== null && q.endAyah !== q.startAyah ? `–${q.endAyah}` : ''}`
      : '';
  const ps = q.pageStart || q.pageNumber;
  const pe = q.pageEnd || ps;
  const page = ps ? ` · Hal. ${ps}${pe && pe !== ps ? `–${pe}` : ''}` : '';
  return `${surah}${ayat}${page}`;
};

export const PenilaianDualPanelView: React.FC = () => {
  const {
    currentTenant,
    participants: rawParticipants,
    stageParticipations,
    selectedParticipantId,
    setSelectedParticipantId,
    setCurrentView,
    currentUser,
    users,
    monitoringJudgeId,
    errorCategories,
    rubricVersions,
    assessments,
    initializeAssessment,
    updateErrorCount,
    saveAnnotations,
    loadAssessmentAnnotations,
    finalizeAssessment,
    getJudgeAssessment,
    getParticipantStageQuestions,
    syncStatus,
    lastSyncTime,
    toggleSidebar,
    judgeAssignments,
    getActiveRubricForBranch,
    stages,
    questions,
    updateParticipantMaqra
  } = useMtq();
  // Nomor undian yang tampil = hasil undian babak (bila sudah diundi)
  const participants = useMemo(
    () => applyStageLotteryNumbers(rawParticipants, stageParticipations),
    [rawParticipants, stageParticipations]
  );

  // Pembatas mushaf ↔ panel penilaian yang bisa digeser (lebar disimpan per perangkat)
  const scoringPanel = useResizablePanel({ storageKey: 'mtq_scoring_panel_width' });

  // Find current participant (handle empty state gracefully)
  const currentParticipant =
    participants.find((p) => p.id === selectedParticipantId) || participants[0] || null;
  const activeRubric = currentParticipant
    ? getActiveRubricForBranch(
        currentParticipant.branchName,
        currentParticipant.branchId
      )
    : null;

  const activeStageName = currentParticipant?.stageName || 'Penyisihan';

  // Multi-Question support: strictly retrieved per stage via getParticipantStageQuestions (NO cross-stage fallback!)
  const participantAssignedQuestions = useMemo<AssignedMaqraItem[]>(() => {
    if (!currentParticipant) return [];
    return getParticipantStageQuestions(currentParticipant.id, activeStageName);
  }, [currentParticipant, activeStageName, getParticipantStageQuestions]);

  const [activeQuestionId, setActiveQuestionId] = useState<string>('');

  // Synchronize activeQuestionId when participant changes
  useEffect(() => {
    if (participantAssignedQuestions.length > 0) {
      if (!participantAssignedQuestions.some((q: AssignedMaqraItem) => q.questionId === activeQuestionId)) {
        const first = participantAssignedQuestions[0];
        setActiveQuestionId(first.questionId);
        const startP = first.pageStart || first.pageNumber || 305;
        setCurrentPage(startP);
      }
    } else {
      setActiveQuestionId('');
    }
  }, [participantAssignedQuestions, activeQuestionId]);

  // Active question object
  const activeQuestionObj = useMemo(() => {
    return (
      participantAssignedQuestions.find((q: AssignedMaqraItem) => q.questionId === activeQuestionId) ||
      participantAssignedQuestions[0]
    );
  }, [participantAssignedQuestions, activeQuestionId]);

  // Active judge ID & Name with Admin Monitoring support
  const isAdminMode = currentUser.role !== 'judge';
  const activeJudgeId = isAdminMode
    ? (monitoringJudgeId || users.find((u) => u.role === 'judge' && u.tenantId === currentTenant.id)?.id || '')
    : currentUser.id;
  const inspectedJudge = users.find((u) => u.id === activeJudgeId);
  const activeJudgeName =
    inspectedJudge?.name || (currentUser.role === 'judge' ? currentUser.name : 'Dewan Hakim');

  // Find active assessment scoped strictly by participant, judge, stage, and activeQuestionId
  const currentAssessment = currentParticipant
    ? getJudgeAssessment(currentParticipant.id, activeJudgeId, activeStageName, activeQuestionId)
    : undefined;

  const isFinalized = currentAssessment?.status === 'finalized';

  // Hemat egress: coretan mushaf lembar ini diunduh saat lembar dibuka. Selama belum termuat, pena/penghapus
  // dinonaktifkan agar coretan lama di database tidak tertimpa.
  const annotationsPending = Boolean(currentAssessment && currentAssessment.annotationsLoaded === false);
  const [annotationsLoadFailed, setAnnotationsLoadFailed] = useState(false);
  const pendingAssessmentId = annotationsPending ? currentAssessment?.id : undefined;
  const loadAnnotationsRef = useRef(loadAssessmentAnnotations);
  loadAnnotationsRef.current = loadAssessmentAnnotations;
  useEffect(() => {
    if (!pendingAssessmentId) {
      setAnnotationsLoadFailed(false);
      return;
    }
    let cancelled = false;
    const tryLoad = () => {
      void loadAnnotationsRef.current([pendingAssessmentId]).then((ok) => {
        if (!cancelled) setAnnotationsLoadFailed(!ok);
      });
    };
    tryLoad();
    // Coba lagi saat perangkat kembali online
    const onOnline = () => tryLoad();
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [pendingAssessmentId]);

  // Canvas & Image refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const prevPageRef = useRef<number | null>(null);

  const [currentPage, setCurrentPage] = useState<number>(
    activeQuestionObj?.pageStart || activeQuestionObj?.pageNumber || currentParticipant?.pageNumber || 305
  );
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const pageSheetRef = useRef<HTMLDivElement | null>(null);
  const [showSwipeHint, setShowSwipeHint] = useState(false);

  /** Balik halaman mushaf (arah mushaf: berikutnya ada di kiri) dengan animasi geser singkat. */
  const turnPage = useCallback((turn: MushafPageTurn) => {
    setCurrentPage((p) => {
      const next = turnMushafPage(p, turn);
      if (next !== p && pageSheetRef.current?.animate) {
        const reduce =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!reduce) {
          pageSheetRef.current.animate(
            [
              { transform: `translateX(${turn === 'next' ? -28 : 28}px)`, opacity: 0.55 },
              { transform: 'translateX(0)', opacity: 1 }
            ],
            { duration: 180, easing: 'ease-out' }
          );
        }
      }
      return next;
    });
  }, []);

  // High-Res Scanned Mushaf Madinah state
  const [imageLoaded, setImageLoaded] = useState<boolean>(false);
  const [imageLoadError, setImageLoadError] = useState<boolean>(false);

  // Default tool is 'scroll' (bukan pena coretan) agar hakim dapat scroll mushaf dengan bebas kecuali memilih mode coretan
  const [activeTool, setActiveTool] = useState<'scroll' | 'pen' | 'marker' | 'eraser'>('scroll');
  const [activeColor, setActiveColor] = useState<string>('#dc2626'); // Red for Tajwid Jali
  const [strokeSize, setStrokeSize] = useState<number>(3);
  const [strokes, setStrokes] = useState<CanvasStroke[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentStroke, setCurrentStroke] = useState<NormalizedPoint[]>([]);

  // Tabloid portrait view mode ('mushaf' vs 'scoring') for narrow/portrait tablets
  const [tabletActiveTab, setTabletActiveTab] = useState<'mushaf' | 'scoring'>('mushaf');

  // Confirmation Modals
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isClearPageModalOpen, setIsClearPageModalOpen] = useState(false);

  // Sumber gambar mushaf: R2 (mushaf.mtqsystem.web.id), lalu file lokal public/mushaf/*.webp bila ada, lalu pihak ketiga
  const [hasLocalMushaf, setHasLocalMushaf] = useState<boolean | null>(() => getKnownLocalMushafAvailability());
  useEffect(() => {
    if (hasLocalMushaf !== null) return;
    let cancelled = false;
    void detectLocalMushaf().then((available) => {
      if (!cancelled) setHasLocalMushaf(available);
    });
    return () => {
      cancelled = true;
    };
  }, [hasLocalMushaf]);
  const imageSources = getMushafPageSources(currentPage, Boolean(hasLocalMushaf));
  const [imageSourceIndex, setImageSourceIndex] = useState<number>(0);
  // Tunggu hasil pemeriksaan sumber lokal (sekali per sesi) agar gambar tidak dimuat dua kali
  const currentImageUrl =
    hasLocalMushaf === null ? undefined : imageSources[imageSourceIndex] || imageSources[0];

  // Reset drawing state when switching participant, judge, stage, or question (TANPA mereset imageLoaded agar mushaf tidak loading terus!)
  useEffect(() => {
    setIsDrawing(false);
    setCurrentStroke([]);
  }, [currentParticipant?.id, activeJudgeId, activeStageName, activeQuestionId]);

  // Synchronize strokes from assessment state when not actively drawing (TANPA mereset imageLoaded!)
  useEffect(() => {
    if (!currentParticipant) {
      setStrokes([]);
      return;
    }
    if (!isDrawing) {
      const asm = getJudgeAssessment(
        currentParticipant.id,
        activeJudgeId,
        activeStageName,
        activeQuestionId
      );
      setStrokes(asm?.annotations || []);
    }
  }, [currentParticipant?.id, activeJudgeId, activeStageName, activeQuestionId, assessments, isDrawing, getJudgeAssessment]);

  // Handler to switch question
  // v1.6.1: hakim hanya dapat menambah maqra; ubah & hapus dilakukan admin di Bank Soal & Maqra
  const [maqraEdit, setMaqraEdit] = useState<null | 'add'>(null);
  const ownMaqraChangeRef = useRef(false);
  const [maqraNotice, setMaqraNotice] = useState(false);
  const maqraSignature = participantAssignedQuestions
    .map((q) => `${q.questionId}:${q.surahNumber ?? ''}:${q.startAyah ?? ''}:${q.endAyah ?? ''}`)
    .join('|');
  const lastMaqraSigRef = useRef<{ pid: string; sig: string } | null>(null);
  useEffect(() => {
    const pid = currentParticipant?.id || '';
    const prev = lastMaqraSigRef.current;
    lastMaqraSigRef.current = { pid, sig: maqraSignature };
    if (!prev || prev.pid !== pid || prev.sig === maqraSignature) return;
    if (ownMaqraChangeRef.current) {
      ownMaqraChangeRef.current = false;
      return;
    }
    // Maqra peserta ini diubah dari perangkat lain (hakim lain atau admin)
    setMaqraNotice(true);
    const t = setTimeout(() => setMaqraNotice(false), 8000);
    return () => clearTimeout(t);
  }, [currentParticipant?.id, maqraSignature]);
  const [maqraBusy, setMaqraBusy] = useState(false);
  const [maqraError, setMaqraError] = useState('');
  const closeMaqraEdit = () => {
    if (maqraBusy) return;
    setMaqraEdit(null);
    setMaqraError('');
  };
  const saveParticipantMaqra = async (value: OnsiteMaqraValue) => {
    if (!currentParticipant) return false;
    setMaqraBusy(true);
    setMaqraError('');
    ownMaqraChangeRef.current = true;
    const res = await updateParticipantMaqra({
      participantId: currentParticipant.id,
      stageName: activeStageName,
      action: 'add',
      range: { surahNumber: value.surahNumber, surahName: value.surahName, startAyah: value.startAyah, endAyah: value.endAyah, pageStart: value.pageStart, pageEnd: value.pageEnd }
    });
    setMaqraBusy(false);
    if (!res.success) {
      ownMaqraChangeRef.current = false;
      setMaqraError(res.message);
      return false;
    }
    setMaqraEdit(null);
    return true;
  };

  const handleSelectQuestion = (qId: string) => {
    setActiveQuestionId(qId);
    const q = participantAssignedQuestions.find((item: AssignedMaqraItem) => item.questionId === qId);
    if (q) {
      const targetPage = q.pageStart || q.pageNumber || 305;
      setCurrentPage(targetPage);
    }
  };

  // Unduh lebih dulu halaman maqra aktif (+1 halaman) agar tersimpan di cache tablet untuk kondisi offline
  useEffect(() => {
    if (hasLocalMushaf === null || !activeQuestionObj) return;
    const start = activeQuestionObj.pageStart || activeQuestionObj.pageNumber;
    const end = activeQuestionObj.pageEnd || start;
    const pages = activeQuestionObj.pageNumbers?.length
      ? activeQuestionObj.pageNumbers
      : Array.from({ length: Math.max(0, end - start) + 1 }, (_, i) => start + i);
    prefetchMushafPages([...pages, end + 1], hasLocalMushaf);
  }, [activeQuestionObj, hasLocalMushaf]);

  // Reset image state ONLY when currentPage actually changes
  useEffect(() => {
    if (prevPageRef.current !== currentPage) {
      prevPageRef.current = currentPage;
      setImageLoadError(false);
      setImageSourceIndex(0);
      if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
        setImageLoaded(true);
      } else {
        setImageLoaded(false);
      }
    }
  }, [currentPage]);

  // Redraw canvas with normalized coordinates
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const pageStrokes = strokes.filter((s) => s.page === currentPage);
    pageStrokes.forEach((stroke) => {
      if (!stroke.points || stroke.points.length < 2) return;

      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * canvas.width, stroke.points[0].y * canvas.height);

      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * canvas.width, stroke.points[i].y * canvas.height);
      }

      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.size * (canvas.width / 600);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (stroke.tool === 'marker') {
        ctx.globalAlpha = 0.45;
      } else {
        ctx.globalAlpha = 0.95;
      }

      ctx.stroke();
      ctx.globalAlpha = 1.0;
    });

    // Draw active drawing stroke if in progress
    if (currentStroke.length > 1 && activeTool !== 'eraser' && activeTool !== 'scroll') {
      ctx.beginPath();
      ctx.moveTo(currentStroke[0].x * canvas.width, currentStroke[0].y * canvas.height);
      for (let i = 1; i < currentStroke.length; i++) {
        ctx.lineTo(currentStroke[i].x * canvas.width, currentStroke[i].y * canvas.height);
      }
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = strokeSize * (canvas.width / 600);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = activeTool === 'marker' ? 0.45 : 0.95;
      ctx.stroke();
      ctx.globalAlpha = 1.0;
    }
  }, [strokes, currentPage, currentStroke, activeTool, activeColor, strokeSize]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas]);

  // Helper to get normalized coordinates from pointer event
  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): NormalizedPoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;

    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  // Erase stroke near point without white paint!
  const eraseStrokesNear = (point: NormalizedPoint) => {
    if (!currentParticipant || isFinalized || isEditLocked || annotationsPending) return;
    const ERASE_RADIUS = 0.035; // Normalized radius

    const remainingStrokes = strokes.filter((s) => {
      if (s.page !== currentPage) return true; // Keep other pages untouched
      const isNear = s.points.some((p) => {
        const dx = p.x - point.x;
        const dy = p.y - point.y;
        return Math.sqrt(dx * dx + dy * dy) < ERASE_RADIUS;
      });
      return !isNear;
    });

    if (remainingStrokes.length !== strokes.length) {
      setStrokes(remainingStrokes);
      saveAnnotations(currentParticipant.id, activeJudgeId, remainingStrokes, activeStageName, activeQuestionId);
    }
  };

  // Pointer event handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!currentParticipant || isFinalized || isEditLocked || annotationsPending || activeTool === 'scroll') return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    if (activeTool === 'eraser') {
      eraseStrokesNear(pt);
      setIsDrawing(true);
      return;
    }

    setIsDrawing(true);
    setCurrentStroke([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !currentParticipant || isFinalized || isEditLocked || activeTool === 'scroll') return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    if (activeTool === 'eraser') {
      eraseStrokesNear(pt);
      return;
    }

    setCurrentStroke((prev) => [...prev, pt]);
  };

  const handlePointerUp = () => {
    if (!isDrawing || !currentParticipant || isFinalized || isEditLocked || activeTool === 'scroll') {
      setIsDrawing(false);
      setCurrentStroke([]);
      return;
    }

    setIsDrawing(false);

    if (activeTool !== 'eraser' && currentStroke.length > 1) {
      const newStroke: CanvasStroke = {
        id: 'stroke-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
        page: currentPage,
        tool: activeTool === 'marker' ? 'marker' : 'pen',
        color: activeColor,
        size: strokeSize,
        points: currentStroke
      };
      const updated = [...strokes, newStroke];
      setStrokes(updated);
      saveAnnotations(currentParticipant.id, activeJudgeId, updated, activeStageName, activeQuestionId);
    }
    setCurrentStroke([]);
  };

  // Undo stroke on current page
  const handleUndo = () => {
    if (!currentParticipant || isFinalized || isEditLocked || annotationsPending) return;
    const pageStrokes = strokes.filter((s) => s.page === currentPage);
    if (pageStrokes.length === 0) return;

    const lastStroke = pageStrokes[pageStrokes.length - 1];
    const updated = strokes.filter((s) => s.id !== lastStroke.id);
    setStrokes(updated);
    saveAnnotations(currentParticipant.id, activeJudgeId, updated, activeStageName, activeQuestionId);
  };

  // Clear current page strokes only
  const handleConfirmClearPage = () => {
    if (!currentParticipant || isFinalized || isEditLocked || annotationsPending) return;
    const updated = strokes.filter((s) => s.page !== currentPage);
    setStrokes(updated);
    saveAnnotations(currentParticipant.id, activeJudgeId, updated, activeStageName, activeQuestionId);
    setIsClearPageModalOpen(false);
  };

  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const [isFlawlessConfirmed, setIsFlawlessConfirmed] = useState<boolean>(false);
  const [isFinalizing, setIsFinalizing] = useState<boolean>(false);

  // Babak (stage) milik peserta pada cabangnya — dipakai untuk cek "sudah disahkan" & penugasan
  const activeStage = useMemo(() => {
    if (!currentParticipant) return undefined;
    const sameName = stages.filter((s) => s.name === activeStageName);
    return (
      (currentParticipant.stageId && stages.find((s) => s.id === currentParticipant.stageId)) ||
      sameName.find((s) => currentParticipant.branchId && s.branchId === currentParticipant.branchId) ||
      sameName.find((s) => s.branchName === currentParticipant.branchName) ||
      sameName.find((s) => !s.branchId && (!s.branchName || s.branchName === 'Semua Cabang'))
    );
  }, [stages, activeStageName, currentParticipant]);

  // SELURUH penugasan aktif hakim ini di babak & cabang peserta (satu hakim bisa memegang beberapa rubrik/bidang).
  // Aturan ini disamakan dengan fungsi database is_assigned_judge.
  const activeJudgeAssignments = useMemo(() => {
    if (!currentParticipant) return [];
    return judgeAssignments.filter((ja) => {
      if (ja.judgeId !== activeJudgeId) return false;
      if (ja.status === 'Nonaktif') return false;
      const stageMatches =
        ja.stageId && activeStage?.id ? ja.stageId === activeStage.id : ja.stageName === activeStageName;
      if (!stageMatches) return false;
      if (ja.branchId && currentParticipant.branchId) {
        return ja.branchId === currentParticipant.branchId || ja.branchId === activeStage?.branchId;
      }
      return !ja.branchName || ja.branchName === 'Semua Cabang' || ja.branchName === currentParticipant.branchName;
    });
  }, [judgeAssignments, activeJudgeId, activeStageName, activeStage, currentParticipant]);
  const currentJudgeAssignment = activeJudgeAssignments[0] || null;
  // v1.6.1: hakim yang bertugas di babak ini boleh menetapkan/mengubah maqra peserta sampai babak disahkan
  const canJudgeSetMaqra = !isAdminMode && !activeStage?.isFinalized && activeJudgeAssignments.length > 0;

  // Pencegahan di sumbernya: hakim hanya boleh mengisi lembar bila ditugaskan dan babak belum disahkan
  const judgeLockReason: string | null = (() => {
    if (isAdminMode || !currentParticipant || isFinalized) return null;
    if (activeStage?.isFinalized) {
      return `Babak ${activeStageName} sudah disahkan. Lembar penilaian hanya dapat dilihat.`;
    }
    if (activeJudgeAssignments.length === 0) {
      return `Anda tidak ditugaskan menilai babak ${activeStageName} untuk cabang ${currentParticipant.branchName}. Hubungi panitia bila ini keliru.`;
    }
    return null;
  })();
  const isEditLocked = isAdminMode || Boolean(judgeLockReason);

  const assignedFieldName =
    currentJudgeAssignment?.judgeField ||
    inspectedJudge?.judgeField ||
    (currentUser.role === 'judge' ? currentUser.judgeField : '');
  const assignedFieldId = currentJudgeAssignment?.judgeFieldId;

  // Hakim multi-bidang: cakupan bidang hakim ini pada babak peserta (null = semua bidang).
  // Aturannya sama persis dengan pemeriksaan server (get_judge_stage_fields / JUDGE_FIELD_VIOLATION),
  // jadi kategori yang tampil = kategori yang boleh dipotong.
  const judgeFieldScope = useMemo(() => {
    if (!activeRubric) return null;
    if (activeJudgeAssignments.length === 0) {
      // Mode pengawasan admin / data lama tanpa penugasan resmi: pakai bidang profil hakim bila ada
      if (!assignedFieldId && !assignedFieldName) return null;
      return resolveJudgeFieldScope(
        [{ judgeFieldId: assignedFieldId, judgeField: assignedFieldName }],
        getActiveRubricFields(activeRubric),
        new Map(rubricVersions.flatMap((rv) => (rv.fields || []).map((f) => [f.id, f.name] as [string, string])))
      );
    }
    return resolveJudgeFieldScope(
      activeJudgeAssignments,
      getActiveRubricFields(activeRubric),
      new Map(rubricVersions.flatMap((rv) => (rv.fields || []).map((f) => [f.id, f.name] as [string, string])))
    );
  }, [activeRubric, activeJudgeAssignments, assignedFieldId, assignedFieldName, rubricVersions]);

  // Kategori kesalahan: hanya kategori milik rubrik cabang peserta, dan hanya bidang yang dipegang hakim ini
  const activeErrorCategories = useMemo(() => {
    const activeOnly = errorCategories.filter((cat) => cat.status !== 'Nonaktif');
    if (!activeRubric) return activeOnly;
    return activeOnly.filter((cat) => {
      const fieldName = resolveCategoryField(cat, activeRubric);
      return Boolean(fieldName) && judgeScopeIncludesField(judgeFieldScope, fieldName!);
    });
  }, [errorCategories, activeRubric, judgeFieldScope]);
  const errorCounts = currentAssessment?.errorCounts || {};
  const startingScore = activeRubric?.startingScore ?? 100.0;
  const liveScoreCalc = useMemo(() => {
    if (!activeRubric) return null;
    return calculateAssessmentScore(errorCounts, errorCategories, activeRubric, startingScore);
  }, [errorCounts, errorCategories, activeRubric, startingScore]);
  const totalDeductions = currentAssessment?.totalDeductions ?? liveScoreCalc?.totalDeductions ?? 0;
  const currentScore = currentAssessment ? currentAssessment.finalScore : (liveScoreCalc?.finalScore ?? startingScore);
  const pageAnnotationCount = strokes.filter((s) => s.page === currentPage).length;

  // Posisi halaman di dalam maqra aktif (mis. "Hal. maqra 1 dari 2"), hanya bila maqra > 1 halaman
  const maqraPageIndex = useMemo(() => {
    if (!activeQuestionObj) return null;
    const start = activeQuestionObj.pageStart || activeQuestionObj.pageNumber;
    const end = activeQuestionObj.pageEnd || start;
    if (!start || !end || end <= start) return null;
    if (currentPage < start || currentPage > end) return null;
    return { index: currentPage - start + 1, total: end - start + 1 };
  }, [activeQuestionObj, currentPage]);

  // Swipe ke samping untuk membalik halaman (hanya saat alat Geser aktif; pena/stabilo tetap mencoret).
  // Arah mushaf: geser jari ke kanan = halaman berikutnya.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || activeTool !== 'scroll') return;
    let start: { x: number; y: number; t: number; scrollLeft: number; maxScrollLeft: number } | null = null;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        start = null;
        return;
      }
      const t = e.touches[0];
      start = {
        x: t.clientX,
        y: t.clientY,
        t: Date.now(),
        scrollLeft: el.scrollLeft,
        maxScrollLeft: Math.max(0, el.scrollWidth - el.clientWidth)
      };
    };
    const onMove = (e: TouchEvent) => {
      // Dua jari = cubit/zoom, bukan membalik halaman
      if (e.touches.length > 1) start = null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const turn = t
        ? decideMushafSwipe({
            dx: t.clientX - start.x,
            dy: t.clientY - start.y,
            durationMs: Date.now() - start.t,
            scrollLeft: start.scrollLeft,
            maxScrollLeft: start.maxScrollLeft
          })
        : null;
      start = null;
      if (turn) turnPage(turn);
    };
    const onCancel = () => {
      start = null;
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
    };
  }, [activeTool, turnPage, currentParticipant?.id]);

  // Tombol panah keyboard (laptop): ← halaman berikutnya, → halaman sebelumnya
  useEffect(() => {
    if (!currentParticipant) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const turn = mushafKeyToPageTurn(e.key);
      if (!turn) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
          target.getAttribute('role') === 'separator' ||
          target.getAttribute('role') === 'slider')
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      turnPage(turn);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentParticipant, turnPage]);

  // Petunjuk swipe sekali per perangkat sentuh
  useEffect(() => {
    if (!currentParticipant || typeof window === 'undefined') return;
    if (!window.matchMedia?.('(pointer: coarse)').matches) return;
    let seen = false;
    try {
      seen = localStorage.getItem('mtq_mushaf_swipe_hint') === '1';
    } catch {
      seen = true;
    }
    if (seen) return;
    setShowSwipeHint(true);
    const timer = window.setTimeout(() => {
      setShowSwipeHint(false);
      try {
        localStorage.setItem('mtq_mushaf_swipe_hint', '1');
      } catch {
        /* penyimpanan tidak tersedia: petunjuk bisa muncul lagi, tidak masalah */
      }
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [currentParticipant?.id]);
  const isZeroErrorSheet = !currentAssessment || totalDeductions === 0;

  // Finalize action
  const handleConfirmFinalize = async () => {
    if (!currentParticipant || isFinalizing || isEditLocked) return;
    if (isZeroErrorSheet && !isFlawlessConfirmed) {
      setFinalizeError(
        'Lembar penilaian memiliki 0 kesalahan. Centang konfirmasi penampilan sempurna (0 kesalahan) terlebih dahulu sebelum mengunci nilai.'
      );
      return;
    }

    setIsFinalizing(true);
    setFinalizeError(null);
    try {
      if (!currentAssessment) {
        const initRes = initializeAssessment(
          currentParticipant.id,
          activeJudgeId,
          activeStageName,
          activeQuestionId
        );
        if (!initRes.success) {
          setFinalizeError(initRes.message);
          return;
        }
      }
      const result = await finalizeAssessment(
        currentParticipant.id,
        activeJudgeId,
        activeStageName,
        activeQuestionId,
        { confirmFlawless: isFlawlessConfirmed }
      );
      if (!result.success) {
        setFinalizeError(result.message);
      } else {
        setFinalizeError(null);
        setIsFlawlessConfirmed(false);
        setIsConfirmModalOpen(false);
      }
    } finally {
      setIsFinalizing(false);
    }
  };

  if (!currentParticipant) {
    return (
      <div className="p-8 text-center text-slate-500">
        <p className="font-semibold">Belum ada peserta yang terdaftar.</p>
        <button
          onClick={() => setCurrentView('kafilah')}
          className={`${ui.btnPrimary} mt-4`}
        >
          Ke Manajemen Kafilah & Peserta
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-white text-slate-800 select-none overflow-hidden">
      {/* Mobile-only Split Toggle Bar (< md) */}
      <div className="flex md:hidden items-center justify-between bg-slate-50 border-b border-slate-200 px-4 py-2 shrink-0">
        <span className="text-xs font-semibold text-slate-600 truncate">
          {currentParticipant.name}
        </span>
        <div className="flex bg-slate-200/80 border border-slate-200 rounded-md p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setTabletActiveTab('mushaf')}
            className={`px-3 py-1 rounded-sm text-xs font-semibold cursor-pointer transition-colors ${
              tabletActiveTab === 'mushaf' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Mushaf
          </button>
          <button
            type="button"
            onClick={() => setTabletActiveTab('scoring')}
            className={`px-3 py-1 rounded-sm text-xs font-semibold cursor-pointer transition-colors ${
              tabletActiveTab === 'scoring' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Nilai
          </button>
        </div>
      </div>

      {/* Main Dual-Panel Content */}
      <div
        ref={scoringPanel.containerRef}
        className={`flex-1 flex overflow-hidden bg-white ${scoringPanel.dragging ? 'select-none cursor-col-resize' : ''}`}
      >
        {/* Left Panel: Mushaf Viewer & Annotation Canvas */}
        <div
          className={`flex-1 flex flex-col bg-white border-r border-slate-200 relative min-w-0 ${
            tabletActiveTab === 'scoring' ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Mushaf Canvas Toolbar */}
          <div className="h-12 bg-slate-50 border-b border-slate-200 px-3 flex items-center justify-between gap-2 shrink-0 z-20 overflow-x-auto overflow-y-hidden">
            {/* Left Tools Group: Page Navigation & Zoom */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded-md p-0.5 shadow-sm">
                {/* Arah mushaf: panah kiri = halaman berikutnya, panah kanan = halaman sebelumnya */}
                <button
                  type="button"
                  onClick={() => turnPage('next')}
                  disabled={currentPage >= 604}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-sm hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                  title="Halaman Berikutnya (←)"
                  aria-label="Halaman Berikutnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-semibold text-slate-700 tabular-nums px-2 select-none whitespace-nowrap">
                  Hal. <strong className="text-slate-900 font-bold">{currentPage}</strong> / 604
                </span>
                <button
                  type="button"
                  onClick={() => turnPage('prev')}
                  disabled={currentPage <= 1}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-sm hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                  title="Halaman Sebelumnya (→)"
                  aria-label="Halaman Sebelumnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded-md p-0.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(70, z - 15))}
                  disabled={zoomLevel <= 70}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-sm hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                  title="Perkecil Tampilan"
                  aria-label="Perkecil Tampilan"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel(100)}
                  className="px-1.5 h-8 text-[13px] font-semibold text-slate-700 tabular-nums rounded-sm hover:bg-slate-100 transition-colors cursor-pointer min-w-[46px] text-center"
                  title="Klik untuk reset ukuran ke 100%"
                  aria-label={`Ukuran zoom ${zoomLevel} persen, klik untuk reset ke 100 persen`}
                >
                  {zoomLevel}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(180, z + 15))}
                  disabled={zoomLevel >= 180}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-sm hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                  title="Perbesar Tampilan"
                  aria-label="Perbesar Tampilan"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Right Tools Group: Drawing Tools, Colors, and Canvas Actions */}
            <div className="flex items-center gap-2 shrink-0">
              {isAdminMode ? (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 px-2.5 py-1.5 rounded-md shadow-sm">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  <span className="truncate max-w-[200px]">Mode Pantau Admin ({activeJudgeName.split(',')[0]})</span>
                </div>
              ) : isFinalized ? (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-md shadow-sm">
                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Terkunci (Final)</span>
                </div>
              ) : judgeLockReason ? (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 px-2.5 py-1.5 rounded-md shadow-sm">
                  <Lock className="w-3.5 h-3.5 text-slate-500" />
                  <span>Hanya Baca</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center bg-white border border-slate-200 rounded-md p-0.5 gap-0.5 shadow-sm">
                    <button
                      type="button"
                      onClick={() => setActiveTool('scroll')}
                      className={`w-8 h-8 inline-flex items-center justify-center rounded-sm transition-all cursor-pointer ${
                        activeTool === 'scroll'
                          ? 'bg-emerald-800 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                      title="Mode Geser / Scroll Mushaf (Default)"
                      aria-label="Mode Geser / Scroll Mushaf"
                    >
                      <Hand className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTool((prev) => (prev === 'pen' ? 'scroll' : 'pen'))}
                      className={`w-8 h-8 inline-flex items-center justify-center rounded-sm transition-all cursor-pointer ${
                        activeTool === 'pen'
                          ? 'bg-emerald-800 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                      title="Pena Koreksi Anotasi (Klik untuk mulai mencoret)"
                      aria-label="Pena Koreksi Anotasi"
                    >
                      <PenTool className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTool((prev) => (prev === 'marker' ? 'scroll' : 'marker'))}
                      className={`w-8 h-8 inline-flex items-center justify-center rounded-sm transition-all cursor-pointer ${
                        activeTool === 'marker'
                          ? 'bg-emerald-800 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                      title="Stabilo Transparan"
                      aria-label="Stabilo Transparan"
                    >
                      <Highlighter className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTool((prev) => (prev === 'eraser' ? 'scroll' : 'eraser'))}
                      className={`w-8 h-8 inline-flex items-center justify-center rounded-sm transition-all cursor-pointer ${
                        activeTool === 'eraser'
                          ? 'bg-emerald-800 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                      title="Penghapus Anotasi"
                      aria-label="Penghapus Anotasi"
                    >
                      <Eraser className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Color Dots */}
                  <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-md px-2 py-1.5 shadow-sm">
                    {[
                      { color: '#dc2626', label: 'Merah (Tajwid Jali / Kesalahan Berat)' },
                      { color: '#f59e0b', label: 'Kuning (Tajwid Khafi / Kesalahan Sedang)' },
                      { color: '#2563eb', label: 'Biru (Waqf & Ibtida / Nada)' },
                      { color: '#16a34a', label: 'Hijau (Catatan Dewan Hakim)' }
                    ].map((c) => (
                      <button
                        key={c.color}
                        type="button"
                        onClick={() => {
                          setActiveColor(c.color);
                          if (activeTool === 'eraser') setActiveTool('pen');
                        }}
                        style={{ backgroundColor: c.color }}
                        className={`w-5 h-5 rounded-full transition-all cursor-pointer ${
                          activeColor === c.color && activeTool !== 'eraser' && activeTool !== 'scroll'
                            ? 'ring-2 ring-emerald-700 ring-offset-1 scale-110 shadow-sm'
                            : 'opacity-75 hover:opacity-100 hover:scale-105'
                        }`}
                        title={c.label}
                        aria-label={c.label}
                      />
                    ))}
                  </div>

                  {/* History & Page Reset Actions */}
                  <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded-md p-0.5 shadow-sm">
                    <button
                      type="button"
                      onClick={handleUndo}
                      disabled={strokes.filter((s) => s.page === currentPage).length === 0}
                      className="w-8 h-8 inline-flex items-center justify-center rounded-sm hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                      title="Undo Goresan Terakhir (Ctrl+Z)"
                      aria-label="Undo Goresan Terakhir"
                    >
                      <Undo2 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsClearPageModalOpen(true)}
                      disabled={strokes.filter((s) => s.page === currentPage).length === 0}
                      className="w-8 h-8 inline-flex items-center justify-center rounded-sm hover:bg-rose-50 text-rose-600 hover:text-rose-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                      title="Bersihkan Semua Anotasi Halaman Ini"
                      aria-label="Bersihkan Semua Anotasi Halaman Ini"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Mushaf Page Container */}
          <div
            ref={containerRef}
            className="flex-1 overflow-y-auto overflow-x-auto p-0 m-0 bg-slate-100/60 relative flex justify-start items-start"
          >
            {showSwipeHint && (
              <div
                className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 rounded-full bg-slate-900/90 text-white text-xs font-semibold px-3 py-1.5 whitespace-nowrap shadow"
                role="status"
              >
                Geser ke kanan → halaman berikutnya
              </div>
            )}
            <div
              ref={pageSheetRef}
              style={{
                width: `${zoomLevel}%`,
                backgroundColor: '#ffffff'
              }}
              className="relative shrink-0 mx-auto select-none transition-[width] duration-150"
            >
              {participantAssignedQuestions.length === 0 && canJudgeSetMaqra && (
                <div className="absolute inset-0 flex flex-col items-center justify-start sm:justify-center bg-white z-30 p-5 min-h-[420px]" data-testid="onsite-maqra-panel">
                  <div className="w-full max-w-sm">
                    <h4 className="text-sm font-bold text-slate-900">Tetapkan Maqra</h4>
                    <p className="text-xs text-slate-500 mt-0.5 mb-4">
                      {currentParticipant?.name} · Babak {activeStageName}. Maqra langsung terlihat oleh hakim lain dan layar Live.
                    </p>
                    <OnsiteMaqraForm
                      busy={maqraBusy}
                      error={maqraEdit === null ? maqraError : ''}
                      onSubmit={(v) => void saveParticipantMaqra(v)}
                    />
                  </div>
                </div>
              )}
              {participantAssignedQuestions.length === 0 && !canJudgeSetMaqra && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-white z-30 p-6 text-center min-h-[420px]">
                  <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 mb-3">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 mb-1">
                    Maqra Belum Ditetapkan untuk Babak {activeStageName}
                  </h4>
                  <p className="text-xs text-slate-500 max-w-sm mb-4">
                    Peserta {currentParticipant?.name} ({currentParticipant?.participantId}) belum memiliki maqra yang ditetapkan pada Babak {activeStageName}. Silakan tetapkan soal di menu Bank Soal & Maqra terlebih dahulu.
                  </p>
                  {isAdminMode && (
                    <button
                      type="button"
                      onClick={() => setCurrentView('bank_soal')}
                      className={ui.btnPrimary}
                    >
                      <span>Buka Bank Soal & Maqra</span>
                    </button>
                  )}
                </div>
              )}

              {!imageLoaded && !imageLoadError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/95 z-20 min-h-[420px]">
                  <RefreshCw className="w-8 h-8 text-emerald-800 animate-spin mb-2" />
                  <p className="text-xs font-semibold text-slate-700">
                    Memuat Halaman Mushaf {currentPage}...
                  </p>
                </div>
              )}

              {imageLoadError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-50 z-20 p-6 text-center min-h-[420px]">
                  <div className="w-12 h-12 rounded-full bg-rose-100 flex items-center justify-center text-rose-600 mb-3">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 mb-1">
                    Mushaf Halaman {currentPage} Tidak Dapat Dimuat
                  </h4>
                  <p className="text-xs text-slate-500 max-w-sm mb-4">
                    Gagal memuat berkas gambar mushaf. Silakan periksa koneksi internet Anda atau tekan tombol coba lagi.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setImageLoadError(false);
                      setImageLoaded(false);
                      setImageSourceIndex(0);
                    }}
                    className={ui.btnPrimary}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Coba Lagi</span>
                  </button>
                </div>
              )}

              <img
                ref={imgRef}
                src={currentImageUrl}
                alt={`Mushaf Madinah Halaman ${currentPage}`}
                className="w-full h-auto block select-none pointer-events-none"
                loading="eager"
                onLoad={() => {
                  setImageLoaded(true);
                  setImageLoadError(false);
                }}
                onError={() => {
                  if (imageSourceIndex < imageSources.length - 1) {
                    setImageSourceIndex((idx) => idx + 1);
                  } else {
                    setImageLoadError(true);
                    setImageLoaded(false);
                  }
                }}
              />

              <canvas
                ref={canvasRef}
                width={1260}
                height={1780}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{ touchAction: activeTool === 'scroll' ? 'auto' : 'none' }}
                className={`absolute inset-0 w-full h-full ${
                  isEditLocked || isFinalized || annotationsPending || activeTool === 'scroll'
                    ? 'cursor-grab pointer-events-none'
                    : 'cursor-crosshair'
                }`}
              />
              {annotationsPending && (
                <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-full bg-white/95 border border-amber-200 shadow-sm px-3 py-1 text-xs font-semibold text-amber-800 whitespace-nowrap">
                  {annotationsLoadFailed
                    ? 'Coretan sebelumnya belum termuat (periksa koneksi). Pena dinonaktifkan sementara.'
                    : 'Memuat coretan sebelumnya…'}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Bar Info */}
          <div className="h-7 bg-slate-50 border-t border-slate-200 px-3 flex items-center justify-between text-xs text-slate-500 shrink-0">
            <span className="truncate">
              Standar Mushaf Madinah 15 Baris · {activeQuestionObj?.title || currentParticipant.assignedMaqra}
            </span>
            <span className="shrink-0 tabular-nums">
              {maqraPageIndex && (
                <span className="mr-2 font-semibold text-slate-600" data-testid="maqra-page-index">
                  Hal. maqra {maqraPageIndex.index} dari {maqraPageIndex.total} ·
                </span>
              )}
              {pageAnnotationCount} goresan anotasi
            </span>
          </div>
        </div>

        {/* Pembatas yang bisa digeser (layar lebar saja) */}
        <div
          {...scoringPanel.separatorProps}
          data-testid="scoring-panel-separator"
          className={`hidden md:flex w-2 shrink-0 cursor-col-resize items-center justify-center bg-slate-100 hover:bg-emerald-100 focus:bg-emerald-100 focus:outline-none transition-colors group touch-none ${
            scoringPanel.dragging ? 'bg-emerald-200' : ''
          }`}
        >
          <span className="h-10 w-0.5 rounded-full bg-slate-300 group-hover:bg-emerald-600 group-focus:bg-emerald-600" />
        </div>

        {/* Right Panel: Scoring & Deduction Controls */}
        <div
          data-resizable-panel
          style={scoringPanel.panelStyle}
          className={`w-full md:w-[390px] lg:w-[430px] xl:w-[460px] 2xl:w-[490px] shrink-0 bg-white text-slate-800 border-l border-slate-200 flex flex-col justify-between overflow-y-auto ${
            tabletActiveTab === 'mushaf' ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-4 space-y-4">
            {participantAssignedQuestions.length === 0 && !canJudgeSetMaqra && (
              <div className="p-3.5 bg-amber-50 rounded-lg border border-amber-200 text-center">
                <AlertTriangle className="w-5 h-5 text-amber-700 mx-auto mb-1.5" />
                <p className="text-xs font-bold text-amber-900">Maqra Belum Ditetapkan</p>
                <p className="text-xs text-amber-700 mt-0.5">
                  Peserta belum memiliki maqra yang ditetapkan pada Babak {activeStageName}. Penilaian tidak dapat dilakukan.
                </p>
              </div>
            )}

            {maqraNotice && (
              <div className="p-2.5 rounded-md bg-sky-50 border border-sky-200 text-xs text-sky-900" role="status" data-testid="maqra-changed-notice">
                Maqra peserta ini baru saja diperbarui.
              </div>
            )}

            {/* Participant Quick Info */}
            <div className="bg-gradient-to-br from-emerald-800 to-emerald-950 text-white rounded-lg shadow-sm border border-emerald-700/30 p-4">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-emerald-200 uppercase tracking-wider text-xs">
                  Peserta Sedang Dinilai
                </span>
                <span className="font-mono font-bold text-emerald-900 bg-white/90 px-2 py-0.5 rounded-sm border border-white/40 tabular-nums text-xs">
                  {currentParticipant.participantId}
                </span>
              </div>
              <p className="font-bold text-sm sm:text-base text-white leading-snug">
                {currentParticipant.name}
              </p>
              {(currentParticipant.fatherName || ageFromBirthDate(currentParticipant.birthDate) !== undefined) && (
                <p className="text-xs text-emerald-100 mt-0.5" data-testid="scoring-participant-father-age">
                  {currentParticipant.fatherName && (
                    <>
                      Nama Ayah: <span className="font-semibold text-white">{currentParticipant.fatherName}</span>
                    </>
                  )}
                  {currentParticipant.fatherName && ageFromBirthDate(currentParticipant.birthDate) !== undefined && ' · '}
                  {ageFromBirthDate(currentParticipant.birthDate) !== undefined && (
                    <>
                      Usia: <span className="font-semibold text-white">{ageFromBirthDate(currentParticipant.birthDate)} tahun</span>
                    </>
                  )}
                </p>
              )}
              <p className="text-xs text-emerald-100/90 mt-0.5 font-medium">
                {currentParticipant.kafilahName} ·{' '}
                {currentParticipant.lotteryNumber?.trim() ? `Undian #${currentParticipant.lotteryNumber}` : 'Belum diundi'} · Babak{' '}
                {activeStageName}
              </p>
              <div className="mt-2.5 pt-2 border-t border-emerald-700/50 text-xs" data-testid="scoring-maqra-package">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-emerald-200 font-medium">
                    {participantAssignedQuestions.length > 1
                      ? `Paket Maqra (${participantAssignedQuestions.length}) — pilih soal aktif:`
                      : 'Paket Maqra:'}
                  </span>
                  {canJudgeSetMaqra && participantAssignedQuestions.length > 0 && (
                    <span className="flex shrink-0 gap-1" data-testid="maqra-actions">
                      <button type="button" data-testid="maqra-add" onClick={() => setMaqraEdit('add')} className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 font-semibold text-white">+ Tambah</button>
                    </span>
                  )}
                </div>
                {participantAssignedQuestions.length === 0 ? (
                  <span className="text-white font-semibold">{currentParticipant.assignedMaqra || 'Belum Ditetapkan'}</span>
                ) : participantAssignedQuestions.length === 1 ? (
                  <p className="text-white font-semibold leading-snug">
                    {formatMaqraLabel(participantAssignedQuestions[0])}
                  </p>
                ) : (
                  <ol className="space-y-1">
                    {participantAssignedQuestions.map((q: AssignedMaqraItem, idx: number) => {
                      const isActive = q.questionId === activeQuestionId;
                      return (
                        <li key={`${q.id || q.questionId}-pkg-${idx}`}>
                          <button
                            type="button"
                            onClick={() => handleSelectQuestion(q.questionId)}
                            aria-pressed={isActive}
                            title={`${q.code || `Soal ${idx + 1}`}: ${q.title}`}
                            className={`w-full text-left px-2.5 py-1.5 rounded-md flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-white text-emerald-950 font-bold shadow-sm'
                                : 'bg-white/10 text-emerald-100 hover:bg-white/20'
                            }`}
                          >
                            <span className="flex items-start gap-1.5 min-w-0">
                              <span className="tabular-nums shrink-0">{idx + 1}.</span>
                              <span className="truncate">{formatMaqraLabel(q)}</span>
                            </span>
                            {isActive && (
                              <span className="shrink-0 px-1.5 py-px rounded bg-emerald-100 text-emerald-900 text-[11px] font-bold uppercase tracking-wide">
                                aktif
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </div>

            {/* Live Score Display — Nilai besar, jelas, tabular-nums anti-shift */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Nilai Akhir Hakim
              </p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="text-3xl font-extrabold tracking-tight tabular-nums text-slate-900 min-w-[110px]">
                  {currentScore.toFixed(2)}
                </span>
                <span className="text-sm text-slate-500 tabular-nums font-semibold">/ 100</span>
              </div>
              <p className="text-xs text-slate-600 mt-1 tabular-nums">
                Total Pengurangan: <span className={`font-bold ${totalDeductions > 0 ? 'text-rose-700' : 'text-slate-600'}`}>{formatDeduction(totalDeductions)} poin</span>
              </p>
              {currentAssessment?.fieldScores && Object.keys(currentAssessment.fieldScores).length > 0 && (
                <div className="grid grid-cols-2 gap-1.5 mt-2.5 pt-2 border-t border-slate-200">
                  {Object.entries(currentAssessment.fieldScores).map(([field, score]) => (
                    <div key={field} className="flex justify-between items-center text-xs bg-white px-2.5 py-1 rounded-sm border border-slate-200">
                      <span className="text-slate-600 font-medium truncate">{field}</span>
                      <span className="tabular-nums font-bold text-slate-900">{score.toFixed(1)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Error Categories Counters — Tombol + / - minimal 48x48px (w-12 h-12), tanpa layout shift */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Rubrik Pengurangan Kesalahan
                </h3>
                <span className="text-xs text-slate-500 font-medium">
                  {isAdminMode
                    ? 'Mode Pantau'
                    : isFinalized
                    ? 'Terkunci'
                    : judgeLockReason
                    ? 'Hanya baca'
                    : 'Ketuk tombol + / -'}
                </span>
              </div>
              {activeRubric && (
                <p className="text-xs text-slate-600" data-testid="judge-field-scope">
                  Bidang tugas:{' '}
                  <span className="font-semibold text-emerald-800">
                    {judgeFieldScope ? judgeFieldScope.join(', ') : 'Semua bidang'}
                  </span>
                </p>
              )}

              <div className="space-y-2.5">
                {activeErrorCategories.length === 0 ? (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-center text-xs text-slate-500">
                    <p className="font-semibold text-slate-700">Belum Ada Kategori Kesalahan Terhubung</p>
                    <p className="text-xs mt-1 text-slate-500">
                      {judgeFieldScope
                        ? `Tidak ada kategori kesalahan untuk bidang ${judgeFieldScope.join(', ')} pada rubrik cabang ini. Hubungkan kategori kesalahan ke bidang tersebut di Master Data.`
                        : 'Belum ada kategori kesalahan yang dikonfigurasi pada database.'}
                    </p>
                  </div>
                ) : (
                  activeErrorCategories.map((cat) => {
                    const count = errorCounts[cat.id] || 0;
                    const exactDeduction =
                      currentAssessment?.deductions?.[cat.id] ??
                      liveScoreCalc?.deductions?.[cat.id] ??
                      count * cat.defaultDeduction;

                    return (
                      <div
                        key={cat.id}
                        className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline flex-wrap gap-x-1.5 gap-y-0.5">
                            <span className="text-sm font-bold text-slate-900 break-words leading-snug">
                              {cat.name}
                            </span>
                            <span className="text-xs font-medium text-slate-500 tabular-nums">
                              {formatDeduction(cat.defaultDeduction)}/kesalahan
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 leading-normal line-clamp-1 mt-0.5" title={cat.scope}>
                            {cat.scope}
                          </p>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          {/* Fixed-width numeric box so changing 0 -> 10 never shifts buttons */}
                          <div className="text-right w-14 shrink-0">
                            <span className="font-extrabold text-base text-slate-900 block tabular-nums">
                              {count}
                            </span>
                            <span className={`text-xs font-semibold block tabular-nums ${exactDeduction > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                              {formatDeduction(exactDeduction)}
                            </span>
                          </div>

                          {/* Plus / Minus Buttons >= 48x48px (w-12 h-12) */}
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateErrorCount(
                                  currentParticipant.id,
                                  activeJudgeId,
                                  cat.id,
                                  -1,
                                  activeStageName,
                                  activeQuestionId || currentParticipant.questionId || undefined
                                )
                              }
                              disabled={count <= 0 || isFinalized || isEditLocked}
                              className="w-12 h-12 rounded-md bg-white border border-slate-300 hover:bg-slate-100 active:bg-slate-200 disabled:opacity-30 disabled:pointer-events-none text-slate-800 flex items-center justify-center font-bold transition-colors shadow-sm cursor-pointer shrink-0"
                              title="Kurangi 1 Kesalahan"
                              aria-label={`Kurangi kesalahan ${cat.name}`}
                            >
                              <Minus className="w-5 h-5" />
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                updateErrorCount(
                                  currentParticipant.id,
                                  activeJudgeId,
                                  cat.id,
                                  1,
                                  activeStageName,
                                  activeQuestionId || currentParticipant.questionId || undefined
                                )
                              }
                              disabled={isFinalized || isEditLocked}
                              className="w-12 h-12 rounded-md bg-emerald-800 hover:bg-emerald-700 active:bg-emerald-900 disabled:opacity-30 disabled:pointer-events-none text-white flex items-center justify-center font-bold transition-colors shadow-sm cursor-pointer shrink-0"
                              title="Tambah 1 Kesalahan"
                              aria-label={`Tambah kesalahan ${cat.name}`}
                            >
                              <Plus className="w-5 h-5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Bottom Panel Actions — menempel di bawah panel agar tombol Simpan selalu terlihat */}
          <div className="sticky bottom-0 z-10 p-4 border-t border-slate-200 bg-slate-50 space-y-2.5 shadow-[0_-6px_12px_-8px_rgba(15,23,42,0.18)]">
            {isAdminMode ? (
              <div className="p-3 bg-slate-100 border border-slate-200 rounded-md text-center">
                <ShieldCheck className="w-4 h-4 text-emerald-800 mx-auto mb-1" />
                <p className="text-xs font-bold text-slate-900">
                  Mode Pemantauan Admin (Hanya Baca)
                </p>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  Dewan hakim: {activeJudgeName}
                </p>
              </div>
            ) : isFinalized ? (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-center">
                <CheckCircle className="w-4 h-4 text-emerald-700 mx-auto mb-1" />
                <p className="text-xs font-bold text-emerald-900">
                  Penilaian Berhasil Dikunci
                </p>
                <p className="text-xs text-emerald-700 mt-0.5 tabular-nums">
                  Difinalisasi pada: {currentAssessment?.finalizedAt || lastSyncTime}
                </p>
              </div>
            ) : judgeLockReason ? (
              <div
                role="status"
                data-testid="judge-lock-reason"
                className="p-3 bg-amber-50 border border-amber-200 rounded-md text-center"
              >
                <Lock className="w-4 h-4 text-amber-700 mx-auto mb-1" />
                <p className="text-xs font-bold text-amber-900">Lembar Hanya Dapat Dilihat</p>
                <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">{judgeLockReason}</p>
              </div>
            ) : participantAssignedQuestions.length === 0 ? (
              <div className="p-3 bg-slate-100 border border-slate-200 rounded-md text-center">
                <p className="text-xs font-bold text-slate-700">
                  Maqra Belum Ditetapkan
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {canJudgeSetMaqra
                    ? 'Tetapkan maqra di panel mushaf untuk memulai penilaian.'
                    : 'Tetapkan soal terlebih dahulu untuk memulai penilaian.'}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(true)}
                className="w-full h-12 bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-sm rounded-md shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>Simpan Penilaian</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCurrentView('rekap_nilai')}
              className="w-full h-10 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold text-xs rounded-md transition-colors cursor-pointer"
            >
              Lihat Rekap Nilai Babak Ini
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Finalizing Assessment */}
      <Modal
        isOpen={isConfirmModalOpen}
        onClose={() => {
          if (isFinalizing) return;
          setIsConfirmModalOpen(false);
        }}
        isBusy={isFinalizing}
        title="Kunci Penilaian Hakim?"
        subtitle={`Peserta #${currentParticipant.lotteryNumber} - ${currentParticipant.name}`}
        icon={
          <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                if (isFinalizing) return;
                setIsConfirmModalOpen(false);
              }}
              disabled={isFinalizing}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmFinalize}
              disabled={isFinalizing || (isZeroErrorSheet && !isFlawlessConfirmed)}
              data-testid="confirm-finalize-submit-btn"
              className={ui.btnPrimary}
            >
              {isFinalizing ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Mengunci...
                </>
              ) : (
                'Ya, Kunci Penilaian'
              )}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {finalizeError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-md text-xs font-semibold">
              <p>{finalizeError}</p>
            </div>
          )}

          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Nilai Akhir:</span>
              <span className="tabular-nums font-bold text-slate-900">{currentScore.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total Pengurangan:</span>
              <span className={`tabular-nums ${totalDeductions > 0 ? 'text-rose-600' : 'text-slate-600'}`}>{formatDeduction(totalDeductions)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Goresan Anotasi Mushaf:</span>
              <span className="tabular-nums text-slate-800">{strokes.length} goresan</span>
            </div>
          </div>

          {isZeroErrorSheet && (
            <div className="bg-amber-50 border border-amber-300 rounded-md p-3.5 text-xs text-amber-900 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Konfirmasi Nilai Sempurna ({startingScore.toFixed(2)})</p>
                  <p className="mt-0.5 text-xs leading-relaxed">
                    Lembar penilaian ini mencatat 0 pengurangan kesalahan. Silakan centang konfirmasi di bawah ini untuk memfinalisasi nilai sempurna.
                  </p>
                </div>
              </div>
              <label className="flex items-start gap-2.5 pt-2 border-t border-amber-200/80 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isFlawlessConfirmed}
                  onChange={(e) => {
                    setIsFlawlessConfirmed(e.target.checked);
                    if (e.target.checked) setFinalizeError(null);
                  }}
                  data-testid="confirm-flawless-checkbox"
                  className="mt-0.5 w-4 h-4 rounded-sm border-amber-400 text-emerald-700 focus:ring-emerald-600"
                />
                <span className="text-xs font-bold text-amber-950 leading-snug">
                  Saya mengonfirmasi bahwa peserta tampil sempurna tanpa kesalahan.
                </span>
              </label>
            </div>
          )}

          <p className="text-xs text-slate-600 leading-relaxed">
            Setelah dikunci, formulir penilaian dan coretan mushaf Anda untuk peserta ini akan menjadi{' '}
            <strong>read-only (tidak dapat diubah)</strong>.
          </p>
        </div>
      </Modal>

      {/* Confirmation Modal for Clearing Page */}
      <ConfirmDialog
        isOpen={isClearPageModalOpen}
        onClose={() => setIsClearPageModalOpen(false)}
        onConfirm={handleConfirmClearPage}
        title={`Bersihkan Halaman ${currentPage}?`}
        description={`Semua goresan anotasi pada halaman ini untuk peserta ${currentParticipant.name} akan dihapus. Halaman mushaf lainnya tidak akan terpengaruh.`}
        confirmLabel="Hapus Anotasi Halaman"
        cancelLabel="Batal"
        variant="danger"
      />
      <Modal
        isOpen={maqraEdit === 'add'}
        onClose={closeMaqraEdit}
        title="Tambah Maqra"
        subtitle={currentParticipant ? `${currentParticipant.name} · Babak ${activeStageName}` : undefined}
      >
        <OnsiteMaqraForm
          submitLabel="Tambah Maqra"
          busy={maqraBusy}
          error={maqraError}
          onSubmit={(v) => void saveParticipantMaqra(v)}
          onCancel={closeMaqraEdit}
        />
      </Modal>
    </div>
  );
};
