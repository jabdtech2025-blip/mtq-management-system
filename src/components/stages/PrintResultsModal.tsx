import React, { useEffect, useMemo, useState } from 'react';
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

  const html = useMemo(
    () =>
      isOpen
        ? buildResultsDocument({
            ...base,
            rows,
            kind,
            showScore,
            showFields: showFields && base.fields.length > 0,
            showOrigin,
            signers: settings.signers,
            place: settings.place,
            date
          })
        : '',
    [isOpen, base, rows, kind, showScore, showFields, showOrigin, settings, date]
  );

  const handlePrint = async () => {
    setBusy(true);
    try {
      await savePrintSettings(tenantId, settings, useDb).catch(() => undefined);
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
      subtitle={`${base.branchName} · ${base.stageName}`}
      size="lg"
      bodyClassName="p-0"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button
            variant="primary"
            onClick={() => void handlePrint()}
            disabled={busy || printable === 0}
            data-testid="print-results-submit"
          >
            Cetak atau simpan PDF
          </Button>
        </>
      }
    >
      <div className="grid lg:grid-cols-[340px_minmax(0,1fr)]" data-testid="print-results-modal">
        <div className="space-y-6 px-4 py-5 md:px-6">
          <fieldset>
            <legend className={`${ui.sectionTitle} mb-2`}>Dokumen</legend>
            <div className="space-y-2.5" role="radiogroup" aria-label="Dokumen">
              {DOCS.map((d) => (
                <label key={d.id} className="flex items-center gap-2.5 text-sm text-slate-900 cursor-pointer">
                  <input type="radio" name="dokumen-cetak" checked={kind === d.id} onChange={() => setKind(d.id)} data-testid={`print-doc-${d.id}`} className="h-4 w-4 accent-emerald-800" />
                  {d.title}
                </label>
              ))}
            </div>
            {kind === 'juara' && printable === 0 && (
              <p className="mt-2 text-[13px] text-slate-500">Tersedia setelah babak final disahkan.</p>
            )}
          </fieldset>

          <fieldset>
            <legend className={`${ui.sectionTitle} mb-2`}>Kolom</legend>
            <div className="flex flex-col gap-2.5">
              <Check label="Nilai akhir" checked={showScore} onChange={setShowScore} testId="print-show-score" />
              {base.fields.length > 0 && (
                <Check label="Nilai per bidang" checked={showFields} onChange={setShowFields} testId="print-show-fields" />
              )}
              <Check label="Asal peserta" checked={showOrigin} onChange={setShowOrigin} />
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className={`${ui.sectionTitle} mb-2`}>Tanda tangan</legend>
            {settings.signers.map((s, i) => (
              <div key={i} className="space-y-2">
                <input className={ui.input} value={s.title} maxLength={60} placeholder="Jabatan" aria-label={`Jabatan ${i + 1}`} onChange={(e) => setSigner(i, 'title', e.target.value)} data-testid={`print-signer-title-${i}`} />
                <input className={ui.input} value={s.name} maxLength={80} placeholder="Nama" aria-label={`Nama ${i + 1}`} onChange={(e) => setSigner(i, 'name', e.target.value)} data-testid={`print-signer-name-${i}`} />
              </div>
            ))}
          </fieldset>

          <div className="space-y-3">
            <div>
              <p className={ui.sectionTitle}>Tempat dan tanggal</p>
            </div>
            <input className={ui.input} value={settings.place} maxLength={60} placeholder="Kota" aria-label="Tempat" onChange={(e) => setSettings((s) => ({ ...s, place: e.target.value }))} data-testid="print-place" />
            <input type="date" className={ui.input} value={date} aria-label="Tanggal" onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <div className="hidden lg:block border-l border-slate-200 bg-slate-100 p-8">
          {/* Pratinjau A4 (794×1123) diperkecil agar muat */}
          <div className="sticky top-8 mx-auto w-[476px] h-[674px] overflow-hidden bg-white shadow-sm">
            <iframe title="Pratinjau dokumen" srcDoc={html.replace('</head>', '<style>body{padding:68px}</style></head>')} tabIndex={-1} className="w-[794px] h-[1123px] origin-top-left scale-[0.6] border-0 pointer-events-none" />
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default PrintResultsModal;
