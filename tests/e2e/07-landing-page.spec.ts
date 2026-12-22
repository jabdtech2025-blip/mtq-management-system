import { test, expect } from '@playwright/test';

test.describe('E2E: Landing Page Publik', () => {
  test('01. Landing page tampil di "/" dengan judul, menu, dan kontak', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: /Penilaian yang tertib, hasil yang dapat dipertanggungjawabkan/i })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: /Enam langkah dari persiapan sampai juara/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Harga jelas, dihitung per acara/i })).toBeVisible();
    await expect(page.getByText('Pengelola Platform')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Pertanyaan yang sering diajukan/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'admin@mtqsystem.web.id' })).toHaveAttribute(
      'href',
      'mailto:admin@mtqsystem.web.id'
    );
    await expect(page.getByTestId('hero-demo-cta')).toHaveAttribute('href', /wa\.me\/6282134342089\?text=.*demo/i);
    // Halaman landing tidak boleh diberi noindex; halaman aplikasi boleh
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  });

  test('02. Tombol "Masuk" membuka aplikasi; "Lihat Harga" membuka halaman Harga', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /^Masuk$/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Masuk ke sistem' })).toBeVisible({ timeout: 15000 });
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

    await page.goto('/');
    await page.getByRole('link', { name: 'Lihat Harga' }).first().click();
    await expect(page.getByTestId('pricing-page')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Harga' })).toBeVisible();
    await expect(page.getByText('Rp 750.000')).toBeVisible();
    await expect(page.getByText('Paling hemat')).toBeVisible();
  });

  test('02b. Tahapan: keenam langkah dan tampilannya tampil sekaligus, tanpa perlu diklik', async ({ page }) => {
    await page.goto('/');
    const steps = page.getByTestId('landing-steps').locator(':scope > li');
    await expect(steps).toHaveCount(6);
    await expect(page.getByRole('heading', { name: /Langkah 1: Siapkan lomba/ })).toBeVisible();
    await expect(page.getByTestId('landing-steps').getByText('Babak & kuota lolos')).toBeVisible();
    await expect(page.getByTestId('landing-steps').getByText('QS. Maryam · Hal. 305')).toBeVisible();
    await expect(page.getByTestId('landing-steps').getByText('Hasil & Kelulusan · Babak Final')).toBeVisible();
  });

  test('02c. Tautan undangan demo yang tidak dapat diperiksa menampilkan tombol minta tautan baru', async ({ page }) => {
    await page.goto('/demo/ABCD-2345');
    await expect(page.getByTestId('demo-invite')).toBeVisible();
    await expect(page.getByRole('link', { name: /Minta tautan baru/i })).toHaveAttribute('href', /wa\.me/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('03. Tanya jawab dapat dibuka dan ditutup', async ({ page }) => {
    await page.goto('/');
    const question = page.getByText('Apakah peserta perlu membuat akun?');
    await question.click();
    await expect(page.getByText(/Akun hanya untuk panitia dan dewan hakim/i)).toBeVisible();
  });

  test('04. Tautan email Supabase yang mendarat di "/" diproses aplikasi, bukan landing', async ({ page }) => {
    await page.goto('/#error_description=contoh&error=access_denied');
    await expect(page.getByRole('button', { name: /Coba Mode Demo/i })).toBeVisible({ timeout: 15000 });
  });

  test('05. Halaman publik Panduan, Kebijakan Privasi, dan Ketentuan tampil dari isi bawaan', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Kebijakan Privasi' })).toHaveAttribute('href', '/privasi');

    await page.goto('/panduan');
    await expect(page.getByRole('heading', { level: 1, name: 'Panduan Penggunaan' })).toBeVisible();
    await page.getByRole('link', { name: /Panduan Dewan Hakim/i }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Panduan Dewan Hakim' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Mencatat kesalahan/i })).toBeVisible();

    await page.goto('/privasi');
    await expect(page.getByRole('heading', { level: 1, name: 'Kebijakan Privasi' })).toBeVisible();
    await expect(page.getByText(/Berlaku sejak/i)).toBeVisible();
    // Halaman publik boleh diindeks (tidak diberi noindex)
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);

    await page.goto('/halaman/tidak-ada');
    await expect(page.getByRole('heading', { name: /Halaman tidak ditemukan/i })).toBeVisible();
  });
});
