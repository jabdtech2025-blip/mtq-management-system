import { test, expect } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';

test.describe('E2E: Manajemen Pengguna, Input Kata Sandi Baru & Pemetaan Akun Global', () => {
  test.beforeEach(async ({ page }) => {
    await enterDemoSimulation(page);
  });

  test('01. Modal Tambah Pengguna Admin MTQ Menyediakan Input Kata Sandi Awal', async ({ page }) => {
    // Masuk ke menu Pengguna & Hakim
    await page.getByRole('button', { name: /Pengguna & Hakim/i }).click();
    await expect(page.getByRole('heading', { name: 'Pengguna & Hakim' })).toBeVisible();

    // Klik tombol Tambah Pengguna / Hakim
    await page.getByRole('button', { name: /Tambah Pengguna/i }).click();

    // Verifikasi modal terbuka
    await expect(page.getByText(/Tambah Pengguna Baru/i)).toBeVisible();

    // Verifikasi kolom Kata Sandi Awal (Minimal 8 Karakter) tersedia
    const passwordLabel = page.getByText(/Kata Sandi Awal \(Minimal 8 Karakter\)/i);
    await expect(passwordLabel).toBeVisible();

    const passwordInput = page.getByPlaceholder(/Isi kata sandi untuk langsung membuat akun login/i);
    await expect(passwordInput).toBeVisible();

    // Verifikasi petunjuk pendaftaran langsung tanpa logout sesi aktif
    await expect(
      page.getByText(/Jika diisi, sistem akan langsung membuat akun login dengan kata sandi ini/i)
    ).toBeVisible();

    // Tutup modal
    await page.getByRole('button', { name: /Batal/i }).click();
    await expect(page.getByText(/Tambah Pengguna Baru/i)).not.toBeVisible();
  });

  test('02. Manajemen Akun Global Superadmin: Filter Akun Belum Ditugaskan & Input Kata Sandi', async ({ page }) => {
    // Buka switcher persona demo di footer sidebar
    await page.getByRole('button', { name: /Ganti/i }).click();
    await expect(page.getByText(/Mode Demo · Pilih Peran/i)).toBeVisible();

    // Pilih persona Superadmin
    const superadminPersonaBtn = page.getByText(/Prof\. Dr\. H\. Nasaruddin/i).first();
    await superadminPersonaBtn.click();
    await expect(page.getByRole('heading',{name:/Dashboard Superadmin/i})).toBeVisible();

    // Masuk ke Manajemen Akun
    await page.getByRole('navigation', { name: 'Menu Utama' }).getByRole('button', { name: /Manajemen Akun/i }).click();
    await expect(page.getByRole('heading',{name:/^Akun$/})).toBeVisible();
    await expect(page.getByText(/Superadmin Platform/i).first()).toBeVisible();

    // Verifikasi dropdown filter tenant mencakup "Belum Ditugaskan ke Penyelenggara"
    const tenantFilter = page.locator('select').nth(1);
    await expect(tenantFilter).toContainText(/Belum Ditugaskan ke Penyelenggara/i);

    // Buka modal Tambah Akun Baru
    await page.getByRole('button', { name: /Tambah Akun Baru/i }).click();
    await expect(page.getByText(/Tambah Akun Global/i)).toBeVisible();

    // Verifikasi kolom kata sandi awal tersedia
    await expect(page.getByText(/Kata Sandi Awal \(Minimal 8 Karakter\)/i)).toBeVisible();
    await expect(page.getByPlaceholder(/Isi kata sandi untuk langsung membuat akun login/i)).toBeVisible();

    // Tutup modal
    await page.getByRole('button', { name: /Batal/i }).click();
    await expect(page.getByText(/Tambah Akun Global/i)).not.toBeVisible();
  });

  test('03. Validasi Kata Sandi Pendek (< 8 Karakter) Menampilkan Peringatan', async ({ page }) => {
    // Masuk ke Manajemen Pengguna
    await page.getByRole('button', { name: /Pengguna & Hakim/i }).click();
    await page.getByRole('button', { name: /Tambah Pengguna/i }).click();

    // Isi nama, username, email, dan password pendek
    await page.getByPlaceholder('KH. Ahmad Dahlan, M.Ag').fill('Ustadz Penguji');
    await page.getByPlaceholder('hakim_dahlan').fill('ustadz_penguji');
    await page.getByPlaceholder('hakim@mtq.id').fill('penguji@mtq.id');
    const passInput = page.getByPlaceholder(/Isi kata sandi untuk langsung membuat akun login/i);
    await passInput.fill('12345');

    // Submit form (spesifik tombol submit di modal)
    await page.getByRole('dialog').getByRole('button', { name: 'Tambah Pengguna', exact: true }).click();

    // Verifikasi validasi HTML5 minlength aktif
    const isInvalid = await passInput.evaluate((el: HTMLInputElement) => !el.checkValidity());
    expect(isInvalid).toBe(true);
  });

  test('04. Superadmin Dapat Menonaktifkan & Menghapus Penyelenggara MTQ serta Akun Global', async ({ page }) => {
    // Pindah ke persona Superadmin
    await page.getByRole('button', { name: /Ganti/i }).click();
    await page.getByText(/Prof\. Dr\. H\. Nasaruddin/i).first().click();
    await expect(page.getByRole('heading',{name:/Dashboard Superadmin/i})).toBeVisible();

    // 1. Buka Manajemen Penyelenggara MTQ
    await page.getByRole('button', { name: /Penyelenggara MTQ/i }).click();
    await expect(page.getByRole('heading',{name:/^Penyelenggara$/})).toBeVisible();

    // Verifikasi tombol Nonaktifkan Penyelenggara MTQ tersedia dan berfungsi
    const toggleTenantBtn = page.getByTitle(/Nonaktifkan Penyelenggara MTQ/i).first();
    await expect(toggleTenantBtn).toBeVisible();
    await toggleTenantBtn.click();
    await expect(page.getByText(/berhasil diubah menjadi Nonaktif/i)).toBeVisible();

    // Aktifkan kembali. Filter bawaan hanya menampilkan penyelenggara Aktif,
    // jadi pindah dulu ke filter Nonaktif / Arsip. Judul dicocokkan persis
    // agar tidak tertukar dengan tombol "Nonaktifkan Penyelenggara MTQ".
    const tenantStatusFilter = page.getByLabel('Filter Status Penyelenggara');
    await tenantStatusFilter.selectOption('Nonaktif');
    const activateTenantBtn = page.getByTitle('Aktifkan Penyelenggara MTQ', { exact: true }).first();
    await expect(activateTenantBtn).toBeVisible();
    await activateTenantBtn.click();
    await expect(page.getByText(/berhasil diubah menjadi Aktif/i)).toBeVisible();
    await tenantStatusFilter.selectOption('Aktif');

    // Verifikasi tombol Hapus Penyelenggara MTQ membuka modal konfirmasi
    const deleteTenantBtn = page.getByTitle(/Hapus Penyelenggara MTQ/i).first();
    await expect(deleteTenantBtn).toBeVisible();
    await deleteTenantBtn.click();
    await expect(page.getByText(/Hapus Penyelenggara MTQ\?/i)).toBeVisible();
    await page.getByRole('button', { name: /Batal/i }).click();
    await expect(page.getByText(/Hapus Penyelenggara MTQ\?/i)).not.toBeVisible();

    // 2. Buka Manajemen Akun Global
    await page.getByRole('navigation', { name: 'Menu Utama' }).getByRole('button', { name: /Manajemen Akun/i }).click();
    await expect(page.getByRole('heading',{name:/^Akun$/})).toBeVisible();

    // Verifikasi tombol Nonaktifkan Akun tersedia dan berfungsi
    const toggleUserBtn = page.getByTitle('Nonaktifkan Akun', { exact: true }).first();
    await expect(toggleUserBtn).toBeVisible();
    await toggleUserBtn.click();
    await expect(page.getByText(/berhasil dinonaktifkan/i)).toBeVisible();

    // Aktifkan kembali akun
    // Judul dicocokkan persis agar tidak tertukar dengan "Nonaktifkan Akun".
    const activateUserBtn = page.getByTitle('Aktifkan Akun', { exact: true }).first();
    await expect(activateUserBtn).toBeVisible();
    await activateUserBtn.click();
    await expect(page.getByText(/berhasil diaktifkan/i)).toBeVisible();

    // Verifikasi tombol Hapus Akun membuka modal konfirmasi
    const deleteUserBtn = page.getByTitle(/Hapus Akun/i).first();
    await expect(deleteUserBtn).toBeVisible();
    await deleteUserBtn.click();
    await expect(page.getByText(/Hapus Akun Pengguna\?/i)).toBeVisible();
    await page.getByRole('button', { name: /Batal/i }).click();
    await expect(page.getByText(/Hapus Akun Pengguna\?/i)).not.toBeVisible();
  });
});

