import { test, expect } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';

test.describe('E2E v1.5.2: Layar pembuka Live & Aturan Cabang opsional', () => {
  test.beforeEach(async ({ page }) => {
    await enterDemoSimulation(page);
  });

  test('01. Sesi Live: layar pembuka tampil lebih dulu, pesan jeda, lalu pindah ke peserta (tanpa Muat ulang & sembunyikan nama)', async ({ page }) => {
    await page.getByRole('button', { name: /Sesi Live Scoring/ }).first().click();
    await expect(page.getByRole('heading', { name: 'Sesi Live Scoring' })).toBeVisible();
    await expect(page.getByTestId('live-hide-names')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Muat ulang/ })).toHaveCount(0);

    await page.getByTestId('live-start').click();
    const cover = page.getByTestId('live-cover');
    await expect(cover).toBeVisible();
    await expect(cover.getByTestId('live-cover-session')).toContainText('Segera dimulai');
    await expect(page.getByTestId('live-mode-cover')).toHaveAttribute('aria-checked', 'true');

    const msg = page.getByTestId('live-cover-message-input');
    await msg.fill('Istirahat · dilanjutkan pukul 13.30');
    await msg.press('Enter');
    await expect(cover.getByTestId('live-cover-message')).toHaveText('Istirahat · dilanjutkan pukul 13.30');
    await expect(cover.getByTestId('live-cover-session')).toHaveCount(0);

    await page.getByTestId('live-mode-participant').click();
    await expect(page.getByTestId('live-cover')).toHaveCount(0);
    await expect(page.getByTestId('live-display-card')).toBeVisible();
    await expect(msg).toBeDisabled();

    // Kembali ke layar pembuka: pesan tetap; pindah peserta kembali ke layar peserta
    await page.getByTestId('live-mode-cover').click();
    await expect(page.getByTestId('live-cover-message')).toBeVisible();
    await page.getByTestId('live-next').click();
    await expect(page.getByTestId('live-cover')).toHaveCount(0);
    await expect(page.getByTestId('live-mode-participant')).toHaveAttribute('aria-checked', 'true');
  });

  test('02. Superadmin → Halaman Live: latar, data peserta, dan pratinjau layar pembuka', async ({ page }) => {
    await page.getByRole('button', { name: /Ganti/i }).first().click();
    await page.getByText(/Nasaruddin/i).first().click();
    await page.getByRole('button', { name: /Konten Situs/i }).first().click();
    await page.getByRole('tab', { name: /Halaman Live/ }).first().click();
    const editor = page.getByTestId('live-settings-editor');
    const preview = editor.getByTestId('live-frame');
    await expect(preview).toHaveAttribute('data-live-background', 'hijau');

    await page.getByTestId('live-bg-biru').click();
    await expect(preview).toHaveAttribute('data-live-background', 'biru');
    await page.getByTestId('live-bg-gambar').click();
    await page.getByTestId('live-bg-link').fill('http://contoh.id/latar.jpg');
    await expect(editor.getByText('Tautan gambar harus diawali https://')).toBeVisible();
    await page.getByTestId('live-bg-link').fill('https://contoh.id/latar.jpg');
    await expect(preview).toHaveAttribute('data-live-background', 'gambar');

    await expect(preview.getByTestId('live-name')).toBeVisible();
    await page.getByTestId('live-show-name').uncheck();
    await expect(preview.getByTestId('live-name')).toHaveCount(0);
    await page.getByTestId('live-show-maqra-label').uncheck();
    await expect(preview.getByTestId('live-maqra-label')).toHaveCount(0);
    await expect(preview.getByTestId('live-maqra')).toBeVisible();
    await page.getByTestId('live-show-branch').uncheck();
    await expect(preview.getByTestId('live-branch')).toHaveCount(0);

    await page.getByTestId('live-preview-pembuka').click();
    const cover = editor.getByTestId('live-cover');
    await expect(cover).toBeVisible();
    await page.getByTestId('live-cover-greeting-input').fill('Ahlan wa sahlan di');
    await expect(cover.getByTestId('live-cover-greeting')).toHaveText('Ahlan wa sahlan di');
    await page.getByTestId('live-cover-show-clock').uncheck();
    await expect(cover.getByTestId('live-cover-clock')).toHaveCount(0);
  });

  test('03. Master Data: rubrik bawaan dan Aturan Cabang opsional', async ({ page }) => {
    await page.getByRole('button', { name: /Master Data/ }).first().click();
    await page.getByRole('tab', { name: /^Rubrik \(/ }).first().click();
    await expect(page.getByTestId('rubric-default-badge')).toHaveCount(1);
    await expect(page.getByTestId('rubric-default-badge')).toContainText('Rubrik bawaan');

    await page.getByRole('tab', { name: /Aturan Cabang/ }).first().click();
    await expect(page.getByText('Aturan cabang (opsional)')).toBeVisible();
    // Rubrik bawaan tidak tercantum sebagai aturan cabang; hanya dua cabang Hifzhil yang punya aturan
    await expect(page.getByRole('tab', { name: /Aturan Cabang \(2\)/ })).toBeVisible();
    await expect(page.getByTestId('rule-rubric')).toHaveCount(2);
  });
});
