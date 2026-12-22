import React from 'react';
import type { LandingPlan } from '../content/landing';

/** Kartu paket harga. `compact` (landing page) tanpa daftar isi paket; versi lengkap dipakai di halaman /harga. */
export const PriceCards: React.FC<{ plans: LandingPlan[]; compact?: boolean }> = ({ plans, compact }) => (
  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="price-cards">
    {plans.map((plan) => {
      const highlighted = plan.badge.trim() !== '';
      return (
        <article
          key={plan.name}
          className={`relative flex flex-col gap-2.5 rounded-2xl bg-white px-5 py-[22px] ${
            highlighted ? 'border-2 border-[#0e5a46]' : 'border border-[#e2e8f0]'
          }`}
        >
          {highlighted && (
            <span className="absolute -top-3 left-5 rounded-full bg-[#0e5a46] px-2.5 py-[3px] text-[11px] font-bold text-white">{plan.badge}</span>
          )}
          <h3 className="m-0 text-[15px] font-bold text-[#0f172a]">{plan.name}</h3>
          <div>
            <span className="text-2xl font-extrabold text-[#062a25]">{plan.price}</span>
            <div className="mt-0.5 text-xs text-[#64748b]">{plan.unit}</div>
          </div>
          <p className="m-0 text-[13px] leading-normal text-[#64748b]">{plan.description}</p>
          {!compact && plan.features.length > 0 && (
            <>
              <div className="my-1 border-t border-[#e2e8f0]" />
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-2 text-[13px] leading-[1.45] text-[#334155]">
                    <svg className="mt-px h-4 w-4 shrink-0 text-[#0e5a46]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    {f}
                  </li>
                ))}
              </ul>
            </>
          )}
        </article>
      );
    })}
  </div>
);

export const WhatsAppIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.5-.3.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.6-.1 1.1z" />
  </svg>
);
