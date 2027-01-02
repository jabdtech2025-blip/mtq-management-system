import React, { useState } from 'react';
import { ListFilter } from 'lucide-react';
import { ui } from './formStyles';

/** Di HP pilihan filter terlipat di balik tombol "Filter"; di laptop tampil biasa (DESIGN.md). */
export const SaringHp: React.FC<{ aktif?: number; children: React.ReactNode }> = ({ aktif = 0, children }) => {
  const [buka, setBuka] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setBuka((v) => !v)} aria-expanded={buka} className={`${ui.btnSecondary} shrink-0 md:hidden`}>
        <ListFilter className="w-4 h-4" aria-hidden="true" />
        Filter{aktif > 0 ? ` (${aktif})` : ''}
      </button>
      <div className={`${buka ? 'flex basis-full flex-wrap gap-2.5' : 'hidden'} md:contents`}>{children}</div>
    </>
  );
};
