import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ImageUp, Link2, Plus, Trash2 } from 'lucide-react';
import {
  resizeTenantLogoFile,
  safeTenantLogoUrl,
  SPONSOR_LOGO_MAX,
  SPONSOR_LOGO_MAX_LENGTH,
  SPONSOR_LOGO_SIZE,
  SponsorLogo,
  validateTenantLogoLink
} from '../../utils/tenantLogo';

interface Props {
  value: SponsorLogo[];
  onChange: (value: SponsorLogo[]) => void;
  disabled?: boolean;
}

/**
 * Logo pendukung di bagian bawah layar Live (Superadmin → Manajemen Penyelenggara → Edit).
 * Maks. 6 logo; masing-masing bisa diunggah (diperkecil otomatis) atau diisi tautan https://.
 */
export const TenantSponsorLogosField: React.FC<Props> = ({ value, onChange, disabled }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'upload' | 'link'>('upload');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const full = value.length >= SPONSOR_LOGO_MAX;

  const add = (url: string) => {
    onChange([...value, name.trim() ? { url, name: name.trim().slice(0, 80) } : { url }]);
    setName('');
    setLink('');
    setError(null);
  };

  const handleFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      add(await resizeTenantLogoFile(file, { size: SPONSOR_LOGO_SIZE, maxLength: SPONSOR_LOGO_MAX_LENGTH }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Logo gagal diproses.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const addLink = () => {
    const message = validateTenantLogoLink(link) || (link.trim() ? null : 'Isi tautan logo terlebih dahulu.');
    if (message) {
      setError(message);
      return;
    }
    add(link.trim());
  };

  const move = (index: number, delta: number) => {
    const next = value.slice();
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div data-testid="tenant-sponsor-logos">
      <label className="font-bold text-slate-600 block mb-1">
        Logo Pendukung (bawah layar Live) <span className="font-normal text-slate-400">· maks. {SPONSOR_LOGO_MAX}</span>
      </label>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {value.map((logo, i) => (
            <div key={`${i}-${logo.url.slice(0, 30)}`} className="w-[92px] rounded-lg border border-slate-200 p-1.5 bg-slate-50">
              <div className="w-full aspect-square bg-white rounded-md flex items-center justify-center overflow-hidden border border-slate-100">
                {safeTenantLogoUrl(logo.url) ? (
                  <img src={logo.url} alt={logo.name || `Logo ${i + 1}`} className="w-full h-full object-contain" />
                ) : (
                  <span className="text-[10px] text-rose-600">Tidak valid</span>
                )}
              </div>
              <input
                type="text"
                value={logo.name || ''}
                disabled={disabled}
                maxLength={80}
                onChange={(e) => onChange(value.map((l, j) => (j === i ? { ...l, name: e.target.value } : l)))}
                placeholder="Nama (opsional)"
                aria-label={`Nama logo pendukung ${i + 1}`}
                className="mt-1 w-full px-1.5 py-1 text-[10px] border border-slate-200 rounded"
              />
              <div className="mt-1 flex items-center justify-between">
                <button type="button" disabled={disabled || i === 0} onClick={() => move(i, -1)} aria-label="Geser ke kiri" className="p-0.5 text-slate-500 hover:text-slate-800 disabled:opacity-30 cursor-pointer">
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(value.filter((_, j) => j !== i))}
                  aria-label={`Hapus logo pendukung ${i + 1}`}
                  className="p-0.5 text-rose-500 hover:text-rose-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button type="button" disabled={disabled || i === value.length - 1} onClick={() => move(i, 1)} aria-label="Geser ke kanan" className="p-0.5 text-slate-500 hover:text-slate-800 disabled:opacity-30 cursor-pointer">
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!full && (
        <div className="rounded-lg border border-dashed border-slate-300 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50" role="tablist">
              {(
                [
                  ['upload', 'Unggah', ImageUp],
                  ['link', 'Tautan', Link2]
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={mode === key}
                  disabled={disabled}
                  onClick={() => {
                    setMode(key);
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    mode === key ? 'bg-white shadow-sm text-purple-800' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={name}
              disabled={disabled}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama logo (opsional), mis. Ma'had Al Faruq"
              aria-label="Nama logo pendukung baru"
              className="flex-1 min-w-[160px] px-2.5 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          {mode === 'upload' ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                className="hidden"
                data-testid="sponsor-logo-file"
                aria-label="Pilih berkas logo pendukung"
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={disabled || busy}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {busy ? 'Memproses…' : 'Pilih Gambar & Tambahkan'}
              </button>
              <span className="text-[11px] text-slate-500">Diperkecil otomatis. Disarankan logo persegi.</span>
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                type="url"
                value={link}
                disabled={disabled}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://contoh.com/logo.png"
                aria-label="Tautan logo pendukung"
                className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={addLink}
                data-testid="sponsor-logo-add-link"
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambahkan
              </button>
            </div>
          )}
          {error && <p className="text-[11px] font-semibold text-rose-700">{error}</p>}
        </div>
      )}
    </div>
  );
};

export default TenantSponsorLogosField;
