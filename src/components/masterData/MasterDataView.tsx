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
  Edit3
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { CopyErrorCategoriesModal } from './CopyErrorCategoriesModal';
import { Modal, PageHeader, Tabs } from '../ui';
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
import { StatusPill } from '../ui/StatusPill';
import { getStageCompletion } from '../../services/completion';

type MasterTab = 'kategori' | 'rubrik' | 'aturan_cabang' | 'babak' | 'cabang' | 'hakim';

const { iconBtn, iconBtnDanger } = ui;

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
    currentTenant,
    participants,
    stageParticipations,
    assessments,
    getParticipantStageQuestions,
    getFieldCoverageForStage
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

  // Available Rubric Fields cache for relational mapping
  const availableRubricFields = useMemo(() => {
    const fieldsMap = new Map<string, { id: string; name: string; code: string; rubricName: string }>();
    rubricVersions.forEach((r) => {
      r.fields.forEach((f) => {
        if (!fieldsMap.has(f.id)) {
          fieldsMap.set(f.id, { id: f.id, name: f.name, code: f.code, rubricName: r.name });
        }
      });
    });
    return Array.from(fieldsMap.values());
  }, [rubricVersions]);

  // Categories Modal State
  const [editingCategory, setEditingCategory] = useState<ErrorCategory | null>(null);
  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState(false);
  const [isCopyCategoriesOpen, setIsCopyCategoriesOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catCode, setCatCode] = useState('');
  const [catScope, setCatScope] = useState('');
  const [catFieldId, setCatFieldId] = useState('');
  const [catDeduction, setCatDeduction] = useState<number>(0.5);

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
      label: `Aturan Cabang (${competitionRules.length})`,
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

  // Save Category with explicit fieldId
  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingCategory) {
      updateErrorCategory(editingCategory.id, {
        name: catName,
        code: catCode.toUpperCase(),
        scope: catScope,
        fieldId: catFieldId || undefined,
        defaultDeduction: Number(catDeduction)
      });
      setEditingCategory(null);
    } else {
      addErrorCategory({
        name: catName,
        code: catCode.toUpperCase(),
        scope: catScope,
        fieldId: catFieldId || undefined,
        defaultDeduction: Number(catDeduction),
        methodType: 'Pengurangan tetap',
        status: 'Aktif',
        order: errorCategories.length + 1
      });
    }
    setIsAddCategoryOpen(false);
    setCatName('');
    setCatCode('');
    setCatScope('');
    setCatFieldId('');
    setFeedbackMessage({ type: 'success', text: 'Kategori kesalahan berhasil disimpan dengan relasi bidang yang sah.' });
  };

  // Save Rubric Version (P0: Pure DB, Zero Default Fields, Linked to Branch and Level)
  const handleSaveRubricVersion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRubricName || !newRubricCode) return;

    const selectedBranch = cabangList.find((c) => c.id === newRubricBranchId || c.name === newRubricBranch);

    addRubricVersion({
      code: newRubricCode.toUpperCase(),
      name: newRubricName,
      branchId: selectedBranch?.id,
      branchCode: selectedBranch?.code || (newRubricBranch ? newRubricBranch.substring(0, 3).toUpperCase() : 'GEN'),
      branchName: selectedBranch?.name || newRubricBranch || 'Cabang Umum',
      version: newRubricVersion,
      description: newRubricDescription || 'Konfigurasi rubrik penilaian MTQ.',
      officialSource: newRubricOfficialSource,
      status: 'Draft',
      startingScore: Number(newRubricStartingScore),
      fields: []
    });

    setIsAddRubricOpen(false);
    setNewRubricName('');
    setNewRubricCode('');
    setFeedbackMessage({ type: 'success', text: `Draft versi rubrik baru "${newRubricName}" berhasil dibuat tanpa data dummy. Tambahkan bidang penilaian pada rubrik ini.` });
  };

  // Save Field Edit or Add New Field
  const handleSaveFieldEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRubric) return;

    const effectiveWeight = Number(fieldWeight) > 0 ? Number(fieldWeight) : 1;
    let updatedFields: RubricField[];
    if (editingField) {
      updatedFields = editingRubric.fields.map((f) => {
        if (f.id === editingField.id) {
          return {
            ...f,
            name: fieldName,
            code: fieldCode.toUpperCase(),
            maxScore: Number(fieldMaxScore),
            minScore: Number(fieldMinScore),
            weight: effectiveWeight,
            order: Number(fieldOrder) || f.order,
            description: fieldDescription
          };
        }
        return f;
      });
    } else {
      const newField: RubricField = {
        id: `fld-${editingRubric.id}-${Date.now()}`,
        code: fieldCode.toUpperCase(),
        name: fieldName,
        maxScore: Number(fieldMaxScore),
        minScore: Number(fieldMinScore),
        weight: effectiveWeight,
        order: Number(fieldOrder) || editingRubric.fields.length + 1,
        status: 'Aktif',
        description: fieldDescription,
        criteria: []
      };
      updatedFields = [...editingRubric.fields, newField];
    }

    const res = updateRubricVersion(editingRubric.id, { fields: updatedFields });
    setIsEditFieldOpen(false);
    setEditingRubric(null);
    setEditingField(null);
    setFeedbackMessage({
      type: res.success ? 'success' : 'error',
      text: res.success
        ? editingField
          ? `Bidang "${fieldName}" berhasil diperbarui (Skor: ${fieldMinScore}–${fieldMaxScore}, Bobot: ${effectiveWeight}x).`
          : `Bidang baru "${fieldName}" (${fieldCode.toUpperCase()}) berhasil ditambahkan ke rubrik.`
        : res.message
    });
  };

  // Toggle or Remove Rubric Field (Permanently via RPC Cascade)
  const handleToggleOrRemoveField = async (rubric: RubricVersion, fld: RubricField, mode: 'toggle' | 'remove') => {
    if (mode === 'remove') {
      const res = await deleteRubricField(rubric.id, fld.id);
      setFieldToDelete(null);
      setFeedbackMessage({
        type: res.success ? 'success' : 'error',
        text: res.message
      });
      return;
    }
    const updatedFields = rubric.fields.map((f) =>
      f.id === fld.id
        ? { ...f, status: (f.status === 'Nonaktif' ? 'Aktif' : 'Nonaktif') as 'Aktif' | 'Nonaktif' }
        : f
    );
    const res = updateRubricVersion(rubric.id, { fields: updatedFields });
    setFeedbackMessage({
      type: res.success ? 'success' : 'error',
      text: res.success ? `Status bidang "${fld.name}" berhasil diperbarui.` : res.message
    });
  };

  // Save Competition Rule Config (P0: Pure DB & Dynamic Tie-Break Dropdown)
  const handleSaveRuleConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const tieBreakOrder = ruleTieBreakList.filter(Boolean);
    const effectiveTieBreak = tieBreakOrder.length > 0 ? tieBreakOrder : ['total'];
    const quotaPerStage: Record<string, number> = {
      Penyisihan: Number(ruleQuotaPenyisihan) || 3,
      Final: Number(ruleQuotaFinal) || 3
    };

    const targetBranch = cabangList.find((c) => c.name === ruleBranchName);

    if (editingRule) {
      updateCompetitionRule(editingRule.id, {
        branchId: targetBranch?.id || editingRule.branchId,
        branchName: ruleBranchName,
        rubricVersionId: ruleRubricId,
        tieBreakOrder: effectiveTieBreak,
        quotaPerStage,
        officialSource: ruleOfficialSource,
        isVerifiedOfficial: ruleIsVerified
      });
      setEditingRule(null);
    } else {
      addCompetitionRule({
        branchId: targetBranch?.id,
        branchName: ruleBranchName,
        rubricVersionId: ruleRubricId,
        tieBreakOrder: effectiveTieBreak,
        quotaPerStage,
        officialSource: ruleOfficialSource,
        isVerifiedOfficial: ruleIsVerified,
        status: 'Aktif'
      });
    }

    setIsEditRuleOpen(false);
    setFeedbackMessage({ type: 'success', text: `Aturan kompetisi untuk cabang "${ruleBranchName}" berhasil disimpan.` });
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

  const handleSaveStage = (e: React.FormEvent) => {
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
    const res = editingStageId
      ? updateStage(editingStageId, payload)
      : addStage({ ...payload, qualificationMethod: 'top_n', isFinalized: false });
    if (!res.success) {
      setStageFormError(res.message);
      return;
    }
    setIsAddStageOpen(false);
    setEditingStageId(null);
    setFeedbackMessage({ type: 'success', text: res.message });
  };

  // Save Generic Item (Cabang)
  const handleSaveGeneric = (e: React.FormEvent) => {
    e.preventDefault();
    if (!genericName || !genericCode) return;
    addCabang({
      name: genericName,
      code: genericCode.toUpperCase(),
      status: 'Aktif'
    });
    setGenericName('');
    setGenericCode('');
    setIsAddGenericOpen(false);
    setFeedbackMessage({ type: 'success', text: 'Data master berhasil disimpan.' });
  };

  // Delete Guard handler
  const handleDeleteMasterItem = (type: 'cabang', item: { id: string; name: string }) => {
    const res = deleteCabang(item.id);
    if (!res.success && res.activeCount && res.activeCount > 0) {
      setDeleteWarningItem({
        type,
        id: item.id,
        name: item.name,
        activeCount: res.activeCount,
        message: res.message
      });
    }
  };

  // Deactivate instead of delete
  const handleDeactivateWarningItem = () => {
    if (!deleteWarningItem) return;
    updateCabang(deleteWarningItem.id, { status: 'Nonaktif' });
    setDeleteWarningItem(null);
  };

  // Compute fields available for judge assignment based on selected branch and level
  // Bidang yang bisa ditugaskan: bidang aktif rubrik resmi cabang terpilih (lewat aturan kompetisi cabang).
  const assignmentRubric = useMemo(() => {
    if (!assignBranchName || assignBranchName === 'Semua Cabang') return null;
    const branchObj = cabangList.find((c) => c.name === assignBranchName);
    return getActiveRubricForBranch(assignBranchName, branchObj?.id);
  }, [assignBranchName, cabangList, getActiveRubricForBranch, rubricVersions, competitionRules]);

  const availableFieldsForAssignment = useMemo(() => {
    if (assignmentRubric && assignmentRubric.fields.length > 0) {
      return assignmentRubric.fields.filter((f) => f.status !== 'Nonaktif' && f.status !== 'Arsip');
    }
    const seen = new Set<string>();
    const list: RubricField[] = [];
    rubricVersions.forEach((r) => {
      r.fields.forEach((f) => {
        if (!seen.has(f.name.toLowerCase())) {
          seen.add(f.name.toLowerCase());
          list.push(f);
        }
      });
    });
    return list;
  }, [assignmentRubric, rubricVersions]);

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
  const handleSaveJudgeAssignment = (e: React.FormEvent) => {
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
    if (!assignAllFields && selectedFields.length === 0) {
      setFeedbackMessage({
        type: 'error',
        text: 'Pilih minimal satu bidang penilaian, atau centang "Semua bidang".'
      });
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
    requests.forEach((req) => {
      const res = addJudgeAssignment(req);
      if (res.success) savedCount += 1;
      else failures.push(res.message);
    });

    setIsAssignJudgeOpen(false);
    if (failures.length > 0) {
      setFeedbackMessage({
        type: 'error',
        text: `${savedCount} penugasan tersimpan, ${failures.length} gagal: ${Array.from(new Set(failures)).join(' ')}`
      });
      return;
    }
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

      {/* Navigasi tab */}
      <Tabs
        ariaLabel="Bagian Master Data"
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as MasterTab)}
        items={tabs}
      />

      {/* Tab 1: Kategori Kesalahan & Pemetaan Bidang Rubrik */}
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
            <button
              onClick={() => {
                setEditingCategory(null);
                setCatName('');
                setCatCode('');
                setCatScope('');
                setCatFieldId(availableRubricFields[0]?.id || '');
                setCatDeduction(0.5);
                setIsAddCategoryOpen(true);
              }}
              className={ui.btnSmallPrimary}
            >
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
                <th className="relative px-5 py-2.5 w-24"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {errorCategories.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                    Belum ada kategori kesalahan.
                  </td>
                </tr>
              ) : (
                errorCategories.map((cat, idx) => {
                  const mappedField =
                    availableRubricFields.find((f) => f.id === cat.fieldId) ||
                    availableRubricFields.find((f) => {
                      const fNameCleaned = f.name.toLowerCase().replace(/^bidang\s+/i, '').trim();
                      const cScopeCleaned = (cat.scope || '').toLowerCase().replace(/^bidang\s+/i, '').trim();
                      const cNameCleaned = (cat.name || '').toLowerCase().replace(/^bidang\s+/i, '').trim();
                      return (
                        (cScopeCleaned && (cScopeCleaned.includes(fNameCleaned) || fNameCleaned.includes(cScopeCleaned))) ||
                        (cNameCleaned && (cNameCleaned.includes(fNameCleaned) || fNameCleaned.includes(cNameCleaned)))
                      );
                    });
                  return (
                    <tr key={`${cat.id}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3"><span className={ui.codeChip}>{cat.code}</span></td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{cat.name}</p>
                      {cat.scope && <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{cat.scope}</p>}
                    </td>
                    <td data-label="Bidang" className="px-4 py-3">
                      {mappedField ? (
                        <span className={ui.grayChip}>{mappedField.name}</span>
                      ) : (
                        <StatusPill tone="red">Belum dipetakan</StatusPill>
                      )}
                    </td>
                    <td data-label="Potongan" className="px-4 py-3 text-right tabular-nums font-semibold text-rose-600 whitespace-nowrap">
                      −{cat.defaultDeduction.toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill tone={cat.status === 'Aktif' ? 'green' : 'gray'}>{cat.status}</StatusPill>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => {
                            setEditingCategory(cat);
                            setCatName(cat.name);
                            setCatCode(cat.code);
                            setCatScope(cat.scope);
                            setCatFieldId(cat.fieldId || mappedField?.id || '');
                            setCatDeduction(cat.defaultDeduction);
                            setIsAddCategoryOpen(true);
                          }}
                          className={iconBtn}
                          title="Ubah kategori"
                          aria-label={`Ubah kategori ${cat.name}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => {
                            const res = deleteErrorCategory(cat.id);
                            setFeedbackMessage({
                              type: res.success ? 'success' : 'error',
                              text: res.message
                            });
                          }}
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
              })
              )}
            </tbody>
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
              <p className="text-[13px] text-slate-500 mt-0.5">Rubrik aktif menentukan bidang dan nilai maksimal tiap cabang.</p>
            </div>
            <button
              onClick={() => {
                setNewRubricName('');
                setNewRubricCode('');
                setNewRubricBranch(cabangList[0]?.name || '');
                setNewRubricBranchId(cabangList[0]?.id || '');
                setNewRubricVersion('1.0');
                setNewRubricStartingScore(100);
                setNewRubricOfficialSource('');
                setNewRubricDescription('');
                setIsAddRubricOpen(true);
              }}
              className={ui.btnPrimary}
            >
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
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        onClick={() => {
                          setEditingRubric(rubric);
                          setEditingField(null);
                          setFieldName('');
                          setFieldCode('');
                          setFieldMaxScore(25);
                          setFieldMinScore(0);
                          setFieldWeight(1);
                          setFieldOrder(rubric.fields.length + 1);
                          setFieldDescription('');
                          setIsEditFieldOpen(true);
                        }}
                        className={ui.btnSmall}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah Bidang
                      </button>
                      {!isActive && (
                        <button
                          onClick={() => {
                            const res = activateRubricVersion(rubric.id);
                            setFeedbackMessage({ type: res.success ? 'success' : 'error', text: res.message });
                          }}
                          className={ui.btnSmallPrimary}
                        >
                          Aktifkan
                        </button>
                      )}
                      {rubric.status !== 'Arsip' && (
                        <button
                          onClick={() => archiveRubricVersion(rubric.id)}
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
                                      onClick={() => {
                                        setEditingRubric(rubric);
                                        setEditingField(fld);
                                        setFieldName(fld.name);
                                        setFieldCode(fld.code);
                                        setFieldMaxScore(fld.maxScore);
                                        setFieldMinScore(fld.minScore || 0);
                                        setFieldWeight(fld.weight ?? 1);
                                        setFieldOrder(fld.order || 1);
                                        setFieldDescription(fld.description || '');
                                        setIsEditFieldOpen(true);
                                      }}
                                      className={iconBtn}
                                      title="Ubah bidang"
                                      aria-label={`Ubah bidang ${fld.name}`}
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={() => handleToggleOrRemoveField(rubric, fld, 'toggle')}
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

      {/* Tab 3: Aturan Cabang & Tie-Break Dinamis (P0) */}
      {activeTab === 'aturan_cabang' && (
        <div className={`${ui.card} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Aturan cabang</h3>
              <p className="text-[13px] text-slate-500 mt-0.5">Urutan penentu peringkat bila nilai sama.</p>
            </div>
            <button
              onClick={() => {
                setEditingRule(null);
                setRuleBranchName(cabangList[0]?.name || '');
                const defaultRubric = rubricVersions[0];
                setRuleRubricId(defaultRubric?.id || '');
                const defaultTieBreak = defaultRubric?.fields?.length
                  ? ['total', ...defaultRubric.fields.map((f) => f.name)]
                  : ['total'];
                setRuleTieBreakList(defaultTieBreak);
                setRuleQuotaPenyisihan(3);
                setRuleQuotaFinal(3);
                setRuleOfficialSource('');
                setRuleIsVerified(true);
                setIsEditRuleOpen(true);
              }}
              className={ui.btnSmallPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Aturan Cabang</span>
            </button>
          </div>

          <TableScroll stack>
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5">Cabang</th>
                <th className="px-4 py-2.5">Urutan penentu bila seri</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Kuota lolos</th>
                <th className="px-4 py-2.5">Sumber</th>
                <th className="relative px-5 py-2.5 w-24"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {competitionRules.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-500">
                    Belum ada aturan cabang.
                  </td>
                </tr>
              ) : (
                competitionRules.map((rule, idx) => {
                  const branchStages = stages.filter(
                    (s) =>
                      (rule.branchId && s.branchId === rule.branchId) ||
                      s.branchName === rule.branchName ||
                      s.branchName.toLowerCase().includes(rule.branchName.toLowerCase()) ||
                      rule.branchName.toLowerCase().includes(s.branchName.toLowerCase())
                  );
                  const resolvedQuotas: Record<string, number> = {
                    ...(rule.quotaPerStage || {})
                  };
                  branchStages.forEach((bs) => {
                    resolvedQuotas[bs.name] = bs.qualificationQuota;
                  });

                  return (
                    <tr key={`${rule.id}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-slate-900">{rule.branchName}</td>
                      <td data-label="Urutan penentu bila seri" className="px-4 py-3 text-slate-700">
                        {rule.tieBreakOrder.map((crit) => (crit === 'total' ? 'Nilai total' : crit)).join(' → ')}
                      </td>
                      <td data-label="Kuota lolos" className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        {Object.entries(resolvedQuotas)
                          .map(([stg, q]) => `${stg} ${q}`)
                          .join(' · ')}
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
                            onClick={() => {
                              setEditingRule(rule);
                              setRuleBranchName(rule.branchName);
                              setRuleRubricId(rule.rubricVersionId);
                              setRuleTieBreakList(rule.tieBreakOrder.length > 0 ? rule.tieBreakOrder : ['total']);
                              setRuleQuotaPenyisihan(resolvedQuotas['Penyisihan'] || 3);
                              setRuleQuotaFinal(resolvedQuotas['Final'] || 3);
                              setRuleOfficialSource(rule.officialSource || '');
                              setRuleIsVerified(Boolean(rule.isVerifiedOfficial));
                              setIsEditRuleOpen(true);
                            }}
                            className={iconBtn}
                            title="Ubah aturan"
                            aria-label={`Ubah aturan ${rule.branchName}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => {
                              const res = deleteCompetitionRule(rule.id);
                              setFeedbackMessage({
                                type: res.success ? 'success' : 'error',
                                text: res.message
                              });
                            }}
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
                                    onClick={() => {
                                      const res = deleteStage(stg.id);
                                      setFeedbackMessage({ type: res.success ? 'success' : 'error', text: res.message });
                                    }}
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
            <button onClick={() => setIsAddGenericOpen(true)} className={ui.btnPrimary}>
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
                      <button
                        type="button"
                        onClick={() => updateCabang(item.id, { status: item.status === 'Aktif' ? 'Nonaktif' : 'Aktif' })}
                        className="inline-flex items-center min-h-8 -my-1 px-1 rounded-md hover:bg-slate-100 cursor-pointer"
                        title={item.status === 'Aktif' ? 'Klik untuk menonaktifkan cabang' : 'Klik untuk mengaktifkan cabang'}
                        aria-label={`Status ${item.name}: ${item.status}. Klik untuk mengubah`}
                      >
                        <StatusPill tone={item.status === 'Aktif' ? 'green' : 'gray'}>{item.status}</StatusPill>
                      </button>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end">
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
                <th className="px-4 py-2.5 whitespace-nowrap">Babak</th>
                <th className="px-4 py-2.5">Cabang</th>
                <th className="px-4 py-2.5">Bidang</th>
                <th className="relative px-5 py-2.5 w-16"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {judgeAssignments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-500">
                    Belum ada penugasan hakim.
                  </td>
                </tr>
              ) : (
                judgeAssignments.map((ja, idx) => (
                  <tr key={`${ja.id}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-semibold text-slate-900">{ja.judgeName}</td>
                    <td data-label="Babak" className="px-4 py-3 text-slate-700">{ja.stageName}</td>
                    <td data-label="Cabang" className="px-4 py-3 text-slate-700">{ja.branchName}</td>
                    <td data-label="Bidang" className="px-4 py-3"><span className={ui.grayChip}>{ja.judgeField}</span></td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end">
                        <button
                          onClick={() => removeJudgeAssignment(ja.id)}
                          className={iconBtnDanger}
                          title="Hapus penugasan"
                          aria-label={`Hapus penugasan ${ja.judgeName}`}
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
              className={ui.btnPrimary}
            >
              Simpan Kategori
            </button>
          </>
        }
      >
        <form id="master-category-form" onSubmit={handleSaveCategory} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Kode kategori</label>
              <input
                type="text"
                value={catCode}
                onChange={(e) => setCatCode(e.target.value)}
                required
                placeholder="Mis. MKH"
                className={`${ui.input} font-mono uppercase placeholder:normal-case placeholder:font-sans`}
              />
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

          {/* P0 Relational Mapping: FieldId */}
          <div>
            <label className={`${ui.label} flex items-center gap-1.5`}>
              <span>Bidang rubrik</span>
              <span className="text-rose-500 font-bold">*</span>
            </label>
            <select
              value={catFieldId}
              onChange={(e) => setCatFieldId(e.target.value)}
              required
              className={ui.input}
            >
              <option value="">Pilih bidang</option>
              {availableRubricFields.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.code}) — {f.rubricName}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 mt-1">
              Potongan kategori ini mengurangi nilai bidang yang dipilih.
            </p>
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
        </form>
      </Modal>

      {/* Add New Rubric Version Modal */}
      <Modal
        isOpen={isAddRubricOpen}
        onClose={() => setIsAddRubricOpen(false)}
        title="Buat Rubrik Baru"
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
              className={ui.btnPrimary}
            >
              Simpan Rubrik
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
                onChange={(e) => setNewRubricCode(e.target.value)}
                required
                placeholder="Mis. RUBRIC-TLW-2026"
                className={`${ui.input} font-mono uppercase placeholder:normal-case placeholder:font-sans`}
              />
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
              onChange={(e) => setNewRubricName(e.target.value)}
              required
              placeholder="Mis. Rubrik Resmi Seni Baca Al-Qur'an"
              className={ui.input}
            />
          </div>

          <div>
            <label className={ui.label}>Cabang</label>
            {cabangList.length > 0 ? (
              <select
                value={newRubricBranch}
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Skor awal</label>
              <input
                type="number"
                value={newRubricStartingScore}
                onChange={(e) => setNewRubricStartingScore(Number(e.target.value))}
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
                onChange={(e) => setFieldName(e.target.value)}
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
                  onChange={(e) => setFieldCode(e.target.value)}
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
                onChange={(e) => setRuleBranchName(e.target.value)}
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
              {rubricVersions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.status})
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
                    ...(selectedRubric?.fields?.map((f) => f.name) ||
                      availableRubricFields.map((f) => f.name))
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
                    ...availableRubricFields.map((f) => f.name),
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
            Kuota dan sumber aturan
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 -mt-2">
            <div>
              <label className={ui.label}>Kuota lolos penyisihan</label>
              <input
                type="number"
                min={1}
                value={ruleQuotaPenyisihan}
                onChange={(e) => setRuleQuotaPenyisihan(Number(e.target.value))}
                required
                className={`${ui.input} tabular-nums`}
              />
            </div>
            <div>
              <label className={ui.label}>Kuota juara final</label>
              <input
                type="number"
                min={1}
                value={ruleQuotaFinal}
                onChange={(e) => setRuleQuotaFinal(Number(e.target.value))}
                required
                className={`${ui.input} tabular-nums`}
              />
            </div>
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
        title="Tambah Cabang"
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
              onChange={(e) => setGenericCode(e.target.value)}
              required
              placeholder="Mis. TLW-PI"
              className={`${ui.input} font-mono uppercase placeholder:normal-case placeholder:font-sans`}
            />
          </div>
          <div>
            <label className={ui.label}>Nama</label>
            <input
              type="text"
              value={genericName}
              onChange={(e) => setGenericName(e.target.value)}
              required
              placeholder="Mis. Tilawah Dewasa Putri"
              className={ui.input}
            />
          </div>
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
                Belum ada bidang penilaian. Tambahkan rubrik dan bidangnya dulu di tab Rubrik & Bidang.
              </p>
            )}
          </div>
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
                onClick={() => {
                  const res = deleteRubricVersion(rubricToDelete.id);
                  setRubricToDelete(null);
                  setFeedbackMessage({
                    type: res.success ? 'success' : 'error',
                    text: res.message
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
                onClick={() => {
                  handleToggleOrRemoveField(fieldToDelete.rubric, fieldToDelete.field, 'remove');
                  setFieldToDelete(null);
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
    </div>
  );
};
