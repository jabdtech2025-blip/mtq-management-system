/**
 * Dokumen cetak hasil (A4 berkop): daftar peringkat, daftar juara, dan berita acara pengesahan.
 * Dibuat sebagai HTML mandiri lalu dicetak lewat jendela cetak peramban (bisa "Simpan sebagai PDF").
 */
import { safeTenantLogoUrl } from '../utils/tenantLogo';

export type ResultsDocKind = 'peringkat' | 'juara' | 'berita';

export interface ResultsDocRow {
  rank: number | null;
  lottery: string;
  name: string;
  kafilah: string;
  score: number | null;
  fieldScores: Record<string, number>;
  /** Lolos / Juara 1 / — */
  status: string;
  championRank?: number;
  isQualified: boolean;
}

export interface ResultsDocParams {
  kind: ResultsDocKind;
  tenant: { name: string; eventName?: string; region?: string; edition?: string; period?: string; logoUrl?: string };
  branchName: string;
  stageName: string;
  nextStageName?: string;
  quota?: number;
  isFinalized: boolean;
  rows: ResultsDocRow[];
  fields: string[];
  showScore: boolean;
  showFields: boolean;
  showOrigin: boolean;
  signers: Array<{ title: string; name: string }>;
  place: string;
  /** yyyy-mm-dd */
  date: string;
}

export const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const fmtScore = (v: number | null) => (v === null || !Number.isFinite(v) ? '—' : v.toFixed(2).replace('.', ','));

export function formatLongDate(iso: string, withDay = false): string {
  const d = iso ? new Date(`${iso}T12:00:00`) : new Date();
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    ...(withDay ? { weekday: 'long' } : {}),
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(d);
}

const withPrefix = (prefix: string, value: string) =>
  value.toLowerCase().startsWith(prefix.toLowerCase()) ? value : `${prefix} ${value}`;

export const RESULTS_DOC_TITLES: Record<ResultsDocKind, string> = {
  peringkat: 'Daftar Peringkat',
  juara: 'Daftar Juara',
  berita: 'Berita Acara Pengesahan Hasil'
};

/** Baris yang dicetak untuk jenis dokumen ini. */
export function rowsForKind(kind: ResultsDocKind, rows: ResultsDocRow[]): ResultsDocRow[] {
  if (kind === 'juara') return rows.filter((r) => r.championRank).sort((a, b) => (a.championRank || 0) - (b.championRank || 0));
  return rows;
}

export function buildResultsDocument(p: ResultsDocParams): string {
  const t = p.tenant;
  const logo = safeTenantLogoUrl(t.logoUrl);
  const sub = [t.region, t.edition, t.period].map((v) => (v || '').trim()).filter(Boolean).join(' · ');
  const rows = rowsForKind(p.kind, p.rows);
  const stageLabel = withPrefix('Babak', p.stageName);
  const isFinalStage = !p.nextStageName;

  const head: Array<[string, string]> = [
    [p.kind === 'juara' ? 'Juara' : 'Peringkat', 'r'],
    ['Undian', 'u'],
    ['Nama peserta', ''],
    ...(p.showOrigin ? ([['Asal', '']] as Array<[string, string]>) : []),
    ...(p.showFields ? p.fields.map((f) => [f, 'n'] as [string, string]) : []),
    ...(p.showScore ? ([['Nilai akhir', 'n']] as Array<[string, string]>) : []),
    ...(p.kind === 'juara' ? [] : ([['Keterangan', 'n']] as Array<[string, string]>))
  ];
  const body = rows
    .map((r) => {
      const cells: Array<[unknown, string]> = [
        [p.kind === 'juara' ? r.championRank : r.rank ?? '—', 'r'],
        [r.lottery || '—', 'u'],
        [r.name, 'nm'],
        ...(p.showOrigin ? ([[r.kafilah, 'm']] as Array<[unknown, string]>) : []),
        ...(p.showFields ? p.fields.map((f) => [fmtScore(r.fieldScores[f] ?? null), 'n m'] as [unknown, string]) : []),
        ...(p.showScore ? ([[fmtScore(r.score), 'n akhir']] as Array<[unknown, string]>) : []),
        ...(p.kind === 'juara' ? [] : ([[r.status || '—', 'ket']] as Array<[unknown, string]>))
      ];
      const top = Boolean(r.championRank) || r.isQualified;
      return `<tr${top ? ' class="top"' : ''}>${cells.map(([v, c]) => `<td class="${c}">${esc(v)}</td>`).join('')}</tr>`;
    })
    .join('');

  const intro =
    p.kind === 'berita'
      ? `<p class="para">Pada hari ini, ${esc(formatLongDate(p.date, true))}, ${
          p.isFinalized ? 'Dewan Hakim telah mengesahkan hasil' : 'disampaikan hasil sementara (belum disahkan)'
        } penilaian ${esc(
          stageLabel
        )} cabang ${esc(p.branchName)}${
          isFinalStage
            ? ' sebagai babak final, dengan hasil sebagai berikut:'
            : `${p.quota ? ` dengan kuota ${p.quota} peserta` : ''} lolos ke ${esc(withPrefix('Babak', p.nextStageName || ''))}, sebagai berikut:`
        }</p>`
      : '';
  const closing =
    p.kind === 'berita' ? '<p class="para">Demikian berita acara ini dibuat untuk dipergunakan sebagaimana mestinya.</p>' : '';
  const signers = p.signers.filter((s) => s.title || s.name);
  const signBlock =
    signers.length === 0
      ? ''
      : `<div class="akhiran"><p class="date">${esc(p.place ? `${p.place}, ` : '')}${esc(formatLongDate(p.date))}</p>
    <div class="signs">${signers
      .map((s) => `<div>${esc(s.title)}<div class="space"></div><div class="garis">${esc(s.name)}</div></div>`)
      .join('')}</div></div>`;
  const draft = !p.isFinalized
    ? '<div class="draft">Draf. Babak ini belum disahkan, peringkat masih dapat berubah.</div>'
    : '';
  const fontBase = typeof window !== 'undefined' ? window.location.origin : '';
  const printedAt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' }).format(new Date());

  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${esc(RESULTS_DOC_TITLES[p.kind])} · ${esc(
    p.branchName
  )} · ${esc(stageLabel)}</title>
<style>
@font-face{font-family:Geist;src:url(${fontBase}/fonts/geist.woff2) format('woff2');font-weight:100 900}
@font-face{font-family:'Source Serif 4';src:url(${fontBase}/fonts/source-serif.woff2) format('woff2');font-weight:200 900}
@page{size:A4 portrait;margin:18mm 18mm 16mm}
*{box-sizing:border-box}
body{margin:0;font-family:Geist,Arial,sans-serif;color:#171717;font-size:10pt;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.kop{display:flex;align-items:center;gap:14px;border-bottom:1.5px solid #1f4d3f;padding-bottom:14px}
.kop img{width:54px;height:54px;object-fit:contain}
.org{font-size:9.5pt;color:#525252}
.ev{font:600 14.5pt/1.25 'Source Serif 4',Georgia,serif}
.sub{font-size:9pt;color:#737373}
h1{font:600 20pt/1.2 'Source Serif 4',Georgia,serif;margin:26px 0 0}
.info{display:flex;gap:36px;margin:14px 0 20px;padding:0}
.info div span{display:block;font-size:8.5pt;color:#737373}
.info div b{font-weight:500}
.para{font-size:10.5pt;line-height:1.65;margin:0 0 16px}
table+.para{margin:20px 0 0}
table{width:100%;border-collapse:collapse}
th,th.u,th.m{font-weight:500;font-size:8.5pt;color:#737373;text-align:left;padding:0 8px 7px;border-bottom:1px solid #171717;vertical-align:bottom}
td{padding:8px;border-bottom:1px solid #e5e5e5;vertical-align:top}
th:first-child,td:first-child{padding-left:0}
th:last-child,td:last-child{padding-right:0}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.r{width:64px;font-variant-numeric:tabular-nums}
.u{width:56px;font-variant-numeric:tabular-nums}
.m{color:#525252}
.nm{font-weight:500}
.top td.r,.top .nm,.top td.akhir{font-weight:600}
.top td.r{color:#1f4d3f}
td.ket{text-align:right;color:#525252;white-space:nowrap}
.top td.ket{color:#1f4d3f;font-weight:500}
tr{page-break-inside:avoid}
thead{display:table-header-group}
.akhiran{page-break-inside:avoid;margin-top:26px}
.date{margin:0 0 12px}
.signs{display:grid;grid-template-columns:1fr 1fr;gap:56px}
.space{height:64px}
.garis{border-top:1px solid #171717;padding-top:6px;min-height:26px;font-weight:500}
.draft{font-size:9pt;color:#92400e;margin:-8px 0 18px}
.foot{margin-top:30px;font-size:8pt;color:#a3a3a3}
.empty{padding:22px 0;color:#737373;border-top:1px solid #e5e5e5;border-bottom:1px solid #e5e5e5}
</style></head><body>
<div class="kop">${logo ? `<img src="${esc(logo)}" alt="">` : ''}
<div>${t.eventName ? `<div class="org">${esc(t.name)}</div><div class="ev">${esc(t.eventName)}</div>` : `<div class="ev">${esc(t.name)}</div>`}${
    sub ? `<div class="sub">${esc(sub)}</div>` : ''
  }</div></div>
<h1>${esc(RESULTS_DOC_TITLES[p.kind])}</h1>
<div class="info"><div><span>Cabang</span><b>${esc(p.branchName)}</b></div><div><span>Babak</span><b>${esc(p.stageName)}</b></div><div><span>Peserta</span><b>${rows.length}</b></div>${
    !isFinalStage && p.quota ? `<div><span>Kuota lolos</span><b>${p.quota}</b></div>` : ''
  }</div>
${draft}
${intro}
${
  rows.length > 0
    ? `<table><thead><tr>${head.map(([h, c]) => `<th class="${c}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`
    : `<div class="empty">${p.kind === 'juara' ? 'Belum ada juara pada babak ini.' : 'Belum ada peserta pada babak ini.'}</div>`
}
${closing}
${signBlock}
<div class="foot">Dicetak dari Manajemen MTQ, ${esc(printedAt)}</div>
</body></html>`;
}

/** Cetak HTML lewat iframe tersembunyi (tanpa membuka tab baru). */
export function printHtmlDocument(html: string): Promise<void> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    const cleanup = () => {
      window.setTimeout(() => frame.remove(), 1000);
      resolve();
    };
    frame.onload = () => {
      const win = frame.contentWindow;
      if (!win) return cleanup();
      const imgs = Array.from(win.document.images);
      Promise.all(
        imgs.map((img) =>
          img.complete ? Promise.resolve() : new Promise<void>((r) => ((img.onload = () => r()), (img.onerror = () => r())))
        ).concat(
          // Tunggu huruf termuat (maks. 3 detik) agar hasil cetak tidak memakai huruf pengganti
          Promise.race([win.document.fonts?.ready, new Promise((r) => window.setTimeout(r, 3000))]).then(() => undefined)
        )
      ).then(() => {
        win.focus();
        win.print();
        cleanup();
      });
    };
    frame.srcdoc = html;
  });
}
