import React, { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { Button, Modal } from '../ui';
import { ui } from '../ui/formStyles';
import {
  ResultsDocKind,
  ResultsDocParams,
  ResultsDocRow,
  buildResultsDocument,
  printHtmlDocument,
  rowsForKind
} from '../../print/resultsDocument';
import { DEFAULT_PRINT_SETTINGS, PrintSettings, loadPrintSettings, savePrintSettings } from '../../print/printSettings';

const DOCS: Array<{ id: ResultsDocKind; title: string; desc: string }> = [
  { id: 'peringkat', title: 'Daftar peringkat', desc: 'Semua peserta babak ini beserta status lolos.' },
  { id: 'juara', title: 'Daftar juara', desc: 'Juara 1 sampai jumlah juara babak (untuk babak final).' },
  { id: 'berita', title: 'Berita acara pengesahan', desc: 'Pernyataan pengesahan, daftar yang lolos/juara, dan kolom tanda tangan.' }
];

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const Check: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }> = ({
  label,
  checked,
  onChange,
  testId
}) => (
  <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="w-4 h-4 accent-emerald-800"
      data-testid={testId}
    />
    {label}
  </label>
);

/**
 * Dialog cetak hasil babak: pilih dokumen, kolom yang tampil, penanda tangan, tempat & tanggal.
 * Penanda tangan dan tempat disimpan per penyelenggara (database; cadangan di perangkat).
 */
export const PrintResultsModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  tenantId: string;
  useDb: boolean;
  base: Omit<ResultsDocParams, 'kind' | 'showScore' | 'showFields' | 'showOrigin' | 'signers' | 'place' | 'date'>;
  rows: ResultsDocRow[];
}> = ({ isOpen, onClose, tenantId, useDb, base, rows }) => {
  const isFinalStage = !base.nextStageName;
  const [kind, setKind] = useState<ResultsDocKind>('peringkat');
  const [showScore, setShowScore] = useState(true);
  const [showFields, setShowFields] = useState(false);
  const [showOrigin, setShowOrigin] = useState(true);
  const [settings, setSettings] = useState<PrintSettings>(DEFAULT_PRINT_SETTINGS);
  const [date, setDate] = useState(todayIso);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setKind(isFinalStage && base.isFinalized ? 'juara' : 'peringkat');
    setDate(todayIso());
    let cancelled = false;
    void loadPrintSettings(tenantId, useDb).then((s) => {
      if (!cancelled) setSettings(s);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, tenantId, useDb, isFinalStage, base.isFinalized]);

  const setSigner = (i: number, key: 'title' | 'name', value: string) =>
    setSettings((s) => ({ ...s, signers: s.signers.map((x, idx) => (idx === i ? { ...x, [key]: value } : x)) }));

  const printable = rowsForKind(kind, rows).length;

  const handlePrint = async () => {
    setBusy(true);
    try {
      await savePrintSettings(tenantId, settings, useDb).catch(() => undefined);
      const html = buildResultsDocument({
        ...base,
        rows,
        kind,
        showScore,
        showFields: showFields && base.fields.length > 0,
        showOrigin,
        signers: settings.signers,
        place: settings.place,
        date
      });
      await printHtmlDocument(html);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Cetak hasil"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button
            variant="primary"
            leftIcon={<Printer />}
            onClick={() => void handlePrint()}
            disabled={busy || printable === 0}
            data-testid="print-results-submit"
          >
            Cetak / Simpan PDF
          </Button>
        </>
      }
    >
      <div className="space-y-4" data-testid="print-results-modal">
        <div>
          <p className={ui.label}>Dokumen</p>
          <div className="grid gap-2" role="radiogroup" aria-label="Dokumen">
            {DOCS.map((d) => {
              const on = kind === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setKind(d.id)}
                  data-testid={`print-doc-${d.id}`}
                  className={`flex items-start gap-3 text-left px-3.5 py-3 rounded-lg border cursor-pointer ${
                    on ? 'border-emerald-800 bg-emerald-50/60 ring-1 ring-emerald-800' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-4 h-4 rounded-full shrink-0 ${on ? 'border-[5px] border-emerald-800' : 'border-[1.5px] border-slate-400'}`}
                  />
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">{d.title}</span>
                    <span className="block text-[13px] text-slate-500">{d.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {kind === 'juara' && printable === 0 && (
            <p className="text-xs text-amber-700 mt-2">Belum ada juara pada babak ini. Daftar juara tersedia setelah babak final disahkan.</p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <p className={ui.label}>Cabang</p>
            <input className={ui.input} value={base.branchName} readOnly />
          </div>
          <div>
            <p className={ui.label}>Babak</p>
            <input className={ui.input} value={base.stageName} readOnly />
          </div>
        </div>
        <p className="text-xs text-slate-500 -mt-2">Cabang dan babak mengikuti pilihan di halaman.</p>

        <div className="flex flex-wrap gap-x-7 gap-y-2.5">
          <Check label="Tampilkan nilai akhir" checked={showScore} onChange={setShowScore} testId="print-show-score" />
          {base.fields.length > 0 && (
            <Check label="Tampilkan nilai per bidang" checked={showFields} onChange={setShowFields} testId="print-show-fields" />
          )}
          <Check label="Tampilkan asal kafilah" checked={showOrigin} onChange={setShowOrigin} />
        </div>

        <div>
          <p className={ui.label}>Penanda tangan</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {settings.signers.map((s, i) => (
              <div key={i} className="grid gap-2">
                <input
                  className={ui.input}
                  value={s.title}
                  maxLength={60}
                  placeholder="Jabatan"
                  onChange={(e) => setSigner(i, 'title', e.target.value)}
                  data-testid={`print-signer-title-${i}`}
                />
                <input
                  className={ui.input}
                  value={s.name}
                  maxLength={80}
                  placeholder={i === 0 ? 'Nama ketua dewan hakim' : 'Nama ketua panitia'}
                  onChange={(e) => setSigner(i, 'name', e.target.value)}
                  data-testid={`print-signer-name-${i}`}
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 mt-1.5">
            Tempat dan penanda tangan diingat untuk cetakan berikutnya. Kosongkan jabatan dan nama bila tidak perlu.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <p className={ui.label}>Tempat</p>
            <input
              className={ui.input}
              value={settings.place}
              maxLength={60}
              placeholder="mis. Purwokerto"
              onChange={(e) => setSettings((s) => ({ ...s, place: e.target.value }))}
              data-testid="print-place"
            />
          </div>
          <div>
            <p className={ui.label}>Tanggal</p>
            <input type="date" className={ui.input} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        {!base.isFinalized && (
          <p className="text-xs text-amber-700">Babak ini belum disahkan. Cetakan diberi tanda DRAF.</p>
        )}
      </div>
    </Modal>
  );
};

export default PrintResultsModal;
