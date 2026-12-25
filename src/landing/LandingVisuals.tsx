import React, { useState } from 'react';
import { getMushafPageSources } from '../services/mushafSource';
import type { ChallengeVisual, FeatureIcon, StepScreen } from '../content/landing';

/**
 * Ilustrasi antarmuka mini untuk landing page. Dibuat dengan HTML/CSS (bukan tangkapan layar),
 * sehingga selalu tajam di layar mana pun, ringan dimuat, dan tidak memuat data asli.
 * Semua ilustrasi bersifat dekoratif (aria-hidden); teks penjelas ada di kartu/langkahnya.
 */

const G = '#0e5a46';

const Lock: React.FC<{ className?: string }> = ({ className = 'h-[13px] w-[13px]' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

export const MiniWindow: React.FC<{ title: string; children: React.ReactNode; className?: string; bodyClassName?: string }> = ({
  title,
  children,
  className,
  bodyClassName = 'justify-center'
}) => (
  <div className={`flex flex-col overflow-hidden bg-white ${className || 'h-full'}`} aria-hidden="true">
    <div className="flex items-center gap-1.5 border-b border-[#eef2f7] bg-[#f8fafc] px-3.5 py-2.5">
      <span className="h-2 w-2 rounded-full bg-[#e2e8f0]" />
      <span className="h-2 w-2 rounded-full bg-[#e2e8f0]" />
      <span className="h-2 w-2 rounded-full bg-[#e2e8f0]" />
      <span className="ml-2 truncate text-xs font-semibold text-[#475569]">{title}</span>
    </div>
    <div className={`flex flex-1 flex-col gap-2 px-4 py-3.5 ${bodyClassName}`}>{children}</div>
  </div>
);

const Row: React.FC<{ left: React.ReactNode; right: React.ReactNode; className?: string }> = ({ left, right, className = '' }) => (
  <div className={`flex items-center justify-between gap-3 text-[13px] text-[#334155] ${className}`}>
    <span className="min-w-0 truncate">{left}</span>
    <span className="shrink-0">{right}</span>
  </div>
);

const Pill: React.FC<{ tone?: 'green' | 'amber' | 'gray'; children: React.ReactNode }> = ({ tone = 'green', children }) => {
  const cls =
    tone === 'green'
      ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]'
      : tone === 'amber'
        ? 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
        : 'border-[#e2e8f0] bg-[#f1f5f9] text-[#475569]';
  return <span className={`inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-semibold ${cls}`}>{children}</span>;
};

/* ------------------------------------------------------------------ */
/*  Tiga tantangan                                                     */
/* ------------------------------------------------------------------ */

export const ChallengeVisualView: React.FC<{ kind: ChallengeVisual }> = ({ kind }) => {
  if (kind === 'hitung') {
    return (
      <MiniWindow title="Perhitungan Nilai">
        <Row left="Nilai awal" right={<b>100.00</b>} />
        <Row left="Makharijul huruf · 2 × 0,50" right={<b className="text-[#e11d48]">−1.00</b>} />
        <Row left="Ahkamul mad · 1 × 1,00" right={<b className="text-[#e11d48]">−1.00</b>} />
        <div className="my-1 border-t border-dashed border-[#cbd5e1]" />
        <Row left={<b className="text-[#0f172a]">Nilai akhir</b>} right={<b className="text-xl text-[#0f172a]">98.00</b>} />
        <div className="text-[11px] text-[#64748b]">Dihitung server sesuai rubrik panitia</div>
      </MiniWindow>
    );
  }
  if (kind === 'log') {
    const items: Array<[string, string, string]> = [
      ['14.05', 'Babak Penyisihan disahkan', 'Admin'],
      ['13.52', 'Revisi kategori MKH · alasan tercatat', 'Admin'],
      ['13.40', 'Lembar #04 dikunci', 'Hakim Tajwid']
    ];
    return (
      <MiniWindow title="Log Aktivitas">
        {items.map(([t, a, w]) => (
          <div key={t} className="flex items-start gap-2.5 text-[12.5px] leading-[1.4]">
            <span className="shrink-0 font-mono text-[#94a3b8]">{t}</span>
            <span>
              <span className="block font-semibold text-[#0f172a]">{a}</span>
              <span className="block text-[#64748b]">{w}</span>
            </span>
          </div>
        ))}
      </MiniWindow>
    );
  }
  return (
    <MiniWindow title="Rekap Nilai · Peserta #04">
      {[
        ['Hakim Tajwid', '98.50'],
        ['Hakim Fashahah', '97.75'],
        ['Hakim Lagu', '98.50']
      ].map(([n, v]) => (
        <Row
          key={n}
          left={
            <span className="inline-flex items-center gap-1.5">
              <span style={{ color: G }}>
                <Lock />
              </span>
              {n}
            </span>
          }
          right={<b>{v}</b>}
        />
      ))}
      <div className="mt-1.5 flex items-center justify-between gap-2 rounded-[10px] border border-[#a7f3d0] bg-[#ecfdf5] px-3 py-2.5">
        <span className="text-xs font-semibold text-[#065f46]">Masuk otomatis saat hakim mengunci</span>
        <span className="text-xl font-extrabold text-[#065f46]">98.25</span>
      </div>
    </MiniWindow>
  );
};

/* ------------------------------------------------------------------ */
/*  Enam langkah                                                       */
/* ------------------------------------------------------------------ */

const Cat: React.FC<{ name: string; deduct: string; count: number }> = ({ name, deduct, count }) => (
  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e2e8f0] px-3 py-2.5">
    <div className="min-w-0">
      <div className="truncate text-[13px] font-bold text-[#0f172a]">{name}</div>
      <div className="text-[11px] text-[#64748b]">−{deduct}/kesalahan</div>
    </div>
    <div className="flex shrink-0 items-center gap-2">
      <b className="text-[15px]">{count}</b>
      <span className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[#e2e8f0] text-[#94a3b8]">−</span>
      <span className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-lg text-white" style={{ background: G }}>
        +
      </span>
    </div>
  </div>
);

/** Halaman Mushaf Madinah asli (server mushaf yang sama dengan lembar hakim, dengan cadangan). */
const MushafPage: React.FC<{ page: number }> = ({ page }) => {
  const sources = getMushafPageSources(page, false);
  const [idx, setIdx] = useState(0);
  if (idx >= sources.length) {
    return <div className="flex aspect-[1260/2038] w-full items-center justify-center text-xs text-[#8a6d2b]">Halaman {page}</div>;
  }
  return (
    <img
      src={sources[idx]}
      alt=""
      width={1260}
      height={2038}
      loading="lazy"
      decoding="async"
      onError={() => setIdx((v) => v + 1)}
      className="block h-auto w-full"
    />
  );
};

const ScreenNilai: React.FC = () => (
  <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2" aria-hidden="true">
    <div className="flex flex-col items-center rounded-[14px] border border-[#ecdcb8] bg-[#fffdf7] p-2.5">
      <div className="mb-1.5 text-xs text-[#8a6d2b]">QS. Maryam · Hal. 305</div>
      <MushafPage page={305} />
    </div>
    <div className="flex flex-col gap-2.5">
      <div className="rounded-[14px] bg-[#06201F] px-4 py-3.5 text-white">
        <div className="text-[11px] tracking-[0.06em] opacity-70">PESERTA #04</div>
        <div className="mt-0.5 text-base font-bold">Muhammad Fatih</div>
        <div className="mt-2.5 flex items-end justify-between">
          <span className="text-xs opacity-80">Nilai hakim</span>
          <span className="text-[26px] font-extrabold leading-none">98.00</span>
        </div>
      </div>
      <Cat name="Makharijul Huruf" deduct="0,50" count={2} />
      <Cat name="Idgham & Ghunnah" deduct="0,50" count={0} />
      <Cat name="Ahkamul Mad" deduct="1,00" count={1} />
      <div className="mt-auto flex h-10 items-center justify-center gap-2 rounded-[10px] text-sm font-bold text-white" style={{ background: G }}>
        <Lock /> Simpan Penilaian
      </div>
    </div>
  </div>
);

const ScreenSiapkan: React.FC = () => (
  <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[1.15fr_1fr]" aria-hidden="true">
    <MiniWindow title="Rubrik · Hifzh 10 Juz" className="rounded-[14px] border border-[#e2e8f0]" bodyClassName="justify-start">
      {[
        ['Tahfizh', '60'],
        ['Tajwid', '25'],
        ['Fashahah', '15']
      ].map(([n, v]) => (
        <Row key={n} left={n} right={<b>maks {v}</b>} className="border-b border-[#f1f5f9] pb-2" />
      ))}
      <Row left={<b className="text-[#0f172a]">Total</b>} right={<b className="text-[#0f172a]">100</b>} />
      <div className="mt-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748b]">Kategori kesalahan</div>
      <div className="flex flex-wrap gap-1.5">
        {['Lupa ayat −1,00', 'Makharijul huruf −0,50', 'Ahkamul mad −1,00', 'Ghunnah −0,50'].map((c) => (
          <span key={c} className="rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2 py-1 text-[11.5px] text-[#334155]">
            {c}
          </span>
        ))}
      </div>
    </MiniWindow>
    <MiniWindow title="Babak & kuota lolos" className="rounded-[14px] border border-[#e2e8f0]" bodyClassName="justify-start">
      {[
        ['1', 'Penyisihan', '10 lolos'],
        ['2', 'Semifinal', '6 lolos'],
        ['3', 'Final', '3 juara']
      ].map(([n, b, q], i) => (
        <div key={b} className="flex items-center gap-2.5">
          <span
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
            style={{ background: i === 2 ? '#E9A23B' : G }}
          >
            {n}
          </span>
          <span className="flex-1 text-[13px] font-semibold text-[#0f172a]">{b}</span>
          <Pill tone={i === 2 ? 'amber' : 'green'}>{q}</Pill>
        </div>
      ))}
      <div className="mt-2 rounded-lg border border-dashed border-[#cbd5e1] px-3 py-2 text-[11.5px] text-[#64748b]">
        Tie-break: Tahfizh → Tajwid → Fashahah
      </div>
    </MiniWindow>
  </div>
);

const ScreenPeserta: React.FC = () => (
  <div className="flex flex-col gap-4" aria-hidden="true">
    <MiniWindow title="Kafilah & Peserta" className="rounded-[14px] border border-[#e2e8f0]" bodyClassName="justify-start">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-[#64748b]">48 peserta · 12 kafilah</span>
        <span className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#a7f3d0] bg-[#ecfdf5] px-2.5 text-[12px] font-semibold text-[#065f46]">
          Impor Excel
        </span>
      </div>
      {[
        ['Muhammad Fatih', 'PP Al-Hikmah', 'Hifzh 10 Juz'],
        ['Ahmad Zaki', 'PP Darul Qur’an', 'Hifzh 10 Juz'],
        ['Abdullah Faqih', 'MA Nurul Huda', 'Hifzh 5 Juz']
      ].map(([n, k, c]) => (
        <div key={n} className="flex items-center justify-between gap-2 border-t border-[#f1f5f9] pt-2 text-[13px]">
          <span className="min-w-0">
            <span className="block truncate font-semibold text-[#0f172a]">{n}</span>
            <span className="block truncate text-[11.5px] text-[#64748b]">{k}</span>
          </span>
          <Pill tone="gray">{c}</Pill>
        </div>
      ))}
    </MiniWindow>
    <MiniWindow title="Penugasan Dewan Hakim" className="rounded-[14px] border border-[#e2e8f0]" bodyClassName="justify-start">
      {[
        ['Ust. Hasan', 'Tahfizh'],
        ['Ust. Ridwan', 'Tajwid'],
        ['Ust. Fadhil', 'Fashahah']
      ].map(([h, b]) => (
        <Row key={h} left={<span className="font-semibold text-[#0f172a]">{h}</span>} right={<Pill>{b}</Pill>} />
      ))}
    </MiniWindow>
  </div>
);

const ScreenMaqra: React.FC = () => (
  <MiniWindow title="Bank Soal & Maqra · Babak Penyisihan" className="rounded-[14px] border border-[#e2e8f0]" bodyClassName="justify-start">
    <div className="grid grid-cols-[44px_1fr_auto] gap-x-3 border-b border-[#f1f5f9] pb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748b]">
      <span>No.</span>
      <span>Peserta</span>
      <span>Maqra</span>
    </div>
    {[
      ['01', 'Ahmad Zaki', 'QS. Al-Kahf 1–10', 'Hal. 293'],
      ['02', 'Abdullah Faqih', 'QS. Yasin 1–12', 'Hal. 440'],
      ['03', 'Hamzah Rasyid', 'QS. Al-Mulk 1–14', 'Hal. 562'],
      ['04', 'Muhammad Fatih', 'QS. Maryam 1–11', 'Hal. 305']
    ].map(([no, n, m, h], i) => (
      <div
        key={no}
        className={`grid grid-cols-[44px_1fr_auto] items-center gap-x-3 rounded-lg px-1 py-1.5 text-[13px] ${i === 3 ? 'bg-[#fff8ec]' : ''}`}
      >
        <span className="inline-flex h-7 w-9 items-center justify-center rounded-md bg-[#06201F] font-mono text-xs font-bold text-white">{no}</span>
        <span className="truncate font-semibold text-[#0f172a]">{n}</span>
        <span className="text-right">
          <span className="block text-[12.5px] text-[#334155]">{m}</span>
          <span className="block text-[11px] text-[#64748b]">{h}</span>
        </span>
      </div>
    ))}
    <div className="mt-2 rounded-lg border border-dashed border-[#cbd5e1] px-3 py-2 text-[11.5px] text-[#64748b]">
      Maqra & nomor tampil bisa diundi atau diimpor dari Excel; semuanya tercatat.
    </div>
  </MiniWindow>
);

const ScreenRekap: React.FC = () => (
  <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[1fr_1.2fr]" aria-hidden="true">
    <MiniWindow title="Monitoring Penilaian" className="rounded-[14px] border border-[#e2e8f0]" bodyClassName="justify-start">
      {[
        ['Ust. Hasan', 12, 12],
        ['Ust. Ridwan', 12, 12],
        ['Ust. Fadhil', 9, 12]
      ].map(([h, d, t]) => (
        <div key={h as string} className="flex flex-col gap-1">
          <Row left={<span className="font-semibold text-[#0f172a]">{h}</span>} right={d === t ? <Pill>Selesai</Pill> : <Pill tone="amber">{`${d}/${t} lembar`}</Pill>} />
          <div className="h-1.5 overflow-hidden rounded-full bg-[#eef2f7]">
            <div className="h-full rounded-full" style={{ width: `${((d as number) / (t as number)) * 100}%`, background: d === t ? '#10b981' : '#E9A23B' }} />
          </div>
        </div>
      ))}
    </MiniWindow>
    <MiniWindow title="Rekap Nilai Real-Time" className="rounded-[14px] border border-[#e2e8f0]" bodyClassName="justify-start">
      {[
        ['1', 'Muhammad Fatih', '98.25'],
        ['2', 'Ahmad Zaki', '97.90'],
        ['3', 'Hamzah Rasyid', '97.10'],
        ['4', 'Abdullah Faqih', '96.85']
      ].map(([r, n, v]) => (
        <div key={r} className="flex items-center gap-2.5 border-b border-[#f1f5f9] pb-2 text-[13px] last:border-0">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#f1f5f9] text-xs font-bold text-[#334155]">{r}</span>
          <span className="flex-1 truncate font-semibold text-[#0f172a]">{n}</span>
          <b className="text-[#0f172a]">{v}</b>
        </div>
      ))}
      <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[#64748b]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" /> Diperbarui saat lembar dikunci
      </div>
    </MiniWindow>
  </div>
);

const ScreenSahkan: React.FC = () => (
  <div className="flex flex-col gap-4" aria-hidden="true">
    <MiniWindow title="Hasil & Kelulusan · Babak Final" className="rounded-[14px] border border-[#e2e8f0]" bodyClassName="justify-start">
      {[
        ['1', 'Muhammad Fatih', '98.25', 'Juara 1'],
        ['2', 'Ahmad Zaki', '97.90', 'Juara 2'],
        ['3', 'Hamzah Rasyid', '97.10', 'Juara 3']
      ].map(([r, n, v, j]) => (
        <div key={r} className="flex items-center gap-2.5 text-[13px]">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E9A23B] text-xs font-bold text-white">{r}</span>
          <span className="flex-1 truncate font-semibold text-[#0f172a]">{n}</span>
          <b className="text-[#0f172a]">{v}</b>
          <Pill tone="amber">{j}</Pill>
        </div>
      ))}
      <div className="mt-1 flex items-center justify-between gap-2 rounded-[10px] border border-[#a7f3d0] bg-[#ecfdf5] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#065f46]">
          <Lock /> Babak sudah disahkan
        </span>
        <span className="text-[11px] text-[#065f46]">Snapshot resmi</span>
      </div>
    </MiniWindow>
    <div className="rounded-[14px] bg-[#06201F] px-4 py-3.5 text-white">
      <div className="flex items-center justify-between text-[11px] tracking-[0.06em] opacity-80">
        <span>LAYAR LIVE · AULA UTAMA</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#f43f5e]" /> LANGSUNG
        </span>
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <span>
          <span className="block text-xs opacity-70">Tampil sekarang · No. 05</span>
          <span className="block text-base font-bold">Yusuf Hanif</span>
        </span>
        <span className="text-right leading-tight">
          <span className="block text-[11px] opacity-70">Maqra</span>
          <span className="block text-base font-extrabold text-[#6ee7b7]">QS. Al-Mulk 1–14</span>
        </span>
      </div>
    </div>
  </div>
);

export const StepScreenView: React.FC<{ screen: StepScreen }> = ({ screen }) => {
  switch (screen) {
    case 'siapkan':
      return <ScreenSiapkan />;
    case 'peserta':
      return <ScreenPeserta />;
    case 'maqra':
      return <ScreenMaqra />;
    case 'rekap':
      return <ScreenRekap />;
    case 'sahkan':
      return <ScreenSahkan />;
    default:
      return <ScreenNilai />;
  }
};

/* ------------------------------------------------------------------ */
/*  Ikon fitur                                                         */
/* ------------------------------------------------------------------ */

const ICON_PATHS: Record<FeatureIcon, React.ReactNode> = {
  mushaf: (
    <>
      <path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2z" />
      <path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z" />
    </>
  ),
  tablet: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="2" />
      <path d="M12 18h.01" />
    </>
  ),
  grafik: (
    <>
      <path d="M3 3v18h18" />
      <path d="m7 14 4-4 4 4 5-5" />
    </>
  ),
  kunci: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  layar: (
    <>
      <rect x="2" y="4" width="20" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  excel: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M8 13h8M8 17h8" />
    </>
  ),
  pengguna: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  awan: (
    <>
      <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z" />
    </>
  )
};

export const FeatureIconView: React.FC<{ icon: FeatureIcon; className?: string }> = ({ icon, className = 'h-[22px] w-[22px]' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICON_PATHS[icon] ?? ICON_PATHS.tablet}
  </svg>
);
