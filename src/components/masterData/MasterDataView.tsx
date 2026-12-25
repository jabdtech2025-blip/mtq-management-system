import React, { useState, useMemo } from 'react';
import { TableScroll } from '../ui/TableScroll';
import {
  SlidersHorizontal,
  Layers,
  GraduationCap,
  Trophy,
  Users,
  AlertCircle,
  AlertTriangle,
  Pencil,
  Plus,
  Trash2,
  X,
  Check,
  CheckCircle2,
  BookOpen,
  ArrowUpDown,
  Shield,
  FileText,
  Copy,
  Archive,
  Power,
  Sparkles,
  Edit3,
  Lock
} from 'lucide-react';
import { useMtq, type CategoryRevisionResult } from '../../context/MtqContext';
import { CopyErrorCategoriesModal } from './CopyErrorCategoriesModal';
import { ConfirmDialog, Modal, PageHeader, Tabs } from '../ui';
import { cleanName, generateCategoryCode, generateCode } from '../../utils/autoCode';
import {
  eligibleCombinedSourceStages,
  formatCombinedFormula,
  isValidCombinedWeight,
  normalizeCombinedScoring
} from '../../utils/combinedScoring';
import {
  ErrorCategory,
  CompetitionStage,
  JudgeAssignment,
  RubricVersion,
  RubricField,
  CompetitionRuleConfig
} from '../../types/mtq';
import { ui } from '../ui/formStyles';
import { findDefaultRule, isDefaultRule } from '../../services/competitionRules';
import { StatusPill } from '../ui/StatusPill';
import { getStageCompletion } from '../../services/completion';

type MasterTab = 'kategori' | 'rubrik' | 'aturan_cabang' | 'babak' | 'cabang' | 'hakim';

const { iconBtn, iconBtnDanger } = ui;

/** Pesan database dibuat mudah dibaca: buang kode teknis di depan, terjemahkan pelanggaran relasi. */
export function friendlyDbError(message: string): string {
  const msg = String(message || '').trim();
  if (/foreign key|violates foreign key|23503/i.test(msg)) {
    return 'Data ini masih dipakai data lain (mis. lembar penilaian), jadi tidak bisa dihapus. Nonaktifkan saja agar tidak dipakai lagi.';
  }
  return msg.replace(/^[A-Z][A-Z_]{3,}:\s*/, '') || 'Gagal menyimpan ke database. Coba lagi.';
}

export const MasterDataView: React.FC = () => {
  const {
    errorCategories,
    addErrorCategory,
    updateErrorCategory,
    deleteErrorCategory,
    stages,
    addStage,
    updateStage,
    deleteStage,
    judgeAssignments,
    addJudgeAssignment,
    removeJudgeAssignment,
    updateJudgeAssignment,
    users,
    cabangList,
    addCabang,
    updateCabang,
    deleteCabang,
    rubricVersions,
    competitionRules,
    getActiveRubricForBranch,
    addRubricVersion,
    updateRubricVersion,
    activateRubricVersion,
    archiveRubricVersion,
    deleteRubricVersion,
    deleteRubricField,
    addCompetitionRule,
    updateCompetitionRule,
    deleteCompetitionRule,
    setDefaultRubric,
    currentTenant,
    participants,
    stageParticipations,
    assessments,
    getParticipantStageQuestions,
    getFieldCoverageForStage,
    reviseErrorCategory
  } = useMtq();

  // Halaman lain (mis. Manajemen Babak) bisa membuka tab tertentu lewat sessionStorage
  const [activeTab, setActiveTab] = useState<MasterTab>(() => {
    try {
      const requested = sessionStorage.getItem('mtq_master_tab');
      if (requested) {
        sessionStorage.removeItem('mtq_master_tab');
        if (['kategori', 'rubrik', 'aturan_cabang', 'babak', 'cabang', 'hakim'].includes(requested)) {
          return requested as MasterTab;
        }
      }
    } catch {
      /* penyimpanan tidak tersedia */
    }
    return 'kategori';
  });

  const fieldById = useMemo(() => {
    const map = new Map<string, RubricField>();
    rubricVersions.forEach((r) => r.fields.forEach((f) => map.set(f.id, f)));
    return map;
  }, [rubricVersions]);

  // Rubrik bawaan (aturan tanpa cabang) dan Aturan Cabang (opsional)
  const defaultRule = findDefaultRule(competitionRules, currentTenant.id);
  const branchRules = competitionRules.filter((r) => !isDefaultRule(r));

  // Cabang yang memakai rubrik (lewat Aturan Cabang / rubrik bawaan), cadangan: label cabang rubrik
  const branchesUsingRubric = (rubric: RubricVersion) => {
    if (defaultRule?.rubricVersionId === rubric.id) return 'Rubrik bawaan';
    const names = branchRules
      .filter((r) => r.rubricVersionId === rubric.id && r.status !== 'Arsip')
      .map((r) => r.branchName);
    return names.length > 0 ? names.join(', ') : rubric.branchName || '';
  };

  // Kategori dikelompokkan per rubrik (rubrik dari bidang kategori). Yang belum terpetakan di kelompok terakhir.
  const categoryGroups = useMemo(() => {
    const groups = new Map<string, { key: string; title: string; subtitle: string; items: ErrorCategory[] }>();
    rubricVersions.forEach((r) =>
      groups.set(r.id, { key: r.id, title: r.name, subtitle: branchesUsingRubric(r), items: [] })
    );
    const unmapped: ErrorCategory[] = [];
    errorCategories.forEach((cat) => {
      const rubric = cat.fieldId ? rubricVersions.find((r) => r.fields.some((f) => f.id === cat.fieldId)) : undefined;
      if (rubric) groups.get(rubric.id)!.items.push(cat);
      else unmapped.push(cat);
    });
    const list = Array.from(groups.values()).filter((g) => g.items.length > 0);
    if (unmapped.length > 0) {
      list.push({ key: '__unmapped__', title: 'Belum terpetakan ke bidang rubrik', subtitle: '', items: unmapped });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorCategories, rubricVersions, competitionRules]);

  // Categories Modal State
  const [editingCategory, setEditingCategory] = useState<ErrorCategory | null>(null);
  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState(false);
  const [isCopyCategoriesOpen, setIsCopyCategoriesOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catCode, setCatCode] = useState('');
  const [catScope, setCatScope] = useState('');
  const [catFieldId, setCatFieldId] = useState('');
  const [catDeduction, setCatDeduction] = useState<number>(0.5);

  // v1.4.0 Revisi kategori yang sudah dipakai lembar terkunci
  const [revision, setRevision] = useState<{
    category: ErrorCategory;
    newDeduction: number;
    newFieldId: string;
    preview: CategoryRevisionResult;
  } | null>(null);
  const [revisionReason, setRevisionReason] = useState('');
  const [revisionAck, setRevisionAck] = useState(false);
  const [revisionError, setRevisionError] = useState('');

  // Rubric Modal States
  const [isAddRubricOpen, setIsAddRubricOpen] = useState(false);
  const [newRubricName, setNewRubricName] = useState('');
  const [newRubricCode, setNewRubricCode] = useState('');
  const [newRubricBranchId, setNewRubricBranchId] = useState('');
  const [newRubricBranch, setNewRubricBranch] = useState('');
  const [newRubricVersion, setNewRubricVersion] = useState('1.0');
  const [newRubricStartingScore, setNewRubricStartingScore] = useState<number>(100);
  const [newRubricOfficialSource, setNewRubricOfficialSource] = useState('');
  const [newRubricDescription, setNewRubricDescription] = useState('');

  // Field Edit / Add Modal State
  const [editingRubric, setEditingRubric] = useState<RubricVersion | null>(null);
  const [editingField, setEditingField] = useState<RubricField | null>(null);
  const [isEditFieldOpen, setIsEditFieldOpen] = useState(false);
  const [fieldName, setFieldName] = useState('');
  const [fieldCode, setFieldCode] = useState('');
  const [fieldMaxScore, setFieldMaxScore] = useState<number>(30);
  const [fieldMinScore, setFieldMinScore] = useState<number>(0);
  const [fieldWeight, setFieldWeight] = useState<number>(1);
  const [fieldOrder, setFieldOrder] = useState<number>(1);
  const [fieldDescription, setFieldDescription] = useState('');

  // Rule Config Modal State
  const [editingRule, setEditingRule] = useState<CompetitionRuleConfig | null>(null);
  const [isEditRuleOpen, setIsEditRuleOpen] = useState(false);
  const [ruleBranchName, setRuleBranchName] = useState('');
  const [ruleRubricId, setRuleRubricId] = useState('');
  const [ruleTieBreakList, setRuleTieBreakList] = useState<string[]>(['total']);
  const [ruleQuotaPenyisihan, setRuleQuotaPenyisihan] = useState<number>(3);
  const [ruleQuotaFinal, setRuleQuotaFinal] = useState<number>(3);
  const [ruleOfficialSource, setRuleOfficialSource] = useState('');
  const [ruleIsVerified, setRuleIsVerified] = useState(true);

  // Babak Modal State
  const [isAddStageOpen, setIsAddStageOpen] = useState(false);
  const [stageName, setStageName] = useState('');
  const [stageOrder, setStageOrder] = useState<number>(stages.length + 1);
  const [stageQuota, setStageQuota] = useState<number>(3);
  const [stageChampionCount, setStageChampionCount] = useState<number>(3);
  const [stageBranch, setStageBranch] = useState(cabangList[0]?.name || 'Semua Cabang');
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [stageStatus, setStageStatus] = useState<'Menunggu' | 'Aktif'>('Menunggu');
  const [stageFormError, setStageFormError] = useState('');
  // Nilai juara gabungan: babak sumber yang dicentang beserta bobotnya (teks agar bisa mengetik desimal)
  const [stageCombinedSources, setStageCombinedSources] = useState<Record<string, { checked: boolean; weight: string }>>({});
  const [stageSelfWeight, setStageSelfWeight] = useState('1');

  // Generic add state
  const [isAddGenericOpen, setIsAddGenericOpen] = useState(false);
  const [genericName, setGenericName] = useState('');
  const [genericCode, setGenericCode] = useState('');

  // Delete Guard Warning State
  const [rubricToDelete, setRubricToDelete] = useState<RubricVersion | null>(null);
  const [fieldToDelete, setFieldToDelete] = useState<{ rubric: RubricVersion; field: RubricField } | null>(null);
  const [deleteWarningItem, setDeleteWarningItem] = useState<{
    type: 'cabang';
    id: string;
    name: string;
    activeCount: number;
    message: string;
  } | null>(null);

  // Penugasan Hakim Modal
  const [isAssignJudgeOpen, setIsAssignJudgeOpen] = useState(false);
  const [selectedJudgeId, setSelectedJudgeId] = useState(users.find((u) => u.role === 'judge')?.id || '');
  const [assignStageName, setAssignStageName] = useState('Penyisihan');
  const [assignBranchName, setAssignBranchName] = useState(cabangList[0]?.name || 'Semua Cabang');
  // Hakim multi-bidang: satu penugasan per bidang yang dicentang, atau satu penugasan "Semua Bidang"
  const [assignFieldIds, setAssignFieldIds] = useState<string[]>([]);
  const [assignAllFields, setAssignAllFields] = useState(false);

  // Feedback notifications
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  // Pesan gagal di dalam formulir yang sedang terbuka (formulir tetap terbuka agar isian tidak hilang)
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  // Kode otomatis: berhenti mengikuti nama begitu admin mengetik kodenya sendiri
  const [codeTouched, setCodeTouched] = useState(false);

  // Konfirmasi umum (hapus, nonaktifkan) dengan pesan gagal yang jelas di dalam jendela konfirmasi
  type PendingConfirm = {
    title: string;
    description: React.ReactNode;
    confirmLabel: string;
    variant: 'danger' | 'primary' | 'warning';
    run: () => Promise<{ success: boolean; message: string }>;
    /** Tawaran pengganti bila gagal (mis. Nonaktifkan bila tidak bisa dihapus) */
    fallback?: { label: string; run: () => Promise<{ success: boolean; message: string }> };
  };
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmError, setConfirmError] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);
  const askConfirm = (c: PendingConfirm) => {
    setConfirmError('');
    setPendingConfirm(c);
  };
  const runConfirm = async (useFallback = false) => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    const action = useFallback && pendingConfirm.fallback ? pendingConfirm.fallback.run : pendingConfirm.run;
    const res = await action();
    setConfirmBusy(false);
    if (res.success) {
      setPendingConfirm(null);
      setFeedbackMessage({ type: 'success', text: res.message });
    } else {
      setConfirmError(friendlyDbError(res.message));
    }
  };

  // Babak dikelompokkan per cabang (urut nama cabang, lalu urutan babak)
  const stagesByBranch = useMemo(() => {
    const groups = new Map<string, CompetitionStage[]>();
    stages.forEach((st) => {
      const key = st.branchName && st.branchName !== 'Semua Cabang' ? st.branchName : 'Semua Cabang (babak umum)';
      groups.set(key, [...(groups.get(key) || []), st]);
    });
    return Array.from(groups.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'id'))
      .map(([branchName, items]) => ({
        branchName,
        items: [...items].sort((x, y) => (x.order || 0) - (y.order || 0))
      }));
  }, [stages]);

  const cabangWithoutStages = useMemo(
    () =>
      cabangList
        .filter((c) => c.status === 'Aktif')
        .filter(
          (c) =>
            !stages.some(
              (st) => st.branchId === c.id || st.branchName === c.name || !st.branchName || st.branchName === 'Semua Cabang'
            )
        )
        .map((c) => c.name),
    [cabangList, stages]
  );

  const tabs: { id: MasterTab; label: string; icon: React.ReactNode; count?: number }[] = [
    {
      id: 'kategori',
      label: `Kategori (${errorCategories.length})`,
      icon: <SlidersHorizontal className="w-3.5 h-3.5" />
    },
    {
      id: 'rubrik',
      label: `Rubrik (${rubricVersions.length})`,
      icon: <Layers className="w-3.5 h-3.5" />
    },
    {
      id: 'aturan_cabang',
      label: `Aturan Cabang (${branchRules.length})`,
      icon: <Trophy className="w-3.5 h-3.5" />
    },
    {
      id: 'babak',
      label: `Babak (${stages.length})`,
      icon: <BookOpen className="w-3.5 h-3.5" />
    },
    {
      id: 'cabang',
      label: `Cabang (${cabangList.length})`,
      icon: <Trophy className="w-3.5 h-3.5" />
    },
    {
      id: 'hakim',
      label: `Penugasan Hakim (${judgeAssignments.length})`,
      icon: <Users className="w-3.5 h-3.5" />
    }
  ];

  // Kategori: rubrik dipilih dulu, lalu bidangnya dari rubrik itu saja
  const [catRubricId, setCatRubricId] = useState('');
  const rubricOfField = (fieldId?: string) =>
    fieldId ? rubricVersions.find((r) => r.fields.some((f) => f.id === fieldId)) : undefined;
  const catRubricFields = useMemo(() => {
    const r = rubricVersions.find((x) => x.id === catRubricId);
    return (r?.fields || []).filter((f) => f.status !== 'Nonaktif' && f.status !== 'Arsip');
  }, [rubricVersions, catRubricId]);

  const openCategoryForm = (cat: ErrorCategory | null) => {
    setFormError('');
    setEditingCategory(cat);
    setCodeTouched(Boolean(cat));
    if (cat) {
      setCatName(cat.name);
      setCatCode(cat.code);
      setCatScope(cat.scope);
      setCatFieldId(cat.fieldId || '');
      setCatRubricId(rubricOfField(cat.fieldId)?.id || '');
      setCatDeduction(cat.defaultDeduction);
    } else {
      setCatName('');
      setCatCode('');
      setCatScope('');
      setCatFieldId('');
      setCatRubricId('');
      setCatDeduction(0.5);
    }
    setIsAddCategoryOpen(true);
  };

  const suggestCategoryCode = (fieldId: string) => {
    const fld = rubricVersions.flatMap((r) => r.fields).find((f) => f.id === fieldId);
    return fld ? generateCategoryCode(fld.code, errorCategories.map((c) => c.code)) : '';
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const name = cleanName(catName);
    const code = cleanName(catCode).toUpperCase();
    if (!name || !code || !catFieldId) {
      setFormError('Lengkapi nama, kode, rubrik, dan bidang kategori.');
      return;
    }
    const duplicate = errorCategories.find(
      (c) => c.id !== editingCategory?.id && c.code.trim().toUpperCase() === code
    );
    if (duplicate) {
      setFormError(`Kode ${code} sudah dipakai kategori "${duplicate.name}".`);
      return;
    }
    const lockedCount = lockedSheetsUsingCategory(editingCategory);
    if (editingCategory && lockedCount > 0) {
      const deductionChanged = Math.round(Number(catDeduction) * 100) !== Math.round(editingCategory.defaultDeduction * 100);
      const fieldChanged = catFieldId !== (editingCategory.fieldId || '');
      setIsSaving(true);
      // Nama & cakupan boleh langsung disimpan
      if (name !== editingCategory.name || catScope.trim() !== (editingCategory.scope || '')) {
        const basic = await updateErrorCategory(editingCategory.id, { name, scope: catScope.trim() });
        if (!basic.success) {
          setIsSaving(false);
          setFormError(friendlyDbError(basic.message));
          return;
        }
      }
      if (!deductionChanged && !fieldChanged) {
        setIsSaving(false);
        setIsAddCategoryOpen(false);
        setEditingCategory(null);
        setFeedbackMessage({ type: 'success', text: `Kategori "${name}" (${editingCategory.code}) tersimpan.` });
        return;
      }
      const preview = await reviseErrorCategory({
        categoryId: editingCategory.id,
        newDeduction: Number(catDeduction),
        rubricFieldId: fieldChanged ? catFieldId : null,
        reason: '',
        apply: false
      });
      setIsSaving(false);
      if (!preview.success) {
        setFormError(friendlyDbError(preview.message));
        return;
      }
      setRevision({ category: { ...editingCategory, name }, newDeduction: Number(catDeduction), newFieldId: fieldChanged ? catFieldId : '', preview });
      setRevisionReason('');
      setRevisionAck(false);
      setRevisionError('');
      setIsAddCategoryOpen(false);
      return;
    }

    setIsSaving(true);
    const res = editingCategory
      ? await updateErrorCategory(editingCategory.id, {
          name,
          code,
          scope: catScope.trim(),
          fieldId: catFieldId,
          defaultDeduction: Number(catDeduction)
        })
      : await addErrorCategory({
          name,
          code,
          scope: catScope.trim(),
          fieldId: catFieldId,
          defaultDeduction: Number(catDeduction),
          methodType: 'Pengurangan tetap',
          status: 'Aktif',
          order: errorCategories.length + 1
        });
    setIsSaving(false);
    if (!res.success) {
      setFormError(friendlyDbError(res.message));
      return;
    }
    setIsAddCategoryOpen(false);
    setEditingCategory(null);
    setFeedbackMessage({ type: 'success', text: `Kategori "${name}" (${code}) tersimpan.` });
  };

  const handleApplyRevision = async () => {
    if (!revision) return;
    setRevisionError('');
    setIsSaving(true);
    const res = await reviseErrorCategory({
      categoryId: revision.category.id,
      newDeduction: revision.newDeduction,
      rubricFieldId: revision.newFieldId || null,
      reason: revisionReason.trim(),
      apply: true
    });
    setIsSaving(false);
    if (!res.success) {
      setRevisionError(friendlyDbError(res.message));
      return;
    }
    setRevision(null);
    setEditingCategory(null);
    setFeedbackMessage({ type: 'success', text: res.message });
  };

  // Rubrik dipakai oleh cabang mana (lewat Aturan Cabang) dan berapa lembar
  const rubricUsage = (rubric: RubricVersion) => {
    const branches = branchRules
      .filter((r) => r.rubricVersionId === rubric.id && r.status !== 'Arsip')
      .map((r) => r.branchName);
    const sheets = assessments.filter((a) => a.rubricVersionId === rubric.id);
    const lockedSheets = sheets.filter((a) => a.status === 'finalized' || a.isLocked).length;
    return { branches, sheetCount: sheets.length, lockedSheets };
  };

  // Peringatan perubahan saat babak berjalan: lembar draf yang ikut dihitung ulang
  const draftSheetsUsingCategory = (catId?: string) =>
    catId
      ? assessments.filter((a) => a.status !== 'finalized' && !a.isLocked && Number(a.errorCounts?.[catId] || 0) > 0).length
      : 0;
  // Lembar terkunci yang memakai kategori (sama dengan aturan database: kunci catatan ada di lembar final)
  const lockedSheetsUsingCategory = (cat?: ErrorCategory | null) =>
    cat
      ? assessments.filter(
          (a) =>
            (a.status === 'finalized' || a.isLocked) &&
            (Object.prototype.hasOwnProperty.call(a.errorCounts || {}, cat.id) ||
              Object.prototype.hasOwnProperty.call(a.errorCounts || {}, cat.code))
        ).length
      : 0;
  const catLockedCount = isAddCategoryOpen ? lockedSheetsUsingCategory(editingCategory) : 0;
  const draftSheetsUsingRubric = (rubricId?: string) =>
    rubricId ? assessments.filter((a) => a.status !== 'finalized' && !a.isLocked && a.rubricVersionId === rubricId).length : 0;
  const sheetsInBranch = (branchName: string) => {
    const branch = cabangList.find((c) => c.name === branchName);
    const stageIds = new Set(
      stages.filter((st) => !st.isFinalized && ((branch && st.branchId === branch.id) || st.branchName === branchName)).map((st) => st.id)
    );
    return assessments.filter((a) => a.stageId && stageIds.has(a.stageId)).length;
  };

  // Ubah rubrik (null = buat baru)
  const [editingRubricMeta, setEditingRubricMeta] = useState<RubricVersion | null>(null);
  const editingRubricLockedSheets = editingRubricMeta ? rubricUsage(editingRubricMeta).lockedSheets : 0;

  const openRubricForm = (rubric: RubricVersion | null) => {
    setFormError('');
    setEditingRubricMeta(rubric);
    setCodeTouched(Boolean(rubric));
    setNewRubricName(rubric?.name || '');
    setNewRubricCode(rubric?.code || '');
    const branch = rubric ? cabangList.find((c) => c.id === rubric.branchId || c.name === rubric.branchName) : undefined;
    setNewRubricBranch(branch?.name || '');
    setNewRubricBranchId(branch?.id || '');
    setNewRubricVersion(rubric?.version || '1.0');
    setNewRubricStartingScore(rubric?.startingScore ?? 100);
    setNewRubricOfficialSource(rubric?.officialSource || '');
    setNewRubricDescription(rubric?.description || '');
    setIsAddRubricOpen(true);
  };

  const handleSaveRubricVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const name = cleanName(newRubricName);
    const code = cleanName(newRubricCode).toUpperCase();
    const selectedBranch = cabangList.find((c) => c.id === newRubricBranchId || c.name === newRubricBranch);
    if (!name || !code) {
      setFormError('Nama dan kode rubrik wajib diisi.');
      return;
    }
    if (!selectedBranch) {
      setFormError('Pilih cabang rubrik ini.');
      return;
    }
    const duplicate = rubricVersions.find(
      (r) => r.id !== editingRubricMeta?.id && r.code.trim().toUpperCase() === code && r.version === newRubricVersion
    );
    if (duplicate) {
      setFormError(`Kode ${code} versi ${newRubricVersion} sudah dipakai rubrik "${duplicate.name}".`);
      return;
    }
    const branchChanged = editingRubricMeta && (editingRubricMeta.branchId || '') !== selectedBranch.id;
    if (branchChanged && editingRubricLockedSheets > 0) {
      setFormError(`Cabang tidak bisa diubah karena rubrik ini sudah dipakai ${editingRubricLockedSheets} lembar terkunci.`);
      return;
    }
    setIsSaving(true);
    const branchFields = {
      branchId: selectedBranch.id,
      branchCode: selectedBranch.code,
      branchName: selectedBranch.name
    };
    const res = editingRubricMeta
      ? await updateRubricVersion(editingRubricMeta.id, {
          code,
          name,
          ...branchFields,
          version: newRubricVersion.trim(),
          officialSource: newRubricOfficialSource.trim(),
          ...(editingRubricLockedSheets === 0 && Number(newRubricStartingScore) !== editingRubricMeta.startingScore
            ? { startingScore: Number(newRubricStartingScore) }
            : {})
        })
      : await addRubricVersion({
          code,
          name,
          ...branchFields,
          version: newRubricVersion.trim(),
          description: newRubricDescription || 'Konfigurasi rubrik penilaian MTQ.',
          officialSource: newRubricOfficialSource.trim(),
          status: 'Draft',
          startingScore: Number(newRubricStartingScore),
          fields: []
        });
    setIsSaving(false);
    if (!res.success) {
      setFormError(friendlyDbError(res.message));
      return;
    }
    setIsAddRubricOpen(false);
    setEditingRubricMeta(null);
    setFeedbackMessage({
      type: 'success',
      text: editingRubricMeta
        ? `Rubrik "${name}" diperbarui.`
        : `Rubrik "${name}" dibuat. Tambahkan bidang penilaiannya.`
    });
  };

  // Save Field Edit or Add New Field
  const openFieldForm = (rubric: RubricVersion, fld: RubricField | null) => {
    setFormError('');
    setEditingRubric(rubric);
    setEditingField(fld);
    setCodeTouched(Boolean(fld));
    setFieldName(fld?.name || '');
    setFieldCode(fld?.code || '');
    setFieldMaxScore(fld?.maxScore ?? 25);
    setFieldMinScore(fld?.minScore || 0);
    setFieldWeight(fld?.weight ?? 1);
    setFieldOrder(fld?.order || rubric.fields.length + 1);
    setFieldDescription(fld?.description || '');
    setIsEditFieldOpen(true);
  };

  const handleSaveFieldEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRubric) return;
    setFormError('');
    const name = cleanName(fieldName);
    const code = cleanName(fieldCode).toUpperCase();
    if (!name || !code) {
      setFormError('Nama dan kode bidang wajib diisi.');
      return;
    }
    const clash = editingRubric.fields.find(
      (f) => f.id !== editingField?.id && (f.code.trim().toUpperCase() === code || cleanName(f.name).toLowerCase() === name.toLowerCase())
    );
    if (clash) {
      setFormError(`Rubrik ini sudah punya bidang "${clash.name}" (${clash.code}).`);
      return;
    }

    const effectiveWeight = Number(fieldWeight) > 0 ? Number(fieldWeight) : 1;
    let updatedFields: RubricField[];
    if (editingField) {
      updatedFields = editingRubric.fields.map((f) =>
        f.id === editingField.id
          ? {
              ...f,
              name,
              code,
              maxScore: Number(fieldMaxScore),
              minScore: Number(fieldMinScore),
              weight: effectiveWeight,
              order: Number(fieldOrder) || f.order,
              description: fieldDescription.trim()
            }
          : f
      );
    } else {
      const newField: RubricField = {
        id: `fld-${editingRubric.id}-${Date.now()}`,
        code,
        name,
        maxScore: Number(fieldMaxScore),
        minScore: Number(fieldMinScore),
        weight: effectiveWeight,
        order: Number(fieldOrder) || editingRubric.fields.length + 1,
        status: 'Aktif',
        description: fieldDescription.trim(),
        criteria: []
      };
      updatedFields = [...editingRubric.fields, newField];
    }

    setIsSaving(true);
    const res = await updateRubricVersion(editingRubric.id, { fields: updatedFields });
    setIsSaving(false);
    if (!res.success) {
      setFormError(friendlyDbError(res.message));
      return;
    }
    setIsEditFieldOpen(false);
    setEditingRubric(null);
    setEditingField(null);
    setFeedbackMessage({
      type: 'success',
      text: editingField ? `Bidang "${name}" diperbarui.` : `Bidang "${name}" (${code}) ditambahkan.`
    });
  };

  // Toggle or Remove Rubric Field (Permanently via RPC Cascade)
  const handleToggleOrRemoveField = async (rubric: RubricVersion, fld: RubricField, mode: 'toggle' | 'remove') => {
    if (mode === 'remove') {
      return deleteRubricField(rubric.id, fld.id);
    }
    const updatedFields = rubric.fields.map((f) =>
      f.id === fld.id
        ? { ...f, status: (f.status === 'Nonaktif' ? 'Aktif' : 'Nonaktif') as 'Aktif' | 'Nonaktif' }
        : f
    );
    const res = await updateRubricVersion(rubric.id, { fields: updatedFields });
    setFeedbackMessage({
      type: res.success ? 'success' : 'error',
      text: res.success ? `Status bidang "${fld.name}" diperbarui.` : friendlyDbError(res.message)
    });
    return res;
  };

  // Save Competition Rule Config (rubrik cabang ditentukan di sini; kuota diatur di tab Babak)
  const ruleBranchObj = cabangList.find((c) => c.name === ruleBranchName);
  // Pilihan rubrik: rubrik milik cabang ini atau rubrik umum (tanpa cabang); rubrik arsip disembunyikan
  const rubricOptionsForRule = rubricVersions.filter(
    (r) =>
      r.id === ruleRubricId ||
      (r.status !== 'Arsip' && (!r.branchId || !ruleBranchObj || r.branchId === ruleBranchObj.id))
  );

  const openRuleForm = (rule: CompetitionRuleConfig | null) => {
    setFormError('');
    setEditingRule(rule);
    const branchName = rule?.branchName || '';
    setRuleBranchName(branchName);
    setRuleRubricId(rule?.rubricVersionId || '');
    setRuleTieBreakList(rule && rule.tieBreakOrder.length > 0 ? rule.tieBreakOrder : ['total']);
    setRuleOfficialSource(rule?.officialSource || '');
    setRuleIsVerified(rule ? Boolean(rule.isVerifiedOfficial) : true);
    setIsEditRuleOpen(true);
  };

  const handleSaveRuleConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const tieBreakOrder = ruleTieBreakList.filter(Boolean);
    const effectiveTieBreak = tieBreakOrder.length > 0 ? tieBreakOrder : ['total'];
    const targetBranch = cabangList.find((c) => c.name === ruleBranchName);
    if (!ruleBranchName || !ruleRubricId) {
      setFormError('Pilih cabang dan rubriknya.');
      return;
    }
    const otherRule = competitionRules.find(
      (r) =>
        r.id !== editingRule?.id &&
        r.status !== 'Arsip' &&
        ((targetBranch && r.branchId === targetBranch.id) || r.branchName === ruleBranchName)
    );
    if (otherRule) {
      setFormError(`Cabang "${ruleBranchName}" sudah punya aturan. Ubah aturan yang ada.`);
      return;
    }
    setIsSaving(true);
    const res = editingRule
      ? await updateCompetitionRule(editingRule.id, {
          branchId: targetBranch?.id || editingRule.branchId,
          branchName: ruleBranchName,
          rubricVersionId: ruleRubricId,
          tieBreakOrder: effectiveTieBreak,
          officialSource: ruleOfficialSource.trim(),
          isVerifiedOfficial: ruleIsVerified
        })
      : await addCompetitionRule({
          branchId: targetBranch?.id,
          branchName: ruleBranchName,
          rubricVersionId: ruleRubricId,
          tieBreakOrder: effectiveTieBreak,
          officialSource: ruleOfficialSource.trim(),
          isVerifiedOfficial: ruleIsVerified,
          status: 'Aktif',
          quotaPerStage: {}
        });
    setIsSaving(false);
    if (!res.success) {
      setFormError(friendlyDbError(res.message));
      return;
    }
    setIsEditRuleOpen(false);
    setEditingRule(null);
    setFeedbackMessage({ type: 'success', text: `Aturan cabang "${ruleBranchName}" tersimpan.` });
  };

  // Save Stage
  // Urutan berikutnya dihitung per cabang (Penyisihan cabang baru = 1, bukan lanjutan cabang lain)
  const nextStageOrderForBranch = (branchName: string) => {
    const orders = stages
      .filter((st) =>
        branchName === 'Semua Cabang'
          ? !st.branchName || st.branchName === 'Semua Cabang'
          : st.branchName === branchName
      )
      .map((st) => st.order || 0);
    return orders.length > 0 ? Math.max(...orders) + 1 : 1;
  };

  const openAddStageModal = (branchName?: string) => {
    const branch = branchName || cabangList.find((c) => c.status === 'Aktif')?.name || cabangList[0]?.name || 'Semua Cabang';
    setEditingStageId(null);
    setStageName('');
    setStageBranch(branch);
    setStageOrder(nextStageOrderForBranch(branch));
    setStageQuota(3);
    setStageChampionCount(3);
    setStageStatus('Menunggu');
    setStageFormError('');
    setStageCombinedSources({});
    setStageSelfWeight('1');
    setIsAddStageOpen(true);
  };

  const openEditStageModal = (stg: CompetitionStage) => {
    setEditingStageId(stg.id);
    setStageName(stg.name);
    setStageBranch(stg.branchName || 'Semua Cabang');
    setStageOrder(stg.order || 1);
    setStageQuota(stg.qualificationQuota || 1);
    setStageChampionCount(stg.championCount || 3);
    setStageStatus(stg.status === 'Aktif' ? 'Aktif' : 'Menunggu');
    setStageFormError('');
    const combined = normalizeCombinedScoring(stg.combinedScoring);
    setStageCombinedSources(
      Object.fromEntries((combined?.sources || []).map((src) => [src.stageId, { checked: true, weight: String(src.weight) }]))
    );
    setStageSelfWeight(String(combined?.selfWeight ?? 1));
    setIsAddStageOpen(true);
  };

  // Babak sebelumnya (cabang sama, urutan lebih awal) yang bisa dipilih untuk nilai juara gabungan
  const editingStage = editingStageId ? stages.find((s) => s.id === editingStageId) : undefined;
  const combinedEligibleStages = useMemo(() => {
    if (!isAddStageOpen) return [];
    const isGeneric = !stageBranch || stageBranch === 'Semua Cabang';
    return eligibleCombinedSourceStages(
      {
        id: editingStageId || '__babak_baru__',
        tenantId: editingStage?.tenantId || stages[0]?.tenantId || '',
        order: Number(stageOrder) || 0,
        branchId: isGeneric ? undefined : cabangList.find((c) => c.name === stageBranch)?.id,
        branchName: isGeneric ? 'Semua Cabang' : stageBranch
      },
      stages
    );
  }, [isAddStageOpen, stageBranch, stageOrder, editingStageId, editingStage?.tenantId, stages, cabangList]);
  const checkedCombinedSources = combinedEligibleStages.filter((st) => stageCombinedSources[st.id]?.checked);
  const combinedFormulaPreview =
    checkedCombinedSources.length > 0
      ? formatCombinedFormula([
          ...checkedCombinedSources.map((st) => ({
            stageName: st.name,
            weight: Number(String(stageCombinedSources[st.id]?.weight || '').replace(',', '.')) || 0
          })),
          { stageName: stageName.trim() || 'Babak ini', weight: Number(stageSelfWeight.replace(',', '.')) || 0 }
        ])
      : '';

  const handleSaveStage = async (e: React.FormEvent) => {
    e.preventDefault();
    const parseWeight = (v: string) => Number(String(v || '').replace(',', '.'));
    const combinedSources = checkedCombinedSources.map((st) => ({
      stageId: st.id,
      weight: parseWeight(stageCombinedSources[st.id]?.weight || '')
    }));
    const selfWeight = parseWeight(stageSelfWeight);
    if (combinedSources.length > 0) {
      const badWeight =
        !isValidCombinedWeight(selfWeight) || combinedSources.some((src) => !isValidCombinedWeight(src.weight));
      if (badWeight) {
        setStageFormError('Bobot nilai juara gabungan harus angka lebih dari 0 dan paling besar 100 (maksimal 2 angka desimal).');
        return;
      }
    }
    const combinedScoring = combinedSources.length > 0 ? { selfWeight, sources: combinedSources } : null;
    const payload = {
      name: stageName.trim(),
      order: Number(stageOrder),
      branchName: stageBranch,
      status: stageStatus,
      qualificationQuota: Number(stageQuota),
      championCount: Number(stageChampionCount) || 3,
      // Kirim null hanya bila babak ini sudah mengenal kolomnya, agar database lama tidak menolak
      ...(combinedScoring || (editingStage && editingStage.combinedScoring !== undefined) ? { combinedScoring } : {})
    };
    setIsSaving(true);
    const res = editingStageId
      ? await updateStage(editingStageId, payload)
      : await addStage({ ...payload, qualificationMethod: 'top_n', isFinalized: false });
    setIsSaving(false);
    if (!res.success) {
      setStageFormError(friendlyDbError(res.message));
      return;
    }
    setIsAddStageOpen(false);
    setEditingStageId(null);
    setFeedbackMessage({ type: 'success', text: res.message });
  };

  // Tambah / ubah cabang (nama & kode bisa diubah)
  const [editingCabangId, setEditingCabangId] = useState<string | null>(null);
  const openCabangForm = (item: { id: string; name: string; code: string } | null) => {
    setFormError('');
    setEditingCabangId(item?.id || null);
    setCodeTouched(Boolean(item));
    setGenericName(item?.name || '');
    setGenericCode(item?.code || '');
    setIsAddGenericOpen(true);
  };

  const handleSaveGeneric = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const name = cleanName(genericName);
    const code = cleanName(genericCode).toUpperCase();
    if (!name || !code) {
      setFormError('Nama dan kode cabang wajib diisi.');
      return;
    }
    const clash = cabangList.find(
      (c) => c.id !== editingCabangId && (c.code.trim().toUpperCase() === code || cleanName(c.name).toLowerCase() === name.toLowerCase())
    );
    if (clash) {
      setFormError(`Sudah ada cabang "${clash.name}" (${clash.code}).`);
      return;
    }
    setIsSaving(true);
    const res = editingCabangId
      ? await updateCabang(editingCabangId, { name, code })
      : await addCabang({ name, code, status: 'Aktif' });
    setIsSaving(false);
    if (!res.success) {
      setFormError(friendlyDbError(res.message));
      return;
    }
    setIsAddGenericOpen(false);
    setFeedbackMessage({ type: 'success', text: editingCabangId ? `Cabang "${name}" diperbarui.` : `Cabang "${name}" ditambahkan.` });
    setEditingCabangId(null);
  };

  // Hapus cabang: konfirmasi dulu; bila masih dipakai, tawarkan nonaktifkan
  const handleDeleteMasterItem = (_type: 'cabang', item: { id: string; name: string }) => {
    askConfirm({
      title: 'Hapus cabang?',
      description: (
        <>
          Cabang <strong>{item.name}</strong> akan dihapus.
        </>
      ),
      confirmLabel: 'Hapus',
      variant: 'danger',
      run: () => deleteCabang(item.id),
      fallback: { label: 'Nonaktifkan', run: () => updateCabang(item.id, { status: 'Nonaktif' }) }
    });
  };

  const handleDeactivateWarningItem = () => {
    if (!deleteWarningItem) return;
    void updateCabang(deleteWarningItem.id, { status: 'Nonaktif' });
    setDeleteWarningItem(null);
  };

  // Compute fields available for judge assignment based on selected branch and level
  // Bidang yang bisa ditugaskan: bidang aktif rubrik resmi cabang terpilih (lewat aturan kompetisi cabang).
  const assignmentRubric = useMemo(() => {
    if (!assignBranchName || assignBranchName === 'Semua Cabang') return null;
    const branchObj = cabangList.find((c) => c.name === assignBranchName);
    return getActiveRubricForBranch(assignBranchName, branchObj?.id);
  }, [assignBranchName, cabangList, getActiveRubricForBranch, rubricVersions, competitionRules]);

  // Hanya bidang dari rubrik cabang ini (Aturan Cabang). Tanpa rubrik cabang, tidak ada pilihan bidang.
  const availableFieldsForAssignment = useMemo(
    () => (assignmentRubric?.fields || []).filter((f) => f.status !== 'Nonaktif' && f.status !== 'Arsip'),
    [assignmentRubric]
  );

  // Penugasan dikelompokkan per "Cabang · Babak" beserta rubrik cabangnya (Aturan Cabang)
  const assignmentGroups = useMemo(() => {
    type Group = {
      key: string;
      title: string;
      order: number;
      rubric: RubricVersion | null;
      items: JudgeAssignment[];
      uncoveredFields: string[];
    };
    const groups = new Map<string, Group>();
    const sortedStages = stages
      .slice()
      .sort((a, b) => (a.branchName || '').localeCompare(b.branchName || '', 'id') || (a.order || 0) - (b.order || 0));
    sortedStages.forEach((st, i) => {
      const branchLabel = st.branchName && st.branchName !== 'Semua Cabang' ? st.branchName : 'Semua Cabang';
      const branchObj = cabangList.find((c) => c.id === st.branchId || c.name === st.branchName);
      const rubric =
        branchLabel === 'Semua Cabang' ? null : getActiveRubricForBranch(branchLabel, st.branchId || branchObj?.id);
      groups.set(st.id, { key: st.id, title: `${branchLabel} · ${st.name}`, order: i, rubric, items: [], uncoveredFields: [] });
    });
    const others: JudgeAssignment[] = [];
    judgeAssignments
      .filter((ja) => ja.status !== 'Nonaktif')
      .forEach((ja) => {
        const st =
          (ja.stageId && stages.find((x) => x.id === ja.stageId)) ||
          stages.find(
            (x) => x.name === ja.stageName && (x.branchName || 'Semua Cabang') === (ja.branchName || 'Semua Cabang')
          );
        if (st && groups.has(st.id)) groups.get(st.id)!.items.push(ja);
        else others.push(ja);
      });
    groups.forEach((g) => {
      const st = stages.find((x) => x.id === g.key);
      if (!g.rubric || st?.isFinalized) return;
      const allFields = g.items.some((ja) => !(ja.rubricFieldId || ja.judgeFieldId) && /semua/i.test(ja.judgeField || ''));
      if (allFields) return;
      const heldIds = new Set(g.items.map((ja) => ja.rubricFieldId || ja.judgeFieldId).filter(Boolean));
      const heldNames = new Set(g.items.map((ja) => cleanName(ja.judgeField || '').toLowerCase()));
      g.uncoveredFields = g.rubric.fields
        .filter((f) => f.status !== 'Nonaktif' && f.status !== 'Arsip')
        .filter((f) => !heldIds.has(f.id) && !heldNames.has(cleanName(f.name).toLowerCase()))
        .map((f) => f.name);
    });
    const list = Array.from(groups.values())
      // babak yang sudah disahkan tanpa penugasan tidak perlu ditampilkan
      .filter((g) => g.items.length > 0 || !stages.find((x) => x.id === g.key)?.isFinalized)
      .sort((a, b) => a.order - b.order);
    if (others.length > 0) {
      list.push({ key: '__lainnya__', title: 'Babak tidak ditemukan', order: 9999, rubric: null, items: others, uncoveredFields: [] });
    }
    return list;
  }, [stages, judgeAssignments, cabangList, getActiveRubricForBranch, rubricVersions, competitionRules]);

  // Ubah bidang penugasan
  const [editAssignment, setEditAssignment] = useState<{ ja: JudgeAssignment; rubric: RubricVersion; fieldId: string } | null>(null);
  const handleSaveEditAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAssignment) return;
    setFormError('');
    const fld = editAssignment.rubric.fields.find((f) => f.id === editAssignment.fieldId);
    if (!fld) {
      setFormError('Pilih bidang penilaian.');
      return;
    }
    setIsSaving(true);
    const res = await updateJudgeAssignment(editAssignment.ja.id, {
      judgeField: fld.name,
      rubricFieldId: fld.id,
      judgeFieldId: fld.id
    });
    setIsSaving(false);
    if (!res.success) {
      setFormError(friendlyDbError(res.message));
      return;
    }
    setEditAssignment(null);
    setFeedbackMessage({ type: 'success', text: res.message });
  };

  // Daftar periksa "Siap lomba?" — hanya peringatan, tidak menghalangi apa pun
  const readinessItems = useMemo(() => {
    const items: { key: string; title: string; detail?: string; tab: MasterTab; action: string }[] = [];
    const runningStages = stages.filter(
      (st) =>
        !st.isFinalized &&
        (st.status === 'Aktif' || stageParticipations.some((sp) => sp.stageId === st.id))
    );
    // 1. Cabang yang punya babak berjalan tetapi belum punya rubrik
    const noRubric = Array.from(
      new Set(
        runningStages
          .filter((st) => st.branchName && st.branchName !== 'Semua Cabang')
          .filter((st) => !getActiveRubricForBranch(st.branchName, st.branchId))
          .map((st) => st.branchName)
      )
    );
    noRubric.forEach((b) =>
      items.push({
        key: `norubric-${b}`,
        title: `Cabang ${b} belum punya rubrik.`,
        detail: 'Jadikan salah satu rubrik sebagai rubrik bawaan, atau buat Aturan Cabang untuk cabang ini. Tanpa rubrik, hakim cabang ini belum bisa menilai.',
        tab: 'rubrik',
        action: 'Buka Rubrik'
      })
    );
    // 2. Rubrik yang dipakai cabang tetapi total nilai maksimalnya tidak sama dengan skor awal
    const usedRubricIds = new Set(competitionRules.filter((r) => r.status !== 'Arsip').map((r) => r.rubricVersionId));
    rubricVersions
      .filter((r) => usedRubricIds.has(r.id))
      .forEach((r) => {
        const total = r.fields
          .filter((f) => f.status !== 'Nonaktif' && f.status !== 'Arsip')
          .reduce((acc, f) => acc + Number(f.maxScore || 0), 0);
        if (Math.abs(total - Number(r.startingScore || 100)) > 0.001) {
          items.push({
            key: `total-${r.id}`,
            title: `Total nilai maksimal rubrik "${r.name}" ${total}, seharusnya ${r.startingScore}.`,
            tab: 'rubrik',
            action: 'Lihat rubrik'
          });
        }
      });
    // 3. Kategori aktif yang belum terpetakan ke bidang
    const unmapped = errorCategories.filter((c) => c.status !== 'Nonaktif' && (!c.fieldId || !fieldById.has(c.fieldId)));
    if (unmapped.length > 0) {
      items.push({
        key: 'unmapped',
        title: `${unmapped.length} kategori belum terpetakan ke bidang rubrik.`,
        detail: unmapped
          .slice(0, 5)
          .map((c) => `${c.code} ${c.name}`)
          .join(', ') + (unmapped.length > 5 ? `, +${unmapped.length - 5} lainnya` : ''),
        tab: 'kategori',
        action: 'Lihat kategori'
      });
    }
    // 4. Babak berjalan yang punya bidang tanpa hakim
    const runningIds = new Set(runningStages.map((st) => st.id));
    assignmentGroups
      .filter((g) => runningIds.has(g.key) && g.uncoveredFields.length > 0)
      .forEach((g) =>
        items.push({
          key: `uncovered-${g.key}`,
          title: `${g.title}: bidang ${g.uncoveredFields.join(', ')} belum punya hakim.`,
          tab: 'hakim',
          action: 'Buka Penugasan Hakim'
        })
      );
    // 5. Penugasan yang bidangnya dari rubrik lain
    const otherRubric = assignmentGroups.reduce(
      (acc, g) =>
        acc +
        (g.rubric
          ? g.items.filter((ja) => {
              const id = ja.rubricFieldId || ja.judgeFieldId;
              return Boolean(id) && !g.rubric!.fields.some((f) => f.id === id);
            }).length
          : 0),
      0
    );
    if (otherRubric > 0) {
      items.push({
        key: 'other-rubric',
        title: `${otherRubric} penugasan hakim memakai bidang dari rubrik lain.`,
        tab: 'hakim',
        action: 'Buka Penugasan Hakim'
      });
    }
    return items;
  }, [stages, stageParticipations, getActiveRubricForBranch, competitionRules, rubricVersions, errorCategories, fieldById, assignmentGroups]);

  // Babak yang dapat dipilih: hanya babak milik cabang terpilih (atau babak umum), tanpa nama kembar.
  const stageOptionsForAssignment = useMemo(() => {
    const names = stages
      .filter(
        (s) =>
          assignBranchName === 'Semua Cabang'
            ? !s.branchName || s.branchName === 'Semua Cabang'
            : s.branchName === assignBranchName || !s.branchName || s.branchName === 'Semua Cabang'
      )
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((s) => s.name);
    return Array.from(new Set(names));
  }, [stages, assignBranchName]);

  // Penugasan yang sudah ada untuk hakim + babak + cabang terpilih (untuk menandai bidang yang sudah dipegang)
  const existingAssignmentsForSelection = useMemo(
    () =>
      judgeAssignments.filter(
        (ja) =>
          ja.judgeId === selectedJudgeId &&
          ja.stageName === assignStageName &&
          (ja.branchName || 'Semua Cabang') === assignBranchName &&
          ja.status !== 'Nonaktif'
      ),
    [judgeAssignments, selectedJudgeId, assignStageName, assignBranchName]
  );

  // Save Judge Assignment (Branch, Stage, and Field Relations)
  const handleSaveJudgeAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    const availableJudges = users.filter((u) => u.role === 'judge');
    const judgeObj =
      availableJudges.find((u) => u.id === selectedJudgeId) || availableJudges[0];
    if (!judgeObj) {
      setFeedbackMessage({
        type: 'error',
        text: 'Belum ada akun Dewan Hakim yang terdaftar. Tambahkan dulu di menu Pengguna & Hakim.'
      });
      return;
    }

    const effectiveStage = assignStageName || stageOptionsForAssignment[0] || 'Penyisihan';
    const effectiveBranch = assignBranchName || cabangList[0]?.name || 'Semua Cabang';
    const branchObj = cabangList.find((c) => c.name === effectiveBranch);

    const selectedFields = availableFieldsForAssignment.filter((f) => assignFieldIds.includes(f.id));
    if (!assignmentRubric) {
      setFormError('Cabang ini belum punya rubrik. Tentukan rubrik bawaan di tab Rubrik, atau buat Aturan Cabang.');
      return;
    }
    if (!assignAllFields && selectedFields.length === 0) {
      setFormError('Pilih minimal satu bidang penilaian, atau centang "Semua bidang".');
      return;
    }

    const base = {
      judgeId: judgeObj.id,
      judgeName: judgeObj.name,
      stageName: effectiveStage,
      branchName: effectiveBranch,
      branchId: branchObj?.id
    };
    // Satu baris penugasan per bidang. "Semua bidang" = satu baris tanpa bidang (hakim menilai seluruh bidang).
    const requests = assignAllFields
      ? [{ ...base, judgeField: 'Semua Bidang' }]
      : selectedFields.map((f) => ({ ...base, judgeField: f.name, judgeFieldId: f.id, rubricFieldId: f.id }));

    const failures: string[] = [];
    let savedCount = 0;
    setIsSaving(true);
    for (const req of requests) {
      const res = await addJudgeAssignment(req);
      if (res.success) savedCount += 1;
      else failures.push(friendlyDbError(res.message));
    }
    setIsSaving(false);

    if (failures.length > 0) {
      setFormError(
        savedCount > 0
          ? `${savedCount} penugasan tersimpan, ${failures.length} gagal: ${Array.from(new Set(failures)).join(' ')}`
          : Array.from(new Set(failures)).join(' ')
      );
      return;
    }
    setIsAssignJudgeOpen(false);
    const fieldLabel = assignAllFields ? 'semua bidang' : `bidang ${selectedFields.map((f) => f.name).join(', ')}`;
    setFeedbackMessage({
      type: 'success',
      text: `${judgeObj.name} ditugaskan pada ${fieldLabel} (babak ${effectiveStage}, ${effectiveBranch}).`
    });
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Master Data & Rubrik"
        description="Kategori, rubrik, babak, dan penugasan hakim."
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
              <AlertCircle className="w-4 h-4 text-rose-700" />
            )}
            <span>{feedbackMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            aria-label="Tutup pesan"
            className="p-2 -m-1 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Siap lomba? — peringatan saja */}
      {readinessItems.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-white overflow-hidden" data-testid="readiness-panel">
          <div className="flex items-center gap-2.5 px-4 py-3 bg-amber-50 border-b border-amber-200 text-[13px] font-bold text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Siap lomba? · {readinessItems.length} hal perlu diperhatikan
          </div>
          {readinessItems.map((it, i) => (
            <div
              key={it.key}
              className="flex flex-wrap sm:flex-nowrap items-start gap-x-3 gap-y-1.5 px-4 py-3 text-[13px] border-t border-amber-100 first:border-t-0"
            >
              <span className="w-[22px] h-[22px] rounded-sm bg-amber-50 text-amber-700 flex items-center justify-center text-xs font-bold shrink-0">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1 basis-[calc(100%-34px)] sm:basis-auto">
                <p className="font-semibold text-slate-900">{it.title}</p>
                {it.detail && <div className="text-xs text-slate-500 mt-0.5">{it.detail}</div>}
              </div>
              <button
                type="button"
                onClick={() => setActiveTab(it.tab)}
                className="ml-[34px] sm:ml-0 inline-flex items-center min-h-10 text-[13px] font-semibold text-emerald-700 hover:text-emerald-900 whitespace-nowrap cursor-pointer"
              >
                {it.action} →
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Navigasi tab */}
      <Tabs
        ariaLabel="Bagian Master Data"
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as MasterTab)}
        items={tabs}
      />

      {/* Tab 1: Kategori kesalahan, dikelompokkan per rubrik */}
      {activeTab === 'kategori' && (
        <div className={`${ui.card} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Kategori kesalahan</h3>
              <p className="text-[13px] text-slate-500 mt-0.5">Setiap kategori memotong nilai satu bidang rubrik.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:!h-10">
            <button
              type="button"
              onClick={() => setIsCopyCategoriesOpen(true)}
              data-testid="open-copy-categories"
              className={ui.btnSmall}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Salin dari Rubrik Lain</span>
            </button>
            <button onClick={() => openCategoryForm(null)} className={ui.btnSmallPrimary}>
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Kategori</span>
            </button>
            </div>
          </div>

          <TableScroll stack>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5 w-20 whitespace-nowrap">Kode</th>
                <th className="px-4 py-2.5">Kategori</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Bidang</th>
                <th className="px-4 py-2.5 text-right whitespace-nowrap">Potongan</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                <th className="relative px-5 py-2.5 w-28"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            {errorCategories.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                    Belum ada kategori kesalahan.
                  </td>
                </tr>
              </tbody>
            ) : (
              categoryGroups.map((group) => (
                <tbody key={group.key} className="divide-y divide-slate-100" data-testid="category-group">
                  <tr>
                    <td colSpan={6} className="px-5 py-2.5 bg-slate-50">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[13px] font-bold text-slate-800">{group.title}</span>
                        <span className="text-[13px] text-slate-500">{group.subtitle}</span>
                      </div>
                    </td>
                  </tr>
                  {group.items.map((cat, idx) => {
                    const mappedField = cat.fieldId ? fieldById.get(cat.fieldId) : undefined;
                    const isInactive = cat.status === 'Nonaktif';
                    return (
                      <tr key={`${cat.id}-${idx}`} className={`hover:bg-slate-50/70 ${isInactive ? 'text-slate-500' : ''}`}>
                        <td className="px-5 py-3"><span className={ui.codeChip}>{cat.code}</span></td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{cat.name}</p>
                          {cat.scope && <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{cat.scope}</p>}
                        </td>
                        <td data-label="Bidang" className="px-4 py-3">
                          {mappedField ? (
                            <span className={ui.grayChip}>{mappedField.name}</span>
                          ) : (
                            <span className="text-xs font-semibold text-amber-700" data-testid="category-unmapped">
                              Belum terpetakan
                            </span>
                          )}
                        </td>
                        <td data-label="Potongan" className="px-4 py-3 text-right tabular-nums font-semibold text-rose-600 whitespace-nowrap">
                          −{cat.defaultDeduction.toFixed(2)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill tone={isInactive ? 'gray' : 'green'}>{cat.status}</StatusPill>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => openCategoryForm(cat)}
                              className={iconBtn}
                              title="Ubah kategori"
                              aria-label={`Ubah kategori ${cat.name}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() =>
                                askConfirm({
                                  title: isInactive ? 'Aktifkan kategori?' : 'Nonaktifkan kategori?',
                                  description: isInactive ? (
                                    <>Kategori <strong>{cat.code} · {cat.name}</strong> akan muncul lagi di lembar hakim.</>
                                  ) : (
                                    <>Kategori <strong>{cat.code} · {cat.name}</strong> tidak akan muncul lagi di lembar hakim. Nilai yang sudah ada tetap aman.</>
                                  ),
                                  confirmLabel: isInactive ? 'Aktifkan' : 'Nonaktifkan',
                                  variant: 'primary',
                                  run: () => updateErrorCategory(cat.id, { status: isInactive ? 'Aktif' : 'Nonaktif' })
                                })
                              }
                              className={iconBtn}
                              title={isInactive ? 'Aktifkan kategori' : 'Nonaktifkan kategori'}
                              aria-label={isInactive ? `Aktifkan kategori ${cat.name}` : `Nonaktifkan kategori ${cat.name}`}
                            >
                              <Power className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() =>
                                askConfirm({
                                  title: 'Hapus kategori?',
                                  description: (
                                    <>Kategori <strong>{cat.code} · {cat.name}</strong> akan dihapus.</>
                                  ),
                                  confirmLabel: 'Hapus',
                                  variant: 'danger',
                                  run: () => deleteErrorCategory(cat.id),
                                  fallback: isInactive
                                    ? undefined
                                    : { label: 'Nonaktifkan', run: () => updateErrorCategory(cat.id, { status: 'Nonaktif' }) }
                                })
                              }
                              className={iconBtnDanger}
                              title="Hapus kategori"
                              aria-label={`Hapus kategori ${cat.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              ))
            )}
          </table>
          </TableScroll>
        </div>
      )}

      {/* Tab 2: Rubrik & bidang penilaian */}
      {activeTab === 'rubrik' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Rubrik penilaian</h3>
              <p className="text-[13px] text-slate-500 mt-0.5">
                Rubrik bawaan dipakai semua cabang. Rubrik lain hanya untuk cabang yang punya aturan cabang.
              </p>
            </div>
            <button onClick={() => openRubricForm(null)} className={ui.btnPrimary}>
              <Plus className="w-4 h-4" />
              Buat Rubrik
            </button>
          </div>

          {rubricVersions.length === 0 ? (
            <p className={`${ui.card} px-5 py-10 text-center text-[13px] text-slate-500`}>Belum ada rubrik.</p>
          ) : (
            rubricVersions.map((rubric, idx) => {
              const activeFieldsList = rubric.fields.filter((f) => f.status !== 'Nonaktif' && f.status !== 'Arsip');
              const totalFieldsMax = activeFieldsList.reduce((acc, f) => acc + f.maxScore, 0);
              const isActive = rubric.status === 'Aktif';
              const sortedFields = rubric.fields.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
              const usage = rubricUsage(rubric);
              const isDefaultRubric = defaultRule?.rubricVersionId === rubric.id;
              const sheetsText = usage.sheetCount > 0 ? `${usage.sheetCount} lembar` : 'belum ada lembar';
              return (
                <div key={`${rubric.id}-${idx}`} className={`${ui.card} overflow-hidden`}>
                  <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-bold text-slate-900">{rubric.name}</h4>
                        <StatusPill tone={isActive ? 'green' : rubric.status === 'Draft' ? 'amber' : 'gray'}>
                          {rubric.status || 'Aktif'}
                        </StatusPill>
                        <span className="text-xs text-slate-500">v{rubric.version}</span>
                      </div>
                      <p className="text-[13px] text-slate-500 mt-1">
                        {rubric.branchName}
                        {rubric.officialSource ? ` · ${rubric.officialSource}` : ''}
                      </p>
                      <p className="text-[13px] text-slate-700 font-semibold mt-0.5" data-testid="rubric-usage">
                        {isDefaultRubric ? (
                          <>
                            <span className="text-emerald-800" data-testid="rubric-default-badge">
                              Rubrik bawaan · dipakai semua cabang yang tidak punya aturan cabang
                            </span>
                            {usage.branches.length > 0 && ` · juga ${usage.branches.join(', ')}`}
                            {` · ${sheetsText}`}
                          </>
                        ) : (
                          <>
                            {usage.branches.length > 0
                              ? `Dipakai oleh ${usage.branches.join(', ')} (aturan cabang) · ${sheetsText}`
                              : 'Belum dipakai cabang mana pun'}
                            {rubric.status !== 'Arsip' && (
                              <button
                                type="button"
                                onClick={() =>
                                  askConfirm({
                                    title: 'Jadikan rubrik bawaan?',
                                    description: (
                                      <>
                                        <strong>{rubric.name}</strong> akan dipakai semua cabang yang tidak punya aturan cabang.
                                        Nilai yang sama di batas kuota atau posisi juara diputuskan dalam sidang pleno.
                                      </>
                                    ),
                                    confirmLabel: 'Jadikan bawaan',
                                    variant: 'primary',
                                    run: () => setDefaultRubric(rubric.id)
                                  })
                                }
                                className="ml-2.5 text-emerald-800 underline underline-offset-2 hover:text-emerald-950 cursor-pointer"
                                data-testid="rubric-make-default"
                              >
                                Jadikan rubrik bawaan
                              </button>
                            )}
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button onClick={() => openFieldForm(rubric, null)} className={ui.btnSmall}>
                        <Plus className="w-3.5 h-3.5" />
                        Tambah Bidang
                      </button>
                      {!isActive && (
                        <button
                          onClick={async () => {
                            const res = await activateRubricVersion(rubric.id);
                            setFeedbackMessage({ type: res.success ? 'success' : 'error', text: res.success ? res.message : friendlyDbError(res.message) });
                          }}
                          className={ui.btnSmallPrimary}
                        >
                          Aktifkan
                        </button>
                      )}
                      <button
                        onClick={() => openRubricForm(rubric)}
                        className={iconBtn}
                        title="Ubah rubrik"
                        aria-label={`Ubah rubrik ${rubric.name}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      {rubric.status !== 'Arsip' && (
                        <button
                          onClick={async () => {
                            const res = await archiveRubricVersion(rubric.id);
                            setFeedbackMessage({
                              type: res.success ? 'success' : 'error',
                              text: res.success ? `Rubrik "${rubric.name}" diarsipkan.` : friendlyDbError(res.message)
                            });
                          }}
                          className={iconBtn}
                          title="Arsipkan rubrik"
                          aria-label={`Arsipkan rubrik ${rubric.name}`}
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => setRubricToDelete(rubric)}
                        className={iconBtnDanger}
                        title="Hapus rubrik"
                        aria-label={`Hapus rubrik ${rubric.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {sortedFields.length === 0 ? (
                    <p className="px-5 py-6 text-[13px] text-slate-500">Belum ada bidang penilaian.</p>
                  ) : (
                    <TableScroll stack>
                      <table className="w-full text-left border-collapse text-[13px] min-w-[560px]">
                        <thead>
                          <tr className="text-[11px] font-bold uppercase tracking-[0.05em] text-slate-500 bg-slate-50 border-b border-slate-100">
                            <th className="px-5 py-2.5 w-12">No.</th>
                            <th className="px-4 py-2.5 w-24">Kode</th>
                            <th className="px-4 py-2.5">Bidang</th>
                            <th className="px-4 py-2.5 text-right whitespace-nowrap">Nilai maks.</th>
                            <th className="px-4 py-2.5 text-right">Bobot</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="relative px-5 py-2.5 w-32"><span className="sr-only">Aksi</span></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sortedFields.map((fld, fIdx) => {
                            const isInactive = fld.status === 'Nonaktif' || fld.status === 'Arsip';
                            return (
                              <tr key={`${fld.id}-${fIdx}`} className={isInactive ? 'text-slate-500' : ''}>
                                <td className="px-5 py-2.5 tabular-nums">{fld.order}</td>
                                <td className="px-4 py-2.5"><span className={ui.codeChip}>{fld.code}</span></td>
                                <td className="px-4 py-2.5 font-semibold">{fld.name}</td>
                                <td data-label="Nilai maks." className="px-4 py-2.5 text-right tabular-nums">
                                  {fld.minScore ? `${fld.minScore}–` : ''}
                                  {fld.maxScore}
                                </td>
                                <td data-label="Bobot" className="px-4 py-2.5 text-right tabular-nums">{fld.weight ?? 1}×</td>
                                <td className="px-4 py-2.5">
                                  <StatusPill tone={isInactive ? 'gray' : 'green'}>{isInactive ? 'Nonaktif' : 'Aktif'}</StatusPill>
                                </td>
                                <td className="px-5 py-2.5">
                                  <div className="flex items-center justify-end gap-1">
                                    <button
                                      onClick={() => openFieldForm(rubric, fld)}
                                      className={iconBtn}
                                      title="Ubah bidang"
                                      aria-label={`Ubah bidang ${fld.name}`}
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={() => void handleToggleOrRemoveField(rubric, fld, 'toggle')}
                                      className={iconBtn}
                                      title={isInactive ? 'Aktifkan bidang' : 'Nonaktifkan bidang'}
                                      aria-label={isInactive ? `Aktifkan bidang ${fld.name}` : `Nonaktifkan bidang ${fld.name}`}
                                    >
                                      <Power className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={() => setFieldToDelete({ rubric, field: fld })}
                                      className={iconBtnDanger}
                                      title="Hapus bidang"
                                      aria-label={`Hapus bidang ${fld.name}`}
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </TableScroll>
                  )}
                  <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 text-xs text-slate-500 flex justify-between">
                    <span>{activeFieldsList.length} bidang aktif</span>
                    <span className={`tabular-nums font-semibold ${totalFieldsMax === rubric.startingScore ? 'text-emerald-700' : 'text-amber-700'}`}>
                      Total maks. {totalFieldsMax} dari {rubric.startingScore}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 3: Aturan Cabang — rubrik resmi tiap cabang & urutan penentu bila seri */}
      {activeTab === 'aturan_cabang' && (
        <div className={`${ui.card} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Aturan cabang (opsional)</h3>
              <p className="text-[13px] text-slate-500 mt-0.5">
                Hanya untuk cabang yang memakai rubrik lain atau urutan penentu nilai seri sesuai juknis.
              </p>
            </div>
            <button onClick={() => openRuleForm(null)} className={ui.btnSmallPrimary}>
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Aturan Cabang</span>
            </button>
          </div>

          {branchRules.length === 0 ? (
            <div className="px-6 py-9 text-center text-[13px] text-slate-600 leading-relaxed" data-testid="rules-empty">
              <p className="font-bold text-slate-900">Belum ada aturan cabang. Ini tidak wajib.</p>
              <p className="mt-1.5 max-w-[620px] mx-auto">
                {defaultRule ? (
                  <>
                    Semua cabang memakai rubrik bawaan{' '}
                    <strong>{rubricVersions.find((r) => r.id === defaultRule.rubricVersionId)?.name || 'yang dipilih'}</strong>.
                  </>
                ) : (
                  <>Semua cabang memakai rubrik bawaan yang dipilih di tab Rubrik.</>
                )}{' '}
                Bila nilai akhir peserta sama di batas kuota lolos atau posisi juara, keputusannya diambil dalam sidang pleno.
              </p>
            </div>
          ) : (
          <TableScroll stack>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5">Cabang</th>
                <th className="px-4 py-2.5">Rubrik</th>
                <th className="px-4 py-2.5">Urutan penentu bila seri</th>
                <th className="px-4 py-2.5">Sumber</th>
                <th className="relative px-5 py-2.5 w-24"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(
                branchRules.map((rule, idx) => {
                  const ruleRubric = rubricVersions.find((r) => r.id === rule.rubricVersionId);
                  const ruleBranch = cabangList.find((c) => c.id === rule.branchId || c.name === rule.branchName);
                  const otherBranchRubric =
                    ruleRubric && ruleBranch && ruleRubric.branchId && ruleRubric.branchId !== ruleBranch.id;
                  return (
                    <tr key={`${rule.id}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-slate-900">{rule.branchName}</td>
                      <td data-label="Rubrik" className="px-4 py-3" data-testid="rule-rubric">
                        {ruleRubric ? (
                          <>
                            <span className="font-semibold text-slate-900">{ruleRubric.name}</span>
                            {otherBranchRubric && (
                              <span className="block text-xs font-semibold text-amber-700 mt-0.5">
                                Rubrik milik cabang {ruleRubric.branchName}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700">Belum ada rubrik</span>
                        )}
                      </td>
                      <td data-label="Urutan penentu bila seri" className="px-4 py-3 text-slate-700">
                        {rule.tieBreakOrder.map((crit) => (crit === 'total' ? 'Nilai total' : crit)).join(' → ')}
                      </td>
                      <td data-label="Sumber" className="px-4 py-3">
                        <p className="text-slate-700">{rule.officialSource || 'Standar'}</p>
                        <p className={`text-xs mt-0.5 ${rule.isVerifiedOfficial ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {rule.isVerifiedOfficial ? 'Terverifikasi resmi' : 'Dibuat penyelenggara'}
                        </p>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => openRuleForm(rule)}
                            className={iconBtn}
                            title="Ubah aturan"
                            aria-label={`Ubah aturan ${rule.branchName}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              askConfirm({
                                title: 'Hapus aturan cabang?',
                                description: (
                                  <>
                                    Aturan cabang <strong>{rule.branchName}</strong> akan dihapus.{' '}
                                    {defaultRule
                                      ? 'Cabang ini kembali memakai rubrik bawaan, dan nilai seri diputuskan sidang pleno.'
                                      : 'Cabang ini belum punya rubrik sampai rubrik bawaan dipilih atau aturannya dibuat lagi.'}
                                  </>
                                ),
                                confirmLabel: 'Hapus',
                                variant: 'danger',
                                run: () => deleteCompetitionRule(rule.id)
                              })
                            }
                            className={iconBtnDanger}
                            title="Hapus aturan"
                            aria-label={`Hapus aturan ${rule.branchName}`}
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
          )}
        </div>
      )}

      {/* Tab 4: Babak Musabaqah — tempat utama mengatur babak, dikelompokkan per cabang */}
      {activeTab === 'babak' && (
        <div className={`${ui.card} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Babak per cabang</h3>
              <p className="text-[13px] text-slate-500 mt-0.5">Babak selesai lewat pengesahan di Hasil &amp; Kelulusan.</p>
            </div>
            <button type="button" data-testid="add-stage-btn" onClick={() => openAddStageModal()} className={ui.btnPrimary}>
              <Plus className="w-4 h-4" />
              Tambah Babak
            </button>
          </div>

          {stagesByBranch.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13px] text-slate-500">
              Belum ada babak. Tambahkan babak Penyisihan dan Final untuk setiap cabang.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {stagesByBranch.map((group) => (
                <div key={group.branchName}>
                  <div className="px-5 py-2.5 bg-slate-50 flex items-center justify-between gap-3">
                    <span className="text-[13px] font-bold text-slate-800">{group.branchName}</span>
                    <button
                      type="button"
                      onClick={() => openAddStageModal(group.branchName)}
                      className="inline-flex items-center min-h-10 px-2 -mr-2 text-[13px] font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer"
                    >
                      + Tambah babak
                    </button>
                  </div>
                  <TableScroll stack>
                    <table className="w-full text-left border-collapse text-[13px] min-w-[720px]">
                      <thead>
                        <tr className="text-[11px] font-bold uppercase tracking-[0.05em] text-slate-500 border-b border-slate-100">
                          <th className="px-5 py-2.5 w-16 whitespace-nowrap">Urutan</th>
                          <th className="px-4 py-2.5">Babak</th>
                          <th className="px-4 py-2.5 whitespace-nowrap w-[200px]">Penilaian lengkap</th>
                          <th className="px-4 py-2.5 text-right whitespace-nowrap">Kuota lolos</th>
                          <th className="px-4 py-2.5 text-right whitespace-nowrap">Juara</th>
                          <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                          <th className="relative px-5 py-2.5 w-24"><span className="sr-only">Aksi</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {group.items.map((stg) => {
                          const locked = stg.isFinalized || stg.status === 'Selesai';
                          const completion = getStageCompletion({
                            tenantId: currentTenant.id,
                            stageId: stg.id,
                            stageName: stg.name,
                            branchId: stg.branchId,
                            branchName: stg.branchName && stg.branchName !== 'Semua Cabang' ? stg.branchName : undefined,
                            participations: stageParticipations,
                            participants,
                            assessments,
                            judgeAssignments,
                            stageQuestionsGetter: getParticipantStageQuestions,
                            resolveFieldCoverage: getFieldCoverageForStage,
                            stageFinalized: Boolean(stg.isFinalized)
                          });
                          const total = completion.totalParticipantsCount;
                          const done = completion.completedParticipantsCount;
                          const combined = normalizeCombinedScoring(stg.combinedScoring);
                          return (
                            <tr key={stg.id} className="hover:bg-slate-50/70">
                              <td data-label="Urutan" className="px-5 py-3 tabular-nums font-semibold text-slate-600">{stg.order}</td>
                              <td className="px-4 py-3">
                                <p className="font-semibold text-slate-900">{stg.name}</p>
                                {combined && (
                                  <p className="text-xs text-emerald-700 mt-0.5" data-testid="stage-combined-badge">
                                    Nilai gabungan:{' '}
                                    {formatCombinedFormula([
                                      ...combined.sources.map((src) => ({
                                        stageName: stages.find((x) => x.id === src.stageId)?.name || 'Babak dihapus',
                                        weight: src.weight
                                      })),
                                      { stageName: stg.name, weight: combined.selfWeight }
                                    ])}
                                  </p>
                                )}
                              </td>
                              <td data-label="Penilaian lengkap" className="px-4 py-3">
                                {total === 0 ? (
                                  <span className="text-slate-500">Belum ada peserta</span>
                                ) : (
                                  <div className="flex items-center gap-2.5">
                                    <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${done === total ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                        style={{ width: `${Math.round((done / total) * 100)}%` }}
                                      />
                                    </div>
                                    <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                                      {done}/{total} peserta
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td data-label="Kuota lolos" className="px-4 py-3 text-right tabular-nums">{stg.qualificationQuota}</td>
                              <td data-label="Juara" className="px-4 py-3 text-right tabular-nums">{stg.championCount ?? 3}</td>
                              <td className="px-4 py-3">
                                <StatusPill tone={locked ? 'gray' : stg.status === 'Aktif' ? 'green' : 'amber'}>
                                  {locked ? 'Disahkan' : stg.status === 'Aktif' ? 'Berjalan' : stg.status}
                                </StatusPill>
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    disabled={locked}
                                    onClick={() => openEditStageModal(stg)}
                                    title={locked ? 'Babak yang sudah disahkan tidak dapat diubah' : 'Ubah babak'}
                                    aria-label={`Ubah babak ${stg.name}`}
                                    className="w-8 h-8 inline-flex items-center justify-center rounded-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={locked}
                                    onClick={() =>
                                      askConfirm({
                                        title: 'Hapus babak?',
                                        description: (
                                          <>
                                            Babak <strong>{stg.name}</strong> ({stg.branchName}) akan dihapus.
                                          </>
                                        ),
                                        confirmLabel: 'Hapus',
                                        variant: 'danger',
                                        run: () => deleteStage(stg.id)
                                      })
                                    }
                                    title={locked ? 'Babak yang sudah disahkan tidak dapat dihapus' : 'Hapus babak'}
                                    aria-label={`Hapus babak ${stg.name}`}
                                    className="w-8 h-8 inline-flex items-center justify-center rounded-sm text-slate-500 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </TableScroll>
                </div>
              ))}
            </div>
          )}
          {cabangWithoutStages.length > 0 && (
            <div className="px-5 py-3 border-t border-amber-200 bg-amber-50 text-[13px] text-amber-900">
              Belum punya babak: <strong>{cabangWithoutStages.join(', ')}</strong>. Peserta, maqra, dan hakim cabang ini
              baru bisa didaftarkan setelah babaknya dibuat.
            </div>
          )}
        </div>
      )}

      {/* Tab 6: Cabang / Golongan */}
      {activeTab === 'cabang' && (
        <div className={`${ui.card} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900">Cabang &amp; golongan</h3>
            <button onClick={() => openCabangForm(null)} className={ui.btnPrimary}>
              <Plus className="w-4 h-4" />
              Tambah Cabang
            </button>
          </div>

          <TableScroll stack>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5 w-28 whitespace-nowrap">Kode</th>
                <th className="px-4 py-2.5">Cabang / golongan</th>
                <th className="px-4 py-2.5 w-32 whitespace-nowrap">Status</th>
                <th className="relative px-5 py-2.5 w-20"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cabangList.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-12 text-center text-slate-500">
                    Belum ada cabang.
                  </td>
                </tr>
              ) : (
                cabangList.map((item, idx) => (
                  <tr
                    key={`${item.id}-${idx}`}
                    className="hover:bg-slate-50/70 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <span className={ui.codeChip}>{item.code}</span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{item.name}</td>
                    <td className="px-4 py-3">
                      <StatusPill tone={item.status === 'Aktif' ? 'green' : 'gray'}>{item.status}</StatusPill>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => openCabangForm(item)}
                          className={iconBtn}
                          title="Ubah cabang"
                          aria-label={`Ubah cabang ${item.name}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => {
                            const activate = item.status !== 'Aktif';
                            askConfirm({
                              title: activate ? 'Aktifkan cabang?' : 'Nonaktifkan cabang?',
                              description: activate ? (
                                <>Cabang <strong>{item.name}</strong> akan muncul lagi di pilihan.</>
                              ) : (
                                <>Cabang <strong>{item.name}</strong> tidak muncul di pilihan baru. Data yang sudah ada tetap aman.</>
                              ),
                              confirmLabel: activate ? 'Aktifkan' : 'Nonaktifkan',
                              variant: 'primary',
                              run: () => updateCabang(item.id, { status: activate ? 'Aktif' : 'Nonaktif' })
                            });
                          }}
                          className={iconBtn}
                          title={item.status === 'Aktif' ? 'Nonaktifkan cabang' : 'Aktifkan cabang'}
                          aria-label={item.status === 'Aktif' ? `Nonaktifkan cabang ${item.name}` : `Aktifkan cabang ${item.name}`}
                        >
                          <Power className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteMasterItem('cabang', item)}
                          className={iconBtnDanger}
                          title="Hapus cabang"
                          aria-label={`Hapus cabang ${item.name}`}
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

      {/* Tab 7: Penugasan Hakim */}
      {activeTab === 'hakim' && (
        <div className={`${ui.card} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900">Penugasan hakim</h3>
            <button
              onClick={() => {
                const firstJudge = users.find((u) => u.role === 'judge');
                setSelectedJudgeId(firstJudge?.id || '');
                const firstBranch = cabangList[0]?.name || 'Semua Cabang';
                setAssignBranchName(firstBranch);
                setAssignStageName(
                  stages.find((s) => s.branchName === firstBranch)?.name || stages[0]?.name || 'Penyisihan'
                );
                setAssignFieldIds([]);
                setAssignAllFields(false);
                setIsAssignJudgeOpen(true);
              }}
              className={ui.btnPrimary}
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Penugasan</span>
            </button>
          </div>

          <TableScroll stack>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5">Hakim</th>
                <th className="px-4 py-2.5">Bidang</th>
                <th className="relative px-5 py-2.5 w-24"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            {assignmentGroups.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={3} className="px-5 py-12 text-center text-slate-500">
                    Belum ada penugasan hakim.
                  </td>
                </tr>
              </tbody>
            ) : (
              assignmentGroups.map((group) => (
                <tbody key={group.key} className="divide-y divide-slate-100" data-testid="assignment-group">
                  <tr>
                    <td colSpan={3} className="px-5 py-2.5 bg-slate-50">
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <span className="text-[13px] font-bold text-slate-800">{group.title}</span>
                        {group.rubric ? (
                          <span className="text-[13px] text-slate-500">{group.rubric.name}</span>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700">Belum ada rubrik</span>
                        )}
                      </div>
                    </td>
                  </tr>
                  {group.items.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-5 py-3 text-[13px] text-slate-500">Belum ada hakim.</td>
                    </tr>
                  )}
                  {group.items.map((ja, idx) => {
                    const fieldId = ja.rubricFieldId || ja.judgeFieldId;
                    const fromOtherRubric =
                      Boolean(group.rubric && fieldId) && !group.rubric!.fields.some((f) => f.id === fieldId);
                    const fieldName = (fieldId && fieldById.get(fieldId)?.name) || ja.judgeField;
                    return (
                      <tr key={`${ja.id}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-semibold text-slate-900">{ja.judgeName}</td>
                        <td data-label="Bidang" className="px-4 py-3">
                          <span className={ui.grayChip}>{fieldName}</span>
                          {fromOtherRubric && (
                            <span className="ml-2 text-xs font-semibold text-amber-700" data-testid="assignment-other-rubric">
                              Bidang dari rubrik lain
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1">
                            {group.rubric && (
                              <button
                                onClick={() => {
                                  setFormError('');
                                  setEditAssignment({
                                    ja,
                                    rubric: group.rubric!,
                                    fieldId: fromOtherRubric ? '' : fieldId || ''
                                  });
                                }}
                                className={iconBtn}
                                title="Ubah bidang"
                                aria-label={`Ubah bidang ${ja.judgeName}`}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              onClick={() =>
                                askConfirm({
                                  title: 'Hapus penugasan?',
                                  description: (
                                    <>
                                      Penugasan <strong>{ja.judgeName}</strong> ({fieldName}, {group.title}) akan dihapus.
                                    </>
                                  ),
                                  confirmLabel: 'Hapus',
                                  variant: 'danger',
                                  run: () => removeJudgeAssignment(ja.id)
                                })
                              }
                              className={iconBtnDanger}
                              title="Hapus penugasan"
                              aria-label={`Hapus penugasan ${ja.judgeName}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {group.uncoveredFields.length > 0 && (
                    <tr>
                      <td colSpan={3} className="px-5 py-2.5 text-xs font-semibold text-amber-700" data-testid="assignment-uncovered">
                        Bidang {group.uncoveredFields.join(', ')} belum punya hakim.
                      </td>
                    </tr>
                  )}
                </tbody>
              ))
            )}
          </table>
          </TableScroll>
        </div>
      )}

      <CopyErrorCategoriesModal
        isOpen={isCopyCategoriesOpen}
        onClose={() => setIsCopyCategoriesOpen(false)}
        onDone={(text) => setFeedbackMessage({ type: 'success', text })}
      />

      {/* Add / Edit Category Modal with Relational Field Selector */}
      <Modal
        isOpen={isAddCategoryOpen}
        onClose={() => setIsAddCategoryOpen(false)}
        title={editingCategory ? 'Edit Kategori Kesalahan' : 'Tambah Kategori Kesalahan'}
        isBusy={isSaving}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsAddCategoryOpen(false)}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="submit"
              form="master-category-form"
              disabled={isSaving}
              className={ui.btnPrimary}
            >
              {catLockedCount > 0 &&
              editingCategory &&
              (Math.round(Number(catDeduction) * 100) !== Math.round(editingCategory.defaultDeduction * 100) ||
                catFieldId !== (editingCategory.fieldId || ''))
                ? 'Lanjut ke Revisi'
                : 'Simpan Kategori'}
            </button>
          </>
        }
      >
        <form id="master-category-form" onSubmit={handleSaveCategory} className="space-y-4">
          {catLockedCount > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900" data-testid="category-locked-note">
              <p className="font-bold flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" /> Dipakai {catLockedCount} lembar terkunci
              </p>
              <p className="mt-0.5">
                Nama dan cakupan bisa langsung disimpan. Perubahan potongan atau bidang dilakukan lewat <b>Revisi</b> agar
                nilai lembar yang sudah dikunci dihitung ulang dengan tercatat.
              </p>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Kode kategori</label>
              <input
                type="text"
                value={catCode}
                onChange={(e) => {
                  setCatCode(e.target.value);
                  setCodeTouched(true);
                }}
                required
                disabled={catLockedCount > 0}
                placeholder="Mis. TJW-01"
                className={`${ui.input} font-mono uppercase placeholder:normal-case placeholder:font-sans`}
              />
              <p className="text-xs text-slate-500 mt-1">Terisi otomatis dari bidang; boleh diubah.</p>
            </div>
            <div>
              <label className={ui.label}>
                Potongan (poin)
              </label>
              <input
                type="number"
                step="any"
                min="0.05"
                max="10"
                value={catDeduction}
                onChange={(e) => setCatDeduction(Number(e.target.value))}
                required
                className={`${ui.input} tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label className={ui.label}>Nama kategori</label>
            <input
              type="text"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              required
              placeholder="Mis. Makharijul Huruf"
              className={ui.input}
            />
          </div>

          {/* Rubrik dulu, lalu bidangnya dari rubrik itu saja */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>
                Rubrik <span className={ui.required}>*</span>
              </label>
              <select
                value={catRubricId}
                onChange={(e) => {
                  setCatRubricId(e.target.value);
                  setCatFieldId('');
                }}
                required
                disabled={catLockedCount > 0}
                className={ui.input}
                data-testid="category-rubric-select"
              >
                <option value="">Pilih rubrik</option>
                {rubricVersions
                  .filter((r) => r.status !== 'Arsip' || r.id === catRubricId)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className={ui.label}>
                Bidang <span className={ui.required}>*</span>
              </label>
              <select
                value={catFieldId}
                onChange={(e) => {
                  setCatFieldId(e.target.value);
                  if (!codeTouched && !editingCategory) setCatCode(suggestCategoryCode(e.target.value));
                }}
                required
                disabled={!catRubricId}
                className={ui.input}
                data-testid="category-field-select"
              >
                <option value="">{catRubricId ? 'Pilih bidang' : 'Pilih rubrik dulu'}</option>
                {catRubricFields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={ui.label}>Cakupan penilaian</label>
            <textarea
              value={catScope}
              onChange={(e) => setCatScope(e.target.value)}
              rows={2}
              className={ui.textarea}
              placeholder="Rincian kesalahan tajwid, waqf, dll..."
            />
          </div>
          {editingCategory && catLockedCount === 0 && draftSheetsUsingCategory(editingCategory.id) > 0 && (
            <p className="text-xs font-semibold text-amber-700" data-testid="running-change-warning">
              Kategori ini dipakai {draftSheetsUsingCategory(editingCategory.id)} lembar yang belum dikunci. Perubahan potongan akan
              menghitung ulang nilainya.
            </p>
          )}
          {formError && (
            <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert" data-testid="form-error">
              {formError}
            </div>
          )}
        </form>
      </Modal>

      {/* v1.4.0 Revisi kategori yang sudah dipakai lembar terkunci */}
      {revision && (() => {
        const pv = revision.preview;
        const impact = pv.impact || [];
        const shown = impact.slice(0, 8);
        const changedCount = pv.changedParticipants ?? impact.length;
        const fmt = (v: number | null | undefined) => (typeof v === 'number' ? v.toFixed(2) : '–');
        const fieldChanged = Boolean(revision.newFieldId) && pv.newField !== pv.oldField;
        const rubricName = rubricOfField(revision.category.fieldId)?.name;
        const canApply = revisionReason.trim().length >= 10 && revisionAck && !isSaving;
        return (
          <Modal
            isOpen
            onClose={() => {
              if (!isSaving) setRevision(null);
            }}
            title={`Revisi kategori ${revision.category.code} · ${revision.category.name}`}
            subtitle={rubricName}
            isBusy={isSaving}
            size="md"
            footer={
              <>
                <button type="button" onClick={() => setRevision(null)} className={ui.btnSecondary} disabled={isSaving}>
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleApplyRevision}
                  disabled={!canApply}
                  className={ui.btnPrimary}
                  data-testid="apply-category-revision"
                >
                  Terapkan Revisi
                </button>
              </>
            }
          >
            <div className="space-y-4 text-[13px]" data-testid="category-revision-modal">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-md border border-slate-200 px-3 py-2">
                  <p className="text-xs text-slate-500">Potongan sekarang</p>
                  <p className="font-bold text-rose-600 tabular-nums">−{fmt(pv.oldDeduction)}</p>
                  {fieldChanged && <p className="text-xs text-slate-500 mt-0.5">Bidang {pv.oldField || '–'}</p>}
                </div>
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2">
                  <p className="text-xs text-emerald-800">Potongan baru</p>
                  <p className="font-bold text-rose-600 tabular-nums">−{fmt(pv.newDeduction)}</p>
                  {fieldChanged && <p className="text-xs text-emerald-800 mt-0.5">Bidang {pv.newField || '–'}</p>}
                </div>
              </div>

              <label className="block">
                <span className={ui.label}>
                  Alasan revisi <span className={ui.required}>*</span>
                </span>
                <textarea
                  rows={2}
                  value={revisionReason}
                  onChange={(e) => setRevisionReason(e.target.value)}
                  className={ui.textarea}
                  placeholder="Mis. keputusan pleno dewan hakim"
                  data-testid="category-revision-reason"
                />
                <span className="block text-xs text-slate-500 mt-1">Tercatat di Log Aktivitas.</span>
              </label>

              <div>
                <p className="text-xs font-bold uppercase tracking-[0.05em] text-slate-500 mb-1.5">
                  Dampak · {changedCount} peserta, {pv.recalculatedSheets ?? 0} lembar
                </p>
                {impact.length === 0 ? (
                  <p className="text-xs text-slate-500">Tidak ada nilai peserta yang berubah.</p>
                ) : (
                  <div className="rounded-lg border border-slate-200 overflow-hidden">
                    <TableScroll>
                      <table className="w-full text-left">
                        <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-[0.05em] text-slate-500">
                          <tr>
                            <th className="px-3 py-2">No.</th>
                            <th className="px-3 py-2">Peserta</th>
                            <th className="px-3 py-2">Babak</th>
                            <th className="px-3 py-2 text-center">Nilai lama</th>
                            <th className="px-3 py-2 text-center">Nilai baru</th>
                            <th className="px-3 py-2 text-center">Selisih</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shown.map((r) => {
                            const diff = typeof r.newScore === 'number' && typeof r.oldScore === 'number' ? r.newScore - r.oldScore : null;
                            return (
                              <tr key={`${r.stageId}-${r.participantId}`} className="border-t border-slate-100">
                                <td className="px-3 py-2">
                                  <span className="font-mono font-bold text-emerald-800">{r.lotteryNumber || '–'}</span>
                                </td>
                                <td className="px-3 py-2 font-semibold text-slate-900">{r.participantName}</td>
                                <td className="px-3 py-2 text-slate-600">{r.stageName}</td>
                                <td className="px-3 py-2 text-center tabular-nums">{fmt(r.oldScore)}</td>
                                <td className="px-3 py-2 text-center tabular-nums font-bold text-slate-900">{fmt(r.newScore)}</td>
                                <td
                                  className={`px-3 py-2 text-center tabular-nums font-semibold ${
                                    diff !== null && diff < 0 ? 'text-rose-600' : 'text-emerald-700'
                                  }`}
                                >
                                  {diff === null ? '–' : `${diff > 0 ? '+' : ''}${diff.toFixed(2)}`}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </TableScroll>
                    {(impact.length > shown.length || (pv.rankChanges ?? 0) > 0) && (
                      <p className="px-3 py-2 text-xs text-slate-500 border-t border-slate-100">
                        {[
                          impact.length > shown.length ? `dan ${impact.length - shown.length} peserta lainnya` : '',
                          (pv.rankChanges ?? 0) > 0 ? `${pv.rankChanges} peringkat bergeser` : ''
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                Babak yang sudah disahkan tidak ikut berubah. Untuk mengubah hasil babak yang sudah disahkan, pakai <b>Revisi Hasil</b> di
                Hasil &amp; Kelulusan.
              </div>

              <label className="flex items-start gap-2 font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={revisionAck}
                  onChange={(e) => setRevisionAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-700"
                  data-testid="category-revision-ack"
                />
                <span>Saya memahami nilai {changedCount} peserta akan dihitung ulang.</span>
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

      {/* Add New Rubric Version Modal */}
      <Modal
        isOpen={isAddRubricOpen}
        onClose={() => setIsAddRubricOpen(false)}
        title={editingRubricMeta ? 'Ubah Rubrik' : 'Buat Rubrik Baru'}
        isBusy={isSaving}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsAddRubricOpen(false)}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="submit"
              form="master-rubric-form"
              disabled={isSaving}
              className={ui.btnPrimary}
            >
              {editingRubricMeta ? 'Simpan Perubahan' : 'Simpan Rubrik'}
            </button>
          </>
        }
      >
        <form id="master-rubric-form" onSubmit={handleSaveRubricVersion} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Kode rubrik</label>
              <input
                type="text"
                value={newRubricCode}
                onChange={(e) => {
                  setNewRubricCode(e.target.value);
                  setCodeTouched(true);
                }}
                required
                placeholder="Mis. RBR-TLW-DWS"
                className={`${ui.input} font-mono uppercase placeholder:normal-case placeholder:font-sans`}
                data-testid="rubric-code-input"
              />
              <p className="text-xs text-slate-500 mt-1">Terisi otomatis dari nama; boleh diubah.</p>
            </div>
            <div>
              <label className={ui.label}>Versi</label>
              <input
                type="text"
                value={newRubricVersion}
                onChange={(e) => setNewRubricVersion(e.target.value)}
                required
                placeholder="Mis. 1.0"
                className={`${ui.input} tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label className={ui.label}>Nama rubrik</label>
            <input
              type="text"
              value={newRubricName}
              onChange={(e) => {
                setNewRubricName(e.target.value);
                if (!codeTouched)
                  setNewRubricCode(
                    generateCode(
                      e.target.value,
                      rubricVersions.filter((r) => r.id !== editingRubricMeta?.id).map((r) => r.code)
                    )
                  );
              }}
              data-testid="rubric-name-input"
              required
              placeholder="Mis. Rubrik Resmi Seni Baca Al-Qur'an"
              className={ui.input}
            />
          </div>

          <div>
            <label className={ui.label}>
              Cabang <span className={ui.required}>*</span>
            </label>
            {cabangList.length > 0 ? (
              <select
                value={newRubricBranch}
                disabled={Boolean(editingRubricMeta) && editingRubricLockedSheets > 0}
                data-testid="rubric-branch-select"
                onChange={(e) => {
                  const val = e.target.value;
                  setNewRubricBranch(val);
                  const match = cabangList.find((c) => c.name === val);
                  setNewRubricBranchId(match?.id || '');
                }}
                required
                className={ui.input}
              >
                <option value="">— Pilih cabang —</option>
                {cabangList.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={newRubricBranch}
                onChange={(e) => setNewRubricBranch(e.target.value)}
                required
                placeholder="Ketik cabang (atau tambah di tab Cabang)"
                className={ui.input}
              />
            )}
            {editingRubricMeta && editingRubricLockedSheets > 0 && (
              <p className="text-xs text-slate-500 mt-1" data-testid="rubric-branch-locked">
                Cabang tidak bisa diubah karena rubrik ini sudah dipakai {editingRubricLockedSheets} lembar terkunci.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Skor awal</label>
              <input
                type="number"
                value={newRubricStartingScore}
                onChange={(e) => setNewRubricStartingScore(Number(e.target.value))}
                disabled={Boolean(editingRubricMeta) && editingRubricLockedSheets > 0}
                required
                className={`${ui.input} tabular-nums`}
              />
            </div>
            <div>
              <label className={ui.label}>Rujukan dokumen</label>
              <input
                type="text"
                value={newRubricOfficialSource}
                onChange={(e) => setNewRubricOfficialSource(e.target.value)}
                placeholder="Mis. Buku Pedoman LPTQ"
                className={ui.input}
              />
            </div>
          </div>
          {formError && (
            <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert" data-testid="form-error">
              {formError}
            </div>
          )}
        </form>
      </Modal>

      {/* Edit / Add Field Modal */}
      {isEditFieldOpen && editingRubric && (
        <Modal
          isOpen={isEditFieldOpen}
          onClose={() => setIsEditFieldOpen(false)}
          title={editingField ? `Edit Batas Nilai Bidang: ${editingField.name}` : `Tambah Bidang ke ${editingRubric.name}`}
          size="md"
          footer={
            <>
              <button
                type="button"
                onClick={() => setIsEditFieldOpen(false)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="submit"
                form="master-field-form"
                disabled={isSaving}
                className={ui.btnPrimary}
              >
                {editingField ? 'Simpan Perubahan' : 'Tambah Bidang'}
              </button>
            </>
          }
        >
          <form id="master-field-form" onSubmit={handleSaveFieldEdit} className="grid grid-cols-1 sm:grid-cols-6 gap-x-4 gap-y-4">
            <div className="sm:col-span-4">
              <label className={ui.label}>
                Nama bidang <span className={ui.required}>*</span>
              </label>
              <input
                type="text"
                value={fieldName}
                onChange={(e) => {
                  setFieldName(e.target.value);
                  if (!codeTouched && editingRubric)
                    setFieldCode(
                      generateCode(
                        e.target.value,
                        editingRubric.fields.filter((f) => f.id !== editingField?.id).map((f) => f.code),
                        1
                      )
                    );
                }}
                required
                placeholder="Mis. Tajwid"
                className={ui.input}
              />
            </div>
              <div className="sm:col-span-2">
                <label className={ui.label}>
                  Kode bidang <span className={ui.required}>*</span>
                </label>
                <input
                  type="text"
                  value={fieldCode}
                  onChange={(e) => {
                    setFieldCode(e.target.value);
                    setCodeTouched(true);
                  }}
                  required
                  placeholder="Mis. TJW"
                  className={`${ui.input} font-mono uppercase placeholder:normal-case placeholder:font-sans`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={ui.label}>Bobot (pengali)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="10"
                  value={fieldWeight}
                  onChange={(e) => setFieldWeight(Number(e.target.value))}
                  required
                  className={`${ui.input} tabular-nums`}
                />
              </div>
              <div className="sm:col-span-2 sm:order-last">
                <label className={ui.label}>Urutan tampil</label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={fieldOrder}
                  onChange={(e) => setFieldOrder(Number(e.target.value))}
                  required
                  className={`${ui.input} tabular-nums`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={ui.label}>Nilai minimal</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={fieldMinScore}
                  onChange={(e) => setFieldMinScore(Number(e.target.value))}
                  required
                  className={`${ui.input} tabular-nums`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={ui.label}>Nilai maksimal</label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="100"
                  value={fieldMaxScore}
                  onChange={(e) => setFieldMaxScore(Number(e.target.value))}
                  required
                  className={`${ui.input} tabular-nums`}
                />
              </div>

            <div className="sm:col-span-6 sm:order-last">
              <label className={ui.label}>Deskripsi & kriteria</label>
              <textarea
                value={fieldDescription}
                onChange={(e) => setFieldDescription(e.target.value)}
                rows={2}
                className={ui.textarea}
              />
            </div>
            {editingRubric && draftSheetsUsingRubric(editingRubric.id) > 0 && (
              <p className="sm:col-span-6 sm:order-last text-xs font-semibold text-amber-700" data-testid="running-change-warning">
                Rubrik ini dipakai {draftSheetsUsingRubric(editingRubric.id)} lembar yang belum dikunci. Perubahan nilai maksimal atau bobot akan menghitung ulang nilainya.
              </p>
            )}
            {formError && (
              <div className="sm:col-span-6 sm:order-last px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert" data-testid="form-error">
                {formError}
              </div>
            )}
          </form>
        </Modal>
      )}

      {/* Edit / Add Branch Rule Config Modal */}
      <Modal
        isOpen={isEditRuleOpen}
        onClose={() => setIsEditRuleOpen(false)}
        title={editingRule ? `Edit Aturan Cabang: ${editingRule.branchName}` : 'Tambah Aturan Cabang'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsEditRuleOpen(false)}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="submit"
              form="master-rule-form"
              disabled={isSaving}
              className={ui.btnPrimary}
            >
              Simpan Aturan
            </button>
          </>
        }
      >
        <form id="master-rule-form" onSubmit={handleSaveRuleConfig} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={ui.label}>
              Cabang <span className={ui.required}>*</span>
            </label>
            {cabangList.length > 0 ? (
              <select
                value={ruleBranchName}
                onChange={(e) => {
                  setRuleBranchName(e.target.value);
                  const nextBranch = cabangList.find((c) => c.name === e.target.value);
                  const current = rubricVersions.find((r) => r.id === ruleRubricId);
                  if (current?.branchId && nextBranch && current.branchId !== nextBranch.id) setRuleRubricId('');
                }}
                required
                className={ui.input}
              >
                <option value="">-- Pilih Cabang Lomba --</option>
                {cabangList.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={ruleBranchName}
                onChange={(e) => setRuleBranchName(e.target.value)}
                required
                placeholder="Mis. Tilawah Dewasa Putra"
                className={ui.input}
              />
            )}
          </div>

          <div>
            <label className={ui.label}>
              Rubrik <span className={ui.required}>*</span>
            </label>
            <select
              value={ruleRubricId}
              onChange={(e) => {
                const selectedId = e.target.value;
                setRuleRubricId(selectedId);
                const foundRubric = rubricVersions.find((r) => r.id === selectedId);
                if (foundRubric && foundRubric.fields.length > 0) {
                  setRuleTieBreakList(['total', ...foundRubric.fields.map((f) => f.name)]);
                }
              }}
              required
              className={ui.input}
            >
              <option value="">— Pilih rubrik —</option>
              {rubricOptionsForRule.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.status === 'Arsip' ? ' (Arsip)' : ''}
                </option>
              ))}
            </select>
          </div>
          </div>

          {/* Dynamic Tie-Break Dropdown Builder */}
          <div>
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className={ui.sectionTitle}>
                <span className={ui.sectionNumber}>1</span>
                Urutan penentu peringkat bila nilai sama
              </div>
              <button
                type="button"
                onClick={() => {
                  const selectedRubric = rubricVersions.find((r) => r.id === ruleRubricId);
                  const candidateFields = [
                    'total',
                    ...(selectedRubric?.fields?.map((f) => f.name) || [])
                  ];
                  const nextUnused = candidateFields.find((cf) => !ruleTieBreakList.includes(cf)) || candidateFields[0] || 'total';
                  setRuleTieBreakList((prev) => [...prev, nextUnused]);
                }}
                className={`${ui.btnSmall} shrink-0`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah</span>
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 divide-y divide-slate-100">
              {(() => {
                const selectedRubric = rubricVersions.find((r) => r.id === ruleRubricId);
                const fieldOptions = Array.from(
                  new Set([
                    'total',
                    ...(selectedRubric?.fields?.map((f) => f.name) || []),
                    ...ruleTieBreakList
                  ])
                ).filter(Boolean);

                return ruleTieBreakList.map((selectedCrit, idx) => (
                  <div key={`tb-${idx}`} className="flex items-center gap-3 px-3 py-2">
                    <span className="w-6 text-center font-bold text-slate-500 text-xs tabular-nums">{idx + 1}</span>
                    <select
                      value={selectedCrit}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRuleTieBreakList((prev) =>
                          prev.map((item, i) => (i === idx ? val : item))
                        );
                      }}
                      className={`${ui.control} flex-1`}
                    >
                      {fieldOptions.map((opt) => (
                        <option
                          key={opt}
                          value={opt}
                          disabled={ruleTieBreakList.includes(opt) && opt !== selectedCrit}
                        >
                          {opt === 'total' ? 'Nilai total' : `Bidang ${opt}`}
                        </option>
                      ))}
                    </select>
                    {ruleTieBreakList.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setRuleTieBreakList((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className={ui.iconBtnDanger}
                        title="Hapus kriteria ini" aria-label="Hapus kriteria ini">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ));
              })()}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Pilihan diambil dari bidang pada rubrik yang dipilih.
            </p>
          </div>

          <div className={ui.sectionTitle}>
            <span className={ui.sectionNumber}>2</span>
            Sumber aturan
          </div>
          <div>
            <label className={ui.label}>Sumber regulasi</label>
            <input
              type="text"
              value={ruleOfficialSource}
              onChange={(e) => setRuleOfficialSource(e.target.value)}
              placeholder="Mis. Buku Pedoman Musabaqah LPTQ"
              className={ui.input}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:!h-10">
            <input
              type="checkbox"
              id="ruleVerifiedCheck"
              checked={ruleIsVerified}
              onChange={(e) => setRuleIsVerified(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-emerald-800"
            />
            <label htmlFor="ruleVerifiedCheck" className="text-[13px] text-slate-700">
              Regulasi resmi terverifikasi LPTQ
            </label>
          </div>
          {editingRule && ruleRubricId && ruleRubricId !== editingRule.rubricVersionId && sheetsInBranch(ruleBranchName) > 0 && (
            <p className="text-xs font-semibold text-amber-700" data-testid="running-change-warning">
              `Babak cabang ini sudah punya ${sheetsInBranch(ruleBranchName)} lembar penilaian. Lembar yang sudah dibuat tetap memakai rubrik lama; hanya lembar baru yang memakai rubrik ini.`
            </p>
          )}
          {formError && (
            <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert" data-testid="form-error">
              {formError}
            </div>
          )}
        </form>
      </Modal>

      {/* Add / Edit Stage Modal */}
      <Modal
        isOpen={isAddStageOpen}
        onClose={() => setIsAddStageOpen(false)}
        title={editingStageId ? 'Ubah Babak' : 'Tambah Babak Baru'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsAddStageOpen(false)}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="submit"
              form="master-stage-form"
              data-testid="save-stage-btn"
              disabled={isSaving}
              className={ui.btnPrimary}
            >
              Simpan Babak
            </button>
          </>
        }
      >
        <form id="master-stage-form" onSubmit={handleSaveStage} className="space-y-4 text-sm" data-testid="stage-form">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={ui.label}>Cabang</label>
            <select
              value={stageBranch}
              onChange={(e) => {
                setStageBranch(e.target.value);
                if (!editingStageId) setStageOrder(nextStageOrderForBranch(e.target.value));
              }}
              data-testid="stage-branch-select"
              className={ui.input}
            >
              {cabangList.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                  {c.status === 'Nonaktif' ? ' (Nonaktif)' : ''}
                </option>
              ))}
              <option value="Semua Cabang">Semua Cabang (babak umum)</option>
            </select>
          </div>
          <div>
            <label className={ui.label} htmlFor="stage-name-input">Nama babak</label>
            <input
              id="stage-name-input"
              type="text"
              list="stage-name-suggestions"
              value={stageName}
              onChange={(e) => setStageName(e.target.value)}
              required
              maxLength={60}
              placeholder="Penyisihan / Semifinal / Final"
              data-testid="stage-name-input"
              className={ui.input}
            />
            <datalist id="stage-name-suggestions">
              <option value="Penyisihan" />
              <option value="Semifinal" />
              <option value="Final" />
            </datalist>
          </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className={ui.label}>Urutan</label>
              <input
                type="number"
                min={1}
                value={stageOrder}
                onChange={(e) => setStageOrder(Number(e.target.value))}
                className={`${ui.input} tabular-nums`}
              />
            </div>
            <div>
              <label className={ui.label}>Kuota lolos</label>
              <input
                type="number"
                min={1}
                value={stageQuota}
                onChange={(e) => setStageQuota(Number(e.target.value))}
                className={`${ui.input} tabular-nums`}
              />
            </div>
            <div>
              <label className={ui.label}>Juara final</label>
              <input
                type="number"
                min={1}
                max={10}
                value={stageChampionCount}
                onChange={(e) => setStageChampionCount(Number(e.target.value))}
                className={`${ui.input} tabular-nums`}
              />
            </div>
          <div>
            <label className={ui.label}>Status</label>
            <select
              value={stageStatus}
              onChange={(e) => setStageStatus(e.target.value === 'Aktif' ? 'Aktif' : 'Menunggu')}
              className={ui.input}
            >
              <option value="Menunggu">Menunggu</option>
              <option value="Aktif">Aktif</option>
            </select>
          </div>
          </div>
          {combinedEligibleStages.length > 0 && (
            <div
              className="rounded-lg border border-slate-200 px-4 py-3 space-y-3 text-[13px]"
              data-testid="combined-scoring-section"
            >
              <div className={ui.sectionTitle}>Nilai juara gabungan</div>
              <p className="text-xs text-slate-500 -mt-1.5">
                Centang babak sebelumnya yang nilainya ikut dihitung, lalu isi bobotnya. Nilai babak sebelumnya
                diambil dari hasil resmi yang sudah disahkan. Biarkan tanpa centang untuk memakai nilai babak ini saja.
              </p>
              {combinedEligibleStages.map((st) => {
                const entry = stageCombinedSources[st.id] || { checked: false, weight: '1' };
                return (
                  <div key={st.id} className="flex items-center gap-3">
                    <label className="flex flex-1 items-center gap-2 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-emerald-800 shrink-0"
                        checked={entry.checked}
                        data-testid={`combined-source-${st.name}`}
                        onChange={(e) =>
                          setStageCombinedSources((prev) => ({
                            ...prev,
                            [st.id]: { weight: entry.weight || '1', checked: e.target.checked }
                          }))
                        }
                      />
                      <span className="font-semibold text-slate-900">{st.name}</span>
                      {!st.isFinalized && <StatusPill tone="amber">Belum disahkan</StatusPill>}
                    </label>
                    <span className="text-xs text-slate-500">Bobot</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={entry.weight}
                      disabled={!entry.checked}
                      data-testid={`combined-weight-${st.name}`}
                      onChange={(e) =>
                        setStageCombinedSources((prev) => ({
                          ...prev,
                          [st.id]: { checked: entry.checked, weight: e.target.value }
                        }))
                      }
                      className={`${ui.control} h-9 w-16 tabular-nums text-center disabled:bg-slate-100`}
                    />
                  </div>
                );
              })}
              <div className="flex items-center gap-3">
                <label className="flex flex-1 items-center gap-2 min-w-0">
                  <input type="checkbox" checked disabled className="h-4 w-4 accent-emerald-800 shrink-0" />
                  <span className="font-semibold text-slate-900">
                    {stageName.trim() ? `${stageName.trim()} (babak ini)` : 'Babak ini'}
                  </span>
                </label>
                <span className="text-xs text-slate-500">Bobot</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={stageSelfWeight}
                  disabled={checkedCombinedSources.length === 0}
                  data-testid="combined-weight-self"
                  onChange={(e) => setStageSelfWeight(e.target.value)}
                  className={`${ui.control} h-9 w-16 tabular-nums text-center disabled:bg-slate-100`}
                />
              </div>
              {combinedFormulaPreview ? (
                <p className="text-xs font-semibold text-emerald-900" data-testid="combined-formula">
                  Nilai Gabungan = {combinedFormulaPreview}. Peringkat dan juara memakai nilai ini; bila sama,
                  nilai babak ini yang lebih tinggi didahulukan.
                </p>
              ) : (
                <p className="text-xs text-slate-500">Saat ini memakai nilai babak ini saja.</p>
              )}
            </div>
          )}
          <p className="text-xs text-slate-500">
            Urutan dihitung per cabang: Penyisihan = 1, Final = 2. Kuota lolos dipakai saat pengesahan babak;
            jumlah juara dipakai di babak terakhir. Setelah ada lembar penilaian, nama, cabang, dan urutan
            terkunci. Kuota dan jumlah juara terkunci setelah babak disahkan.
          </p>
          {stageFormError && (
            <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert">
              {stageFormError}
            </div>
          )}
        </form>
      </Modal>

      {/* Add Generic (Cabang) Modal */}
      <Modal
        isOpen={isAddGenericOpen}
        onClose={() => setIsAddGenericOpen(false)}
        title={editingCabangId ? 'Ubah Cabang' : 'Tambah Cabang'}
        isBusy={isSaving}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsAddGenericOpen(false)}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="submit"
              form="master-generic-form"
              disabled={isSaving}
              className={ui.btnPrimary}
            >
              Simpan
            </button>
          </>
        }
      >
        <form id="master-generic-form" onSubmit={handleSaveGeneric} className="space-y-4">
          <div>
            <label className={ui.label}>Kode</label>
            <input
              type="text"
              value={genericCode}
              onChange={(e) => {
                setGenericCode(e.target.value);
                setCodeTouched(true);
              }}
              required
              placeholder="Mis. TLW-DWS-PTR"
              className={`${ui.input} font-mono uppercase placeholder:normal-case placeholder:font-sans`}
              data-testid="cabang-code-input"
            />
            <p className="text-xs text-slate-500 mt-1">Terisi otomatis dari nama; boleh diubah.</p>
          </div>
          <div>
            <label className={ui.label}>Nama</label>
            <input
              type="text"
              value={genericName}
              onChange={(e) => {
                setGenericName(e.target.value);
                if (!codeTouched)
                  setGenericCode(
                    generateCode(
                      e.target.value,
                      cabangList.filter((c) => c.id !== editingCabangId).map((c) => c.code)
                    )
                  );
              }}
              required
              placeholder="Mis. Tilawah Dewasa Putri"
              className={ui.input}
              data-testid="cabang-name-input"
            />
          </div>
          {formError && (
            <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert" data-testid="form-error">
              {formError}
            </div>
          )}
        </form>
      </Modal>

      {/* Assign Judge Modal */}
      <Modal
        isOpen={isAssignJudgeOpen}
        onClose={() => setIsAssignJudgeOpen(false)}
        title="Penugasan Dewan Hakim"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsAssignJudgeOpen(false)}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="submit"
              form="master-assign-judge-form"
              disabled={isSaving}
              className={ui.btnPrimary}
            >
              Simpan Penugasan
            </button>
          </>
        }
      >
        <form id="master-assign-judge-form" onSubmit={handleSaveJudgeAssignment} className="space-y-4">
          <div>
            <label className={ui.label}>Dewan hakim</label>
            <select
              value={selectedJudgeId}
              onChange={(e) => setSelectedJudgeId(e.target.value)}
              className={ui.input}
            >
              {users
                .filter((u) => u.role === 'judge')
                .map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name} ({j.judgeCategory || 'Hakim'})
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Babak</label>
              <select
                value={assignStageName}
                onChange={(e) => setAssignStageName(e.target.value)}
                className={ui.input}
              >
                {stageOptionsForAssignment.length === 0 && <option value="">Cabang ini belum punya babak</option>}
                {stageOptionsForAssignment.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={ui.label}>Cabang</label>
              <select
                value={assignBranchName}
                onChange={(e) => {
                  const nextBranch = e.target.value;
                  setAssignBranchName(nextBranch);
                  setAssignFieldIds([]);
                  const branchStages = stages.filter((s) => s.branchName === nextBranch);
                  if (!branchStages.some((s) => s.name === assignStageName)) {
                    setAssignStageName(branchStages[0]?.name || '');
                  }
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
            </div>
          </div>

          <div>
            <label className={ui.label}>Bidang penilaian</label>
            <p className="text-xs text-slate-500 mb-2">
              {assignmentRubric
                ? `Bidang dari rubrik "${assignmentRubric.name}". Centang satu atau beberapa bidang yang dipegang hakim ini.`
                : 'Pilih cabang untuk melihat bidang rubrik resminya. Centang satu atau beberapa bidang.'}
            </p>
            <label className="flex items-center gap-2 px-3 py-2 mb-2 border border-slate-200 rounded-md bg-slate-50 cursor-pointer text-[13px]">
              <input
                type="checkbox"
                className="h-4 w-4 accent-emerald-800"
                checked={assignAllFields}
                onChange={(e) => {
                  setAssignAllFields(e.target.checked);
                  if (e.target.checked) setAssignFieldIds([]);
                }}
              />
              <span className="font-semibold text-slate-800">Semua bidang</span>
              <span className="text-slate-500">(hakim menilai seluruh bidang rubrik)</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {availableFieldsForAssignment.map((fld) => {
                const alreadyHeld = existingAssignmentsForSelection.some(
                  (ja) => (ja.rubricFieldId || ja.judgeFieldId) === fld.id || ja.judgeField === fld.name
                );
                const checked = assignFieldIds.includes(fld.id);
                return (
                  <label
                    key={fld.id}
                    className={`flex items-center gap-2 px-3 py-2 border rounded-md text-[13px] ${
                      assignAllFields || alreadyHeld
                        ? 'opacity-50 cursor-not-allowed border-slate-200'
                        : checked
                          ? 'border-emerald-600 bg-emerald-50 cursor-pointer'
                          : 'border-slate-300 cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-emerald-800"
                      disabled={assignAllFields || alreadyHeld}
                      checked={checked || alreadyHeld}
                      onChange={(e) =>
                        setAssignFieldIds((prev) =>
                          e.target.checked ? [...prev, fld.id] : prev.filter((id) => id !== fld.id)
                        )
                      }
                    />
                    <span className="font-semibold text-slate-800">{fld.name}</span>
                    {alreadyHeld && <span className="text-xs text-slate-500">sudah ditugaskan</span>}
                  </label>
                );
              })}
            </div>
            {availableFieldsForAssignment.length === 0 && (
              <p className="text-xs text-amber-700 mt-1">
                {assignBranchName && assignBranchName !== 'Semua Cabang' && !assignmentRubric
                  ? 'Cabang ini belum punya rubrik. Tentukan rubrik bawaan di tab Rubrik, atau buat Aturan Cabang.'
                  : 'Belum ada bidang penilaian. Tambahkan bidangnya dulu di tab Rubrik.'}
              </p>
            )}
          </div>
          {formError && (
            <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert" data-testid="form-error">
              {formError}
            </div>
          )}
        </form>
      </Modal>

      {/* Delete Guard Warning Modal with Deactivate Option */}
      {deleteWarningItem && (
        <Modal
          isOpen={Boolean(deleteWarningItem)}
          onClose={() => setDeleteWarningItem(null)}
          title="Cabang tidak bisa dihapus"
          subtitle={deleteWarningItem.name}
          icon={
            <div className="w-10 h-10 rounded-md bg-amber-100 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5 text-amber-700" />
            </div>
          }
          size="sm"
          footer={
            <>
              <button
                type="button"
                onClick={() => setDeleteWarningItem(null)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeactivateWarningItem}
                className={ui.btnPrimary}
              >
                Nonaktifkan Cabang
              </button>
            </>
          }
        >
          <div className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <p>
              Cabang ini masih dipakai oleh <strong>{deleteWarningItem.activeCount} data</strong> (peserta, babak, atau maqra).
              Menghapusnya akan merusak data nilai yang sudah berjalan.
            </p>
            <p className="text-slate-600">
              Nonaktifkan saja agar cabang tidak muncul di pilihan baru. Data lamanya tetap aman.
            </p>
          </div>
        </Modal>
      )}

      {/* Rubric Delete Confirmation Modal */}
      {rubricToDelete && (
        <Modal
          isOpen={Boolean(rubricToDelete)}
          onClose={() => setRubricToDelete(null)}
          title="Hapus rubrik ini?"
          subtitle={`${rubricToDelete.name} · versi ${rubricToDelete.version}`}
          icon={
            <div className="w-10 h-10 rounded-md bg-rose-100 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5 text-rose-700" />
            </div>
          }
          size="sm"
          footer={
            <>
              <button
                type="button"
                onClick={() => setRubricToDelete(null)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await deleteRubricVersion(rubricToDelete.id);
                  setRubricToDelete(null);
                  setFeedbackMessage({
                    type: res.success ? 'success' : 'error',
                    text: res.success ? res.message : friendlyDbError(res.message)
                  });
                }}
                className={ui.btnDanger}
              >
                Hapus Rubrik
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-700 leading-relaxed">
            Rubrik <strong>{rubricToDelete.name}</strong> akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.
          </p>
        </Modal>
      )}

      {/* Rubric Field Delete Confirmation Modal */}
      {fieldToDelete && (
        <Modal
          isOpen={Boolean(fieldToDelete)}
          onClose={() => setFieldToDelete(null)}
          title={`Hapus bidang ${fieldToDelete.field.name}?`}
          subtitle={fieldToDelete.rubric.name}
          icon={
            <div className="w-10 h-10 rounded-md bg-rose-100 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5 text-rose-700" />
            </div>
          }
          size="sm"
          footer={
            <>
              <button
                type="button"
                onClick={() => setFieldToDelete(null)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await handleToggleOrRemoveField(fieldToDelete.rubric, fieldToDelete.field, 'remove');
                  setFieldToDelete(null);
                  setFeedbackMessage({
                    type: res.success ? 'success' : 'error',
                    text: res.success ? res.message : friendlyDbError(res.message)
                  });
                }}
                className={ui.btnDanger}
              >
                Hapus Bidang
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-700 leading-relaxed">
            Bidang <strong>{fieldToDelete.field.name}</strong> akan dihapus dari rubrik ini. Kategori kesalahan yang terhubung ke bidang ini
            dilepas dari bidangnya.
          </p>
        </Modal>
      )}
      {/* Ubah bidang penugasan hakim */}
      <Modal
        isOpen={Boolean(editAssignment)}
        onClose={() => setEditAssignment(null)}
        title="Ubah bidang penugasan"
        subtitle={editAssignment ? editAssignment.ja.judgeName : undefined}
        size="sm"
        isBusy={isSaving}
        footer={
          <>
            <button type="button" onClick={() => setEditAssignment(null)} className={ui.btnSecondary}>
              Batal
            </button>
            <button type="submit" form="master-edit-assignment-form" disabled={isSaving} className={ui.btnPrimary}>
              Simpan Perubahan
            </button>
          </>
        }
      >
        {editAssignment && (
          <form id="master-edit-assignment-form" onSubmit={handleSaveEditAssignment} className="space-y-4">
            <div>
              <label className={ui.label}>Bidang penilaian</label>
              <select
                value={editAssignment.fieldId}
                onChange={(e) => setEditAssignment({ ...editAssignment, fieldId: e.target.value })}
                required
                className={ui.input}
                data-testid="edit-assignment-field"
              >
                <option value="">Pilih bidang</option>
                {editAssignment.rubric.fields
                  .filter((f) => f.status !== 'Nonaktif' && f.status !== 'Arsip')
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
              <p className="text-xs text-slate-500 mt-1">Bidang dari rubrik "{editAssignment.rubric.name}".</p>
            </div>
            {formError && (
              <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-[13px] text-rose-800" role="alert" data-testid="form-error">
                {formError}
              </div>
            )}
          </form>
        )}
      </Modal>

      {/* Konfirmasi umum: hapus / nonaktifkan, dengan alasan yang jelas bila ditolak database */}
      <ConfirmDialog
        isOpen={Boolean(pendingConfirm)}
        onClose={() => !confirmBusy && setPendingConfirm(null)}
        onConfirm={() => void runConfirm(Boolean(confirmError && pendingConfirm?.fallback))}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description}
        confirmLabel={
          confirmError && pendingConfirm?.fallback ? pendingConfirm.fallback.label : pendingConfirm?.confirmLabel || 'Ya'
        }
        variant={confirmError && pendingConfirm?.fallback ? 'primary' : pendingConfirm?.variant || 'danger'}
        isLoading={confirmBusy}
        confirmDisabled={Boolean(confirmError) && !pendingConfirm?.fallback}
      >
        {confirmError && (
          <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900" role="alert" data-testid="confirm-error">
            <p className="font-bold">{pendingConfirm?.variant === 'danger' ? 'Gagal menghapus' : 'Gagal menyimpan'}</p>
            <p className="mt-0.5">{confirmError}</p>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
};
