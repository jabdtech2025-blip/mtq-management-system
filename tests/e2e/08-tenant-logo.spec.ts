import { test, expect } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';
import { pickRowAction } from './helpers/rowMenu';

/** PNG 1×1 piksel untuk uji unggah logo */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

test.describe('E2E: Logo Penyelenggara di Form Superadmin', () => {
  test.beforeEach(async ({ page }) => {
    await enterDemoSimulation(page);
    await page.getByRole('button', { name: /Ganti/i }).first().click();
    await page.getByText(/Nasaruddin/i).first().click();
    await expect(page.getByRole('heading', { name: /Dashboard Superadmin/i })).toBeVisible();
    await page.getByRole('button', { name: /Penyelenggara MTQ/i }).first().click();
    await expect(page.getByRole('heading', { name: /^Penyelenggara$/ })).toBeVisible();
  });

  test('01. Unggah logo, ganti ke tautan, validasi https, lalu simpan', async ({ page }) => {
    await pickRowAction(page, 'Ubah data');
    await expect(page.getByRole('heading', { name: 'Ubah Penyelenggara' })).toBeVisible();
    const preview = page.getByTestId('tenant-logo-preview');
    await expect(preview).toContainText('Kosong');

    // Unggah: gambar diperkecil di peramban dan langsung tampil di pratinjau
    await page.getByTestId('tenant-logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG_1PX });
    await expect(preview.locator('img')).toHaveAttribute('src', /^data:image\/(webp|png);base64,/);

    // Tautan: http ditolak, https diterima
    await page.getByRole('tab', { name: /tautan/i }).first().click();
    const link = page.getByLabel('Tautan logo');
    await link.fill('http://contoh.id/logo.png');
    await expect(page.getByText('Tautan logo harus diawali https://')).toBeVisible();
    await page.getByRole('button', { name: 'Simpan', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ubah Penyelenggara' })).toBeVisible();

    await link.fill('https://contoh.id/logo.png');
    await expect(preview.locator('img, span').first()).toBeVisible();
    await page.getByRole('button', { name: 'Simpan', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ubah Penyelenggara' })).toHaveCount(0);

    // Dibuka lagi: tautan tersimpan, lalu bisa dihapus
    await pickRowAction(page, 'Ubah data');
    await expect(page.getByLabel('Tautan logo')).toHaveValue('https://contoh.id/logo.png');
    await page.getByRole('button', { name: /Hapus logo/ }).click();
    await expect(preview).toContainText('Kosong');
  });

  test('02. Logo pendukung: tambah lewat tautan dan unggah, geser, hapus, lalu simpan', async ({ page }) => {
    await pickRowAction(page, 'Ubah data');
    const box = page.getByTestId('tenant-sponsor-logos');
    await expect(box).toBeVisible();
    // Unggah
    await page.getByTestId('sponsor-logo-file').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG_1PX });
    await expect(box.locator('img')).toHaveCount(1);
    // Tautan: http ditolak, https diterima
    await box.getByRole('tab', { name: /tautan/i }).click();
    await box.getByLabel('Tautan logo pendukung').fill('http://contoh.id/b.png');
    await page.getByTestId('sponsor-logo-add-link').click();
    await expect(box.getByText('Tautan logo harus diawali https://')).toBeVisible();
    await box.getByLabel('Nama logo pendukung baru').fill('Website');
    await box.getByLabel('Tautan logo pendukung').fill('https://contoh.id/b.png');
    await page.getByTestId('sponsor-logo-add-link').click();
    await expect(box.locator('img')).toHaveCount(2);
    await expect(box.getByLabel('Nama logo pendukung 2')).toHaveValue('Website');
    // Geser logo kedua ke kiri
    await box.getByRole('button', { name: 'Geser ke kiri' }).nth(1).click();
    await expect(box.getByLabel('Nama logo pendukung 1')).toHaveValue('Website');
    await page.getByRole('button', { name: 'Simpan', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ubah Penyelenggara' })).toHaveCount(0);
    // Dibuka lagi: tersimpan, lalu hapus satu
    await pickRowAction(page, 'Ubah data');
    await expect(box.locator('img')).toHaveCount(2);
    await box.getByRole('button', { name: 'Hapus logo pendukung 1' }).click();
    await expect(box.locator('img')).toHaveCount(1);
  });

  test('03. Konten Situs → Halaman Live: pengaturan langsung terlihat di pratinjau', async ({ page }) => {
    await page.getByRole('button', { name: /Konten Situs/i }).first().click();
    await page.getByRole('tab', { name: /Halaman Live/ }).or(page.getByRole('button', { name: /Halaman Live/ })).first().click();
    const editor = page.getByTestId('live-settings-editor');
    await expect(editor).toBeVisible();
    const preview = editor.getByTestId('live-frame');
    await expect(preview.getByTestId('live-age')).toBeVisible();
    await page.getByTestId('live-show-age').uncheck();
    await expect(preview.getByTestId('live-age')).toHaveCount(0);
    await page.getByTestId('live-label-lottery').fill('No. Tampil');
    await expect(preview.getByText('No. Tampil')).toBeVisible();
    await page.getByTestId('live-attribution-show').uncheck();
    await expect(preview.getByTestId('live-attribution')).toHaveCount(0);
    await page.getByTestId('live-scale-besar').click();
    await expect(preview).toHaveAttribute('data-live-scale', 'besar');
  });
});
