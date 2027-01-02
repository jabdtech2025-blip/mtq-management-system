import React from 'react';
import { LiveDisplay, formatLiveMaqra, liveMushafPages } from '../services/liveScoring';
import { MushafPanel } from './LiveDisplayCard';
import type { LiveSettings } from './liveSettings';

const withPrefix = (prefix: string, value: string) => (value.toLowerCase().startsWith(prefix.toLowerCase()) ? value : `${prefix} ${value}`);

/** Ukuran dirancang untuk layar 1920×1080, lalu mengikuti lebar & tinggi layar. */
const px = (n: number, compact: boolean, min = 13) =>
  compact ? `${(n / 19.2).toFixed(3)}cqw` : `calc(var(--live-scale,1)*clamp(${Math.max(min, Math.round(n * 0.4))}px,min(${(n / 19.2).toFixed(3)}vw,${(n / 10.8).toFixed(3)}vh),${n * 1.6}px))`;

/**
 * Isi layar Live untuk gaya sajian Gading, Panggung, dan Zamrud (warna diatur di index.css lewat data-live-style).
 * Datanya sama persis dengan gaya Klasik dan tetap tanpa nilai.
 */
export const LivePresetCard: React.FC<{ display: LiveDisplay; compact: boolean; showMushaf: boolean; settings: LiveSettings }> = ({
  display,
  compact,
  showMushaf,
  settings
}) => {
  const p = display.participant;
  const { show, labels: L, style } = settings;
  const z = (n: number, min?: number) => ({ fontSize: px(n, compact, min) });
  const gap = (n: number) => px(n, compact, 6);
  const pages = p?.maqra && showMushaf ? liveMushafPages([p.maqra], 4) : [];
  const withMushaf = pages.length > 0;
  const session = show.branch ? `${display.branchName} · ${withPrefix('Babak', display.stageName)}` : '';
  const [surah, halaman] = p?.maqra && show.maqra ? formatLiveMaqra(p.maqra).split(' · ') : ['', ''];
  const facts: Array<[string, string, string]> = !p
    ? []
    : ([
        show.father && p.fatherName ? [L.father, p.fatherName, 'live-father'] : null,
        show.age && p.age != null ? [L.age, `${p.age} tahun`, 'live-age'] : null,
        show.origin && p.origin ? ['Asal', p.origin, 'live-origin'] : null,
        surah ? [show.maqraLabel ? `${L.maqra}${p.maqraCount > 1 ? ` ${p.maqra!.index} dari ${p.maqraCount}` : ''}` : '', [surah, halaman].filter(Boolean).join(', '), 'live-maqra'] : null
      ].filter(Boolean) as Array<[string, string, string]>);
  const serif = style === 'gading' ? 'lp-serif' : '';
  const center = style === 'panggung' && !withMushaf;
  const Tag = compact ? 'div' : 'main';

  const name = p && show.name && (
    <div className={`font-semibold leading-[1.06] tracking-[-0.02em] [text-wrap:balance] break-words ${serif}`} style={z(withMushaf ? 76 : style === 'zamrud' ? 132 : 116, 30)} data-testid="live-name">
      {p.name ?? 'Nama disembunyikan'}
    </div>
  );
  const number = p && show.lottery && (
    <span className="tabular-nums" data-testid="live-lottery">{p.lotteryNumber}</span>
  );
  const factGrid = facts.length > 0 && (
    <dl
      className={withMushaf ? 'grid' : `grid ${compact ? '' : 'max-md:!grid-cols-1'}`}
      style={withMushaf ? { rowGap: 0 } : { gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))`, columnGap: gap(56), rowGap: gap(20) }}
    >
      {facts.map(([label, value, id]) => (
        <div key={id} className="lp-garis border-t" style={{ paddingTop: gap(20), paddingBottom: withMushaf ? gap(20) : 0 }} data-testid={id}>
          {label && <dt className="lp-redup" style={z(22)}>{label}</dt>}
          <dd className="m-0 font-medium leading-snug" style={{ ...z(32, 16), marginTop: gap(6) }}>{value}</dd>
        </div>
      ))}
    </dl>
  );

  let body: React.ReactNode;
  if (!p) {
    body = (
      <div className={`flex-1 flex flex-col justify-center ${center ? 'items-center text-center' : ''}`}>
        {session && <div className="lp-redup" style={z(28)}>{session}</div>}
        <div className={`font-medium ${serif}`} style={{ ...z(64, 26), marginTop: gap(16) }}>Menunggu peserta berikutnya</div>
      </div>
    );
  } else if (withMushaf) {
    body = (
      <div className={`flex-1 min-h-0 grid ${compact ? 'grid-cols-[42%_1fr]' : 'max-lg:gap-6 lg:grid-cols-[42%_minmax(0,1fr)]'}`} style={{ columnGap: gap(96) }}>
        <div className="min-h-0 max-lg:order-2"><MushafPanel pages={pages} compact={compact} /></div>
        <div className="flex flex-col justify-center" style={{ gap: gap(40) }} data-testid="live-info">
          <div>
            <div className="lp-aksen font-medium" style={z(30, 15)}>
              {number && <>{L.lottery} {number}</>}
            </div>
            <div style={{ marginTop: gap(12) }}>{name}</div>
            {session && <div className="lp-redup" style={{ ...z(28), marginTop: gap(16) }} data-testid="live-branch">{session}</div>}
          </div>
          {factGrid}
        </div>
      </div>
    );
  } else if (style === 'gading') {
    body = (
      <div className="flex-1 flex flex-col justify-center" style={{ gap: gap(72) }} data-testid="live-info">
        <div className={`grid items-center ${compact ? 'grid-cols-[auto_1fr]' : 'max-md:gap-4 md:grid-cols-[auto_minmax(0,1fr)]'}`} style={{ columnGap: gap(80) }}>
          {number && (
            <div className="lp-garis md:border-r" style={{ paddingRight: gap(80) }}>
              <div className="lp-redup" style={z(24)}>{L.lottery}</div>
              <div className={`lp-aksen leading-none ${serif}`} style={{ ...z(220, 64), marginTop: gap(8) }}>{number}</div>
            </div>
          )}
          <div>
            {session && <div className="lp-redup" style={{ ...z(30), marginBottom: gap(16) }} data-testid="live-branch">{session}</div>}
            {name}
          </div>
        </div>
        {factGrid}
      </div>
    );
  } else if (style === 'panggung') {
    body = (
      <div className="flex-1 flex flex-col items-center justify-center text-center" style={{ gap: gap(36) }} data-testid="live-info">
        {number && (
          <div className="lp-aksen lp-cincin rounded-full border flex items-center justify-center font-medium" style={{ ...z(64, 30), width: '2.6em', height: '2.6em' }}>{number}</div>
        )}
        {name}
        <div className="lp-redup" style={z(34, 16)}>
          {[
            show.father && p.fatherName ? `${L.father} ${p.fatherName}` : '',
            show.age && p.age != null ? `${p.age} tahun` : '',
            show.origin ? p.origin : ''
          ].filter(Boolean).join('  ·  ')}
        </div>
        {(session || surah) && (
          <div className="lp-garis border-t" style={{ paddingTop: gap(36), marginTop: gap(12), minWidth: '34%' }}>
            {session && <div style={z(30, 15)} data-testid="live-branch">{session}</div>}
            {surah && <div className="lp-aksen font-medium" style={{ ...z(38, 18), marginTop: gap(12) }} data-testid="live-maqra">{[surah, halaman].filter(Boolean).join(', ')}</div>}
          </div>
        )}
      </div>
    );
  } else {
    body = (
      <div className="flex-1 flex flex-col justify-between" style={{ gap: gap(48) }} data-testid="live-info">
        {session ? <div className="lp-redup" style={{ ...z(32, 15), paddingTop: gap(24) }} data-testid="live-branch">{session}</div> : <span />}
        <div>
          {number && <div className="lp-aksen font-medium" style={{ ...z(44, 18), marginBottom: gap(20) }}>{L.lottery} {number}</div>}
          {name}
        </div>
        {factGrid || <span />}
      </div>
    );
  }
  return (
    <Tag className="flex-1 min-h-0 flex flex-col" style={{ padding: `${gap(48)} ${gap(96)}` }} data-testid="live-display-card">
      {body}
    </Tag>
  );
};
