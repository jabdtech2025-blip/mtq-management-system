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
  ChevronDown
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { Kafilah, Participant } from '../../types/mtq';
import { ageFromBirthDate, formatBirthDate, validateBirthDate } from '../../utils/birthDate';
import { applyStageLotteryNumbers, stageLotteryHistory } from '../../utils/participantSort';
import { AppModal } from '../common/AppModal';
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
    importKafilahsBatch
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
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
      {/* 1. Top Header: Page Title on Left + Import & Tambah Buttons on Right */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Grup & Peserta MTQ
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Kelola grup kontingen, verifikasi berkas administrasi, dan seluruh atribut peserta secara terpadu
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={isExporting}
            data-testid="export-participants-btn"
            title="Ekspor peserta sesuai filter ke Excel. File ini bisa dilengkapi lalu diimpor kembali untuk memperbarui data."
            className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 border border-slate-200 font-semibold text-xs px-3.5 py-2 rounded-xl shadow-sm transition-all cursor-pointer"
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
              className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs px-3.5 py-2 rounded-xl shadow-sm transition-all cursor-pointer"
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
              className="inline-flex items-center gap-1.5 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-xs px-4 py-2 rounded-xl shadow-sm transition-all cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Tambah Peserta</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsAddKafilahOpen(true)}
              data-testid="add-kafilah-btn"
              className="inline-flex items-center gap-1.5 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-xs px-4 py-2 rounded-xl shadow-sm transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Grup</span>
            </button>
          )}
        </div>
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

      {/* 2. Middle Container: Dedicated Filter & Search Bar Only */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-sm">
        {viewMode === 'peserta' ? (
          <div className="space-y-2.5">
            {/* Baris 1: Search Bar & Filter Grup */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              {/* 1. Search Bar */}
              <div className="relative flex-[2] min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Cari No Urut, ID, nama peserta, nama ayah, instansi..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-700 focus:bg-white text-slate-800 placeholder-slate-400 transition-all"
                />
              </div>

              {/* 2. Semua Grup */}
              <select
                value={filterKafilahId}
                onChange={(e) => {
                  setFilterKafilahId(e.target.value);
                  setCurrentPage(1);
                }}
                className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-emerald-700 cursor-pointer"
              >
                <option value="ALL">Semua Grup</option>
                {kafilahs.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Baris 2: Cabang, Babak, Verifikasi, dan No Urut */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {/* 3. Semua Cabang */}
              <select
                value={filterBranch}
                onChange={(e) => {
                  setFilterBranch(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-emerald-700 cursor-pointer"
              >
                <option value="ALL">Semua Cabang</option>
                {cabangList.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>

              {/* 4. Semua Babak */}
              <select
                value={filterStage}
                onChange={(e) => {
                  setFilterStage(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-emerald-700 cursor-pointer"
              >
                <option value="ALL">Semua Babak</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>

              {/* 5. Filter Status Verifikasi Berkas */}
              <select
                value={filterVerification}
                onChange={(e) => {
                  setFilterVerification(e.target.value);
                  setCurrentPage(1);
                }}
                data-testid="filter-verification-status"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-emerald-700 cursor-pointer"
              >
                <option value="ALL">Semua Verifikasi</option>
                <option value="Diajukan">Diajukan</option>
                <option value="Diverifikasi">Diverifikasi</option>
                <option value="Ditolak">Ditolak</option>
              </select>

              {/* 6. No Urut (Sorting) */}
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'adminSeq' | 'lottery' | 'name' | 'kafilah')
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-emerald-700 cursor-pointer"
              >
                <option value="adminSeq">No Urut</option>
                <option value="lottery">No Undian</option>
                <option value="name">Nama Peserta</option>
                <option value="kafilah">Grup</option>
              </select>
            </div>
          </div>
        ) : (
          /* Tampilan Grup: Search Bar & Filter Cabang */
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-[2] min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Cari kode grup, nama kabupaten/kota, atau wilayah kontingen..."
                className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-700 focus:bg-white text-slate-800 placeholder-slate-400 transition-all"
              />
            </div>
            <select
              value={filterGroupBranch}
              onChange={(e) => setFilterGroupBranch(e.target.value)}
              data-testid="filter-group-branch"
              className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-emerald-700 cursor-pointer"
            >
              <option value="ALL">Semua Cabang</option>
              {cabangList.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 3. Switch Tab below Filter Container: 1st = Tampilan Per Peserta, 2nd = Tampilan Grup */}
      <div className="flex items-center justify-between border-b border-slate-200">
        <div className="flex items-center gap-6" role="tablist" aria-label="Tab Tampilan">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'peserta'}
            onClick={() => setViewMode('peserta')}
            data-testid="view-mode-peserta-btn"
            className={`pb-3 text-xs sm:text-sm font-bold border-b-2 transition-all cursor-pointer ${
              viewMode === 'peserta'
                ? 'border-emerald-800 text-emerald-800'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>Tampilan Per Peserta</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'grup'}
            onClick={() => setViewMode('grup')}
            data-testid="view-mode-grup-btn"
            className={`pb-3 text-xs sm:text-sm font-bold border-b-2 transition-all cursor-pointer ${
              viewMode === 'grup'
                ? 'border-emerald-800 text-emerald-800'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>Tampilan Grup</span>
          </button>
        </div>

        <span className="text-xs text-slate-400 font-normal hidden sm:inline pb-2">
          {viewMode === 'peserta'
            ? `Menampilkan ${filteredParticipants.length} dari ${participants.length} Peserta`
            : filterGroupBranch === 'ALL'
              ? `${filteredKafilahs.length} Grup Terdata`
              : `${filteredKafilahs.length} Grup dengan peserta di cabang ${filterGroupBranch}`}
        </span>
      </div>

      {/* MODE 1: Main Grup Table */}
      {viewMode === 'grup' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-3.5 px-5">Kode Grup</th>
                  <th className="py-3.5 px-5">Nama Grup</th>
                  <th className="py-3.5 px-5">Wilayah</th>
                  <th className="py-3.5 px-5 text-center">
                    {filterGroupBranch === 'ALL' ? 'Jumlah Peserta' : 'Peserta di Cabang Ini'}
                  </th>
                  <th className="py-3.5 px-5">Penanggung Jawab</th>
                  <th className="py-3.5 px-5 text-center">Status</th>
                  <th className="py-3.5 px-5 text-center">Aksi</th>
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
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                          k.status === 'Aktif'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {k.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => setSelectedKafilah(k)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold transition-colors cursor-pointer"
                          title="Lihat daftar peserta grup ini"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Lihat Detail</span>
                        </button>
                        <button
                          onClick={() => handleOpenEditKafilah(k)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-emerald-800 hover:bg-slate-50 transition-colors cursor-pointer"
                          title="Edit data grup"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            const res = deleteKafilah(k.id);
                            if (res.success && selectedKafilah?.id === k.id) {
                              setSelectedKafilah(null);
                            }
                            setFeedbackMessage({
                              type: res.success ? 'success' : 'error',
                              text: res.message
                            });
                          }}
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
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
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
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
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-3.5 px-4 whitespace-nowrap">No Urut</th>
                  <th className="py-3.5 px-4">Nama Peserta</th>
                  <th className="py-3.5 px-4">Nama Ayah</th>
                  <th className="py-3.5 px-4">Instansi Asal</th>
                  <th className="py-3.5 px-4">{groupLabel}</th>
                  <th className="py-3.5 px-4">Cabang</th>
                  <th className="py-3.5 px-4 text-center">Verifikasi Berkas</th>
                  <th className="py-3.5 px-4 text-center">Aksi</th>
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
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                              verStatus === 'Diverifikasi'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : verStatus === 'Ditolak'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                            title={p.verificationNote || undefined}
                          >
                            {verStatus}
                          </span>
                          {p.verificationNote && (
                            <div className="text-xs text-slate-400 max-w-[140px] truncate mx-auto mt-0.5">
                              {p.verificationNote}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailParticipant(p)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 hover:text-emerald-800 text-slate-700 font-bold text-xs transition-colors cursor-pointer shadow-sm"
                              title="Lihat detail lengkap peserta"
                            >
                              <Eye className="w-3.5 h-3.5 text-emerald-700" />
                              <span>Lihat Data</span>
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
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition-colors cursor-pointer"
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
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold text-xs transition-colors cursor-pointer"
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
          footer={
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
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
              <button
                type="button"
                onClick={() => setSelectedKafilah(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Daftar Peserta Terdaftar ({kafilahParticipants.length})
            </h4>

            {kafilahParticipants.length > 0 ? (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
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
                              onClick={() => setDetailParticipant(p)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-emerald-700 hover:bg-slate-100 px-2 py-1 rounded transition-colors cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Detail</span>
                            </button>
                            <button
                              onClick={() => handleOpenEditParticipant(p)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-emerald-700 hover:bg-slate-100 px-2 py-1 rounded transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              onClick={() => {
                                const res = deleteParticipant(p.id);
                                setFeedbackMessage({
                                  type: res.success ? 'success' : 'error',
                                  text: res.message
                                });
                              }}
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
            ) : (
              <p className="text-xs text-slate-400 py-6 text-center">
                Belum ada peserta terdaftar untuk grup ini.
              </p>
            )}
          </div>
        </AppModal>
      )}

      {/* Modal Detail Lengkap Peserta (15 Atribut) */}
      {detailParticipant && (
        <AppModal
          isOpen={Boolean(detailParticipant)}
          onClose={() => setDetailParticipant(null)}
          title={`Detail Peserta: ${detailParticipant.name}`}
          subtitle={`ID Peserta: ${detailParticipant.participantId} · No Urut Administrasi: ${detailParticipant.adminSequenceNumber || '-'}`}
          maxWidthClass="max-w-2xl"
          footer={
            <div className="flex justify-between items-center">
              <button
                type="button"
                onClick={() => {
                  const p = detailParticipant;
                  setDetailParticipant(null);
                  handleOpenEditParticipant(p);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Data Peserta</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailParticipant(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded-lg"
              >
                Tutup
              </button>
            </div>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">1. No Urut Administrasi</span>
              <span className="font-mono font-bold text-slate-900 mt-0.5 block">
                {detailParticipant.adminSequenceNumber || '-'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">2. ID Peserta</span>
              <span className="font-mono font-bold text-emerald-800 mt-0.5 block">
                {detailParticipant.participantId}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">3. Nama Peserta</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{detailParticipant.name}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">4. Nama Ayah</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {detailParticipant.fatherName || '-'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">Tanggal Lahir / Usia</span>
              <span className="font-semibold text-slate-800 mt-0.5 block" data-testid="detail-birth-date">
                {detailParticipant.birthDate
                  ? `${formatBirthDate(detailParticipant.birthDate)} (${ageFromBirthDate(detailParticipant.birthDate) ?? '-'} tahun)`
                  : '-'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">5. Jenis Kelamin</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{detailParticipant.gender}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">6. Kota Asal</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {detailParticipant.originCity || '-'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">7. Daerah Asal</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {detailParticipant.originRegion || '-'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">8. Asal Pesantren / Sekolah</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {detailParticipant.originInstitution || '-'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">9. Grup / Kafilah</span>
              <span className="font-semibold text-slate-900 mt-0.5 block">
                {detailParticipant.kafilahName}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">10. Cabang Lomba</span>
              <span className="font-semibold text-slate-900 mt-0.5 block">
                {detailParticipant.branchName}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">12. Babak Aktif</span>
              <span className="font-mono font-bold text-emerald-800 mt-0.5 block">
                {detailParticipant.stageName}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">13. Status Peserta</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{detailParticipant.status}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold uppercase text-slate-400 block">14. Nomor Tampil / Undian</span>
              <span className="font-mono font-bold text-slate-900 mt-0.5 block">
                {lotteryOf(detailParticipant).number || 'Belum diundi'}
                <span className="ml-1 font-sans font-medium text-slate-500">(babak {detailParticipant.stageName})</span>
              </span>
              {stageLotteryHistory(detailParticipant.id, stageParticipations, stages).length > 1 && (
                <span className="block mt-1 text-xs text-slate-600" data-testid="detail-lottery-history">
                  {stageLotteryHistory(detailParticipant.id, stageParticipations, stages)
                    .map((h) => `${h.stageName} ${h.number ? `#${h.number}` : '(belum diundi)'}`)
                    .join(' · ')}
                </span>
              )}
            </div>
            <div className="sm:col-span-2 p-3 rounded-xl bg-emerald-50/60 border border-emerald-200">
              <span className="text-xs font-bold uppercase text-emerald-800 block">
                15. Soal / Maqra yang Ditugaskan ({detailParticipant.stageName})
              </span>
              <span className="font-semibold text-slate-900 mt-0.5 block">
                {detailParticipant.assignedMaqra || 'Belum Ditetapkan'}
              </span>
            </div>
          </div>
        </AppModal>
      )}

      {/* Modal Tambah / Edit Peserta (15 Atribut Lengkap) */}
      {(isAddParticipantOpen || editingParticipant) && (
        <AppModal
          isOpen={Boolean(isAddParticipantOpen || editingParticipant)}
          onClose={() => {
            setIsAddParticipantOpen(false);
            setEditingParticipant(null);
          }}
          title={editingParticipant ? `Edit Data Peserta: ${editingParticipant.name}` : 'Daftarkan Peserta Baru'}
          subtitle="Seluruh pilihan Cabang, Babak, dan Grup bersumber langsung dari Master Data Kompetisi"
          maxWidthClass="max-w-2xl"
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsAddParticipantOpen(false);
                  setEditingParticipant(null);
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                form="participant-full-form"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg shadow-sm cursor-pointer"
              >
                {editingParticipant ? 'Simpan Perubahan' : 'Daftarkan Peserta'}
              </button>
            </div>
          }
        >
          <form id="participant-full-form" onSubmit={handleSubmitParticipantForm} className="space-y-4">
            {partFormError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{partFormError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  1. No Urut Administrasi
                </label>
                <input
                  type="text"
                  value={partAdminSeq}
                  onChange={(e) => setPartAdminSeq(e.target.value)}
                  placeholder="Misal: ADM-001"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  2. ID Peserta *
                </label>
                <input
                  type="text"
                  required
                  value={partIdCode}
                  onChange={(e) => setPartIdCode(e.target.value)}
                  placeholder="Misal: TLW-001"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1">14. Nomor Undian</span>
                <div className="w-full px-3 py-2 text-xs border border-dashed border-slate-200 rounded-lg bg-slate-50 text-slate-600">
                  {editingParticipant && lotteryOf(editingParticipant).number
                    ? `#${lotteryOf(editingParticipant).number} (Babak ${editingParticipant.stageName})`
                    : 'Belum diundi'}
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    Nomor undian melekat pada babak. Atur di Bank Soal &amp; Maqra → Nomor Undian.
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  3. Nama Lengkap Peserta *
                </label>
                <input
                  type="text"
                  required
                  value={partName}
                  onChange={(e) => setPartName(e.target.value)}
                  placeholder="Nama lengkap sesuai identitas"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  5. Jenis Kelamin *
                </label>
                <select
                  value={partGender}
                  onChange={(e) => setPartGender(e.target.value as 'Putra' | 'Putri')}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none"
                >
                  <option value="Putra">Putra</option>
                  <option value="Putri">Putri</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  4. Nama Ayah Kandung
                </label>
                <input
                  type="text"
                  value={partFatherName}
                  onChange={(e) => setPartFatherName(e.target.value)}
                  placeholder="Misal: H. Abdullah"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tanggal Lahir{' '}
                  {ageFromBirthDate(partBirthDate) !== undefined && (
                    <span className="font-normal text-slate-500">(usia {ageFromBirthDate(partBirthDate)} tahun)</span>
                  )}
                </label>
                <input
                  type="date"
                  value={partBirthDate}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setPartBirthDate(e.target.value)}
                  aria-label="Tanggal Lahir"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  8. Asal Pesantren / Sekolah / Instansi
                </label>
                <input
                  type="text"
                  value={partOriginInstitution}
                  onChange={(e) => setPartOriginInstitution(e.target.value)}
                  placeholder="Misal: PP Al-Munawwir"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  6. Kota / Kabupaten Asal
                </label>
                <input
                  type="text"
                  value={partOriginCity}
                  onChange={(e) => setPartOriginCity(e.target.value)}
                  placeholder="Misal: Kota Bandung"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  7. Daerah / Provinsi Asal
                </label>
                <input
                  type="text"
                  value={partOriginRegion}
                  onChange={(e) => setPartOriginRegion(e.target.value)}
                  placeholder="Misal: Jawa Barat"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  9. Grup / Kafilah *
                </label>
                <select
                  value={partKafilahId}
                  onChange={(e) => setPartKafilahId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none"
                >
                  {activeKafilahs.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} ({k.code})
                    </option>
                  ))}
                  {editingParticipant &&
                    !activeKafilahs.some((k) => k.id === editingParticipant.kafilahId) && (
                      <option value={editingParticipant.kafilahId}>
                        {editingParticipant.kafilahName} (Historis)
                      </option>
                    )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  10. Cabang Musabaqah (Master Data) *
                </label>
                <select
                  value={partBranchName}
                  onChange={(e) => setPartBranchName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none"
                >
                  {activeCabangList.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  {editingParticipant &&
                    !activeCabangList.some((c) => c.name === editingParticipant.branchName) && (
                      <option value={editingParticipant.branchName}>
                        {editingParticipant.branchName} (Historis)
                      </option>
                    )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  12. Babak Aktif (Master Data) *
                </label>
                <select
                  value={partStageName}
                  onChange={(e) => setPartStageName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none"
                >
                  {/* Hanya babak milik cabang terpilih (atau babak umum), tanpa nama kembar */}
                  {stagesForSelectedBranch.length === 0 && (
                    <option value="">Cabang ini belum punya babak</option>
                  )}
                  {stagesForSelectedBranch.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                  {editingParticipant &&
                    !stagesForSelectedBranch.includes(editingParticipant.stageName) && (
                      <option value={editingParticipant.stageName}>
                        {editingParticipant.stageName} (Historis)
                      </option>
                    )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  13. Status Peserta
                </label>
                <select
                  value={partStatus}
                  onChange={(e) =>
                    setPartStatus(
                      e.target.value as 'Menunggu' | 'Berlangsung' | 'Lolos' | 'Gugur' | 'Final'
                    )
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none"
                >
                  <option value="Menunggu">Menunggu</option>
                  <option value="Berlangsung">Berlangsung</option>
                  <option value="Lolos">Lolos</option>
                  <option value="Gugur">Gugur</option>
                  <option value="Final">Final</option>
                </select>
              </div>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              <span className="font-bold text-slate-800">15. Soal / Maqra Ditugaskan: </span>
              {editingParticipant
                ? editingParticipant.assignedMaqra || 'Belum Ditetapkan'
                : 'Penetapan maqra dilakukan melalui modul Bank Soal (undian acak Fisher-Yates atau penetapan manual per babak).'}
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
          footer={
            <div className="flex items-center justify-between">
              <div>
                {importValidation && importValidation.errors.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadImportErrorReport(importValidation.errors, 'Error_Import_Peserta_MTQ.xlsx')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Laporan Baris Error ({importValidation.errors.length})</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!importValidation || importValidation.validRows.length === 0 || isImporting}
                  onClick={handleCommitExcelImport}
                  data-testid="commit-participant-import-btn"
                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 rounded-lg"
                >
                  {isImporting
                    ? 'Mengimpor...'
                    : `Simpan ${importValidation?.validRows.length || 0} Baris Valid`}
                </button>
              </div>
            </div>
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
                    <div className="max-h-48 overflow-y-auto">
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
          footer={
            <div className="flex items-center justify-between">
              <div>
                {kafilahImportValidation && kafilahImportValidation.errors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => downloadImportErrorReport(kafilahImportValidation.errors, 'Error_Import_Grup_MTQ.xlsx')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Laporan Baris Error ({kafilahImportValidation.errors.length})</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsKafilahImportOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!kafilahImportValidation || kafilahImportValidation.validRows.length === 0 || isImportingKafilah}
                  onClick={handleCommitKafilahImport}
                  data-testid="commit-kafilah-import-btn"
                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 rounded-lg"
                >
                  {isImportingKafilah ? 'Mengimpor...' : `Impor ${kafilahImportValidation?.validRows.length || 0} Grup Valid`}
                </button>
              </div>
            </div>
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
                    <div className="max-h-48 overflow-y-auto">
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
    </div>
  );
};
