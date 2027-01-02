import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, RotateCcw, Save, Upload } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { supabaseDataService } from '../../services/supabaseDataService';
import { LiveFrame } from '../../live/LiveFrame';
import { LiveDisplayCard } from '../../live/LiveDisplayCard';
import { LiveCoverScreen } from '../../live/LiveCoverScreen';
import {
  DEFAULT_LIVE_SETTINGS,
  LIVE_BACKGROUND_MAX_LENGTH,
  LIVE_BACKGROUND_PRESETS,
  LIVE_STYLES,
  LiveScale,
  LiveSettings,
  normalizeLiveSettings,
  safeLiveBackgroundUrl
} from '../../live/liveSettings';
import { LiveDisplay } from '../../services/liveScoring';
import { ui } from '../ui/formStyles';

/** Contoh acara untuk pratinjau layar pembuka (bukan data nyata). */
const SAMPLE_COVER = {
  eventName: "Musabaqah Hifzhil & Tilawatil Qur'an",
  organizerName: 'Nama Penyelenggara',
  region: 'Kabupaten Contoh',
  period: '5–7 Januari 2027',
  branchName: 'Marhalah Ibtidaiyyah',
  stageName: 'Penyisihan'
};

/** Perkecil foto latar (maks. 1600 px, JPEG) menjadi data URI di bawah batas penyimpanan. */
async function resizeBackgroundFile(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Format gambar latar harus JPG, PNG, atau WebP.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Ukuran berkas gambar latar maksimal 10 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Berkas tidak dapat dibaca sebagai gambar.'));
      el.src = url;
    });
    for (const [side, quality] of [
      [1600, 0.8],
      [1280, 0.72],
      [1024, 0.65]
    ] as const) {
      const w = img.naturalWidth || side;
      const h = img.naturalHeight || side;
      const scale = Math.min(1, side / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Peramban tidak mendukung pengolahan gambar.');
      ctx.fillStyle = '#022c22';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const out = canvas.toDataURL('image/jpeg', quality);
      if (out.length <= LIVE_BACKGROUND_MAX_LENGTH) return out;
    }
    throw new Error('Gambar latar terlalu besar setelah diperkecil. Gunakan gambar lain.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Contoh peserta untuk pratinjau (bukan data nyata). */
const SAMPLE_DISPLAY = (withMaqra: boolean): LiveDisplay => ({
  stageName: 'Penyisihan',
  branchName: 'Marhalah Ibtidaiyyah',
  hideNames: false,
  position: 1,
  total: 10,
  cover: false,
  coverMessage: null,
  announcement: null,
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
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} className="h-4 w-4 accent-emerald-700" />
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
        className={ui.textarea}
      />
    ) : (
      <input
        type="text"
        value={value}
        maxLength={max}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        className={ui.input}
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
  const [previewMode, setPreviewMode] = useState<'peserta' | 'pembuka'>('peserta');
  const [bgLink, setBgLink] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supabaseDataService.fetchSiteContentAdmin('live').then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        const next = normalizeLiveSettings(res.data.content);
        setDraft(next);
        setSaved(next);
        setBgLink(next.background.imageUrl.startsWith('data:') ? '' : next.background.imageUrl);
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
  const setBackgroundImage = (imageUrl: string) => set('background', { ...draft.background, preset: 'gambar', imageUrl });
  const onBgLinkChange = (v: string) => {
    setBgLink(v);
    const t = v.trim();
    if (!t) setBackgroundImage('');
    else if (safeLiveBackgroundUrl(t)) setBackgroundImage(t);
  };
  const bgLinkInvalid = bgLink.trim() !== '' && !safeLiveBackgroundUrl(bgLink.trim());
  const onUploadBackground = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await resizeBackgroundFile(file);
      setBgLink('');
      setBackgroundImage(dataUrl);
    } catch (e) {
      setMessage({ type: 'error', text: (e as Error).message });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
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
        <section className="rounded-lg border border-slate-200 bg-white shadow-sm p-4 space-y-3" data-testid="live-style-card">
          <h3 className="text-sm font-semibold text-slate-900">Gaya sajian</h3>
          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Gaya sajian">
            {LIVE_STYLES.map((st) => {
              const on = draft.style === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set('style', st.id)}
                  data-testid={`live-style-${st.id}`}
                  className={`min-w-0 rounded-md border p-2 text-left cursor-pointer ${on ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200 hover:border-slate-300'}`}
                >
                  <span className={`relative flex aspect-video w-full overflow-hidden rounded-sm ${st.id === 'klasik' ? 'bg-gradient-to-br from-emerald-800 to-emerald-950 text-white' : 'lp'}`} data-live-style={st.id} style={st.id === 'klasik' ? undefined : { background: 'var(--lp-bg)' }} aria-hidden="true">
                    {st.id === 'gading' ? (
                      <span className="m-auto flex w-[80%] items-center gap-2"><b className="lp-aksen lp-serif text-2xl">07</b><span className="lp-garis border-l pl-2 lp-serif text-xs">Nama Peserta</span></span>
                    ) : st.id === 'zamrud' ? (
                      <span className="mt-auto p-2.5"><span className="lp-aksen block text-[8px]">Nomor undian 07</span><b className="text-sm font-semibold">Nama Peserta</b></span>
                    ) : (
                      <span className="m-auto text-center"><span className={`block text-xs ${st.id === 'panggung' ? 'lp-aksen' : 'text-emerald-300'}`}>07</span><b className="text-xs font-semibold">Nama Peserta</b></span>
                    )}
                  </span>
                  <span className="mt-2 block text-[13px] font-medium text-slate-900">{st.label}</span>
                  <span className="block text-xs text-slate-500">{st.desc}</span>
                </button>
              );
            })}
          </div>
        </section>

        {draft.style === 'klasik' && (
        <section className="rounded-lg border border-slate-200 bg-white shadow-sm p-4 space-y-3" data-testid="live-background-card">
          <h3 className="text-sm font-bold text-slate-900">Latar layar</h3>
          <div className="flex flex-wrap gap-4" role="radiogroup" aria-label="Latar layar">
            {LIVE_BACKGROUND_PRESETS.map((bg) => {
              const active = draft.background.preset === bg.id;
              const img = safeLiveBackgroundUrl(draft.background.imageUrl);
              const swatch = bg.id === 'gambar' ? (img ? `center / cover no-repeat url("${img}")` : '#e2e8f0') : bg.swatch;
              return (
                <button
                  key={bg.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => set('background', { ...draft.background, preset: bg.id })}
                  data-testid={`live-bg-${bg.id}`}
                  className="flex flex-col items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
                >
                  <span
                    className={`block w-14 h-9 rounded-lg ${active ? 'ring-2 ring-offset-2 ring-emerald-800' : 'border border-slate-200'}`}
                    style={{ background: swatch }}
                  />
                  {bg.label}
                </button>
              );
            })}
          </div>
          {draft.background.preset === 'gambar' && (
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600">Gambar latar</span>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={bgLink}
                  placeholder={draft.background.imageUrl.startsWith('data:') ? 'Gambar terunggah dipakai' : 'https://…/latar-aula.jpg'}
                  onChange={(e) => onBgLinkChange(e.target.value)}
                  data-testid="live-bg-link"
                  className={ui.input}
                />
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void onUploadBackground(e.target.files?.[0])}
                  data-testid="live-bg-file"
                />
                <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className={ui.btnSmall}>
                  <Upload className="w-4 h-4" />
                  {uploading ? 'Memproses…' : 'Unggah'}
                </button>
              </div>
              {bgLinkInvalid && <p className="text-xs text-rose-700">Tautan gambar harus diawali https:// dan tanpa spasi.</p>}
              <div className="pt-1">
                <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1.5">
                  <label htmlFor="live-bg-overlay">Kegelapan lapisan</label>
                  <span className="text-slate-900 tabular-nums">{draft.background.overlay}%</span>
                </div>
                <input
                  id="live-bg-overlay"
                  type="range"
                  min={0}
                  max={90}
                  step={5}
                  value={draft.background.overlay}
                  onChange={(e) => set('background', { ...draft.background, overlay: Number(e.target.value) })}
                  className="w-full accent-emerald-800 cursor-pointer"
                  data-testid="live-bg-overlay"
                />
                <div className="flex justify-between text-[11px] text-slate-400 mt-0.5">
                  <span>Gambar lebih jelas</span>
                  <span>Tulisan lebih mudah dibaca</span>
                </div>
              </div>
            </div>
          )}
        </section>
        )}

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
                  draft.scale === sc ? 'bg-white shadow-sm text-emerald-800' : 'text-slate-500 hover:text-slate-800'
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
            <Toggle label="Nama peserta" checked={draft.show.name} onChange={(v) => set('show', { ...draft.show, name: v })} testId="live-show-name" />
            <Toggle label="Cabang & babak" checked={draft.show.branch} onChange={(v) => set('show', { ...draft.show, branch: v })} testId="live-show-branch" />
            <Toggle label="Maqra" checked={draft.show.maqra} onChange={(v) => set('show', { ...draft.show, maqra: v })} testId="live-show-maqra" />
            <Toggle
              label={'Label maqra (mis. "Maqra 1 dari 2")'}
              checked={draft.show.maqraLabel}
              onChange={(v) => set('show', { ...draft.show, maqraLabel: v })}
              testId="live-show-maqra-label"
            />
          </div>
          <p className="text-xs text-slate-500">
            Matikan Nama peserta untuk lomba yang perlu menjaga privasi, misalnya lomba anak. Mushaf tetap tampil saat panitia menampilkan maqra. Nilai tidak pernah tampil.
          </p>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white shadow-sm p-4 space-y-3" data-testid="live-cover-card">
          <h3 className="text-sm font-bold text-slate-900">Layar pembuka</h3>
          <TextField
            label="Teks sambutan"
            value={draft.cover.greeting}
            max={60}
            onChange={(v) => set('cover', { ...draft.cover, greeting: v })}
            testId="live-cover-greeting-input"
          />
          <div className="grid grid-cols-2 gap-2">
            {([
              ['logo', 'Logo penyelenggara'],
              ['eventName', 'Nama acara'],
              ['details', 'Penyelenggara, wilayah & periode'],
              ['session', 'Cabang & babak sesi'],
              ['clock', 'Jam'],
              ['sponsors', 'Logo pendukung']
            ] as const).map(([key, label]) => (
              <Toggle
                key={key}
                label={label}
                checked={draft.cover.show[key]}
                onChange={(v) => set('cover', { ...draft.cover, show: { ...draft.cover.show, [key]: v } })}
                testId={`live-cover-show-${key}`}
              />
            ))}
          </div>
          <p className="text-xs text-slate-500">
            Tampil saat sesi baru dimulai dan saat panitia mengalihkan layar (mis. istirahat). Logo, nama acara, wilayah, dan periode diambil dari data penyelenggara.
          </p>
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
            className={ui.btnPrimary}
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
            className={ui.btnSmall}
          >
            <RotateCcw className="w-4 h-4" />
            Kembalikan Bawaan
          </button>
        </div>
      </div>

      <div className="space-y-2 xl:sticky xl:top-4 self-start">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-slate-800">Pratinjau</span>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50" role="radiogroup" aria-label="Pratinjau">
            {([
              ['peserta', 'Peserta'],
              ['pembuka', 'Layar pembuka']
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={previewMode === id}
                onClick={() => setPreviewMode(id)}
                data-testid={`live-preview-${id}`}
                className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  previewMode === id ? 'bg-white shadow-sm text-emerald-800' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <LiveFrame
          organizerName="Nama Penyelenggara"
          sponsorLogos={SAMPLE_SPONSORS}
          sponsorAlign="info"
          settings={draft}
          showHeader={previewMode === 'peserta'}
          showSponsors={previewMode === 'pembuka' ? draft.cover.show.sponsors : undefined}
          compact
        >
          {previewMode === 'peserta' ? (
            <LiveDisplayCard display={SAMPLE_DISPLAY(true)} settings={draft} showMushaf={false} compact />
          ) : (
            <LiveCoverScreen info={SAMPLE_COVER} settings={draft} compact />
          )}
        </LiveFrame>
        <p className="text-xs text-slate-500">
          Pratinjau diperkecil dan memakai data contoh. Logo penyelenggara dan logo pendukung diatur per penyelenggara di Manajemen Penyelenggara → Edit.
        </p>
      </div>
    </div>
  );
};

export default LiveSettingsEditor;
