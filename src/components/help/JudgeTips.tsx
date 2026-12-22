import React, { useState } from 'react';
import { X } from 'lucide-react';
import { JUDGE_TIPS } from '../../content/helpContent';

/** Kiat singkat untuk Dewan Hakim, muncul sekali saat pertama membuka lembar penilaian. */
const seenKey = (userId: string) => `mtq_judge_tips_seen_v1:${userId}`;

export const JudgeTips: React.FC<{ userId: string }> = ({ userId }) => {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(seenKey(userId)) !== 'true';
    } catch {
      return false;
    }
  });
  const [i, setI] = useState(0);
  if (!open) return null;

  const close = () => {
    try {
      localStorage.setItem(seenKey(userId), 'true');
    } catch {
      /* abaikan */
    }
    setOpen(false);
  };
  const tip = JUDGE_TIPS[i];
  const last = i === JUDGE_TIPS.length - 1;

  return (
    <div
      role="dialog"
      aria-label="Kiat untuk Dewan Hakim"
      data-testid="judge-tips"
      className="fixed bottom-4 left-1/2 z-40 w-[min(560px,calc(100vw-24px))] -translate-x-1/2 rounded-[14px] bg-[#062a25] px-[18px] py-4 text-white shadow-[0_18px_40px_rgba(0,0,0,0.28)] sm:bottom-7"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="m-0 text-sm font-bold">
          Kiat untuk Dewan Hakim · {i + 1} dari {JUDGE_TIPS.length}: {tip.title}
        </p>
        <button type="button" onClick={close} aria-label="Tutup kiat" className="-m-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/70 hover:text-white cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="m-0 mt-1.5 text-[13px] leading-relaxed text-white/90">{tip.body}</p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={close}
          className="inline-flex h-[34px] items-center rounded-[9px] border border-white/30 px-3.5 text-[13px] font-semibold text-white hover:bg-white/10 cursor-pointer"
        >
          Lewati
        </button>
        <button
          type="button"
          onClick={() => (last ? close() : setI((v) => v + 1))}
          className="inline-flex h-[34px] items-center rounded-[9px] bg-white px-4 text-[13px] font-bold text-[#062a25] hover:bg-emerald-50 cursor-pointer"
        >
          {last ? 'Mengerti' : 'Berikutnya'}
        </button>
      </div>
    </div>
  );
};
