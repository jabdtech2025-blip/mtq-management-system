import React, { useRef, useState } from 'react';
import { ImageUp, Link2, Trash2 } from 'lucide-react';
import { resizeTenantLogoFile, safeTenantLogoUrl, validateTenantLogoLink } from '../../utils/tenantLogo';
import { ui } from '../ui/formStyles';

type Mode = 'upload' | 'link';

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Pesan galat validasi tautan (dikelola induk agar bisa memblokir simpan) */
  onLinkError: (message: string | null) => void;
  disabled?: boolean;
}

/**
 * Isian logo penyelenggara di form Superadmin → Manajemen Penyelenggara.
 * Logo bisa diunggah (diperkecil otomatis di peramban) atau diisi dengan tautan https://.
 */
export const TenantLogoField: React.FC<Props> = ({ value, onChange, onLinkError, disabled }) => {
  const isDataUri = value.startsWith('data:');
  const [mode, setMode] = useState<Mode>(value && !isDataUri ? 'link' : 'upload');
  const [linkText, setLinkText] = useState(isDataUri ? '' : value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewBroken, setPreviewBroken] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const preview = safeTenantLogoUrl(value);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    if (next === 'link') {
      onLinkError(validateTenantLogoLink(linkText));
    } else {
      onLinkError(null);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const dataUri = await resizeTenantLogoFile(file);
      setPreviewBroken(false);
      onChange(dataUri);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Logo gagal diproses.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleLink = (text: string) => {
    setLinkText(text);
    setPreviewBroken(false);
    const message = validateTenantLogoLink(text);
    onLinkError(message);
    setError(message);
    onChange(message ? value : text.trim());
  };

  const clear = () => {
    setLinkText('');
    setError(null);
    setPreviewBroken(false);
    onLinkError(null);
    onChange('');
  };

  return (
    <div>
      <label className={ui.label}>Logo</label>
      <div className="flex gap-4 items-start">
        <div
          className="w-16 h-16 shrink-0 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden"
          data-testid="tenant-logo-preview"
        >
          {preview && !previewBroken ? (
            <img src={preview} alt="Pratinjau logo penyelenggara" className="w-full h-full object-contain bg-white" onError={() => setPreviewBroken(true)} />
          ) : (
            <span className="text-[11px] text-slate-400 text-center px-1">{previewBroken ? 'Gagal dimuat' : 'Kosong'}</span>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          {mode === 'upload' ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                className="hidden"
                aria-label="Pilih berkas logo"
                data-testid="tenant-logo-file"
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
              <button type="button" role="tab" disabled={disabled} onClick={() => switchMode('link')} className={ui.btnSmall}>
                Pakai tautan
              </button>
            </div>
          ) : (
            <input
              type="url"
              value={linkText}
              disabled={disabled}
              onChange={(e) => handleLink(e.target.value)}
              placeholder="https://contoh.com/logo.png"
              aria-label="Tautan logo"
              className={ui.input}
            />
          )}
          {mode === 'link' && (
            <button type="button" role="tab" disabled={disabled} onClick={() => switchMode('upload')} className="text-[13px] text-slate-500 underline underline-offset-2 hover:text-slate-900 cursor-pointer">
              Unggah gambar saja
            </button>
          )}

          {error && <p className="text-xs font-semibold text-rose-700">{error}</p>}

          {value && (
            <button
              type="button"
              disabled={disabled}
              onClick={clear}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Hapus logo
            </button>
          )}
          <p className="text-xs text-slate-500">Tampil di layar Live dan dokumen cetak. Maks. 5 MB.</p>
        </div>
      </div>
    </div>
  );
};
