import { test, expect } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';

test.describe('E2E: Manajemen Babak, Kualifikasi Peserta & Pengumuman Kelulusan', () => {
  test.beforeEach(async ({ page }) => {
    await enterDemoSimulation(page);
  });

  test('01. Memeriksa Struktur Babak Kompetisi (Penyisihan, Semifinal, Final)', async ({ page }) => {
    // Babak diatur di Master Data → tab Babak
    await page.getByRole('button', { name: /Master Data & Rubrik/i }).first().click();
    await page.getByRole('tab', { name: /Babak/ }).click();

    // Verifikasi babak-babak resmi MTQ
    await expect(page.getByText(/Penyisihan/i).first()).toBeVisible();
    await expect(page.getByText(/Semifinal/i).first()).toBeVisible();
    await expect(page.getByText(/Final/i).first()).toBeVisible();

    // Verifikasi kolom kuota dan kelengkapan penilaian
    await expect(page.getByText(/Kuota lolos/i).first()).toBeVisible();
    await expect(page.getByText(/Penilaian lengkap/i).first()).toBeVisible();
  });

  test('02. Memeriksa Modul Pengumuman Hasil Kelulusan & Penetapan Peringkat', async ({ page }) => {
    // Masuk ke Hasil Kelulusan
    await page.getByRole('button', { name: 'Hasil & Kelulusan', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Hasil & Kelulusan' })).toBeVisible();

    // Verifikasi filter babak
    await expect(page.getByRole('combobox').first()).toBeVisible();

    // Verifikasi tabel peringkat kualifikasi peserta
    await expect(page.getByText(/Peringkat babak/i).first()).toBeVisible();
  });

  test('03. Pengetikan Multi-Huruf di Form Modal Tidak Kehilangan Fokus', async ({ page }) => {
    await page.getByRole('button', { name: /Master Data & Rubrik/i }).first().click();
    await page.getByRole('tab', { name: /Babak/ }).click();

    const triggerBtn = page.getByTestId('add-stage-btn');
    await triggerBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const nameInput = dialog.getByLabel('Nama Babak');
    await nameInput.click();
    await nameInput.pressSequentially('Babak Khusus Tilawah');

    await expect(nameInput).toBeFocused();
    await expect(nameInput).toHaveValue('Babak Khusus Tilawah');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(triggerBtn).toBeFocused();
  });
});
