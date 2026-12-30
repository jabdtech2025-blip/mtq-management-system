import { supabase } from '../lib/supabaseClient';
import { toDeterministicUuid } from '../utils/uuid';

/** Pengaturan cetak penyelenggara (disimpan di database agar sama untuk semua admin). */
export interface PrintSettings {
  signers: Array<{ title: string; name: string }>;
  place: string;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  signers: [
    { title: 'Ketua Dewan Hakim', name: '' },
    { title: 'Ketua Panitia', name: '' }
  ],
  place: ''
};

const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function normalizePrintSettings(raw: unknown): PrintSettings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(r.signers) ? r.signers : [];
  const signers = [0, 1].map((i) => {
    const s = list[i] && typeof list[i] === 'object' ? (list[i] as Record<string, unknown>) : {};
    return {
      title: typeof s.title === 'string' ? clip(s.title, 60) : DEFAULT_PRINT_SETTINGS.signers[i].title,
      name: clip(s.name, 80)
    };
  });
  return { signers, place: clip(r.place, 60) };
}

const localKey = (tenantId: string) => `mtq_print_settings_v1:${tenantId}`;

export async function loadPrintSettings(tenantId: string, useDb: boolean): Promise<PrintSettings> {
  if (useDb && supabase) {
    const { data, error } = await supabase
      .from('tenant_print_settings')
      .select('settings')
      .eq('tenant_id', toDeterministicUuid(tenantId))
      .maybeSingle();
    if (!error && data) return normalizePrintSettings((data as { settings: unknown }).settings);
  }
  try {
    const raw = localStorage.getItem(localKey(tenantId));
    if (raw) return normalizePrintSettings(JSON.parse(raw));
  } catch {
    /* abaikan */
  }
  return DEFAULT_PRINT_SETTINGS;
}

/** Simpan; bila database belum dimigrasi, tetap tersimpan di perangkat ini. */
export async function savePrintSettings(tenantId: string, settings: PrintSettings, useDb: boolean): Promise<void> {
  const clean = normalizePrintSettings(settings);
  try {
    localStorage.setItem(localKey(tenantId), JSON.stringify(clean));
  } catch {
    /* abaikan */
  }
  if (useDb && supabase) {
    await supabase
      .from('tenant_print_settings')
      .upsert({ tenant_id: toDeterministicUuid(tenantId), settings: clean, updated_at: new Date().toISOString() });
  }
}
