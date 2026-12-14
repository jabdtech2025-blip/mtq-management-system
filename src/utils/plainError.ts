/**
 * Buang awalan kode teknis seperti "STAGE_ASSESSMENTS_ALREADY_STARTED: " dari pesan galat
 * agar yang tampil di layar hanya kalimat berbahasa biasa (DESIGN.md §1.5).
 */
export function plainErrorMessage(message: string | null | undefined): string {
  const text = (message || '').trim();
  return text.replace(/^[A-Z][A-Z0-9_]{3,}:\s*/, '');
}
