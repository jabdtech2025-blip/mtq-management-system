export type MasterDataTabId = 'kategori' | 'rubrik' | 'aturan_cabang' | 'babak' | 'cabang' | 'hakim';

/** Minta Master Data & Rubrik terbuka pada tab tertentu saat halaman itu dibuka berikutnya. */
export function requestMasterDataTab(tab: MasterDataTabId): void {
  try {
    sessionStorage.setItem('mtq_master_tab', tab);
  } catch {
    /* penyimpanan tidak tersedia: Master Data terbuka di tab pertama */
  }
}
