/**
 * Tes v1.2.4 (Tahap 1): pemuatan data bertahap (tanpa batas 1.000 baris), Hasil & Kelulusan
 * memakai satu sumber (server), peringatan hakim yang belum mengunci, nilai sementara lembar draf,
 * dan tampilan Rekap (angka draf krem, rata tengah).
 */
import fs from 'fs';
import path from 'path';
import { fetchAllRows } from '../services/supabaseDataService';
import { mergeServerRankings, parseServerRankings } from '../services/serverRankingMerge';
import { collectJudgeLockStatus } from '../utils/unsavedSheets';
import { withDraftFieldScores, calculateAssessmentScore } from '../services/scoringEngine';
import { OFFICIAL_SENI_BACA_RUBRIC } from '../services/competitionRules';
import { INITIAL_ERROR_CATEGORIES } from '../data/mockData';
import type { EvaluatedParticipantStage } from '../services/rankingService';
import type { JudgeAssessment, JudgeAssignment, Participant, StageParticipation, User } from '../types/mtq';

type Result = { name: string; success: boolean; details?: string };
const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

export async function runTahap1Tests(): Promise<{ passed: number; failed: number; results: Result[] }> {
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

  // TL-01: 2.780 baris dengan batas server 1.000 per permintaan tetap termuat semua, tanpa ganda
  {
    const all = Array.from({ length: 2780 }, (_, i) => ({ id: `r${String(i).padStart(5, '0')}` }));
    const calls: Array<[number, number]> = [];
    const makeQuery = () => ({
      range: async (from: number, to: number) => {
        calls.push([from, to]);
        return { data: all.slice(from, Math.min(to + 1, from + 1000)), error: null };
      }
    });
    const res = await fetchAllRows(makeQuery);
    const ids = new Set((res.data || []).map((r) => r.id));
    let failAt = 0;
    const failing = await fetchAllRows(() => ({
      range: async (from: number) => {
        failAt += 1;
        return failAt === 2 ? { data: null, error: { message: 'putus' } } : { data: all.slice(from, from + 1000), error: null };
      }
    }));
    assert(
      'TL-01. Pemuatan bertahap: 2.780 lembar termuat semua (3 halaman, tanpa ganda); gagal di tengah dilaporkan sebagai galat, bukan data terpotong',
      res.error === null && res.data?.length === 2780 && ids.size === 2780 && calls.length === 3 && failing.data === null && failing.error?.message === 'putus',
      `rows=${res.data?.length} unik=${ids.size} panggilan=${calls.length} gagal=${JSON.stringify(failing.error)}`
    );
  }

  // TL-02: halaman Hasil memakai server sebagai satu sumber (urutan, nilai, kelengkapan, boleh disahkan)
  {
    const mk = (id: string, name: string, clientScore: number, complete: boolean): EvaluatedParticipantStage =>
      ({
        participation: { id: `sp-${id}`, lotteryNumber: id } as StageParticipation,
        participant: { id, name, participantId: `P${id}`, kafilahName: 'K', lotteryNumber: id } as Participant,
        stageQuestions: [],
        averageFinalScore: complete ? clientScore : null,
        provisionalScore: complete ? null : clientScore,
        displayScore: clientScore,
        fieldScores: {},
        isFullyFinalized: complete,
        finalizedJudgeCount: 0,
        totalAssignedJudges: 0,
        coveredFieldUnits: complete ? 6 : 0,
        requiredFieldUnits: 6,
        rank: 0,
        isQualified: false,
        autoQualified: false,
        isOverridden: false,
        hasOverrideConflict: false,
        overrideReason: '',
        combinedComponents: [
          { stageId: 's1', stageName: 'Penyisihan', weight: 1, score: 99.5, missing: false },
          { stageId: 's2', stageName: 'Final', weight: 2, score: clientScore, missing: false, isCurrent: true }
        ]
      }) as EvaluatedParticipantStage;
    // Data di perangkat terpotong: Azzam 0/6, Khalid 3/6 (kasus Final Aliyah)
    const client = [mk('2', 'Faqih', 98.58, true), mk('6', 'Azzam', 0, false), mk('7', 'Khalid', 98.0, false)];
    const parsed = parseServerRankings({
      can_finalize: true,
      all_finalized: true,
      combined_scoring: { formula: '(Penyisihan×1 + Final×2) ÷ 3' },
      rankings: [
        { participant_id: '2', rank: 1, display_order: 1, stage_score: 97.58, combined_score: 98.22, computed_score: 98.22, is_complete: true, covered_units: 6, required_units: 6 },
        { participant_id: '6', rank: 2, display_order: 2, stage_score: 97.58, combined_score: 98.05, computed_score: 98.05, is_complete: true, covered_units: 6, required_units: 6 },
        { participant_id: '7', rank: 3, display_order: 3, stage_score: 97.79, combined_score: 97.86, computed_score: 97.86, is_complete: true, covered_units: 6, required_units: 6 }
      ]
    });
    const merged = mergeServerRankings(client, parsed.rows, parsed.meta, { quota: 3, manualOverrides: {}, overrideReasons: {} });
    const order = merged.evaluatedParticipants.map((e) => e.participant.name).join(',');
    const azzam = merged.evaluatedParticipants.find((e) => e.participant.id === '6')!;
    assert(
      'TL-02. Hasil & Kelulusan: urutan, nilai gabungan, nilai babak, kelengkapan & syarat sah dari server (data perangkat yang terpotong tidak dipakai)',
      order === 'Faqih,Azzam,Khalid' &&
        azzam.displayScore === 98.05 &&
        azzam.stageScore === 97.58 &&
        azzam.isFullyFinalized &&
        azzam.coveredFieldUnits === 6 &&
        azzam.combinedComponents?.find((c) => c.isCurrent)?.score === 97.58 &&
        merged.allFinalized &&
        merged.incompleteCount === 0 &&
        merged.canFinalize === true &&
        merged.evaluatedParticipants.every((e) => e.isQualified),
      `${order} azzam=${azzam.displayScore}/${azzam.stageScore} lengkap=${azzam.isFullyFinalized} sah=${merged.canFinalize}`
    );
    const withOverride = mergeServerRankings(client, parsed.rows, parsed.meta, {
      quota: 2,
      manualOverrides: { '7': true },
      overrideReasons: { '7': 'Keputusan pleno dewan hakim' }
    });
    const khalid = withOverride.evaluatedParticipants.find((e) => e.participant.id === '7')!;
    assert(
      'TL-03. Keputusan manual dewan hakim tetap berlaku di atas peringkat server',
      khalid.isQualified && khalid.isOverridden && khalid.hasOverrideConflict && !khalid.autoQualified,
      JSON.stringify({ q: khalid.isQualified, o: khalid.isOverridden })
    );
  }

  // TL-04: hakim yang belum mengunci (draf / belum dibuka) terdeteksi per peserta; hakim nonaktif tidak dihitung
  {
    const judges = ['j1', 'j2', 'j3', 'j4'];
    const users = [
      { id: 'j1', name: 'Ust. A', status: 'Aktif' },
      { id: 'j2', name: 'Ust. B', status: 'Aktif' },
      { id: 'j3', name: 'Ust. C', status: 'Aktif' },
      { id: 'j4', name: 'Ust. D', status: 'Nonaktif' }
    ] as User[];
    const judgeAssignments = judges.map((j, i) => ({
      id: `ja${i}`,
      tenantId: 't',
      judgeId: j,
      judgeName: j,
      stageId: 'st',
      stageName: 'Final',
      branchName: 'Aliyah',
      branchId: 'br',
      judgeField: 'Itqan',
      rubricFieldName: 'Itqan',
      status: 'Aktif'
    })) as JudgeAssignment[];
    const sheet = (judgeId: string, participantId: string, questionId: string, locked: boolean) =>
      ({
        id: `${judgeId}-${participantId}-${questionId}`,
        tenantId: 't',
        stageParticipationId: `sp-${participantId}`,
        stageId: 'st',
        stageName: 'Final',
        participantId,
        judgeId,
        questionId,
        status: locked ? 'finalized' : 'in_progress',
        isLocked: locked
      }) as JudgeAssessment;
    const entry = (id: string) => ({
      participant: { id, name: `Peserta ${id}`, lotteryNumber: id } as Participant,
      participation: { id: `sp-${id}`, lotteryNumber: id } as StageParticipation,
      stageQuestions: [{ questionId: 'q1' }, { questionId: 'q2' }]
    });
    const assessments = [
      // Peserta 1: ketiga hakim aktif mengunci kedua maqra
      ...['j1', 'j2', 'j3'].flatMap((j) => [sheet(j, '1', 'q1', true), sheet(j, '1', 'q2', true)]),
      // Peserta 3: j1 & j2 mengunci, j3 masih draf di maqra 2
      ...['j1', 'j2'].flatMap((j) => [sheet(j, '3', 'q1', true), sheet(j, '3', 'q2', true)]),
      sheet('j3', '3', 'q1', true),
      sheet('j3', '3', 'q2', false),
      // Peserta 5: hanya j1 mengunci; j2 & j3 belum membuka
      sheet('j1', '5', 'q1', true),
      sheet('j1', '5', 'q2', true)
    ];
    const lock = collectJudgeLockStatus({
      tenantId: 't',
      stageId: 'st',
      stageName: 'Final',
      branchId: 'br',
      entries: [entry('1'), entry('3'), entry('5')],
      assessments,
      users,
      judgeAssignments
    });
    const c = lock.groups.find((g) => g.judgeId === 'j3');
    assert(
      'TL-04. Peringatan hakim belum mengunci: 3/3, 2/3, 1/3 hakim mengunci; draf & belum dibuka dibedakan; hakim nonaktif diabaikan',
      lock.perParticipant['1'].locked === 3 &&
        lock.perParticipant['1'].total === 3 &&
        lock.perParticipant['3'].locked === 2 &&
        lock.perParticipant['5'].locked === 1 &&
        lock.participantCount === 2 &&
        c?.items.map((i) => `${i.lotteryNumber}:${i.state}`).join(',') === '3:draft,5:not_started' &&
        !lock.groups.some((g) => g.judgeId === 'j4'),
      JSON.stringify(lock.perParticipant) + ' ' + JSON.stringify(lock.groups.map((g) => [g.judgeId, g.items.map((i) => i.state)]))
    );
  }

  // TL-05: nilai sementara lembar draf dihitung dari catatan kesalahannya (sama dengan saat dikunci)
  {
    const rubric = OFFICIAL_SENI_BACA_RUBRIC;
    const cats = INITIAL_ERROR_CATEGORIES.filter((c) => c.tenantId === 'tenant-jabar');
    const errorCounts = { [cats[0].id]: 2 };
    const expected = calculateAssessmentScore(errorCounts, cats, rubric, rubric.startingScore).fieldScores;
    const draft = { id: 'd', status: 'in_progress', judgeId: 'j1', errorCounts, fieldScores: {} } as unknown as JudgeAssessment;
    const locked = { id: 'l', status: 'finalized', judgeId: 'j2', errorCounts, fieldScores: {} } as unknown as JudgeAssessment;
    const [d2, l2] = withDraftFieldScores([draft, locked], rubric, cats);
    const fieldNames = Object.keys(expected);
    assert(
      'TL-05. Rekap: lembar draf tanpa nilai bidang diberi nilai bidang dari catatan kesalahannya; lembar terkunci tidak diubah',
      fieldNames.length > 0 &&
        fieldNames.every((f) => d2.fieldScores?.[f] === expected[f]) &&
        Object.keys(l2.fieldScores || {}).length === 0,
      JSON.stringify({ expected, got: d2.fieldScores })
    );
  }

  // TL-06: tampilan sesuai desain yang disetujui
  {
    const hasil = read('src/components/stages/HasilKelulusanView.tsx');
    const rekap = read('src/components/rekap/RekapNilaiView.tsx');
    const app = read('src/App.tsx');
    const toast = read('src/components/pwa/WorkspaceLoadToast.tsx');
    const svc = read('src/services/supabaseDataService.ts');
    const rekapTable = rekap.slice(rekap.indexOf('<table'), rekap.indexOf('const finalizedJudges = participantAssessments'));
    assert(
      'TL-06. Hasil: Gugurkan/Loloskan disembunyikan setelah disahkan, lingkaran emas 1–3, tombol mata ke Rekap, centang konfirmasi wajib, judul peringatan non-penghalang',
      hasil.includes("{!currentStage?.isFinalized && (<>") &&
        hasil.includes('data-testid="rank-gold"') &&
        hasil.includes("setCurrentView('rekap_nilai');") &&
        hasil.includes('title="Lihat rincian nilai"') &&
        hasil.includes('confirmDisabled={!reviewAcknowledged}') &&
        hasil.includes('Saya sudah memeriksa peringkat di atas bersama dewan hakim.') &&
        hasil.includes('Perlu diperhatikan sebelum mengesahkan · ') &&
        hasil.includes('data-testid="judge-lock-count"') &&
        !hasil.includes('Semua angka dari server')
    );
    assert(
      'TL-07. Rekap: angka rata kanan, nilai lembar draf lebih samar tanpa tulisan; notifikasi kecil Memuat data… / gagal + Muat ulang; semua tabel workspace dimuat bertahap',
      /text-right tabular-nums/.test(rekapTable) &&
        rekapTable.includes("asm.status === 'finalized' ? 'text-slate-900' : 'text-slate-400'") &&
        !/>\s*draf\s*</i.test(rekapTable) &&
        app.includes('<WorkspaceLoadToast />') &&
        toast.includes('Memuat data…') &&
        toast.includes('Sebagian data gagal dimuat') &&
        toast.includes('Muat ulang') &&
        !/client\.from\('(judge_assessments|participants|assigned_maqras|stage_participations)'\)\.select\('\*'\)\.eq\('tenant_id', tenantUuid\),/.test(svc)
    );
  }

  return { passed, failed, results };
}
