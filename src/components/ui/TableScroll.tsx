import React, { useEffect, useRef, useState } from 'react';

interface TableScrollProps {
  children: React.ReactNode;
  /** Kolom terakhir (aksi) menempel di kanan saat tabel lebih lebar dari layar. */
  stickyLast?: boolean;
  /** Kolom pertama (identitas) menempel di kiri saat digeser. */
  stickyFirst?: boolean;
  /** Di ponsel (< 768px) setiap baris ditumpuk menjadi kartu. */
  stack?: boolean;
  className?: string;
}

/**
 * Pembungkus tabel lebar (DESIGN.md §4.6): bisa digeser ke samping, kolom identitas/aksi
 * tetap terlihat. Bayangan pemisah hanya muncul saat tabel memang lebih lebar dari wadahnya.
 */
export const TableScroll: React.FC<TableScrollProps> = ({
  children,
  stickyLast = true,
  stickyFirst = false,
  stack = false,
  className = ''
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflow(el.scrollWidth > el.clientWidth + 1);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    const table = el.querySelector('table');
    if (table) ro?.observe(table);
    return () => ro?.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`table-scroll overflow-x-auto ${stack ? 'table-stack' : ''} ${className}`}
      data-overflow={overflow ? 'true' : 'false'}
      data-sticky-last={stickyLast ? 'true' : undefined}
      data-sticky-first={stickyFirst ? 'true' : undefined}
    >
      {children}
    </div>
  );
};
