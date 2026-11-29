import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, RotateCcw, Save } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { supabaseDataService } from '../../services/supabaseDataService';
import { LiveFrame } from '../../live/LiveFrame';
import { LiveDisplayCard } from '../../live/LiveDisplayCard';
import { DEFAULT_LIVE_SETTINGS, LiveScale, LiveSettings, normalizeLiveSettings } from '../../live/liveSettings';
import { LiveDisplay } from '../../services/liveScoring';

/** Contoh peserta untuk pratinjau (bukan data nyata). */
const SAMPLE_DISPLAY = (withMaqra: boolean): LiveDisplay => ({
  stageName: 'Penyisihan',
  branchName: 'Marhalah Ibtidaiyyah',
  hideNames: false,
  position: 1,
  total: 10,
  participant: {
    lotteryNumber: '07',
    name: 'Nama Peserta Contoh',
    fatherName: 'Nama Ayah Contoh',
    age: 11,
    nameHidden: false,
    origin: 'Asal Instansi Contoh',
    branchName: 'Marhalah Ibtidaiyyah',
    maqraCount: 2,
    maqra: withMaqra
      ? { index: 1, surahName: 'Al-Mulk', surahNumber: 67, startAyah: 1, endAyah: 10, pageStart: 562, pageEnd: 563 }
      : null
  }
});

const SAMPLE_SPONSORS = [1, 2, 3].map((i) => ({
  url: `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='#fff'/><circle cx='50' cy='42' r='24' fill='none' stroke='#047857' stroke-width='6'/><text x='50' y='88' font-family='Arial' font-weight='700' font-size='14' text-anchor='middle' fill='#047857'>LOGO ${i}</text></svg>`
  )}`,
  name: `Contoh ${i}`
}));

const Toggle: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }> = ({
  label,
  checked,
  onChange,
  testId
}) => (
  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} className="h-4 w-4 accent-purple-700" />
    {label}
  </label>
);

const TextField: React.FC<{ label: string; value: string; onChange: (v: string) => void; max: number; testId?: string; multiline?: boolean }> = ({
  label,
  value,
  onChange,
  max,
  testId,
  multiline
}) => (
  <label className="block text-sm">
    <span className="block text-xs font-semibold text-slate-600 mb-1">{label}</span>
    {multiline ? (
      <textarea
        value={value}
        maxLength={max}
        rows={2}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
      />
    ) : (
      <input
        type="text"
        value={value}
        maxLength={max}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
      />
    )}
  </label>
);

/**
 * Superadmin → Konten Situs → Halaman Live: pengaturan layar Live semua penyelenggara (site_content 'live').
 */
export const LiveSettingsEditor: React.FC<{ canSave: boolean }> = ({ canSave }) => {
  const { addNotification } = useMtq();
  const [draft, setDraft] = useState<LiveSettings>(DEFAULT_LIVE_SETTINGS);
  const [saved, setSaved] = useState<LiveSettings>(DEFAULT_LIVE_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [previewMaqra, setPreviewMaqra] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supabaseDataService.fetchSiteContentAdmin('live').then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        const next = normalizeLiveSettings(res.data.content);
        setDraft(next);
        setSaved(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const set = <K extends keyof LiveSettings>(key: K, value: LiveSettings[K]) => {
    setMessage(null);
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);

  const save = async () => {
    const clean = normalizeLiveSettings(draft);
    setSaving(true);
    try {
      const res = await supabaseDataService.saveSiteContent('live', clean as unknown as Record<string, unknown>);
      if (res.success) {
        setSaved(clean);
        setDraft(clean);
        setMessage({ type: 'success', text: 'Pengaturan Halaman Live tersimpan. Layar Live memakai pengaturan baru saat dibuka atau dimuat ulang.' });
        addNotification({ title: 'Halaman Live Diperbarui', message: 'Pengaturan layar Live tersimpan.', type: 'success', module: 'Konten Situs' });
      } else {
        setMessage({ type: 'error', text: res.message });
      }
    } finally {
      setSaving(false);
    }
  };

  const msgStyle =
    message?.type === 'success'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
      : message?.type === 'error'
      ? 'bg-rose-50 border-rose-200 text-rose-900'
      : 'bg-slate-50 border-slate-200 text-slate-700';
  const MsgIcon = message?.type === 'success' ? CheckCircle2 : message?.type === 'error' ? AlertTriangle : Info;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" data-testid="live-settings-editor">
      <div className="space-y-5">
        <section className="rounded-lg border border-slate-200 bg-white shadow-sm p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Ukuran tampilan</h3>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50" role="radiogroup" aria-label="Ukuran tampilan">
            {(['kecil', 'sedang', 'besar'] as LiveScale[]).map((sc) => (
              <button
                key={sc}
                type="button"
                role="radio"
                aria-checked={draft.scale === sc}
                onClick={() => set('scale', sc)}
                data-testid={`live-scale-${sc}`}
                className={`px-3 py-1.5 rounded-md text-sm font-semibold capitalize cursor-pointer ${
                  draft.scale === sc ? 'bg-white shadow-sm text-purple-800' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {sc}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500">Kecil untuk laptop/monitor dekat, Besar untuk proyektor atau TV yang dilihat dari jauh.</p>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white shadow-sm p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Data peserta yang tampil</h3>
          <div className="grid grid-cols-2 gap-2">
            <Toggle label="Nomor undian" checked={draft.show.lottery} onChange={(v) => set('show', { ...draft.show, lottery: v })} />
            <Toggle label="Nama ayah" checked={draft.show.father} onChange={(v) => set('show', { ...draft.show, father: v })} />
            <Toggle label="Usia" checked={draft.show.age} onChange={(v) => set('show', { ...draft.show, age: v })} testId="live-show-age" />
            <Toggle label="Asal instansi" checked={draft.show.origin} onChange={(v) => set('show', { ...draft.show, origin: v })} />
            <Toggle label="Logo pendukung" checked={draft.show.sponsors} onChange={(v) => set('show', { ...draft.show, sponsors: v })} />
          </div>
          <p className="text-xs text-slate-500">Nama peserta selalu tampil (kecuali disembunyikan panitia di halaman Sesi Live). Nilai tidak pernah tampil.</p>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white shadow-sm p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Label</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextField label="Nomor undian" value={draft.labels.lottery} max={30} onChange={(v) => set('labels', { ...draft.labels, lottery: v })} testId="live-label-lottery" />
            <TextField label="Nama ayah" value={draft.labels.father} max={30} onChange={(v) => set('labels', { ...draft.labels, father: v })} />
            <TextField label="Usia" value={draft.labels.age} max={30} onChange={(v) => set('labels', { ...draft.labels, age: v })} />
            <TextField label="Maqra" value={draft.labels.maqra} max={30} onChange={(v) => set('labels', { ...draft.labels, maqra: v })} />
            <TextField label="Judul logo pendukung" value={draft.labels.sponsors} max={30} onChange={(v) => set('labels', { ...draft.labels, sponsors: v })} />
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white shadow-sm p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Atribusi aplikasi</h3>
          <Toggle
            label="Tampilkan atribusi di kanan bawah"
            checked={draft.attribution.show}
            onChange={(v) => set('attribution', { ...draft.attribution, show: v })}
            testId="live-attribution-show"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextField label="Teks pembuka" value={draft.attribution.prefix} max={40} onChange={(v) => set('attribution', { ...draft.attribution, prefix: v })} />
            <TextField label="Nama" value={draft.attribution.name} max={40} onChange={(v) => set('attribution', { ...draft.attribution, name: v })} />
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white shadow-sm p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Pesan layar</h3>
          <TextField label="Belum ada sesi berjalan" value={draft.messages.noSession} max={240} multiline onChange={(v) => set('messages', { ...draft.messages, noSession: v })} />
          <TextField label="Sedang memuat" value={draft.messages.loading} max={80} onChange={(v) => set('messages', { ...draft.messages, loading: v })} />
          <TextField label="Koneksi terputus" value={draft.messages.offline} max={240} multiline onChange={(v) => set('messages', { ...draft.messages, offline: v })} />
        </section>

        {message && (
          <div role={message.type === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-md border p-3 text-sm ${msgStyle}`} data-testid="live-settings-message">
            <MsgIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{message.text}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canSave || saving || !dirty}
            onClick={() => void save()}
            data-testid="live-settings-save"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-white bg-purple-800 hover:bg-purple-900 disabled:bg-slate-300 rounded-lg cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Menyimpan…' : 'Simpan Pengaturan'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setDraft(DEFAULT_LIVE_SETTINGS);
              setMessage({ type: 'info', text: 'Isian dikembalikan ke bawaan. Tekan Simpan untuk menerapkan.' });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Kembalikan Bawaan
          </button>
        </div>
      </div>

      <div className="space-y-2 xl:sticky xl:top-4 self-start">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-slate-800">Pratinjau</span>
          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input type="checkbox" checked={previewMaqra} onChange={(e) => setPreviewMaqra(e.target.checked)} className="accent-purple-700" />
            Maqra tampil
          </label>
        </div>
        <LiveFrame
          organizerName="Nama Penyelenggara"
          sponsorLogos={SAMPLE_SPONSORS}
          sponsorAlign={previewMaqra ? 'info' : 'center'}
          settings={draft}
          compact
        >
          <LiveDisplayCard display={SAMPLE_DISPLAY(previewMaqra)} settings={draft} showMushaf={false} compact />
        </LiveFrame>
        <p className="text-xs text-slate-500">
          Pratinjau diperkecil dan memakai data contoh. Logo penyelenggara dan logo pendukung diatur per penyelenggara di Manajemen Penyelenggara → Edit.
        </p>
      </div>
    </div>
  );
};

export default LiveSettingsEditor;
