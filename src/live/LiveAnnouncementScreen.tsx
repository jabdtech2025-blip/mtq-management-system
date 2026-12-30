import React from 'react';
import type { LiveAnnouncement, LiveAnnouncementWinner } from '../services/liveScoring';

const withPrefix = (prefix: string, value: string) =>
  value.toLowerCase().startsWith(prefix.toLowerCase()) ? value : `${prefix} ${value}`;

const fmt = (v: number | null | undefined) => (typeof v === 'number' ? v.toFixed(2).replace('.', ',') : '');

/**
 * Layar pengumuman juara: podium juara 1–3 (juara 4 dan seterusnya berjajar di bawah).
 * Juara dibuka dari peringkat terakhir; yang belum dibuka tampil sebagai podium kosong.
 * Dibungkus LiveFrame (showHeader=false).
 */
export const LiveAnnouncementScreen: React.FC<{
  announcement: LiveAnnouncement;
  branchName: string;
  stageName: string;
  eventName?: string;
  compact?: boolean;
  reserveFooter?: boolean;
}> = ({ announcement, branchName, stageName, eventName, compact = false, reserveFooter = false }) => {
  const byRank = (r: number) => announcement.winners.filter((w) => w.rank === r);
  const podiumRanks = [2, 1, 3].filter((r) => byRank(r).length > 0 || r <= Math.min(3, announcement.total));
  const rest = announcement.winners.filter((w) => w.rank > 3);
  const sub = [withPrefix('Babak', stageName), eventName].filter(Boolean).join(' · ');

  const z = compact
    ? {
        pad: 'px-4 pt-3 pb-2',
        kicker: 'text-[9px] tracking-[3px]',
        title: 'text-lg mt-0.5',
        sub: 'text-[10px] mt-0.5',
        gap: 'gap-2 px-3',
        name1: 'text-sm',
        name: 'text-xs',
        origin: 'text-[9px]',
        score1: 'text-sm',
        score: 'text-xs',
        h: { 1: 'h-[58px]', 2: 'h-[44px]', 3: 'h-[34px]' } as Record<number, string>,
        label1: 'text-[11px]',
        label: 'text-[10px]',
        rest: 'text-[10px] gap-x-3'
      }
    : {
        pad: 'px-4 pt-6 sm:px-8 lg:pt-[4.5vh] [@media(max-height:500px)]:pt-3',
        kicker: 'text-xs sm:text-sm tracking-[0.3em] lg:text-[calc(var(--live-scale,1)*clamp(12px,min(1.9vh,1.07vw),26px))]',
        title: 'text-3xl sm:text-4xl mt-2 [@media(max-height:500px)]:text-2xl [@media(max-height:500px)]:mt-0.5 lg:text-[calc(var(--live-scale,1)*clamp(30px,min(5.2vh,2.9vw),80px))]',
        sub: 'text-base mt-1.5 [@media(max-height:500px)]:text-sm [@media(max-height:500px)]:mt-0.5 lg:text-[calc(var(--live-scale,1)*clamp(14px,min(2.2vh,1.25vw),32px))]',
        gap: 'gap-3 sm:gap-5 px-3 sm:px-10 [@media(max-height:500px)]:mt-3 lg:gap-[1.6vw] lg:px-[7.5vw]',
        name1: 'text-2xl sm:text-3xl [@media(max-height:500px)]:text-xl lg:text-[calc(var(--live-scale,1)*clamp(26px,min(4.9vh,2.8vw),76px))]',
        name: 'text-xl sm:text-2xl [@media(max-height:500px)]:text-base lg:text-[calc(var(--live-scale,1)*clamp(20px,min(3.7vh,2.1vw),58px))]',
        origin: 'text-sm sm:text-base [@media(max-height:500px)]:text-xs lg:text-[calc(var(--live-scale,1)*clamp(13px,min(2vh,1.12vw),30px))]',
        score1: 'text-2xl [@media(max-height:500px)]:text-lg lg:text-[calc(var(--live-scale,1)*clamp(22px,min(3.7vh,2.1vw),56px))]',
        score: 'text-xl [@media(max-height:500px)]:text-base lg:text-[calc(var(--live-scale,1)*clamp(18px,min(3vh,1.7vw),46px))]',
        h: {
          1: 'h-40 [@media(max-height:500px)]:h-16 lg:h-[calc(var(--live-scale,1)*min(30vh,19vw))]',
          2: 'h-32 [@media(max-height:500px)]:h-12 lg:h-[calc(var(--live-scale,1)*min(23vh,14.5vw))]',
          3: 'h-24 [@media(max-height:500px)]:h-10 lg:h-[calc(var(--live-scale,1)*min(18vh,11.5vw))]'
        } as Record<number, string>,
        label1: 'text-lg sm:text-xl [@media(max-height:500px)]:text-base lg:text-[calc(var(--live-scale,1)*clamp(18px,min(3.4vh,1.9vw),50px))]',
        label: 'text-base sm:text-lg [@media(max-height:500px)]:text-sm lg:text-[calc(var(--live-scale,1)*clamp(15px,min(2.8vh,1.55vw),40px))]',
        rest: 'text-base gap-x-6 lg:text-[calc(var(--live-scale,1)*clamp(14px,min(2.2vh,1.25vw),32px))]'
      };

  const Info: React.FC<{ w: LiveAnnouncementWinner; big: boolean }> = ({ w, big }) => (
    <div className="text-center" data-testid={`live-winner-${w.rank}`}>
      <div className={`font-extrabold leading-[1.12] [text-wrap:balance] ${big ? z.name1 : z.name}`}>{w.name}</div>
      {announcement.showOrigin && w.origin && <div className={`text-white/80 mt-1 ${z.origin}`}>{w.origin}</div>}
      {announcement.showScore && typeof w.score === 'number' && (
        <div className={`font-extrabold text-[#E9A23B] tabular-nums mt-1 ${big ? z.score1 : z.score}`} data-testid="live-winner-score">
          {fmt(w.score)}
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`relative flex-1 min-h-0 flex flex-col ${z.pad} ${
        compact ? 'pb-6' : reserveFooter ? 'pb-14 [@media(max-height:500px)]:pb-11 lg:pb-[calc(var(--live-scale,1)*12vh)]' : 'pb-12 lg:pb-[7vh]'
      }`}
      data-testid="live-announcement"
    >
      <div className="text-center">
        <div className={`font-bold uppercase text-emerald-300 ${z.kicker}`}>Pengumuman Juara</div>
        <div className={`font-extrabold tracking-tight ${z.title}`}>{branchName}</div>
        {sub && <div className={`text-white/80 ${z.sub}`}>{sub}</div>}
      </div>
      <div className={`flex-1 min-h-0 flex items-end ${z.gap}`}>
        {podiumRanks.map((rank) => {
          const list = byRank(rank);
          const big = rank === 1;
          const open = list.length > 0 && list.every((w) => w.revealed);
          return (
            <div key={rank} className={`${big ? 'flex-[1.15]' : 'flex-1'} min-w-0 flex flex-col items-center justify-end gap-3`}>
              <div className={`w-full flex flex-col gap-2 ${open ? '' : 'invisible'}`}>
                {list.map((w, i) => (w.revealed ? <Info key={i} w={w} big={big} /> : null))}
              </div>
              <div
                className={`w-full ${z.h[rank]} rounded-t-[14px] border border-b-0 flex justify-center pt-[6%] ${
                  open
                    ? big
                      ? 'bg-gradient-to-b from-[#E9A23B] to-[#c07f1f] border-[#f5c77e]/60 text-[#1f1300]'
                      : 'bg-white/[0.14] border-white/20'
                    : 'bg-white/[0.06] border-white/15'
                }`}
              >
                <span className={`font-extrabold tracking-[0.12em] ${big ? z.label1 : z.label}`}>JUARA {rank}</span>
              </div>
            </div>
          );
        })}
      </div>
      {rest.length > 0 && (
        <div className={`flex flex-wrap justify-center gap-y-1 py-2 border-t border-white/15 ${z.rest}`} data-testid="live-winners-rest">
          {rest.map((w, i) => (
            <span key={i} className={w.revealed ? '' : 'opacity-40'}>
              <b className="text-emerald-300">Juara {w.rank}</b> {w.revealed ? w.name : '…'}
              {w.revealed && announcement.showScore && typeof w.score === 'number' && (
                <span className="text-[#E9A23B] font-bold"> · {fmt(w.score)}</span>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export default LiveAnnouncementScreen;
