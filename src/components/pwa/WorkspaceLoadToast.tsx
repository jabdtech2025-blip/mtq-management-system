import React, { useEffect, useState } from 'react';
import { RefreshCw, Loader2 } from 'lucide-react';
import { Button } from '../ui';
import { useMtq } from '../../context/MtqContext';
import { getWorkspaceLoadState, subscribeWorkspaceLoad, type WorkspaceLoadState } from '../../services/supabaseDataService';

/**
 * Notifikasi kecil di pojok saat data workspace dimuat dari server.
 * Gaya sama dengan toast "Versi baru tersedia". "Memuat data…" baru tampil bila
 * pemuatan lebih dari sesaat, agar tidak berkedip pada pemuatan cepat.
 */
export const WorkspaceLoadToast: React.FC = () => {
  const { isOfflineDemoSimulation, isWorkspaceLoaded } = useMtq();
  // Selama layar penuh "Memuat data penyelenggara…" tampil, notifikasi kecil tidak perlu ikut muncul
  const fullScreenLoading = !isOfflineDemoSimulation && !isWorkspaceLoaded;
  const [state, setState] = useState<WorkspaceLoadState>(getWorkspaceLoadState());
  const [showLoading, setShowLoading] = useState(false);

  useEffect(() => subscribeWorkspaceLoad(setState), []);

  useEffect(() => {
    if (state !== 'loading') {
      setShowLoading(false);
      return;
    }
    const t = window.setTimeout(() => setShowLoading(true), 600);
    return () => window.clearTimeout(t);
  }, [state]);

  if (state === 'failed') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="workspace-load-failed"
        className="fixed bottom-4 left-4 right-4 sm:left-auto z-50 sm:max-w-sm bg-white border border-amber-200 rounded-lg shadow-lg p-4 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-md bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <RefreshCw className="w-4 h-4" />
          </div>
          <p className="text-xs font-bold text-slate-900">Sebagian data gagal dimuat</p>
        </div>
        <Button size="sm" variant="primary" onClick={() => window.location.reload()} data-testid="workspace-reload-btn">
          Muat ulang
        </Button>
      </div>
    );
  }

  if (state === 'loading' && showLoading && !fullScreenLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="workspace-loading"
        className="fixed bottom-4 left-4 right-4 sm:left-auto z-50 sm:max-w-sm bg-white border border-emerald-200 rounded-lg shadow-lg p-4 flex items-center gap-2.5"
      >
        <div className="w-8 h-8 rounded-md bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
        <p className="text-xs font-bold text-slate-900">Memuat data…</p>
      </div>
    );
  }

  return null;
};
