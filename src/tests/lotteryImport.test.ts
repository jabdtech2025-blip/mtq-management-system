/**
 * Tes impor Nomor Undian (Bank Soal & Maqra → Import → Import Nomor Undian).
 */
import {
  buildLotteryTemplateRows,
  LOTTERY_IMPORT_HEADERS,
  parseWorkbookToRows,
  validateLotteryImportRows
} from '../utils/excelHelper';
import type { CabangItem, Participant, StageItem, StageParticipation } from '../types/mtq';

type Result = { name: string; success: boolean; details?: string };

const T = 'tenant-uji';
const cabangList = [
  { id: 'c-tlw', name: 'Tilawah Dewasa Putra', code: 'TLW-DP', status: 'Aktif' },
  { id: 'c-hfz', name: 'Hifzh 5 Juz', code: 'HFZ-5', status: 'Aktif' }
] as unknown as CabangItem[];

const stages = [
  { id: 's-tlw-pny', tenantId: T, name: 'Penyisihan', branchId: 'c-tlw', branchName: 'Tilawah Dewasa Putra', isFinalized: false },
  { id: 's-tlw-fin', tenantId: T, name: 'Final', branchId: 'c-tlw', branchName: 'Tilawah Dewasa Putra', isFinalized: false },
  { id: 's-hfz-pny', tenantId: T, name: 'Penyisihan', branchId: 'c-hfz', branchName: 'Hifzh 5 Juz', isFinalized: true }
] as unknown as StageItem[];

const participants = [
  { id: 'p1', tenantId: T, participantId: 'PST-001', name: 'Ahmad Fauzi', kafilahName: 'Banyumas' },
  { id: 'p2', tenantId: T, participantId: 'PST-002', name: 'Budi Santoso', kafilahName: 'Cilacap' },
  { id: 'p3', tenantId: T, participantId: 'PST-003', name: 'Muhammad Ali', kafilahName: 'Purbalingga' },
  { id: 'p4', tenantId: T, participantId: 'PST-004', name: 'Muhammad Ali', kafilahName: 'Kebumen' },
  { id: 'p5', tenantId: T, participantId: 'PST-005', name: 'Hasan Basri', kafilahName: 'Banyumas' }
] as unknown as Participant[];

const sp = (id: string, participantId: string, stageId: string, lotteryNumber = ''): StageParticipation =>
  ({ id, tenantId: T, participantId, stageId, stageName: '', branchName: 'Tilawah Dewasa Putra', lotteryNumber } as unknown as StageParticipation);

const stageParticipations: StageParticipation[] = [
  sp('sp1', 'p1', 's-tlw-pny'),
  sp('sp2', 'p2', 's-tlw-pny', '07'),
  sp('sp3', 'p3', 's-tlw-pny'),
  sp('sp4', 'p4', 's-tlw-pny'),
  sp('sp5', 'p1', 's-tlw-fin', '03'),
  sp('sp6', 'p5', 's-hfz-pny', '01')
];

const ctx = { cabangList, stages, stageParticipations, participants, tenantId: T };
const row = (cabang: string, babak: string, id: string, nama: string, nomor: string | number, n: number) => ({
  Cabang: cabang,
  Babak: babak,
  ID_Peserta: id,
  Nama_Lengkap: nama,
  Nomor_Undian: nomor,
  __excelRow: n
});

export async function runLotteryImportTests(): Promise<{ passed: number; failed: number; results: Result[] }> {
  const results: Result[] = [];
  let passed = 0;
  let failed = 0;
  const assert = (name: string, cond: boolean, details?: string) => {
    if (cond) {
      passed++;
      results.push({ name, success: true });
    } else {
      failed++;
      results.push({ name, success: false, details: details || 'Assertion failed' });
    }
  };

  // LI-01: cocok lewat ID_Peserta, angka disamakan lebarnya (1 → 01)
  {
    const r = validateLotteryImportRows([row('Tilawah Dewasa Putra', 'Penyisihan', 'pst-001', '', 1, 2)], ctx);
    const v = r.validRows[0];
    assert(
      'LI-01. Cocok lewat ID_Peserta (tanpa beda huruf besar/kecil) & angka 1 menjadi 01',
      r.validRows.length === 1 && v.stageParticipationId === 'sp1' && v.lotteryNumber === '01' && v.previousNumber === '',
      JSON.stringify(r.errors)
    );
  }

  // LI-02: nomor kosong dilewati; nomor sama dengan sekarang tidak disimpan
  {
    const r = validateLotteryImportRows(
      [
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-001', 'Ahmad Fauzi', '', 2),
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-002', 'Budi Santoso', '7', 3)
      ],
      ctx
    );
    assert(
      'LI-02. Nomor kosong dilewati & nomor yang sama dengan sekarang (7 = 07) tidak dihitung perubahan',
      r.skippedBlankCount === 1 && r.unchangedCount === 1 && r.validRows.length === 0 && r.errors.length === 0 && r.totalRows === 2,
      JSON.stringify({ s: r.skippedBlankCount, u: r.unchangedCount, v: r.validRows.length, e: r.errors })
    );
  }

  // LI-03: nomor kembar di dalam berkas → kedua baris ditolak
  {
    const r = validateLotteryImportRows(
      [
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-001', '', '05', 2),
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-003', '', '5', 3)
      ],
      ctx
    );
    assert(
      'LI-03. Nomor kembar di berkas (05 dan 5) → kedua baris ditolak',
      r.validRows.length === 0 && r.errors.length === 2 && r.errors.every((e) => /lebih dari satu peserta/.test(e.reasons.join(' '))),
      JSON.stringify(r.errors)
    );
  }

  // LI-04: kembar dengan nomor lama peserta yang tidak ada di berkas
  {
    const r = validateLotteryImportRows([row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-001', '', '07', 2)], ctx);
    assert(
      'LI-04. Nomor yang sudah dipakai peserta lain di babak itu (Budi, 07) ditolak',
      r.validRows.length === 0 && /sudah dipakai Budi Santoso/.test(r.errors[0]?.reasons.join(' ') || ''),
      JSON.stringify(r.errors)
    );
  }

  // LI-05: tukar nomor antar peserta dalam satu berkas diperbolehkan
  {
    const r = validateLotteryImportRows(
      [
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-001', '', '07', 2),
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-002', '', '01', 3)
      ],
      ctx
    );
    assert('LI-05. Tukar nomor antar peserta dalam satu berkas diterima', r.validRows.length === 2 && r.errors.length === 0, JSON.stringify(r.errors));
  }

  // LI-06: babak yang sudah disahkan terkunci
  {
    const r = validateLotteryImportRows([row('Hifzh 5 Juz', 'Penyisihan', 'PST-005', '', '02', 2)], ctx);
    assert(
      'LI-06. Babak yang sudah disahkan ditolak (nomor undian terkunci)',
      r.validRows.length === 0 && /sudah disahkan/.test(r.errors[0]?.reasons.join(' ') || ''),
      JSON.stringify(r.errors)
    );
  }

  // LI-07: pencocokan nama bila ID kosong; nama kembar ditolak; ID tidak terdaftar ditolak
  {
    const r = validateLotteryImportRows(
      [
        row('Tilawah Dewasa Putra', 'Penyisihan', '', 'ahmad fauzi', '10', 2),
        row('Tilawah Dewasa Putra', 'Penyisihan', '', 'Muhammad Ali', '11', 3),
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-999', '', '12', 4)
      ],
      ctx
    );
    const reasons = r.errors.map((e) => e.reasons.join(' ')).join(' | ');
    assert(
      'LI-07. ID kosong → cocok lewat nama; nama kembar & ID tidak terdaftar ditolak',
      r.validRows.length === 1 &&
        r.validRows[0].stageParticipationId === 'sp1' &&
        /lebih dari satu peserta di babak ini/.test(reasons) &&
        /PST-999/.test(reasons),
      reasons
    );
  }

  // LI-08: nomor berhuruf dibiarkan apa adanya; format salah ditolak
  {
    const r = validateLotteryImportRows(
      [
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-001', '', 'A-1', 2),
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-003', '', '1', 3),
        row('Tilawah Dewasa Putra', 'Penyisihan', 'PST-004', '', '12/3', 4)
      ],
      ctx
    );
    const nums = r.validRows.map((v) => v.lotteryNumber).sort();
    assert(
      'LI-08. Bila ada nomor berhuruf, nomor tidak diubah (A-1, 1); format salah (12/3) ditolak',
      JSON.stringify(nums) === JSON.stringify(['1', 'A-1']) && r.errors.length === 1 && /tidak valid/.test(r.errors[0].reasons.join(' ')),
      JSON.stringify({ nums, e: r.errors })
    );
  }

  // LI-09: cabang/babak tidak dikenal; peserta dua kali di berkas; beberapa babak sekaligus
  {
    const r = validateLotteryImportRows(
      [
        row('Cabang Fiktif', 'Penyisihan', 'PST-001', '', '01', 2),
        row('Tilawah Dewasa Putra', 'Semifinal', 'PST-001', '', '01', 3),
        row('Tilawah Dewasa Putra', 'Final', 'PST-001', '', '1', 4),
        row('Tilawah Dewasa Putra', 'Final', 'PST-001', '', '2', 5),
        row('TLW-DP', 'Penyisihan', 'PST-003', '', '9', 6)
      ],
      ctx
    );
    const reasons = r.errors.map((e) => e.reasons.join(' ')).join(' | ');
    assert(
      'LI-09. Cabang/babak tidak dikenal & peserta ganda ditolak; kode cabang dikenali; multi-babak',
      r.validRows.length === 2 &&
        new Set(r.validRows.map((v) => v.stageId)).size === 2 &&
        /tidak ditemukan di Master Data/.test(reasons) &&
        /tidak memiliki babak "Semifinal"/.test(reasons) &&
        /sudah ada di baris #4/.test(reasons),
      reasons
    );
  }

  // LI-10: template berisi babak yang belum disahkan, bisa disaring, berurutan nomor
  {
    const all = buildLotteryTemplateRows({ stages, stageParticipations, participants, tenantId: T });
    const onlyPny = buildLotteryTemplateRows({ stages, stageParticipations, participants, tenantId: T, branchName: 'Tilawah Dewasa Putra', stageName: 'Penyisihan' });
    assert(
      'LI-10. Template: babak disahkan tidak ikut, penyaring cabang/babak, nomor lama ikut terisi',
      all.length === 5 &&
        !all.some((r) => r.Cabang === 'Hifzh 5 Juz') &&
        onlyPny.length === 4 &&
        onlyPny[0].Nomor_Undian === '07' &&
        all.some((r) => r.Babak === 'Final' && r.Nomor_Undian === '03'),
      JSON.stringify({ all: all.length, pny: onlyPny })
    );
  }

  // LI-11: berkas .xlsx sungguhan (angka 1 tersimpan sebagai angka oleh Excel) & CSV titik koma
  {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Template_Nomor_Undian');
    ws.addRow(['Cabang', 'Babak', 'ID_Peserta', 'Nama_Lengkap', 'Grup', 'Nomor_Undian']);
    ws.addRow(['Tilawah Dewasa Putra', 'Penyisihan', 'PST-001', 'Ahmad Fauzi', 'Banyumas', 1]);
    ws.addRow(['Tilawah Dewasa Putra', 'Penyisihan', 'PST-003', 'Muhammad Ali', 'Purbalingga', 12]);
    const ref = wb.addWorksheet('Referensi_Cabang_Babak');
    ref.addRow(['Cabang', 'Babak']);
    ref.addRow(['Tilawah Dewasa Putra', 'Penyisihan']);
    const buf = new Uint8Array(await wb.xlsx.writeBuffer());
    const xRows = await parseWorkbookToRows(buf, LOTTERY_IMPORT_HEADERS);
    const xr = validateLotteryImportRows(xRows, ctx);

    const csv = 'Cabang;Babak;ID_Peserta;Nama_Lengkap;Nomor_Undian\nTilawah Dewasa Putra;Final;PST-001;Ahmad Fauzi;04\n';
    const cRows = await parseWorkbookToRows(new TextEncoder().encode(csv), LOTTERY_IMPORT_HEADERS);
    const cr = validateLotteryImportRows(cRows, ctx);
    assert(
      'LI-11. Berkas .xlsx (sheet referensi diabaikan, 1 → 01, nomor baris Excel benar) & CSV titik koma terbaca',
      JSON.stringify(xr.validRows.map((v) => v.lotteryNumber)) === JSON.stringify(['01', '12']) &&
        xr.validRows[1].rowNumber === 3 &&
        cr.validRows.length === 1 &&
        cr.validRows[0].stageId === 's-tlw-fin' &&
        cr.validRows[0].lotteryNumber === '04',
      JSON.stringify({ x: xr.validRows, xe: xr.errors, c: cr.validRows, ce: cr.errors })
    );
  }

  return { passed, failed, results };
}
