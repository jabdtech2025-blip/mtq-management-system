import React, { useState, useMemo, useRef, useEffect } from 'react';
import { TableScroll } from '../ui/TableScroll';
import { groupLabelOf, registrationTitleOf } from '../../utils/groupLabel';
import { resolveStageForBranch } from '../../services/stageResolver';
import {
  Plus,
  Search,
  Eye,
  X,
  UserPlus,
  Edit3,
  Users,
  AlertTriangle,
  Trash2,
  CheckCircle2,
  Download,
  Upload,
  FileSpreadsheet,
  Filter,
  ArrowUpDown,
  UserCheck,
  ChevronDown,
  Info
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { Kafilah, Participant } from '../../types/mtq';
import { ageFromBirthDate, formatBirthDate, validateBirthDate } from '../../utils/birthDate';
import { applyStageLotteryNumbers, stageLotteryHistory } from '../../utils/participantSort';
import { AppModal } from '../common/AppModal';
import { ConfirmDialog, PageHeader, Tabs } from '../ui';
import { ui } from '../ui/formStyles';
import { StatusPill } from '../ui/StatusPill';
import { stageNamesForBranch } from '../../utils/stageOptions';
import { enrichMaqra, maqraFullLabel, maqraPageLabel } from '../../utils/maqraLabel';
import {
  downloadParticipantExcelTemplate,
  exportParticipantsExcel,
  summarizeParticipantImport,
  downloadKafilahExcelTemplate,
  parseWorkbookToRows,
  validateParticipantImportRows,
  validateKafilahImportRows,
  downloadImportErrorReport,
  ImportValidationResult,
  ValidatedParticipantRow,
  ParsedKafilahImportRow,
  PARTICIPANT_IMPORT_HEADERS,
  KAFILAH_IMPORT_HEADERS
} from '../../utils/excelHelper';

/** Warna label status peserta (DESIGN.md §2.1). */
const participantStatusTone = (status?: string): 'green' | 'amber' | 'red' | 'gray' =>
  status === 'Lolos' || status === 'Final' ? 'green' : status === 'Gugur' ? 'red' : status === 'Berlangsung' ? 'amber' : 'gray';

export const KafilahPesertaView: React.FC = () => {
  const {
    currentTenant,
    currentUser,
    kafilahs,
    participants,
    stageParticipations,
    cabangList,
    stages,
    addKafilah,
    updateKafilah,
    deleteKafilah,
    addParticipant,
    updateParticipant,
    deleteParticipant,
    verifyParticipant,
    importParticipantsBatch,
    importKafilahsBatch,
    getParticipantStageQuestions,
    questions: bankQuestions
  } = useMtq();

  const groupLabel = groupLabelOf(currentTenant);

  // Nomor undian melekat pada BABAK (stage_participations): yang tampil adalah nomor undian babak
  // peserta saat ini. Babak yang belum diundi tampil "Belum diundi".
  const stageLotteryById = useMemo(() => {
    const map = new Map<string, string>();
    applyStageLotteryNumbers(participants, stageParticipations).forEach((p) => map.set(p.id, p.lotteryNumber));
    return map;
  }, [participants, stageParticipations]);

  /** Nomor undian babak peserta saat ini (kosong = belum diundi). */
  const lotteryOf = (p: Participant): { number: string; stageName?: string } => ({
    number: (stageLotteryById.get(p.id) || '').trim(),
    stageName: p.stageName
  });
  const canVerifyParticipants = currentUser?.role === 'admin' || currentUser?.role === 'superadmin';

  // Dual View Mode: 'peserta' (Per Peserta - 1st option) | 'grup' (Per Grup / Kafilah - 2nd option)
  const [viewMode, setViewMode] = useState<'peserta' | 'grup'>('peserta');

  // Shared Search & Feedback
  const [searchQuery, setSearchQuery] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Per Peserta Filters & Sorting
  const [filterKafilahId, setFilterKafilahId] = useState<string>('ALL');
  const [filterBranch, setFilterBranch] = useState<string>('ALL');
  // Tampilan Grup: filter cabang (grup yang punya peserta di cabang tersebut)
  const [filterGroupBranch, setFilterGroupBranch] = useState<string>('ALL');
  const [filterStage, setFilterStage] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterVerification, setFilterVerification] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'adminSeq' | 'lottery' | 'name' | 'kafilah'>('adminSeq');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 15;

  // Pilihan babak mengikuti cabang terpilih; satu nama babak tampil sekali (sama dengan Bank Soal).
  const filterStageOptions = useMemo(
    () =>
      stageNamesForBranch(
        stages.filter((s) => !s.tenantId || s.tenantId === currentTenant?.id),
        filterBranch
      ),
    [stages, filterBranch, currentTenant?.id]
  );
  useEffect(() => {
    if (filterStage !== 'ALL' && !filterStageOptions.includes(filterStage)) setFilterStage('ALL');
  }, [filterStageOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  // Modal states
  const [selectedKafilah, setSelectedKafilah] = useState<Kafilah | null>(null);
  const [detailParticipant, setDetailParticipant] = useState<Participant | null>(null);
  const [isAddKafilahOpen, setIsAddKafilahOpen] = useState(false);
  const [isAddParticipantOpen, setIsAddParticipantOpen] = useState(false);
  const [rejectModalPart, setRejectModalPart] = useState<Participant | null>(null);
  const [rejectNote, setRejectNote] = useState<string>('');
  const [rejectError, setRejectError] = useState<string>('');
  const [deletingKafilah, setDeletingKafilah] = useState<Kafilah | null>(null);
  const [deletingParticipant, setDeletingParticipant] = useState<Participant | null>(null);

  // Excel Import Modal state
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importValidation, setImportValidation] = useState<ImportValidationResult<ValidatedParticipantRow> | null>(null);
  const [importFileName, setImportFileName] = useState<string>('');
  const [isImporting, setIsImporting] = useState(false);
  // Impor Grup / Kafilah
  const [isKafilahImportOpen, setIsKafilahImportOpen] = useState(false);
  const [kafilahImportValidation, setKafilahImportValidation] =
    useState<ImportValidationResult<ParsedKafilahImportRow> | null>(null);
  const [kafilahImportFileName, setKafilahImportFileName] = useState('');
  const [isImportingKafilah, setIsImportingKafilah] = useState(false);
  const [isImportDropdownOpen, setIsImportDropdownOpen] = useState(false);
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

  // Active Master Data lists (exclude Nonaktif for new entries)
  const activeCabangList = useMemo(
    () => cabangList.filter((c) => c.status === 'Aktif'),
    [cabangList]
  );
  const activeStages = useMemo(
    () => stages.filter((s) => s.status === 'Aktif' || s.status === 'Menunggu'),
    [stages]
  );
  const activeKafilahs = useMemo(
    () => kafilahs.filter((k) => k.status === 'Aktif'),
    [kafilahs]
  );

  // Edit states for Grup
  const [editingKafilah, setEditingKafilah] = useState<Kafilah | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editRegion, setEditRegion] = useState('');
  const [editContact, setEditContact] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editStatus, setEditStatus] = useState<'Aktif' | 'Nonaktif'>('Aktif');

  // Form states for new grup
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newRegion, setNewRegion] = useState('Jawa Barat - Wilayah I');
  const [newContact, setNewContact] = useState('');
  const [newPhone, setNewPhone] = useState('');

  // Complete 15-field form states for Add / Edit Participant
  const [editingParticipant, setEditingParticipant] = useState<Participant | null>(null);
  const [partAdminSeq, setPartAdminSeq] = useState<string>('');
  const [partIdCode, setPartIdCode] = useState<string>('');
  const [partName, setPartName] = useState<string>('');
  const [partFatherName, setPartFatherName] = useState<string>('');
  const [partBirthDate, setPartBirthDate] = useState<string>('');
  const [partGender, setPartGender] = useState<'Putra' | 'Putri'>('Putra');
  const [partOriginCity, setPartOriginCity] = useState<string>('');
  const [partOriginRegion, setPartOriginRegion] = useState<string>('');
  const [partOriginInstitution, setPartOriginInstitution] = useState<string>('');
  const [partKafilahId, setPartKafilahId] = useState<string>('');
  const [partBranchName, setPartBranchName] = useState<string>('');
  const [partStageName, setPartStageName] = useState<string>('');
  const [partStatus, setPartStatus] = useState<'Menunggu' | 'Berlangsung' | 'Lolos' | 'Gugur' | 'Final'>('Menunggu');
  const [partFormError, setPartFormError] = useState<string>('');
  // Babak yang tersedia di formulir: milik cabang terpilih atau babak umum, diurutkan, tanpa nama kembar
  const stagesForSelectedBranch = useMemo(() => {
    const names = activeStages
      .filter(
        (s) =>
          !partBranchName ||
          s.branchName === partBranchName ||
          !s.branchName ||
          s.branchName === 'Semua Cabang'
      )
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((s) => s.name);
    return Array.from(new Set(names));
  }, [activeStages, partBranchName]);

  // Jumlah peserta per grup pada cabang terpilih (hanya dihitung bila filter cabang aktif)
  const groupBranchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (filterGroupBranch === 'ALL') return counts;
    participants.forEach((p) => {
      if (p.branchName !== filterGroupBranch) return;
      counts.set(p.kafilahId, (counts.get(p.kafilahId) || 0) + 1);
    });
    return counts;
  }, [participants, filterGroupBranch]);

  const filteredKafilahs = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return kafilahs.filter(
      (k) =>
        (filterGroupBranch === 'ALL' || (groupBranchCounts.get(k.id) || 0) > 0) &&
        (k.name.toLowerCase().includes(q) ||
          k.code.toLowerCase().includes(q) ||
          k.region.toLowerCase().includes(q))
    );
  }, [kafilahs, searchQuery, filterGroupBranch, groupBranchCounts]);

  const filteredParticipants = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return participants
      .filter((p) => {
        if (filterKafilahId !== 'ALL' && p.kafilahId !== filterKafilahId) return false;
        if (filterBranch !== 'ALL' && p.branchName !== filterBranch) return false;
        if (filterStage !== 'ALL' && p.stageName !== filterStage) return false;
        if (filterStatus !== 'ALL' && p.status !== filterStatus) return false;
        const verStatus = p.verificationStatus || 'Diverifikasi';
        if (filterVerification !== 'ALL' && verStatus !== filterVerification) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.participantId.toLowerCase().includes(q) ||
          (p.adminSequenceNumber || '').toLowerCase().includes(q) ||
          (p.fatherName || '').toLowerCase().includes(q) ||
          (p.originCity || '').toLowerCase().includes(q) ||
          (p.originRegion || '').toLowerCase().includes(q) ||
          (p.originInstitution || '').toLowerCase().includes(q) ||
          p.kafilahName.toLowerCase().includes(q) ||
          p.branchName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'adminSeq') {
          return (a.adminSequenceNumber || a.participantId).localeCompare(
            b.adminSequenceNumber || b.participantId,
            undefined,
            { numeric: true }
          );
        }
        if (sortBy === 'lottery') {
          return lotteryOf(a).number.localeCompare(lotteryOf(b).number, undefined, { numeric: true });
        }
        if (sortBy === 'kafilah') {
          return a.kafilahName.localeCompare(b.kafilahName);
        }
        return a.name.localeCompare(b.name);
      });
  }, [participants, searchQuery, filterKafilahId, filterBranch, filterStage, filterStatus, filterVerification, sortBy, stageLotteryById]);

  const totalPages = Math.max(1, Math.ceil(filteredParticipants.length / pageSize));
  const paginatedParticipants = useMemo(() => {
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * pageSize;
    return filteredParticipants.slice(start, start + pageSize);
  }, [filteredParticipants, currentPage, totalPages]);

  const openAddParticipantModal = (preselectedKafilah?: Kafilah) => {
    const defaultKafilah = preselectedKafilah || selectedKafilah || activeKafilahs[0] || kafilahs[0];
    const defaultCabang = activeCabangList[0]?.name || cabangList[0]?.name || '';
    const defaultStage = activeStages[0]?.name || stages[0]?.name || 'Penyisihan';
    const nextSeq = String(participants.length + 1).padStart(3, '0');

    setEditingParticipant(null);
    setPartAdminSeq(`ADM-${nextSeq}`);
    setPartIdCode(`PST-${nextSeq}`);
    setPartName('');
    setPartFatherName('');
    setPartBirthDate('');
    setPartGender(defaultCabang.toLowerCase().includes('putri') ? 'Putri' : 'Putra');
    setPartOriginCity(defaultKafilah?.name.replace(/^Kafilah\s+/i, '') || '');
    setPartOriginRegion(defaultKafilah?.region || 'Jawa Barat');
    setPartOriginInstitution('');
    setPartKafilahId(defaultKafilah?.id || '');
    setPartBranchName(defaultCabang);
    setPartStageName(defaultStage);
    setPartStatus('Menunggu');
    setPartFormError('');
    setIsAddParticipantOpen(true);
  };

  const handleOpenEditParticipant = (p: Participant) => {
    setEditingParticipant(p);
    setPartAdminSeq(p.adminSequenceNumber || '');
    setPartIdCode(p.participantId);
    setPartName(p.name);
    setPartFatherName(p.fatherName || '');
    setPartBirthDate(p.birthDate || '');
    setPartGender(p.gender);
    setPartOriginCity(p.originCity || '');
    setPartOriginRegion(p.originRegion || '');
    setPartOriginInstitution(p.originInstitution || '');
    setPartKafilahId(p.kafilahId);
    setPartBranchName(p.branchName);
    setPartStageName(p.stageName || 'Penyisihan');
    setPartStatus(p.status);
    setPartFormError('');
    setIsAddParticipantOpen(false);
  };

  const handleSubmitParticipantForm = (e: React.FormEvent) => {
    e.preventDefault();
    setPartFormError('');

    const targetKafilah = kafilahs.find((k) => k.id === partKafilahId);
    if (!targetKafilah) {
      setPartFormError('Pilih Kafilah peserta terlebih dahulu.');
      return;
    }
    if (!partName.trim()) {
      setPartFormError('Nama lengkap peserta wajib diisi.');
      return;
    }
    const birthDateError = validateBirthDate(partBirthDate);
    if (birthDateError) {
      setPartFormError(birthDateError);
      return;
    }

    const matchedBranch = cabangList.find((c) => c.name === partBranchName);
    // Babak dicari per cabang: nama babak yang sama ada di setiap cabang.
    const matchedStage = resolveStageForBranch(stages, {
      tenantId: currentTenant.id,
      stageName: partStageName,
      branchId: matchedBranch?.id,
      branchName: partBranchName
    });

    if (editingParticipant) {
      const updRes = updateParticipant(editingParticipant.id, {
        adminSequenceNumber: partAdminSeq.trim(),
        participantId: partIdCode.trim(),
        name: partName.trim(),
        fatherName: partFatherName.trim(),
        birthDate: partBirthDate,
        gender: partGender,
        originCity: partOriginCity.trim(),
        originRegion: partOriginRegion.trim(),
        originInstitution: partOriginInstitution.trim(),
        kafilahId: targetKafilah.id,
        kafilahName: targetKafilah.name,
        branchId: matchedBranch?.id,
        branchName: partBranchName,
        stageId: matchedStage?.id,
        stageName: partStageName,
        status: partStatus
      });
      if (!updRes.success) {
        setPartFormError(updRes.message);
        return;
      }
      setEditingParticipant(null);
      setFeedbackMessage({
        type: 'success',
        text: updRes.message
      });
      return;
    }

    const res = addParticipant({
      adminSequenceNumber: partAdminSeq.trim() || `ADM-${String(participants.length + 1).padStart(3, '0')}`,
      participantId: partIdCode.trim() || `PST-${String(participants.length + 1).padStart(3, '0')}`,
      // Nomor undian melekat pada babak: diberikan lewat undian / atur manual di Bank Soal & Maqra
      lotteryNumber: '',
      name: partName.trim(),
      fatherName: partFatherName.trim(),
      birthDate: partBirthDate || undefined,
      gender: partGender,
      originCity: partOriginCity.trim(),
      originRegion: partOriginRegion.trim(),
      originInstitution: partOriginInstitution.trim(),
      kafilahId: targetKafilah.id,
      kafilahName: targetKafilah.name,
      branchId: matchedBranch?.id,
      branchName: partBranchName || activeCabangList[0]?.name || '',
      stageId: matchedStage?.id,
      stageName: partStageName || activeStages[0]?.name || 'Penyisihan',
      questionId: '',
      assignedMaqra: 'Belum Ditetapkan',
      pageNumber: 1,
      assignedQuestions: [],
      status: 'Menunggu'
    });

    if (!res.success) {
      setPartFormError(res.message);
      return;
    }

    setIsAddParticipantOpen(false);
    setFeedbackMessage({
      type: 'success',
      text: res.message
    });
  };

  const handleOpenEditKafilah = (k: Kafilah) => {
    setEditingKafilah(k);
    setEditCode(k.code);
    setEditName(k.name);
    setEditRegion(k.region);
    setEditContact(k.contactPerson);
    setEditPhone(k.contactPhone);
    setEditStatus(k.status);
  };

  const handleSaveEditKafilah = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingKafilah || !editName) return;
    updateKafilah(editingKafilah.id, {
      code: editCode.toUpperCase(),
      name: editName,
      region: editRegion,
      contactPerson: editContact,
      contactPhone: editPhone,
      status: editStatus
    });
    if (selectedKafilah && selectedKafilah.id === editingKafilah.id) {
      setSelectedKafilah({
        ...selectedKafilah,
        code: editCode.toUpperCase(),
        name: editName,
        region: editRegion,
        contactPerson: editContact,
        contactPhone: editPhone,
        status: editStatus
      });
    }
    setEditingKafilah(null);
    setFeedbackMessage({ type: 'success', text: `Kafilah "${editName}" berhasil diperbarui.` });
  };

  const handleSaveKafilah = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode || !newName) return;
    addKafilah({
      code: newCode.toUpperCase(),
      name: newName,
      region: newRegion,
      participantCount: 0,
      contactPerson: newContact || 'Penanggung Jawab',
      contactPhone: newPhone || '0812-0000-0000',
      status: 'Aktif'
    });
    setNewCode('');
    setNewName('');
    setNewContact('');
    setNewPhone('');
    setIsAddKafilahOpen(false);
    setFeedbackMessage({ type: 'success', text: `Kafilah "${newName}" berhasil ditambahkan.` });
  };

  const [isExporting, setIsExporting] = useState(false);
  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const count = await exportParticipantsExcel({
        participants: filteredParticipants,
        kafilahs,
        lotteryOf: (p) => lotteryOf(p).number,
        ageOf: (p) => ageFromBirthDate(p.birthDate),
        formatDate: formatBirthDate,
        groupLabel,
        filename: `Peserta_${(currentTenant?.code || 'MTQ').replace(/[^A-Za-z0-9_-]/g, '')}_${stamp}.xlsx`
      });
      setFeedbackMessage({
        type: 'success',
        text: `${count} peserta diekspor ke Excel (sesuai filter). Lengkapi datanya lalu impor kembali untuk memperbarui peserta.`
      });
    } catch (err) {
      setFeedbackMessage({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengekspor Excel.' });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const rows = await parseWorkbookToRows(buffer, PARTICIPANT_IMPORT_HEADERS);
      if (rows.length === 0) {
        setImportValidation(null);
        setFeedbackMessage({ type: 'error', text: 'Berkas tidak berisi baris data peserta.' });
        return;
      }
      const validation = validateParticipantImportRows(rows, {
        kafilahs,
        cabangList,
        stages,
        existingParticipants: participants,
        tenantId: currentTenant.id
      });
      setImportValidation(validation);
    } catch (err) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file Excel.'
      });
    }
  };

  const handleCommitExcelImport = async () => {
    if (!importValidation || importValidation.validRows.length === 0) return;
    setIsImporting(true);
    try {
      const res = await importParticipantsBatch(importValidation.validRows);
      const errDetail = res.errors.length > 0 ? ` (${res.errors.slice(0, 2).join('; ')})` : '';
      setFeedbackMessage({
        type: res.succeeded > 0 && res.failed === 0 ? 'success' : 'error',
        text: `Impor peserta: ${res.created} ditambahkan, ${res.updated} diperbarui, ${res.unchanged} tanpa perubahan.${res.failed > 0 ? ` Gagal: ${res.failed}${errDetail}` : ''}`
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

  const handleKafilahExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setKafilahImportFileName(file.name);
    try {
      const rows = await parseWorkbookToRows(await file.arrayBuffer(), KAFILAH_IMPORT_HEADERS);
      if (rows.length === 0) {
        setKafilahImportValidation(null);
        setFeedbackMessage({ type: 'error', text: 'Berkas tidak berisi baris data kafilah.' });
        return;
      }
      setKafilahImportValidation(validateKafilahImportRows(rows, { existingKafilahs: kafilahs }));
    } catch (err) {
      setKafilahImportValidation(null);
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file Excel kafilah.'
      });
    }
  };

  const handleCommitKafilahImport = async () => {
    if (!kafilahImportValidation || kafilahImportValidation.validRows.length === 0) return;
    setIsImportingKafilah(true);
    try {
      const res = await importKafilahsBatch(kafilahImportValidation.validRows);
      const errDetail = res.errors.length > 0 ? ` (${res.errors.slice(0, 2).join('; ')})` : '';
      setFeedbackMessage({
        type: res.failed === 0 ? 'success' : 'error',
        text: `Impor kafilah: ${res.created} ditambahkan, ${res.updated} diperbarui.${res.failed > 0 ? ` Gagal: ${res.failed}${errDetail}` : ''}`
      });
      if (res.failed === 0) {
        setIsKafilahImportOpen(false);
        setKafilahImportValidation(null);
        setKafilahImportFileName('');
        setViewMode('grup');
      }
    } finally {
      setIsImportingKafilah(false);
    }
  };

  const kafilahParticipants = selectedKafilah
    ? participants.filter((p) => p.kafilahId === selectedKafilah.id)
    : [];

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* 1. Top Header: Page Title on Left + Import & Tambah Buttons on Right */}
      <PageHeader
        title={registrationTitleOf(currentTenant)}
        description={`Data ${groupLabel.toLowerCase()} dan peserta, verifikasi berkas, impor dan ekspor Excel.`}
        actions={
          <>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={isExporting}
            data-testid="export-participants-btn"
            title="Ekspor peserta sesuai filter ke Excel. File ini bisa dilengkapi lalu diimpor kembali untuk memperbarui data."
            className={ui.btnSecondary}
          >
            <Download className="w-4 h-4" />
            <span>{isExporting ? 'Mengekspor…' : 'Ekspor Excel'}</span>
          </button>
          {/* Unified Single Import Button with Dropdown */}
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
              <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-md shadow-lg border border-slate-200 py-1.5 z-40">
                <button
                  type="button"
                  data-testid="open-participant-import-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    setImportValidation(null);
                    setImportFileName('');
                    setIsImportModalOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Import Peserta (.xlsx)</span>
                </button>
                <button
                  type="button"
                  data-testid="open-kafilah-import-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    setKafilahImportValidation(null);
                    setKafilahImportFileName('');
                    setIsKafilahImportOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Import Kafilah (.xlsx)</span>
                </button>
                <button
                  type="button"
                  data-testid="download-participant-template-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    downloadParticipantExcelTemplate({ kafilahs, cabangList, stages });
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>Template Peserta</span>
                </button>
                <button
                  type="button"
                  data-testid="download-kafilah-template-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    downloadKafilahExcelTemplate({ groupLabel });
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>Template Kafilah</span>
                </button>
              </div>
            )}
          </div>

          {/* Tambah Peserta / Tambah Kafilah Button */}
          {viewMode === 'peserta' ? (
            <button
              type="button"
              onClick={() => openAddParticipantModal()}
              data-testid="add-participant-global-btn"
              className={ui.btnPrimary}
            >
              <UserPlus className="w-4 h-4" />
              <span>Tambah Peserta</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsAddKafilahOpen(true)}
              data-testid="add-kafilah-btn"
              className={ui.btnPrimary}
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Kafilah</span>
            </button>
          )}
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

      {/* 2. Switch Tab above Filter Bar: 1st = Tampilan Per Peserta, 2nd = Tampilan Kafilah */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200">
        <Tabs
          variant="underline"
          className="border-b-0"
          ariaLabel="Tab Tampilan"
          activeTab={viewMode}
          onChange={(id) => setViewMode(id as 'peserta' | 'grup')}
          items={[
            { id: 'peserta', label: 'Peserta', testId: 'view-mode-peserta-btn' },
            { id: 'grup', label: groupLabel, testId: 'view-mode-grup-btn' }
          ]}
        />

        <span className="pb-2.5 text-xs text-slate-500">
          {viewMode === 'peserta'
            ? `${filteredParticipants.length} dari ${participants.length} peserta`
            : `${filteredKafilahs.length} kafilah`}
        </span>
      </div>

      {/* 3. Dedicated Filter & Search Bar */}
      <div>
        {viewMode === 'peserta' ? (
          (() => {
            const advancedFilterCount =
              (filterKafilahId !== 'ALL' ? 1 : 0) +
              (filterVerification !== 'ALL' ? 1 : 0) +
              (sortBy !== 'adminSeq' ? 1 : 0);
            const hasAnyFilter =
              Boolean(searchQuery.trim()) ||
              filterBranch !== 'ALL' ||
              filterStage !== 'ALL' ||
              advancedFilterCount > 0;
            const isAdvancedExpanded = showAdvancedFilters || advancedFilterCount > 0;

            return (
              <div className="space-y-3">
                {/* Baris 1 (Utama): Pencarian, Cabang, Babak, dan Toggle Filter Lanjutan */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-[2] min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setCurrentPage(1);
                      }}
                      aria-label="Cari nama, ID, nama ayah, atau instansi"
                      placeholder="Cari nama, ID, nama ayah, atau instansi"
                      className={`${ui.input} pl-9 pr-3`}
                    />
                  </div>

                  <select
                    value={filterBranch}
                    onChange={(e) => {
                      setFilterBranch(e.target.value);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter Cabang"
                    className={`${ui.control} flex-1 sm:flex-none min-w-[160px] cursor-pointer`}
                  >
                    <option value="ALL">Semua Cabang</option>
                    {cabangList.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={filterStage}
                    onChange={(e) => {
                      setFilterStage(e.target.value);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter Babak"
                    className={`${ui.control} flex-1 sm:flex-none min-w-[140px] cursor-pointer`}
                  >
                    <option value="ALL">Semua Babak</option>
                    {filterStageOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setShowAdvancedFilters((prev) => !prev)}
                    aria-expanded={isAdvancedExpanded}
                    className={`inline-flex items-center gap-1.5 h-10 px-3 rounded-md border text-[13px] font-semibold transition-colors cursor-pointer shrink-0 ${
                      isAdvancedExpanded || advancedFilterCount > 0
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <Filter className="w-4 h-4" />
                    <span>Filter lain</span>
                    {advancedFilterCount > 0 && (
                      <span className="h-5 min-w-5 px-1.5 inline-flex items-center justify-center rounded-full bg-emerald-800 text-white text-[11px] font-semibold">
                        {advancedFilterCount}
                      </span>
                    )}
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        isAdvancedExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {hasAnyFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setFilterKafilahId('ALL');
                        setFilterBranch('ALL');
                        setFilterStage('ALL');
                        setFilterVerification('ALL');
                        setSortBy('adminSeq');
                        setCurrentPage(1);
                      }}
                      className="text-[13px] font-semibold text-slate-500 hover:text-slate-800 px-2.5 h-10 cursor-pointer transition-colors"
                    >
                      Reset
                    </button>
                  )}
                </div>

                {/* Baris 2 (Lanjutan): Kafilah, Verifikasi Berkas, dan Urutan */}
                {isAdvancedExpanded && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <select
                      value={filterKafilahId}
                      onChange={(e) => {
                        setFilterKafilahId(e.target.value);
                        setCurrentPage(1);
                      }}
                      aria-label="Filter Kafilah"
                      className={`${ui.input} cursor-pointer`}
                    >
                      <option value="ALL">Semua Kafilah</option>
                      {kafilahs.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={filterVerification}
                      onChange={(e) => {
                        setFilterVerification(e.target.value);
                        setCurrentPage(1);
                      }}
                      data-testid="filter-verification-status"
                      aria-label="Filter Status Verifikasi"
                      className={`${ui.input} cursor-pointer`}
                    >
                      <option value="ALL">Semua Verifikasi</option>
                      <option value="Diajukan">Diajukan</option>
                      <option value="Diverifikasi">Diverifikasi</option>
                      <option value="Ditolak">Ditolak</option>
                    </select>

                    <select
                      value={sortBy}
                      onChange={(e) =>
                        setSortBy(e.target.value as 'adminSeq' | 'lottery' | 'name' | 'kafilah')
                      }
                      aria-label="Urutkan Peserta"
                      className={`${ui.input} cursor-pointer`}
                    >
                      <option value="adminSeq">Urut: No Urut</option>
                      <option value="lottery">Urut: No Undian</option>
                      <option value="name">Urut: Nama Peserta</option>
                      <option value="kafilah">Urut: Kafilah</option>
                    </select>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          /* Tampilan Grup: Search Bar & Filter Cabang */
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-[2] min-w-[220px]">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Cari kode, nama, atau wilayah"
                placeholder="Cari kode, nama, atau wilayah"
                className={`${ui.input} pl-9 pr-4`}
              />
            </div>
            <select aria-label="Filter cabang"
              value={filterGroupBranch}
              onChange={(e) => setFilterGroupBranch(e.target.value)}
              data-testid="filter-group-branch"
              className={`${ui.control} flex-1 sm:flex-none min-w-[200px] cursor-pointer`}
            >
              <option value="ALL">Semua Cabang</option>
              {cabangList.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            {(searchQuery.trim() || filterGroupBranch !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFilterGroupBranch('ALL');
                }}
                className="text-[13px] font-semibold text-slate-500 hover:text-slate-800 px-2.5 h-10 cursor-pointer transition-colors"
              >
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      {/* MODE 1: Main Kafilah Table */}
      {viewMode === 'grup' && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
          {/* Ponsel: kartu per kafilah */}
          <div className="md:hidden divide-y divide-slate-100" data-testid="kafilah-mobile-cards">
            {filteredKafilahs.length === 0 && (
              <p className="py-10 px-5 text-center text-slate-500 text-[13px]">
                {filterGroupBranch === 'ALL'
                  ? `Tidak ada ${groupLabel.toLowerCase()} yang sesuai pencarian.`
                  : `Belum ada ${groupLabel.toLowerCase()} dengan peserta di cabang ${filterGroupBranch}.`}
              </p>
            )}
            {filteredKafilahs.map((k, idx) => (
              <div key={`m-${k.id}-${idx}`} className="p-4 space-y-2.5 text-[13px]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className={ui.codeChip}>{k.code}</span>
                    <p className="font-semibold text-sm text-slate-900 mt-1.5">{k.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {[k.region, k.contactPerson, k.contactPhone].filter(Boolean).join(' · ') || '—'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusPill tone={k.status === 'Aktif' ? 'green' : 'gray'}>{k.status}</StatusPill>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {filterGroupBranch === 'ALL' ? k.participantCount : groupBranchCounts.get(k.id) || 0} peserta
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setSelectedKafilah(k)} className={`${ui.btnSmall} !h-10`}>
                    Detail
                  </button>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => handleOpenEditKafilah(k)} className={`${ui.iconBtn} !w-10 !h-10`} title={`Edit data ${groupLabel.toLowerCase()}`} aria-label={`Edit data ${groupLabel.toLowerCase()}`}>
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => setDeletingKafilah(k)} className={`${ui.iconBtnDanger} !w-10 !h-10`} title={`Hapus ${groupLabel.toLowerCase()} ini`} aria-label={`Hapus ${groupLabel.toLowerCase()} ini`}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <TableScroll className="hidden md:block">
            <table className="w-full text-left border-collapse min-w-[760px] text-[13px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-[0.05em]">
                <tr>
                  <th className="py-2.5 px-5 whitespace-nowrap">Kode</th>
                  <th className="py-2.5 px-4">Kafilah</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Peserta</th>
                  <th className="py-2.5 px-4">Penanggung jawab</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="relative py-2.5 px-5"><span className="sr-only">Aksi</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredKafilahs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 px-5 text-center text-slate-500">
                      {filterGroupBranch === 'ALL'
                        ? 'Tidak ada kafilah yang sesuai pencarian.'
                        : `Belum ada kafilah dengan peserta di cabang ${filterGroupBranch}.`}
                    </td>
                  </tr>
                )}
                {filteredKafilahs.map((k, idx) => (
                  <tr key={`${k.id}-${idx}`} className="hover:bg-slate-50/50 transition-colors">
                    <td className="py-3 px-5">
                      <span className={ui.codeChip}>{k.code}</span>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{k.name}</p>
                      {k.region && <p className="text-xs text-slate-500 mt-0.5">{k.region}</p>}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-800 tabular-nums">
                      {filterGroupBranch === 'ALL' ? k.participantCount : groupBranchCounts.get(k.id) || 0}
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-slate-800">{k.contactPerson || '—'}</p>
                      {k.contactPhone && <p className="text-xs text-slate-500">{k.contactPhone}</p>}
                    </td>
                    <td className="py-3 px-4">
                      <StatusPill tone={k.status === 'Aktif' ? 'green' : 'gray'}>
                        {k.status}
                      </StatusPill>
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedKafilah(k)}
                          className={ui.btnSmall}
                          title="Lihat daftar peserta kafilah ini"
                        >
                          <span>Detail</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditKafilah(k)}
                          className={ui.iconBtn}
                          title="Edit data kafilah" aria-label="Edit data kafilah">
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingKafilah(k)}
                          className={ui.iconBtnDanger}
                          title="Hapus kafilah ini" aria-label="Hapus kafilah ini">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}

      {/* MODE 2: Main Per Peserta Table + Mobile Cards */}
      {viewMode === 'peserta' && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
          {/* Mobile Card Layout (md:hidden) */}
          <div className="md:hidden divide-y divide-slate-100">
            {paginatedParticipants.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500">
                Tidak ada data peserta yang sesuai dengan filter pencarian.
              </div>
            ) : (
              paginatedParticipants.map((p, idx) => {
                const verStatus = p.verificationStatus || 'Diverifikasi';
                return (
                  <div key={`mob-${p.id}-${idx}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className={`${ui.lotteryNo} text-[15px]`}>{lotteryOf(p).number || '—'}</span>
                          <span className="font-semibold text-slate-900 text-sm">{p.name}</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {p.participantId} · {p.branchName} ·{' '}
                          {lotteryOf(p).number ? `Undian #${lotteryOf(p).number}` : 'Belum diundi'}
                        </p>
                      </div>
                      <StatusPill tone={verStatus === 'Diverifikasi' ? 'green' : verStatus === 'Ditolak' ? 'red' : 'amber'}>
                        {verStatus}
                      </StatusPill>
                    </div>

                    <div className="text-xs text-slate-600 grid grid-cols-2 gap-1.5 bg-slate-50 p-2.5 rounded-lg">
                      <div>
                        <span className="text-xs text-slate-500 block">{groupLabel}</span>
                        <span className="font-semibold text-slate-800">{p.kafilahName}</span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Instansi / Asal</span>
                        <span className="font-medium text-slate-800">
                          {p.originInstitution || p.originCity || '-'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDetailParticipant(p)}
                        className={`${ui.btnSmall} !h-10`}
                      >
                        <span>Detail</span>
                      </button>

                      {canVerifyParticipants && (
                        <div className="flex items-center gap-1.5">
                          {verStatus !== 'Diverifikasi' && (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await verifyParticipant(p.id, 'Diverifikasi');
                                setFeedbackMessage({
                                  type: res.success ? 'success' : 'error',
                                  text: res.message
                                });
                              }}
                              className={`${ui.btnSmallPrimary} !h-10`}
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Verifikasi</span>
                            </button>
                          )}
                          {verStatus !== 'Ditolak' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectModalPart(p);
                                setRejectNote(p.verificationNote || '');
                                setRejectError('');
                              }}
                              className={`${ui.btnSmallDanger} !h-10`}
                            >
                              <span>Tolak</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table (hidden md:block) */}
          <TableScroll className="hidden md:block">
            <table className="w-full text-left border-collapse min-w-[680px] text-[13px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-[0.05em]">
                <tr>
                  <th className="py-2.5 px-4 w-20 whitespace-nowrap">No.</th>
                  <th className="py-2.5 px-4">
                    Peserta<span className="xl:hidden"> · {groupLabel}</span>
                  </th>
                  <th className="hidden xl:table-cell py-2.5 px-4">{groupLabel}</th>
                  <th className="py-2.5 px-4">Cabang · Babak</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Verifikasi</th>
                  <th className="relative py-2.5 px-4"><span className="sr-only">Aksi</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {paginatedParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      Tidak ada data peserta yang sesuai dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  paginatedParticipants.map((p, idx) => {
                    const verStatus = p.verificationStatus || 'Diverifikasi';
                    return (
                      <tr key={`${p.id}-${idx}`} className="hover:bg-slate-50/50 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap">
                          {lotteryOf(p).number ? (
                            <span className={`${ui.lotteryNo} text-[15px]`} data-testid="participant-lottery">
                              {lotteryOf(p).number}
                            </span>
                          ) : (
                            <span className="text-slate-300" title="Belum diundi">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{p.name}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {[p.participantId, p.originInstitution].filter(Boolean).join(' · ')}
                          </div>
                          {p.kafilahName && <div className="xl:hidden text-xs text-slate-600 mt-0.5">{p.kafilahName}</div>}
                        </td>
                        <td className="hidden xl:table-cell py-3 px-4 text-slate-800">{p.kafilahName}</td>
                        <td className="py-3 px-4">
                          <p className="text-slate-800">{p.branchName}</p>
                          <p className="text-xs text-slate-500 mt-0.5">{p.stageName}</p>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusPill
                            tone={
                              verStatus === 'Diverifikasi'
                                ? 'green'
                                : verStatus === 'Ditolak'
                                ? 'red'
                                : 'amber'
                            }
                            title={p.verificationNote || undefined}
                          >
                            {verStatus}
                          </StatusPill>
                          {p.verificationNote && (
                            <div className="text-xs text-slate-500 max-w-[160px] truncate mt-1">
                              {p.verificationNote}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailParticipant(p)}
                              className={ui.btnSmall}
                              title="Lihat detail lengkap peserta"
                            >
                              <span>Detail</span>
                            </button>
                            {canVerifyParticipants && verStatus !== 'Diverifikasi' && (
                              <button
                                type="button"
                                data-testid={`verify-approve-${p.id}`}
                                onClick={async () => {
                                  const res = await verifyParticipant(p.id, 'Diverifikasi');
                                  setFeedbackMessage({
                                    type: res.success ? 'success' : 'error',
                                    text: res.message
                                  });
                                }}
                                className={ui.btnSmallPrimary}
                                title="Setujui verifikasi berkas peserta"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Verifikasi</span>
                              </button>
                            )}
                            {canVerifyParticipants && verStatus !== 'Ditolak' && (
                              <button
                                type="button"
                                data-testid={`verify-reject-${p.id}`}
                                onClick={() => {
                                  setRejectModalPart(p);
                                  setRejectNote(p.verificationNote || '');
                                  setRejectError('');
                                }}
                                className={ui.btnSmallDanger}
                                title="Tolak berkas peserta dengan catatan" aria-label="Tolak berkas peserta dengan catatan">
                                Tolak
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </TableScroll>

          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
              <span className="text-slate-500">
                Halaman {currentPage} dari {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className={ui.btnSmall}
                >
                  Sebelumnya
                </button>
                <button
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className={ui.btnSmall}
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Detail Kafilah & Anggota Peserta */}
      {selectedKafilah && (
        <AppModal
          isOpen={Boolean(selectedKafilah)}
          onClose={() => setSelectedKafilah(null)}
          title={`Kafilah ${selectedKafilah.name}`}
          subtitle={[
            selectedKafilah.region,
            selectedKafilah.contactPerson
              ? `PJ: ${selectedKafilah.contactPerson}${selectedKafilah.contactPhone ? ` (${selectedKafilah.contactPhone})` : ''}`
              : ''
          ]
            .filter(Boolean)
            .join(' · ')}
          size="lg"
          footer={
            <>
              <button type="button" onClick={() => handleOpenEditKafilah(selectedKafilah)} className={ui.btnSecondary}>
                <Edit3 className="w-4 h-4" />
                <span>Edit Kafilah</span>
              </button>
              <button type="button" onClick={() => openAddParticipantModal(selectedKafilah)} className={ui.btnPrimary}>
                <UserPlus className="w-4 h-4" />
                <span>Tambah Peserta</span>
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <div className={ui.sectionLabel}>Peserta terdaftar · {kafilahParticipants.length}</div>

            {kafilahParticipants.length > 0 ? (
              <>
                {/* Desktop: tabel */}
                <div className="hidden md:block border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-[13px]">
                    <thead className={ui.thead}>
                      <tr>
                        <th className="py-2.5 px-4 w-24">Undian</th>
                        <th className="py-2.5 px-4">Peserta</th>
                        <th className="py-2.5 px-4">Cabang · Babak</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {kafilahParticipants.map((p, idx) => {
                        const no = lotteryOf(p).number;
                        return (
                          <tr key={`${p.id}-${idx}`} className="hover:bg-slate-50/50">
                            <td className="py-3 px-4">
                              {no ? (
                                <span className={ui.lotteryNo}>#{no}</span>
                              ) : (
                                <span className="text-xs text-slate-500">Belum diundi</span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">{p.name}</div>
                              <div className="text-xs text-slate-500">
                                <span className="font-mono">{p.participantId}</span>
                                {p.originInstitution ? ` · ${p.originInstitution}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="text-slate-900">{p.branchName}</div>
                              <div className="text-xs text-slate-500">{p.stageName}</div>
                            </td>
                            <td className="py-3 px-4">
                              <StatusPill tone={participantStatusTone(p.status)}>{p.status}</StatusPill>
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setDetailParticipant(p)}
                                className={ui.iconBtn}
                                title="Lihat detail peserta"
                                aria-label={`Lihat detail ${p.name}`}
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditParticipant(p)}
                                className={ui.iconBtn}
                                title="Edit peserta"
                                aria-label={`Edit ${p.name}`}
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingParticipant(p)}
                                className={ui.iconBtnDanger}
                                title="Hapus peserta"
                                aria-label={`Hapus ${p.name}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {/* HP: daftar kartu */}
                <div className="md:hidden border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {kafilahParticipants.map((p, idx) => {
                    const no = lotteryOf(p).number;
                    return (
                      <div key={`${p.id}-m-${idx}`} className="flex items-start gap-3 px-4 py-3">
                        <span className={`${ui.lotteryNo} text-sm w-9 shrink-0`}>{no ? `#${no}` : '–'}</span>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold text-slate-900">{p.name}</div>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{p.participantId}</span> · {p.branchName} · {p.stageName}
                          </div>
                          <StatusPill tone={participantStatusTone(p.status)} className="mt-2">
                            {p.status}
                          </StatusPill>
                        </div>
                        <div className="flex shrink-0">
                          <button
                            type="button"
                            onClick={() => setDetailParticipant(p)}
                            className={ui.iconBtn}
                            aria-label={`Lihat detail ${p.name}`}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditParticipant(p)}
                            className={ui.iconBtn}
                            aria-label={`Edit ${p.name}`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="text-[13px] text-slate-500 py-6 text-center">Belum ada peserta terdaftar untuk kafilah ini.</p>
            )}
          </div>
        </AppModal>
      )}

      {/* Modal Detail Peserta: data dikelompokkan (Identitas, Asal, Undian per babak, Maqra) */}
      {detailParticipant && (() => {
        const dp = detailParticipant;
        const lottery = lotteryOf(dp).number;
        const history = stageLotteryHistory(dp.id, stageParticipations, stages);
        const maqras = getParticipantStageQuestions(dp.id, dp.stageName);
        const age = dp.birthDate ? ageFromBirthDate(dp.birthDate) : undefined;
        const verifTone = dp.verificationStatus === 'Diverifikasi' ? 'green' : dp.verificationStatus === 'Ditolak' ? 'red' : 'amber';
        const statusTone =
          dp.status === 'Lolos' || dp.status === 'Final' ? 'green' : dp.status === 'Gugur' ? 'red' : dp.status === 'Berlangsung' ? 'amber' : 'gray';
        const rows = (items: [string, React.ReactNode, string?][]) => (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            {items.map(([k, v, testId]) => (
              <div key={k} className="flex items-baseline justify-between gap-3 py-2.5 border-b border-slate-100 text-[13px]">
                <dt className="text-slate-500 shrink-0">{k}</dt>
                <dd className="font-semibold text-slate-900 text-right min-w-0 break-words" data-testid={testId}>
                  {v || <span className="text-slate-300 font-normal">—</span>}
                </dd>
              </div>
            ))}
          </dl>
        );
        return (
          <AppModal
            isOpen
            onClose={() => setDetailParticipant(null)}
            icon={
              <div className="w-[52px] h-[52px] rounded-md bg-emerald-800 text-white flex flex-col items-center justify-center leading-none">
                <span className="text-[8.5px] font-semibold tracking-[0.06em] opacity-75 mb-1">UNDIAN</span>
                <span className="font-bold text-[17px]">{lottery || '–'}</span>
              </div>
            }
            title={dp.name}
            subtitle={
              <div>
                <div className="truncate">{[dp.participantId, dp.kafilahName, dp.branchName].filter(Boolean).join(' · ')}</div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {dp.verificationStatus && <StatusPill tone={verifTone}>{dp.verificationStatus}</StatusPill>}
                  <StatusPill tone="blue">{dp.stageName}</StatusPill>
                  <StatusPill tone={statusTone}>{dp.status}</StatusPill>
                </div>
              </div>
            }
            size="md"
            footer={
              <>
                <button type="button" onClick={() => setDetailParticipant(null)} className={ui.btnSecondary}>
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDetailParticipant(null);
                    handleOpenEditParticipant(dp);
                  }}
                  className={ui.btnPrimary}
                >
                  <Edit3 className="w-4 h-4" />
                  Edit data
                </button>
              </>
            }
          >
            <div className="space-y-5">
              <section>
                <h4 className={`${ui.sectionLabel} mb-1`}>Identitas</h4>
                {rows([
                  ['Nama ayah', dp.fatherName],
                  ['Jenis kelamin', dp.gender],
                  ['Tanggal lahir', dp.birthDate ? `${formatBirthDate(dp.birthDate)}${age !== undefined ? ` · ${age} tahun` : ''}` : '', 'detail-birth-date'],
                  ['No. urut administrasi', dp.adminSequenceNumber],
                  ['ID peserta', <span className="font-mono">{dp.participantId}</span>]
                ])}
              </section>
              <section>
                <h4 className={`${ui.sectionLabel} mb-1`}>Asal</h4>
                {rows([
                  ['Lembaga', dp.originInstitution],
                  ['Kota / kabupaten', dp.originCity],
                  ['Provinsi / daerah', dp.originRegion],
                  [groupLabel, dp.kafilahName]
                ])}
              </section>
              <section>
                <h4 className={`${ui.sectionLabel} mb-2`}>Nomor undian per babak</h4>
                <div className="flex flex-wrap gap-2" data-testid="detail-lottery-history">
                  {(history.length > 0 ? history : [{ stageName: dp.stageName, number: lottery }]).map((h, i) => (
                    <div key={`${h.stageName}-${i}`} className="rounded-md border border-slate-200 px-3 py-2 min-w-[96px]">
                      <div className="text-xs text-slate-500">{h.stageName}</div>
                      {h.number ? (
                        <div className="font-bold text-base text-emerald-800 mt-0.5">#{h.number}</div>
                      ) : (
                        <div className="text-[13px] font-semibold text-slate-500 mt-0.5">Belum diundi</div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h4 className={`${ui.sectionLabel} mb-2`}>Maqra babak {dp.stageName}</h4>
                {maqras.length === 0 ? (
                  <p className="text-[13px] text-slate-500 rounded-lg border border-dashed border-slate-200 px-4 py-3">
                    {dp.assignedMaqra || 'Belum ditetapkan.'}
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {maqras.map((raw, i) => {
                      const q = enrichMaqra(raw, bankQuestions);
                      return (
                        <div key={`${q.questionId}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-3 text-[13px]">
                          {q.code && <span className={ui.codeChip}>{q.code}</span>}
                          <b className="font-semibold text-slate-900">{maqraFullLabel(q)}</b>
                          {maqraPageLabel(q) && <span className="ml-auto text-slate-500 whitespace-nowrap">{maqraPageLabel(q)}</span>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </AppModal>
        );
      })()}

      {/* Modal Tambah / Edit Peserta: dua bagian (Identitas, Pendaftaran lomba) */}
      {(isAddParticipantOpen || editingParticipant) && (
        <AppModal
          isOpen={Boolean(isAddParticipantOpen || editingParticipant)}
          onClose={() => {
            setIsAddParticipantOpen(false);
            setEditingParticipant(null);
          }}
          title={editingParticipant ? 'Edit Data Peserta' : 'Daftarkan Peserta Baru'}
          subtitle={
            editingParticipant
              ? `${editingParticipant.name} · ${editingParticipant.participantId}`
              : 'Kafilah, cabang, dan babak diambil dari Master Data.'
          }
          size="md"
          footerStart={
            <span>
              <span className={ui.required}>*</span> wajib diisi
            </span>
          }
          footer={
            <>
              <button
                type="button"
                onClick={() => {
                  setIsAddParticipantOpen(false);
                  setEditingParticipant(null);
                }}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button type="submit" form="participant-full-form" className={ui.btnPrimary}>
                {editingParticipant ? <CheckCircle2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editingParticipant ? 'Simpan Perubahan' : 'Daftarkan Peserta'}
              </button>
            </>
          }
        >
          <form id="participant-full-form" onSubmit={handleSubmitParticipantForm} className="space-y-5">
            {partFormError && (
              <div className="px-3 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-[13px] rounded-lg flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{partFormError}</span>
              </div>
            )}

            <section className="space-y-3">
              <h4 className={ui.sectionTitle}>
                <span className={ui.sectionNumber}>1</span>
                Identitas
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block sm:col-span-2">
                  <span className={ui.label}>
                    Nama lengkap <span className={ui.required}>*</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={partName}
                    onChange={(e) => setPartName(e.target.value)}
                    placeholder="Sesuai identitas"
                    aria-label="Nama Lengkap Peserta"
                    className={ui.input}
                  />
                </label>
                <label className="block">
                  <span className={ui.label}>Nama ayah</span>
                  <input
                    type="text"
                    value={partFatherName}
                    onChange={(e) => setPartFatherName(e.target.value)}
                    placeholder="Mis. H. Abdullah"
                    aria-label="Nama Ayah"
                    className={ui.input}
                  />
                </label>
                <div>
                  <span className={ui.label}>
                    Jenis kelamin <span className={ui.required}>*</span>
                  </span>
                  <div className="flex h-10 rounded-md bg-slate-100 p-1" role="radiogroup" aria-label="Jenis kelamin">
                    {(['Putra', 'Putri'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        role="radio"
                        aria-checked={partGender === g}
                        onClick={() => setPartGender(g)}
                        className={`flex-1 rounded-sm text-[13px] font-semibold transition-colors cursor-pointer ${
                          partGender === g ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block">
                  <span className={ui.label}>
                    Tanggal lahir
                    {ageFromBirthDate(partBirthDate) !== undefined && (
                      <span className="font-normal text-slate-500"> · usia {ageFromBirthDate(partBirthDate)} tahun</span>
                    )}
                  </span>
                  <input
                    type="date"
                    value={partBirthDate}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setPartBirthDate(e.target.value)}
                    aria-label="Tanggal Lahir"
                    className={ui.input}
                  />
                  <span className={ui.help}>Usia dihitung otomatis dan tampil di layar Live.</span>
                </label>
                <label className="block">
                  <span className={ui.label}>Lembaga asal</span>
                  <input
                    type="text"
                    value={partOriginInstitution}
                    onChange={(e) => setPartOriginInstitution(e.target.value)}
                    placeholder="Pesantren / sekolah / instansi"
                    aria-label="Lembaga Asal"
                    className={ui.input}
                  />
                </label>
                <label className="block">
                  <span className={ui.label}>Kota / kabupaten asal</span>
                  <input
                    type="text"
                    value={partOriginCity}
                    onChange={(e) => setPartOriginCity(e.target.value)}
                    placeholder="Mis. Kota Bandung"
                    aria-label="Kota Asal"
                    className={ui.input}
                  />
                </label>
                <label className="block">
                  <span className={ui.label}>Provinsi / daerah asal</span>
                  <input
                    type="text"
                    value={partOriginRegion}
                    onChange={(e) => setPartOriginRegion(e.target.value)}
                    placeholder="Mis. Jawa Barat"
                    aria-label="Provinsi Asal"
                    className={ui.input}
                  />
                </label>
              </div>
            </section>

            <div className="h-px bg-slate-100" />

            <section className="space-y-3">
              <h4 className={ui.sectionTitle}>
                <span className={ui.sectionNumber}>2</span>
                Pendaftaran lomba
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block min-w-0">
                  <span className={ui.label}>
                    {groupLabel} <span className={ui.required}>*</span>
                  </span>
                  <select value={partKafilahId} onChange={(e) => setPartKafilahId(e.target.value)} aria-label="Kafilah" className={ui.input}>
                    {activeKafilahs.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({k.code})
                      </option>
                    ))}
                    {editingParticipant && !activeKafilahs.some((k) => k.id === editingParticipant.kafilahId) && (
                      <option value={editingParticipant.kafilahId}>{editingParticipant.kafilahName} (Historis)</option>
                    )}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Cabang <span className={ui.required}>*</span>
                  </span>
                  <select value={partBranchName} onChange={(e) => setPartBranchName(e.target.value)} aria-label="Cabang" className={ui.input}>
                    {activeCabangList.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                    {editingParticipant && !activeCabangList.some((c) => c.name === editingParticipant.branchName) && (
                      <option value={editingParticipant.branchName}>{editingParticipant.branchName} (Historis)</option>
                    )}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    Babak <span className={ui.required}>*</span>
                  </span>
                  <select value={partStageName} onChange={(e) => setPartStageName(e.target.value)} aria-label="Babak" className={ui.input}>
                    {/* Hanya babak milik cabang terpilih (atau babak umum), tanpa nama kembar */}
                    {stagesForSelectedBranch.length === 0 && <option value="">Cabang ini belum punya babak</option>}
                    {stagesForSelectedBranch.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    {editingParticipant && !stagesForSelectedBranch.includes(editingParticipant.stageName) && (
                      <option value={editingParticipant.stageName}>{editingParticipant.stageName} (Historis)</option>
                    )}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>
                    ID peserta <span className={ui.required}>*</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={partIdCode}
                    onChange={(e) => setPartIdCode(e.target.value)}
                    placeholder="Mis. TLW-001"
                    aria-label="ID Peserta"
                    className={`${ui.input} font-mono placeholder:font-sans`}
                  />
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>No. urut administrasi</span>
                  <input
                    type="text"
                    value={partAdminSeq}
                    onChange={(e) => setPartAdminSeq(e.target.value)}
                    placeholder="Mis. ADM-001"
                    aria-label="No Urut Administrasi"
                    className={`${ui.input} font-mono placeholder:font-sans`}
                  />
                </label>
                <label className="block min-w-0">
                  <span className={ui.label}>Status peserta</span>
                  <select
                    value={partStatus}
                    onChange={(e) => setPartStatus(e.target.value as 'Menunggu' | 'Berlangsung' | 'Lolos' | 'Gugur' | 'Final')}
                    aria-label="Status Peserta"
                    className={ui.input}
                  >
                    <option value="Menunggu">Menunggu</option>
                    <option value="Berlangsung">Berlangsung</option>
                    <option value="Lolos">Lolos</option>
                    <option value="Gugur">Gugur</option>
                    <option value="Final">Final</option>
                  </select>
                </label>
              </div>
            </section>

            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[12.5px] text-slate-600">
              <Info className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" />
              <span>
                {editingParticipant && lotteryOf(editingParticipant).number ? (
                  <>
                    Nomor undian babak {editingParticipant.stageName}: <b className="font-mono">#{lotteryOf(editingParticipant).number}</b>.{' '}
                  </>
                ) : null}
                Nomor undian dan maqra diberikan per babak di <b>Bank Soal &amp; Maqra</b> (undian atau atur manual).
              </span>
            </div>
          </form>
        </AppModal>
      )}

      {/* Modal Import Excel Peserta */}
      {isImportModalOpen && (
        <AppModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          isBusy={isImporting}
          title="Import Peserta dari Excel"
          subtitle="Kafilah, cabang, dan babak diperiksa sebelum disimpan."
          size="md"
          footerStart={
            importValidation && importValidation.errors.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  downloadImportErrorReport(importValidation.errors, 'Error_Import_Peserta_MTQ.xlsx')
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
                data-testid="commit-participant-import-btn"
                className={ui.btnPrimary}
              >
                {isImporting
                  ? 'Mengimpor…'
                  : importValidation && importValidation.validRows.length > 0
                  ? `Simpan ${importValidation.validRows.length} Peserta`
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
                <p>Gunakan Template Peserta. Nama kafilah, cabang, dan babak harus sama dengan Master Data. Golongan dan jenis kelamin ikut nama cabang (mis. Tilawah Anak Putra).</p>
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
                  data-testid="participant-excel-file-input"
                  className="hidden"
                />
              </label>
            </div>

            {importValidation && (
              <div className="space-y-3">
                {(() => {
                  const sum = summarizeParticipantImport(importValidation.validRows);
                  return (
                    <div
                      className="px-4 py-3 rounded-lg bg-slate-50 border border-slate-200 text-[13px] text-slate-700"
                      data-testid="participant-import-summary"
                    >
                      <b>{sum.created}</b> peserta baru, <b>{sum.updated}</b> diperbarui, <b>{sum.unchanged}</b> tanpa perubahan.
                      <span className="block text-slate-500 mt-0.5">
                        Peserta lama dicocokkan lewat Kode Peserta (atau Nama + Kafilah + Cabang). Sel kosong tidak menghapus data lama,
                        dan nomor hasil undian babak tidak diubah.
                      </span>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block">Total Baris Dibaca</span>
                    <span className="text-base font-extrabold text-slate-900">
                      {importValidation.totalRows}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 block">Baris Valid (Siap Impor)</span>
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
                      Pratinjau Peserta Valid ({importValidation.validRows.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[13px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-1.5 px-3">ID</th>
                            <th className="py-1.5 px-3">Nama Peserta</th>
                            <th className="py-1.5 px-3">Kafilah</th>
                            <th className="py-1.5 px-3">Cabang</th>
                            <th className="py-1.5 px-3">Babak</th>
                            <th className="py-1.5 px-3">Tgl Lahir</th>
                            <th className="py-1.5 px-3">Keterangan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importValidation.validRows.slice(0, 50).map((r, i) => (
                            <tr key={i}>
                              <td className="py-1.5 px-3 font-mono font-bold text-emerald-700">
                                {r.participantId}
                              </td>
                              <td className="py-1.5 px-3 font-semibold text-slate-900">{r.name}</td>
                              <td className="py-1.5 px-3">{r.kafilahName}</td>
                              <td className="py-1.5 px-3">{r.branchName}</td>
                              <td className="py-1.5 px-3">{r.stageName}</td>
                              <td className="py-1.5 px-3">{formatBirthDate(r.birthDate) || '-'}</td>
                              <td className="py-1.5 px-3">
                                {!r.existingId ? (
                                  <span className="font-bold text-emerald-700">Baru</span>
                                ) : (r.changedFields || []).length > 0 ? (
                                  <span className="text-amber-800">
                                    <b>Diperbarui:</b> {(r.changedFields || []).join(', ')}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">Tanpa perubahan</span>
                                )}
                              </td>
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

      {/* Modal Impor Kafilah */}
      {isKafilahImportOpen && (
        <AppModal
          isOpen={isKafilahImportOpen}
          onClose={() => setIsKafilahImportOpen(false)}
          isBusy={isImportingKafilah}
          title="Import Kafilah dari Excel"
          subtitle="Impor kafilah lebih dulu, lalu impor peserta. Kode kafilah yang sudah ada diperbarui, bukan digandakan."
          size="md"
          footerStart={
            kafilahImportValidation && kafilahImportValidation.errors.length > 0 ? (
              <button
                type="button"
                onClick={() => downloadImportErrorReport(kafilahImportValidation.errors, 'Error_Import_Grup_MTQ.xlsx')}
                className={`${ui.btnSmallDanger} text-rose-700`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Laporan Baris Error ({kafilahImportValidation.errors.length})</span>
              </button>
            ) : undefined
          }
          footer={
            <>
              <button
                type="button"
                onClick={() => setIsKafilahImportOpen(false)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!kafilahImportValidation || kafilahImportValidation.validRows.length === 0 || isImportingKafilah}
                onClick={handleCommitKafilahImport}
                data-testid="commit-kafilah-import-btn"
                className={ui.btnPrimary}
              >
                {isImportingKafilah
                  ? 'Mengimpor…'
                  : kafilahImportValidation && kafilahImportValidation.validRows.length > 0
                  ? `Simpan ${kafilahImportValidation.validRows.length} Kafilah`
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
                <p className="text-sm font-semibold text-slate-900 break-words">{kafilahImportFileName || 'Pilih file .xlsx atau .csv'}</p>
                <p>Gunakan Template Kafilah. Kolom wajib: Kode_Grup dan Nama_Grup. Kolom lain boleh kosong.</p>
              </div>
              <label className={`${ui.btnSecondary} shrink-0`}>
                <Upload className="w-4 h-4" />
                Pilih File
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handleKafilahExcelFileChange}
                  data-testid="kafilah-excel-file-input"
                  className="hidden"
                />
              </label>
            </div>

            {kafilahImportValidation && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block">Total Baris Dibaca</span>
                    <span className="text-base font-extrabold text-slate-900">{kafilahImportValidation.totalRows}</span>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 block">Baris Valid (Siap Impor)</span>
                    <span className="text-base font-extrabold text-emerald-900">{kafilahImportValidation.validRows.length}</span>
                  </div>
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
                    <span className="text-rose-700 block">Baris Ditolak / Error</span>
                    <span className="text-base font-extrabold text-rose-900">{kafilahImportValidation.errors.length}</span>
                  </div>
                </div>

                {kafilahImportValidation.errors.length > 0 && (
                  <div className="border border-rose-200 rounded-lg overflow-hidden">
                    <div className="bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900 border-b border-rose-200">
                      Detail Baris Ditolak ({kafilahImportValidation.errors.length})
                    </div>
                    <div className="divide-y divide-rose-100 text-[13px]">
                      {kafilahImportValidation.errors.map((err, i) => (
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

                {kafilahImportValidation.validRows.length > 0 && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 border-b border-slate-200">
                      Pratinjau Kafilah Valid ({kafilahImportValidation.validRows.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[13px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-1.5 px-3">Kode</th>
                            <th className="py-1.5 px-3">Nama Kafilah</th>
                            <th className="py-1.5 px-3">Wilayah</th>
                            <th className="py-1.5 px-3">Penanggung Jawab</th>
                            <th className="py-1.5 px-3">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {kafilahImportValidation.validRows.slice(0, 30).map((r, i) => (
                            <tr key={i}>
                              <td className="py-1.5 px-3 font-mono font-bold text-emerald-700">{r.code}</td>
                              <td className="py-1.5 px-3 font-semibold text-slate-900">{r.name}</td>
                              <td className="py-1.5 px-3">{r.region}</td>
                              <td className="py-1.5 px-3">{r.contactPerson || '-'}</td>
                              <td className="py-1.5 px-3">{r.existingId ? 'Diperbarui' : 'Baru'}</td>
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

      {/* Modal Edit Kafilah */}
      {editingKafilah && (
        <AppModal
          isOpen={Boolean(editingKafilah)}
          onClose={() => setEditingKafilah(null)}
          title="Edit Data Kafilah"
          size="md"
          footer={
            <>
              <button type="button" onClick={() => setEditingKafilah(null)} className={ui.btnSecondary}>
                Batal
              </button>
              <button type="submit" form="form-edit-grup" className={ui.btnPrimary}>
                Simpan Perubahan
              </button>
            </>
          }
        >
          <form id="form-edit-grup" onSubmit={handleSaveEditKafilah} className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
            <label className="block">
              <span className={ui.label}>
                Kode kafilah <span className={ui.required}>*</span>
              </span>
              <input
                type="text"
                required
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
                placeholder="Mis. GRP-SMD"
                className={`${ui.input} uppercase font-mono placeholder:normal-case placeholder:font-sans`}
              />
            </label>
            <label className="block">
              <span className={ui.label}>
                Nama kafilah <span className={ui.required}>*</span>
              </span>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Mis. Kafilah Kabupaten Sumedang"
                className={ui.input}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className={ui.label}>Wilayah koordinasi</span>
              <input
                type="text"
                value={editRegion}
                onChange={(e) => setEditRegion(e.target.value)}
                className={ui.input}
              />
            </label>
            <label className="block">
              <span className={ui.label}>Penanggung jawab</span>
              <input
                type="text"
                value={editContact}
                onChange={(e) => setEditContact(e.target.value)}
                placeholder="Nama ketua delegasi"
                className={ui.input}
              />
            </label>
            <label className="block">
              <span className={ui.label}>Telepon penanggung jawab</span>
              <input
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="0812-xxxx-xxxx"
                className={ui.input}
              />
            </label>
            <label className="block">
              <span className={ui.label}>Status</span>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as 'Aktif' | 'Nonaktif')}
                className={ui.input}
              >
                <option value="Aktif">Aktif</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>
            </label>
          </form>
        </AppModal>
      )}

      {/* Modal Tambah Kafilah */}
      {isAddKafilahOpen && (
        <AppModal
          isOpen={isAddKafilahOpen}
          onClose={() => setIsAddKafilahOpen(false)}
          title="Tambah Kafilah Baru"
          size="md"
          footer={
            <>
              <button type="button" onClick={() => setIsAddKafilahOpen(false)} className={ui.btnSecondary}>
                Batal
              </button>
              <button type="submit" form="form-tambah-grup" className={ui.btnPrimary}>
                Simpan Kafilah
              </button>
            </>
          }
        >
          <form id="form-tambah-grup" onSubmit={handleSaveKafilah} className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
            <label className="block">
              <span className={ui.label}>
                Kode kafilah <span className={ui.required}>*</span>
              </span>
              <input
                type="text"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Mis. GRP-SMD"
                className={`${ui.input} uppercase font-mono placeholder:normal-case placeholder:font-sans`}
              />
            </label>
            <label className="block">
              <span className={ui.label}>
                Nama kafilah <span className={ui.required}>*</span>
              </span>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Mis. Kafilah Kabupaten Sumedang"
                className={ui.input}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className={ui.label}>Wilayah koordinasi</span>
              <input
                type="text"
                value={newRegion}
                onChange={(e) => setNewRegion(e.target.value)}
                className={ui.input}
              />
            </label>
            <label className="block">
              <span className={ui.label}>Penanggung jawab</span>
              <input
                type="text"
                value={newContact}
                onChange={(e) => setNewContact(e.target.value)}
                placeholder="Nama ketua delegasi"
                className={ui.input}
              />
            </label>
            <label className="block">
              <span className={ui.label}>Telepon penanggung jawab</span>
              <input
                type="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="0812-xxxx-xxxx"
                className={ui.input}
              />
            </label>
          </form>
        </AppModal>
      )}

      {/* Modal Tolak Verifikasi Berkas Peserta */}
      {rejectModalPart && (
        <AppModal
          isOpen={Boolean(rejectModalPart)}
          onClose={() => setRejectModalPart(null)}
          icon={
            <div className="w-10 h-10 rounded-md bg-rose-100 text-rose-700 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
          }
          title={`Tolak berkas ${rejectModalPart.name}?`}
          subtitle={`${rejectModalPart.participantId} · ${rejectModalPart.branchName}`}
          size="sm"
          footer={
            <>
              <button
                type="button"
                onClick={() => setRejectModalPart(null)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                data-testid="confirm-reject-participant-btn"
                onClick={async () => {
                  if (!rejectNote || rejectNote.trim().length < 5) {
                    setRejectError('Alasan penolakan berkas wajib diisi minimal 5 karakter.');
                    return;
                  }
                  const res = await verifyParticipant(rejectModalPart.id, 'Ditolak', rejectNote.trim());
                  if (!res.success) {
                    setRejectError(res.message);
                    return;
                  }
                  setRejectModalPart(null);
                  setFeedbackMessage({ type: 'success', text: res.message });
                }}
                className={ui.btnDanger}
              >
                Tolak Berkas
              </button>
            </>
          }
        >
          <div className="space-y-3">
            {rejectError && (
              <div className="px-4 py-3 bg-rose-50 border border-rose-200 text-rose-800 text-[13px] rounded-lg">
                {rejectError}
              </div>
            )}
            <div>
              <label className={ui.label}>
                Alasan penolakan <span className={ui.required}>*</span>
              </label>
              <textarea
                rows={3}
                value={rejectNote}
                onChange={(e) => {
                  setRejectNote(e.target.value);
                  setRejectError('');
                }}
                placeholder="Mis. surat mandat belum ditandatangani"
                className={ui.textarea}
              />
              <span className="block text-xs text-slate-500 mt-1">Minimal 5 karakter.</span>
            </div>
          </div>
        </AppModal>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingKafilah)}
        onClose={() => setDeletingKafilah(null)}
        onConfirm={() => {
          if (!deletingKafilah) return;
          const res = deleteKafilah(deletingKafilah.id);
          if (res.success && selectedKafilah?.id === deletingKafilah.id) {
            setSelectedKafilah(null);
          }
          setFeedbackMessage({
            type: res.success ? 'success' : 'error',
            text: res.message
          });
          setDeletingKafilah(null);
        }}
        title={`Hapus ${groupLabel}?`}
        description={
          deletingKafilah ? (
            <>
              Data kafilah <strong>{deletingKafilah.name}</strong>{' '}
              <span className="font-mono text-xs text-slate-500">({deletingKafilah.code})</span> akan dihapus.
              Tindakan ini tidak dapat dibatalkan.
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus Kafilah"
        variant="danger"
      />

      <ConfirmDialog
        isOpen={Boolean(deletingParticipant)}
        onClose={() => setDeletingParticipant(null)}
        onConfirm={() => {
          if (!deletingParticipant) return;
          const res = deleteParticipant(deletingParticipant.id);
          setFeedbackMessage({
            type: res.success ? 'success' : 'error',
            text: res.message
          });
          setDeletingParticipant(null);
        }}
        title="Hapus Data Peserta?"
        description={
          deletingParticipant ? (
            <>
              Peserta <strong>{deletingParticipant.name}</strong>{' '}
              <span className="font-mono text-xs text-slate-500">({deletingParticipant.participantId})</span> akan
              dihapus dari daftar peserta. Tindakan ini tidak dapat dibatalkan.
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus Peserta"
        variant="danger"
      />
    </div>
  );
};
