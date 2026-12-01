import {
  DEFAULT_R2_MUSHAF_BASE,
  getMushafPageSources,
  normalizeMushafBase,
  r2MushafUrl
} from '../services/mushafSource';

type TestResult = { name: string; success: boolean; details?: string };

/** Pengujian urutan sumber gambar mushaf (R2 → lokal → pihak ketiga). */
export function runMushafSourceTests(): { passed: number; failed: number; results: TestResult[] } {
  const results: TestResult[] = [];
  const check = (name: string, fn: () => void) => {
    try {
      fn();
      results.push({ name, success: true });
    } catch (err) {
      results.push({ name, success: false, details: err instanceof Error ? err.message : String(err) });
    }
  };
  const expect = (condition: boolean, message: string) => {
    if (!condition) throw new Error(message);
  };

  check('MSF-01. Alamat R2 bawaan dipakai bila VITE_MUSHAF_BASE_URL tidak diisi', () => {
    expect(normalizeMushafBase(undefined) === DEFAULT_R2_MUSHAF_BASE, 'bawaan');
    expect(normalizeMushafBase('https://cdn.contoh.id/') === 'https://cdn.contoh.id', 'garis miring akhir dibuang');
    expect(normalizeMushafBase('') === null && normalizeMushafBase('  ') === null, 'kosong = nonaktif');
    expect(normalizeMushafBase('cdn.contoh.id') === null, 'tanpa https ditolak');
  });

  check('MSF-02. Nama file R2 tiga digit: page001.webp … page604.webp', () => {
    expect(r2MushafUrl(1, 'https://m.id') === 'https://m.id/page001.webp', String(r2MushafUrl(1, 'https://m.id')));
    expect(r2MushafUrl(604, 'https://m.id') === 'https://m.id/page604.webp', 'halaman 604');
    expect(r2MushafUrl(1, null) === null, 'R2 nonaktif');
  });

  check('MSF-03. Urutan sumber: R2, lalu lokal (bila ada), lalu pihak ketiga', () => {
    const withLocal = getMushafPageSources(5, true, 'https://m.id');
    expect(withLocal[0] === 'https://m.id/page005.webp', `pertama: ${withLocal[0]}`);
    expect(withLocal[1] === '/mushaf/page005.webp', `kedua: ${withLocal[1]}`);
    expect(withLocal.length === 4 && withLocal[2].includes('android.quran.com') && withLocal[3].includes('everyayah.com'), 'cadangan');
    const noLocal = getMushafPageSources(5, false, 'https://m.id');
    expect(noLocal.length === 3 && noLocal[0] === 'https://m.id/page005.webp', 'tanpa lokal');
    const noR2 = getMushafPageSources(5, false, null);
    expect(noR2.length === 2 && noR2[0].includes('android.quran.com'), 'R2 nonaktif');
  });

  const passed = results.filter((r) => r.success).length;
  return { passed, failed: results.length - passed, results };
}
