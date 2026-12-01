/**
 * Kelas Tailwind bersama untuk modal & formulir bergaya baru (desain ulang Nov 2026):
 * Lihat DESIGN.md: tombol 40px/12px, tombol kecil 32px/8px, isian 40px/12px, chip 8px.
 */
export const ui = {
  btnPrimary:
    'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold shadow-sm whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
  btnSecondary:
    'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
  btnSmall:
    'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-sm border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
  btnSmallPrimary:
    'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-sm bg-emerald-800 hover:bg-emerald-900 text-white text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
  btnDanger:
    'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold shadow-sm whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
  btnSmallDanger:
    'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-sm border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
  /** Tombol ikon 32px di baris tabel (DESIGN.md §4.1); wajib diberi aria-label & title. */
  iconBtn:
    'w-8 h-8 inline-flex items-center justify-center rounded-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed',
  iconBtnDanger:
    'w-8 h-8 inline-flex items-center justify-center rounded-sm text-slate-400 hover:bg-rose-50 hover:text-rose-700 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed',
  /** Kepala tabel standar: <thead className={ui.thead}> */
  thead: 'bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-[0.05em] text-slate-500',
  label: 'block text-[13px] font-semibold text-slate-700 mb-1.5',
  input:
    'w-full h-10 px-3 rounded-md border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 disabled:bg-slate-100 disabled:text-slate-500',
  /** Sama dengan input tanpa w-full, untuk select/filter yang lebarnya diatur flex. */
  control:
    'h-10 px-3 rounded-md border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 disabled:bg-slate-100 disabled:text-slate-500',
  textarea:
    'w-full px-3 py-2.5 rounded-md border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600',
  help: 'block text-xs text-slate-400 mt-1',
  sectionLabel: 'text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500',
  sectionTitle: 'flex items-center gap-2 text-[13px] font-bold text-slate-900',
  sectionNumber:
    'w-[22px] h-[22px] rounded-sm bg-emerald-50 text-emerald-700 inline-flex items-center justify-center text-xs font-bold',
  codeChip:
    'inline-flex items-center h-[22px] px-2 rounded-sm bg-emerald-50 text-emerald-800 font-mono text-[11px] font-bold whitespace-nowrap',
  grayChip:
    'inline-flex items-center h-[22px] px-2 rounded-sm bg-slate-100 text-slate-600 text-[11.5px] font-semibold whitespace-nowrap',
  lotteryNo: 'font-mono font-bold text-emerald-800 tabular-nums',
  card: 'rounded-lg border border-slate-200 bg-white',
  required: 'text-rose-600'
} as const;

export type PillTone = 'gray' | 'amber' | 'green' | 'blue' | 'red';

export const pillClass: Record<PillTone, string> = {
  gray: 'bg-slate-100 text-slate-700 border-slate-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  green: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  blue: 'bg-sky-50 text-sky-800 border-sky-200',
  red: 'bg-rose-50 text-rose-800 border-rose-200'
};

export const pillDotClass: Record<PillTone, string> = {
  gray: 'bg-slate-500',
  amber: 'bg-amber-500',
  green: 'bg-emerald-600',
  blue: 'bg-sky-600',
  red: 'bg-rose-600'
};
