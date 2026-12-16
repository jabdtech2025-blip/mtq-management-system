import { test, expect } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';

/**
 * Audit UI/UX Des 2026: filter babak per cabang, tab tanpa scrollbar vertikal,
 * admin hanya melihat di Monitoring, label Kafilah & Peserta, dan kartu di ponsel.
 */
test.describe('E2E: Audit UI/UX menyeluruh', () => {
  test('01. Kafilah & Peserta: label seragam, babak tidak berulang, tab tanpa scrollbar vertikal', async ({ page }) => {
    await enterDemoSimulation(page);
    await page.goto('/grup-peserta');
    await expect(page.getByRole('heading', { name: 'Kafilah & Peserta' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Kafilah/ })).toBeVisible();

    const stageOptions = await page.getByLabel('Filter Babak').locator('option').allTextContents();
    expect(new Set(stageOptions).size).toBe(stageOptions.length);

    const tabOverflow = await page.evaluate(() => {
      const list = document.querySelector('main [role="tablist"]');
      const box = list?.parentElement as HTMLElement | null;
      return box ? { sh: box.scrollHeight, ch: box.clientHeight, oy: getComputedStyle(box).overflowY } : null;
    });
    expect(tabOverflow?.oy).toBe('hidden');
  });

  test('02. Monitoring: admin hanya melihat, tidak ada tombol Mulai/Lanjut Menilai', async ({ page }) => {
    await enterDemoSimulation(page);
    await page.goto('/penilaian-hakim');
    await expect(page.getByTestId('monitoring-view-only-note')).toBeVisible();
    await expect(page.getByRole('button', { name: /Mulai Menilai|Lanjut Menilai/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Lihat Lembar/i }).or(page.locator('main table').getByText('Belum ada nilai')).first()).toBeVisible();
  });

  test('03. Ponsel: tabel utama tampil sebagai kartu dan tidak ada halaman yang melebar ke samping', async ({ page }) => {
    await enterDemoSimulation(page);
    await page.setViewportSize({ width: 375, height: 812 });
    for (const [route, testId] of [
      ['/bank-soal', 'bank-soal-mobile-cards'],
      ['/pengguna-hakim', 'users-mobile-cards'],
      ['/penilaian-hakim', 'penilaian-mobile-cards'],
      ['/rekap-nilai', 'rekap-mobile-cards'],
      ['/log-aktivitas', 'log-mobile-cards']
    ] as const) {
      await page.goto(route);
      await expect(page.getByTestId(testId)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, route).toBeLessThanOrEqual(0);
    }
  });

  test('04. Tablet 1024px: tombol aksi tabel peserta tetap terlihat (kolom aksi menempel)', async ({ page }) => {
    await enterDemoSimulation(page);
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/grup-peserta');
    const detail = page.getByRole('button', { name: /Lihat detail lengkap peserta|Detail/ }).first();
    await expect(detail).toBeVisible();
    const right = await detail.evaluate((el) => el.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(1024);
  });
});
