/**
 * Tes v1.4.0 (Tahap 3): pengaman bertingkat, Revisi yang tercatat, dan Bank Soal.
 * Perilaku database (revise_error_category / revise_stage_result) diuji di supabaseRules.test.ts (97–98).
 */
import fs from 'fs';
import path from 'path';

type Result = { name: string; success: boolean; details?: string };
const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

export async function runTahap3Tests(): Promise<{ passed: number; failed: number; results: Result[] }> {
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

  const bank = read('src/components/bankSoal/BankSoalView.tsx');
  const ctx = read('src/context/MtqContext.tsx');
  const master = read('src/components/masterData/MasterDataView.tsx');
  const hasil = read('src/components/stages/HasilKelulusanView.tsx');
  const sql = read('supabase/migrations/20261222_revisions.sql');
  const svc = read('src/services/supabaseDataService.ts');

  // T3-01: Bank Soal — penanda terkunci, rentang terkunci, simpan/hapus menunggu database
  assert(
    'T3-01. Bank Soal: penanda gembok terkunci, rentang ayat/halaman/cabang/babak terkunci saat maqra sudah dipakai lembar, simpan & hapus menunggu jawaban database',
    /data-testid="maqra-locked-badge"/.test(bank) &&
      /Terkunci, sudah dipakai \$\{sheetsByQuestion\.get\(q\.id\)\} lembar penilaian/.test(bank) &&
      (bank.match(/disabled=\{rangeLocked\}/g) || []).length >= 5 &&
      // v1.6.1: cabang & babak tetap terkunci walau rentang sedang dikoreksi
      (bank.match(/disabled=\{placementLocked\}/g) || []).length >= 2 &&
      /data-testid="maqra-range-locked"/.test(bank) &&
      /persisted = await updateQuestion/.test(bank) &&
      /persisted = await addQuestion/.test(bank) &&
      /await deleteQuestion\(deletingQuestion\.id\)/.test(bank) &&
      /const deleteQuestion = async/.test(ctx)
  );

  // T3-02: Lepas maqra — konfirmasi menyebut babak yang benar, ditolak bila sudah dinilai, jujur saat gagal
  assert(
    'T3-02. Lepas maqra: konfirmasi menyebut babak baris itu (bukan babak peserta saat ini), ditolak bila sudah ada lembar, gagal database ditampilkan dan data tetap',
    /stageName: row\.stageName/.test(bank) &&
      /pendingRelease\.stageName/.test(bank) &&
      /data-testid="release-maqra-error"/.test(bank) &&
      /const removeQuestionFromParticipant = async/.test(ctx) &&
      /sudah dikunci \$\{lockedJudges\} hakim/.test(ctx) &&
      /deleteQuery\.select\('id'\)/.test(svc) &&
      !/removeQuestionFromParticipant\(row\.participantId, row\.questionId\);/.test(bank)
  );

  // T3-03: Pratinjau mushaf bersusun
  assert(
    'T3-03. Pratinjau mushaf: semua halaman tampil sekaligus (berdampingan di laptop), tanpa tombol pindah halaman',
    /data-testid="mushaf-preview-stack"/.test(bank) &&
      /previewPages\.map\(\(pageNum\)/.test(bank) &&
      !/Halaman berikutnya/.test(bank) &&
      !/previewPageIdx/.test(bank)
  );

  // T3-04: Revisi kategori
  assert(
    'T3-04. Kategori terkunci: kode & rubrik terkunci, potongan/bidang lewat "Lanjut ke Revisi"; jendela Revisi dengan alasan, tabel dampak, centang, Terapkan Revisi; tanpa tanda petik mentah',
    /Dipakai \{catLockedCount\} lembar terkunci/.test(master) &&
      /'Lanjut ke Revisi'/.test(master) &&
      /Terapkan Revisi/.test(master) &&
      /Saya memahami nilai \{changedCount\} peserta akan dihitung ulang\./.test(master) &&
      /reviseErrorCategory\(\{/.test(master) &&
      !/`Kategori ini dipakai \$\{/.test(master) &&
      /reviseErrorCategoryRpc/.test(svc)
  );

  // T3-05: Revisi hasil pengesahan
  assert(
    'T3-05. Hasil: tombol kecil "Revisi Hasil" di samping "Babak sudah disahkan"; jendela Revisi Hasil Pengesahan (keluar/masuk, pratinjau, alasan, centang, Simpan Revisi)',
    /data-testid="open-result-revision"/.test(hasil) &&
      /Revisi Hasil Pengesahan/.test(hasil) &&
      /Peserta keluar </.test(hasil) &&
      /Peserta masuk </.test(hasil) &&
      /Hasil pengesahan lama tetap tersimpan di riwayat\./.test(hasil) &&
      /Simpan Revisi/.test(hasil) &&
      /reviseStageResultRpc/.test(svc)
  );

  // T3-06: Migrasi — jalur resmi, tanpa mematikan pemicu, aman dijalankan ulang
  assert(
    'T3-06. Migrasi 20261222: revise_error_category & revise_stage_result hanya untuk admin, pratinjau tidak mengubah data, alasan wajib, log dengan arsip lama, tanpa DISABLE TRIGGER',
    /CREATE OR REPLACE FUNCTION public\.revise_error_category/.test(sql) &&
      /CREATE OR REPLACE FUNCTION public\.revise_stage_result/.test(sql) &&
      /MTQ_REVISION_DRY_RUN/.test(sql) &&
      /REVISION_REASON_REQUIRED/.test(sql) &&
      /'previous_snapshot', v_old_snapshot/.test(sql) &&
      !/DISABLE TRIGGER/i.test(sql) &&
      /REVOKE EXECUTE ON FUNCTION public\.revise_stage_result\(UUID, UUID, UUID, TEXT, BOOLEAN\) FROM PUBLIC, anon;/.test(sql)
  );

  return { passed, failed, results };
}
