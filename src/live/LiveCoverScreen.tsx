import React, { useEffect, useState } from 'react';
import { safeTenantLogoUrl } from '../utils/tenantLogo';
import { formatLiveClock } from '../services/liveScoring';
import { AppGlyph } from './LiveFrame';
import { DEFAULT_LIVE_SETTINGS, LiveSettings } from './liveSettings';

export interface LiveCoverInfo {
  eventName?: string;
  organizerName?: string;
  region?: string;
  edition?: string;
  period?: string;
  logoUrl?: string;
  /** Cabang & babak sesi ini */
  branchName?: string;
  stageName?: string;
  /** Pesan panitia (mis. istirahat); menggantikan keterangan "Segera dimulai" */
  message?: string | null;
}

const withPrefix = (prefix: string, value: string) =>
  value.toLowerCase().startsWith(prefix.toLowerCase()) ? value : `${prefix} ${value}`;

/** Jam di pojok layar pembuka, diperbarui tiap 15 detik. */
const Clock: React.FC<{ className: string }> = ({ className }) => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className={className} data-testid="live-cover-clock">
      {formatLiveClock(now)}
    </div>
  );
};

/** Logo besar penyelenggara; tanpa logo (atau gagal dimuat) memakai lambang buku. */
const BigLogo: React.FC<{ url?: string; compact: boolean }> = ({ url, compact }) => {
  const safe = safeTenantLogoUrl(url);
  const [broken, setBroken] = useState(false);
  const box = compact
    ? 'w-14 h-14 rounded-xl p-1.5'
    : 'w-24 h-24 sm:w-28 sm:h-28 rounded-[22%] p-2 lg:w-[calc(var(--live-scale,1)*clamp(96px,min(16vh,9vw),220px))] lg:h-[calc(var(--live-scale,1)*clamp(96px,min(16vh,9vw),220px))] lg:p-[1.4vh]';
  return (
    <div className={`shrink-0 bg-white flex items-center justify-center shadow-xl shadow-black/25 overflow-hidden ${box}`} data-testid="live-cover-logo">
      {safe && !broken ? (
        <img src={safe} alt="" className="block w-full h-full object-contain" onError={() => setBroken(true)} />
      ) : (
        <AppGlyph className="w-[80%] h-[80%] text-emerald-800" />
      )}
    </div>
  );
};

/**
 * Layar pembuka Live: tampil saat sesi baru dimulai dan saat panitia mengalihkan layar
 * (mis. istirahat). Berisi logo, nama acara, penyelenggara/wilayah/periode, cabang & babak,
 * dan pesan panitia. Dibungkus LiveFrame (showHeader=false). Tidak ada data peserta.
 */
export const LiveCoverScreen: React.FC<{
  info: LiveCoverInfo;
  settings?: LiveSettings;
  compact?: boolean;
  /** Sisakan ruang di bawah untuk deretan logo pendukung (layar lebar) */
  reserveFooter?: boolean;
}> = ({ info, settings = DEFAULT_LIVE_SETTINGS, compact = false, reserveFooter = false }) => {
  const c = settings.cover;
  const details = [info.organizerName, info.region, info.edition, info.period]
    .map((v) => (v || '').trim())
    .filter(Boolean)
    .join(' · ');
  const message = info.message?.trim();
  const fs = compact
    ? {
        clock: 'text-[11px]',
        greeting: 'text-[9px] tracking-[3px] mt-3',
        event: 'text-xl mt-1',
        details: 'text-[11px] mt-1.5',
        ornament: 'my-3 w-14',
        pill: 'text-xs px-3 py-1.5 gap-2',
        badge: 'text-[10px] px-2 py-0.5',
        message: 'text-sm px-4 py-2 rounded-lg'
      }
    : {
        clock: 'text-base lg:text-[calc(var(--live-scale,1)*clamp(16px,min(2.4vh,1.35vw),34px))]',
        greeting:
          'text-xs sm:text-sm tracking-[0.3em] mt-6 lg:mt-[3.2vh] lg:text-[calc(var(--live-scale,1)*clamp(12px,min(1.9vh,1.07vw),26px))]',
        event:
          'text-3xl sm:text-4xl mt-2 lg:mt-[1.2vh] lg:text-[calc(var(--live-scale,1)*clamp(32px,min(6.4vh,3.6vw),96px))]',
        details:
          'text-base sm:text-lg mt-3 lg:mt-[1.6vh] lg:text-[calc(var(--live-scale,1)*clamp(15px,min(2.4vh,1.35vw),34px))]',
        ornament: 'my-6 w-24 lg:my-[3.2vh] lg:w-[min(12vw,22vh)]',
        pill:
          'text-base sm:text-lg px-5 py-2.5 gap-3 lg:px-[1.6vw] lg:py-[1.3vh] lg:text-[calc(var(--live-scale,1)*clamp(16px,min(2.5vh,1.41vw),36px))]',
        badge:
          'text-xs sm:text-sm px-3 py-1 lg:text-[calc(var(--live-scale,1)*clamp(12px,min(1.8vh,1.01vw),24px))]',
        message:
          'text-xl sm:text-2xl px-6 py-3 rounded-2xl lg:px-[2.2vw] lg:py-[1.8vh] lg:text-[calc(var(--live-scale,1)*clamp(20px,min(3.6vh,2.03vw),52px))]'
      };
  const ContainerTag = compact ? 'div' : 'main';

  return (
    <ContainerTag
      className={`relative flex-1 min-h-0 flex flex-col ${compact ? 'px-4 pt-2 pb-3' : 'px-4 py-6 sm:px-6 lg:px-[2.5vw] lg:pt-[2vh]'} ${
        reserveFooter && !compact ? 'lg:pb-[calc(var(--live-scale,1)*12vh)]' : ''
      }`}
      data-testid="live-cover"
    >
      {c.show.clock && (
        <Clock
          className={`self-end font-bold tabular-nums text-white/85 ${fs.clock} ${compact ? '' : 'lg:absolute lg:right-[2.5vw] lg:top-[2vh]'}`}
        />
      )}
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        {c.show.logo && <BigLogo url={info.logoUrl} compact={compact} />}
        {c.greeting && (
          <div className={`font-bold uppercase text-emerald-300 ${fs.greeting}`} data-testid="live-cover-greeting">
            {c.greeting}
          </div>
        )}
        {c.show.eventName && (info.eventName || info.organizerName) && (
          <div
            className={`font-extrabold tracking-tight leading-[1.12] [text-wrap:balance] max-w-[min(1100px,90%)] ${fs.event}`}
            data-testid="live-cover-event"
          >
            {info.eventName || info.organizerName}
          </div>
        )}
        {c.show.details && details && (
          <div className={`text-white/85 ${fs.details}`} data-testid="live-cover-details">
            {details}
          </div>
        )}
        <div className={`flex items-center gap-2 ${fs.ornament}`} aria-hidden>
          <span className="flex-1 h-px bg-gradient-to-r from-transparent to-[#E9A23B]" />
          <span className="w-2 h-2 rotate-45 bg-[#E9A23B]" />
          <span className="flex-1 h-px bg-gradient-to-l from-transparent to-[#E9A23B]" />
        </div>
        {message ? (
          <div
            className={`font-bold bg-white/10 border border-white/20 max-w-[min(900px,92%)] [text-wrap:balance] ${fs.message}`}
            data-testid="live-cover-message"
          >
            {message}
          </div>
        ) : (
          c.show.session &&
          info.branchName && (
            <div
              className={`inline-flex flex-wrap items-center justify-center rounded-full font-bold bg-white/10 border border-emerald-200/30 ${fs.pill}`}
              data-testid="live-cover-session"
            >
              <span>
                {info.branchName}
                {info.stageName && (
                  <>
                    {' · '}
                    <span className="text-emerald-300">{withPrefix('Babak', info.stageName)}</span>
                  </>
                )}
              </span>
              <span className={`rounded-full bg-[#E9A23B] text-[#1f1300] ${fs.badge}`}>Segera dimulai</span>
            </div>
          )
        )}
      </div>
    </ContainerTag>
  );
};

export default LiveCoverScreen;
