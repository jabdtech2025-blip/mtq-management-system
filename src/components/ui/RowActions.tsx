import React from 'react';
import { RowMenu, RowMenuItem } from './RowMenu';

/** Kumpulkan tombol (termasuk di dalam fragmen / kondisi) menjadi daftar datar. */
const flatten = (children: React.ReactNode): React.ReactElement<any>[] =>
  React.Children.toArray(children).flatMap((c) =>
    !React.isValidElement(c) ? [] : c.type === React.Fragment ? flatten((c.props as { children?: React.ReactNode }).children) : [c as React.ReactElement<any>]
  );

/**
 * Semua tindakan satu baris tabel dalam satu menu ⋯ (DESIGN.md: tabel tenang).
 * Tombol ditulis seperti biasa; labelnya diambil dari `data-menu`, lalu `title`.
 */
export const RowActions: React.FC<{ label?: string; children: React.ReactNode }> = ({ label = 'Tindakan', children }) => {
  const items: RowMenuItem[] = flatten(children).map((b) => {
    const p = b.props;
    const icon = React.Children.toArray(p.children).find((x) => React.isValidElement(x) && typeof x.type !== 'string');
    return {
      label: p['data-menu'] || p.title || p['aria-label'] || '',
      icon,
      danger: /^(Hapus|Lepas|Tolak)/.test(p['data-menu'] || p.title || ''),
      disabled: p.disabled,
      hint: p.disabled ? p.title : undefined,
      onClick: () => p.onClick?.(),
      testId: p['data-testid']
    };
  });
  return items.length === 0 ? null : <RowMenu label={label} items={items} />;
};
