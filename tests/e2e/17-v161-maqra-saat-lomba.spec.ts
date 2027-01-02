import { test, expect, Page } from '@playwright/test';
import { enterDemoSimulation } from './helpers/auth';
import { pickRowAction } from './helpers/rowMenu';

/** Mode Demo: kosongkan maqra peserta #06 di babak Penyisihan (seperti maqra yang ditetapkan saat lomba). */
async function clearMaqraOf06(page: Page) {
  await page.evaluate(() => {
    const P = 'mtq_platform_data_v3_';
    const sps = JSON.parse(localStorage.getItem(P + 'stage_participations') || '[]');
    sps.forEach((sp: Record<string, unknown>) => {
      if (sp.participantId === 'part-06') Object.assign(sp, { questionId: '', assignedMaqra: '', assignedQuestions: [] });
    });
    localStorage.setItem(P + 'stage_participations', JSON.stringify(sps));
    const ps = JSON.parse(localStorage.getItem(P + 'participants') || '[]');
    ps.forEach((p: Record<string, unknown>) => {
      if (p.id === 'part-06') Object.assign(p, { questionId: '', assignedMaqra: '', assignedQuestions: [] });
    });
    localStorage.setItem(P + 'participants', JSON.stringify(ps));
  });
  await page.reload();
  await page.waitForTimeout(1500);
}

async function fillRange(page: Page, surah: string, start: string, end: string) {
  await page.getByTestId('onsite-maqra-surah').last().selectOption(surah);
  await page.getByTestId('onsite-maqra-start').last().fill(start);
  await page.getByTestId('onsite-maqra-end').last().fill(end);
}

test.describe('E2E v1.6.1: maqra saat lomba, catatan untuk ditinjau, Live Publik', () => {
  test('01. Hakim menetapkan maqra peserta yang belum punya dan menambah maqra berikutnya, tanpa ubah/hapus', async ({ page }) => {
    await enterDemoSimulation(page);
    await clearMaqraOf06(page);
    await page.getByRole('button', { name: /Ganti/i }).first().click();
    await page.getByRole('button', { name: /KH\. Ahmad Dahlan/ }).first().click();
    await page.getByRole('button', { name: 'Tetapkan Maqra' }).first().click();

    const form = page.getByTestId('onsite-maqra-panel');
    await expect(form).toBeVisible();
    await fillRange(page, '23', '1', '17');
    await expect(page.getByTestId('onsite-maqra-summary')).toContainText('Hal. 342');
    await page.getByTestId('onsite-maqra-submit').click();
    await expect(form).toHaveCount(0);
    await expect(page.getByTestId('scoring-maqra-package')).toContainText("Al-Mu'minun");

    // Hakim hanya bisa menambah: tidak ada tombol Ubah / Hapus
    await expect(page.getByTestId('maqra-edit')).toHaveCount(0);
    await expect(page.getByTestId('maqra-delete')).toHaveCount(0);
    await page.getByTestId('maqra-add').click();
    await fillRange(page, '67', '1', '12');
    await expect(page.getByTestId('onsite-maqra-reason')).toHaveCount(0);
    await page.getByTestId('onsite-maqra-submit').last().click();
    await expect(page.getByTestId('scoring-maqra-package')).toContainText('Paket Maqra (2)');
    await expect(page.getByTestId('scoring-maqra-package')).toContainText('Al-Mulk');
  });

  test('02. Admin mengubah maqra yang sudah dinilai di Penetapan; Log Aktivitas memberi catatan dan badge angka', async ({ page }) => {
    await enterDemoSimulation(page);
    await expect(page.getByTestId('review-badge')).toHaveCount(0);
    await page.getByRole('button', { name: /Bank Soal & Maqra/ }).first().click();
    await page.getByRole('tab', { name: 'Penetapan' }).or(page.getByRole('button', { name: 'Penetapan' })).first().click();
    await expect(page.getByRole('button', { name: 'Tambah Maqra Peserta' })).toBeVisible();
    await pickRowAction(page, 'Ubah maqra');
    await expect(page.getByTestId('onsite-maqra-scope')).toBeVisible();
    await page.getByTestId('onsite-maqra-end').last().fill('14');
    await page.getByTestId('onsite-maqra-reason').fill('Salah ketik ayat selesai');
    await page.getByTestId('onsite-maqra-submit').last().click();
    await expect(page.getByTestId('onsite-maqra-form')).toHaveCount(0);

    const badge = page.getByTestId('review-badge');
    await expect(badge).toHaveText('1');
    await page.getByRole('button', { name: /Log Aktivitas/ }).first().click();
    const notes = page.getByTestId('review-notes');
    await expect(notes).toContainText('diubah setelah dinilai');
    await expect(notes).not.toContainText(/mencurigakan|berbahaya/i);
    await expect(page.locator('main')).toContainText('Maqra peserta diubah');
    await page.getByTestId('review-note-seen').first().click();
    await expect(page.getByTestId('review-badge')).toHaveCount(0);
    await expect(notes).toHaveCount(0);
  });

  test('03. Menu bernama Live Publik', async ({ page }) => {
    await enterDemoSimulation(page);
    await page.getByRole('button', { name: /^Live Publik$/ }).first().click();
    await expect(page.getByRole('heading', { name: 'Live Publik' }).first()).toBeVisible();
  });
});
