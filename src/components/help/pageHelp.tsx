import React, { createContext, useContext } from 'react';
import { HelpCircle } from 'lucide-react';
import type { PageHelp } from '../../content/helpContent';

/** Konteks bantuan halaman (dipisah dari HelpProvider agar PageHeader tetap ringan). */
interface HelpContextValue {
  help: PageHelp | null;
  openHelp: () => void;
}

export const HelpContext = createContext<HelpContextValue>({ help: null, openHelp: () => undefined });

export const usePageHelp = () => useContext(HelpContext);


/** Tombol "?" di samping judul halaman. Tidak tampil bila halaman itu belum punya bantuan. */
export const PageHelpButton: React.FC = () => {
  const { help, openHelp } = usePageHelp();
  if (!help) return null;
  return (
    <button
      type="button"
      onClick={openHelp}
      aria-label={`Bantuan: ${help.title}`}
      title="Bantuan halaman ini"
      data-testid="page-help-button"
      className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-slate-700 cursor-pointer before:absolute before:-inset-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
    >
      <HelpCircle className="h-4 w-4" />
    </button>
  );
};
