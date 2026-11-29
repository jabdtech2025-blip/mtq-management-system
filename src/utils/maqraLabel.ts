import { AssignedMaqraItem, Question } from '../types/mtq';

type MaqraLike = Pick<AssignedMaqraItem, 'title'> &
  Partial<Pick<AssignedMaqraItem, 'questionId' | 'code' | 'surahName' | 'surahNumber' | 'startAyah' | 'endAyah' | 'pageNumber' | 'pageStart' | 'pageEnd'>>;

/** Lengkapi data surah/ayat/halaman maqra dari Bank Soal bila penetapan lama belum menyimpannya. */
export function enrichMaqra<T extends MaqraLike>(item: T, questions: Pick<Question, 'id' | 'surahName' | 'surahNumber' | 'startAyah' | 'endAyah' | 'pageStart' | 'pageEnd' | 'code'>[]): T {
  if (item.surahName && item.startAyah) return item;
  const q = item.questionId ? questions.find((x) => x.id === item.questionId) : undefined;
  if (!q) return item;
  return {
    ...item,
    code: item.code || q.code,
    surahName: item.surahName || q.surahName,
    surahNumber: item.surahNumber || q.surahNumber,
    startAyah: item.startAyah || q.startAyah,
    endAyah: item.endAyah || q.endAyah,
    pageStart: item.pageStart || q.pageStart,
    pageEnd: item.pageEnd || q.pageEnd
  };
}

/** Label ringkas satu baris, mis. "Al-An'am 95–99". */
export function maqraShortLabel(q: MaqraLike): string {
  if (q.surahName && q.startAyah) {
    return q.endAyah && q.endAyah !== q.startAyah ? `${q.surahName} ${q.startAyah}–${q.endAyah}` : `${q.surahName} ${q.startAyah}`;
  }
  return q.title;
}

/** Label lengkap, mis. "QS. Al-An'am (6): 95–99". */
export function maqraFullLabel(q: MaqraLike): string {
  if (q.surahName && q.startAyah) {
    const ayat = q.endAyah && q.endAyah !== q.startAyah ? `${q.startAyah}–${q.endAyah}` : `${q.startAyah}`;
    return `QS. ${q.surahName}${q.surahNumber ? ` (${q.surahNumber})` : ''}: ${ayat}`;
  }
  return q.title;
}

/** "Hal. 140" atau "Hal. 140–141" (kosong bila tidak diketahui). */
export function maqraPageLabel(q: MaqraLike, prefix = 'Hal.'): string {
  const start = q.pageStart || q.pageNumber;
  if (!start) return '';
  const end = q.pageEnd || start;
  return end !== start ? `${prefix} ${start}–${end}` : `${prefix} ${start}`;
}
