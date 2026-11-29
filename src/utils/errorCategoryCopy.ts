import { ErrorCategory, RubricVersion } from '../types/mtq';

/**
 * Salin kategori kesalahan dari satu rubrik ke rubrik lain (Master Data & Rubrik).
 *
 * - Kategori dicocokkan ke bidang dengan NAMA yang sama di rubrik tujuan (mis. Tajwid → Tajwid).
 * - Kode kategori unik per penyelenggara (dipakai sebagai kunci hitungan kesalahan), jadi salinan
 *   mendapat kode baru: KODE-AKHIRAN (mis. TJW-IBT). Bila sudah dipakai, ditambah angka (-2, -3, ...).
 * - Kategori yang sudah ada di bidang tujuan (nama sama) dilewati agar tidak ganda.
 */
export type CategoryCopyStatus = 'copy' | 'exists' | 'no_field';

export interface CategoryCopyItem {
  source: ErrorCategory;
  sourceFieldName: string;
  status: CategoryCopyStatus;
  targetFieldId?: string;
  targetFieldName?: string;
  newCode: string;
}

const norm = (v?: string) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');

export function sanitizeCodeSuffix(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function planErrorCategoryCopy(params: {
  categories: ErrorCategory[];
  sourceRubric: RubricVersion;
  targetRubric: RubricVersion;
  codeSuffix: string;
}): CategoryCopyItem[] {
  const { categories, sourceRubric, targetRubric } = params;
  const suffix = sanitizeCodeSuffix(params.codeSuffix) || 'SALIN';
  const sourceFieldIds = new Set(sourceRubric.fields.map((f) => f.id));
  const targetFieldIds = new Set(targetRubric.fields.map((f) => f.id));
  const usedCodes = new Set(categories.map((c) => c.code.trim().toUpperCase()));

  return categories
    .filter((c) => c.fieldId && sourceFieldIds.has(c.fieldId))
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((source) => {
      const sourceField = sourceRubric.fields.find((f) => f.id === source.fieldId);
      const targetField = targetRubric.fields.find((f) => norm(f.name) === norm(sourceField?.name));
      const base: CategoryCopyItem = {
        source,
        sourceFieldName: sourceField?.name || '-',
        status: 'copy',
        newCode: ''
      };
      if (!targetField) return { ...base, status: 'no_field' as const };
      const exists = categories.some(
        (c) => c.fieldId && targetFieldIds.has(c.fieldId) && c.fieldId === targetField.id && norm(c.name) === norm(source.name)
      );
      if (exists) return { ...base, status: 'exists' as const, targetFieldId: targetField.id, targetFieldName: targetField.name };

      const root = source.code.trim().toUpperCase().replace(/-[A-Z0-9]+$/, '') || 'KAT';
      let candidate = `${root}-${suffix}`.slice(0, 20);
      let n = 2;
      while (usedCodes.has(candidate)) {
        const tail = `-${n}`;
        candidate = `${`${root}-${suffix}`.slice(0, 20 - tail.length)}${tail}`;
        n += 1;
      }
      usedCodes.add(candidate);
      return { ...base, targetFieldId: targetField.id, targetFieldName: targetField.name, newCode: candidate };
    });
}
