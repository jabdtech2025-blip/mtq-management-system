import React, { useState } from 'react';
import { safeTenantLogoUrl, SponsorLogo } from '../utils/tenantLogo';
import { DEFAULT_LIVE_SETTINGS, LIVE_SCALE_FACTOR, LIVE_STAR_PATTERN, LiveSettings, liveBackgroundStyle } from './liveSettings';

/** Logo aplikasi (buku + titik emas) — sama dengan LogoGlyph, disalin agar bundel /live tetap ringan. */
export const AppGlyph: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 48 48"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden
  >
    <path d="M24 15c-4-3-9-4-14-3.2v21.5c5-.8 10 .2 14 3.2" />
    <path d="M24 15c4-3 9-4 14-3.2v21.5c-5-.8-10 .2-14 3.2" />
    <path d="M24 15v21.5" />
    <circle cx="24" cy="8.4" r="2.3" fill="#E9A23B" stroke="none" />
  </svg>
);

/** Logo penyelenggara dalam kotak putih; tidak tampil bila kosong atau gagal dimuat. */
export const OrganizerLogo: React.FC<{ url?: string; compact: boolean }> = ({ url, compact }) => {
  const safe = safeTenantLogoUrl(url);
  const [broken, setBroken] = useState(false);
  if (!safe || broken) return null;
  return (
    <div
      className={`shrink-0 overflow-hidden bg-white flex items-center justify-center shadow-md shadow-black/20 ${
        compact ? 'w-9 h-9 rounded-md p-1' : 'w-11 h-11 sm:w-12 sm:h-12 lg:w-[calc(var(--live-scale,1)*clamp(44px,min(6.2vh,3.49vw),80px))] lg:h-[calc(var(--live-scale,1)*clamp(44px,min(6.2vh,3.49vw),80px))] rounded-lg p-1 lg:p-[0.6vh]'
      }`}
    >
      <img
        src={safe}
        alt=""
        className="block w-full h-full object-contain rounded-[4px]"
        onError={() => setBroken(true)}
        data-testid="live-organizer-logo"
      />
    </div>
  );
};

/** Satu logo pendukung (kotak putih seragam); hilang bila gambar gagal dimuat. */
const SponsorBadge: React.FC<{ logo: SponsorLogo; compact: boolean }> = ({ logo, compact }) => {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <div
      className={`shrink-0 overflow-hidden bg-white flex items-center justify-center shadow-md shadow-black/20 ${
        compact
          ? 'w-7 h-7 rounded p-0.5'
          : 'w-10 h-10 rounded-lg p-1 lg:w-[calc(var(--live-scale,1)*clamp(40px,min(6.2vh,3.49vw),76px))] lg:h-[calc(var(--live-scale,1)*clamp(40px,min(6.2vh,3.49vw),76px))] lg:p-[0.5vh]'
      }`}
      title={logo.name || undefined}
    >
      <img
        src={logo.url}
        alt={logo.name || 'Logo pendukung'}
        className="block w-full h-full object-contain"
        onError={() => setBroken(true)}
        data-testid="live-sponsor-logo"
      />
    </div>
  );
};

/**
 * Bingkai layar Live publik (preset "Kaca Bermotif"): latar hijau zamrud bermotif,
 * header kaca berisi logo + nama penyelenggara, area isi, deretan logo pendukung, dan atribusi aplikasi.
 * Dipakai halaman /live/<KODE> (layar penuh) dan pratinjau admin / Konten Situs (`compact`).
 *
 * `sponsorAlign`: 'info' = logo pendukung sejajar kolom identitas (maqra tampil, mushaf di kiri);
 * 'center' = di tengah (maqra tersembunyi).
 */
export const LiveFrame: React.FC<{
  organizerName?: string;
  organizerLogoUrl?: string;
  sponsorLogos?: SponsorLogo[];
  sponsorAlign?: 'info' | 'center';
  settings?: LiveSettings;
  compact?: boolean;
  /** Elemen tambahan di sisi kanan header (mis. pilihan sesi) */
  headerExtra?: React.ReactNode;
  /** false = tanpa baris nama penyelenggara di atas (layar pembuka) */
  showHeader?: boolean;
  /** Ganti pengaturan tampil logo pendukung (layar pembuka punya pilihannya sendiri) */
  showSponsors?: boolean;
  children: React.ReactNode;
}> = ({
  organizerName,
  organizerLogoUrl,
  sponsorLogos = [],
  sponsorAlign = 'center',
  settings = DEFAULT_LIVE_SETTINGS,
  compact = false,
  headerExtra,
  showHeader = true,
  showSponsors,
  children
}) => {
  const sponsors = (showSponsors ?? settings.show.sponsors) ? sponsorLogos.slice(0, 6) : [];
  const preset = settings.style !== 'klasik';
  const bg = preset ? { background: 'var(--lp-bg)', pattern: false } : liveBackgroundStyle(settings.background);
  const attribution = settings.attribution;
  const scale = LIVE_SCALE_FACTOR[settings.scale] ?? 1;
  const HeadingTag = compact ? 'p' : 'h1';
  return (
    <div
      className={`relative flex flex-col text-white font-sans overflow-hidden ${preset ? 'lp' : ''} ${
        compact ? (preset ? 'rounded-xl aspect-video [container-type:inline-size]' : 'rounded-xl shadow-lg') : 'min-h-screen lg:h-screen'
      }`}
      style={{
        background: bg.background,
        ['--live-scale' as string]: String(scale)
      } as React.CSSProperties}
      data-testid="live-frame"
      data-live-scale={settings.scale}
      data-live-background={settings.background.preset}
      data-live-style={settings.style}
    >
      {bg.pattern && (
        <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: LIVE_STAR_PATTERN }} aria-hidden />
      )}

      {!showHeader && headerExtra && (
        <div className={`relative z-10 flex justify-start ${compact ? 'px-4 pt-2.5' : 'px-4 pt-3 sm:px-6 lg:px-[2.5vw] lg:pt-[1.6vh]'}`}>
          {headerExtra}
        </div>
      )}

      {showHeader && (
      <header
        className={`relative flex items-center ${preset ? (compact ? 'lp-kepala !px-[5cqw]' : 'lp-kepala lg:!px-[5vw] lg:!py-[2vh]') : 'bg-white/[0.08] border-b border-emerald-200/35 backdrop-blur'} ${
          compact ? 'gap-2.5 px-4 py-2.5' : 'flex-wrap sm:flex-nowrap gap-x-3 gap-y-2 sm:gap-4 px-4 py-2.5 sm:px-6 lg:px-[2.5vw] lg:py-[1.3vh] lg:gap-[1.2vw]'
        }`}
      >
        <OrganizerLogo key={organizerLogoUrl || 'none'} url={organizerLogoUrl} compact={compact} />
        <HeadingTag
          className={`min-w-0 ${preset ? 'font-medium' : 'font-extrabold'} tracking-tight leading-tight ${
            preset ? (compact ? 'text-[1.5cqw]' : 'text-base lg:text-[calc(var(--live-scale,1)*clamp(16px,min(2.6vh,1.46vw),40px))]') : compact ? 'text-sm' : 'text-lg sm:text-2xl lg:text-[calc(var(--live-scale,1)*clamp(22px,min(3.6vh,2.02vw),52px))]'
          }`}
          data-testid="live-organizer"
        >
          {organizerName || 'Live Musabaqah'}
        </HeadingTag>
        {headerExtra && (
          <div className={compact ? 'ml-auto pl-2 shrink-0' : 'basis-full min-w-0 sm:basis-auto sm:ml-auto sm:pl-2 sm:shrink-0'}>{headerExtra}</div>
        )}
      </header>
      )}

      <div className="relative flex-1 min-h-0 flex flex-col">{children}</div>

      {preset && (sponsors.length > 0 || attribution.show) && (
        <footer
          className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-2 lp-garis border-t"
          style={compact ? { margin: '0 5cqw', padding: '1.2cqw 0 1.8cqw', fontSize: '1.05cqw' } : { margin: '0 5vw', padding: '2vh 0 2.6vh', fontSize: 'calc(var(--live-scale,1)*clamp(12px,min(1.9vh,1.05vw),28px))' }}
          data-testid="live-footer"
        >
          <div className="flex items-center gap-[0.8em]" data-testid="live-sponsors">
            {sponsors.length > 0 && <span className="lp-redup">{settings.labels.sponsors}</span>}
            {sponsors.map((logo, i) => (
              <img key={`${i}-${logo.url.slice(0, 40)}`} src={logo.url} alt={logo.name || 'Logo pendukung'} className="h-[2.6em] w-[2.6em] rounded-[0.4em] bg-white object-contain p-[0.2em]" data-testid="live-sponsor-logo" />
            ))}
          </div>
          {attribution.show && (
            <span className="lp-redup" data-testid="live-attribution">
              {[attribution.prefix, attribution.name].filter(Boolean).join(' ')}
            </span>
          )}
        </footer>
      )}

      {!preset && (sponsors.length > 0 || attribution.show) && (
        <footer
          className={`relative ${
            compact
              ? 'flex items-end justify-between gap-3 px-4 pb-2.5'
              : 'flex flex-col items-center gap-3 px-4 pb-4 lg:block lg:absolute lg:left-[2.5vw] lg:right-[2.5vw] lg:bottom-[1.8vh] lg:p-0'
          }`}
          data-testid="live-footer"
        >
          {sponsors.length > 0 && (
            <div
              className={
                compact
                  ? 'min-w-0'
                  : `flex flex-col items-center ${
                      sponsorAlign === 'info' ? 'lg:items-start lg:pl-[calc(44%+3.2vw)]' : 'lg:w-full'
                    }`
              }
              data-testid="live-sponsors"
            >
              <span
                className={`font-mono font-bold uppercase text-emerald-300 ${
                  compact ? 'block text-[10px] tracking-[2px] mb-0.5' : 'block text-[10px] tracking-[3px] mb-1.5 lg:text-[calc(var(--live-scale,1)*clamp(10px,min(1.2vh,0.68vw),16px))]'
                }`}
              >
                {settings.labels.sponsors}
              </span>
              <div
                className={`flex flex-wrap ${
                  compact ? 'gap-1' : `gap-2 justify-center lg:gap-[0.7vw] ${sponsorAlign === 'info' ? 'lg:justify-start' : ''}`
                }`}
              >
                {sponsors.map((logo, i) => (
                  <SponsorBadge key={`${i}-${logo.url.slice(0, 40)}`} logo={logo} compact={compact} />
                ))}
              </div>
            </div>
          )}
          {attribution.show && (
            <div
              className={`flex items-center gap-2 font-semibold text-emerald-100/75 ${
                compact
                  ? 'ml-auto text-[10px]'
                  : 'text-xs lg:absolute lg:right-0 lg:bottom-[0.6vh] lg:text-[calc(var(--live-scale,1)*clamp(11px,min(1.4vh,0.79vw),18px))]'
              }`}
              data-testid="live-attribution"
            >
              {attribution.prefix && <span>{attribution.prefix}</span>}
              <span
                className={`inline-flex items-center justify-center rounded-[22%] bg-emerald-800 border border-emerald-200/35 ${
                  compact ? 'w-4 h-4' : 'w-6 h-6'
                }`}
                data-testid="live-attribution-tile"
              >
                <AppGlyph className={compact ? 'w-3 h-3' : 'w-4 h-4'} />
              </span>
              <b className="font-extrabold text-white">{attribution.name}</b>
            </div>
          )}
        </footer>
      )}
    </div>
  );
};

export default LiveFrame;
