import { runDomainTests } from './domainRules.test';
import { runSupabaseTests } from './supabaseRules.test';
import { runMultiBranchTests } from './multiBranch.test';
import { runImportParserTests } from './importParser.test';
import { runMushafSourceTests } from './mushafSource.test';
import { runAuditFixTests } from './auditFixes.test';
import { runLotteryImportTests } from './lotteryImport.test';
import { runUiConsistencyTests } from './uiConsistency.test';
import { runRekapSwipeTests } from './rekapSwipe.test';
import { runTahap1Tests } from './tahap1.test';
import { runTahap2Tests } from './tahap2.test';
import { runTahap3Tests } from './tahap3.test';
import { runBisnisTests } from './bisnis.test';

async function main() {
  console.log('===========================================================');
  console.log('   MTQ MANAGEMENT SYSTEM — DOMAIN & SUPABASE INTEGRATION   ');
  console.log('   Standar: Pedoman Musabaqah 2025 & Juknis Nasional 2026  ');
  console.log('===========================================================\n');

  const startTime = Date.now();
  const domainRes = runDomainTests();
  const supabaseRes = await runSupabaseTests();
  const multiBranchRes = runMultiBranchTests();
  const importRes = await runImportParserTests();
  const mushafRes = runMushafSourceTests();
  const auditFixRes = runAuditFixTests();
  const lotteryImportRes = await runLotteryImportTests();
  const uiRes = await runUiConsistencyTests();
  const rekapSwipeRes = await runRekapSwipeTests();
  const tahap1Res = await runTahap1Tests();
  const tahap2Res = await runTahap2Tests();
  const tahap3Res = await runTahap3Tests();
  const bisnisRes = await runBisnisTests();
  const duration = Date.now() - startTime;

  const allResults = [...domainRes.results, ...supabaseRes.results, ...multiBranchRes.results, ...importRes.results, ...mushafRes.results, ...auditFixRes.results, ...lotteryImportRes.results, ...uiRes.results, ...rekapSwipeRes.results, ...tahap1Res.results, ...tahap2Res.results, ...tahap3Res.results, ...bisnisRes.results];
  const totalPassed = domainRes.passed + supabaseRes.passed + multiBranchRes.passed + importRes.passed + mushafRes.passed + auditFixRes.passed + lotteryImportRes.passed + uiRes.passed + rekapSwipeRes.passed + tahap1Res.passed + tahap2Res.passed + tahap3Res.passed + bisnisRes.passed;
  const totalFailed = domainRes.failed + supabaseRes.failed + multiBranchRes.failed + importRes.failed + mushafRes.failed + auditFixRes.failed + lotteryImportRes.failed + uiRes.failed + rekapSwipeRes.failed + tahap1Res.failed + tahap2Res.failed + tahap3Res.failed + bisnisRes.failed;

  allResults.forEach((res) => {
    if (res.success) {
      console.log(`[PASS] ${res.name}`);
    } else {
      console.error(`[FAIL] ${res.name}: ${res.details}`);
    }
  });

  console.log('\n-----------------------------------------------------------');
  console.log(`Total Pengujian : ${allResults.length}`);
  console.log(`Lulus (Passed)  : ${totalPassed}`);
  console.log(`Gagal (Failed)  : ${totalFailed}`);
  console.log(`Durasi Eksekusi : ${duration}ms`);
  console.log('-----------------------------------------------------------');

  if (totalFailed > 0) {
    process.exit(1);
  } else {
    console.log('SEMUA PENGUJIAN DOMAIN, ATURAN BISNIS, DAN DATABASE BERHASIL 100%!\n');
    process.exit(0);
  }
}

void main();
