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
  peringkat: 'DAFTAR PERINGKAT',
  juara: 'DAFTAR JUARA',
  berita: 'BERITA ACARA PENGESAHAN HASIL'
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

  const head = [
    p.kind === 'juara' ? 'Juara' : 'Peringkat',
    'No.',
    'Nama Peserta',
    ...(p.showOrigin ? ['Asal Kafilah'] : []),
    ...(p.showFields ? p.fields : []),
    ...(p.showScore ? ['Nilai Akhir'] : []),
    ...(p.kind === 'juara' ? [] : ['Keterangan'])
  ];
  const body = rows
    .map((r) => {
      const cells = [
        { v: p.kind === 'juara' ? r.championRank : r.rank ?? '—', c: true },
        { v: r.lottery || '—', c: true },
        { v: r.name, c: false },
        ...(p.showOrigin ? [{ v: r.kafilah, c: false }] : []),
        ...(p.showFields ? p.fields.map((f) => ({ v: fmtScore(r.fieldScores[f] ?? null), c: true })) : []),
        ...(p.showScore ? [{ v: fmtScore(r.score), c: true }] : []),
        ...(p.kind === 'juara' ? [] : [{ v: r.status || '—', c: true }])
      ];
      return `<tr>${cells.map((x) => `<td class="${x.c ? 'c' : ''}">${esc(x.v)}</td>`).join('')}</tr>`;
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
      : `<div class="date">${esc(p.place ? `${p.place}, ` : '')}${esc(formatLongDate(p.date))}</div>
    <div class="signs">${signers
      .map(
        (s) => `<div class="sign">${esc(s.title)}<div class="space"></div>${
          s.name ? `<b class="u">${esc(s.name)}</b>` : '<b>..............................</b>'
        }</div>`
      )
      .join('')}</div>`;
  const draft = !p.isFinalized
    ? '<div class="draft">DRAF · babak ini belum disahkan; peringkat dapat berubah</div>'
    : '';
  const printedAt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' }).format(new Date());

  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${esc(RESULTS_DOC_TITLES[p.kind])} · ${esc(
    p.branchName
  )} · ${esc(stageLabel)}</title>
<style>
@page{size:A4 portrait;margin:16mm 16mm 14mm}
*{box-sizing:border-box}
body{margin:0;font-family:'Times New Roman',Times,serif;color:#111;font-size:12.5pt}
.kop{display:flex;align-items:center;gap:16px;border-bottom:3px double #111;padding-bottom:10px}
.kop img{width:62px;height:62px;object-fit:contain}
.kop .t{flex:1;text-align:center}
.kop .org{font-size:12.5pt;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.kop .ev{font-size:15pt;font-weight:700}
.kop .sub{font-size:10.5pt}
.kop .pad{width:62px}
h1{text-align:center;font-size:14pt;margin:20px 0 4px;text-decoration:underline}
.what{text-align:center;font-size:11.5pt;margin-bottom:14px}
.para{line-height:1.6;text-align:justify;margin:10px 0}
table{width:100%;border-collapse:collapse;font-size:11pt;margin-top:6px}
th,td{border:1px solid #111;padding:5px 7px;vertical-align:top}
th{background:#f1f1f1}
td.c{text-align:center;white-space:nowrap}
tr{page-break-inside:avoid}
thead{display:table-header-group}
.date{text-align:right;margin-top:16px}
.signs{display:flex;justify-content:space-between;margin-top:12px;text-align:center;page-break-inside:avoid}
.sign{width:46%}
.space{height:70px}
.u{text-decoration:underline}
.draft{margin-top:10px;border:1px solid #b45309;color:#92400e;padding:6px 10px;font:600 9.5pt sans-serif;text-align:center}
.foot{margin-top:28px;border-top:1px solid #ddd;padding-top:6px;font:9pt sans-serif;color:#666}
.empty{padding:14px;text-align:center;border:1px dashed #999;font-style:italic}
</style></head><body>
<div class="kop">${logo ? `<img src="${esc(logo)}" alt="">` : '<div class="pad"></div>'}
<div class="t"><div class="org">${esc(t.name)}</div>${t.eventName ? `<div class="ev">${esc(t.eventName)}</div>` : ''}${
    sub ? `<div class="sub">${esc(sub)}</div>` : ''
  }</div><div class="pad"></div></div>
<h1>${esc(RESULTS_DOC_TITLES[p.kind])}</h1>
<div class="what">Cabang ${esc(p.branchName)} · ${esc(stageLabel)}</div>
${draft}
${intro}
${
  rows.length > 0
    ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`
    : `<div class="empty">${p.kind === 'juara' ? 'Belum ada juara pada babak ini.' : 'Belum ada peserta pada babak ini.'}</div>`
}
${closing}
${signBlock}
<div class="foot">Dicetak dari Manajemen MTQ · ${esc(printedAt)}</div>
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
