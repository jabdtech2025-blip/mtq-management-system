import React, { useEffect, useMemo, useState } from 'react';
import { getAllSurahs, pagesForRange, validateMaqraRange } from '../../services/quranIndex';
import { ui } from '../ui/formStyles';

export interface OnsiteMaqraValue {
  surahNumber: number;
  surahName: string;
  startAyah: number;
  endAyah: number;
  pageStart: number;
  pageEnd: number;
}

export interface OnsiteMaqraMeta {
  /** Alasan perubahan (wajib saat mengubah maqra yang sudah ada) */
  reason: string;
  /** 'all' = perbaiki soal untuk semua peserta yang memakainya; 'one' = ganti untuk peserta ini saja */
  scope: 'all' | 'one';
}

/**
 * Isian maqra peserta: surah, ayat mulai, ayat selesai; halaman Mushaf Madinah dihitung otomatis.
 * Dipakai hakim di lembar penilaian dan admin di Bank Soal & Maqra.
 */
export const OnsiteMaqraForm: React.FC<{
  submitLabel?: string;
  busy?: boolean;
  initial?: { surahNumber: number; startAyah: number; endAyah: number };
  /** Alasan wajib (mengubah maqra yang sudah ada) */
  reasonRequired?: boolean;
  /** Jumlah peserta LAIN yang memakai soal yang sama; >0 memunculkan pilihan cakupan */
  sharedWith?: number;
  /** Pesan galat dari penyimpanan (ditampilkan di atas tombol) */
  error?: string;
  onSubmit: (value: OnsiteMaqraValue, meta: OnsiteMaqraMeta) => void;
  onCancel?: () => void;
}> = ({ submitLabel = 'Tetapkan Maqra', busy = false, initial, reasonRequired = false, sharedWith = 0, error, onSubmit, onCancel }) => {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  const surahs = useMemo(() => getAllSurahs(), []);
  const [surahNumber, setSurahNumber] = useState<number>(initial?.surahNumber || 0);
  const [startAyah, setStartAyah] = useState<string>(initial ? String(initial.startAyah) : '');
  const [endAyah, setEndAyah] = useState<string>(initial ? String(initial.endAyah) : '');
  const [reason, setReason] = useState('');
  const [scope, setScope] = useState<'all' | 'one'>('one');

  const surah = surahs.find((s) => s.number === surahNumber);
  const start = Number(startAyah);
  const end = Number(endAyah);
  const filled = Boolean(surah) && start > 0 && end > 0;
  const unchanged = Boolean(initial) && initial!.surahNumber === surahNumber && initial!.startAyah === start && initial!.endAyah === end;

  const check = useMemo(() => {
    if (!filled) return null;
    const v = validateMaqraRange({ surahNumber, startAyah: start, endAyah: end });
    if (!v.valid) return { error: v.errors[0] };
    const pg = pagesForRange(surahNumber, start, end);
    return { pageStart: pg.pageStart, pageEnd: pg.pageEnd };
  }, [filled, surahNumber, start, end]);

  const pageLabel =
    check && 'pageStart' in check
      ? check.pageStart === check.pageEnd
        ? `Hal. ${check.pageStart}`
        : `Hal. ${check.pageStart}–${check.pageEnd}`
      : null;

  const reasonOk = !reasonRequired || reason.trim().length >= 5;
  const canSubmit = Boolean(check && 'pageStart' in check) && reasonOk && !unchanged && !busy && online;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !check || !('pageStart' in check)) return;
    onSubmit(
      { surahNumber, surahName: surah!.nameLatin, startAyah: start, endAyah: end, pageStart: check.pageStart!, pageEnd: check.pageEnd! },
      { reason: reason.trim(), scope }
    );
  };

  return (
    <form onSubmit={submit} className="space-y-3 text-left" data-testid="onsite-maqra-form">
      <label className="block">
        <span className={ui.label}>Surah</span>
        <select
          value={surahNumber || ''}
          onChange={(e) => {
            setSurahNumber(Number(e.target.value));
            setStartAyah('');
            setEndAyah('');
          }}
          className={ui.input}
          data-testid="onsite-maqra-surah"
          required
        >
          <option value="" disabled>
            Pilih surah
          </option>
          {surahs.map((s) => (
            <option key={s.number} value={s.number}>
              {s.number}. {s.nameLatin} ({s.verseCount} ayat)
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className={ui.label}>Ayat mulai</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={surah?.verseCount}
            value={startAyah}
            onChange={(e) => {
              setStartAyah(e.target.value);
              if (!endAyah || Number(endAyah) < Number(e.target.value)) setEndAyah(e.target.value);
            }}
            className={`${ui.input} tabular-nums`}
            data-testid="onsite-maqra-start"
            disabled={!surah}
            required
          />
        </label>
        <label className="block">
          <span className={ui.label}>Ayat selesai</span>
          <input
            type="number"
            inputMode="numeric"
            min={start || 1}
            max={surah?.verseCount}
            value={endAyah}
            onChange={(e) => setEndAyah(e.target.value)}
            className={`${ui.input} tabular-nums`}
            data-testid="onsite-maqra-end"
            disabled={!surah}
            required
          />
        </label>
      </div>
      {check && 'error' in check ? (
        <p className="text-xs text-rose-700" data-testid="onsite-maqra-error">
          {check.error}
        </p>
      ) : pageLabel ? (
        <p className="text-xs text-slate-600" data-testid="onsite-maqra-summary">
          <b className="text-slate-900">
            QS. {surah!.nameLatin} ({surah!.number}): {start}
            {end !== start ? `–${end}` : ''}
          </b>{' '}
          · {pageLabel} Mushaf Madinah
        </p>
      ) : (
        <p className="text-xs text-slate-500">Halaman mushaf terisi otomatis dari surah dan ayat.</p>
      )}

      {sharedWith > 0 && (
        <fieldset className="space-y-2 rounded-lg border border-slate-200 px-3 py-2.5" data-testid="onsite-maqra-scope">
          <legend className="px-1 text-xs font-semibold text-slate-700">Soal ini juga dipakai {sharedWith} peserta lain</legend>
          {(
            [
              ['one', 'Ganti untuk peserta ini saja', 'Peserta lain tetap memakai soal lama.'],
              ['all', `Perbaiki untuk semua (${sharedWith + 1} peserta)`, 'Untuk soal yang salah ketik.']
            ] as const
          ).map(([value, title, hint]) => (
            <label key={value} className="flex items-start gap-2.5 cursor-pointer text-[13px]">
              <input
                type="radio"
                name="onsite-maqra-scope"
                className="mt-0.5 h-4 w-4 accent-emerald-800 shrink-0"
                checked={scope === value}
                onChange={() => setScope(value)}
              />
              <span>
                <span className="font-semibold text-slate-900">{title}</span>
                <span className="block text-xs text-slate-500">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {reasonRequired && (
        <label className="block">
          <span className={ui.label}>
            Alasan perubahan <span className={ui.required}>*</span>
          </span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={300}
            placeholder="mis. Salah ketik ayat selesai, seharusnya 17"
            className={ui.input}
            data-testid="onsite-maqra-reason"
          />
          <span className="block text-xs text-slate-500 mt-1">Tercatat di Log Aktivitas.</span>
        </label>
      )}

      {!online && (
        <p className="text-xs text-amber-800" data-testid="onsite-maqra-offline">
          Perlu koneksi internet untuk menyimpan maqra.
        </p>
      )}
      {error && (
        <p className="text-xs text-rose-700" role="alert" data-testid="onsite-maqra-save-error">
          {error}
        </p>
      )}
      <div className="flex gap-2 justify-end pt-1">
        {onCancel && (
          <button type="button" onClick={onCancel} className={ui.btnSecondary}>
            Batal
          </button>
        )}
        <button type="submit" disabled={!canSubmit} className={ui.btnPrimary} data-testid="onsite-maqra-submit">
          {busy ? 'Menyimpan...' : submitLabel}
        </button>
      </div>
    </form>
  );
};
