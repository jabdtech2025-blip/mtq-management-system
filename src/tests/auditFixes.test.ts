/**
 * Tes regresi untuk perbaikan hasil audit 14 Desember 2026.
 * Sebagian besar memeriksa berkas sumber/konfigurasi, agar kesalahan yang sama tidak terulang
 * (mis. berkas internal kembali masuk ke public/, atau rute baru lupa didaftarkan di vercel.json).
 */
import fs from 'fs';
import path from 'path';
import { friendlyConnectionStatus } from '../utils/friendlyStatus';

type Result = { name: string; success: boolean; details?: string };

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.resolve(root, p), 'utf-8');

function walk(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.resolve(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(rel, exts));
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(rel);
  }
  return out;
}

export function runAuditFixTests(): { passed: number; failed: number; results: Result[] } {
  const results: Result[] = [];
  let passed = 0;
  let failed = 0;
  const assert = (name: string, condition: boolean, details?: string) => {
    if (condition) {
      passed++;
      results.push({ name, success: true });
    } else {
      failed++;
      results.push({ name, success: false, details: details || 'Assertion failed' });
    }
  };

  // AF-01: catatan internal tidak pernah ikut ter-deploy.
  // public/assets/aistudio/ adalah tempat AI Studio menyimpan lampiran, jadi bisa terisi lagi;
  // pengamannya: dibuang dari hasil build (postbuild) dan dari precache PWA.
  const publicFiles = walk('public', ['.md', '.zip', '.ts', '.tsx']).filter(
    (f) => !/public[\\/]assets[\\/]aistudio[\\/]/.test(f)
  );
  const postbuild = read('scripts/postbuild.mjs');
  const viteConfig = read('vite.config.ts');
  assert(
    'AF-01. Lampiran internal (public/assets/aistudio) dibuang dari build & precache; public/ lain bebas catatan/arsip',
    publicFiles.length === 0 &&
      /dist\/assets\/aistudio/.test(postbuild) &&
      /rmSync\(internalDir/.test(postbuild) &&
      /'\*\*\/assets\/aistudio\/\*\*'/.test(viteConfig) &&
      /node scripts\/postbuild\.mjs/.test(read('package.json')),
    publicFiles.join(', ') || 'pengaman build tidak lengkap'
  );

  // AF-02: label sr-only di kepala tabel berpatokan pada selnya (bug lebar halaman di ponsel)
  const offenders: string[] = [];
  for (const f of walk('src', ['.tsx'])) {
    const src = read(f);
    const re = /<th className="([^"]*)"><span className="sr-only">/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      if (!/\b(relative|absolute|sticky|fixed)\b/.test(m[1])) offenders.push(`${f}: ${m[1]}`);
    }
  }
  const css = read('src/index.css');
  assert(
    'AF-02. Label sr-only di sel tabel tidak melebarkan halaman ponsel (th relative + pengaman CSS)',
    offenders.length === 0 && /th:has\(> \.sr-only\)/.test(css),
    offenders.join(' | ')
  );

  // AF-03: sitemap & robots memakai domain resmi
  const sitemap = read('public/sitemap.xml');
  const robots = read('public/robots.txt');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((x) => x[1]);
  assert(
    'AF-03. sitemap.xml & robots.txt hanya memakai https://mtqsystem.web.id',
    locs.length > 0 &&
      locs.every((l) => l.startsWith('https://mtqsystem.web.id/')) &&
      /Sitemap: https:\/\/mtqsystem\.web\.id\/sitemap\.xml/.test(robots) &&
      !/vercel\.app/.test(sitemap + robots),
    locs.join(', ')
  );

  // AF-04: header keamanan + semua rute aplikasi terdaftar di rewrite Vercel (alamat lain = 404 asli)
  const vercel = JSON.parse(read('vercel.json'));
  const headers: Array<{ key: string; value: string }> = vercel.headers?.[0]?.headers || [];
  const h = (k: string) => headers.find((x) => x.key.toLowerCase() === k.toLowerCase())?.value || '';
  assert(
    'AF-04a. vercel.json memasang header keamanan (anti-iframe, nosniff, referrer, CSP)',
    h('X-Frame-Options') === 'SAMEORIGIN' &&
      h('X-Content-Type-Options') === 'nosniff' &&
      /strict-origin/.test(h('Referrer-Policy')) &&
      /frame-ancestors 'self'/.test(h('Content-Security-Policy'))
  );
  const ctx = read('src/context/MtqContext.tsx');
  const block = ctx.slice(ctx.indexOf('const VIEW_TO_PATH'), ctx.indexOf('const PATH_TO_VIEW'));
  const appPaths = [...block.matchAll(/:\s*'(\/[^']+)'/g)].map((x) => x[1]);
  const rewriteRegexes: RegExp[] = (vercel.rewrites || []).map((r: { source: string }) => {
    // Ubah pola Vercel (path-to-regexp) sederhana menjadi RegExp untuk diuji
    const pattern = r.source
      .replace(/:[a-z]+\(([^)]+)\)/g, '($1)')
      .replace(/\/:path\*/g, '(?:/.*)?');
    return new RegExp(`^${pattern}$`);
  });
  const extraPaths = ['/app', '/panduan', '/panduan/hakim', '/privasi', '/ketentuan', '/halaman/tentang', '/live/LPTQ-TEST', '/platform/tenants'];
  const unmatched = [...appPaths, ...extraPaths].filter((p) => !rewriteRegexes.some((re) => re.test(p)));
  assert(
    'AF-04b. Semua rute aplikasi (VIEW_TO_PATH) & publik terdaftar di rewrite vercel.json',
    appPaths.length >= 15 && unmatched.length === 0 && !rewriteRegexes.some((re) => re.test('/halaman-tidak-ada-xyz')),
    `tidak cocok: ${unmatched.join(', ')} (rute terbaca: ${appPaths.length})`
  );

  // AF-05: status koneksi dalam bahasa awam (tanpa nama server/istilah teknis)
  const friendly = friendlyConnectionStatus('Tersambung ke Supabase (abcd.supabase.co · Auth & RLS Aktif)');
  assert(
    'AF-05. Label status koneksi tidak menampilkan alamat server / istilah RLS',
    friendly === 'Tersambung ke server' && !/supabase|RLS/i.test(friendlyConnectionStatus('Gagal Terhubung ke Supabase (x.supabase.co)')),
    friendly
  );

  // AF-06: data contoh tidak pernah menjadi state awal di mode live
  assert(
    'AF-06. State awal live tidak memakai data contoh (mockData) — hanya Mode Demo',
    !/saved \? JSON\.parse\(saved\) : INITIAL_/.test(ctx) &&
      !/\} catch \{\n\s+return INITIAL_[A-Z_]+;/.test(ctx) &&
      /const demoInitial = /.test(ctx) &&
      /isWorkspaceLoaded/.test(read('src/App.tsx')),
    'Ditemukan fallback INITIAL_* tanpa demoInitial atau gerbang isWorkspaceLoaded hilang'
  );

  // AF-07: workspace tidak dimuat dua kali saat aplikasi dibuka
  assert(
    'AF-07. INITIAL_SESSION tidak memicu muat ulang kedua; langganan auth tidak bergantung pada tenant',
    /\(event === 'SIGNED_IN' && identityChanged\)/.test(ctx) &&
      !/'INITIAL_SESSION'\) && identityChanged/.test(ctx) &&
      /refreshConnectionRef\.current = refreshSupabaseConnection/.test(ctx)
  );

  // AF-08: galat lama di halaman Sesi Live dihapus setelah muat berhasil
  const live = read('src/components/live/LiveScoringControlView.tsx');
  assert(
    'AF-08. Sesi Live: tidak memuat sebelum tenant valid & menghapus galat lama setelah berhasil',
    /!isValidUuid\(currentTenant\.id\)/.test(live) && /prev\?\.type === 'error' \? null : prev/.test(live)
  );

  // AF-09: dependensi yang tidak dipakai sudah dihapus
  const pkg = JSON.parse(read('package.json'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert(
    'AF-09. Dependensi tak terpakai (express, @google/genai, dotenv, motion) sudah dihapus',
    ['express', '@google/genai', 'dotenv', 'motion'].every((d) => !(d in deps))
  );

  return { passed, failed, results };
}
