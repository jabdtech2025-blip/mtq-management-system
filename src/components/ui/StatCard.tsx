import React from 'react';

export type StatCardTone = 'emerald' | 'amber' | 'rose' | 'sky' | 'slate' | 'purple';

export interface StatCardProps {
  label: React.ReactNode;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: StatCardTone;
  badge?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

const valueToneClasses: Partial<Record<StatCardTone, string>> = {
  amber: 'text-amber-700',
  rose: 'text-rose-700'
};

/**
 * Kartu ringkasan standar (DESIGN.md §4.4): label 12px, angka 24px/800, keterangan opsional.
 * Tanpa kotak ikon dan tanpa badge; `icon` & `badge` diabaikan agar pemanggil lama tetap jalan.
 * `tone` hanya mewarnai angka untuk kuning (berjalan) dan merah (masalah).
 */
export const StatCard: React.FC<StatCardProps> = ({ label, value, subtitle, tone, onClick, className = '' }) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`block w-full text-left bg-white rounded-lg border border-slate-200 px-4 py-3.5 transition-colors duration-150 ${
        onClick ? 'cursor-pointer hover:border-emerald-300' : ''
      } ${className}`}
    >
      <p className="text-xs font-semibold text-slate-500 leading-snug">{label}</p>
      <p className={`text-2xl font-extrabold tabular-nums tracking-tight mt-0.5 ${(tone && valueToneClasses[tone]) || 'text-slate-900'}`}>
        {value}
      </p>
      {subtitle && <p className="text-xs text-slate-400 mt-0.5 leading-snug">{subtitle}</p>}
    </Tag>
  );
};
