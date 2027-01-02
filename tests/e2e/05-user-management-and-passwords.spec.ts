import { test, expect } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';
import { pickRowAction } from './helpers/rowMenu';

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
    await expect(page.getByRole('heading', { name: 'Tambah Pengguna' })).toBeVisible();

    // Verifikasi kolom Kata Sandi Awal (Minimal 8 Karakter) tersedia
    const passwordLabel = page.getByText('Kata sandi awal');
    await expect(passwordLabel).toBeVisible();

    const passwordInput = page.getByPlaceholder(/Minimal 8 karakter/i);
    await expect(passwordInput).toBeVisible();

    // Verifikasi petunjuk pendaftaran langsung tanpa logout sesi aktif
    await expect(
      page.getByText(/akun langsung bisa dipakai masuk/i)
    ).toBeVisible();

    // Tutup modal
    await page.getByRole('button', { name: /Batal/i }).click();
    await expect(page.getByRole('heading', { name: 'Tambah Pengguna' })).not.toBeVisible();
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
    await expect(page.getByRole('heading', { name: 'Tambah Akun' })).toBeVisible();

    // Verifikasi kolom kata sandi awal tersedia
    await expect(page.getByText('Kata sandi awal')).toBeVisible();
    await expect(page.getByPlaceholder(/Minimal 8 karakter/i)).toBeVisible();

    // Tutup modal
    await page.getByRole('button', { name: /Batal/i }).click();
    await expect(page.getByRole('heading', { name: 'Tambah Akun' })).not.toBeVisible();
  });

  test('03. Validasi Kata Sandi Pendek (< 8 Karakter) Menampilkan Peringatan', async ({ page }) => {
    // Masuk ke Manajemen Pengguna
    await page.getByRole('button', { name: /Pengguna & Hakim/i }).click();
    await page.getByRole('button', { name: /Tambah Pengguna/i }).click();

    // Isi nama, username, email, dan password pendek
    await page.getByPlaceholder('KH. Ahmad Dahlan, M.Ag').fill('Ustadz Penguji');
    await page.getByPlaceholder('hakim_dahlan').fill('ustadz_penguji');
    await page.getByPlaceholder('hakim@mtq.id').fill('penguji@mtq.id');
    const passInput = page.getByPlaceholder(/Minimal 8 karakter/i);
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
    await pickRowAction(page, 'Nonaktifkan');
    await expect(page.getByText(/berhasil diubah menjadi Nonaktif/i)).toBeVisible();

    // Aktifkan kembali. Filter bawaan hanya menampilkan penyelenggara Aktif,
    // jadi pindah dulu ke filter Nonaktif / Arsip. Judul dicocokkan persis
    // agar tidak tertukar dengan tombol "Nonaktifkan Penyelenggara MTQ".
    const tenantStatusFilter = page.getByLabel('Filter Status Penyelenggara');
    await tenantStatusFilter.selectOption('Nonaktif');
    await pickRowAction(page, 'Aktifkan');
    await expect(page.getByText(/berhasil diubah menjadi Aktif/i)).toBeVisible();
    await tenantStatusFilter.selectOption('Aktif');

    // Verifikasi tombol Hapus Penyelenggara MTQ membuka modal konfirmasi
    await pickRowAction(page, 'Hapus penyelenggara');
    await expect(page.getByText(/Hapus Penyelenggara MTQ\?/i)).toBeVisible();
    await page.getByRole('button', { name: /Batal/i }).click();
    await expect(page.getByText(/Hapus Penyelenggara MTQ\?/i)).not.toBeVisible();

    // 2. Buka Manajemen Akun Global
    await page.getByRole('navigation', { name: 'Menu Utama' }).getByRole('button', { name: /Manajemen Akun/i }).click();
    await expect(page.getByRole('heading',{name:/^Akun$/})).toBeVisible();

    // Nonaktifkan, aktifkan kembali, lalu buka konfirmasi hapus lewat menu ⋯ di baris akun admin
    const adminRow = page.getByRole('row', { name: /Rachmat Hidayat/ });
    await pickRowAction(page, 'Nonaktifkan akun', { scope: adminRow });
    await expect(page.getByText(/berhasil dinonaktifkan/i)).toBeVisible();
    await pickRowAction(page, 'Aktifkan akun', { scope: adminRow });
    await expect(page.getByText(/berhasil diaktifkan/i)).toBeVisible();
    await pickRowAction(page, 'Hapus akun', { scope: adminRow });
    await expect(page.getByText(/Hapus Akun Pengguna\?/i)).toBeVisible();
    await page.getByRole('button', { name: /Batal/i }).click();
    await expect(page.getByText(/Hapus Akun Pengguna\?/i)).not.toBeVisible();
  });
});

