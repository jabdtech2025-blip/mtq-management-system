import { test, expect } from '@playwright/test';
import { clearStorageAndOpenGate } from './helpers/auth';

test.describe('E2E: Bantuan di aplikasi (v1.5.0)', () => {
  test('01. Admin baru melihat sambutan 3 langkah, lalu tidak muncul lagi', async ({ page }) => {
    await clearStorageAndOpenGate(page);
    await page.getByRole('button', { name: /Coba Mode Demo/i }).click();
    await expect(page.getByTestId('welcome-modal')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Langkah 1 dari 3')).toBeVisible();
    await page.getByTestId('welcome-next').click();
    await page.getByTestId('welcome-next').click();
    await expect(page.getByTestId('welcome-next')).toHaveText('Mulai');
    await page.getByTestId('welcome-next').click();
    await expect(page.getByTestId('welcome-modal')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: /Ringkasan Operasional/i })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('welcome-modal')).toHaveCount(0);
  });

  test('02. Tombol ? di samping judul membuka bantuan halaman; Esc menutup', async ({ page }) => {
    await clearStorageAndOpenGate(page);
    await page.evaluate(() => localStorage.setItem('mtq_welcome_seen_v1:user-admin-rh', 'true'));
    await page.getByRole('button', { name: /Coba Mode Demo/i }).click();
    await expect(page.getByRole('heading', { name: /Ringkasan Operasional/i })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /Master Data & Rubrik/i }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Master Data & Rubrik' })).toBeVisible();
    await page.getByTestId('page-help-button').click();
    const drawer = page.getByTestId('help-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('heading', { name: 'Master Data & Rubrik' })).toBeVisible();
    await expect(drawer.getByText(/Tab Penugasan Hakim/)).toBeVisible();
    await expect(drawer.getByRole('link', { name: /Baca panduan lengkap/i })).toHaveAttribute('href', '/panduan/admin');
    // Asisten AI tidak tersedia di Mode Demo
    await expect(drawer.getByRole('button', { name: /Tanya Asisten/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
  });

  test('03. Kartu Persiapan Acara tampil saat persiapan belum lengkap dan tautannya membuka halaman yang tepat', async ({ page }) => {
    await clearStorageAndOpenGate(page);
    await page.evaluate(() => localStorage.setItem('mtq_welcome_seen_v1:user-admin-rh', 'true'));
    await page.getByRole('button', { name: /Coba Mode Demo/i }).click();
    await expect(page.getByRole('heading', { name: /Ringkasan Operasional/i })).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => {
      localStorage.setItem('mtq_platform_data_v3_assessments', '[]');
      localStorage.setItem('mtq_platform_data_v3_judge_assignments', '[]');
    });
    await page.reload();
    const card = page.getByTestId('preparation-checklist');
    await expect(card).toBeVisible({ timeout: 15000 });
    await expect(card.getByText(/dari 6 langkah selesai/)).toBeVisible();
    await card.getByRole('button', { name: /Penugasan Hakim/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Master Data & Rubrik' })).toBeVisible();
  });
});
