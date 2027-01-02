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
import { ui } from '../ui/formStyles';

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
      <label className={ui.label}>
        Logo pendukung
        <span className="block text-[13px] text-slate-500">Maksimal {SPONSOR_LOGO_MAX}</span>
      </label>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {value.map((logo, i) => (
            <div key={`${i}-${logo.url.slice(0, 30)}`} className="w-[92px] rounded-lg border border-slate-200 p-1.5 bg-slate-50">
              <div className="w-full aspect-square bg-white rounded-md flex items-center justify-center overflow-hidden border border-slate-100">
                {safeTenantLogoUrl(logo.url) ? (
                  <img src={logo.url} alt={logo.name || `Logo ${i + 1}`} className="w-full h-full object-contain" />
                ) : (
                  <span className="text-xs text-rose-600">Tidak valid</span>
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
                className={`${ui.input} mt-1`}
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
        <div className="space-y-2">
          <input
            type="text"
            value={name}
            disabled={disabled}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nama pendukung (opsional)"
            aria-label="Nama logo pendukung baru"
            className={ui.input}
          />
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
                className={ui.btnSmall}
              >
                {busy ? 'Memproses…' : 'Unggah gambar'}
              </button>
              <button type="button" role="tab" disabled={disabled} onClick={() => { setMode('link'); setError(null); }} className={ui.btnSmall}>
                Pakai tautan
              </button>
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
                className={`${ui.control} flex-1`}
              />
              <button
                type="button"
                disabled={disabled}
                onClick={addLink}
                data-testid="sponsor-logo-add-link"
                className={ui.btnSmall}
              >
                <Plus className="w-3.5 h-3.5" />
                Tambahkan
              </button>
            </div>
          )}
          {error && <p className="text-xs font-semibold text-rose-700">{error}</p>}
        </div>
      )}
    </div>
  );
};

export default TenantSponsorLogosField;
