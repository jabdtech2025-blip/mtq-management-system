import React from 'react';
import { PillTone, pillClass } from './formStyles';

/** Label status satu baris dengan titik warna (desain ulang Nov 2026). */
export const StatusPill: React.FC<{ tone: PillTone; children: React.ReactNode; className?: string; title?: string }> = ({
  tone,
  children,
  className = '',
  title
}) => (
  <span
    title={title}
    className={`inline-flex items-center gap-1.5 h-[22px] px-2 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 ${pillClass[tone]} ${className}`}
  >
    {children}
  </span>
);

/** Warna label status kelengkapan penilaian yang dipakai Rekap & Monitoring. */
export function progressTone(label: string): PillTone {
  const v = label.toLowerCase();
  if (v.startsWith('lengkap') || v.startsWith('selesai') || v.includes('terkunci')) return 'green';
  if (v.includes('belum ditetapkan') || v.includes('belum ditugaskan') || v.includes('menunggu maqra')) return 'amber';
  if (v.startsWith('berlangsung') || v.includes('menunggu hakim') || v.includes('sedang')) return 'amber';
  return 'gray';
}
