/**
 * Tes v1.3.0 (Tahap 2): Master Data & Rubrik — satu sumber rubrik (Aturan Cabang), Aktifkan tidak
 * mengarsipkan rubrik lain, kode otomatis, simpan/hapus menunggu database, dan tampilan yang disetujui.
 */
import fs from 'fs';
import path from 'path';
import { generateCode, generateCategoryCode, cleanName } from '../utils/autoCode';
import { resolveActiveRubricForBranch } from '../services/competitionRules';
import { friendlyDbError } from '../components/masterData/MasterDataView';
import type { CompetitionRuleConfig, RubricVersion } from '../types/mtq';

type Result = { name: string; success: boolean; details?: string };
const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

export async function runTahap2Tests(): Promise<{ passed: number; failed: number; results: Result[] }> {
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

  // T2-01: kode otomatis mengikuti pola kode yang sudah ada
  {
    const cases: Array<[string, string]> = [
      ['Marhalah Ulya Wonosobo', 'MRH-ULY-WNS'],
      ['Tajwid', 'TJW'],
      ['Fashohah', 'FSH'],
      ['Itqan', 'ITQ'],
      ['Tilawah Dewasa Putra', 'TLW-DWS-PTR'],
      ["Marhalah Jami'ah", 'MRH-JMH'],
      ['Rubrik Marhalah Ulya Wonosobo', 'RBR-MRH-ULY-WNS']
    ];
    const bad = cases.filter(([n, c]) => generateCode(n) !== c).map(([n, c]) => `${n}: ${generateCode(n)} ≠ ${c}`);
    const dup = generateCode('Tajwid', ['TJW', 'TJW-2']);
    const cat = generateCategoryCode('TJW', ['TJW-01', 'TJW-02']);
    assert(
      'T2-01. Kode otomatis: huruf pertama + dua huruf mati (MRH-ULY-WNS, TJW, FSH, ITQ); kode kembar diberi -3; kategori TJW-03; nama dirapikan',
      bad.length === 0 && dup === 'TJW-3' && cat === 'TJW-03' && cleanName('  Tajwid  ') === 'Tajwid' && cleanName('Marhalah   Ulya ') === 'Marhalah Ulya',
      `${bad.join('; ')} dup=${dup} cat=${cat}`
    );
  }

  // T2-02: rubrik cabang hanya dari Aturan Cabang; tanpa cadangan "rubrik mirip"
  {
    const mkRubric = (id: string, branchId: string, branchName: string, status: RubricVersion['status']) =>
      ({ id, tenantId: 't', code: id, name: id, branchId, branchName, branchCode: 'ULYA-WSB', version: '1', status, startingScore: 100, fields: [] }) as unknown as RubricVersion;
    const ulya = mkRubric('UL', 'b-aliyah', 'Marhalah Aliyah', 'Draft');
    const jamiah = mkRubric('JR', 'b-jamiah', 'Marhalah Aliyah', 'Aktif'); // label cabang salah, kode cabang sama
    const rules = [
      { id: 'r1', tenantId: 't', branchId: 'b-aliyah', branchName: 'Marhalah Aliyah', rubricVersionId: 'UL', tieBreakOrder: ['total'], status: 'Aktif', quotaPerStage: {} }
    ] as unknown as CompetitionRuleConfig[];
    const aliyah = resolveActiveRubricForBranch({ branchName: 'Marhalah Aliyah', branchId: 'b-aliyah', tenantId: 't', competitionRules: rules, rubricVersions: [ulya, jamiah] });
    const jami = resolveActiveRubricForBranch({ branchName: "Marhalah Jami'ah", branchId: 'b-jamiah', tenantId: 't', competitionRules: rules, rubricVersions: [ulya, jamiah] });
    const wustha = resolveActiveRubricForBranch({ branchName: 'Marhalah Wustha', branchId: 'b-wustha', tenantId: 't', competitionRules: rules, rubricVersions: [ulya, jamiah] });
    assert(
      'T2-02. Rubrik cabang dari Aturan Cabang (walau berlabel Draft); tanpa aturan hanya rubrik aktif dengan ID cabang sama; tidak ada cadangan nama mirip/kode cabang',
      aliyah.rubric?.id === 'UL' && jami.rubric?.id === 'JR' && wustha.rubric === null && /Aturan Cabang/.test(wustha.error || ''),
      `aliyah=${aliyah.rubric?.id} jamiah=${jami.rubric?.id} wustha=${wustha.rubric?.id}`
    );
  }

  // T2-03: pesan database mudah dibaca
  assert(
    'T2-03. Pesan gagal dari database: kode teknis dibuang, pelanggaran relasi diterjemahkan',
    friendlyDbError('ERROR_CATEGORY_LOCKED: Kategori "MKH" sudah dipakai pada lembar nilai final dan tidak dapat dihapus.').startsWith('Kategori "MKH"') &&
      /masih dipakai data lain/.test(friendlyDbError('update or delete on table "error_categories" violates foreign key constraint')) &&
      friendlyDbError('') !== ''
  );

  // T2-04: konteks menunggu jawaban database, Aktifkan tidak mengarsipkan rubrik lain, tanpa cadangan rubrik
  {
    const ctx = read('src/context/MtqContext.tsx');
    const asyncFns = [
      'addRubricVersion', 'updateRubricVersion', 'activateRubricVersion', 'archiveRubricVersion', 'deleteRubricVersion',
      'addCompetitionRule', 'updateCompetitionRule', 'deleteCompetitionRule', 'addCabang', 'updateCabang', 'deleteCabang',
      'addErrorCategory', 'updateErrorCategory', 'deleteErrorCategory', 'addStage', 'updateStage', 'deleteStage',
      'addJudgeAssignment', 'removeJudgeAssignment', 'updateJudgeAssignment'
    ];
    const notAsync = asyncFns.filter((n) => !ctx.includes(`const ${n} = async (`));
    const activate = ctx.slice(ctx.indexOf('const activateRubricVersion = async'), ctx.indexOf('const archiveRubricVersion = async'));
    const getRubric = ctx.slice(ctx.indexOf('const getActiveRubricForBranch = ('), ctx.indexOf('const recalculateAssessmentsForRubricOrRuleChange'));
    assert(
      'T2-04. Simpan/ubah/hapus Master Data menunggu database; Aktifkan hanya mengubah rubrik itu; tanpa cadangan "rubrik mirip"',
      notAsync.length === 0 &&
        ctx.includes('await Promise.all(dbWaits);') &&
        !activate.includes("r.branchCode === target.branchCode && r.status === 'Aktif'") &&
        !getRubric.includes('tenantRubrics') &&
        getRubric.includes('return res.rubric;'),
      `bukan async: ${notAsync.join(', ')}`
    );
  }

  // T2-05: tampilan sesuai pratinjau yang disetujui
  {
    const v = read('src/components/masterData/MasterDataView.tsx');
    const aturan = v.slice(v.indexOf("{activeTab === 'aturan_cabang' && ("), v.indexOf("{activeTab === 'babak' && ("));
    assert(
      'T2-05. Master Data: Siap lomba?, kategori & penugasan dikelompokkan, kolom Rubrik (tanpa Kuota) di Aturan Cabang, ubah rubrik/cabang/bidang, konfirmasi hapus, kode otomatis, cabang wajib dipilih',
      v.includes('Siap lomba? · {readinessItems.length} hal perlu diperhatikan') &&
        v.includes('data-testid="category-group"') &&
        v.includes('data-testid="assignment-group"') &&
        aturan.includes('<th className="px-4 py-2.5">Rubrik</th>') &&
        !aturan.includes('Kuota lolos') &&
        v.includes('title="Ubah rubrik"') &&
        v.includes('title="Ubah cabang"') &&
        v.includes('title="Ubah bidang"') &&
        v.includes("title: 'Hapus kategori?'") &&
        v.includes("title: 'Hapus penugasan?'") &&
        v.includes('Terisi otomatis dari nama; boleh diubah.') &&
        v.includes('Cabang tidak bisa diubah karena rubrik ini sudah dipakai') &&
        v.includes('Bidang dari rubrik lain') &&
        v.includes("Belum terpetakan") &&
        !v.includes("setNewRubricBranch(cabangList[0]?.name || '')") &&
        !v.includes('onClick={() => updateCabang(item.id, { status: item.status')
    );
  }

  return { passed, failed, results };
}
