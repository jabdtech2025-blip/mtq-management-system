/**
 * Kode otomatis dari nama, mengikuti pola kode yang sudah dipakai aplikasi (TJW, FSH, TLW, ITQ):
 * huruf pertama tiap kata, lalu dua huruf mati berikutnya. Contoh:
 *   "Marhalah Ulya Wonosobo" → "MRH-ULY-WNS", "Tajwid" → "TJW", "Hifzhil Qur'an 10 Juz" → "HFZ-QRN-10-JZ".
 * Kata sambung diabaikan, maksimal 4 bagian. Bila kode sudah dipakai, ditambah -2, -3, dst.
 */
const FILLER = new Set(['dan', 'di', 'ke', 'dari', 'yang', 'untuk', 'atau', 'the', 'of', 'and', 'bin', 'binti']);
const VOWELS = new Set(['A', 'I', 'U', 'E', 'O']);

function wordCode(word: string): string {
  if (/^\d+$/.test(word)) return word;
  const letters = word.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!letters) return '';
  if (/^\d+$/.test(letters)) return letters;
  let code = letters[0];
  for (const ch of letters.slice(1)) {
    if (code.length >= 3) break;
    if (!VOWELS.has(ch) && ch !== code[code.length - 1]) code += ch;
  }
  // Kata pendek dengan sedikit huruf mati (mis. "Ulya" → ULY): lengkapi dengan huruf berikutnya
  if (code.length < 3) {
    for (const ch of letters.slice(1)) {
      if (code.length >= 3) break;
      if (!code.includes(ch)) code += ch;
    }
  }
  return code;
}

export function generateCode(name: string, existingCodes: Iterable<string> = [], maxParts = 4): string {
  const words = String(name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w && !FILLER.has(w.toLowerCase()));
  const base = words
    .slice(0, maxParts)
    .map(wordCode)
    .filter(Boolean)
    .join('-');
  if (!base) return '';
  const taken = new Set(Array.from(existingCodes, (c) => String(c || '').trim().toUpperCase()));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return base;
}

/** Kode kategori: kode bidang + nomor urut dua digit (TJW-01, TJW-02, …). */
export function generateCategoryCode(fieldCode: string, existingCodes: Iterable<string>): string {
  const prefix = String(fieldCode || '').trim().toUpperCase();
  if (!prefix) return '';
  const taken = new Set(Array.from(existingCodes, (c) => String(c || '').trim().toUpperCase()));
  for (let i = 1; i < 1000; i++) {
    const candidate = `${prefix}-${String(i).padStart(2, '0')}`;
    if (!taken.has(candidate)) return candidate;
  }
  return prefix;
}

/** Membuang spasi di awal & akhir serta spasi ganda di tengah nama. */
export function cleanName(value: string): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}
