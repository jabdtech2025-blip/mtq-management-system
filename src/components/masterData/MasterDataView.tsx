import React, { useState, useMemo } from 'react';
import {
  SlidersHorizontal,
  Layers,
  GraduationCap,
  Trophy,
  Users,
  AlertCircle,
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
  Sparkles,
  Edit3
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { CopyErrorCategoriesModal } from './CopyErrorCategoriesModal';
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

type MasterTab = 'kategori' | 'rubrik' | 'aturan_cabang' | 'babak' | 'cabang' | 'hakim';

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
    deleteCompetitionRule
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
      label: `Kategori & Bobot (${errorCategories.length})`,
      icon: <SlidersHorizontal className="w-3.5 h-3.5" />
    },
    {
      id: 'rubrik',
      label: `Rubrik & Bidang (${rubricVersions.length})`,
      icon: <Layers className="w-3.5 h-3.5" />
    },
    {
      id: 'aturan_cabang',
      label: `Aturan Cabang & Tie-Break (${competitionRules.length})`,
      icon: <Trophy className="w-3.5 h-3.5" />
    },
    {
      id: 'babak',
      label: `Babak Musabaqah (${stages.length})`,
      icon: <BookOpen className="w-3.5 h-3.5" />
    },
    {
      id: 'cabang',
      label: `Cabang / Golongan (${cabangList.length})`,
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
        text: 'Belum ada akun Dewan Hakim yang terdaftar pada tenant ini. Tambahkan akun Hakim terlebih dahulu di menu Manajemen Pengguna.'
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
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
          Master Data & Konfigurasi Kompetisi
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Pengelolaan rubrik dinamis, pemetaan kategori kesalahan, aturan tie-break, babak, dan penugasan dewan hakim.
        </p>
      </div>

      {/* Feedback Banner */}
      {feedbackMessage && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-semibold ${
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
            onClick={() => setFeedbackMessage(null)}
            className="p-1 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 pb-3">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                isActive
                  ? 'bg-emerald-800 text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Kategori Kesalahan & Pemetaan Bidang Rubrik */}
      {activeTab === 'kategori' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Daftar Kategori Kesalahan & Pemetaan Relasional ke Bidang Rubrik
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Setiap kategori wajib terhubung ke bidang rubrik yang valid untuk memastikan potongan nilai terisolasi dan tidak salah potong.
              </p>
            </div>
            <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCopyCategoriesOpen(true)}
              data-testid="open-copy-categories"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-800 text-white hover:bg-emerald-900 cursor-pointer shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Kategori</span>
            </button>
            </div>
          </div>

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-xs">
                <th className="px-5 py-3 w-16">Kode</th>
                <th className="px-5 py-3">Nama Kategori & Cakupan Kesalahan</th>
                <th className="px-4 py-3">Bidang Rubrik Terkait (P0)</th>
                <th className="px-4 py-3 text-right">Bobot Pengurangan</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {errorCategories.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                    <SlidersHorizontal className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    <p className="font-bold text-slate-700 text-sm">Belum Ada Kategori Kesalahan</p>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Database belum memiliki kategori dan bobot kesalahan. Klik "Tambah Kategori" di atas untuk menambahkan item baru ke database.
                    </p>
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
                    <td className="px-5 py-3.5 font-mono font-bold text-slate-900">{cat.code}</td>
                    <td className="px-5 py-3.5">
                      <p className="font-bold text-slate-900">{cat.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{cat.scope}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      {mappedField ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {mappedField.name}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200">
                          ⚠️ Belum Dipetakan
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-extrabold text-rose-600">
                      -{cat.defaultDeduction.toFixed(2)} pts
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                          cat.status === 'Aktif' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {cat.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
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
                          className="p-1.5 text-slate-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          onClick={() => {
                            const res = deleteErrorCategory(cat.id);
                            setFeedbackMessage({
                              type: res.success ? 'success' : 'error',
                              text: res.message
                            });
                          }}
                          className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                          title="Hapus Kategori Kesalahan"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 2: Rubrik & Bidang Penilaian Dinamis (P0) */}
      {activeTab === 'rubrik' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-slate-800">
                Konfigurasi Versi Rubrik Penilaian (Rubric Lifecycle)
              </h2>
              <p className="text-xs text-slate-500">
                Siklus versi rubrik: Draft ➔ Validasi ➔ Aktif ➔ Diarsipkan. Rubrik yang aktif menentukan batas nilai bidang dan scoring engine secara dinamis.
              </p>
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-800 text-white hover:bg-emerald-900 cursor-pointer shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Versi Rubrik Baru</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5">
            {rubricVersions.length === 0 ? (
              <div className="p-12 bg-white rounded-xl border border-slate-200 text-center text-slate-400">
                <Layers className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                <p className="font-bold text-slate-700 text-sm">Belum Ada Versi Rubrik</p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Database belum memiliki versi rubrik penilaian. Klik "Buat Versi Rubrik Baru" untuk menautkan rubrik ke cabang dan golongan musabaqah.
                </p>
              </div>
            ) : (
              rubricVersions.map((rubric, idx) => {
                const activeFieldsList = rubric.fields.filter((f) => f.status !== 'Nonaktif' && f.status !== 'Arsip');
                const totalFieldsMax = activeFieldsList.reduce((acc, f) => acc + f.maxScore, 0);
                const isActive = rubric.status === 'Aktif';

                return (
                  <div
                    key={`${rubric.id}-${idx}`}
                    className={`bg-white rounded-xl border transition-all ${
                      isActive ? 'border-emerald-300 ring-1 ring-emerald-300 shadow-sm' : 'border-slate-200'
                    } p-5 space-y-4`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-extrabold text-sm text-slate-900">{rubric.name}</h3>
                          <span
                            className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${
                              rubric.status === 'Aktif'
                                ? 'bg-emerald-100 text-emerald-800'
                                : rubric.status === 'Draft'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {rubric.status || 'Aktif'}
                          </span>
                          <span className="text-xs font-mono text-slate-500 font-bold">
                            v{rubric.version}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Cabang: <strong className="text-slate-700">{rubric.branchName}</strong>
                          {' '}· Sumber:{' '}
                          <span className="font-mono text-slate-600">{rubric.officialSource || 'Standar LPTQ'}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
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
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-emerald-700 text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tambah Bidang</span>
                        </button>
                        {!isActive && (
                          <button
                            onClick={() => {
                              const res = activateRubricVersion(rubric.id);
                              setFeedbackMessage({
                                type: res.success ? 'success' : 'error',
                                text: res.message
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer shadow-sm"
                          >
                            Aktifkan Versi Ini
                          </button>
                        )}
                        {rubric.status !== 'Arsip' && (
                          <button
                            onClick={() => archiveRubricVersion(rubric.id)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Arsipkan Rubrik"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => setRubricToDelete(rubric)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer inline-flex items-center gap-1"
                          title="Hapus Versi Rubrik"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>

                    {/* Fields list in this Rubric */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                        <span>Komposisi Bidang Penilaian Dinamis ({activeFieldsList.length} Aktif / {rubric.fields.length} Total):</span>
                        <span className="font-mono text-emerald-800">
                          Total Skor Maks Aktif: {totalFieldsMax} / {rubric.startingScore}
                        </span>
                      </div>

                      {rubric.fields.length === 0 ? (
                        <div className="p-6 bg-slate-50 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                          <p className="font-bold text-slate-700">Belum Ada Bidang Penilaian</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Rubrik ini belum memiliki bidang. Klik "+ Tambah Bidang" di atas untuk menambahkan bidang penilaian (misal Tajwid, Fashahah, Lagu, dll).
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-3">
                          {rubric.fields
                            .slice()
                            .sort((a, b) => (a.order || 0) - (b.order || 0))
                            .map((fld, idx) => {
                              const isInactive = fld.status === 'Nonaktif' || fld.status === 'Arsip';
                              return (
                                <div
                                  key={`${fld.id}-${idx}`}
                                  className={`flex-1 min-w-[220px] max-w-full p-3.5 rounded-xl border flex flex-col justify-between ${
                                    isInactive
                                      ? 'bg-slate-100/70 border-slate-200 opacity-60'
                                      : 'bg-slate-50 border-slate-200/80'
                                  }`}
                                >
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="font-mono font-bold text-xs text-slate-500">
                                      #{fld.order} · {fld.code} {fld.weight && fld.weight !== 1 ? `(${fld.weight}x)` : ''}
                                    </span>
                                    <div className="flex items-center gap-1.5">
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
                                        className="text-xs font-bold text-emerald-800 hover:text-emerald-900 cursor-pointer"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        onClick={() => handleToggleOrRemoveField(rubric, fld, 'toggle')}
                                        className="text-xs font-semibold text-slate-500 hover:text-amber-700 cursor-pointer"
                                        title={isInactive ? 'Aktifkan kembali bidang ini' : 'Nonaktifkan bidang ini'}
                                      >
                                        {isInactive ? 'Aktifkan' : 'Nonaktif'}
                                      </button>
                                      <button
                                        onClick={() => setFieldToDelete({ rubric, field: fld })}
                                        className="p-0.5 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                        title="Hapus Bidang Ini"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  <div className="font-extrabold text-sm text-slate-800">{fld.name}</div>
                                  <div className="mt-2 pt-2 border-t border-slate-200 text-xs flex items-center justify-between font-mono">
                                    <span className="text-slate-500">Rentang (Bobot {fld.weight ?? 1}x):</span>
                                    <span className="font-extrabold text-slate-900">
                                      {fld.minScore ?? 0} – {fld.maxScore} pts
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Aturan Cabang & Tie-Break Dinamis (P0) */}
      {activeTab === 'aturan_cabang' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Konfigurasi Aturan Kompetisi, Prioritas Tie-Break & Kuota per Cabang
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Administrator dapat mengatur urutan pemutus nilai seri (tie-break) menggunakan bidang rubrik aktif dari database.
              </p>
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-800 text-white hover:bg-emerald-900 cursor-pointer shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Aturan Cabang</span>
            </button>
          </div>

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-xs">
                <th className="px-5 py-3">Cabang Lomba</th>
                <th className="px-5 py-3">Urutan Prioritas Tie-Break Resmi</th>
                <th className="px-4 py-3 text-center">Kuota Babak</th>
                <th className="px-4 py-3">Sumber Regulasi</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {competitionRules.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-400">
                    <Trophy className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    <p className="font-bold text-slate-700 text-sm">Belum Ada Aturan Cabang & Tie-Break</p>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Database belum memiliki konfigurasi aturan cabang dan prioritas tie-break. Klik "Tambah Aturan Cabang" di atas untuk menambahkan aturan baru.
                    </p>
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
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-slate-900">{rule.branchName}</p>
                        <p className="text-xs font-mono text-slate-500">
                          Rubrik ID: {rule.rubricVersionId}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-1 flex-wrap">
                          {rule.tieBreakOrder.map((crit, cIdx) => (
                            <React.Fragment key={`${crit}-${cIdx}`}>
                              <span className="px-2 py-0.5 bg-slate-100 rounded text-xs font-semibold text-slate-700">
                                {cIdx + 1}. {crit}
                              </span>
                              {cIdx < rule.tieBreakOrder.length - 1 && (
                                <span className="text-slate-400">➔</span>
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center font-mono">
                        {Object.entries(resolvedQuotas).map(([stg, q], sIdx) => (
                          <span key={`${stg}-${sIdx}`} className="inline-block mx-1 px-1.5 py-0.5 bg-emerald-50 text-emerald-800 rounded font-bold text-xs">
                            {stg}: {q}
                          </span>
                        ))}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-slate-700 text-xs">{rule.officialSource || 'Standar'}</p>
                        {rule.isVerifiedOfficial ? (
                          <span className="inline-flex items-center text-xs text-emerald-700 font-bold gap-0.5 mt-0.5">
                            <Check className="w-3 h-3" /> Terverifikasi Resmi
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-xs text-amber-700 font-bold gap-0.5 mt-0.5">
                            ⚠️ Konfigurasi Penyelenggara
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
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
                            className="p-1.5 text-slate-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            onClick={() => {
                              const res = deleteCompetitionRule(rule.id);
                              setFeedbackMessage({
                                type: res.success ? 'success' : 'error',
                                text: res.message
                              });
                            }}
                            className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                            title="Hapus Aturan Cabang"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 4: Babak Musabaqah — tempat utama mengatur babak, dikelompokkan per cabang */}
      {activeTab === 'babak' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Babak Musabaqah per Cabang
              </h3>
              <p className="text-[11px] text-slate-500 mt-1">
                Setiap cabang punya babaknya sendiri. Nama babak boleh sama antar cabang (mis. Penyisihan dan Final).
                Babak selesai hanya lewat pengesahan di Hasil & Kelulusan.
              </p>
            </div>
            <button
              type="button"
              data-testid="add-stage-btn"
              onClick={() => openAddStageModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-800 text-white hover:bg-emerald-900 cursor-pointer shadow-sm shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Babak</span>
            </button>
          </div>

          {stagesByBranch.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="font-semibold text-slate-700 text-xs">Belum ada babak</p>
              <p className="text-xs text-slate-500 mt-1">
                Klik &quot;Tambah Babak&quot; untuk membuat babak Penyisihan dan Final bagi setiap cabang.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {stagesByBranch.map((group) => (
                <div key={group.branchName}>
                  <div className="px-5 py-2.5 bg-slate-50 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">{group.branchName}</span>
                    <button
                      type="button"
                      onClick={() => openAddStageModal(group.branchName)}
                      className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 cursor-pointer"
                    >
                      + Babak untuk cabang ini
                    </button>
                  </div>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="text-slate-500 border-b border-slate-100 font-bold uppercase text-[11px]">
                        <th className="px-5 py-2 w-16 text-center">Urutan</th>
                        <th className="px-4 py-2">Nama Babak</th>
                        <th className="px-4 py-2 text-center">Kuota Lolos</th>
                        <th className="px-4 py-2 text-center">Juara Final</th>
                        <th className="px-4 py-2 text-center">Status</th>
                        <th className="px-5 py-2 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {group.items.map((stg) => {
                        const locked = stg.isFinalized || stg.status === 'Selesai';
                        return (
                          <tr key={stg.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3 text-center font-mono font-bold text-slate-700">{stg.order}</td>
                            <td className="px-4 py-3 font-bold text-slate-900">
                              {stg.name}
                              {(() => {
                                const combined = normalizeCombinedScoring(stg.combinedScoring);
                                if (!combined) return null;
                                const parts = [
                                  ...combined.sources.map((src) => ({
                                    stageName: stages.find((x) => x.id === src.stageId)?.name || 'Babak dihapus',
                                    weight: src.weight
                                  })),
                                  { stageName: stg.name, weight: combined.selfWeight }
                                ];
                                return (
                                  <div className="text-[10px] font-semibold text-emerald-800" data-testid="stage-combined-badge">
                                    Nilai gabungan: {formatCombinedFormula(parts)}
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="px-4 py-3 text-center font-mono">{stg.qualificationQuota}</td>
                            <td className="px-4 py-3 text-center font-mono">{stg.championCount ?? 3}</td>
                            <td className="px-4 py-3 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  locked
                                    ? 'bg-slate-200 text-slate-700'
                                    : stg.status === 'Aktif'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {locked ? 'Disahkan' : stg.status}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={locked}
                                  onClick={() => openEditStageModal(stg)}
                                  title={locked ? 'Babak yang sudah disahkan tidak dapat diubah' : 'Ubah babak'}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 font-semibold text-xs cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Ubah</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={locked}
                                  onClick={() => {
                                    const res = deleteStage(stg.id);
                                    setFeedbackMessage({ type: res.success ? 'success' : 'error', text: res.message });
                                  }}
                                  title={locked ? 'Babak yang sudah disahkan tidak dapat dihapus' : 'Hapus babak ini'}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-700 font-semibold text-xs cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
          {cabangWithoutStages.length > 0 && (
            <div className="px-5 py-3 border-t border-amber-200 bg-amber-50 text-xs text-amber-900">
              Cabang belum punya babak: <strong>{cabangWithoutStages.join(', ')}</strong>. Peserta, soal, dan hakim
              cabang ini belum bisa didaftarkan sampai babaknya dibuat.
            </div>
          )}
        </div>
      )}

      {/* Tab 6: Cabang / Golongan */}
      {activeTab === 'cabang' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
              Cabang dan Golongan Musabaqah
            </h3>
            <button
              onClick={() => setIsAddGenericOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-800 text-white hover:bg-emerald-900 cursor-pointer shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Cabang</span>
            </button>
          </div>

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-semibold uppercase text-xs">
                <th className="px-5 py-3 w-28">Kode</th>
                <th className="px-5 py-3">Nama Cabang / Golongan</th>
                <th className="px-4 py-3 text-center w-32">Status</th>
                <th className="px-5 py-3 text-right w-28">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cabangList.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-12 text-center text-slate-400">
                    <p className="font-semibold text-slate-700 text-xs">Belum Ada Cabang / Golongan</p>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Database belum memiliki cabang atau golongan lomba. Klik &quot;Tambah Cabang&quot; di atas untuk menambahkan cabang baru ke database.
                    </p>
                  </td>
                </tr>
              ) : (
                cabangList.map((item, idx) => (
                  <tr
                    key={`${item.id}-${idx}`}
                    className="hover:bg-slate-50/70 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <span className="font-mono text-xs font-medium px-2 py-0.5 bg-slate-100 rounded text-slate-700">
                        {item.code}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-medium text-slate-800">
                      {item.name}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        onClick={() =>
                          updateCabang(item.id, {
                            status: item.status === 'Aktif' ? 'Nonaktif' : 'Aktif'
                          })
                        }
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-full cursor-pointer transition-colors ${
                          item.status === 'Aktif'
                            ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                            : 'text-slate-500 bg-slate-100 hover:bg-slate-200'
                        }`}
                        title="Klik untuk ubah status"
                      >
                        {item.status}
                      </button>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() => handleDeleteMasterItem('cabang', item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-medium text-xs cursor-pointer transition-colors"
                        title="Hapus Cabang"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 7: Penugasan Hakim */}
      {activeTab === 'hakim' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Penugasan Dewan Hakim per Babak, Cabang & Bidang
            </h3>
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-800 text-white hover:bg-emerald-900 cursor-pointer shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Penugasan Hakim</span>
            </button>
          </div>

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-xs">
                <th className="px-5 py-3">Nama Dewan Hakim</th>
                <th className="px-4 py-3">Babak</th>
                <th className="px-4 py-3">Cabang</th>
                <th className="px-4 py-3">Bidang Penilaian</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {judgeAssignments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-400">
                    <p className="font-bold text-slate-700 text-sm">Belum Ada Penugasan Dewan Hakim</p>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Database belum memiliki daftar penugasan dewan hakim. Klik "Tambah Penugasan Hakim" untuk menugaskan hakim pada babak, cabang, dan bidang penilaian.
                    </p>
                  </td>
                </tr>
              ) : (
                judgeAssignments.map((ja, idx) => (
                  <tr key={`${ja.id}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-bold text-slate-900">{ja.judgeName}</td>
                    <td className="px-4 py-3.5 font-semibold text-slate-800">{ja.stageName}</td>
                    <td className="px-4 py-3.5 text-slate-600">{ja.branchName}</td>
                    <td className="px-4 py-3.5 font-medium text-emerald-800">{ja.judgeField}</td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        onClick={() => removeJudgeAssignment(ja.id)}
                        className="p-1 text-slate-400 hover:text-rose-700 rounded cursor-pointer"
                        title="Hapus Penugasan"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <CopyErrorCategoriesModal
        isOpen={isCopyCategoriesOpen}
        onClose={() => setIsCopyCategoriesOpen(false)}
        onDone={(text) => setFeedbackMessage({ type: 'success', text })}
      />

      {/* Add / Edit Category Modal with Relational Field Selector */}
      {isAddCategoryOpen && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full shadow-lg border border-slate-200 p-6">
            <h3 className="font-extrabold text-base text-slate-900 mb-4">
              {editingCategory ? 'Edit Kategori Kesalahan' : 'Tambah Kategori Kesalahan'}
            </h3>
            <form onSubmit={handleSaveCategory} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Kode Kategori</label>
                  <input
                    type="text"
                    value={catCode}
                    onChange={(e) => setCatCode(e.target.value)}
                    required
                    placeholder="e.g. MKH"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">
                    Bobot Pengurangan (Poin)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.05"
                    max="10"
                    value={catDeduction}
                    onChange={(e) => setCatDeduction(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">Nama Kategori</label>
                <input
                  type="text"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  required
                  placeholder="e.g. Makharijul Huruf"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              {/* P0 Relational Mapping: FieldId */}
              <div>
                <label className="font-bold text-slate-700 block mb-1 flex items-center gap-1.5">
                  <span>Bidang Rubrik Terkait (P0 Relational ID)</span>
                  <span className="text-rose-500 font-bold">*</span>
                </label>
                <select
                  value={catFieldId}
                  onChange={(e) => setCatFieldId(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
                >
                  <option value="">-- Pilih Bidang Rubrik Target --</option>
                  {availableRubricFields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.code}) — {f.rubricName}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 mt-1">
                  Pengurangan kesalahan kategori ini akan dipotongkan secara eksplisit ke bidang rubrik yang dipilih.
                </p>
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">Cakupan Penilaian</label>
                <textarea
                  value={catScope}
                  onChange={(e) => setCatScope(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  placeholder="Rincian kesalahan tajwid, waqf, dll..."
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddCategoryOpen(false)}
                  className="px-4 py-2 border rounded-lg font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-800 text-white rounded-lg font-bold cursor-pointer hover:bg-emerald-900"
                >
                  Simpan Kategori
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add New Rubric Version Modal */}
      {isAddRubricOpen && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-lg w-full shadow-lg border border-slate-200 p-6">
            <h3 className="font-extrabold text-base text-slate-900 mb-4">
              Buat Versi Rubrik Baru (Draft Lifecycle)
            </h3>
            <form onSubmit={handleSaveRubricVersion} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Kode Rubrik</label>
                  <input
                    type="text"
                    value={newRubricCode}
                    onChange={(e) => setNewRubricCode(e.target.value)}
                    required
                    placeholder="e.g. RUBRIC-TLW-2026"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Nomor Versi</label>
                  <input
                    type="text"
                    value={newRubricVersion}
                    onChange={(e) => setNewRubricVersion(e.target.value)}
                    required
                    placeholder="e.g. 1.0"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">Nama Rubrik</label>
                <input
                  type="text"
                  value={newRubricName}
                  onChange={(e) => setNewRubricName(e.target.value)}
                  required
                  placeholder="e.g. Rubrik Resmi Seni Baca Al-Qur'an"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">Cabang / Golongan Lomba</label>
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
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                    value={newRubricBranch}
                    onChange={(e) => setNewRubricBranch(e.target.value)}
                    required
                    placeholder="Ketik cabang (atau tambah di tab Cabang)"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Skor Awal Default</label>
                  <input
                    type="number"
                    value={newRubricStartingScore}
                    onChange={(e) => setNewRubricStartingScore(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Rujukan Dokumen Resmi</label>
                  <input
                    type="text"
                    value={newRubricOfficialSource}
                    onChange={(e) => setNewRubricOfficialSource(e.target.value)}
                    placeholder="e.g. Buku Pedoman LPTQ"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddRubricOpen(false)}
                  className="px-4 py-2 border rounded-lg font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-800 text-white rounded-lg font-bold cursor-pointer hover:bg-emerald-900"
                >
                  Simpan Draft Rubrik
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit / Add Field Modal */}
      {isEditFieldOpen && editingRubric && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-lg border border-slate-200 p-6">
            <h3 className="font-extrabold text-base text-slate-900 mb-4">
              {editingField ? `Edit Batas Nilai Bidang: ${editingField.name}` : `Tambah Bidang ke ${editingRubric.name}`}
            </h3>
            <form onSubmit={handleSaveFieldEdit} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-600 block mb-1">Nama Bidang</label>
                <input
                  type="text"
                  value={fieldName}
                  onChange={(e) => setFieldName(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Kode Bidang</label>
                  <input
                    type="text"
                    value={fieldCode}
                    onChange={(e) => setFieldCode(e.target.value)}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Bobot (Pengali)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="10"
                    value={fieldWeight}
                    onChange={(e) => setFieldWeight(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Urutan Tampil</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={fieldOrder}
                    onChange={(e) => setFieldOrder(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Nilai Minimal</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    value={fieldMinScore}
                    onChange={(e) => setFieldMinScore(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Nilai Maksimal</label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="100"
                    value={fieldMaxScore}
                    onChange={(e) => setFieldMaxScore(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold text-emerald-800"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">Deskripsi & Kriteria</label>
                <textarea
                  value={fieldDescription}
                  onChange={(e) => setFieldDescription(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditFieldOpen(false)}
                  className="px-4 py-2 border rounded-lg font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-800 text-white rounded-lg font-bold cursor-pointer hover:bg-emerald-900"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit / Add Branch Rule Config Modal */}
      {isEditRuleOpen && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-lg w-full shadow-lg border border-slate-200 p-6">
            <h3 className="font-extrabold text-base text-slate-900 mb-4">
              {editingRule ? `Edit Aturan Cabang: ${editingRule.branchName}` : 'Tambah Aturan Kompetisi Cabang'}
            </h3>
            <form onSubmit={handleSaveRuleConfig} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-600 block mb-1">Nama Cabang</label>
                {cabangList.length > 0 ? (
                  <select
                    value={ruleBranchName}
                    onChange={(e) => setRuleBranchName(e.target.value)}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                    placeholder="e.g. Tilawah Dewasa Putra"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                )}
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">Keterkaitan Versi Rubrik</label>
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
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- Pilih Versi Rubrik Database --</option>
                  {rubricVersions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.code}) · Status: {r.status}
                    </option>
                  ))}
                </select>
              </div>

              {/* Dynamic Tie-Break Dropdown Builder */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-bold text-slate-600">
                    Urutan Prioritas Tie-Break (Mengacu Bidang Database)
                  </label>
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
                    className="text-xs font-bold text-emerald-800 hover:text-emerald-950 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Tambah Prioritas</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-44 overflow-y-auto p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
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
                      <div key={`tb-${idx}`} className="flex items-center gap-2">
                        <span className="w-6 text-center font-mono font-bold text-slate-500 text-xs">
                          #{idx + 1}
                        </span>
                        <select
                          value={selectedCrit}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRuleTieBreakList((prev) =>
                              prev.map((item, i) => (i === idx ? val : item))
                            );
                          }}
                          className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold text-slate-800"
                        >
                          {fieldOptions.map((opt) => (
                            <option
                              key={opt}
                              value={opt}
                              disabled={ruleTieBreakList.includes(opt) && opt !== selectedCrit}
                            >
                              {opt === 'total' ? 'Skor Total (total)' : `Bidang: ${opt}`}
                            </option>
                          ))}
                        </select>
                        {ruleTieBreakList.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setRuleTieBreakList((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                            title="Hapus kriteria ini"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ));
                  })()}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Pilihan mengacu langsung pada bidang penilaian aktif pada versi rubrik di database.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Kuota Lolos Babak Penyisihan</label>
                  <input
                    type="number"
                    min={1}
                    value={ruleQuotaPenyisihan}
                    onChange={(e) => setRuleQuotaPenyisihan(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Kuota Juara Babak Final</label>
                  <input
                    type="number"
                    min={1}
                    value={ruleQuotaFinal}
                    onChange={(e) => setRuleQuotaFinal(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">Sumber Regulasi Resmi</label>
                <input
                  type="text"
                  value={ruleOfficialSource}
                  onChange={(e) => setRuleOfficialSource(e.target.value)}
                  placeholder="e.g. Buku Pedoman Musabaqah LPTQ"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="ruleVerifiedCheck"
                  checked={ruleIsVerified}
                  onChange={(e) => setRuleIsVerified(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-800"
                />
                <label htmlFor="ruleVerifiedCheck" className="text-xs font-semibold text-slate-700">
                  Tandai sebagai Regulasi Resmi Terverifikasi LPTQ
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditRuleOpen(false)}
                  className="px-4 py-2 border rounded-lg font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-800 text-white rounded-lg font-bold cursor-pointer hover:bg-emerald-900"
                >
                  Simpan Aturan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Stage Modal */}
      {isAddStageOpen && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full shadow-lg border border-slate-200 p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="font-extrabold text-base text-slate-900 mb-4">
              {editingStageId ? 'Ubah Babak' : 'Tambah Babak Baru'}
            </h3>
            <form onSubmit={handleSaveStage} className="space-y-4 text-xs" data-testid="stage-form">
              <div>
                <label className="font-bold text-slate-600 block mb-1">Cabang Lomba</label>
                <select
                  value={stageBranch}
                  onChange={(e) => {
                    setStageBranch(e.target.value);
                    if (!editingStageId) setStageOrder(nextStageOrderForBranch(e.target.value));
                  }}
                  data-testid="stage-branch-select"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                <label className="font-bold text-slate-600 block mb-1">Nama Babak</label>
                <input
                  type="text"
                  list="stage-name-suggestions"
                  value={stageName}
                  onChange={(e) => setStageName(e.target.value)}
                  required
                  maxLength={60}
                  placeholder="Penyisihan / Semifinal / Final"
                  data-testid="stage-name-input"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                <datalist id="stage-name-suggestions">
                  <option value="Penyisihan" />
                  <option value="Semifinal" />
                  <option value="Final" />
                </datalist>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Urutan</label>
                  <input
                    type="number"
                    min={1}
                    value={stageOrder}
                    onChange={(e) => setStageOrder(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Kuota Lolos</label>
                  <input
                    type="number"
                    min={1}
                    value={stageQuota}
                    onChange={(e) => setStageQuota(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Juara Final</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={stageChampionCount}
                    onChange={(e) => setStageChampionCount(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Status</label>
                <select
                  value={stageStatus}
                  onChange={(e) => setStageStatus(e.target.value === 'Aktif' ? 'Aktif' : 'Menunggu')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Menunggu">Menunggu (belum dimulai)</option>
                  <option value="Aktif">Aktif (sedang berjalan)</option>
                </select>
              </div>
              {combinedEligibleStages.length > 0 && (
                <div
                  className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 space-y-2"
                  data-testid="combined-scoring-section"
                >
                  <div className="font-bold text-slate-700">Nilai Juara Gabungan</div>
                  <p className="text-[11px] text-slate-500">
                    Centang babak sebelumnya yang nilainya ikut dihitung, lalu isi bobotnya. Nilai babak sebelumnya
                    diambil dari hasil resmi yang sudah disahkan. Biarkan tanpa centang untuk memakai nilai babak ini saja.
                  </p>
                  {combinedEligibleStages.map((st) => {
                    const entry = stageCombinedSources[st.id] || { checked: false, weight: '1' };
                    return (
                      <div key={st.id} className="flex items-center gap-2">
                        <label className="flex flex-1 items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={entry.checked}
                            data-testid={`combined-source-${st.name}`}
                            onChange={(e) =>
                              setStageCombinedSources((prev) => ({
                                ...prev,
                                [st.id]: { weight: entry.weight || '1', checked: e.target.checked }
                              }))
                            }
                          />
                          <span className="font-semibold text-slate-700">{st.name}</span>
                          {!st.isFinalized && <span className="text-[10px] text-amber-700">(belum disahkan)</span>}
                        </label>
                        <span className="text-slate-500">Bobot</span>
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
                          className="w-16 px-2 py-1 border border-slate-300 rounded-lg font-mono text-center disabled:bg-slate-100"
                        />
                      </div>
                    );
                  })}
                  <div className="flex items-center gap-2">
                    <label className="flex flex-1 items-center gap-2">
                      <input type="checkbox" checked disabled />
                      <span className="font-semibold text-slate-700">{stageName.trim() || 'Babak ini'} (babak ini)</span>
                    </label>
                    <span className="text-slate-500">Bobot</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={stageSelfWeight}
                      disabled={checkedCombinedSources.length === 0}
                      data-testid="combined-weight-self"
                      onChange={(e) => setStageSelfWeight(e.target.value)}
                      className="w-16 px-2 py-1 border border-slate-300 rounded-lg font-mono text-center disabled:bg-slate-100"
                    />
                  </div>
                  {combinedFormulaPreview ? (
                    <p className="text-[11px] font-semibold text-emerald-900" data-testid="combined-formula">
                      Nilai Gabungan = {combinedFormulaPreview}. Peringkat dan juara memakai nilai ini; bila sama,
                      nilai babak ini yang lebih tinggi didahulukan.
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500">Saat ini memakai nilai babak ini saja.</p>
                  )}
                </div>
              )}
              <p className="text-[11px] text-slate-500">
                Urutan dihitung per cabang: Penyisihan = 1, Final = 2. Kuota lolos dipakai saat pengesahan babak;
                jumlah juara dipakai di babak terakhir. Setelah ada lembar penilaian, nama, cabang, dan urutan
                terkunci. Kuota dan jumlah juara terkunci setelah babak disahkan.
              </p>
              {stageFormError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold" role="alert">
                  {stageFormError}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddStageOpen(false)}
                  className="px-4 py-2 border rounded-lg font-semibold"
                >
                  Batal
                </button>
                <button type="submit" data-testid="save-stage-btn" className="px-4 py-2 bg-emerald-800 text-white rounded-lg font-bold">
                  Simpan Babak
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Generic (Cabang) Modal */}
      {isAddGenericOpen && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-lg border border-slate-200 p-6">
            <h3 className="font-extrabold text-base text-slate-900 mb-4">
              Tambah Cabang
            </h3>
            <form onSubmit={handleSaveGeneric} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-600 block mb-1">Kode</label>
                <input
                  type="text"
                  value={genericCode}
                  onChange={(e) => setGenericCode(e.target.value)}
                  required
                  placeholder="e.g. TLW-PI"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Nama</label>
                <input
                  type="text"
                  value={genericName}
                  onChange={(e) => setGenericName(e.target.value)}
                  required
                  placeholder="e.g. Tilawah Dewasa Putri"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddGenericOpen(false)}
                  className="px-4 py-2 border rounded-lg font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-800 text-white rounded-lg font-bold"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Judge Modal */}
      {isAssignJudgeOpen && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full shadow-lg border border-slate-200 p-6">
            <h3 className="font-extrabold text-base text-slate-900 mb-4">Penugasan Dewan Hakim</h3>
            <form onSubmit={handleSaveJudgeAssignment} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-600 block mb-1">Pilih Dewan Hakim</label>
                <select
                  value={selectedJudgeId}
                  onChange={(e) => setSelectedJudgeId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Babak</label>
                  <select
                    value={assignStageName}
                    onChange={(e) => setAssignStageName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                  <label className="font-bold text-slate-600 block mb-1">Cabang Lomba</label>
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
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                <label className="font-bold text-slate-600 block mb-1">Bidang Penilaian</label>
                <p className="text-[11px] text-slate-500 mb-2">
                  {assignmentRubric
                    ? `Bidang dari rubrik "${assignmentRubric.name}". Centang satu atau beberapa bidang yang dipegang hakim ini.`
                    : 'Pilih cabang untuk melihat bidang rubrik resminya. Centang satu atau beberapa bidang.'}
                </p>
                <label className="flex items-center gap-2 px-3 py-2 mb-2 border border-slate-200 rounded-lg bg-slate-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assignAllFields}
                    onChange={(e) => {
                      setAssignAllFields(e.target.checked);
                      if (e.target.checked) setAssignFieldIds([]);
                    }}
                  />
                  <span className="font-semibold text-slate-800">Semua bidang</span>
                  <span className="text-slate-500">(hakim menilai seluruh bidang rubrik)</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {availableFieldsForAssignment.map((fld) => {
                    const alreadyHeld = existingAssignmentsForSelection.some(
                      (ja) => (ja.rubricFieldId || ja.judgeFieldId) === fld.id || ja.judgeField === fld.name
                    );
                    const checked = assignFieldIds.includes(fld.id);
                    return (
                      <label
                        key={fld.id}
                        className={`flex items-center gap-2 px-3 py-2 border rounded-lg ${
                          assignAllFields || alreadyHeld
                            ? 'opacity-50 cursor-not-allowed border-slate-200'
                            : checked
                              ? 'border-emerald-600 bg-emerald-50 cursor-pointer'
                              : 'border-slate-300 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={assignAllFields || alreadyHeld}
                          checked={checked || alreadyHeld}
                          onChange={(e) =>
                            setAssignFieldIds((prev) =>
                              e.target.checked ? [...prev, fld.id] : prev.filter((id) => id !== fld.id)
                            )
                          }
                        />
                        <span className="font-semibold text-slate-800">{fld.name}</span>
                        {alreadyHeld && <span className="text-[10px] text-slate-500">sudah</span>}
                      </label>
                    );
                  })}
                </div>
                {availableFieldsForAssignment.length === 0 && (
                  <p className="text-xs text-amber-700 mt-1">
                    Belum ada bidang penilaian di database. Tambahkan versi rubrik dan bidang terlebih dahulu pada tab Rubrik & Bidang.
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsAssignJudgeOpen(false)}
                  className="px-4 py-2 border rounded-lg font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-800 text-white rounded-lg font-bold"
                >
                  Simpan Penugasan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Guard Warning Modal with Deactivate Option */}
      {deleteWarningItem && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full shadow-lg border border-slate-200 p-6">
            <div className="flex items-center gap-3 text-amber-600 mb-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5 text-amber-700" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  Data Tidak Dapat Dihapus Permanen
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  Cabang: {deleteWarningItem.name}
                </p>
              </div>
            </div>

            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 mb-5 text-xs text-slate-700 leading-relaxed">
              <p>
                Item ini terhubung aktif dengan <strong className="text-amber-900 font-bold">{deleteWarningItem.activeCount} data musabaqah</strong> (peserta, babak kompetisi, atau paket soal).
              </p>
              <p className="mt-1.5 text-slate-600">
                Menghapusnya secara permanen akan merusak referensi data nilai yang sudah berjalan. Anda disarankan untuk <strong>menonaktifkannya</strong> agar tidak muncul di pilihan baru tanpa menghapus data terkait.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteWarningItem(null)}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-50 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeactivateWarningItem}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold shadow-sm cursor-pointer"
              >
                Nonaktifkan Saja
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rubric Delete Confirmation Modal */}
      {rubricToDelete && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full shadow-lg border border-slate-200 p-6">
            <div className="flex items-center gap-3 text-rose-600 mb-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5 text-rose-700" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  Konfirmasi Hapus Versi Rubrik
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {rubricToDelete.name} (v{rubricToDelete.version})
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed mb-5">
              Apakah Anda yakin ingin menghapus versi rubrik <strong>"{rubricToDelete.name}"</strong> secara permanen? Tindakan ini tidak dapat dibatalkan.
            </p>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRubricToDelete(null)}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-50 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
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
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold shadow-sm cursor-pointer"
              >
                Ya, Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rubric Field Delete Confirmation Modal */}
      {fieldToDelete && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full shadow-lg border border-slate-200 p-6">
            <div className="flex items-center gap-3 text-rose-600 mb-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5 text-rose-700" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  Konfirmasi Hapus Bidang Rubrik
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {fieldToDelete.field.name} ({fieldToDelete.field.code}) · {fieldToDelete.rubric.name}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed mb-5">
              Apakah Anda yakin ingin menghapus bidang penilaian <strong>"{fieldToDelete.field.name}"</strong> dari versi rubrik ini? Kategori kesalahan terkait bidang ini akan dilepaskan pemetaannya.
            </p>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setFieldToDelete(null)}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-50 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  handleToggleOrRemoveField(fieldToDelete.rubric, fieldToDelete.field, 'remove');
                  setFieldToDelete(null);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold shadow-sm cursor-pointer"
              >
                Ya, Hapus Bidang
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
