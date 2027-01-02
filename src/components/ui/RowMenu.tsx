import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { ui } from './formStyles';

export interface RowMenuItem {
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  /** Alasan saat nonaktif */
  hint?: string;
  onClick: () => void;
  testId?: string;
}

/** Menu ⋯ untuk tindakan yang jarang dipakai di baris tabel. Digambar di luar tabel agar tidak terpotong. */
export const RowMenu: React.FC<{ label: string; items: RowMenuItem[] }> = ({ label, items }) => {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const luar = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !menu.current?.contains(t)) setPos(null);
    };
    const item = () => Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
    item()[0]?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.stopPropagation();
        e.preventDefault();
        setPos(null);
        btn.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const list = item();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
      }
    };
    const tutup = () => setPos(null);
    document.addEventListener('mousedown', luar);
    document.addEventListener('keydown', esc, true);
    window.addEventListener('scroll', tutup, true);
    window.addEventListener('resize', tutup);
    return () => {
      document.removeEventListener('mousedown', luar);
      document.removeEventListener('keydown', esc, true);
      window.removeEventListener('scroll', tutup, true);
      window.removeEventListener('resize', tutup);
    };
  }, [pos]);
  const buka = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (pos) return setPos(null);
    const r = btn.current!.getBoundingClientRect();
    const tinggi = items.length * 36 + 10;
    setPos({ top: r.bottom + tinggi + 8 > window.innerHeight ? r.top - tinggi - 4 : r.bottom + 4, right: window.innerWidth - r.right });
  };
  return (
    <>
      <button ref={btn} type="button" onClick={buka} aria-haspopup="menu" aria-expanded={!!pos} aria-label={label} title={label} className={`${ui.iconBtn} shrink-0 max-md:!w-10 max-md:!h-10 max-md:-my-1`}>
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {pos &&
        createPortal(
          <div ref={menu} role="menu" style={{ top: pos.top, right: pos.right }} className="fixed z-50 min-w-44 rounded-md border border-slate-200 bg-white p-1 shadow-md">
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                title={it.hint}
                data-testid={it.testId}
                onClick={() => {
                  setPos(null);
                  it.onClick();
                }}
                className={`flex h-9 w-full items-center gap-2 rounded-sm px-2.5 outline-none focus-visible:bg-slate-100 text-left text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed [&_svg]:w-4 [&_svg]:h-4 ${
                  it.danger ? 'text-rose-700 hover:bg-rose-50' : 'text-slate-900 hover:bg-slate-100'
                }`}
              >
                {it.icon}
                {it.label}
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};
