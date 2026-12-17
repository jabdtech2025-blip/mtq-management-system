/**
 * Tes konsistensi tampilan (audit UI/UX Des 2026): filter babak per cabang, label kafilah,
 * format potongan, stempel waktu WIB, dan pembatasan admin di Monitoring.
 */
import fs from 'fs';
import path from 'path';
import { stageNamesForBranch } from '../utils/stageOptions';
import { groupLabelOf, registrationTitleOf } from '../utils/groupLabel';
import { formatDeduction } from '../utils/numberFormat';
import { formatTimestampDisplay, nowWibLabel } from '../utils/dateTime';
import type { CompetitionStage } from '../types/mtq';

type Result = { name: string; success: boolean; details?: string };

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

export async function runUiConsistencyTests(): Promise<{ passed: number; failed: number; results: Result[] }> {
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

  // UI-01: 5 cabang × (Penyisihan, Final) → tiap nama tampil sekali; ikut cabang terpilih
  const branches = ['Marhalah Aliyah - Wonosobo', 'Marhalah Wustha', 'Tilawah Anak', 'Hifzh 1 Juz', 'Hifzh 5 Juz'];
  const stages = branches.flatMap((b, i) => [
    { id: `p${i}`, name: 'Penyisihan', branchName: b, order: 1 },
    { id: `f${i}`, name: 'Final', branchName: b, order: 2 }
  ]) as unknown as CompetitionStage[];
  stages.push({ id: 'x', name: 'Semifinal', branchName: 'Hifzh 5 Juz', order: 2 } as unknown as CompetitionStage);
  const all = stageNamesForBranch(stages, 'Semua Cabang');
  const allAlias = stageNamesForBranch(stages, 'ALL');
  const one = stageNamesForBranch(stages, 'Marhalah Aliyah - Wonosobo');
  assert(
    'UI-01. Filter Babak: satu nama babak tampil sekali & mengikuti cabang (5 cabang → Penyisihan, Final)',
    JSON.stringify(one) === JSON.stringify(['Penyisihan', 'Final']) &&
      all.filter((n) => n === 'Penyisihan').length === 1 &&
      all.includes('Semifinal') &&
      JSON.stringify(all) === JSON.stringify(allAlias),
    JSON.stringify({ all, one })
  );

  // UI-02: semua halaman dengan filter Babak memakai fungsi bersama
  const pages = [
    'src/components/kafilah/KafilahPesertaView.tsx',
    'src/components/rekap/RekapNilaiView.tsx',
    'src/components/penilaian/PenilaianHakimListView.tsx',
    'src/components/stages/HasilKelulusanView.tsx',
    'src/components/bankSoal/BankSoalView.tsx'
  ];
  const missing = pages.filter((p) => !read(p).includes('stageNamesForBranch'));
  const kafilahSrc = read('src/components/kafilah/KafilahPesertaView.tsx');
  assert(
    'UI-02. Lima halaman memakai daftar babak per cabang; Kafilah & Peserta tidak lagi memetakan semua babak mentah',
    missing.length === 0 && !/\{stages\.map\(\(s\) => \(\s*<option key=\{s\.id\} value=\{s\.name\}>/.test(kafilahSrc),
    missing.join(', ')
  );

  // UI-03: label kafilah seragam
  assert(
    'UI-03. Label kelompok: bawaan "Kafilah", "Kafilah / Utusan" → "Kafilah", judul menu "Kafilah & Peserta"',
    groupLabelOf(undefined) === 'Kafilah' &&
      groupLabelOf({ groupLabel: 'Kafilah / Utusan' }) === 'Kafilah' &&
      groupLabelOf({ groupLabel: 'Utusan' }) === 'Utusan' &&
      registrationTitleOf({ groupLabel: '' }) === 'Kafilah & Peserta'
  );
  const uiFiles = [
    'src/components/layout/Sidebar.tsx',
    'src/components/layout/TopHeader.tsx',
    'src/hooks/useDocumentMeta.ts',
    'src/components/rekap/RekapNilaiView.tsx',
    'src/components/kafilah/KafilahPesertaView.tsx'
  ];
  const leftovers = uiFiles.filter((f) => /Grup & Peserta|Semua Grup|'Kafilah \/ Utusan'/.test(read(f)));
  assert('UI-04. Tidak ada lagi teks "Grup & Peserta" / "Semua Grup" di menu, judul, dan filter', leftovers.length === 0, leftovers.join(', '));

  // UI-05: tanda minus & nol
  assert(
    'UI-05. Potongan: "−0.50" (tanda minus asli), nol "0.00" tanpa minus',
    formatDeduction(0.5) === '−0.50' && formatDeduction(0) === '0.00' && formatDeduction(-1) === '−1.00' && formatDeduction(undefined) === '0.00'
  );

  // UI-06: stempel waktu WIB
  const legacy = formatTimestampDisplay('2025-05-12 08:30:15 WIB');
  const iso = formatTimestampDisplay('2026-12-15T07:07:00Z');
  const now = nowWibLabel();
  assert(
    'UI-06. Waktu Log: "2025-05-12 08:30:15 WIB" terbaca (bukan "—"), ISO UTC → WIB, waktu sekarang berisi tanggal',
    /12 Mei 2025, 08\.30 WIB/.test(legacy) && /15 Des 2026, 14\.07 WIB/.test(iso) && /\d{4}, \d{2}\.\d{2} WIB$/.test(now),
    JSON.stringify({ legacy, iso, now })
  );

  // UI-07: admin hanya melihat di Monitoring
  const mon = read('src/components/penilaian/PenilaianHakimListView.tsx');
  assert(
    'UI-07. Monitoring: admin dapat "Lihat Lembar" untuk semua peserta bermaqra (termasuk belum dinilai), tanpa Mulai/Lanjut Menilai, + keterangan hanya melihat',
    (() => {
      const m = mon.match(/if \(!isJudgeUser\) \{([\s\S]*?)\n {4}\}/);
      const adminBranch = m ? m[1] : '';
      return (
        adminBranch.includes('Lihat Lembar') &&
        adminBranch.includes('Maqra belum ditetapkan') &&
        !adminBranch.includes('Belum ada nilai') &&
        !adminBranch.includes('isFinal || isInProgress) {') &&
        !/Mulai Menilai|Lanjut Menilai/.test(adminBranch) &&
        mon.includes('monitoring-view-only-note')
      );
    })()
  );

  // UI-08: tabel lebar memakai pembungkus dengan kolom aksi menempel
  const tableFiles = [
    'src/components/activityLog/ActivityLogView.tsx',
    'src/components/bankSoal/BankSoalView.tsx',
    'src/components/kafilah/KafilahPesertaView.tsx',
    'src/components/masterData/MasterDataView.tsx',
    'src/components/penilaian/PenilaianHakimListView.tsx',
    'src/components/stages/HasilKelulusanView.tsx',
    'src/components/users/UserManagementView.tsx'
  ];
  const noScroll = tableFiles.filter((f) => !read(f).includes('<TableScroll'));
  const css = read('src/index.css');
  assert(
    'UI-08. Tabel aksi memakai TableScroll (kolom aksi menempel) & tab tidak memunculkan scrollbar vertikal',
    noScroll.length === 0 && css.includes("[data-sticky-last='true']") && read('src/components/ui/Tabs.tsx').includes('overflow-y-hidden'),
    noScroll.join(', ')
  );

  return { passed, failed, results };
}
