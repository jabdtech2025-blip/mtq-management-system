import React, { useEffect, useState } from 'react';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import { LogoTile } from '../components/brand/Logo';
import { demoRequestLink, landingContent } from '../content/landing';
import { DEMO_START_FLAG, DemoInviteInfo, checkDemoInvite, openDemoInvite } from '../services/publicContent';
import { WhatsAppIcon } from '../landing/PriceCards';

/**
 * Halaman undangan Mode Demo: /demo/<kode>.
 * Mode Demo tidak ditawarkan di halaman masuk; calon pengguna hanya bisa mencobanya lewat tautan
 * yang dibuat Superadmin (Superadmin → Tautan Demo). Data demo hanya tersimpan di browser pengunjung.
 */

const formatDate = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
};

const MESSAGES: Record<Exclude<DemoInviteInfo['status'], 'aktif'>, { title: string; body: string }> = {
  kedaluwarsa: {
    title: 'Tautan demo sudah kedaluwarsa',
    body: 'Masa berlaku tautan ini sudah habis. Hubungi kami untuk mendapatkan tautan baru.'
  },
  dicabut: {
    title: 'Tautan demo tidak berlaku lagi',
    body: 'Tautan ini sudah tidak dapat dipakai. Hubungi kami untuk mendapatkan tautan baru.'
  },
  tidak_ditemukan: {
    title: 'Tautan demo tidak ditemukan',
    body: 'Periksa kembali alamat tautan yang Anda terima, atau hubungi kami untuk mendapatkan tautan baru.'
  },
  tidak_tersedia: {
    title: 'Tautan demo belum dapat diperiksa',
    body: 'Server sedang tidak dapat dihubungi. Muat ulang halaman ini sebentar lagi, atau hubungi kami.'
  }
};

const DemoInvitePage: React.FC<{ code: string }> = ({ code }) => {
  const [info, setInfo] = useState<DemoInviteInfo | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    document.title = 'Undangan Mode Demo — Manajemen MTQ';
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    let cancelled = false;
    void checkDemoInvite(code).then((res) => {
      if (!cancelled) setInfo(res);
    });
    return () => {
      cancelled = true;
    };
  }, [code]);

  const start = async () => {
    setStarting(true);
    const res = await openDemoInvite(code);
    if (res.status !== 'aktif') {
      setInfo(res);
      setStarting(false);
      return;
    }
    try {
      localStorage.setItem(DEMO_START_FLAG, 'true');
      localStorage.setItem('mtq_offline_demo_simulation_v4', 'true');
    } catch {
      // Mode privat: aplikasi tetap terbuka, penanda dibaca dari sesi ini saja
    }
    window.location.replace('/dashboard');
  };

  const wa = demoRequestLink(landingContent.contact);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#06201F] px-5 py-10 font-sans antialiased">
      <main className="w-full max-w-[460px] rounded-[20px] bg-white p-7 shadow-[0_30px_60px_rgba(0,0,0,0.35)] sm:p-8" data-testid="demo-invite">
        <a href="/" className="flex items-center gap-2.5 text-[#0f172a] no-underline">
          <LogoTile size={40} />
          <span className="flex flex-col leading-tight">
            <span className="font-extrabold">MANAJEMEN MTQ</span>
            <span className="text-xs text-[#64748b]">Musabaqah Digital</span>
          </span>
        </a>

        {!info ? (
          <p className="mt-8 text-sm text-[#475569]" role="status">
            Memeriksa tautan…
          </p>
        ) : info.status === 'aktif' ? (
          <>
            <h1 className="mb-2 mt-[26px] text-2xl font-bold text-[#09403E]">Undangan Mode Demo</h1>
            <p className="m-0 text-sm leading-relaxed text-[#475569]">
              Anda diundang mencoba Manajemen MTQ dengan data contoh. Data yang Anda isi hanya tersimpan di browser ini.
            </p>
            <div className="mt-[18px] rounded-xl border border-[#e2e8f0] px-3.5 py-3 text-[13px] leading-[1.7] text-[#334155]">
              {info.recipient && (
                <div>
                  Untuk: <b>{info.recipient}</b>
                </div>
              )}
              {info.expiresAt && (
                <div>
                  Berlaku sampai: <b>{formatDate(info.expiresAt)}</b>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={start}
              disabled={starting}
              data-testid="demo-invite-start"
              className="mt-5 h-[46px] w-full cursor-pointer rounded-xl border-0 bg-[#0e5a46] text-[15px] font-bold text-white transition-colors hover:bg-[#09403E] disabled:cursor-wait disabled:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#159893]"
            >
              {starting ? 'Membuka demo…' : 'Mulai Demo'}
            </button>
          </>
        ) : (
          <>
            <h1 className="mb-2 mt-[26px] text-2xl font-bold text-[#09403E]">{MESSAGES[info.status].title}</h1>
            <p className="m-0 text-sm leading-relaxed text-[#475569]">{MESSAGES[info.status].body}</p>
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0e5a46] text-[15px] font-bold text-white no-underline hover:bg-[#09403E]"
            >
              <WhatsAppIcon /> Minta tautan baru
            </a>
          </>
        )}
      </main>
    </div>
  );
};

export default DemoInvitePage;
