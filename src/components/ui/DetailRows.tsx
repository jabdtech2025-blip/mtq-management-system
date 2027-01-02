import React from 'react';

export type DetailRow = [label: string, value: React.ReactNode, testId?: string];

/** Rincian data: nama di kiri, isi di kanan. Baris kosong tidak tampil, cukup disebut sekali di bawah. */
export const DetailRows: React.FC<{ title?: string; rows: DetailRow[]; missing?: boolean }> = ({ title, rows, missing = true }) => {
  const filled = rows.filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false);
  const empty = rows.filter((r) => !filled.includes(r)).map(([l]) => l.toLowerCase());
  return (
    <section>
      {title && <h4 className="text-sm font-semibold text-slate-900 mb-2">{title}</h4>}
      <dl className="divide-y divide-slate-100 border-y border-slate-100 text-sm">
        {filled.map(([l, v, t]) => (
          <div key={l} className="grid grid-cols-[120px_minmax(0,1fr)] sm:grid-cols-[170px_minmax(0,1fr)] gap-4 py-2.5">
            <dt className="text-slate-500">{l}</dt>
            <dd className="text-slate-900 break-words" data-testid={t}>{v}</dd>
          </div>
        ))}
      </dl>
      {missing && empty.length > 0 && <p className="mt-2 text-[13px] text-slate-500">Belum diisi: {empty.join(', ')}.</p>}
    </section>
  );
};
