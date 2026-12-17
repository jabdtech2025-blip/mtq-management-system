/**
 * Tes v1.2.2: Rekap Nilai (kolom Hasil tidak menempel, lebar penuh, status jujur, babak disahkan
 * tanpa penugasan hakim) dan swipe ganti halaman mushaf di lembar hakim (arah mushaf).
 */
import fs from 'fs';
import path from 'path';
import {
  decideMushafSwipe,
  mushafKeyToPageTurn,
  turnMushafPage
} from '../utils/mushafPageTurn';
import { getStageCompletion, resolveFinalizedStageJudgeIds } from '../services/completion';
import { progressTone } from '../components/ui/StatusPill';
import type { JudgeAssessment, Participant, StageParticipation } from '../types/mtq';

type Result = { name: string; success: boolean; details?: string };

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

export async function runRekapSwipeTests(): Promise<{ passed: number; failed: number; results: Result[] }> {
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

  // RS-01: arah swipe mengikuti mushaf dan tidak bentrok dengan scroll/zoom
  const base = { dy: 4, durationMs: 250, scrollLeft: 0, maxScrollLeft: 0 };
  const cases: Array<[string, ReturnType<typeof decideMushafSwipe>, ReturnType<typeof decideMushafSwipe>]> = [
    ['geser kanan 100px', decideMushafSwipe({ ...base, dx: 100 }), 'next'],
    ['geser kiri 100px', decideMushafSwipe({ ...base, dx: -100 }), 'prev'],
    ['sentuhan pendek', decideMushafSwipe({ ...base, dx: 30 }), null],
    ['scroll ke bawah (miring)', decideMushafSwipe({ ...base, dx: 80, dy: 120 }), null],
    ['geser lambat', decideMushafSwipe({ ...base, dx: 120, durationMs: 1500 }), null],
    ['diperbesar, belum di tepi kiri', decideMushafSwipe({ ...base, dx: 120, scrollLeft: 200, maxScrollLeft: 400 }), null],
    ['diperbesar, mentok tepi kiri', decideMushafSwipe({ ...base, dx: 120, scrollLeft: 0, maxScrollLeft: 400 }), 'next'],
    ['diperbesar, belum di tepi kanan', decideMushafSwipe({ ...base, dx: -120, scrollLeft: 100, maxScrollLeft: 400 }), null],
    ['diperbesar, mentok tepi kanan', decideMushafSwipe({ ...base, dx: -120, scrollLeft: 400, maxScrollLeft: 400 }), 'prev']
  ];
  const wrong = cases.filter(([, got, want]) => got !== want).map(([n, got, want]) => `${n}: ${got} (harus ${want})`);
  assert('RS-01. Swipe arah mushaf (kanan = berikutnya), aman untuk scroll tegak, geser lambat, dan zoom', wrong.length === 0, wrong.join('; '));

  // RS-02: keyboard & batas halaman
  assert(
    'RS-02. Tombol ← = halaman berikutnya, → = sebelumnya; halaman dibatasi 1..604',
    mushafKeyToPageTurn('ArrowLeft') === 'next' &&
      mushafKeyToPageTurn('ArrowRight') === 'prev' &&
      mushafKeyToPageTurn('ArrowUp') === null &&
      turnMushafPage(140, 'next') === 141 &&
      turnMushafPage(140, 'prev') === 139 &&
      turnMushafPage(604, 'next') === 604 &&
      turnMushafPage(1, 'prev') === 1
  );

  // RS-03: babak disahkan tanpa penugasan hakim → kelengkapan dari hakim yang mengunci lembar
  const tenantId = 't1';
  const mkP = (i: number): Participant =>
    ({
      id: `p${i}`, tenantId, participantId: `P-${i}`, name: `Peserta ${i}`, kafilahId: 'k', kafilahName: 'K',
      branchId: 'b1', branchName: 'Cabang A', gender: 'Putra', lotteryNumber: `${i}`, questionId: `q${i}`,
      assignedMaqra: 'Maqra', pageNumber: 1, stageName: 'Penyisihan', stageId: 's1', status: 'Menunggu'
    }) as unknown as Participant;
  const parts = [1, 2, 3].map(mkP);
  const sps = parts.map(
    (p) =>
      ({
        id: `sp-${p.id}`, tenantId, participantId: p.id, stageId: 's1', stageName: 'Penyisihan',
        branchId: 'b1', branchName: 'Cabang A', status: 'Lengkap',
        assignedQuestions: [{ id: `am-${p.id}`, questionId: p.questionId, title: 'Maqra' }]
      }) as unknown as StageParticipation
  );
  const asms = parts.flatMap((p) =>
    ['j1', 'j2'].map(
      (j) =>
        ({
          id: `a-${p.id}-${j}`, tenantId, participantId: p.id, judgeId: j, stageId: 's1', stageName: 'Penyisihan',
          stageParticipationId: `sp-${p.id}`, assignedMaqraId: `am-${p.id}`, questionId: p.questionId,
          status: 'finalized', finalScore: 95, totalDeductions: 5
        }) as unknown as JudgeAssessment
    )
  );
  const common = {
    tenantId, stageId: 's1', stageName: 'Penyisihan', branchId: 'b1', branchName: 'Cabang A',
    participations: sps, participants: parts, assessments: asms, judgeAssignments: []
  };
  const running = getStageCompletion(common);
  const finalized = getStageCompletion({ ...common, stageFinalized: true });
  const judgeIds = resolveFinalizedStageJudgeIds({ tenantId, stageId: 's1', stageName: 'Penyisihan', participantId: 'p1', assessments: asms });
  assert(
    'RS-03. Babak disahkan tanpa penugasan hakim: kelengkapan N/N dari lembar terkunci; babak berjalan tetap wajib penugasan',
    running.completedParticipantsCount === 0 &&
      finalized.completedParticipantsCount === 3 &&
      finalized.totalParticipantsCount === 3 &&
      judgeIds.length === 2,
    `berjalan ${running.completedParticipantsCount}, disahkan ${finalized.completedParticipantsCount}/${finalized.totalParticipantsCount}, hakim ${judgeIds.join(',')}`
  );

  // RS-04: Rekap — tidak ada kolom menempel di kanan, lebar penuh, status jujur, maqra tidak terpotong
  const rekap = read('src/components/rekap/RekapNilaiView.tsx');
  const masterData = read('src/components/masterData/MasterDataView.tsx');
  assert(
    'RS-04. Rekap: kolom Hasil tidak menempel, tanpa batas 1280px, status "Hakim belum ditugaskan", nama maqra tidak terpotong',
    !rekap.includes('md:right-') &&
      !rekap.includes('Math.min(1280') &&
      rekap.includes("'Hakim belum ditugaskan'") &&
      rekap.includes('data-testid="rekap-scroll-hint"') &&
      !rekap.includes('leading-snug truncate" title={maqraFullLabel(q)}') &&
      rekap.includes('md:sticky left-0') &&
      rekap.includes('md:sticky left-[56px]') &&
      masterData.includes('stageFinalized: Boolean(stg.isFinalized)') &&
      progressTone('Hakim belum ditugaskan') === 'amber'
  );

  // RS-05: Lembar hakim — swipe hanya di alat Geser, tombol kiri = berikutnya
  const sheet = read('src/components/penilaian/PenilaianDualPanelView.tsx');
  const nextBtn = sheet.indexOf("onClick={() => turnPage('next')}");
  const prevBtn = sheet.indexOf("onClick={() => turnPage('prev')}");
  const leftIcon = sheet.indexOf('<ChevronLeft', nextBtn);
  assert(
    'RS-05. Lembar hakim: swipe hanya saat alat Geser, tombol ‹ (kiri) = halaman berikutnya, tombol › = sebelumnya',
    nextBtn > 0 && prevBtn > nextBtn && leftIcon > nextBtn && leftIcon < prevBtn &&
      sheet.includes("if (!el || activeTool !== 'scroll') return;") &&
      sheet.includes("addEventListener('touchend'")
  );

  return { passed, failed, results };
}
