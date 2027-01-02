import { Locator, Page } from '@playwright/test';

/** Buka menu ⋯ baris ke-n lalu pilih tindakannya (v1.7.0: tindakan baris tabel ada di satu menu). */
export async function pickRowAction(page: Page, item: string | RegExp, opts: { scope?: Locator; nth?: number } = {}) {
  const scope = opts.scope ?? page.locator('main');
  await scope.locator('button[aria-haspopup="menu"][aria-label^="Tindakan"]').locator('visible=true').nth(opts.nth ?? 0).click();
  await page.getByRole('menuitem', { name: item }).click();
}
