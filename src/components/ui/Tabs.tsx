import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface TabItem {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
  testId?: string;
}

export interface TabsProps {
  items: TabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  accent?: 'emerald' | 'purple';
  variant?: 'segmented' | 'underline';
  ariaLabel?: string;
  className?: string;
}

/**
 * Tab standar (DESIGN.md §4.5): satu gaya garis bawah, satu baris, bisa digeser bila tidak muat.
 * `variant` dan `accent` dipertahankan agar pemanggil lama tetap jalan, tetapi tampilannya sama.
 */
export const Tabs: React.FC<TabsProps> = ({ items, activeTab, onChange, ariaLabel, className = '' }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdge((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', measure);
      ro?.disconnect();
    };
  }, [measure, items.length]);

  // Tab aktif selalu digeser ke dalam layar (mis. saat dibuka dari tautan)
  useEffect(() => {
    const el = scrollRef.current;
    const active = el?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!el || !active) return;
    const a = active.offsetLeft;
    const b = a + active.offsetWidth;
    if (a < el.scrollLeft || b > el.scrollLeft + el.clientWidth) {
      el.scrollTo({ left: Math.max(0, a - 24), behavior: 'smooth' });
    }
  }, [activeTab]);

  const nudge = (dir: 1 | -1) => {
    const el = scrollRef.current;
    if (el) el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.6), behavior: 'smooth' });
  };

  const mask =
    edge.left && edge.right
      ? 'linear-gradient(90deg, transparent 0, #000 40px, #000 calc(100% - 40px), transparent 100%)'
      : edge.right
      ? 'linear-gradient(90deg, #000 calc(100% - 48px), transparent 100%)'
      : edge.left
      ? 'linear-gradient(90deg, transparent 0, #000 48px)'
      : undefined;

  const arrowBtn =
    'absolute top-1 z-10 w-8 h-8 rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm inline-flex items-center justify-center hover:bg-slate-50 cursor-pointer';

  return (
    <div className={`relative border-b border-slate-200 ${className}`}>
      {edge.left && (
        <button type="button" aria-label="Tab sebelumnya" onClick={() => nudge(-1)} className={`${arrowBtn} left-0`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
      )}
      {edge.right && (
        <button type="button" aria-label="Tab berikutnya" onClick={() => nudge(1)} className={`${arrowBtn} right-0`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      )}
      <div
        ref={scrollRef}
        className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={mask ? { WebkitMaskImage: mask, maskImage: mask } : undefined}
      >
      <div role="tablist" aria-label={ariaLabel} className="flex items-end gap-1 min-w-max">
        {items.map((item) => {
          const isActive = item.id === activeTab;
          return (
            <button
              key={item.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              disabled={item.disabled}
              data-testid={item.testId}
              onClick={() => onChange(item.id)}
              className={`inline-flex items-center gap-2 h-10 px-3.5 -mb-px border-b-2 text-[13px] font-semibold whitespace-nowrap transition-colors duration-150 cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:w-4 [&_svg]:h-4 ${
                isActive
                  ? 'border-emerald-700 text-emerald-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
            >
              {item.icon && <span className="shrink-0 inline-flex">{item.icon}</span>}
              <span>{item.label}</span>
              {item.badge !== undefined && (
                <span
                  className={`h-5 min-w-5 px-1.5 inline-flex items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
                    isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      </div>
    </div>
  );
};
