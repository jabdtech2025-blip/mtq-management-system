import React from 'react';

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'primary' | 'purple';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  icon?: React.ReactNode;
  dot?: boolean;
}

const badgeVariantClasses: Record<BadgeVariant, string> = {
  success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-rose-50 text-rose-800 border-rose-200',
  info: 'bg-sky-50 text-sky-800 border-sky-200',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  primary: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  /** @deprecated disamakan dengan hijau */
  purple: 'bg-emerald-50 text-emerald-800 border-emerald-200'
};

const dotVariantClasses: Record<BadgeVariant, string> = {
  success: 'bg-emerald-600',
  warning: 'bg-amber-500',
  danger: 'bg-rose-600',
  info: 'bg-sky-600',
  neutral: 'bg-slate-500',
  primary: 'bg-emerald-600',
  purple: 'bg-emerald-600'
};

/**
 * Helper pemetaan otomatis status domain MTQ ke varian warna semantik Badge.
 */
export function getStatusBadgeVariant(status?: string | null): BadgeVariant {
  if (!status) return 'neutral';
  const normalized = status.toLowerCase().trim();
  if (
    normalized.includes('diverifikasi') ||
    normalized.includes('lolos') ||
    normalized.includes('final') ||
    normalized.includes('juara') ||
    normalized.includes('aktif') ||
    normalized.includes('selesai') ||
    normalized.includes('submitted') ||
    normalized.includes('locked') ||
    normalized.includes('disahkan')
  ) {
    return 'success';
  }
  if (
    normalized.includes('diajukan') ||
    normalized.includes('cadangan') ||
    normalized.includes('menunggu') ||
    normalized.includes('perhatian') ||
    normalized.includes('in_progress') ||
    normalized.includes('sedang')
  ) {
    return 'warning';
  }
  if (
    normalized.includes('ditolak') ||
    normalized.includes('gugur') ||
    normalized.includes('diskualifikasi') ||
    normalized.includes('nonaktif') ||
    normalized.includes('gagal')
  ) {
    return 'danger';
  }
  if (normalized.includes('info') || normalized.includes('berlangsung')) {
    return 'info';
  }
  return 'neutral';
}

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  icon,
  dot = false,
  className = '',
  children,
  ...rest
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full border text-xs font-semibold whitespace-nowrap shrink-0 ${badgeVariantClasses[variant]} ${className}`}
      {...rest}
    >
      {/* DESIGN.md §4.7: satu bentuk label status (titik warna, tanpa ikon) */}
      {void icon}
      {(dot || variant !== 'neutral') && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotVariantClasses[variant]}`} />}
      <span>{children}</span>
    </span>
  );
};
