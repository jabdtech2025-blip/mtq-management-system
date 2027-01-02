import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Play,
  Square
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { supabaseDataService } from '../../services/supabaseDataService';
import {
  LiveDisplay,
  LiveEntry,
  LiveSessionRow,
  LIVE_COVER_MESSAGE_MAX,
  buildLiveDisplay,
  buildLocalAnnouncement,
  formatLiveMaqra,
  liveScoringPath,
  orderLiveEntries,
  orderLiveMaqras,
  stepLiveEntry,
  fetchLiveSettings,
  getCachedLiveSettings
} from '../../services/liveScoring';
import { LiveSettings } from '../../live/liveSettings';
import { LiveDisplayCard } from '../../live/LiveDisplayCard';
import { LiveFrame } from '../../live/LiveFrame';
import { LiveCoverScreen } from '../../live/LiveCoverScreen';
import { LiveAnnouncementScreen } from '../../live/LiveAnnouncementScreen';
import { ageFromBirthDate } from '../../utils/birthDate';
import { isValidUuid, toDeterministicUuid } from '../../utils/uuid';
import { Badge, Button, Card, ConfirmDialog, PageHeader, Select } from '../ui';
import { ui } from '../ui/formStyles';

type ControlAction = 'start' | 'stop' | 'set' | 'next' | 'prev' | 'show_maqra' | 'hide_maqra' | 'cover' | 'participant';

type LocalSession = {
  isActive: boolean;
  currentId: string | null;
  shownMaqraIndex: number | null;
  cover: boolean;
  coverMessage: string | null;
  announce: boolean;
  revealedRanks: number[];
  showScore: boolean;
  showOrigin: boolean;
};
const EMPTY_LOCAL: LocalSession = {
  isActive: false,
  currentId: null,
  shownMaqraIndex: null,
  cover: false,
  coverMessage: null,
  announce: false,
  revealedRanks: [],
  showScore: false,
  showOrigin: true
};
type AnnounceAction = 'show' | 'reveal' | 'hide' | 'options';
const withBabak = (name: string) => (name.toLowerCase().startsWith('babak') ? name : `babak ${name}`);

const sameId = (a?: string, b?: string) =>
  Boolean(a && b) && (a === b || toDeterministicUuid(a!) === toDeterministicUuid(b!));

/**
 * SESI LIVE SCORING (admin penyelenggara)
 * Mengatur peserta yang tampil di layar publik /live/<KODE>. Tidak ada nilai yang ditampilkan.
 */
export const LiveScoringControlView: React.FC = () => {
  const {
    currentTenant,
    currentUser,
    stages,
    stageParticipations,
    participants,
    getParticipantStageQuestions,
    isOfflineDemoSimulation
  } = useMtq();
  // Pengaturan layar Live dari Konten Situs (Superadmin), agar pratinjau sama dengan layar publik
  const [liveSettings, setLiveSettings] = useState<LiveSettings>(() => getCachedLiveSettings());
  useEffect(() => {
    let cancelled = false;
    void fetchLiveSettings().then((next) => {
      if (!cancelled) setLiveSettings(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const isLive = supabaseDataService.isLive() && !isOfflineDemoSimulation;
  const canControl = currentUser.role === 'admin' || currentUser.role === 'superadmin';

  const tenantStages = useMemo(
    () =>
      stages
        .filter((s) => s.tenantId === currentTenant.id)
        .slice()
        .sort((a, b) => (a.branchName || '').localeCompare(b.branchName || '', 'id') || a.order - b.order),
    [stages, currentTenant.id]
  );

  const [selectedStageId, setSelectedStageId] = useState<string>('');
  useEffect(() => {
    if (selectedStageId && tenantStages.some((s) => s.id === selectedStageId)) return;
    const preferred = tenantStages.find((s) => s.status === 'Aktif' && !s.isFinalized) || tenantStages[0];
    setSelectedStageId(preferred?.id || '');
  }, [tenantStages, selectedStageId]);
  const stage = tenantStages.find((s) => s.id === selectedStageId);

  // Peserta babak terpilih (tanpa yang Ditolak), urut nomor undian seperti server
  const entries = useMemo<LiveEntry[]>(() => {
    if (!stage) return [];
    const list: LiveEntry[] = [];
    stageParticipations
      .filter((sp) => sp.tenantId === currentTenant.id && (sp.stageId ? sameId(sp.stageId, stage.id) : sp.stageName === stage.name))
      .forEach((sp) => {
        const p = participants.find((x) => x.id === sp.participantId && x.tenantId === currentTenant.id);
        if (!p || p.verificationStatus === 'Ditolak') return;
        if (!sp.stageId && stage.branchName && stage.branchName !== 'Semua Cabang' && p.branchName !== stage.branchName) return;
        // Urutan Maqra 1, 2, ... sama dengan server
        const maqras = orderLiveMaqras(
          getParticipantStageQuestions(p.id, stage.name).map((q) => ({
            surahName: q.surahName || q.title,
            surahNumber: q.surahNumber,
            startAyah: q.startAyah,
            endAyah: q.endAyah,
            pageStart: q.pageStart ?? q.pageNumber,
            pageEnd: q.pageEnd ?? q.pageStart ?? q.pageNumber,
            assignedAt: q.assignedAt
          }))
        );
        list.push({
          id: sp.id,
          lotteryNumber: sp.lotteryNumber?.trim() || '-',
          name: p.name,
          fatherName: p.fatherName,
          age: ageFromBirthDate(p.birthDate),
          origin: p.kafilahName || '-',
          maqras
        });
      });
    return orderLiveEntries(list);
  }, [stage, stageParticipations, participants, currentTenant.id, getParticipantStageQuestions]);

  /* ------------------------------ Status sesi ------------------------------ */
  const [serverSessions, setServerSessions] = useState<LiveSessionRow[]>([]);
  const [localSessions, setLocalSessions] = useState<Record<string, LocalSession>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadSessions = useCallback(async () => {
    // Penyelenggara belum termuat (ID belum berupa UUID database): tunggu, jangan tampilkan galat.
    if (!isLive || !isValidUuid(currentTenant.id)) return;
    const res = await supabaseDataService.fetchLiveSessions(currentTenant.id);
    if (res.success) {
      setServerSessions(res.sessions);
      // Galat muat sebelumnya sudah tidak berlaku setelah muat berhasil
      setMessage((prev) => (prev?.type === 'error' ? null : prev));
    } else setMessage({ type: 'error', text: res.message || 'Gagal memuat sesi live.' });
  }, [isLive, currentTenant.id]);

  useEffect(() => {
    void loadSessions();
    const onFocus = () => void loadSessions();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadSessions]);

  const serverSession = stage ? serverSessions.find((s) => sameId(s.stageId, stage.id)) : undefined;
  const localSession = stage ? localSessions[stage.id] : undefined;
  const isActive = isLive ? Boolean(serverSession?.isActive) : Boolean(localSession?.isActive);
  const isAnnounce = isLive ? Boolean(serverSession?.announce) : Boolean(localSession?.announce);
  const showCover = !isAnnounce && (isLive ? Boolean(serverSession?.showCover) : Boolean(localSession?.cover));

  // Juara babak ini (hanya ada setelah babak final disahkan)
  const winners = useMemo(() => {
    if (!stage?.isFinalized) return [];
    return stageParticipations
      .filter((sp) => sp.tenantId === currentTenant.id && sameId(sp.stageId, stage.id) && sp.championRank)
      .map((sp) => {
        const p = participants.find((x) => x.id === sp.participantId);
        return {
          rank: sp.championRank as number,
          name: p?.name || '-',
          origin: p?.kafilahName || null,
          score: typeof sp.finalScore === 'number' ? sp.finalScore : null
        };
      })
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'id'));
  }, [stage, stageParticipations, participants, currentTenant.id]);
  const coverMessage = (isLive ? serverSession?.coverMessage : localSession?.coverMessage) || '';
  const currentId = isLive ? serverSession?.currentStageParticipationId || null : localSession?.currentId || null;
  const shownMaqraIndex = isLive ? serverSession?.shownMaqraIndex ?? null : localSession?.shownMaqraIndex ?? null;
  const activeCount = isLive
    ? serverSessions.filter((s) => s.isActive).length
    : Object.values(localSessions).filter((s) => s.isActive).length;

  const display: LiveDisplay | null = useMemo(() => {
    if (!stage || !isActive) return null;
    if (isLive) return serverSession?.display || null;
    return buildLiveDisplay({
      stageName: stage.name,
      branchName: stage.branchName || 'Semua Cabang',
      hideNames: false,
      entries,
      currentId,
      shownMaqraIndex,
      cover: showCover,
      coverMessage,
      announcement: localSession?.announce
        ? buildLocalAnnouncement(winners, localSession.revealedRanks, localSession.showScore, localSession.showOrigin)
        : null
    });
  }, [stage, isActive, isLive, serverSession?.display, entries, currentId, shownMaqraIndex, showCover, coverMessage, localSession, winners]);
  const announcement = display?.announcement || null;

  // Isian pesan layar pembuka (dikirim saat Enter / keluar dari isian)
  const [messageDraft, setMessageDraft] = useState('');
  useEffect(() => setMessageDraft(coverMessage), [coverMessage, stage?.id]);

  const runAction = useCallback(
    async (
      action: ControlAction,
      opts: { stageParticipationId?: string | null; maqraIndex?: number; coverMessage?: string } = {}
    ) => {
      if (!stage || busy || !canControl) return;
      setMessage(null);
      if (!isLive) {
        // Mode Demo: hanya pratinjau di perangkat ini
        setLocalSessions((prev) => {
          const cur = prev[stage.id] || EMPTY_LOCAL;
          let nextId = cur.currentId && entries.some((e) => e.id === cur.currentId) ? cur.currentId : null;
          if (action === 'start') nextId = opts.stageParticipationId || nextId || entries[0]?.id || null;
          if (action === 'set') nextId = opts.stageParticipationId || nextId;
          if (action === 'next') nextId = stepLiveEntry(entries, nextId, 1);
          if (action === 'prev') nextId = stepLiveEntry(entries, nextId, -1);
          // Maqra tersembunyi lagi setiap kali peserta berganti atau sesi dimulai/berhenti
          let maqra = cur.shownMaqraIndex;
          if (action === 'start' || action === 'stop' || action === 'hide_maqra' || nextId !== cur.currentId) maqra = null;
          if (action === 'show_maqra') maqra = opts.maqraIndex ?? null;
          // Layar pembuka: tampil saat sesi dimulai; berpindah/menampilkan peserta kembali ke layar peserta
          let cover = cur.cover;
          let msg = cur.coverMessage;
          if (action === 'start') {
            cover = true;
            msg = null;
          } else if (action === 'stop') {
            cover = false;
            msg = null;
          } else if (action === 'cover') {
            cover = true;
            if (opts.coverMessage !== undefined) msg = opts.coverMessage.trim().slice(0, LIVE_COVER_MESSAGE_MAX) || null;
          } else if (action !== 'hide_maqra') {
            cover = false;
          }
          return {
            ...prev,
            [stage.id]: {
              ...cur,
              isActive: action === 'start' ? true : action === 'stop' ? false : cur.isActive,
              currentId: nextId,
              shownMaqraIndex: maqra,
              cover,
              coverMessage: msg,
              // Perintah tampilan lain menutup pengumuman juara
              announce: action === 'hide_maqra' ? cur.announce : false,
              revealedRanks: action === 'start' || action === 'stop' ? [] : cur.revealedRanks
            }
          };
        });
        return;
      }
      setBusy(true);
      const res = await supabaseDataService.liveSessionControl({
        stageId: toDeterministicUuid(stage.id),
        action,
        stageParticipationId: opts.stageParticipationId ? toDeterministicUuid(opts.stageParticipationId) : null,
        maqraIndex: opts.maqraIndex ?? null,
        coverMessage: opts.coverMessage
      });
      setBusy(false);
      if (!res.success || !res.session) {
        setMessage({ type: 'error', text: res.message || 'Perintah sesi live gagal.' });
        return;
      }
      const session = res.session;
      setServerSessions((prev) => [...prev.filter((s) => s.id !== session.id), session]);
      if (action === 'start') setMessage({ type: 'success', text: 'Sesi live dimulai. Layar publik menampilkan layar pembuka.' });
      if (action === 'stop') setMessage({ type: 'success', text: 'Sesi live dihentikan. Data peserta tidak lagi tampil di layar publik.' });
    },
    [stage, busy, canControl, isLive, entries]
  );

  /** Pengumuman juara: buka layar, buka juara berikutnya, buka semua, atau ubah pilihan tampil. */
  const runAnnounce = useCallback(
    async (action: AnnounceAction, opts: { showScore?: boolean; showOrigin?: boolean; rank?: number } = {}) => {
      if (!stage || busy || !canControl) return;
      setMessage(null);
      if (!isLive) {
        setLocalSessions((prev) => {
          const cur = prev[stage.id] || EMPTY_LOCAL;
          // Masuk mode pengumuman selalu tertutup; tampil/sembunyi per peringkat
          let revealedRanks = cur.announce ? cur.revealedRanks : [];
          if (action === 'reveal' && opts.rank !== undefined) {
            revealedRanks = Array.from(new Set([...revealedRanks, opts.rank])).sort((a, b) => a - b);
          } else if (action === 'hide' && opts.rank !== undefined) {
            revealedRanks = revealedRanks.filter((r) => r !== opts.rank);
          }
          return {
            ...prev,
            [stage.id]: {
              ...cur,
              announce: true,
              cover: false,
              shownMaqraIndex: null,
              revealedRanks,
              showScore: opts.showScore ?? cur.showScore,
              showOrigin: opts.showOrigin ?? cur.showOrigin
            }
          };
        });
        return;
      }
      setBusy(true);
      const res = await supabaseDataService.liveSessionAnnounce({
        stageId: toDeterministicUuid(stage.id),
        action,
        showScore: opts.showScore ?? null,
        showOrigin: opts.showOrigin ?? null,
        rank: opts.rank
      });
      setBusy(false);
      if (!res.success || !res.session) {
        setMessage({ type: 'error', text: res.message || 'Perintah pengumuman juara gagal.' });
        return;
      }
      const session = res.session;
      setServerSessions((prev) => [...prev.filter((s) => s.id !== session.id), session]);
    },
    [stage, busy, canControl, isLive, winners]
  );
  // Peringkat yang sedang tampil di layar publik
  const shownRanks = new Set(announcement ? announcement.winners.filter((w) => w.revealed).map((w) => w.rank) : []);
  // Daftar untuk panitia: juara terakhir di atas, Juara 1 paling bawah
  const winnerRows = winners.slice().sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name, 'id'));
  const [confirmRank, setConfirmRank] = useState<number | null>(null);
  const revealRank = (rank: number) => {
    if (rank === 1) setConfirmRank(1);
    else void runAnnounce('reveal', { rank });
  };

  // Pintasan keyboard operator: panah kanan/kiri (atau Page Down/Up) untuk peserta berikut/sebelumnya
  useEffect(() => {
    // Pintasan tidak aktif saat pengumuman juara, agar tidak keluar dari pengumuman tanpa sengaja
    if (!isActive || isAnnounce) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        void runAction('next');
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        void runAction('prev');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, isAnnounce, runAction]);

  const publicUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${liveScoringPath(currentTenant.code || '')}` : '';
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage({ type: 'error', text: `Salin manual alamat ini: ${publicUrl}` });
    }
  };

  const currentIndex = currentId ? entries.findIndex((e) => sameId(e.id, currentId)) : -1;
  const currentEntry = currentIndex >= 0 ? entries[currentIndex] : undefined;

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Live Publik"
        description="Atur peserta dan maqra yang tampil di layar publik tanpa menampilkan nilai."
        badge={activeCount > 0 ? <Badge variant="danger">{activeCount} sesi berjalan</Badge> : undefined}
      />

      {!isLive && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Mode Demo: pratinjau lokal saja. Layar publik memerlukan koneksi database aktif.
        </div>
      )}
      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-4 py-3 text-xs font-semibold ${
            message.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {message.text}
        </div>
      )}

      <Card noPadding className="p-4 sm:p-5 space-y-3">
        <div className="text-xs font-bold text-slate-700">Alamat layar publik</div>
        <div className="flex flex-col sm:flex-row gap-2">
          <code className="flex-1 min-w-0 truncate rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800" data-testid="live-public-url">
            {publicUrl}
          </code>
          <div className="grid grid-cols-2 sm:flex gap-2">
            <Button size="sm" variant="secondary" leftIcon={<Copy />} onClick={() => void copyLink()} className="max-sm:h-10 md:h-9">
              {copied ? 'Tersalin' : 'Salin tautan'}
            </Button>
            <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 h-10 md:h-9 sm:h-8 px-3 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Buka</span>
            </a>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Tautan proyektor publik untuk seluruh sesi aktif penyelenggara.
        </p>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-6 min-w-0">
          <Card noPadding className="p-4 sm:p-5 space-y-4">
            <Select
              label="Cabang & Babak"
              value={selectedStageId}
              onChange={(e) => setSelectedStageId(e.target.value)}
              data-testid="live-stage-select"
            >
              {tenantStages.map((s) => {
                const running = isLive
                  ? serverSessions.some((x) => x.isActive && sameId(x.stageId, s.id))
                  : Boolean(localSessions[s.id]?.isActive);
                return (
                  <option key={s.id} value={s.id}>
                    {(s.branchName || 'Semua Cabang') + ' · ' + s.name}
                    {running ? ' — LIVE' : ''}
                  </option>
                );
              })}
            </Select>

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 [&>button]:max-sm:w-full">
              {isActive ? (
                <Button variant="danger" leftIcon={<Square />} loading={busy} disabled={!canControl} onClick={() => void runAction('stop')} data-testid="live-stop">
                  Hentikan Sesi
                </Button>
              ) : (
                <Button
                  leftIcon={<Play />}
                  loading={busy}
                  disabled={!stage || entries.length === 0 || !canControl}
                  onClick={() => void runAction('start')}
                  data-testid="live-start"
                >
                  Mulai Sesi Live
                </Button>
              )}
            </div>
            {isActive && (
              <div className="space-y-3" data-testid="live-screen-mode">
                <div>
                  <div className="text-xs font-bold text-slate-700 mb-1.5">Yang tampil di layar</div>
                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50" role="radiogroup" aria-label="Yang tampil di layar">
                    {([
                      { id: 'cover', label: 'Layar Pembuka', active: showCover },
                      { id: 'participant', label: 'Peserta', active: !showCover && !isAnnounce },
                      { id: 'announce', label: 'Pengumuman Juara', active: isAnnounce }
                    ] as const).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={opt.active}
                        disabled={busy || !canControl || (opt.id === 'announce' && winners.length === 0)}
                        title={
                          opt.id === 'announce' && winners.length === 0
                            ? 'Tersedia setelah babak final disahkan'
                            : undefined
                        }
                        onClick={() => {
                          if (opt.active) return;
                          if (opt.id === 'announce') void runAnnounce('show');
                          else void runAction(opt.id);
                        }}
                        data-testid={`live-mode-${opt.id}`}
                        className={`px-3 py-1.5 rounded-md text-sm font-semibold cursor-pointer disabled:cursor-not-allowed ${
                          opt.active ? 'bg-white shadow-sm text-emerald-800' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {isAnnounce ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3" data-testid="live-announce-panel">
                    <div className="flex items-center justify-between gap-3">
                      <b className="text-sm text-slate-900">Juara {stage ? withBabak(stage.name) : ''}</b>
                      <span className="text-xs text-slate-500">Hanya Anda yang melihat daftar ini</span>
                    </div>
                    <div className="space-y-2" data-testid="live-announce-list">
                      {winnerRows.map((w, i) => {
                        const on = shownRanks.has(w.rank);
                        return (
                          <div
                            key={`${w.rank}-${i}`}
                            className={`rounded-lg border px-3 py-2.5 sm:flex sm:items-center sm:gap-3 ${
                              on ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'
                            }`}
                            data-testid={`live-announce-row-${w.rank}`}
                          >
                            <div className="flex items-center justify-between gap-3 sm:contents">
                              <span className="shrink-0 text-[13px] font-extrabold text-emerald-800 sm:order-1 sm:w-[72px]">
                                JUARA {w.rank}
                                {on && <span className="sm:hidden ml-2 text-[11px] font-bold text-emerald-700">· tampil</span>}
                              </span>
                              <div className="flex shrink-0 items-center gap-3 sm:order-3">
                                {on ? (
                                  <>
                                    <span className="hidden sm:inline text-xs font-bold text-emerald-800 bg-emerald-100 px-2.5 py-1 rounded-full whitespace-nowrap">
                                      Tampil di layar
                                    </span>
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      disabled={busy || !canControl}
                                      onClick={() => void runAnnounce('hide', { rank: w.rank })}
                                      data-testid={`live-announce-hide-${w.rank}`}
                                    >
                                      Sembunyikan
                                    </Button>
                                  </>
                                ) : (
                                  <>
                                    <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">Belum tampil</span>
                                    <Button
                                      size="sm"
                                      variant="primary"
                                      disabled={busy || !canControl}
                                      onClick={() => revealRank(w.rank)}
                                      data-testid={`live-announce-reveal-${w.rank}`}
                                    >
                                      Tampilkan
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="mt-1.5 min-w-0 sm:order-2 sm:mt-0 sm:flex-1">
                              <div className="text-sm font-semibold text-slate-900 break-words" data-testid={`live-announce-name-${w.rank}`}>{w.name}</div>
                              <div className="text-xs text-slate-500">
                                {[w.origin, typeof w.score === 'number' ? w.score.toFixed(2).replace('.', ',') : null]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap gap-x-6 gap-y-2">
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-emerald-800"
                          checked={Boolean(announcement?.showScore)}
                          disabled={busy || !canControl}
                          onChange={(e) => void runAnnounce('options', { showScore: e.target.checked })}
                          data-testid="live-announce-score"
                        />
                        Tampilkan nilai
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-emerald-800"
                          checked={announcement ? announcement.showOrigin : true}
                          disabled={busy || !canControl}
                          onChange={(e) => void runAnnounce('options', { showOrigin: e.target.checked })}
                          data-testid="live-announce-origin"
                        />
                        Tampilkan asal kafilah
                      </label>
                    </div>
                    <p className="text-xs text-slate-500">
                      Setiap juara tampil hanya setelah tombol Tampilkan di barisnya ditekan, dalam urutan apa pun. Juara 1 meminta
                      konfirmasi sekali lagi. Nama yang belum tampil tidak dikirim ke layar publik.
                    </p>
                    <ConfirmDialog
                      isOpen={confirmRank !== null}
                      onClose={() => setConfirmRank(null)}
                      onConfirm={() => {
                        setConfirmRank(null);
                        void runAnnounce('reveal', { rank: 1 });
                      }}
                      title="Tampilkan Juara 1?"
                      description={
                        <>
                          <strong>{winners.filter((w) => w.rank === 1).map((w) => w.name).join(', ')}</strong> akan langsung
                          tampil di layar publik.
                        </>
                      }
                      confirmLabel="Tampilkan Juara 1"
                      variant="primary"
                    />
                  </div>
                ) : (
                <label className="block">
                  <span className="block text-xs font-bold text-slate-700 mb-1.5">
                    Pesan di layar pembuka <span className="font-normal text-slate-500">(opsional)</span>
                  </span>
                  <input
                    type="text"
                    value={messageDraft}
                    maxLength={LIVE_COVER_MESSAGE_MAX}
                    disabled={!showCover || busy || !canControl}
                    placeholder="mis. Istirahat · dilanjutkan pukul 13.30"
                    onChange={(e) => setMessageDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    onBlur={() => {
                      if (showCover && messageDraft.trim() !== coverMessage.trim()) {
                        void runAction('cover', { coverMessage: messageDraft });
                      }
                    }}
                    className={ui.input}
                    data-testid="live-cover-message-input"
                  />
                </label>
                )}
              </div>
            )}
            {stage && entries.length === 0 && (
              <p className="text-xs text-slate-500">Belum ada peserta terdaftar di babak ini.</p>
            )}

            {/* Saat pengumuman juara, kontrol peserta disembunyikan agar tidak tertekan tanpa sengaja */}
            {!isAnnounce && (
            <>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <Button
                variant="secondary"
                size="lg"
                className="max-sm:px-3"
                leftIcon={<ChevronLeft />}
                disabled={!isActive || busy || currentIndex === 0}
                onClick={() => void runAction('prev')}
                data-testid="live-prev"
              >
                Sebelumnya
              </Button>
              <div className="col-span-2 order-last sm:order-none sm:flex-1 text-center text-xs text-slate-600">
                {isActive && currentIndex >= 0 ? `Peserta ke-${currentIndex + 1} dari ${entries.length}` : 'Sesi belum berjalan'}
                {/* Pintasan papan ketik hanya relevan di perangkat dengan tetikus/papan ketik */}
                <div className="hidden [@media(hover:hover)_and_(pointer:fine)]:block text-xs text-slate-500" data-testid="live-keyboard-hint">
                  Pintasan: panah kiri / kanan
                </div>
              </div>
              <Button
                size="lg"
                className="max-sm:px-3"
                rightIcon={<ChevronRight />}
                disabled={!isActive || busy || currentIndex === entries.length - 1}
                onClick={() => void runAction('next')}
                data-testid="live-next"
              >
                Berikutnya
              </Button>
            </div>
            {isActive && currentEntry && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2" data-testid="live-maqra-controls">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">Maqra peserta ini</span>
                  <span className={`text-xs font-semibold ${shownMaqraIndex ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {shownMaqraIndex ? `Maqra ${shownMaqraIndex} tampil di layar publik` : 'Tersembunyi dari publik'}
                  </span>
                </div>
                {currentEntry.maqras.length === 0 ? (
                  <p className="text-xs text-slate-500">Peserta ini belum punya maqra.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {currentEntry.maqras.map((m, i) => {
                      const idx = i + 1;
                      const shown = shownMaqraIndex === idx;
                      return (
                        <li key={idx} className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <span className="flex-1 min-w-0 text-xs text-slate-700 sm:truncate">
                            <span className="font-bold">Maqra {idx}:</span> {formatLiveMaqra(m)}
                          </span>
                          {shown ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              leftIcon={<EyeOff />}
                              disabled={busy || !canControl}
                              onClick={() => void runAction('hide_maqra')}
                              data-testid="live-hide-maqra"
                            >
                              Sembunyikan Maqra
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              leftIcon={<Eye />}
                              disabled={busy || !canControl}
                              onClick={() => void runAction('show_maqra', { maqraIndex: idx })}
                              data-testid={`live-show-maqra-${idx}`}
                            >
                              Tampilkan Maqra {idx}
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
            </>
            )}
          </Card>

          {!isAnnounce && (
          <Card noPadding className="overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 text-xs font-bold text-slate-700">
              Urutan tampil (nomor undian)
            </div>
            <ul className="max-h-[420px] overflow-y-auto divide-y divide-slate-100" data-testid="live-entry-list">
              {entries.map((e, i) => {
                const isCurrent = isActive && sameId(e.id, currentId || '');
                return (
                  <li key={e.id} className={`flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2 text-sm ${isCurrent ? 'bg-emerald-50' : ''}`}>
                    <span className="hidden sm:inline w-6 text-right text-xs text-slate-500 tabular-nums">{i + 1}</span>
                    <span className="w-10 sm:w-12 shrink-0 font-bold font-mono tabular-nums text-slate-900">#{e.lotteryNumber}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold text-slate-900 truncate">{e.name}</span>
                      <span className="block text-xs text-slate-500 truncate">{e.origin}</span>
                    </span>
                    {isCurrent ? (
                      <Badge variant="success">Sedang tampil</Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="shrink-0 max-sm:h-10 md:h-9"
                        disabled={!isActive || busy || !canControl}
                        onClick={() => void runAction('set', { stageParticipationId: e.id })}
                      >
                        Tampilkan
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
          )}
        </div>

        <div className={`space-y-2 ${isActive ? 'max-xl:order-first' : ''}`}>
          <div className="text-xs font-bold text-slate-700">Pratinjau layar publik</div>
          {display ? (
            <LiveFrame
              organizerName={currentTenant.name}
              organizerLogoUrl={currentTenant.logoUrl}
              sponsorLogos={currentTenant.liveSponsorLogos || []}
              settings={liveSettings}
              showHeader={!display.cover && !announcement}
              showSponsors={display.cover && !announcement ? liveSettings.cover.show.sponsors : undefined}
              compact
            >
              {announcement ? (
                <LiveAnnouncementScreen
                  announcement={announcement}
                  branchName={display.branchName}
                  stageName={display.stageName}
                  eventName={currentTenant.eventName}
                  compact
                />
              ) : display.cover ? (
                <LiveCoverScreen
                  info={{
                    eventName: currentTenant.eventName,
                    organizerName: currentTenant.name,
                    region: currentTenant.region,
                    edition: currentTenant.edition,
                    period: currentTenant.period,
                    logoUrl: currentTenant.logoUrl,
                    branchName: display.branchName,
                    stageName: display.stageName,
                    message: display.coverMessage
                  }}
                  settings={liveSettings}
                  compact
                />
              ) : (
                <LiveDisplayCard display={display} settings={liveSettings} compact />
              )}
            </LiveFrame>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white py-16 text-center text-sm text-slate-500">
              {isActive ? 'Memuat pratinjau…' : 'Layar publik kosong. Mulai sesi untuk menampilkan peserta.'}
            </div>
          )}
          <p className="text-xs text-slate-500 leading-relaxed">
            Saat sesi dimulai, layar pembuka tampil lebih dulu. Data otomatis hilang saat sesi dihentikan.
          </p>
        </div>
      </div>
    </div>
  );
};

export default LiveScoringControlView;
