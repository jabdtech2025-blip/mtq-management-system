import React, { useState } from 'react';
import { Modal } from '../ui/Modal';
import { WELCOME_STEPS } from '../../content/helpContent';

/** Sambutan pertama untuk Admin / Panitia (sekali per akun di perangkat ini). */
const seenKey = (userId: string) => `mtq_welcome_seen_v1:${userId}`;

export const WelcomeModal: React.FC<{ userId: string }> = ({ userId }) => {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(seenKey(userId)) !== 'true';
    } catch {
      return false;
    }
  });
  const [step, setStep] = useState(0);

  const close = () => {
    try {
      localStorage.setItem(seenKey(userId), 'true');
    } catch {
      /* abaikan */
    }
    setOpen(false);
  };

  if (!open) return null;
  const current = WELCOME_STEPS[step];
  const last = step === WELCOME_STEPS.length - 1;

  return (
    <Modal
      isOpen
      onClose={close}
      size="sm"
      title={current.title}
      subtitle={`Langkah ${step + 1} dari ${WELCOME_STEPS.length}`}
      bodyClassName="p-0"
      footerStart={
        <div className="flex items-center gap-1.5" aria-hidden="true">
          {WELCOME_STEPS.map((_, i) => (
            <span key={i} className={`h-1.5 rounded-full ${i === step ? 'w-5 bg-emerald-800' : 'w-1.5 bg-slate-300'}`} />
          ))}
        </div>
      }
      footer={
        <>
          <button
            type="button"
            onClick={close}
            className="inline-flex h-10 items-center rounded-md border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Lewati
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
        <div className="flex h-[120px] items-center justify-center bg-gradient-to-br from-[#062a25] to-[#0e5a46] text-white" aria-hidden="true">
          <span className="text-[13px] font-semibold tracking-[0.08em] opacity-80">MANAJEMEN MTQ · MUSABAQAH DIGITAL</span>
        </div>
        <div className="px-6 py-5">
          <p className="m-0 text-sm leading-relaxed text-slate-700">{current.body}</p>
          {current.hint && <p className="m-0 mt-2.5 text-[13px] leading-relaxed text-slate-500">{current.hint}</p>}
        </div>
      </div>
    </Modal>
  );
};
