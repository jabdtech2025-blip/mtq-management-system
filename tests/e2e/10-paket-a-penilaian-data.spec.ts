import { test, expect } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';

test.describe('E2E: Paket A — Nomor Undian Manual, Salin Kategori, Pembatas Panel Penilaian', () => {
  test.beforeEach(async ({ page }) => {
    await enterDemoSimulation(page);
  });

  test('01. Bank Soal → Nomor Undian: isi berurutan lalu simpan, nomor kembar ditolak', async ({ page }) => {
    await page.getByRole('button', { name: /Bank Soal & Maqra/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Bank Soal & Maqra' })).toBeVisible();
    await page.getByTestId('tab-nomor-undian').click();
    await expect(page.getByTestId('manual-lottery-pick-stage')).toBeVisible();

    // Pilih cabang & babak yang punya peserta
    const filterSelects = page.locator('select');
    const branchSelect = filterSelects.nth(0);
    const stageSelect = filterSelects.nth(1);
    const branchOptions = await branchSelect.locator('option').allTextContents();
    let found = false;
    for (const branch of branchOptions.slice(1)) {
      await branchSelect.selectOption({ label: branch });
      const stageOptions = await stageSelect.locator('option').allTextContents();
      for (const stage of stageOptions.slice(1)) {
        await stageSelect.selectOption({ label: stage });
        if ((await page.getByTestId('manual-lottery-panel').locator('tbody tr').count()) >= 2) {
          found = true;
          break;
        }
      }
      if (found) break;
    }
    expect(found, 'ada babak dengan minimal 2 peserta').toBeTruthy();

    const inputs = page.getByTestId('manual-lottery-panel').locator('tbody input');
    // Nomor kembar ditolak
    await inputs.nth(0).fill('77');
    await inputs.nth(1).fill('77');
    await expect(page.getByTestId('manual-lottery-duplicate')).toBeVisible();
    await expect(page.getByTestId('manual-lottery-save')).toBeDisabled();

    // Tombol "Batal" hanya muncul saat ada perubahan, dan mengembalikan nomor semula
    await expect(page.getByTestId('manual-lottery-cancel')).toBeVisible();
    await page.getByTestId('manual-lottery-cancel').click();
    await expect(page.getByTestId('manual-lottery-cancel')).toHaveCount(0);
    await expect(page.getByTestId('manual-lottery-duplicate')).toHaveCount(0);

    // Tombol lama (isi berurutan, kosongkan semua) sudah tidak ada
    await expect(page.getByRole('button', { name: /Isi Berurutan|Kosongkan Semua|Batalkan Perubahan/ })).toHaveCount(0);

    // Ubah satu nomor lalu simpan
    await inputs.nth(0).fill('98');
    const save = page.getByTestId('manual-lottery-save');
    await save.click();
    // Bila penilaian sudah berjalan, tombol meminta konfirmasi sekali lagi
    if (await page.getByTestId('manual-lottery-started-warning').isVisible()) {
      if (!(await page.getByTestId('manual-lottery-feedback').isVisible())) await save.click();
    }
    await expect(page.getByTestId('manual-lottery-feedback')).toContainText(/tersimpan/);
    // Nomor baru langsung terpakai (kolom "Sebelumnya" ikut berubah)
    await expect(page.getByTestId('manual-lottery-panel').getByText('#98')).toBeVisible();
  });

  test('02. Master Data → Salin dari Rubrik Lain membuka pratinjau', async ({ page }) => {
    await page.getByRole('button', { name: /Master Data & Rubrik/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Master Data & Rubrik' })).toBeVisible();
    await page.getByTestId('open-copy-categories').click();
    await expect(page.getByText('Salin Kategori Kesalahan dari Rubrik Lain')).toBeVisible();
    await expect(page.getByTestId('copy-categories-source')).toBeVisible();
    const targetOptions = await page.getByTestId('copy-categories-target').locator('option').count();
    if (targetOptions > 1) {
      await page.getByTestId('copy-categories-target').selectOption({ index: 1 });
      await expect(page.getByTestId('copy-categories-suffix')).not.toHaveValue('');
      const submit = page.getByTestId('copy-categories-submit');
      if (await submit.isEnabled()) {
        await page.getByTestId('copy-categories-suffix').fill('UJI');
        await submit.click();
        await expect(page.getByText(/kategori kesalahan disalin/)).toBeVisible();
        await expect(page.getByText(/-UJI$/).first()).toBeVisible();
      }
    }
  });

  test('03. Penilaian Mushaf: pembatas panel bisa digeser dan lebarnya diingat', async ({ page }) => {
    await page.getByRole('button', { name: /Ganti/i }).first().click();
    const judgeBtn = page.locator('button:has-text("KH. Ahmad Dahlan")').first();
    await judgeBtn.scrollIntoViewIfNeeded();
    await judgeBtn.click({ force: true });
    await page.getByRole('button', { name: /Mulai Menilai|Lanjut Menilai|Buka Lembar/i }).first().click();
    const separator = page.getByTestId('scoring-panel-separator');
    await expect(separator).toBeVisible();
    const panel = page.locator('[data-resizable-panel]');
    const before = (await panel.boundingBox())!.width;
    const box = (await separator.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 150, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    const after = (await panel.boundingBox())!.width;
    expect(after).toBeGreaterThan(before + 100);
    const saved = await page.evaluate(() => window.localStorage.getItem('mtq_scoring_panel_width'));
    expect(Number(saved)).toBeGreaterThan(before + 100);

    // Kartu peserta menampilkan paket maqra lengkap
    await expect(page.getByTestId('scoring-maqra-package')).toContainText(/QS\.|Belum Ditetapkan/);

    // Klik dua kali mengembalikan ke lebar bawaan
    await separator.dblclick();
    const reset = (await panel.boundingBox())!.width;
    expect(Math.abs(reset - before)).toBeLessThan(5);
  });
});
