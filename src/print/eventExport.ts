/**
 * "Semua data acara" dalam satu berkas Excel, untuk arsip panitia.
 * Lembar: Ringkasan, Kafilah, Peserta, Babak, Nomor & Maqra, Nilai Hakim, Hasil Babak, Log Aktivitas.
 */
import type {
  ActivityLogItem,
  CompetitionStage,
  ErrorCategory,
  JudgeAssessment,
  Kafilah,
  Participant,
  StageParticipation,
  Tenant
} from '../types/mtq';
import { exportFilename, exportSheetsExcel, ExportSheet } from '../utils/excelHelper';
import { formatDateTimeWIB } from '../utils/dateTime';

const r2 = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(2)) : '');

export interface EventExportData {
  tenant: Tenant;
  kafilahs: Kafilah[];
  participants: Participant[];
  stages: CompetitionStage[];
  stageParticipations: StageParticipation[];
  assessments: JudgeAssessment[];
  errorCategories: ErrorCategory[];
  activityLogs: ActivityLogItem[];
}

export function buildEventSheets(d: EventExportData): ExportSheet[] {
  const tid = d.tenant.id;
  const kafilahs = d.kafilahs.filter((k) => k.tenantId === tid);
  const participants = d.participants.filter((p) => p.tenantId === tid);
  const stages = d.stages.filter((s) => s.tenantId === tid).sort((a, b) => a.order - b.order || a.branchName.localeCompare(b.branchName, 'id'));
  const sps = d.stageParticipations.filter((sp) => sp.tenantId === tid);
  const assessments = d.assessments.filter((a) => a.tenantId === tid);
  const logs = d.activityLogs.filter((l) => l.tenantId === tid);
  const pById = new Map(participants.map((p) => [p.id, p]));
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const catName = new Map(d.errorCategories.map((c) => [c.id, c.name]));
  const fields = Array.from(new Set(assessments.flatMap((a) => Object.keys(a.fieldScores || {})))).sort((a, b) => a.localeCompare(b, 'id'));

  const ringkasan: ExportSheet = {
    name: 'Ringkasan',
    rows: [
      ['Keterangan', 'Isi'],
      ['Penyelenggara', d.tenant.name],
      ['Kode', d.tenant.code],
      ['Nama acara', d.tenant.eventName || ''],
      ['Wilayah', d.tenant.region || ''],
      ['Edisi', d.tenant.edition || ''],
      ['Periode', d.tenant.period || ''],
      ['Jumlah kafilah', kafilahs.length],
      ['Jumlah peserta', participants.length],
      ['Jumlah babak', stages.length],
      ['Lembar nilai hakim', assessments.length],
      ['Diunduh', formatDateTimeWIB(new Date().toISOString())]
    ]
  };

  const kafilahSheet: ExportSheet = {
    name: 'Kafilah',
    rows: [
      ['Kode', 'Nama', 'Wilayah', 'Kontak', 'Telepon', 'Jumlah Peserta', 'Status'],
      ...kafilahs.map((k) => [
        k.code,
        k.name,
        k.region,
        k.contactPerson,
        k.contactPhone,
        participants.filter((p) => p.kafilahId === k.id).length,
        k.status
      ])
    ],
    textColumns: [1, 5]
  };

  const pesertaSheet: ExportSheet = {
    name: 'Peserta',
    rows: [
      ['ID Peserta', 'No. Urut', 'Nama', 'Nama Ayah', 'Tanggal Lahir', 'Jenis Kelamin', 'Kafilah', 'Cabang', 'Asal Kota/Kab.', 'Asal Provinsi', 'Lembaga Asal', 'Verifikasi', 'Status'],
      ...participants
        .slice()
        .sort((a, b) => a.branchName.localeCompare(b.branchName, 'id') || a.participantId.localeCompare(b.participantId, 'id'))
        .map((p) => [
          p.participantId,
          p.adminSequenceNumber || '',
          p.name,
          p.fatherName || '',
          p.birthDate || '',
          p.gender,
          p.kafilahName,
          p.branchName,
          p.originCity || '',
          p.originRegion || '',
          p.originInstitution || '',
          p.verificationStatus || 'Diverifikasi',
          p.status
        ])
    ],
    textColumns: [1, 2]
  };

  const babakSheet: ExportSheet = {
    name: 'Babak',
    rows: [
      ['Urutan', 'Babak', 'Cabang', 'Status', 'Kuota Lolos', 'Jumlah Juara', 'Disahkan', 'Waktu Pengesahan'],
      ...stages.map((s) => [
        s.order,
        s.name,
        s.branchName,
        s.status,
        s.qualificationQuota,
        s.championCount ?? '',
        s.isFinalized ? 'Ya' : 'Belum',
        s.finalizedAt ? formatDateTimeWIB(s.finalizedAt) : ''
      ])
    ]
  };

  const spSorted = sps
    .slice()
    .sort((a, b) => {
      const sa = stageById.get(a.stageId);
      const sb = stageById.get(b.stageId);
      return (
        (sa?.order ?? 0) - (sb?.order ?? 0) ||
        a.branchName.localeCompare(b.branchName, 'id') ||
        String(a.lotteryNumber).localeCompare(String(b.lotteryNumber), 'id', { numeric: true })
      );
    });

  const maqraSheet: ExportSheet = {
    name: 'Nomor & Maqra',
    rows: [
      ['Babak', 'Cabang', 'No. Undian', 'ID Peserta', 'Nama', 'Kafilah', 'Maqra', 'Halaman'],
      ...spSorted.flatMap((sp) => {
        const p = pById.get(sp.participantId);
        const items = sp.assignedQuestions && sp.assignedQuestions.length > 0 ? sp.assignedQuestions : null;
        const base = [sp.stageName, sp.branchName, sp.lotteryNumber || '', p?.participantId || '', p?.name || '', p?.kafilahName || ''];
        if (!items) return [[...base, sp.assignedMaqra || '', sp.pageNumber || '']];
        return items.map((q) => [
          ...base,
          q.title,
          q.pageStart && q.pageEnd && q.pageEnd !== q.pageStart ? `${q.pageStart}–${q.pageEnd}` : q.pageNumber || ''
        ]);
      })
    ],
    textColumns: [3, 4]
  };

  const spById = new Map(sps.map((sp) => [sp.id, sp]));
  const nilaiSheet: ExportSheet = {
    name: 'Nilai Hakim',
    rows: [
      ['Babak', 'Cabang', 'No. Undian', 'ID Peserta', 'Nama', 'Maqra', 'Hakim', 'Bidang', 'Status', ...fields, 'Total Potongan', 'Nilai', 'Rincian Kesalahan', 'Catatan', 'Waktu Dikunci'],
      ...assessments
        .slice()
        .sort((a, b) => a.stageName.localeCompare(b.stageName, 'id') || a.participantId.localeCompare(b.participantId) || a.judgeName.localeCompare(b.judgeName, 'id'))
        .map((a) => {
          const sp = spById.get(a.stageParticipationId);
          const p = pById.get(a.participantId);
          const q = sp?.assignedQuestions?.find((x) => x.questionId === a.questionId);
          const errors = Object.entries(a.errorCounts || {})
            .filter(([, n]) => n > 0)
            .map(([id, n]) => `${catName.get(id) || id}: ${n}`)
            .join('; ');
          return [
            a.stageName,
            sp?.branchName || p?.branchName || '',
            sp?.lotteryNumber || '',
            p?.participantId || '',
            p?.name || '',
            q?.title || sp?.assignedMaqra || '',
            a.judgeName,
            a.judgeField,
            a.status === 'finalized' ? 'Dikunci' : a.status === 'in_progress' ? 'Berlangsung' : 'Belum mulai',
            ...fields.map((f) => r2(a.fieldScores?.[f])),
            r2(a.totalDeductions),
            r2(a.finalScore),
            errors,
            a.note || '',
            a.finalizedAt ? formatDateTimeWIB(a.finalizedAt) : ''
          ];
        })
    ],
    textColumns: [3, 4]
  };

  const hasilSheet: ExportSheet = {
    name: 'Hasil Babak',
    rows: [
      ['Babak', 'Cabang', 'Peringkat', 'No. Undian', 'ID Peserta', 'Nama', 'Kafilah', 'Nilai Akhir', 'Lolos', 'Juara', 'Keterangan', 'Disahkan'],
      ...spSorted
        .slice()
        .sort((a, b) => {
          const sa = stageById.get(a.stageId);
          const sb = stageById.get(b.stageId);
          return (
            (sa?.order ?? 0) - (sb?.order ?? 0) ||
            a.branchName.localeCompare(b.branchName, 'id') ||
            (a.rank ?? 9999) - (b.rank ?? 9999)
          );
        })
        .map((sp) => {
          const p = pById.get(sp.participantId);
          const st = stageById.get(sp.stageId);
          return [
            sp.stageName,
            sp.branchName,
            sp.rank ?? '',
            sp.lotteryNumber || '',
            p?.participantId || '',
            p?.name || '',
            p?.kafilahName || '',
            r2(sp.finalScore ?? null),
            st?.isFinalized ? (sp.isQualified ? 'Ya' : 'Tidak') : '',
            sp.championTitle || (sp.championRank ? `Juara ${sp.championRank}` : ''),
            sp.qualificationReason || '',
            st?.isFinalized ? 'Ya' : 'Belum'
          ];
        })
    ],
    textColumns: [4, 5]
  };

  const logSheet: ExportSheet = {
    name: 'Log Aktivitas',
    rows: [
      ['Waktu', 'Jenis', 'Judul', 'Keterangan', 'Oleh'],
      ...logs
        .slice()
        .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)))
        .map((l) => [formatDateTimeWIB(l.timestamp), l.type, l.title, l.description, l.actorName || ''])
    ]
  };

  return [ringkasan, kafilahSheet, pesertaSheet, babakSheet, maqraSheet, nilaiSheet, hasilSheet, logSheet];
}

export async function exportEventWorkbook(d: EventExportData): Promise<void> {
  await exportSheetsExcel(buildEventSheets(d), exportFilename('Data_Acara', d.tenant.code));
}
