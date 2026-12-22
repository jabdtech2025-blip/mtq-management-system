import React from 'react';
import { PageHelpButton } from '../help/pageHelp';

export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  badge?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  badge,
  icon,
  actions,
  className = ''
}) => {
  // DESIGN.md §3: tanpa badge maupun ikon di samping judul halaman
  void badge;
  void icon;
  return (
    <div
      className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-1 ${className}`}
    >
      <div className="flex items-start gap-3.5 min-w-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl md:text-2xl font-extrabold text-slate-900 tracking-tight">
              {title}
            </h1>
            {/* Tombol bantuan halaman (satu-satunya elemen yang boleh di samping judul) */}
            <PageHelpButton />
          </div>
          {description && (
            <p className="text-sm text-slate-500 mt-1 leading-relaxed max-w-3xl">
              {description}
            </p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>
      )}
    </div>
  );
};
