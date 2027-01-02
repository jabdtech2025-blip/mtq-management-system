import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, MessageCircle, PlayCircle, X } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { registrationTitleOf } from '../../utils/groupLabel';
import { ADMIN_HELP, JUDGE_HELP, PageHelp } from '../../content/helpContent';
import { landingContent, whatsappLink } from '../../content/landing';
import { useLandingContent } from '../../public/usePublicContent';
import { supabaseDataService } from '../../services/supabaseDataService';
import { AssistantPanel } from './AssistantPanel';
import { WelcomeModal, hasSeenTour } from './WelcomeModal';
import { HelpContext } from './pageHelp';
import { JudgeTips } from './JudgeTips';

/**
 * Bantuan di dalam aplikasi:
 * - tombol "?" di samping judul halaman (PageHeader) membuka panel bantuan halaman itu;
 * - Asisten AI (hanya admin & dewan hakim, mode live, bila layanan aktif);
 * - sambutan pertama untuk admin dan kiat singkat untuk dewan hakim.
 */

const ASSISTANT_STATUS_KEY = 'mtq_ai_assistant_enabled';

/** Status layanan Asisten AI (Edge Function terpasang & kunci API diisi). Diperiksa sekali per sesi. */
function useAssistantAvailable(eligible: boolean): boolean {
  const [available, setAvailable] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(ASSISTANT_STATUS_KEY) === 'true';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!eligible) return;
    let cached: string | null = null;
    try {
      cached = sessionStorage.getItem(ASSISTANT_STATUS_KEY);
    } catch {
      /* abaikan */
    }
    if (cached !== null) return;
    let cancelled = false;
    void supabaseDataService.checkAiAssistant().then((ok) => {
      if (cancelled) return;
      setAvailable(ok);
      try {
        sessionStorage.setItem(ASSISTANT_STATUS_KEY, ok ? 'true' : 'false');
      } catch {
        /* abaikan */
      }
    });
    return () => {
      cancelled = true;
    };
  }, [eligible]);
  return eligible && available;
}

const HelpDrawer: React.FC<{
  help: PageHelp;
  videoUrl?: string;
  videoTitle?: string;
  onClose: () => void;
  onAsk?: () => void;
  onTour?: () => void;
}> = ({ help, videoUrl, videoTitle, onClose, onAsk, onTour }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  const wa = whatsappLink(landingContent.contact);

  return createPortal(
    <div className="fixed inset-0 z-50" data-testid="help-drawer">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="absolute bottom-0 right-0 top-0 flex w-full max-w-[420px] flex-col bg-white shadow-[-12px_0_40px_rgba(15,23,42,0.18)] outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <p className="m-0 text-xs text-slate-500">Bantuan</p>
            <h2 id={titleId} className="m-0 text-[17px] font-bold text-slate-900">
              {help.title}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup bantuan" className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer">
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {videoUrl && (
            <a
              href={videoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="relative mb-4 flex aspect-video items-center justify-center rounded-xl bg-gradient-to-br from-[#0b2f29] to-[#14532d] text-white no-underline"
            >
              <PlayCircle className="h-14 w-14 opacity-90" strokeWidth={1.5} />
              <span className="absolute bottom-2.5 left-3 right-3 text-xs font-semibold">{videoTitle || 'Tonton video tutorial'}</span>
            </a>
          )}
          <p className="m-0 text-sm leading-relaxed text-slate-700">{help.intro}</p>
          <p className="mb-2 mt-4 text-[13px] font-bold text-slate-900">Langkah singkat</p>
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {help.steps.map((step, i) => (
              <li key={step} className="flex gap-2.5 text-[13px] leading-normal text-slate-700">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[11px] font-bold text-emerald-800">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
          <div className="mt-4 flex flex-col items-start gap-2">
            <a href={help.guideHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[13px] font-bold text-emerald-800 no-underline hover:text-emerald-950">
              Baca panduan lengkap <ArrowRight className="h-3.5 w-3.5" />
            </a>
            {onTour && (
              <button type="button" onClick={onTour} className="inline-flex items-center gap-1.5 text-[13px] font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer" data-testid="help-open-tour">
                Ulangi tur pengenalan <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <div className="flex gap-2 border-t border-slate-200 px-5 py-4">
          {onAsk && (
            <button
              type="button"
              onClick={onAsk}
              className="inline-flex h-10 md:h-9 flex-1 items-center justify-center gap-2 rounded-md bg-emerald-800 text-sm font-semibold text-white hover:bg-emerald-900 cursor-pointer"
            >
              <MessageCircle className="h-4 w-4" /> Tanya Asisten
            </button>
          )}
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex h-10 md:h-9 items-center justify-center gap-1.5 rounded-md border border-slate-200 px-3.5 text-sm font-semibold text-slate-700 no-underline hover:bg-slate-50 ${onAsk ? '' : 'flex-1'}`}
          >
            WhatsApp
          </a>
        </div>
      </div>
    </div>,
    document.body
  );
};

export const HelpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentView, currentUser, currentTenant, isOfflineDemoSimulation, isSuperadminWorkspaceMode } = useMtq();
  const role = currentUser?.role;
  const isJudge = role === 'judge';
  const isAdminLike = role === 'admin' || (role === 'superadmin' && isSuperadminWorkspaceMode);
  const registrationTitle = registrationTitleOf(currentTenant);
  const help = useMemo<PageHelp | null>(() => {
    if (isJudge) return JUDGE_HELP[currentView] || null;
    if (!isAdminLike) return null;
    const h = ADMIN_HELP[currentView] || null;
    // Judul halaman pendaftaran mengikuti istilah penyelenggara (mis. "Grup & Peserta")
    return h && currentView === 'kafilah' ? { ...h, title: registrationTitle } : h;
  }, [currentView, isJudge, isAdminLike, registrationTitle]);

  const tutorials = useLandingContent().tutorials.videos;
  const video = help?.video ? tutorials.find((t) => t.topic === help.video && t.url.trim()) : undefined;

  const [helpOpen, setHelpOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  // Tur pengenalan muncul sekali per akun admin di perangkat ini
  useEffect(() => {
    if (role === 'admin' && currentUser?.id && !hasSeenTour(currentUser.id)) setTourOpen(true);
  }, [role, currentUser?.id]);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const assistantAvailable = useAssistantAvailable(!isOfflineDemoSimulation && (isJudge || role === 'admin' || role === 'superadmin'));

  // Panel bantuan ditutup saat pindah halaman
  useEffect(() => {
    setHelpOpen(false);
  }, [currentView]);

  const openHelp = useCallback(() => setHelpOpen(true), []);
  const value = useMemo(() => ({ help, openHelp }), [help, openHelp]);
  const showFab = assistantAvailable && currentView !== 'penilaian_dual_panel' && !currentView.startsWith('superadmin_');

  return (
    <HelpContext.Provider value={value}>
      {children}
      {helpOpen && help && (
        <HelpDrawer
          help={help}
          videoUrl={video?.url}
          videoTitle={video?.title}
          onClose={() => setHelpOpen(false)}
          onTour={
            role === 'admin' && currentView === 'dashboard'
              ? () => {
                  setHelpOpen(false);
                  setTourOpen(true);
                }
              : undefined
          }
          onAsk={
            assistantAvailable
              ? () => {
                  setHelpOpen(false);
                  setAssistantOpen(true);
                }
              : undefined
          }
        />
      )}
      {assistantAvailable && (
        <AssistantPanel open={assistantOpen} showLauncher={showFab} onOpenChange={setAssistantOpen} pageTitle={help?.title || ''} />
      )}
      {role === 'admin' && (
        <WelcomeModal userId={currentUser.id} open={tourOpen} onClose={() => setTourOpen(false)} registrationTitle={registrationTitle} />
      )}
      {isJudge && currentView === 'penilaian_dual_panel' && <JudgeTips userId={currentUser.id} />}
    </HelpContext.Provider>
  );
};
