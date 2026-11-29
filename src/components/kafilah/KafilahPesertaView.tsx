import React, { useState, useMemo, useRef, useEffect } from 'react';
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

  const groupLabel = currentTenant?.groupLabel || 'Kafilah / Utusan';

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
    setPartOriginCity(defaultKafilah?.name.replace(/^Grup\s+/i, '') || '');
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
      setPartFormError('Pilih Grup / Kafilah peserta terlebih dahulu.');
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
    setFeedbackMessage({ type: 'success', text: `Grup "${editName}" berhasil diperbarui.` });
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
    setFeedbackMessage({ type: 'success', text: `Grup "${newName}" berhasil ditambahkan.` });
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
        setFeedbackMessage({ type: 'error', text: 'Berkas tidak berisi baris data grup.' });
        return;
      }
      setKafilahImportValidation(validateKafilahImportRows(rows, { existingKafilahs: kafilahs }));
    } catch (err) {
      setKafilahImportValidation(null);
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file Excel grup.'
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
        text: `Impor grup: ${res.created} ditambahkan, ${res.updated} diperbarui.${res.failed > 0 ? ` Gagal: ${res.failed}${errDetail}` : ''}`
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
        title="Grup & Peserta MTQ"
        description="Kelola grup kontingen, verifikasi berkas administrasi, dan seluruh atribut peserta secara terpadu"
        actions={
          <>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={isExporting}
            data-testid="export-participants-btn"
            title="Ekspor peserta sesuai filter ke Excel. File ini bisa dilengkapi lalu diimpor kembali untuk memperbarui data."
            className="inline-flex items-center gap-1.5 h-9 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 border border-slate-200 font-semibold text-xs px-3.5 rounded-lg shadow-sm transition-all cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            <span>{isExporting ? 'Mengekspor…' : 'Ekspor Excel'}</span>
          </button>
          {/* Unified Single Import Button with Dropdown */}
          <div className="relative" ref={importDropdownRef}>
            <button
              type="button"
              onClick={() => setIsImportDropdownOpen(!isImportDropdownOpen)}
              data-testid="import-dropdown-btn"
              className="inline-flex items-center gap-1.5 h-9 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs px-3.5 rounded-lg shadow-sm transition-all cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-700" />
              <span>Import</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {isImportDropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-40">
                <button
                  type="button"
                  data-testid="open-participant-import-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    setImportValidation(null);
                    setImportFileName('');
                    setIsImportModalOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 flex items-center gap-2 cursor-pointer transition-colors"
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
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Import Grup (.xlsx)</span>
                </button>
                <button
                  type="button"
                  data-testid="download-participant-template-btn"
                  onClick={() => {
                    setIsImportDropdownOpen(false);
                    downloadParticipantExcelTemplate({ kafilahs, cabangList, stages });
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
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
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>Template Grup</span>
                </button>
              </div>
            )}
          </div>

          {/* Tambah Peserta / Tambah Grup Button */}
          {viewMode === 'peserta' ? (
            <button
              type="button"
              onClick={() => openAddParticipantModal()}
              data-testid="add-participant-global-btn"
              className="inline-flex items-center gap-1.5 h-9 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-xs px-4 rounded-lg shadow-sm transition-all cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Tambah Peserta</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsAddKafilahOpen(true)}
              data-testid="add-kafilah-btn"
              className="inline-flex items-center gap-1.5 h-9 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-xs px-4 rounded-lg shadow-sm transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Grup</span>
            </button>
          )}
          </>
        }
      />

      {/* Feedback Banner */}
      {feedbackMessage && (
        <div
          className={`p-3.5 rounded-lg border flex items-center justify-between text-xs font-semibold ${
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
            className="p-1 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. Switch Tab above Filter Bar: 1st = Tampilan Per Peserta, 2nd = Tampilan Grup */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200">
        <Tabs
          variant="underline"
          className="border-b-0"
          ariaLabel="Tab Tampilan"
          activeTab={viewMode}
          onChange={(id) => setViewMode(id as 'peserta' | 'grup')}
          items={[
            { id: 'peserta', label: 'Tampilan Per Peserta', testId: 'view-mode-peserta-btn' },
            { id: 'grup', label: 'Tampilan Grup', testId: 'view-mode-grup-btn' }
          ]}
        />

        <span className="pb-2.5 text-xs text-slate-500 font-medium">
          {viewMode === 'peserta'
            ? `Menampilkan ${filteredParticipants.length} dari ${participants.length} Peserta`
            : filterGroupBranch === 'ALL'
              ? `${filteredKafilahs.length} Grup Terdata`
              : `${filteredKafilahs.length} Grup dengan peserta di cabang ${filterGroupBranch}`}
        </span>
      </div>

      {/* 3. Dedicated Filter & Search Bar */}
      <div className="bg-white p-3.5 sm:p-4 rounded-lg border border-slate-200 shadow-sm">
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
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setCurrentPage(1);
                      }}
                      placeholder="Cari No Urut, ID, nama peserta, nama ayah, instansi..."
                      className="w-full h-10 pl-9 pr-3 text-xs bg-white border border-slate-200 hover:border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 text-slate-800 placeholder-slate-400 transition-all"
                    />
                  </div>

                  <select
                    value={filterBranch}
                    onChange={(e) => {
                      setFilterBranch(e.target.value);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter Cabang"
                    className="flex-1 sm:flex-none min-w-[160px] h-10 px-3 text-xs border border-slate-200 hover:border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 cursor-pointer"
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
                    className="flex-1 sm:flex-none min-w-[140px] h-10 px-3 text-xs border border-slate-200 hover:border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 cursor-pointer"
                  >
                    <option value="ALL">Semua Babak</option>
                    {stages.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setShowAdvancedFilters((prev) => !prev)}
                    aria-expanded={isAdvancedExpanded}
                    className={`inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                      isAdvancedExpanded || advancedFilterCount > 0
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <Filter className="w-3.5 h-3.5" />
                    <span>Filter Lanjutan</span>
                    {advancedFilterCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-800 text-white font-mono text-[11px] leading-none">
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
                      className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 h-10 cursor-pointer transition-colors"
                    >
                      Reset
                    </button>
                  )}
                </div>

                {/* Baris 2 (Lanjutan): Grup, Verifikasi Berkas, dan Urutan */}
                {isAdvancedExpanded && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5 border-t border-slate-100">
                    <select
                      value={filterKafilahId}
                      onChange={(e) => {
                        setFilterKafilahId(e.target.value);
                        setCurrentPage(1);
                      }}
                      aria-label="Filter Grup"
                      className="w-full h-10 px-3 text-xs border border-slate-200 hover:border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 cursor-pointer"
                    >
                      <option value="ALL">Semua Grup</option>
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
                      className="w-full h-10 px-3 text-xs border border-slate-200 hover:border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 cursor-pointer"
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
                      className="w-full h-10 px-3 text-xs border border-slate-200 hover:border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 cursor-pointer"
                    >
                      <option value="adminSeq">Urut: No Urut</option>
                      <option value="lottery">Urut: No Undian</option>
                      <option value="name">Urut: Nama Peserta</option>
                      <option value="kafilah">Urut: Grup</option>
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
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Cari kode grup, nama kabupaten/kota, atau wilayah kontingen..."
                className="w-full h-10 pl-9 pr-4 text-xs bg-white border border-slate-200 hover:border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 text-slate-800 placeholder-slate-400 transition-all"
              />
            </div>
            <select
              value={filterGroupBranch}
              onChange={(e) => setFilterGroupBranch(e.target.value)}
              data-testid="filter-group-branch"
              className="flex-1 sm:flex-none min-w-[200px] h-10 px-3 text-xs border border-slate-200 hover:border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 cursor-pointer"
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
                className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 h-10 cursor-pointer transition-colors"
              >
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      {/* MODE 1: Main Grup Table */}
      {viewMode === 'grup' && (
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px] text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                <tr>
                  <th className="py-3 px-5 whitespace-nowrap">Kode Grup</th>
                  <th className="py-3 px-5">Nama Grup</th>
                  <th className="py-3 px-5">Wilayah</th>
                  <th className="py-3 px-5 text-center whitespace-nowrap">
                    {filterGroupBranch === 'ALL' ? 'Jumlah Peserta' : 'Peserta di Cabang Ini'}
                  </th>
                  <th className="py-3 px-5">Penanggung Jawab</th>
                  <th className="py-3 px-5 text-center whitespace-nowrap">Status</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredKafilahs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 px-5 text-center text-slate-400">
                      {filterGroupBranch === 'ALL'
                        ? 'Tidak ada grup yang sesuai pencarian.'
                        : `Belum ada grup dengan peserta di cabang ${filterGroupBranch}.`}
                    </td>
                  </tr>
                )}
                {filteredKafilahs.map((k, idx) => (
                  <tr key={`${k.id}-${idx}`} className="hover:bg-slate-50/50 transition-colors">
                    <td className="py-3.5 px-5 font-bold text-emerald-800 tracking-wide font-mono">
                      {k.code}
                    </td>
                    <td className="py-3.5 px-5 font-semibold text-slate-900">{k.name}</td>
                    <td className="py-3.5 px-5 text-slate-500">{k.region}</td>
                    <td className="py-3.5 px-5 text-center font-bold text-slate-800 tabular-nums font-mono">
                      {filterGroupBranch === 'ALL' ? k.participantCount : groupBranchCounts.get(k.id) || 0}
                    </td>
                    <td className="py-3.5 px-5">
                      <p className="font-medium text-slate-800">{k.contactPerson}</p>
                      <p className="text-xs text-slate-400 font-mono">{k.contactPhone}</p>
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <StatusPill tone={k.status === 'Aktif' ? 'green' : 'gray'}>
                        {k.status}
                      </StatusPill>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedKafilah(k)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-emerald-300 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold transition-colors cursor-pointer"
                          title="Lihat daftar peserta grup ini"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Detail</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditKafilah(k)}
                          className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-emerald-800 hover:bg-slate-50 transition-colors cursor-pointer"
                          title="Edit data grup"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingKafilah(k)}
                          className="p-1.5 rounded-md border border-rose-200 text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Hapus grup ini"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODE 2: Main Per Peserta Table + Mobile Cards */}
      {viewMode === 'peserta' && (
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          {/* Mobile Card Layout (md:hidden) */}
          <div className="md:hidden divide-y divide-slate-100">
            {paginatedParticipants.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-400">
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
                          <span className="font-mono font-bold text-xs text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
                            {p.adminSequenceNumber || lotteryOf(p).number || p.participantId}
                          </span>
                          <span className="font-bold text-slate-900 text-sm">{p.name}</span>
                        </div>
                        <p className="text-xs text-slate-500 font-mono mt-0.5">
                          {p.participantId} · {p.branchName} ·{' '}
                          {lotteryOf(p).number ? `Undian #${lotteryOf(p).number}` : 'Belum diundi'}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold border ${
                          verStatus === 'Diverifikasi'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : verStatus === 'Ditolak'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {verStatus}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 grid grid-cols-2 gap-1.5 bg-slate-50 p-2.5 rounded-lg">
                      <div>
                        <span className="text-xs text-slate-400 block">{groupLabel}</span>
                        <span className="font-semibold text-slate-800">{p.kafilahName}</span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-400 block">Instansi / Asal</span>
                        <span className="font-medium text-slate-800">
                          {p.originInstitution || p.originCity || '-'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDetailParticipant(p)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold text-xs"
                      >
                        <Eye className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Lihat Data</span>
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
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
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
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold"
                            >
                              <X className="w-3.5 h-3.5" />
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
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[860px] text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                <tr>
                  <th className="py-3 px-4 whitespace-nowrap">No Urut</th>
                  <th className="py-3 px-4">Nama Peserta</th>
                  <th className="py-3 px-4">Nama Ayah</th>
                  <th className="py-3 px-4">Instansi Asal</th>
                  <th className="py-3 px-4">{groupLabel}</th>
                  <th className="py-3 px-4">Cabang</th>
                  <th className="py-3 px-4 text-center whitespace-nowrap">Verifikasi</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {paginatedParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Tidak ada data peserta yang sesuai dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  paginatedParticipants.map((p, idx) => {
                    const verStatus = p.verificationStatus || 'Diverifikasi';
                    return (
                      <tr key={`${p.id}-${idx}`} className="hover:bg-slate-50/50 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {p.adminSequenceNumber || lotteryOf(p).number || p.participantId || '-'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{p.name}</div>
                          <div className="text-xs text-slate-400 font-mono">
                            {p.participantId} ·{' '}
                            {lotteryOf(p).number ? (
                              <span className="text-amber-700 font-semibold" data-testid="participant-lottery">
                                Undian #{lotteryOf(p).number}
                              </span>
                            ) : (
                              <span>Belum diundi</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 font-medium">
                          {p.fatherName || '-'}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          <p className="font-medium text-slate-800">{p.originInstitution || '-'}</p>
                          {(p.originCity || p.originRegion) && (
                            <p className="text-xs text-slate-400">
                              {[p.originCity, p.originRegion].filter(Boolean).join(', ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800">{p.kafilahName}</td>
                        <td className="py-3 px-4 font-medium text-slate-800">{p.branchName}</td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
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
                            <div className="text-xs text-slate-400 max-w-[140px] truncate mx-auto mt-0.5">
                              {p.verificationNote}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailParticipant(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-emerald-50 hover:text-emerald-800 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                              title="Lihat detail lengkap peserta"
                            >
                              <Eye className="w-3.5 h-3.5 text-emerald-700" />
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
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs transition-colors cursor-pointer"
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
                                className="inline-flex items-center justify-center p-1.5 rounded-md border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold text-xs transition-colors cursor-pointer"
                                title="Tolak berkas peserta dengan catatan"
                              >
                                <X className="w-3.5 h-3.5" />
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
          </div>

          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
              <span className="text-slate-500">
                Halaman {currentPage} dari {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 font-semibold"
                >
                  Sebelumnya
                </button>
                <button
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 font-semibold"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Detail Grup & Anggota Peserta */}
      {selectedKafilah && (
        <AppModal
          isOpen={Boolean(selectedKafilah)}
          onClose={() => setSelectedKafilah(null)}
          title={`Grup ${selectedKafilah.name}`}
          subtitle={`${selectedKafilah.region} · PJ: ${selectedKafilah.contactPerson} (${selectedKafilah.contactPhone})`}
          maxWidthClass="max-w-4xl"
          footerStart={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openAddParticipantModal(selectedKafilah)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Tambah Peserta ke Grup Ini</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenEditKafilah(selectedKafilah)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Grup</span>
              </button>
            </div>
          }
          footer={
            <button
              type="button"
              onClick={() => setSelectedKafilah(null)}
              className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              Tutup
            </button>
          }
        >
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Daftar Peserta Terdaftar ({kafilahParticipants.length})
            </h4>

            {kafilahParticipants.length > 0 ? (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">No Urut / Undian</th>
                      <th className="py-2.5 px-3">ID Peserta</th>
                      <th className="py-2.5 px-3">Nama & Biodata</th>
                      <th className="py-2.5 px-3">Cabang & Babak</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                      <th className="py-2.5 px-3 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {kafilahParticipants.map((p, idx) => (
                      <tr key={`${p.id}-${idx}`} className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-3 font-mono">
                          <span className="font-bold text-slate-900">{p.adminSequenceNumber || '-'}</span>
                          <span className="text-slate-400 mx-1">/</span>
                          <span className="font-bold text-amber-700">{lotteryOf(p).number ? `#${lotteryOf(p).number}` : 'Belum diundi'}</span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-emerald-700">
                          {p.participantId}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          <div>{p.name}</div>
                          <div className="text-xs text-slate-500">
                            {[p.fatherName ? `Ayah: ${p.fatherName}` : '', p.originInstitution, p.originCity]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          <div className="font-semibold text-slate-800">{p.branchName}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className="text-xs text-emerald-800 font-semibold font-mono">
                              Babak: {p.stageName}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                              p.status === 'Final'
                                ? 'bg-emerald-50 text-emerald-700'
                                : p.status === 'Berlangsung'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailParticipant(p)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-emerald-700 hover:bg-slate-100 px-2 py-1 rounded transition-colors cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Detail</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditParticipant(p)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-emerald-700 hover:bg-slate-100 px-2 py-1 rounded transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingParticipant(p)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 py-1 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-6 text-center">
                Belum ada peserta terdaftar untuk grup ini.
              </p>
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
                <span className="font-mono font-bold text-[17px]">{lottery || '–'}</span>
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
            maxWidthClass="max-w-[720px]"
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
                        <div className="font-mono font-bold text-base text-emerald-800 mt-0.5">#{h.number}</div>
                      ) : (
                        <div className="text-[13px] font-semibold text-slate-400 mt-0.5">Belum diundi</div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h4 className={`${ui.sectionLabel} mb-2`}>Maqra babak {dp.stageName}</h4>
                {maqras.length === 0 ? (
                  <p className="text-[13px] text-slate-400 rounded-lg border border-dashed border-slate-200 px-4 py-3">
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
              : 'Grup, cabang, dan babak diambil dari Master Data.'
          }
          maxWidthClass="max-w-[720px]"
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
                    {groupLabel.split('/')[0].trim() || 'Grup'} <span className={ui.required}>*</span>
                  </span>
                  <select value={partKafilahId} onChange={(e) => setPartKafilahId(e.target.value)} aria-label="Grup / Kafilah" className={ui.input}>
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
                    className={`${ui.input} font-mono`}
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
                    className={`${ui.input} font-mono`}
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

            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[12.5px] text-slate-600">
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
          title="Import Data Peserta dari Excel (.xlsx)"
          subtitle="Validasi otomatis terhadap Master Data Grup/Kafilah, Cabang, dan Babak sebelum disimpan"
          maxWidthClass="max-w-3xl"
          footerStart={
            importValidation && importValidation.errors.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  downloadImportErrorReport(importValidation.errors, 'Error_Import_Peserta_MTQ.xlsx')
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold cursor-pointer"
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
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!importValidation || importValidation.validRows.length === 0 || isImporting}
                onClick={handleCommitExcelImport}
                data-testid="commit-participant-import-btn"
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 rounded-lg cursor-pointer"
              >
                {isImporting
                  ? 'Mengimpor...'
                  : `Simpan ${importValidation?.validRows.length || 0} Baris Valid`}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="p-4 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/60 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {importFileName || 'Pilih file Excel (.xlsx) atau CSV sesuai Template Peserta'}
                  </p>
                  <p className="text-xs text-slate-500">
                    Pastikan nama Grup/Kafilah, Cabang, dan Babak sesuai dengan sheet Referensi Master Data. Babak harus milik cabang peserta. Golongan dan jenis kelamin menjadi bagian dari nama cabang (mis. Tilawah Anak Putra).
                  </p>
                </div>
              </div>
              <label className="px-3.5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0">
                Pilih File Excel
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
                      className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900"
                      data-testid="participant-import-summary"
                    >
                      <b>{sum.created}</b> peserta baru, <b>{sum.updated}</b> diperbarui, <b>{sum.unchanged}</b> tanpa perubahan.
                      <span className="block text-sky-800/80 mt-0.5">
                        Peserta lama dicocokkan lewat Kode Peserta (atau Nama + Grup + Cabang). Sel kosong tidak menghapus data lama,
                        dan nomor hasil undian babak tidak diubah.
                      </span>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block">Total Baris Dibaca</span>
                    <span className="text-base font-extrabold text-slate-900 font-mono">
                      {importValidation.totalRows}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 block">Baris Valid (Siap Impor)</span>
                    <span className="text-base font-extrabold text-emerald-900 font-mono">
                      {importValidation.validRows.length}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                    <span className="text-rose-700 block">Baris Ditolak / Error</span>
                    <span className="text-base font-extrabold text-rose-900 font-mono">
                      {importValidation.errors.length}
                    </span>
                  </div>
                </div>

                {importValidation.errors.length > 0 && (
                  <div className="border border-rose-200 rounded-xl overflow-hidden">
                    <div className="bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900 border-b border-rose-200">
                      Detail Baris Ditolak ({importValidation.errors.length})
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-rose-100 text-xs">
                      {importValidation.errors.map((err, i) => (
                        <div key={i} className="px-3 py-2 flex items-start gap-2 text-rose-800">
                          <span className="font-mono font-bold shrink-0">Baris #{err.rowNumber}:</span>
                          <span>
                            <strong>{err.identifier}</strong> — {err.reasons.join(' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {importValidation.validRows.length > 0 && (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 border-b border-slate-200">
                      Pratinjau Peserta Valid ({importValidation.validRows.length})
                    </div>
                    <div className="max-h-48 overflow-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-1.5 px-3">ID</th>
                            <th className="py-1.5 px-3">Nama Peserta</th>
                            <th className="py-1.5 px-3">Grup</th>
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
                              <td className="py-1.5 px-3 font-mono">{r.stageName}</td>
                              <td className="py-1.5 px-3 font-mono">{formatBirthDate(r.birthDate) || '-'}</td>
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

      {/* Modal Impor Grup / Kafilah */}
      {isKafilahImportOpen && (
        <AppModal
          isOpen={isKafilahImportOpen}
          onClose={() => setIsKafilahImportOpen(false)}
          isBusy={isImportingKafilah}
          title="Import Data Grup dari Excel (.xlsx)"
          subtitle="Impor grup lebih dulu, lalu impor peserta. Kode grup yang sudah ada diperbarui, bukan digandakan."
          maxWidthClass="max-w-3xl"
          footerStart={
            kafilahImportValidation && kafilahImportValidation.errors.length > 0 ? (
              <button
                type="button"
                onClick={() => downloadImportErrorReport(kafilahImportValidation.errors, 'Error_Import_Grup_MTQ.xlsx')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold cursor-pointer"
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
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!kafilahImportValidation || kafilahImportValidation.validRows.length === 0 || isImportingKafilah}
                onClick={handleCommitKafilahImport}
                data-testid="commit-kafilah-import-btn"
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 rounded-lg cursor-pointer"
              >
                {isImportingKafilah ? 'Mengimpor...' : `Impor ${kafilahImportValidation?.validRows.length || 0} Grup Valid`}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="p-4 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/60 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {kafilahImportFileName || 'Pilih file Excel (.xlsx) atau CSV sesuai Template Grup'}
                  </p>
                  <p className="text-xs text-slate-500">
                    Kolom wajib: Kode_Grup dan Nama_Grup. Kolom lain (Wilayah, Penanggung_Jawab, Telepon, Status) opsional.
                  </p>
                </div>
              </div>
              <label className="px-3.5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0">
                Pilih File Excel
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
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block">Total Baris Dibaca</span>
                    <span className="text-base font-extrabold text-slate-900 font-mono">{kafilahImportValidation.totalRows}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 block">Baris Valid (Siap Impor)</span>
                    <span className="text-base font-extrabold text-emerald-900 font-mono">{kafilahImportValidation.validRows.length}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                    <span className="text-rose-700 block">Baris Ditolak / Error</span>
                    <span className="text-base font-extrabold text-rose-900 font-mono">{kafilahImportValidation.errors.length}</span>
                  </div>
                </div>

                {kafilahImportValidation.errors.length > 0 && (
                  <div className="border border-rose-200 rounded-xl overflow-hidden">
                    <div className="bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900 border-b border-rose-200">
                      Detail Baris Ditolak ({kafilahImportValidation.errors.length})
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-rose-100 text-xs">
                      {kafilahImportValidation.errors.map((err, i) => (
                        <div key={i} className="px-3 py-2 flex items-start gap-2 text-rose-800">
                          <span className="font-mono font-bold shrink-0">Baris #{err.rowNumber}:</span>
                          <span>
                            <strong>{err.identifier}</strong> — {err.reasons.join(' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {kafilahImportValidation.validRows.length > 0 && (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 border-b border-slate-200">
                      Pratinjau Grup Valid ({kafilahImportValidation.validRows.length})
                    </div>
                    <div className="max-h-48 overflow-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-1.5 px-3">Kode</th>
                            <th className="py-1.5 px-3">Nama Grup</th>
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

      {/* Modal Edit Grup */}
      {editingKafilah && (
        <AppModal
          isOpen={Boolean(editingKafilah)}
          onClose={() => setEditingKafilah(null)}
          title="Edit Data Grup"
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleSaveEditKafilah} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Grup</label>
              <input
                type="text"
                required
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none uppercase font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Grup
              </label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Wilayah Koordinasi
              </label>
              <input
                type="text"
                value={editRegion}
                onChange={(e) => setEditRegion(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Penanggung Jawab (Nama & Telepon)
              </label>
              <input
                type="text"
                value={editContact}
                onChange={(e) => setEditContact(e.target.value)}
                placeholder="Nama Ketua Delegasi"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none mb-2"
              />
              <input
                type="text"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="0812-xxxx-xxxx"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status Grup</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as 'Aktif' | 'Nonaktif')}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none"
              >
                <option value="Aktif">Aktif</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>
            </div>
            <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingKafilah(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg shadow-sm cursor-pointer"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </AppModal>
      )}

      {/* Modal Tambah Grup */}
      {isAddKafilahOpen && (
        <AppModal
          isOpen={isAddKafilahOpen}
          onClose={() => setIsAddKafilahOpen(false)}
          title="Tambah Grup Baru"
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleSaveKafilah} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Grup</label>
              <input
                type="text"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Misal: GRP-SMD"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none uppercase font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Grup
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Misal: Kafilah Kabupaten Sumedang"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Wilayah Koordinasi
              </label>
              <input
                type="text"
                value={newRegion}
                onChange={(e) => setNewRegion(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Penanggung Jawab (Nama & Telepon)
              </label>
              <input
                type="text"
                value={newContact}
                onChange={(e) => setNewContact(e.target.value)}
                placeholder="Nama Ketua Delegasi"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none mb-2"
              />
              <input
                type="text"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="0812-xxxx-xxxx"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-1 focus:ring-emerald-700 outline-none font-mono"
              />
            </div>
            <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddKafilahOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg shadow-sm cursor-pointer"
              >
                Simpan Grup
              </button>
            </div>
          </form>
        </AppModal>
      )}

      {/* Modal Tolak Verifikasi Berkas Peserta */}
      {rejectModalPart && (
        <AppModal
          isOpen={Boolean(rejectModalPart)}
          onClose={() => setRejectModalPart(null)}
          title={`Tolak Berkas Peserta: ${rejectModalPart.name}`}
          subtitle={`ID Peserta: ${rejectModalPart.participantId} · ${rejectModalPart.branchName}`}
          maxWidthClass="max-w-md"
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalPart(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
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
                className="px-4 py-2 text-xs font-bold text-white bg-rose-700 hover:bg-rose-800 rounded-lg cursor-pointer"
              >
                Simpan Penolakan Berkas
              </button>
            </div>
          }
        >
          <div className="space-y-3">
            {rejectError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg">
                {rejectError}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Alasan Penolakan / Catatan Kekurangan Berkas (Min. 5 karakter) *
              </label>
              <textarea
                rows={3}
                value={rejectNote}
                onChange={(e) => {
                  setRejectNote(e.target.value);
                  setRejectError('');
                }}
                placeholder="Contoh: Surat mandat kafilah belum ditandatangani atau fotokopi identitas belum lengkap..."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-rose-600"
              />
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
              Data grup <strong>{deletingKafilah.name}</strong>{' '}
              <span className="font-mono text-xs text-slate-500">({deletingKafilah.code})</span> akan dihapus.
              Tindakan ini tidak dapat dibatalkan.
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus Grup"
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
