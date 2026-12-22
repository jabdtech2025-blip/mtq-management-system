/**
 * Tes v1.5.0 (paket bisnis): landing page & Konten Situs, halaman Harga, demo tertutup (tautan undangan),
 * bantuan di aplikasi, dan Asisten AI. Perilaku database diuji di PostgreSQL nyata (PGlite).
 */
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { diffFromDefault, landingContent, mergeLandingContent, demoRequestLink } from '../content/landing';
import { slugFromPath } from '../content/publicRoutes';
import { demoCodeFromPath, DEMO_CODE_PATTERN } from '../services/publicContent';
import { ADMIN_HELP, JUDGE_HELP } from '../content/helpContent';
import { renderKnowledgeModule } from '../../scripts/build-ai-knowledge';

type Result = { name: string; success: boolean; details?: string };
const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

export async function runBisnisTests(): Promise<{ passed: number; failed: number; results: Result[] }> {
  const results: Result[] = [];
  let passed = 0;
  let failed = 0;
  const assert = (name: string, cond: boolean, details?: string) => {
    if (cond) {
      passed++;
      results.push({ name, success: true });
    } else {
      failed++;
      results.push({ name, success: false, details: details || 'Assertion failed' });
    }
  };

  const landingSrc = read('src/landing/LandingPage.tsx');
  const authSrc = read('src/components/auth/AuthenticationGateView.tsx');
  const sql = read('supabase/migrations/20261223_bisnis_v150.sql');

  // B-01: isi landing bawaan sesuai yang disetujui
  const allText = JSON.stringify(landingContent);
  assert(
    'B-01. Landing: tanpa "Pengelola Platform", tanpa tahapan Pendaftaran/Verifikasi Berkas, 6 langkah akurat, fitur berikon, Harga di menu, CTA Minta Akses Demo',
    !/Pengelola Platform/.test(allText) &&
      !landingContent.steps.items.some((s) => /Pendaftaran|Verifikasi Berkas/i.test(s.title)) &&
      landingContent.steps.items.length === 6 &&
      landingContent.steps.items.map((s) => s.screen).join(',') === 'siapkan,peserta,maqra,nilai,rekap,sahkan' &&
      landingContent.roles.items.some((r) => r.title === 'Kafilah & Penonton') &&
      landingContent.features.items.length === 6 &&
      landingContent.nav.some((n) => n.label === 'Harga') &&
      landingContent.hero.primaryCta === 'Minta Akses Demo' &&
      !/Ibnul Jazari/i.test(allText) &&
      !/<img[^>]*card\.image/.test(landingSrc) &&
      /ChallengeVisualView/.test(landingSrc) &&
      /StepScreenView/.test(landingSrc)
  );

  // B-02: harga sesuai keputusan dan dapat diubah lewat CMS
  const priced = mergeLandingContent({ pricing: { plans: [{ price: 'Rp 800.000' }] } });
  assert(
    'B-02. Harga: 4 paket (Acara 750rb, Acara Besar 1,25jt, Musim 3jt, Pendampingan 500rb) dan harga bisa diubah dari Konten Situs',
    landingContent.pricing.plans.map((p) => p.price).join('|') === 'Rp 750.000|Rp 1.250.000|Rp 3.000.000|Rp 500.000' &&
      priced.pricing.plans.length === 1 &&
      priced.pricing.plans[0].price === 'Rp 800.000' &&
      priced.pricing.plans[0].name === 'Acara' &&
      slugFromPath('/harga') === 'harga' &&
      slugFromPath('/harga/') === 'harga'
  );

  // B-03: CMS hanya menyimpan selisih; testimoni kosong disembunyikan; tautan video divalidasi
  const draft = mergeLandingContent({});
  const edited = JSON.parse(JSON.stringify(draft));
  edited.brand.tagline = 'E-Scoring Musabaqah';
  edited.tutorials.videos[1].url = 'https://youtu.be/abc';
  const diff = diffFromDefault(edited) as Record<string, any>;
  const withQuote = mergeLandingContent({ testimonials: { quotes: [{ quote: 'Sangat membantu', name: 'Ust. A', role: 'Ketua Panitia' }] } });
  const badUrl = mergeLandingContent({ tutorials: { videos: [{ url: 'javascript:alert(1)' }] } });
  assert(
    'B-03. Konten Situs menyimpan hanya bagian yang diubah; testimoni kosong = bagian disembunyikan; alamat video wajib https',
    JSON.stringify(diffFromDefault(draft)) === '{}' &&
      diff.brand?.tagline === 'E-Scoring Musabaqah' &&
      Object.keys(diff).sort().join(',') === 'brand,tutorials' &&
      landingContent.testimonials.quotes.length === 0 &&
      withQuote.testimonials.quotes[0]?.name === 'Ust. A' &&
      badUrl.tutorials.videos[0].url === '' &&
      /testimonials\.length > 0 &&/.test(landingSrc)
  );

  // B-04: demo tertutup
  assert(
    'B-04. Demo tertutup: tombol Coba Mode Demo hanya saat layanan akun belum dikonfigurasi; tautan /demo/<kode>; tombol WhatsApp berisi pesan minta demo',
    /\{!connectionInfo\.isConfigured && \(/.test(authSrc) &&
      authSrc.indexOf('{!connectionInfo.isConfigured && (') < authSrc.indexOf('Coba Mode Demo</span>') &&
      demoCodeFromPath('/demo/k7q2-hm4p') === 'K7Q2-HM4P' &&
      demoCodeFromPath('/demo') === null &&
      DEMO_CODE_PATTERN.test('K7Q2-HM4P') &&
      !DEMO_CODE_PATTERN.test('K7Q2HM') &&
      decodeURIComponent(demoRequestLink(landingContent.contact)).includes('mencoba demo') &&
      /demo\)\/:path\*/.test(read('vercel.json')) &&
      /\|harga\|/.test(read('vercel.json'))
  );

  // B-05: bantuan di aplikasi
  const pageHeader = read('src/components/ui/PageHeader.tsx');
  assert(
    'B-05. Bantuan: tombol ? di PageHeader, bantuan untuk halaman utama admin & hakim, kiat hakim memakai label tombol asli (Simpan Penilaian)',
    /<PageHelpButton \/>/.test(pageHeader) &&
      ['dashboard', 'master_data', 'user_management', 'kafilah', 'bank_soal', 'penilaian_hakim', 'rekap_nilai', 'hasil_kelulusan'].every((k) => ADMIN_HELP[k]) &&
      ['penilaian_hakim', 'penilaian_dual_panel'].every((k) => JUDGE_HELP[k]) &&
      /Simpan Penilaian/.test(read('src/content/helpContent.ts')) &&
      !/Kunci Nilai/.test(read('src/landing/LandingVisuals.tsx'))
  );

  // B-06: pengetahuan Asisten AI selalu sesuai isi bantuan
  const knowledgeFile = read('supabase/functions/ai-assistant/knowledge.ts');
  const fnSrc = read('supabase/functions/ai-assistant/index.ts');
  assert(
    'B-06. Asisten AI: knowledge.ts mutakhir (npm run ai:knowledge), kunci hanya di server, peran & keanggotaan diperiksa, kuota harian, tidak membaca data acara',
    knowledgeFile === renderKnowledgeModule() &&
      /Deno\.env\.get\('GEMINI_API_KEY'\)/.test(fnSrc) &&
      !/VITE_GEMINI/.test(read('src/services/supabaseDataService.ts')) &&
      /\['admin', 'judge', 'superadmin'\]\.includes\(role\)/.test(fnSrc) &&
      /tenant_memberships/.test(fnSrc) &&
      /consume_ai_quota/.test(fnSrc) &&
      !/from\('(participants|judge_assessments|stage_participations)'\)/.test(fnSrc)
  );

  // B-10: revisi setelah pratinjau kedua
  const modalSrc = read('src/components/layout/DemoAccountModal.tsx');
  const toastSrc = read('src/components/pwa/WorkspaceLoadToast.tsx');
  const visualsSrc = read('src/landing/LandingVisuals.tsx');
  const tourSrc = read('src/components/help/WelcomeModal.tsx');
  const { TOUR_STEPS } = await import('../content/helpContent');
  assert(
    'B-10. Halaman masuk memakai gambar hero Konten Situs; tombol demo di jendela Akun hanya saat lokal; tanpa notifikasi Memuat ganda; mushaf asli di Tahapan; Tahapan tanpa klik; tur 8 langkah dengan sorotan menu',
    /useLandingContent\(\)\.hero\.backgroundImage/.test(authSrc) &&
      !/hero-podium/.test(authSrc) &&
      /\{!connectionInfo\.isConfigured && \(/.test(modalSrc) &&
      modalSrc.indexOf('{!connectionInfo.isConfigured && (') < modalSrc.indexOf('Coba Mode Demo') &&
      /!fullScreenLoading/.test(toastSrc) &&
      /getMushafPageSources/.test(visualsSrc) &&
      !/bg-\[#d6c9a8\]/.test(visualsSrc) &&
      !/setActiveStep|landing-step-screen/.test(landingSrc) &&
      TOUR_STEPS.length === 8 &&
      ['dashboard', 'master_data', 'user_management', 'kafilah', 'bank_soal', 'penilaian_hakim', 'rekap_nilai', 'live_scoring', 'hasil_kelulusan', 'log_aktivitas'].every((id) =>
        TOUR_STEPS.some((t) => t.nav.includes(id))
      ) &&
      TOUR_STEPS[0].illustration === 'hero' &&
      /data-nav-id/.test(read('src/components/layout/Sidebar.tsx')) &&
      /hero\.backgroundImage/.test(tourSrc)
  );

  // ---------------- Database (PGlite) ----------------
  const pg = new PGlite();
  let bootError = '';
  try {
    await pg.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
      END $$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY, email TEXT UNIQUE, raw_user_meta_data JSONB DEFAULT '{}'::jsonb);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $f$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid; $f$ LANGUAGE sql STABLE;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    `);
    await pg.exec(read('supabase/schema.sql'));
    const dir = path.resolve(process.cwd(), 'supabase/migrations');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pg.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  } catch (e: any) {
    bootError = String(e?.message || e);
  }

  const run = async (role: 'anon' | 'authenticated' | 'service_role', sub: string, q: string) => {
    try {
      await pg.exec(`BEGIN; SELECT set_config('request.jwt.claim.sub', '${sub}', true); SET LOCAL ROLE ${role};`);
      const r = await pg.query<any>(q);
      await pg.exec('COMMIT;');
      return { ok: true, rows: r.rows as any[], error: '' };
    } catch (e: any) {
      await pg.exec('ROLLBACK;');
      return { ok: false, rows: [] as any[], error: String(e?.message || e) };
    }
  };

  try {
    const superId = 'aaaaaaaa-0000-4000-8000-000000000001';
    const adminId = 'aaaaaaaa-0000-4000-8000-000000000002';
    if (!bootError) {
      await pg.exec(`
        INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
          ('${superId}', 'owner@contoh.id', '{"name":"Pemilik","username":"pemilik"}'),
          ('${adminId}', 'admin@contoh.id', '{"name":"Admin","username":"admin_contoh"}') ON CONFLICT DO NOTHING;
        INSERT INTO profiles (id, username, name, email, role) VALUES
          ('${superId}', 'pemilik', 'Pemilik', 'owner@contoh.id', 'superadmin'),
          ('${adminId}', 'admin_contoh', 'Admin', 'admin@contoh.id', 'admin')
        ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role;
      `);
    }

    // B-07: tautan undangan demo
    const created = await run('authenticated', superId, `INSERT INTO demo_invites (code, recipient, expires_at) VALUES ('AAAA-2345', 'Panitia Contoh', now() + interval '7 days') RETURNING created_by`);
    const adminInsert = await run('authenticated', adminId, `INSERT INTO demo_invites (code, recipient, expires_at) VALUES ('BBBB-2345', 'X', now() + interval '7 days')`);
    const anonSelect = await run('anon', '', `SELECT * FROM demo_invites`);
    const adminSelect = await run('authenticated', adminId, `SELECT * FROM demo_invites`);
    await pg.exec(`INSERT INTO demo_invites (code, recipient, expires_at) VALUES ('CCCC-2345', 'Lama', now() - interval '1 day'), ('DDDD-2345', 'Dicabut', now() + interval '3 days');
      UPDATE demo_invites SET revoked_at = now() WHERE code = 'DDDD-2345';`);
    const st = async (code: string) => (await run('anon', '', `SELECT demo_invite_status('${code}') AS s`)).rows[0]?.s?.status;
    const active = await st('aaaa-2345');
    const expired = await st('CCCC-2345');
    const revoked = await st('DDDD-2345');
    const unknown = await st('ZZZZ-9999');
    const junk = await st('AB-12 OR 1=1');
    const opened = await run('anon', '', `SELECT open_demo_invite('AAAA-2345') AS s`);
    await run('anon', '', `SELECT open_demo_invite('CCCC-2345') AS s`);
    const counts = (await pg.query<any>(`SELECT code, open_count FROM demo_invites ORDER BY code`)).rows;
    assert(
      'B-07. Tautan Demo: hanya Superadmin yang membuat & melihat; pengunjung hanya memeriksa satu kode (aktif / kedaluwarsa / dicabut / tidak ditemukan); pembukaan dihitung hanya bila aktif',
      !bootError &&
        created.ok && created.rows[0]?.created_by === superId &&
        !adminInsert.ok &&
        !anonSelect.ok &&
        adminSelect.ok && adminSelect.rows.length === 0 &&
        active === 'aktif' && expired === 'kedaluwarsa' && revoked === 'dicabut' && unknown === 'tidak_ditemukan' && junk === 'tidak_ditemukan' &&
        opened.ok && opened.rows[0]?.s?.recipient === 'Panitia Contoh' &&
        counts.find((c) => c.code === 'AAAA-2345')?.open_count === 1 &&
        counts.find((c) => c.code === 'CCCC-2345')?.open_count === 0,
      `boot=${bootError} created=${created.error} adminInsert=${adminInsert.ok} anonSel=${anonSelect.ok} adminSel=${adminSelect.rows.length} st=${active}/${expired}/${revoked}/${unknown}/${junk} opened=${opened.error} counts=${JSON.stringify(counts)}`
    );

    // B-08: kuota Asisten AI
    const authQuota = await run('authenticated', adminId, `SELECT consume_ai_quota('${adminId}', 2, 3) AS r`);
    const q = async (user: string, perUser: number, total: number) =>
      (await run('service_role', '', `SELECT consume_ai_quota('${user}', ${perUser}, ${total}) AS r`)).rows[0]?.r;
    const q1 = await q(adminId, 2, 3);
    const q2 = await q(adminId, 2, 3);
    const q3 = await q(adminId, 2, 3);
    const q4 = await q(superId, 5, 3);
    const q5 = await q(superId, 5, 3);
    const usageAuth = await run('authenticated', adminId, `SELECT * FROM ai_assistant_usage`);
    assert(
      'B-08. Kuota Asisten AI: hanya server (service_role) yang dapat memakai; batas per pengguna & batas total harian bekerja; tabel pemakaian tertutup bagi pengguna',
      !authQuota.ok &&
        q1?.ok === true && q1?.remaining === 1 &&
        q2?.ok === true && q2?.remaining === 0 &&
        q3?.ok === false && q3?.reason === 'user' &&
        q4?.ok === true &&
        q5?.ok === false && q5?.reason === 'global' &&
        !usageAuth.ok,
      `auth=${authQuota.ok} ${JSON.stringify([q1, q2, q3, q4, q5])} usage=${usageAuth.ok}`
    );

    // B-09: pembersihan Konten Situs lama (dijalankan ulang di atas isi lama produksi)
    await pg.exec(`INSERT INTO site_content (key, content) VALUES ('landing', $j$${JSON.stringify({
      brand: { name: 'Manajemen MTQ', tagline: 'E-Scoring Musabaqah' },
      hero: { chip: 'Sistem Penilaian MTQ & STQ', title: 'Judul', subtitle: 'dari pendaftaran peserta', primaryCta: 'Masuk Panitia & Dewan Hakim', backgroundImage: 'https://contoh.id/hero.jpg' },
      roles: { items: [{ title: 'Pengelola Platform', body: 'x' }] },
      steps: { items: [{ title: 'Pendaftaran', body: 'x' }] },
      features: { cards: [] },
      background: { title: 'Tiga tantangan', cards: [{ title: 'a', image: 'https://i.pinimg.com/x.jpg' }] },
      integrity: { body: 'termasuk pengelola platform', title: 'Aturan' },
      faq: { items: [], title: 'Tanya' },
      cta: { primary: 'Masuk Sistem' },
      contact: { whatsappNumber: '6282134342089' },
      nav: []
    })}$j$::jsonb) ON CONFLICT (key) DO UPDATE SET content = EXCLUDED.content;`);
    await pg.exec(sql);
    const cleaned = (await pg.query<any>(`SELECT content FROM site_content WHERE key = 'landing'`)).rows[0]?.content || {};
    const merged = mergeLandingContent(cleaned);
    await pg.exec(sql); // idempoten
    assert(
      'B-09. Migrasi membersihkan landing lama (Pengelola Platform, Pendaftaran, kartu bergambar, tombol lama) tetapi mempertahankan tagline, judul, gambar hero, dan kontak pilihan Superadmin',
      cleaned.brand?.tagline === 'E-Scoring Musabaqah' &&
        cleaned.hero?.backgroundImage === 'https://contoh.id/hero.jpg' &&
        cleaned.hero?.title === 'Judul' &&
        cleaned.hero?.subtitle === undefined && cleaned.hero?.primaryCta === undefined &&
        cleaned.roles === undefined && cleaned.steps === undefined && cleaned.features === undefined && cleaned.cta === undefined && cleaned.nav === undefined &&
        cleaned.background?.cards === undefined && cleaned.background?.title === 'Tiga tantangan' &&
        cleaned.integrity?.body === undefined && cleaned.contact?.whatsappNumber === '6282134342089' &&
        merged.roles.items[2].title === 'Kafilah & Penonton' &&
        merged.hero.primaryCta === 'Minta Akses Demo',
      JSON.stringify(cleaned)
    );
  } finally {
    await pg.close();
  }

  return { passed, failed, results };
}
