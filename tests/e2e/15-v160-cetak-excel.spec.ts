import { test, expect } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';

test.describe('E2E v1.6.0: Unduh Excel, Cetak hasil, Pengumuman juara', () => {
  test.beforeEach(async ({ page }) => {
    // Tangkap dokumen yang dicetak (HTML yang dimuat ke iframe cetak)
    await page.addInitScript(() => {
      const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
      Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
        configurable: true,
        get() {
          return desc?.get?.call(this);
        },
        set(v: string) {
          (window as unknown as { __printedHtml?: string }).__printedHtml = v;
          desc?.set?.call(this, v);
        }
      });
    });
    await enterDemoSimulation(page);
  });

  test('01. Rekap Nilai: Unduh Excel menghasilkan berkas .xlsx', async ({ page }) => {
    await page.getByRole('button', { name: /Rekap Nilai/ }).first().click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('rekap-export-excel').click()]);
    expect(download.suggestedFilename()).toMatch(/^Rekap_Nilai_.*\.xlsx$/);
  });

  test('02. Hasil & Kelulusan: unduh hasil babak dan semua data acara', async ({ page }) => {
    await page.getByRole('button', { name: /Hasil & Kelulusan/ }).first().click();
    await page.getByTestId('hasil-export-excel').click();
    const [stageFile] = await Promise.all([page.waitForEvent('download'), page.getByTestId('hasil-export-stage').click()]);
    expect(stageFile.suggestedFilename()).toMatch(/^Hasil_.*\.xlsx$/);
    await page.getByTestId('hasil-export-excel').click();
    const [eventFile] = await Promise.all([page.waitForEvent('download'), page.getByTestId('hasil-export-event').click()]);
    expect(eventFile.suggestedFilename()).toMatch(/^Data_Acara_.*\.xlsx$/);
  });

  test('03. Hasil & Kelulusan: cetak berita acara dengan penanda tangan yang diingat', async ({ page }) => {
    await page.getByRole('button', { name: /Hasil & Kelulusan/ }).first().click();
    await page.getByTestId('hasil-print').click();
    const modal = page.getByTestId('print-results-modal');
    await expect(modal).toBeVisible();
    await page.getByTestId('print-doc-berita').click();
    await page.getByTestId('print-signer-name-0').fill('KH. Ahmad Dahlan, M.Ag');
    await page.getByTestId('print-place').fill('Purwokerto');
    await page.getByTestId('print-results-submit').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __printedHtml?: string }).__printedHtml || '')).toContain(
      '<h1>Berita Acara Pengesahan Hasil</h1>'
    );
    const html = await page.evaluate(() => (window as unknown as { __printedHtml?: string }).__printedHtml || '');
    expect(html).toContain('KH. Ahmad Dahlan, M.Ag');
    expect(html).toContain('Purwokerto');
    expect(html).toContain('Draf.');

    // Dibuka lagi: penanda tangan dan tempat masih terisi
    await page.getByTestId('hasil-print').click();
    await expect(page.getByTestId('print-signer-name-0')).toHaveValue('KH. Ahmad Dahlan, M.Ag');
    await expect(page.getByTestId('print-place')).toHaveValue('Purwokerto');
  });

  test('04. Sesi Live: Pengumuman Juara baru bisa dipilih setelah babak final disahkan', async ({ page }) => {
    await page.getByRole('button', { name: /Live Publik/ }).first().click();
    await page.getByTestId('live-start').click();
    const announce = page.getByTestId('live-mode-announce');
    await expect(announce).toBeVisible();
    await expect(announce).toBeDisabled();
    await expect(announce).toHaveAttribute('title', 'Tersedia setelah babak final disahkan');
  });
});
