import { test, expect, Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { enterDemoSimulation } from './helpers/auth';

/** Buka menu Import di Bank Soal & Maqra */
async function openImportMenu(page: Page) {
  await page.getByRole('button', { name: /Bank Soal & Maqra/i }).first().click();
  await expect(page.getByRole('heading', { name: 'Bank Soal & Maqra' })).toBeVisible();
  await page.getByTestId('import-dropdown-btn').click();
}

/** Unduh Template Undian dan kembalikan isinya (baris data, tanpa judul kolom) */
async function downloadLotteryTemplate(page: Page) {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-lottery-template-btn').click();
  const download = await downloadPromise;
  const path = await download.path();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path!);
  const ws = wb.getWorksheet('Template_Nomor_Undian')!;
  const header = (ws.getRow(1).values as unknown[]).slice(1).map(String);
  const rows: Record<string, string>[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const values = (row.values as unknown[]).slice(1);
    rows.push(Object.fromEntries(header.map((h, i) => [h, values[i] === undefined || values[i] === null ? '' : String(values[i])])));
  });
  return { filename: download.suggestedFilename(), header, rows, numFmt: ws.getColumn(6).numFmt };
}

async function toXlsxBuffer(header: string[], rows: Record<string, string>[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Template_Nomor_Undian');
  ws.addRow(header);
  rows.forEach((r) => ws.addRow(header.map((h) => r[h])));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test.describe('E2E: Bank Soal & Maqra → Import Nomor Undian', () => {
  test.beforeEach(async ({ page }) => {
    await enterDemoSimulation(page);
  });

  test('01. Menu Import berisi 4 pilihan dengan urutan yang disepakati', async ({ page }) => {
    await openImportMenu(page);
    const items = page.getByRole('menuitem');
    await expect(items).toHaveCount(4);
    await expect(items).toHaveText([
      'Import Soal Excel (.xlsx)',
      'Download Template Soal',
      'Import Nomor Undian (.xlsx)',
      'Download Template Undian'
    ]);
  });

  test('02. Download Template Undian → isi nomor → import → tersimpan & tampil di tab Nomor Undian', async ({ page }) => {
    await openImportMenu(page);
    const tpl = await downloadLotteryTemplate(page);
    expect(tpl.filename).toMatch(/^Template_Nomor_Undian.*_MTQ\.xlsx$/);
    expect(tpl.header).toEqual(['Cabang', 'Babak', 'ID_Peserta', 'Nama_Lengkap', 'Kafilah', 'Nomor_Undian']);
    expect(tpl.numFmt).toBe('@');

    // Ambil satu babak yang punya minimal 2 peserta
    const groups = new Map<string, Record<string, string>[]>();
    tpl.rows.forEach((r) => {
      const k = `${r.Cabang}|${r.Babak}`;
      groups.set(k, [...(groups.get(k) || []), r]);
    });
    const target = [...groups.values()].find((g) => g.length >= 2);
    expect(target, 'template berisi babak dengan minimal 2 peserta').toBeTruthy();
    const [a, b] = target!;
    const used = new Set(target!.map((r) => r.Nomor_Undian).filter(Boolean));
    const free = ['91', '92', '93', '94', '95', '96'].filter((n) => !used.has(n));
    const edited = [
      { ...a, Nomor_Undian: free[0] },
      { ...b, Nomor_Undian: free[1] }
    ];

    await page.getByTestId('import-dropdown-btn').click();
    await page.getByTestId('open-lottery-import-btn').click();
    await expect(page.getByRole('heading', { name: 'Import Nomor Undian dari Excel' })).toBeVisible();
    await page.getByTestId('lottery-excel-file-input').setInputFiles({
      name: 'nomor-undian.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: await toXlsxBuffer(tpl.header, edited)
    });
    await expect(page.getByTestId('lottery-import-valid')).toHaveText('2');
    await expect(page.getByTestId('lottery-import-invalid')).toHaveText('0');

    const commit = page.getByTestId('commit-lottery-import-btn');
    await expect(commit).toHaveText('Simpan 2 Nomor Undian');
    await commit.click();
    const confirm = page.getByRole('button', { name: 'Ya, Simpan' });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();

    // Pesan & perilaku sama dengan impor lain: modal tertutup, banner hasil tampil
    await expect(page.getByText('Berhasil mengimpor 2 dari 2 nomor undian.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Import Nomor Undian dari Excel' })).toHaveCount(0);

    // Hasil terlihat di tab Nomor Undian pada babak tersebut
    await page.getByTestId('tab-nomor-undian').click();
    const filterSelects = page.locator('select');
    await filterSelects.nth(0).selectOption({ value: a.Cabang });
    await filterSelects.nth(1).selectOption({ value: a.Babak });
    const panel = page.getByTestId('manual-lottery-panel');
    await expect(panel).toBeVisible();
    const values = await panel.locator('tbody input').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    expect(values).toContain(free[0]);
    expect(values).toContain(free[1]);
  });

  test('03. Nomor kembar & peserta tidak terdaftar ditolak; tombol Simpan nonaktif', async ({ page }) => {
    await openImportMenu(page);
    const tpl = await downloadLotteryTemplate(page);
    const groups = new Map<string, Record<string, string>[]>();
    tpl.rows.forEach((r) => groups.set(`${r.Cabang}|${r.Babak}`, [...(groups.get(`${r.Cabang}|${r.Babak}`) || []), r]));
    const [a, b] = [...groups.values()].find((g) => g.length >= 2)!;
    const csv = [
      'Cabang,Babak,ID_Peserta,Nama_Lengkap,Nomor_Undian',
      `${a.Cabang},${a.Babak},${a.ID_Peserta},${a.Nama_Lengkap},88`,
      `${b.Cabang},${b.Babak},${b.ID_Peserta},${b.Nama_Lengkap},88`,
      `${a.Cabang},${a.Babak},TIDAK-ADA-999,Orang Lain,89`
    ].join('\n');

    await page.getByTestId('import-dropdown-btn').click();
    await page.getByTestId('open-lottery-import-btn').click();
    await page.getByTestId('lottery-excel-file-input').setInputFiles({
      name: 'nomor-undian.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf-8')
    });
    await expect(page.getByTestId('lottery-import-invalid')).toHaveText('3');
    await expect(page.getByTestId('lottery-import-valid')).toHaveText('0');
    await expect(page.getByText(/dipakai lebih dari satu peserta di berkas/).first()).toBeVisible();
    await expect(page.getByText(/TIDAK-ADA-999/).first()).toBeVisible();
    await expect(page.getByTestId('commit-lottery-import-btn')).toBeDisabled();
    await expect(page.getByRole('button', { name: /Unduh Laporan Baris Error \(3\)/ })).toBeVisible();
  });
});
