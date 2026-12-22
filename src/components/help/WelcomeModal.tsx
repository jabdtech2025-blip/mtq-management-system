import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../ui/Modal';
import { TOUR_STEPS, TourIllustration } from '../../content/helpContent';
import { useLandingContent } from '../../public/usePublicContent';
import { StepScreenView } from '../../landing/LandingVisuals';

/**
 * Tur pengenalan 8 langkah untuk Admin / Panitia.
 * Muncul sekali per akun di perangkat ini; bisa dibuka lagi dari panel bantuan Dashboard.
 * Menu yang sedang dibahas disorot di samping (desktop).
 */

export const tourSeenKey = (userId: string) => `mtq_welcome_seen_v1:${userId}`;

export const hasSeenTour = (userId: string): boolean => {
  try {
    return localStorage.getItem(tourSeenKey(userId)) === 'true';
  } catch {
    return true;
  }
};

const Checklist: React.FC = () => (
  <div className="rounded-[14px] border border-slate-200 bg-white px-[18px] py-4 text-sm text-slate-900">
    <b>Persiapan Acara</b>
    <div className="mb-2.5 mt-0.5 text-xs text-slate-500">3 dari 6 langkah selesai</div>
    <div className="mb-3 h-1.5 rounded-full bg-slate-100">
      <div className="h-full w-1/2 rounded-full bg-emerald-500" />
    </div>
    {['Cabang, rubrik & aturan cabang', 'Babak & kuota lolos', 'Kafilah & peserta', 'Akun hakim & penugasan'].map((t, i) => (
      <div key={t} className={`flex items-center gap-2 py-1 ${i < 3 ? 'text-slate-400 line-through' : 'font-semibold'}`}>
        <span className={i < 3 ? 'text-emerald-500' : 'text-slate-400'}>{i < 3 ? '✓' : '○'}</span>
        {i + 1}. {t}
      </div>
    ))}
  </div>
);

const UserForm: React.FC = () => (
  <div className="rounded-[14px] border border-slate-200 bg-white px-[18px] py-4 text-[13px] text-slate-700">
    <b className="text-[15px] text-slate-900">Tambah Pengguna / Hakim</b>
    {[
      ['Nama lengkap', 'Ust. Ridwan Hakim'],
      ['Email', 'ridwan@contoh.id'],
      ['Peran', 'Dewan Hakim']
    ].map(([l, v]) => (
      <div key={l} className="mt-2.5">
        <div className="mb-1 font-semibold">{l}</div>
        <div className="rounded-lg border border-slate-300 px-2.5 py-2">{v}</div>
      </div>
    ))}
  </div>
);

const Illustration: React.FC<{ kind: TourIllustration; heroImage: string }> = ({ kind, heroImage }) => {
  if (kind === 'hero') {
    return (
      <div className="h-[200px] overflow-hidden bg-[#062a25]" aria-hidden="true">
        <img src={heroImage} alt="" className="block h-full w-full object-cover [object-position:50%_62%]" />
      </div>
    );
  }
  const small = kind === 'checklist' || kind === 'userForm';
  return (
    <div className="relative h-[210px] overflow-hidden bg-slate-50" aria-hidden="true">
      <div className="px-[30px] py-[22px]" style={{ zoom: small ? 0.95 : 0.72 }}>
        {kind === 'checklist' ? <Checklist /> : kind === 'userForm' ? <UserForm /> : <StepScreenView screen={kind} />}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-9 bg-gradient-to-b from-transparent to-slate-50" />
    </div>
  );
};

/** Sorotan menu di samping: salinan tombol menu dengan bingkai oranye, di atas lapisan gelap modal. */
const NavSpotlight: React.FC<{ ids: string[] }> = ({ ids }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const draw = () => {
      host.innerHTML = '';
      ids.forEach((id) => {
        const el = Array.from(document.querySelectorAll<HTMLElement>(`[data-nav-id="${id}"]`)).find((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        if (!el) return;
        const r = el.getBoundingClientRect();
        const ring = document.createElement('div');
        ring.style.cssText = `position:fixed;left:${r.left - 4}px;top:${r.top - 3}px;width:${r.width + 8}px;height:${r.height + 6}px;border-radius:10px;background:#fff;box-shadow:0 0 0 3px #E9A23B,0 8px 24px rgba(0,0,0,.25);display:flex;align-items:center;pointer-events:none`;
        const clone = el.cloneNode(true) as HTMLElement;
        clone.removeAttribute('data-nav-id');
        clone.setAttribute('aria-hidden', 'true');
        clone.tabIndex = -1;
        clone.style.cssText = 'width:100%;background:#fff';
        ring.appendChild(clone);
        host.appendChild(ring);
      });
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [ids]);
  return createPortal(<div ref={hostRef} className="pointer-events-none fixed inset-0 z-[60]" data-testid="tour-spotlight" />, document.body);
};

export const WelcomeModal: React.FC<{ userId: string; open: boolean; onClose: () => void; registrationTitle: string }> = ({
  userId,
  open,
  onClose,
  registrationTitle
}) => {
  const [step, setStep] = useState(0);
  const heroImage = useLandingContent().hero.backgroundImage;

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  if (!open) return null;

  const close = () => {
    try {
      localStorage.setItem(tourSeenKey(userId), 'true');
    } catch {
      /* abaikan */
    }
    onClose();
  };
  const total = TOUR_STEPS.length;
  const current = TOUR_STEPS[step];
  const last = step === total - 1;
  // Judul halaman pendaftaran mengikuti istilah penyelenggara (mis. "Grup & Peserta")
  const title = current.nav[0] === 'kafilah' ? registrationTitle : current.title;

  return (
    <>
      <Modal
        isOpen
        onClose={close}
        size="sm"
        title={title}
        subtitle={current.group ? `${current.group} · Langkah ${step + 1} dari ${total}` : `Langkah ${step + 1} dari ${total}`}
        bodyClassName="p-0"
        footerStart={
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {TOUR_STEPS.map((_, i) => (
              <span key={i} className={`h-1.5 rounded-full ${i === step ? 'w-5 bg-emerald-800' : 'w-1.5 bg-slate-300'}`} />
            ))}
          </div>
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => (step === 0 ? close() : setStep((s) => s - 1))}
              className="inline-flex h-10 items-center rounded-md border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {step === 0 ? 'Lewati' : 'Kembali'}
            </button>
            <button
              type="button"
              data-testid="welcome-next"
              onClick={() => (last ? close() : setStep((s) => s + 1))}
              className="inline-flex h-10 items-center rounded-md bg-emerald-800 px-5 text-sm font-semibold text-white hover:bg-emerald-900 cursor-pointer"
            >
              {last ? 'Mulai' : 'Lanjut'}
            </button>
          </>
        }
      >
        <div data-testid="welcome-modal">
          <Illustration kind={current.illustration} heroImage={heroImage} />
          <div className="px-6 py-5">
            <p className="m-0 text-sm leading-relaxed text-slate-700">{current.body}</p>
            {current.hint && <p className="m-0 mt-2.5 text-[13px] leading-relaxed text-slate-500">{current.hint}</p>}
          </div>
        </div>
      </Modal>
      {current.nav.length > 0 && <NavSpotlight ids={current.nav} />}
    </>
  );
};
