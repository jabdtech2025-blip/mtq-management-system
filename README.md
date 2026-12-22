# Manajemen MTQ — Platform E-Scoring & Manajemen Musabaqah Multi-Tenant

Platform manajemen musabaqah dan penilaian digital (E-Scoring) multi-tenant untuk penyelenggaraan MTQ/STQ (Musabaqah Tilawatil Qur'an & Seleksi Tilawatil Qur'an) dengan arsitektur **Server-Authoritative Scoring** berbasis PostgreSQL / Supabase.

---

## 1. Ringkasan Arsitektur

- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4.
- **Database & Otorisasi**: Supabase PostgreSQL 16 dengan **Row Level Security (RLS)** ketat (`tenant_memberships`, `is_tenant_admin`, `is_superadmin`, `is_assigned_judge`).
- **Otoritas Penilaian Server (SQL)**:
  - Perhitungan skor (`calculate_assessment_score_sql`), penguncian lembar nilai (`finalize_judge_assessment`), pembukaan kembali dengan alasan audit (`reopen_judge_assessment`), undian maqra atomik (`commit_lottery_draw`), kelengkapan babak (`get_stage_completion_sql`), serta kualifikasi & pemecahan nilai seri (`advance_stage_qualifiers`) dieksekusi secara atomik di PostgreSQL.
- **Indeks Mushaf Madinah (604 Halaman)**:
  - Pemetaan 114 surah dan 604 halaman Mushaf Standar Madinah (`src/data/quranIndex.json` & `src/services/quranIndex.ts`) yang divalidasi di form UI, import Excel (`exceljs`), dan trigger PostgreSQL (`trg_validate_question_maqra`).
- **Edge Function**:
  - `supabase/functions/ai-assistant/index.ts` untuk Asisten AI (Gemini) bagi admin & dewan hakim: kunci `GEMINI_API_KEY` hanya di server, menjawab dari Panduan, kuota harian per pengguna & total. Isi bantuan dibangkitkan ulang dengan `npm run ai:knowledge`.
  - `supabase/functions/admin-provision-user/index.ts` untuk undangan & penautan akun berbasis `SUPABASE_SERVICE_ROLE_KEY` di sisi server dengan rate-limit 20 undangan/jam (HTTP 429), anti-enumerasi, dan allowlist CORS (`ALLOWED_ORIGINS`).

---

## 2. Cara Menjalankan Secara Lokal

1. Pastikan **Node.js 22+** terpasang.
2. Salin `.env.example` menjadi `.env` dan isi variabel lingkungan Supabase Anda (atau kosongkan untuk menjalankan dalam mode pratinjau lokal):
   ```bash
   cp .env.example .env
   ```
3. Instal dependensi dari lockfile bersih:
   ```bash
   npm ci
   ```
4. Jalankan server pengembangan di port `3000`:
   ```bash
   npm run dev
   ```

---

## 3. Cara Menerapkan Database (`schema.sql` + Migrasi + `seed.sql`)

Pada proyek Supabase baru (atau instance PostgreSQL 16):

1. Jalankan skema dasar:
   - `supabase/schema.sql`
2. Jalankan **seluruh** file migrasi di folder `supabase/migrations/` secara berurutan sesuai nama file (saat ini 31 file, dari `20261027_production_hardening.sql` sampai `20261223_bisnis_v150.sql`). Semua migrasi aman dijalankan ulang di atas `schema.sql`; rantai lengkap ini diuji otomatis (`npm test`).
   - `20261027_production_hardening.sql`
   - `20261029_security_and_crud_hardening.sql`
   - `20261030_auth_provisioning_and_bootstrap.sql`
   - `20261109_complete_system_improvement.sql`
   - `20261110_master_data_pure_db.sql`
   - `20261110_server_scoring_and_atomic_lottery.sql`
   - `20261111_fix_v_rule_unassigned.sql`
   - `20261112_maqra_integrity_and_completion.sql`
   - `20261113_security_tenant_profile_isolation.sql`
   - `20261114_audit_fixes.sql`
   - `20261115_lottery_reproducible.sql`
   - `20261116_integrity_hardening.sql`
   - `20261117_flow_consistency.sql`
   - `20261118_site_settings_and_health.sql`
   - `20261119_realtime_and_site_content.sql`
   - `20261120_multi_branch_integrity.sql`
   - `20261121_remove_levels_usage.sql`
   - `20261122_move_member_and_supervision_log.sql`
   - `20261123_question_stage_branch.sql`
   - `20261124_completion_per_field.sql`
   - `20261125_annotation_count.sql`
   - `20261126_combined_champion_score.sql`
   - `20261127_live_scoring.sql`
   - `20261128_optional_lottery_number.sql`
   - `20261129_tenant_logo.sql`
   - `20261130_birth_date_lottery_guard.sql`
   - `20261201_stage_lottery_manual.sql`
   - `20261202_live_branding_settings.sql`
   - `20261216_fix_lottery_manual_safeupdate.sql`
   - `20261222_revisions.sql`
   - `20261223_bisnis_v150.sql`

   Untuk database yang **sudah berjalan**, cukup jalankan migrasi yang lebih baru dari yang terakhir pernah Anda jalankan.
3. (Opsional untuk lingkungan uji/demo) Jalankan data awal:
   - `supabase/seed.sql`
4. Untuk mem-bootstrap akun Superadmin pertama kali secara aman (hanya dapat dijalankan satu kali):
   ```sql
   SELECT public.bootstrap_first_superadmin('email-superadmin@domain.id', NULL);
   ```
5. Matikan pendaftaran mandiri di Dashboard Supabase → **Authentication** → **Sign In / Providers** → "Allow new users to sign up" = **off**. Pengaturan `enable_signup = false` di `supabase/config.toml` hanya berlaku untuk Supabase lokal (`supabase start`).

> **Penting:** Banyak migrasi mendefinisikan ulang fungsi yang sama (`CREATE OR REPLACE FUNCTION`). Jangan menjalankan ulang **satu** migrasi lama secara terpisah, karena fungsi akan kembali ke versi lama (misalnya pengaman hasil lomba hilang). Bila perlu menjalankan ulang, jalankan seluruh rantai dari migrasi tersebut sampai migrasi terbaru. Rantai lengkap ini diuji otomatis (tes 99).

### Rujukan standar penilaian

Rubrik bawaan di `seed.sql` (Seni Baca: Tajwid 30, Fashahah 30, Lagu 25, Suara 15) dan urutan tie-break adalah **contoh konfigurasi**. Sebelum dipakai di lomba resmi:

- Cocokkan nilai maksimum bidang, nama bidang, dan urutan tie-break dengan Pedoman/Juknis LPTQ yang berlaku untuk event Anda.
- Isi kolom `official_source` pada `rubric_versions` dan `competition_rule_configs` dengan rujukan dokumen resmi (nomor SK/juknis dan tahun), lalu tandai `is_verified_official = true` hanya setelah dicocokkan.

Cek konfigurasi yang belum memiliki rujukan resmi:

```sql
SELECT 'rubrik' AS jenis, code, name, official_source FROM rubric_versions WHERE COALESCE(official_source, '') = ''
UNION ALL
SELECT 'aturan', branch_name, rubric_version_id::text, official_source FROM competition_rule_configs WHERE is_verified_official = false;
```

## 4. Cara Menjalankan Pengujian & Gerbang Kualitas

- **Pemeriksaan Tipe Statis (TypeScript)**:
  ```bash
  npm run lint
  ```
- **Suite Pengujian Domain, Integritas Mushaf, & PostgreSQL 16 Nyata (PGlite)**:
  ```bash
  npm test
  ```
- **Build Bundel Produksi**:
  ```bash
  npm run build
  ```
- **Audit Keamanan Dependensi Produksi**:
  ```bash
  npm audit --omit=dev --audit-level=high
  ```
- **Pengujian End-to-End (Playwright)**:
  ```bash
  npm run test:e2e
  ```
  Tanpa variabel Supabase, aplikasi hanya menampilkan tombol Mode Demo, sehingga tes form login dilewati. Set `E2E_SUPABASE_CONFIGURED=true` saat menjalankan E2E terhadap build yang tersambung ke Supabase.

---

## 5. Checklist Deploy Produksi

- **Supabase → Authentication → Sign In / Providers:** "Allow new users to sign up" = **off** (akun dibuat lewat undangan admin).
- **Vercel → Settings → Domains:** jadikan `mtqsystem.web.id` (tanpa `www`) sebagai domain utama dan alihkan `www` ke sana, agar sesuai dengan canonical, sitemap, dan Open Graph.
- **Header keamanan** diatur di `vercel.json` (Netlify: `public/_headers`). `Content-Security-Policy` lengkap masih berstatus *Report-Only*; setelah konsol browser bersih dari laporan pelanggaran selama satu event, pindahkan isinya ke header `Content-Security-Policy`.
- **Jangan menaruh catatan internal, tangkapan layar, atau arsip kode di `public/`** — semua isi folder itu ikut ter-deploy dan bisa diunduh siapa saja.

## 6. Dokumentasi Tambahan

- `docs/AUDIT_FIXES.md` — Pelacakan perbaikan audit teknis & keamanan.
- `docs/DECISIONS.md` — Catatan keputusan domain musabaqah yang memerlukan konfirmasi pemilik rubrik/LPTQ.
- `docs/THIRD_PARTY.md` — Daftar sumber data pihak ketiga & lisensi.
