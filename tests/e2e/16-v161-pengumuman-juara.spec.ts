import { test, expect, Page } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';

/** Mode Demo: sahkan babak Final dengan tiga juara (langsung di data demo perangkat). */
async function seedFinalChampions(page: Page) {
  await page.evaluate(() => {
    const P = 'mtq_platform_data_v3_';
    const stages = JSON.parse(localStorage.getItem(P + 'stages') || '[]');
    stages.forEach((s: { id: string; isFinalized?: boolean; status?: string }) => {
      if (s.id === 'stage-final') {
        s.isFinalized = true;
        s.status = 'Selesai';
      }
    });
    localStorage.setItem(P + 'stages', JSON.stringify(stages));
    const sps = JSON.parse(localStorage.getItem(P + 'stage_participations') || '[]');
    const base = sps.filter((sp: { stageId: string }) => sp.stageId === 'stage-penyisihan').slice(0, 3);
    base.forEach((sp: Record<string, unknown>, i: number) => {
      sps.push({
        ...sp,
        id: `sp-final-${i + 1}`,
        stageId: 'stage-final',
        stageName: 'Final',
        rank: i + 1,
        championRank: i + 1,
        championTitle: `Juara ${i + 1}`,
        finalScore: 96 - i,
        isQualified: true,
        status: 'Selesai'
      });
    });
    localStorage.setItem(P + 'stage_participations', JSON.stringify(sps));
  });
  await page.reload();
  await page.waitForTimeout(1500);
}

test.describe('E2E v1.6.1: Pengumuman juara per baris & kegelapan latar', () => {
  test('01. Juara tampil hanya lewat tombol di barisnya; Juara 1 meminta konfirmasi', async ({ page }) => {
    await enterDemoSimulation(page);
    await seedFinalChampions(page);
    await page.getByRole('button', { name: /Live Publik/ }).first().click();
    const select = page.locator('select').first();
    const finalOption = await select.locator('option', { hasText: 'Final' }).filter({ hasNotText: 'Semi' }).first().getAttribute('value');
    await select.selectOption(finalOption!);
    await page.getByTestId('live-start').click();
    await page.getByTestId('live-mode-announce').click();

    const preview = page.getByTestId('live-announcement');
    await expect(preview).toBeVisible();
    await expect(page.getByTestId('live-announce-list')).toBeVisible();
    // Podium tertutup: belum ada nama juara di layar
    await expect(preview.locator('[data-testid^="live-winner-"]')).toHaveCount(0);

    await page.getByTestId('live-announce-reveal-3').click();
    await expect(preview.getByTestId('live-winner-3')).toBeVisible();
    await expect(preview.getByTestId('live-winner-2')).toHaveCount(0);

    // Juara 1: konfirmasi dulu; Batal tidak menampilkan apa pun
    await page.getByTestId('live-announce-reveal-1').click();
    const dialog = page.getByRole('dialog', { name: /Tampilkan Juara 1/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /Batal/ }).click();
    await expect(preview.getByTestId('live-winner-1')).toHaveCount(0);
    await page.getByTestId('live-announce-reveal-1').click();
    await page.getByRole('dialog', { name: /Tampilkan Juara 1/ }).getByRole('button', { name: 'Tampilkan Juara 1' }).click();
    await expect(preview.getByTestId('live-winner-1')).toBeVisible();

    // Kontrol peserta & pintasan panah tidak aktif selama pengumuman
    await expect(page.getByTestId('live-next')).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('live-mode-announce')).toHaveAttribute('aria-checked', 'true');

    // Sembunyikan juara 3
    await page.getByTestId('live-announce-hide-3').click();
    await expect(preview.getByTestId('live-winner-3')).toHaveCount(0);

    // Nilai hanya tampil bila dicentang
    await expect(preview.getByTestId('live-winner-score')).toHaveCount(0);
    await page.getByTestId('live-announce-score').check();
    await expect(preview.getByTestId('live-winner-score')).toHaveCount(1);

    // Keluar lalu masuk lagi: podium kembali tertutup
    await page.getByTestId('live-mode-participant').click();
    await page.getByTestId('live-mode-announce').click();
    await expect(page.getByTestId('live-announcement').locator('[data-testid^="live-winner-"]')).toHaveCount(0);
  });

  test('02. Superadmin: kegelapan gambar latar bisa diatur', async ({ page }) => {
    await enterDemoSimulation(page);
    await page.getByRole('button', { name: /Ganti/i }).first().click();
    await page.getByText(/Nasaruddin/i).first().click();
    await page.getByRole('button', { name: /Konten Situs/i }).first().click();
    await page.getByRole('tab', { name: /Halaman Live/ }).first().click();
    await page.getByTestId('live-bg-gambar').click();
    await page.getByTestId('live-bg-link').fill('https://contoh.id/latar.jpg');
    const frame = page.getByTestId('live-settings-editor').getByTestId('live-frame');
    await expect(frame).toHaveAttribute('style', /rgba\(2, 20, 18, 0\.75\)/);
    await page.getByTestId('live-bg-overlay').fill('40');
    await expect(frame).toHaveAttribute('style', /rgba\(2, 20, 18, 0\.4\)/);
  });

  test('03. HP: baris juara terbaca utuh, urutan tampil tersembunyi, pratinjau di atas', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Uji ukuran HP cukup sekali');
    await enterDemoSimulation(page);
    await seedFinalChampions(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.getByRole('button', { name: 'Buka menu navigasi' }).click();
    await page.getByRole('button', { name: /Live Publik/ }).first().click();
    const select = page.getByTestId('live-stage-select');
    const finalOption = await select.locator('option', { hasText: 'Final' }).filter({ hasNotText: 'Semi' }).first().getAttribute('value');
    await select.selectOption(finalOption!);
    await page.getByTestId('live-start').click();

    // Sesi berjalan: di HP pratinjau tampil sebelum panel kontrol
    const previewTop = (await page.getByText('Pratinjau layar publik').boundingBox())!.y;
    const stageTop = (await select.boundingBox())!.y;
    expect(previewTop).toBeLessThan(stageTop);

    await expect(page.getByTestId('live-entry-list')).toBeVisible();
    await page.getByTestId('live-mode-announce').click();
    await expect(page.getByTestId('live-entry-list')).toHaveCount(0);

    // Nama juara memakai lebar baris (tidak terhimpit di kolom sempit)
    for (const rank of [1, 2, 3]) {
      const row = page.getByTestId(`live-announce-row-${rank}`);
      const rowBox = (await row.boundingBox())!;
      const nameBox = (await page.getByTestId(`live-announce-name-${rank}`).boundingBox())!;
      expect(nameBox.width).toBeGreaterThan(rowBox.width * 0.6);
      expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(360);
    }
    await page.getByTestId('live-announce-reveal-3').click();
    await expect(page.getByTestId('live-announce-hide-3')).toBeVisible();

    // Kembali ke mode peserta: daftar urutan tampil muncul lagi
    await page.getByTestId('live-mode-participant').click();
    await expect(page.getByTestId('live-entry-list')).toBeVisible();
  });
});
