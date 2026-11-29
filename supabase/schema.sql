-- ==============================================================================
-- MTQ MANAGEMENT SYSTEM — FINAL PRODUCTION DATABASE SCHEMA (SUPABASE / POSTGRESQL)
-- Versi: 2026.3 (Multi-Tenant, Least-Privilege RLS, Immutable Triggers & Atomic RPCs)
-- Standar Regulasi: LPTQ Nasional / Buku Pedoman MTQ 2025 & Juknis 2026
-- Target: Database Supabase Kosong (Idempotent & Siap Dijalankan di SQL Editor)
-- ==============================================================================

-- 1. EXTENSIONS (PostgreSQL 13+ menyediakan gen_random_uuid() secara bawaan; blok DO menjaga kompatibilitas di seluruh engine Postgres)
DO $$ BEGIN
    CREATE EXTENSION IF NOT EXISTS "pgcrypto";
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- 2. TENANTS & COMPETITIONS
CREATE TABLE IF NOT EXISTS tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    event_name VARCHAR(255) NOT NULL,
    region VARCHAR(100) NOT NULL,
    edition VARCHAR(100),
    period VARCHAR(50),
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pastikan tenant sistem global (00000000-0000-0000-0000-000000000000) tersedia untuk template rubrik nasional
INSERT INTO tenants (id, code, name, event_name, region, edition, period, status)
VALUES (
    '00000000-0000-0000-0000-000000000000'::uuid,
    'LPTQ-SYSTEM',
    'Standar Nasional LPTQ (Template Sistem)',
    'Pedoman Nasional MTQ 2025/2026',
    'Nasional',
    'Pedoman 2025',
    '2025 - 2026',
    'Aktif'
)
ON CONFLICT (id) DO NOTHING;

-- 3. PROFILES & TENANT MEMBERSHIPS (Supabase Auth Integration)
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username VARCHAR(100) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255),
    role VARCHAR(30) NOT NULL DEFAULT 'judge' CHECK (role IN ('superadmin', 'admin', 'judge')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenant_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    role VARCHAR(30) NOT NULL DEFAULT 'judge' CHECK (role IN ('admin', 'judge', 'superadmin')),
    judge_category VARCHAR(100),
    judge_field VARCHAR(100),
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, profile_id)
);

-- Trigger Sinkronisasi Otomatis auth.users -> public.profiles
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_username TEXT;
    v_name TEXT;
BEGIN
    v_username := COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'username'), ''),
        SPLIT_PART(COALESCE(NEW.email, NEW.id::text), '@', 1) || '_' || SUBSTRING(NEW.id::text FROM 1 FOR 6)
    );
    v_name := COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
        SPLIT_PART(COALESCE(NEW.email, 'Pengguna MTQ'), '@', 1)
    );

    -- Keamanan: Pendaftaran mandiri selalu mendapat role 'judge' secara default.
    -- Kenaikan role ke 'admin' atau 'superadmin' hanya dilakukan oleh administrator melalui manajemen profil/membership.
    INSERT INTO public.profiles (id, username, name, email, role)
    VALUES (NEW.id, v_username, v_name, NEW.email, 'judge')
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        updated_at = now();

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 4. MASTER DATA: CABANG, GOLONGAN, & JENJANG
CREATE TABLE IF NOT EXISTS branches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS levels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, code)
);

-- 5. KAFILAHS, STAGES & PARTICIPANTS
CREATE TABLE IF NOT EXISTS kafilahs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(255) NOT NULL,
    region VARCHAR(150) NOT NULL,
    leader_name VARCHAR(150),
    contact_person VARCHAR(150),
    contact_phone VARCHAR(50),
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS stages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    stage_order INT NOT NULL DEFAULT 1,
    qualification_quota INT NOT NULL DEFAULT 3,
    qualification_method VARCHAR(30) NOT NULL DEFAULT 'top_n' CHECK (qualification_method IN ('top_n', 'manual')),
    status VARCHAR(30) NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Aktif', 'Berlangsung', 'Selesai')),
    is_finalized BOOLEAN NOT NULL DEFAULT false,
    finalized_at TIMESTAMPTZ,
    finalized_by UUID REFERENCES profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, branch_id, name)
);

CREATE TABLE IF NOT EXISTS participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    admin_sequence_number VARCHAR(50),
    participant_code VARCHAR(50) NOT NULL, -- e.g. "TLW-004"
    lottery_number VARCHAR(20) NOT NULL,   -- e.g. "04"
    name VARCHAR(255) NOT NULL,
    father_name VARCHAR(255),
    gender VARCHAR(10) NOT NULL CHECK (gender IN ('Putra', 'Putri')),
    origin_city VARCHAR(150),
    origin_region VARCHAR(150),
    origin_institution VARCHAR(255),
    kafilah_id UUID NOT NULL REFERENCES kafilahs(id) ON DELETE RESTRICT,
    branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    level_id UUID REFERENCES levels(id) ON DELETE SET NULL,
    stage_id UUID REFERENCES stages(id) ON DELETE SET NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Berlangsung', 'Lolos', 'Gugur', 'Final')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, participant_code),
    UNIQUE (tenant_id, branch_id, lottery_number)
);

-- 6. STAGE PARTICIPATIONS
CREATE TABLE IF NOT EXISTS stage_participations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    stage_id UUID NOT NULL REFERENCES stages(id) ON DELETE RESTRICT,
    lottery_number VARCHAR(20) NOT NULL,
    status VARCHAR(40) NOT NULL DEFAULT 'Maqra Belum Ditetapkan' 
        CHECK (status IN ('Maqra Belum Ditetapkan', 'Belum Dimulai', 'Berlangsung', 'Menunggu Hakim Lain', 'Lengkap')),
    provisional_score NUMERIC(5,2),
    final_score NUMERIC(5,2),
    rank INT,
    is_qualified BOOLEAN NOT NULL DEFAULT false,
    qualification_reason TEXT,
    finalized_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, stage_id, participant_id)
);

-- 7. QUESTIONS / MAQRAS & ASSIGNMENTS
CREATE TABLE IF NOT EXISTS questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    surah_name VARCHAR(100) NOT NULL,
    surah_number INT NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
    start_ayah INT NOT NULL CHECK (start_ayah >= 1),
    end_ayah INT NOT NULL CHECK (end_ayah >= start_ayah),
    page_number INT NOT NULL CHECK (page_number BETWEEN 1 AND 604),
    page_start INT NOT NULL CHECK (page_start BETWEEN 1 AND 604),
    page_end INT NOT NULL CHECK (page_end BETWEEN 1 AND 604 AND page_start <= page_end),
    branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
    level_id UUID REFERENCES levels(id) ON DELETE SET NULL,
    stage_id UUID REFERENCES stages(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif', 'Perlu Verifikasi')),
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, code)
);

CREATE OR REPLACE FUNCTION public.get_surah_max_ayah(p_surah_number INT)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_verse_counts INT[] := ARRAY[
        7, 286, 200, 176, 120, 165, 206, 75, 129, 109,
        123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
        112, 78, 118, 64, 77, 227, 93, 88, 69, 60,
        34, 30, 73, 54, 45, 83, 182, 88, 75, 85,
        54, 53, 89, 59, 37, 35, 38, 29, 18, 45,
        60, 49, 62, 55, 78, 96, 29, 22, 24, 13,
        14, 11, 11, 18, 12, 12, 30, 52, 52, 44,
        28, 28, 20, 56, 40, 31, 50, 40, 46, 42,
        29, 19, 36, 25, 22, 17, 19, 26, 30, 20,
        15, 21, 11, 8, 8, 19, 5, 8, 8, 11,
        11, 8, 3, 9, 5, 4, 7, 3, 6, 3,
        5, 4, 5, 6
    ];
BEGIN
    IF p_surah_number IS NULL OR p_surah_number < 1 OR p_surah_number > 114 THEN
        RETURN NULL;
    END IF;
    RETURN v_verse_counts[p_surah_number];
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_question_maqra_bounds()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_max_ayah INT;
BEGIN
    IF NEW.surah_number IS NULL OR NEW.surah_number < 1 OR NEW.surah_number > 114 THEN
        RAISE EXCEPTION 'Nomor surah tidak valid: % (harus antara 1 s.d. 114).', NEW.surah_number;
    END IF;

    v_max_ayah := public.get_surah_max_ayah(NEW.surah_number);
    IF v_max_ayah IS NULL THEN
        RAISE EXCEPTION 'Nomor surah % tidak ditemukan dalam indeks 114 surah.', NEW.surah_number;
    END IF;

    IF NEW.start_ayah IS NULL OR NEW.start_ayah < 1 OR NEW.start_ayah > v_max_ayah THEN
        RAISE EXCEPTION 'Ayat mulai (%) berada di luar batas surah ke-% (1..%).', NEW.start_ayah, NEW.surah_number, v_max_ayah;
    END IF;

    IF NEW.end_ayah IS NULL OR NEW.end_ayah < NEW.start_ayah OR NEW.end_ayah > v_max_ayah THEN
        RAISE EXCEPTION 'Ayat selesai (%) tidak valid untuk surah ke-% (harus antara %..%).', NEW.end_ayah, NEW.surah_number, NEW.start_ayah, v_max_ayah;
    END IF;

    IF NEW.page_start IS NULL OR NEW.page_start < 1 OR NEW.page_start > 604 THEN
        RAISE EXCEPTION 'Halaman mulai (%) harus berada di antara 1..604.', NEW.page_start;
    END IF;

    IF NEW.page_end IS NULL OR NEW.page_end < NEW.page_start OR NEW.page_end > 604 THEN
        RAISE EXCEPTION 'Halaman selesai (%) harus berada di antara %..604.', NEW.page_end, NEW.page_start;
    END IF;

    IF NEW.page_number IS NULL OR NEW.page_number < 1 OR NEW.page_number > 604 THEN
        NEW.page_number := NEW.page_start;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_question_maqra ON public.questions;
CREATE TRIGGER trg_validate_question_maqra
    BEFORE INSERT OR UPDATE ON public.questions
    FOR EACH ROW EXECUTE FUNCTION public.validate_question_maqra_bounds();

CREATE TABLE IF NOT EXISTS assigned_maqras (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    stage_participation_id UUID NOT NULL REFERENCES stage_participations(id) ON DELETE CASCADE,
    question_id UUID NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    assigned_by UUID REFERENCES profiles(id),
    method VARCHAR(30) NOT NULL DEFAULT 'undian' CHECK (method IN ('undian', 'manual', 'jadwal')),
    notes TEXT,
    UNIQUE (stage_participation_id, question_id)
);

CREATE TABLE IF NOT EXISTS lottery_draw_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    stage_id UUID REFERENCES stages(id) ON DELETE SET NULL,
    stage_name VARCHAR(100) NOT NULL,
    branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
    branch_name VARCHAR(150) NOT NULL,
    level_id UUID REFERENCES levels(id) ON DELETE SET NULL,
    level_name VARCHAR(150),
    actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    actor_name VARCHAR(255) NOT NULL,
    questions_per_participant INT NOT NULL DEFAULT 1 CHECK (questions_per_participant >= 1),
    participant_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    question_pool_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    draw_results JSONB NOT NULL DEFAULT '[]'::jsonb,
    draw_version INT NOT NULL DEFAULT 1,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. RUBRIC ARCHITECTURE & COMPETITION RULES
CREATE TABLE IF NOT EXISTS rubric_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(255) NOT NULL,
    branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
    branch_code VARCHAR(30),
    branch_name VARCHAR(150),
    level_id UUID REFERENCES levels(id) ON DELETE SET NULL,
    version VARCHAR(20) NOT NULL,
    description TEXT,
    official_source TEXT,
    starting_score NUMERIC(5,2) NOT NULL DEFAULT 100.00,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Draft', 'Validasi', 'Aktif', 'Arsip')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, code, version)
);

CREATE TABLE IF NOT EXISTS rubric_fields (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rubric_version_id UUID NOT NULL REFERENCES rubric_versions(id) ON DELETE CASCADE,
    code VARCHAR(20) NOT NULL,
    name VARCHAR(100) NOT NULL,
    max_score NUMERIC(5,2) NOT NULL,
    min_score NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    max_deduction NUMERIC(5,2),
    field_order INT NOT NULL DEFAULT 1,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif', 'Arsip')),
    description TEXT,
    UNIQUE (rubric_version_id, code)
);

CREATE TABLE IF NOT EXISTS rubric_criteria (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rubric_field_id UUID NOT NULL REFERENCES rubric_fields(id) ON DELETE CASCADE,
    code VARCHAR(40),
    name VARCHAR(150) NOT NULL,
    description TEXT,
    max_deduction NUMERIC(5,2),
    sort_order INT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS deduction_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    criterion_id UUID NOT NULL REFERENCES rubric_criteria(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    error_grade VARCHAR(30) DEFAULT 'Jali' CHECK (error_grade IN ('Jali', 'Khafi', 'Umum', 'Kecil', 'Sedang', 'Besar')),
    deduction_points NUMERIC(5,2) NOT NULL DEFAULT 0.50,
    max_deduction NUMERIC(5,2),
    method_type VARCHAR(40) NOT NULL DEFAULT 'Pengurangan tetap' CHECK (method_type IN ('Pengurangan tetap', 'Pengurangan berbobot'))
);

CREATE TABLE IF NOT EXISTS error_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    rubric_field_id UUID REFERENCES rubric_fields(id) ON DELETE SET NULL,
    criterion_id UUID REFERENCES rubric_criteria(id) ON DELETE SET NULL,
    deduction_rule_id UUID REFERENCES deduction_rules(id) ON DELETE SET NULL,
    code VARCHAR(20) NOT NULL,
    name VARCHAR(150) NOT NULL,
    scope VARCHAR(150),
    default_deduction NUMERIC(4,2) NOT NULL DEFAULT 0.50,
    max_deduction NUMERIC(5,2),
    method_type VARCHAR(40) NOT NULL DEFAULT 'Pengurangan tetap',
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    sort_order INT NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS competition_rule_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
    branch_name VARCHAR(150),
    rubric_version_id UUID NOT NULL REFERENCES rubric_versions(id) ON DELETE RESTRICT,
    tie_break_order TEXT[] NOT NULL DEFAULT ARRAY['total', 'Tajwid', 'Lagu', 'Fashahah'],
    quota_per_stage JSONB NOT NULL DEFAULT '{"Penyisihan": 3, "Final": 3}'::jsonb,
    official_source TEXT,
    is_verified_official BOOLEAN NOT NULL DEFAULT false,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Draft', 'Validasi', 'Aktif', 'Arsip')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, branch_id)
);

-- 9. JUDGE ASSIGNMENTS & ASSESSMENTS
CREATE TABLE IF NOT EXISTS judge_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    stage_id UUID NOT NULL REFERENCES stages(id) ON DELETE CASCADE,
    branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
    level_id UUID REFERENCES levels(id) ON DELETE SET NULL,
    level_name VARCHAR(150),
    rubric_field_id UUID REFERENCES rubric_fields(id) ON DELETE CASCADE,
    judge_field VARCHAR(150),
    judge_profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, stage_id, judge_profile_id, rubric_field_id)
);

CREATE TABLE IF NOT EXISTS judge_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    stage_participation_id UUID NOT NULL REFERENCES stage_participations(id) ON DELETE CASCADE,
    assigned_maqra_id UUID NOT NULL REFERENCES assigned_maqras(id) ON DELETE RESTRICT,
    judge_profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    rubric_version_id UUID NOT NULL REFERENCES rubric_versions(id) ON DELETE RESTRICT,
    status VARCHAR(30) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('not_started', 'in_progress', 'finalized')),
    total_deductions NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    final_score NUMERIC(5,2) NOT NULL DEFAULT 100.00 CHECK (final_score >= 0 AND final_score <= 100),
    field_scores JSONB DEFAULT '{}'::jsonb,
    error_counts JSONB DEFAULT '{}'::jsonb,
    annotations JSONB DEFAULT '[]'::jsonb,
    -- Jumlah coretan (dihitung otomatis). Lihat migrasi 20261125_annotation_count.sql
    annotation_count INTEGER GENERATED ALWAYS AS (
        CASE WHEN jsonb_typeof(annotations) = 'array' THEN jsonb_array_length(annotations) ELSE 0 END
    ) STORED,
    is_locked BOOLEAN NOT NULL DEFAULT false,
    reopened_at TIMESTAMPTZ,
    reopened_by UUID REFERENCES profiles(id),
    reopen_reason TEXT,
    finalized_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stage_participation_id, assigned_maqra_id, judge_profile_id)
);

-- 10. STAGE RESULT SNAPSHOTS (Permanent Audited Final Results)
CREATE TABLE IF NOT EXISTS stage_result_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    stage_id UUID NOT NULL REFERENCES stages(id) ON DELETE RESTRICT,
    branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    quota INT NOT NULL,
    rubric_version_id UUID REFERENCES rubric_versions(id),
    tie_break_rule_used TEXT NOT NULL,
    finalized_by UUID NOT NULL REFERENCES profiles(id),
    rankings_snapshot JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. AUDIT LOGS (Append-Only Immutable Table)
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES profiles(id),
    actor_name VARCHAR(255) NOT NULL,
    action VARCHAR(100) NOT NULL,
    target VARCHAR(255) NOT NULL,
    summary TEXT NOT NULL,
    reason TEXT,
    outcome VARCHAR(20) NOT NULL CHECK (outcome IN ('Success', 'Failed', 'Warning')),
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. INDEXES (Optimized for Querying and Joins)
CREATE INDEX IF NOT EXISTS idx_participants_tenant_branch ON participants (tenant_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_stage_participations_lookup ON stage_participations (tenant_id, stage_id, status);
CREATE INDEX IF NOT EXISTS idx_judge_assessments_lookup ON judge_assessments (tenant_id, stage_participation_id, judge_profile_id);
CREATE INDEX IF NOT EXISTS idx_assigned_maqras_lookup ON assigned_maqras (stage_participation_id, question_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_time ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_competition_rules_lookup ON competition_rule_configs (tenant_id, branch_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stage_result_snapshots_unique_stage_branch ON stage_result_snapshots (tenant_id, stage_id, branch_id);

-- 13. DATA INTEGRITY & IMMUTABILITY TRIGGERS

-- 13A. Proteksi Imutabilitas Lembar Penilaian Final (Mencegah finalisasi/perubahan/penghapusan langsung di luar RPC resmi)
CREATE OR REPLACE FUNCTION public.enforce_judge_assessment_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'finalized' OR OLD.is_locked = true THEN
            RAISE EXCEPTION 'Pelanggaran Integritas: Lembar penilaian yang sudah berstatus final dan terkunci tidak dapat dihapus.';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF (NEW.status = 'finalized' OR NEW.is_locked = true) THEN
            IF COALESCE(current_setting('mtq.rpc_finalize_active', true), 'false') <> 'true' THEN
                RAISE EXCEPTION 'Pelanggaran Keamanan: Lembar penilaian tidak dapat langsung dibuat dalam status final/terkunci melalui Data API. Gunakan prosedur resmi finalize_judge_assessment.';
            END IF;
            NEW.is_locked := true;
            NEW.finalized_at := COALESCE(NEW.finalized_at, now());
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        -- Cegah perubahan identitas referensi utama
        IF NEW.tenant_id <> OLD.tenant_id
           OR NEW.stage_participation_id <> OLD.stage_participation_id
           OR NEW.assigned_maqra_id <> OLD.assigned_maqra_id
           OR NEW.judge_profile_id <> OLD.judge_profile_id THEN
            RAISE EXCEPTION 'Pelanggaran Integritas: Kolom identitas lembar penilaian (tenant, partisipasi babak, maqra, atau hakim) tidak dapat diubah.';
        END IF;

        -- Jika lembar nilai sudah final atau terkunci, tolak semua UPDATE langsung kecuali melalui RPC reopen_judge_assessment
        IF (OLD.status = 'finalized' OR OLD.is_locked = true) THEN
            IF COALESCE(current_setting('mtq.rpc_reopen_active', true), 'false') <> 'true' THEN
                RAISE EXCEPTION 'Pelanggaran Keamanan: Lembar penilaian yang sudah final bersifat terkunci (read-only). Pembukaan kembali hanya dapat dilakukan oleh Administrator melalui prosedur resmi reopen_judge_assessment dengan alasan audit.';
            END IF;
        END IF;

        -- Cegah transisi status ke finalized atau penguncian langsung di luar RPC finalize_judge_assessment
        IF (OLD.status <> 'finalized' AND NOT OLD.is_locked)
           AND (NEW.status = 'finalized' OR NEW.is_locked = true) THEN
            IF COALESCE(current_setting('mtq.rpc_finalize_active', true), 'false') <> 'true' THEN
                RAISE EXCEPTION 'Pelanggaran Keamanan: Finalisasi dan penguncian lembar penilaian hanya dapat dilakukan melalui fungsi RPC resmi finalize_judge_assessment.';
            END IF;
            NEW.is_locked := true;
            NEW.finalized_at := COALESCE(NEW.finalized_at, now());
        END IF;

        NEW.updated_at := now();
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_judge_assessment_immutability ON judge_assessments;
CREATE TRIGGER trg_enforce_judge_assessment_immutability
    BEFORE INSERT OR UPDATE OR DELETE ON judge_assessments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_judge_assessment_immutability();

-- 13B. Proteksi Append-Only & Trusted Insert pada Audit Logs & Stage Result Snapshots
CREATE OR REPLACE FUNCTION public.enforce_append_only_records()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RAISE EXCEPTION 'Pelanggaran Integritas: Tabel % bersifat append-only (rekaman historis permanen) dan tidak dapat diubah atau dihapus.', TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_trusted_audit_log_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('mtq.rpc_audit_active', true), 'false') <> 'true' THEN
        RAISE EXCEPTION 'Pelanggaran Keamanan: Pencatatan audit_logs secara langsung melalui Data API ditolak. Catatan audit hanya dapat dibuat melalui fungsi RPC tepercaya.';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_trusted_insert ON audit_logs;
CREATE TRIGGER trg_audit_logs_trusted_insert
    BEFORE INSERT ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.enforce_trusted_audit_log_insert();

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.enforce_append_only_records();

CREATE OR REPLACE FUNCTION public.enforce_trusted_stage_snapshot_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('mtq.rpc_stage_finalize_active', true), 'false') <> 'true' THEN
        RAISE EXCEPTION 'Pelanggaran Keamanan: Pembuatan stage_result_snapshots secara langsung melalui Data API ditolak. Snapshot hasil resmi hanya dapat dibuat oleh transaksi advance_stage_qualifiers(...).';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stage_snapshots_trusted_insert ON stage_result_snapshots;
CREATE TRIGGER trg_stage_snapshots_trusted_insert
    BEFORE INSERT ON stage_result_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.enforce_trusted_stage_snapshot_insert();

DROP TRIGGER IF EXISTS trg_stage_snapshots_append_only ON stage_result_snapshots;
CREATE TRIGGER trg_stage_snapshots_append_only
    BEFORE UPDATE OR DELETE ON stage_result_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.enforce_append_only_records();

-- 13C. Proteksi Pengesahan Babak & Imutabilitas Babak Final (Blokir Bypass Data API pada tabel stages)
CREATE OR REPLACE FUNCTION public.enforce_stage_finalization_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rpc_stage_finalize BOOLEAN := COALESCE(current_setting('mtq.rpc_stage_finalize_active', true), 'false') = 'true';
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF (NEW.is_finalized = true OR NEW.status = 'Selesai' OR NEW.finalized_at IS NOT NULL OR NEW.finalized_by IS NOT NULL)
           AND NOT v_rpc_stage_finalize THEN
            RAISE EXCEPTION 'Pelanggaran Keamanan: Babak baru tidak dapat langsung dibuat dalam status selesai atau terfinalisasi tanpa prosedur pengesahan resmi.';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF OLD.is_finalized = true THEN
            RAISE EXCEPTION 'Pelanggaran Imutabilitas: Babak musabaqah yang sudah disahkan bersifat permanen dan tidak dapat dihapus.';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.is_finalized = true THEN
            RAISE EXCEPTION 'Pelanggaran Imutabilitas: Babak musabaqah yang sudah disahkan secara resmi terkunci dan tidak dapat dimodifikasi.';
        END IF;

        IF (
            NEW.is_finalized = true
            OR NEW.status = 'Selesai'
            OR NEW.finalized_at IS DISTINCT FROM OLD.finalized_at
            OR NEW.finalized_by IS DISTINCT FROM OLD.finalized_by
        ) AND NOT v_rpc_stage_finalize THEN
            RAISE EXCEPTION 'Pelanggaran Keamanan: Pengesahan babak secara langsung melalui Data API ditolak. Gunakan prosedur resmi advance_stage_qualifiers(...).';
        END IF;

        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_stage_finalization_integrity ON stages;
CREATE TRIGGER trg_enforce_stage_finalization_integrity
    BEFORE INSERT OR UPDATE OR DELETE ON stages
    FOR EACH ROW EXECUTE FUNCTION public.enforce_stage_finalization_integrity();

-- 13D. Proteksi Imutabilitas Historis Rubrik yang Sudah Dipakai Penilaian Final
CREATE OR REPLACE FUNCTION public.enforce_rubric_field_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rubric_id UUID;
    v_used_count INT;
BEGIN
    v_rubric_id := COALESCE(OLD.rubric_version_id, NEW.rubric_version_id);

    SELECT COUNT(*) INTO v_used_count
    FROM judge_assessments ja
    WHERE ja.rubric_version_id = v_rubric_id
      AND ja.status = 'finalized';

    IF v_used_count > 0 THEN
        RAISE EXCEPTION 'Pelanggaran Imutabilitas Historis: Struktur bidang rubrik ini telah digunakan pada % lembar penilaian final dan tidak dapat dimodifikasi. Buat versi rubrik baru.', v_used_count;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_rubric_field_immutability ON rubric_fields;
CREATE TRIGGER trg_enforce_rubric_field_immutability
    BEFORE UPDATE OR DELETE ON rubric_fields
    FOR EACH ROW EXECUTE FUNCTION public.enforce_rubric_field_immutability();

-- 14. ROW LEVEL SECURITY (RLS) POLICIES (LEAST PRIVILEGE — ZERO DUPLICATES)
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE kafilahs ENABLE ROW LEVEL SECURITY;
ALTER TABLE participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE stage_participations ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE assigned_maqras ENABLE ROW LEVEL SECURITY;
ALTER TABLE rubric_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE rubric_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE rubric_criteria ENABLE ROW LEVEL SECURITY;
ALTER TABLE deduction_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE error_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE competition_rule_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE judge_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE judge_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE stage_result_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE lottery_draw_logs ENABLE ROW LEVEL SECURITY;

-- Security Helper: Check if authenticated user is a verified platform superadmin
CREATE OR REPLACE FUNCTION is_superadmin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM profiles p
        WHERE p.id = auth.uid() AND p.role = 'superadmin'
    );
$$;

-- Security Helper: Get current user's profile role without recursive RLS evaluation
CREATE OR REPLACE FUNCTION get_my_profile_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT p.role::text FROM profiles p WHERE p.id = auth.uid();
$$;

-- Trigger Proteksi Role pada Profiles (Cegah Eskalasi Hak Akses Mandiri)
CREATE OR REPLACE FUNCTION public.enforce_profile_role_protection()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
        IF COALESCE(current_setting('mtq.rpc_role_admin_active', true), 'false') <> 'true'
           AND NOT is_superadmin()
           AND (auth.uid() IS NOT NULL OR COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon')) THEN
            RAISE EXCEPTION 'Pelanggaran Keamanan: Eskalasi atau perubahan peran (role) secara langsung melalui Data API ditolak.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_profile_role_protection ON profiles;
CREATE TRIGGER trg_enforce_profile_role_protection
    BEFORE UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_role_protection();

-- Security Helper: Get tenant memberships for authenticated user
CREATE OR REPLACE FUNCTION get_user_tenants()
RETURNS TABLE (tenant_id UUID) 
LANGUAGE sql 
STABLE 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
    SELECT tm.tenant_id FROM tenant_memberships tm
    WHERE tm.profile_id = auth.uid() AND tm.status = 'Aktif'
    UNION
    SELECT t.id FROM tenants t
    WHERE is_superadmin() AND t.id <> '00000000-0000-0000-0000-000000000000'::uuid;
$$;

-- Security Helper: Check if user is tenant admin or superadmin
CREATE OR REPLACE FUNCTION is_tenant_admin(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM tenant_memberships tm
        WHERE tm.tenant_id = p_tenant_id 
          AND tm.profile_id = auth.uid()
          AND tm.role IN ('admin', 'superadmin')
          AND tm.status = 'Aktif'
    ) OR is_superadmin();
$$;

-- Security Helper: Verify official judge assignment for a specific stage participation (Caller-restricted)
CREATE OR REPLACE FUNCTION is_assigned_judge(
    p_tenant_id UUID,
    p_stage_participation_id UUID,
    p_judge_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (
        auth.uid() IS NOT NULL
        AND (p_judge_id = auth.uid() OR is_tenant_admin(p_tenant_id))
        AND EXISTS (
            SELECT 1
            FROM stage_participations sp
            JOIN stages s ON s.id = sp.stage_id
            JOIN participants p ON p.id = sp.participant_id
            JOIN judge_assignments ja ON ja.stage_id = sp.stage_id
                 AND ja.tenant_id = sp.tenant_id
                 AND (ja.branch_id IS NULL OR ja.branch_id = p.branch_id OR ja.branch_id = s.branch_id)
            WHERE sp.id = p_stage_participation_id
              AND sp.tenant_id = p_tenant_id
              AND ja.judge_profile_id = p_judge_id
              AND ja.status = 'Aktif'
        )
    );
$$;

-- Bersihkan kebijakan lama dan buat kebijakan kanonik tunggal tanpa duplikasi
-- RLS: Tenants
DROP POLICY IF EXISTS "Users can view assigned tenants" ON tenants;
DROP POLICY IF EXISTS tenants_select_policy ON tenants;
CREATE POLICY tenants_select_policy ON tenants FOR SELECT
USING (id IN (SELECT get_user_tenants()) OR id = '00000000-0000-0000-0000-000000000000'::uuid);

DROP POLICY IF EXISTS tenants_insert_policy ON tenants;
CREATE POLICY tenants_insert_policy ON tenants FOR INSERT
WITH CHECK (is_superadmin());

DROP POLICY IF EXISTS "Superadmins and tenant admins can update tenant" ON tenants;
DROP POLICY IF EXISTS tenants_update_policy ON tenants;
CREATE POLICY tenants_update_policy ON tenants FOR UPDATE
USING (is_tenant_admin(id))
WITH CHECK (is_tenant_admin(id));

DROP POLICY IF EXISTS tenants_delete_policy ON tenants;
CREATE POLICY tenants_delete_policy ON tenants FOR DELETE
USING (is_superadmin() AND id <> '00000000-0000-0000-0000-000000000000'::uuid);

-- RLS: Profiles (Prevent self role-escalation without recursive subquery)
DROP POLICY IF EXISTS "Users can view profiles in same tenant" ON profiles;
DROP POLICY IF EXISTS profiles_select_policy ON profiles;
CREATE POLICY profiles_select_policy ON profiles FOR SELECT
USING (
    id = auth.uid()
    OR is_superadmin()
    OR id IN (
        SELECT tm.profile_id FROM tenant_memberships tm 
        WHERE tm.tenant_id IN (SELECT get_user_tenants())
    )
);

DROP POLICY IF EXISTS profiles_delete_policy ON profiles;
CREATE POLICY profiles_delete_policy ON profiles FOR DELETE
USING (
    id <> auth.uid()
    AND (
        is_superadmin()
        OR id IN (
            SELECT tm.profile_id FROM tenant_memberships tm
            WHERE is_tenant_admin(tm.tenant_id)
        )
    )
);

DROP POLICY IF EXISTS "Users can update own profile without escalating role" ON profiles;
DROP POLICY IF EXISTS profiles_update_policy ON profiles;
CREATE POLICY profiles_update_policy ON profiles FOR UPDATE
USING (id = auth.uid() OR is_superadmin())
WITH CHECK (
    (id = auth.uid() AND role = get_my_profile_role())
    OR is_superadmin()
);

-- RLS: Tenant Memberships
DROP POLICY IF EXISTS "Users can view memberships of their tenants" ON tenant_memberships;
DROP POLICY IF EXISTS tenant_memberships_select_policy ON tenant_memberships;
CREATE POLICY tenant_memberships_select_policy ON tenant_memberships FOR SELECT
USING (profile_id = auth.uid() OR tenant_id IN (SELECT get_user_tenants()));

DROP POLICY IF EXISTS "Tenant admins can manage tenant memberships" ON tenant_memberships;
DROP POLICY IF EXISTS tenant_memberships_admin_policy ON tenant_memberships;
CREATE POLICY tenant_memberships_admin_policy ON tenant_memberships FOR ALL
USING (is_tenant_admin(tenant_id))
WITH CHECK (is_tenant_admin(tenant_id));

-- RLS: Strict Tenant-Scoped Operational & Master Tables (NO system tenant leakage on operational tables)
DO $$
DECLARE
    t TEXT;
    strict_tenant_tables TEXT[] := ARRAY[
        'branches', 'levels', 'kafilahs', 'participants', 'questions',
        'assigned_maqras', 'lottery_draw_logs', 'error_categories', 'competition_rule_configs',
        'stage_participations', 'judge_assignments'
    ];
BEGIN
    FOREACH t IN ARRAY strict_tenant_tables
    LOOP
        -- Drop legacy human-readable policy names if present
        EXECUTE format('DROP POLICY IF EXISTS "Tenant members can view %s" ON %I', replace(t, '_', ' '), t);
        EXECUTE format('DROP POLICY IF EXISTS "Tenant admins can manage %s" ON %I', replace(t, '_', ' '), t);
        EXECUTE format('DROP POLICY IF EXISTS "Tenant members can view competition rules" ON %I', t);
        EXECUTE format('DROP POLICY IF EXISTS "Tenant admins can manage competition rules" ON %I', t);

        -- Drop and recreate canonical policies
        EXECUTE format('DROP POLICY IF EXISTS %I_select_policy ON %I', t, t);
        EXECUTE format('CREATE POLICY %I_select_policy ON %I FOR SELECT USING (tenant_id IN (SELECT get_user_tenants()))', t, t);

        EXECUTE format('DROP POLICY IF EXISTS %I_admin_policy ON %I', t, t);
        EXECUTE format('CREATE POLICY %I_admin_policy ON %I FOR ALL USING (is_tenant_admin(tenant_id)) WITH CHECK (is_tenant_admin(tenant_id))', t, t);
    END LOOP;
END;
$$;

-- RLS: Stages (Granular policies to block direct ratification bypass via Data API)
DROP POLICY IF EXISTS "Tenant members can view stages" ON stages;
DROP POLICY IF EXISTS "Tenant admins can manage stages" ON stages;
DROP POLICY IF EXISTS stages_admin_policy ON stages;
DROP POLICY IF EXISTS stages_select_policy ON stages;
DROP POLICY IF EXISTS stages_insert_policy ON stages;
DROP POLICY IF EXISTS stages_update_policy ON stages;
DROP POLICY IF EXISTS stages_delete_policy ON stages;

CREATE POLICY stages_select_policy ON stages FOR SELECT
USING (tenant_id IN (SELECT get_user_tenants()));

CREATE POLICY stages_insert_policy ON stages FOR INSERT
WITH CHECK (
    is_tenant_admin(tenant_id)
    AND is_finalized = false
    AND status <> 'Selesai'
);

CREATE POLICY stages_update_policy ON stages FOR UPDATE
USING (
    is_tenant_admin(tenant_id)
    AND is_finalized = false
)
WITH CHECK (
    is_tenant_admin(tenant_id)
    AND (
        (is_finalized = false AND status <> 'Selesai')
        OR COALESCE(current_setting('mtq.rpc_stage_finalize_active', true), 'false') = 'true'
    )
);

CREATE POLICY stages_delete_policy ON stages FOR DELETE
USING (
    is_tenant_admin(tenant_id)
    AND is_finalized = false
);

-- RLS: Rubric Hierarchy (Allows reading National System Templates 00000000-0000-0000-0000-000000000000)
DROP POLICY IF EXISTS "Tenant members can view rubric versions" ON rubric_versions;
DROP POLICY IF EXISTS "Tenant admins can manage rubric versions" ON rubric_versions;
DROP POLICY IF EXISTS rubric_versions_select_policy ON rubric_versions;
DROP POLICY IF EXISTS rubric_versions_admin_policy ON rubric_versions;

CREATE POLICY rubric_versions_select_policy ON rubric_versions FOR SELECT
USING (tenant_id IN (SELECT get_user_tenants()) OR tenant_id = '00000000-0000-0000-0000-000000000000'::uuid);

CREATE POLICY rubric_versions_admin_policy ON rubric_versions FOR ALL
USING (is_tenant_admin(tenant_id))
WITH CHECK (is_tenant_admin(tenant_id));

DROP POLICY IF EXISTS "Tenant members can view rubric fields" ON rubric_fields;
DROP POLICY IF EXISTS "Tenant admins can manage rubric fields" ON rubric_fields;
DROP POLICY IF EXISTS rubric_fields_select_policy ON rubric_fields;
DROP POLICY IF EXISTS rubric_fields_admin_policy ON rubric_fields;

CREATE POLICY rubric_fields_select_policy ON rubric_fields FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM rubric_versions rv
        WHERE rv.id = rubric_fields.rubric_version_id
          AND (rv.tenant_id IN (SELECT get_user_tenants()) OR rv.tenant_id = '00000000-0000-0000-0000-000000000000'::uuid)
    )
);

CREATE POLICY rubric_fields_admin_policy ON rubric_fields FOR ALL
USING (
    EXISTS (
        SELECT 1 FROM rubric_versions rv
        WHERE rv.id = rubric_fields.rubric_version_id
          AND is_tenant_admin(rv.tenant_id)
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM rubric_versions rv
        WHERE rv.id = rubric_fields.rubric_version_id
          AND is_tenant_admin(rv.tenant_id)
    )
);

DROP POLICY IF EXISTS rubric_criteria_select_policy ON rubric_criteria;
DROP POLICY IF EXISTS rubric_criteria_admin_policy ON rubric_criteria;

CREATE POLICY rubric_criteria_select_policy ON rubric_criteria FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM rubric_fields rf
        JOIN rubric_versions rv ON rv.id = rf.rubric_version_id
        WHERE rf.id = rubric_criteria.rubric_field_id
          AND (rv.tenant_id IN (SELECT get_user_tenants()) OR rv.tenant_id = '00000000-0000-0000-0000-000000000000'::uuid)
    )
);

CREATE POLICY rubric_criteria_admin_policy ON rubric_criteria FOR ALL
USING (
    EXISTS (
        SELECT 1 FROM rubric_fields rf
        JOIN rubric_versions rv ON rv.id = rf.rubric_version_id
        WHERE rf.id = rubric_criteria.rubric_field_id
          AND is_tenant_admin(rv.tenant_id)
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM rubric_fields rf
        JOIN rubric_versions rv ON rv.id = rf.rubric_version_id
        WHERE rf.id = rubric_criteria.rubric_field_id
          AND is_tenant_admin(rv.tenant_id)
    )
);

DROP POLICY IF EXISTS deduction_rules_select_policy ON deduction_rules;
DROP POLICY IF EXISTS deduction_rules_admin_policy ON deduction_rules;

CREATE POLICY deduction_rules_select_policy ON deduction_rules FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM rubric_criteria rc
        JOIN rubric_fields rf ON rf.id = rc.rubric_field_id
        JOIN rubric_versions rv ON rv.id = rf.rubric_version_id
        WHERE rc.id = deduction_rules.criterion_id
          AND (rv.tenant_id IN (SELECT get_user_tenants()) OR rv.tenant_id = '00000000-0000-0000-0000-000000000000'::uuid)
    )
);

CREATE POLICY deduction_rules_admin_policy ON deduction_rules FOR ALL
USING (
    EXISTS (
        SELECT 1 FROM rubric_criteria rc
        JOIN rubric_fields rf ON rf.id = rc.rubric_field_id
        JOIN rubric_versions rv ON rv.id = rf.rubric_version_id
        WHERE rc.id = deduction_rules.criterion_id
          AND is_tenant_admin(rv.tenant_id)
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM rubric_criteria rc
        JOIN rubric_fields rf ON rf.id = rc.rubric_field_id
        JOIN rubric_versions rv ON rv.id = rf.rubric_version_id
        WHERE rc.id = deduction_rules.criterion_id
          AND is_tenant_admin(rv.tenant_id)
    )
);

-- RLS: Judge Assessments (Least Privilege: NO Admin FOR ALL bypass; Judges only edit own assigned unlocked sheets)
DROP POLICY IF EXISTS "Tenant members can view judge_assessments" ON judge_assessments;
DROP POLICY IF EXISTS "Admins and assigned judges can view assessments" ON judge_assessments;
DROP POLICY IF EXISTS "Admins and assigned judges can view judge_assessments" ON judge_assessments;
DROP POLICY IF EXISTS "Assigned judges can insert unlocked assessments" ON judge_assessments;
DROP POLICY IF EXISTS "Assigned judges can insert unlocked judge_assessments" ON judge_assessments;
DROP POLICY IF EXISTS "Assigned judges can update own unlocked assessments" ON judge_assessments;
DROP POLICY IF EXISTS "Judges can update assigned unlocked judge_assessments" ON judge_assessments;
DROP POLICY IF EXISTS "Admins can manage assessments" ON judge_assessments;
DROP POLICY IF EXISTS "Admins can manage judge_assessments" ON judge_assessments;
DROP POLICY IF EXISTS judge_assessments_select_policy ON judge_assessments;
DROP POLICY IF EXISTS judge_assessments_insert_policy ON judge_assessments;
DROP POLICY IF EXISTS judge_assessments_update_policy ON judge_assessments;

CREATE POLICY judge_assessments_select_policy ON judge_assessments FOR SELECT
USING (
    is_tenant_admin(tenant_id)
    OR (
        judge_profile_id = auth.uid()
        AND tenant_id IN (SELECT get_user_tenants())
        AND is_assigned_judge(tenant_id, stage_participation_id, auth.uid())
    )
);

CREATE POLICY judge_assessments_insert_policy ON judge_assessments FOR INSERT
WITH CHECK (
    judge_profile_id = auth.uid()
    AND is_locked = false
    AND status IN ('not_started', 'in_progress')
    AND tenant_id IN (SELECT get_user_tenants())
    AND is_assigned_judge(tenant_id, stage_participation_id, auth.uid())
);

CREATE POLICY judge_assessments_update_policy ON judge_assessments FOR UPDATE
USING (
    judge_profile_id = auth.uid() 
    AND is_locked = false 
    AND status <> 'finalized'
    AND tenant_id IN (SELECT get_user_tenants())
    AND is_assigned_judge(tenant_id, stage_participation_id, auth.uid())
)
WITH CHECK (
    judge_profile_id = auth.uid()
    AND is_locked = false
    AND status IN ('not_started', 'in_progress')
    AND tenant_id IN (SELECT get_user_tenants())
    AND is_assigned_judge(tenant_id, stage_participation_id, auth.uid())
);

-- RLS: Stage Result Snapshots & Audit Logs (Append-Only Immutable & Trusted RPC Insert Only)
DROP POLICY IF EXISTS "Tenant members can view snapshots" ON stage_result_snapshots;
DROP POLICY IF EXISTS "Tenant members can view stage_result_snapshots" ON stage_result_snapshots;
DROP POLICY IF EXISTS "Admins can insert stage result snapshots" ON stage_result_snapshots;
DROP POLICY IF EXISTS "Admins can insert stage_result_snapshots" ON stage_result_snapshots;
DROP POLICY IF EXISTS stage_result_snapshots_select_policy ON stage_result_snapshots;
DROP POLICY IF EXISTS stage_result_snapshots_insert_policy ON stage_result_snapshots;

CREATE POLICY stage_result_snapshots_select_policy ON stage_result_snapshots FOR SELECT
USING (tenant_id IN (SELECT get_user_tenants()));

CREATE POLICY stage_result_snapshots_insert_policy ON stage_result_snapshots FOR INSERT
WITH CHECK (
    COALESCE(current_setting('mtq.rpc_stage_finalize_active', true), 'false') = 'true'
    AND is_tenant_admin(tenant_id)
);

DROP POLICY IF EXISTS "Tenant members can view audit logs" ON audit_logs;
DROP POLICY IF EXISTS "Tenant members can view audit_logs" ON audit_logs;
DROP POLICY IF EXISTS "System and admins can append audit logs" ON audit_logs;
DROP POLICY IF EXISTS "System and admins can append audit_logs" ON audit_logs;
DROP POLICY IF EXISTS audit_logs_select_policy ON audit_logs;
DROP POLICY IF EXISTS audit_logs_insert_policy ON audit_logs;

CREATE POLICY audit_logs_select_policy ON audit_logs FOR SELECT
USING (tenant_id IN (SELECT get_user_tenants()));

CREATE POLICY audit_logs_insert_policy ON audit_logs FOR INSERT
WITH CHECK (
    COALESCE(current_setting('mtq.rpc_audit_active', true), 'false') = 'true'
    AND tenant_id IN (SELECT get_user_tenants())
    AND actor_id = auth.uid()
);

-- 15. STORED PROCEDURES / RPC FUNCTIONS (ATOMIC & HARDENED)

-- RPC 0: Mesin Perhitungan Nilai Resmi Server (Server-Authoritative Scoring Engine — P0-01)
CREATE OR REPLACE FUNCTION public.calculate_assessment_score_sql(
    p_tenant_id UUID,
    p_rubric_version_id UUID,
    p_error_counts JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rubric RECORD;
    v_field RECORD;
    v_cat RECORD;
    v_cat_key TEXT;
    v_count_val TEXT;
    v_count NUMERIC;
    v_target_field_name TEXT;
    v_field_max_deduction NUMERIC;
    v_deduction NUMERIC;
    v_rule_deduction_points NUMERIC;
    v_rule_max_deduction NUMERIC;
    v_crit_id UUID;
    v_crit_max_deduction NUMERIC;
    v_unit_deduction NUMERIC;
    v_raw_deduction NUMERIC;
    v_crit_deductions JSONB := '{}'::jsonb;
    v_field_deductions JSONB := '{}'::jsonb;
    v_field_scores JSONB := '{}'::jsonb;
    v_deductions JSONB := '{}'::jsonb;
    v_total_deductions NUMERIC := 0.00;
    v_final_score NUMERIC := 0.00;
    v_cur_crit_ded NUMERIC;
    v_allowed_crit NUMERIC;
    v_field_score NUMERIC;
BEGIN
    SELECT * INTO v_rubric FROM rubric_versions WHERE id = p_rubric_version_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Rubrik penilaian tidak ditemukan di database.';
    END IF;

    -- Inisialisasi bidang aktif
    FOR v_field IN
        SELECT * FROM rubric_fields
        WHERE rubric_version_id = p_rubric_version_id
          AND status = 'Aktif'
        ORDER BY field_order ASC
    LOOP
        v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_field.name], '0'::jsonb);
        v_field_scores := jsonb_set(v_field_scores, ARRAY[v_field.name], to_jsonb(v_field.max_score));
    END LOOP;

    -- Iterasi setiap entri error_counts
    IF p_error_counts IS NOT NULL AND jsonb_typeof(p_error_counts) = 'object' THEN
        FOR v_cat_key, v_count_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_error_counts)
        LOOP
            IF v_count_val IS NULL OR TRIM(v_count_val) = '' THEN
                CONTINUE;
            END IF;

            IF NOT (v_count_val ~ '^[0-9]+$') THEN
                RAISE EXCEPTION 'Jumlah kejadian kesalahan kategori % wajib berupa bilangan bulat non-negatif.', v_cat_key;
            END IF;

            v_count := v_count_val::numeric;
            IF v_count <= 0 THEN
                CONTINUE;
            END IF;

            -- Cari error_categories berdasarkan ID atau CODE pada tenant
            SELECT * INTO v_cat
            FROM error_categories
            WHERE tenant_id = p_tenant_id
              AND (id::text = v_cat_key OR code = v_cat_key)
              AND status = 'Aktif'
            LIMIT 1;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Kategori kesalahan % tidak ditemukan atau tidak berstatus aktif pada tenant ini.', v_cat_key;
            END IF;

            -- Resolusi bidang rubrik
            v_target_field_name := NULL;
            IF v_cat.rubric_field_id IS NOT NULL THEN
                SELECT name INTO v_target_field_name
                FROM rubric_fields
                WHERE id = v_cat.rubric_field_id
                  AND rubric_version_id = p_rubric_version_id
                  AND status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL AND v_cat.criterion_id IS NOT NULL THEN
                SELECT rf.name INTO v_target_field_name
                FROM rubric_criteria rc
                JOIN rubric_fields rf ON rf.id = rc.rubric_field_id
                WHERE rc.id = v_cat.criterion_id
                  AND rf.rubric_version_id = p_rubric_version_id
                  AND rf.status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL AND v_cat.deduction_rule_id IS NOT NULL THEN
                SELECT rf.name INTO v_target_field_name
                FROM deduction_rules dr
                JOIN rubric_criteria rc ON rc.id = dr.criterion_id
                JOIN rubric_fields rf ON rf.id = rc.rubric_field_id
                WHERE dr.id = v_cat.deduction_rule_id
                  AND rf.rubric_version_id = p_rubric_version_id
                  AND rf.status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL THEN
                SELECT name INTO v_target_field_name
                FROM rubric_fields
                WHERE rubric_version_id = p_rubric_version_id
                  AND status = 'Aktif'
                  AND (
                      LOWER(name) = LOWER(v_cat.name)
                      OR LOWER(code) = LOWER(v_cat.code)
                      OR (v_cat.scope IS NOT NULL AND LOWER(name) = LOWER(v_cat.scope))
                  )
                LIMIT 1;
            END IF;

            IF v_target_field_name IS NULL AND (v_rubric.code = 'RUBRIC-SENI-BACA-2025' OR v_rubric.name ILIKE '%Seni Baca%') THEN
                IF v_cat.name ILIKE '%tajwid%' OR v_cat.name ILIKE '%makharij%' OR v_cat.code IN ('tjw', 'mkh', 'idg') OR COALESCE(v_cat.scope, '') ILIKE '%tajwid%' THEN
                    v_target_field_name := 'Tajwid';
                ELSIF v_cat.name ILIKE '%fashahah%' OR v_cat.name ILIKE '%fasahah%' OR v_cat.name ILIKE '%waqf%' OR v_cat.code = 'fsh' OR COALESCE(v_cat.scope, '') ILIKE '%fashahah%' THEN
                    v_target_field_name := 'Fashahah';
                ELSIF v_cat.name ILIKE '%lagu%' OR v_cat.name ILIKE '%irama%' OR v_cat.code IN ('lag', 'lgu') OR COALESCE(v_cat.scope, '') ILIKE '%lagu%' THEN
                    v_target_field_name := 'Lagu';
                ELSIF v_cat.name ILIKE '%suara%' OR v_cat.name ILIKE '%vokal%' OR v_cat.code IN ('sua', 'sur') OR COALESCE(v_cat.scope, '') ILIKE '%suara%' THEN
                    v_target_field_name := 'Suara';
                END IF;
            END IF;

            IF v_target_field_name IS NULL THEN
                RAISE EXCEPTION 'Kategori kesalahan "%" belum terpetakan ke bidang rubrik aktif pada rubrik "%". Dilarang fallback ke bidang lain.', v_cat.name, v_rubric.name;
            END IF;

            -- Dapatkan besaran pengurangan per kejadian
            v_unit_deduction := v_cat.default_deduction;
            v_raw_deduction := ROUND(v_count * v_unit_deduction, 2);

            IF v_cat.deduction_rule_id IS NOT NULL THEN
                SELECT dr.deduction_points, dr.max_deduction
                INTO v_rule_deduction_points, v_rule_max_deduction
                FROM deduction_rules dr
                WHERE dr.id = v_cat.deduction_rule_id;

                IF FOUND THEN
                    IF v_rule_deduction_points IS NOT NULL THEN
                        v_unit_deduction := v_rule_deduction_points;
                        v_raw_deduction := ROUND(v_count * v_unit_deduction, 2);
                    END IF;
                    IF v_rule_max_deduction IS NOT NULL AND v_rule_max_deduction >= 0 THEN
                        v_raw_deduction := LEAST(v_raw_deduction, v_rule_max_deduction);
                    END IF;
                END IF;
            END IF;

            IF v_cat.max_deduction IS NOT NULL AND v_cat.max_deduction >= 0 THEN
                v_raw_deduction := LEAST(v_raw_deduction, v_cat.max_deduction);
            END IF;

            IF v_cat.criterion_id IS NOT NULL THEN
                SELECT rc.id, rc.max_deduction
                INTO v_crit_id, v_crit_max_deduction
                FROM rubric_criteria rc
                WHERE rc.id = v_cat.criterion_id;

                IF FOUND AND v_crit_max_deduction IS NOT NULL AND v_crit_max_deduction >= 0 THEN
                    v_cur_crit_ded := COALESCE((v_crit_deductions ->> v_crit_id::text)::numeric, 0.00);
                    v_allowed_crit := GREATEST(0.00, v_crit_max_deduction - v_cur_crit_ded);
                    v_raw_deduction := LEAST(v_raw_deduction, v_allowed_crit);
                    v_crit_deductions := jsonb_set(
                        v_crit_deductions,
                        ARRAY[v_crit_id::text],
                        to_jsonb(ROUND(v_cur_crit_ded + v_raw_deduction, 2))
                    );
                END IF;
            END IF;

            v_deductions := jsonb_set(v_deductions, ARRAY[v_cat_key], to_jsonb(v_raw_deduction));

            v_deduction := COALESCE((v_field_deductions ->> v_target_field_name)::numeric, 0.00) + v_raw_deduction;
            v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_target_field_name], to_jsonb(ROUND(v_deduction, 2)));
        END LOOP;
    END IF;

    -- Hitung nilai akhir per bidang dengan batasan min_score, max_score, dan max_deduction bidang
    v_total_deductions := 0.00;
    v_final_score := 0.00;

    FOR v_field IN
        SELECT * FROM rubric_fields
        WHERE rubric_version_id = p_rubric_version_id
          AND status = 'Aktif'
        ORDER BY field_order ASC
    LOOP
        v_deduction := COALESCE((v_field_deductions ->> v_field.name)::numeric, 0.00);
        v_field_max_deduction := COALESCE(v_field.max_deduction, (v_field.max_score - v_field.min_score));
        v_deduction := LEAST(v_deduction, v_field_max_deduction);
        v_deduction := ROUND(v_deduction, 2);

        v_field_score := GREATEST(v_field.min_score, LEAST(v_field.max_score, v_field.max_score - v_deduction));
        v_field_score := ROUND(v_field_score, 2);

        v_field_scores := jsonb_set(v_field_scores, ARRAY[v_field.name], to_jsonb(v_field_score));
        v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_field.name], to_jsonb(v_deduction));

        v_total_deductions := v_total_deductions + v_deduction;
        v_final_score := v_final_score + v_field_score;
    END LOOP;

    v_total_deductions := ROUND(v_total_deductions, 2);
    v_final_score := ROUND(v_final_score, 2);

    RETURN jsonb_build_object(
        'final_score', v_final_score,
        'total_deductions', v_total_deductions,
        'field_scores', v_field_scores,
        'field_deductions', v_field_deductions,
        'deductions', v_deductions
    );
END;
$$;

-- RPC 1: Finalisasi & Penguncian Lembar Penilaian oleh Hakim Bertugas (Finalize Judge Assessment — P0-01 Server Authoritative)
CREATE OR REPLACE FUNCTION finalize_judge_assessment(
    p_assessment_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_assessment RECORD;
    v_sp RECORD;
    v_stage RECORD;
    v_calc JSONB;
    v_required_units INT;
    v_finalized_units INT;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Permintaan tidak memiliki sesi autentikasi.';
    END IF;

    SELECT * INTO v_assessment FROM judge_assessments WHERE id = p_assessment_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Finalisasi ditolak: Lembar penilaian belum diinisialisasi di database.';
    END IF;

    IF v_assessment.judge_profile_id <> v_actor_id THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya hakim pemilik lembar penilaian yang berwenang mengunci nilai.';
    END IF;

    IF NOT is_assigned_judge(v_assessment.tenant_id, v_assessment.stage_participation_id, v_actor_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak terdaftar pada penugasan majelis hakim resmi (judge_assignments) untuk babak dan cabang peserta ini.';
    END IF;

    IF v_assessment.status = 'finalized' OR v_assessment.is_locked THEN
        RAISE EXCEPTION 'Lembar penilaian ini sudah berstatus final dan terkunci.';
    END IF;

    SELECT * INTO v_sp FROM stage_participations WHERE id = v_assessment.stage_participation_id;
    SELECT * INTO v_stage FROM stages WHERE id = v_sp.stage_id;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Finalisasi ditolak: Babak musabaqah ini telah ditutup/disahkan.';
    END IF;

    -- P0-01: Hitung ulang nilai resmi secara otoritatif dari error_counts mentah & rubrik database
    v_calc := calculate_assessment_score_sql(
        v_assessment.tenant_id,
        v_assessment.rubric_version_id,
        COALESCE(v_assessment.error_counts, '{}'::jsonb)
    );

    -- Aktifkan flag transaksi lokal agar trigger imutabilitas mengizinkan finalisasi & audit resmi
    PERFORM set_config('mtq.rpc_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- Kunci lembar penilaian dan simpan hasil perhitungan server resmi
    UPDATE judge_assessments
    SET status = 'finalized',
        is_locked = true,
        final_score = (v_calc ->> 'final_score')::numeric,
        total_deductions = (v_calc ->> 'total_deductions')::numeric,
        field_scores = (v_calc -> 'field_scores'),
        finalized_at = v_now,
        updated_at = v_now
    WHERE id = p_assessment_id;

    -- Hitung total kombinasi wajib (assigned_maqras x assigned_judges) untuk peserta ini
    SELECT COUNT(*) INTO v_required_units
    FROM assigned_maqras am
    CROSS JOIN (
        SELECT DISTINCT ja.judge_profile_id
        FROM judge_assignments ja
        JOIN participants p ON p.id = v_sp.participant_id
        WHERE ja.tenant_id = v_sp.tenant_id
          AND ja.stage_id = v_sp.stage_id
          AND (ja.branch_id IS NULL OR ja.branch_id = p.branch_id OR ja.branch_id = v_stage.branch_id)
          AND ja.status = 'Aktif'
    ) req_judges
    WHERE am.stage_participation_id = v_sp.id;

    SELECT COUNT(*) INTO v_finalized_units
    FROM assigned_maqras am
    JOIN judge_assessments jass
         ON jass.stage_participation_id = am.stage_participation_id
        AND jass.assigned_maqra_id = am.id
        AND jass.status = 'finalized'
        AND jass.is_locked = true
    WHERE am.stage_participation_id = v_sp.id;

    -- Perbarui status progres stage_participations
    UPDATE stage_participations
    SET status = CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN 'Lengkap'
            WHEN v_finalized_units > 0 THEN 'Menunggu Hakim Lain'
            ELSE 'Berlangsung'
        END,
        finalized_at = CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN v_now
            ELSE finalized_at
        END,
        updated_at = v_now
    WHERE id = v_sp.id;

    SELECT * INTO v_actor FROM profiles WHERE id = v_actor_id;

    INSERT INTO audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_assessment.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Dewan Hakim') || ' (judge)',
        'ASSESSMENT_FINALIZED',
        'Assessment ID: ' || p_assessment_id::text,
        'Finalisasi dan penguncian lembar penilaian dengan nilai akhir ' || v_assessment.final_score::text,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Lembar penilaian berhasil dikunci dan difinalisasi secara permanen.',
        'participant_stage_status', CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN 'Lengkap'
            ELSE 'Menunggu Hakim Lain'
        END
    );
END;
$$;

-- RPC 2: Buka Kembali Penilaian Final (Reopen Assessment — Admin Only)
CREATE OR REPLACE FUNCTION reopen_judge_assessment(
    p_assessment_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_assessment RECORD;
    v_sp RECORD;
    v_stage RECORD;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Permintaan tidak memiliki sesi autentikasi.';
    END IF;

    IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 5 THEN
        RAISE EXCEPTION 'Alasan pembukaan kembali lembar nilai wajib diisi minimal 5 karakter untuk rekaman audit trail.';
    END IF;

    SELECT * INTO v_assessment FROM judge_assessments WHERE id = p_assessment_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Lembar penilaian dengan ID tersebut tidak ditemukan.';
    END IF;

    IF v_assessment.status <> 'finalized' THEN
        RAISE EXCEPTION 'Lembar penilaian belum berstatus final.';
    END IF;

    IF NOT is_tenant_admin(v_assessment.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator atau Superadmin yang berwenang membuka kembali penilaian final.';
    END IF;

    SELECT * INTO v_sp FROM stage_participations WHERE id = v_assessment.stage_participation_id;
    SELECT * INTO v_stage FROM stages WHERE id = v_sp.stage_id;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Pembukaan kembali ditolak: Babak musabaqah ini sudah disahkan secara resmi.';
    END IF;

    SELECT * INTO v_actor FROM profiles WHERE id = v_actor_id;

    -- Aktifkan flag transaksi lokal agar trigger imutabilitas mengizinkan pembukaan kunci & audit resmi
    PERFORM set_config('mtq.rpc_reopen_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- Update status kembali ke in_progress dan lepaskan kunci
    UPDATE judge_assessments
    SET status = 'in_progress',
        is_locked = false,
        reopened_at = now(),
        reopened_by = v_actor_id,
        reopen_reason = TRIM(p_reason),
        updated_at = now()
    WHERE id = p_assessment_id;

    -- Kembalikan status partisipasi babak jika sebelumnya Lengkap
    UPDATE stage_participations
    SET status = 'Berlangsung',
        updated_at = now()
    WHERE id = v_assessment.stage_participation_id
      AND status = 'Lengkap';

    -- Catat immutable audit log
    INSERT INTO audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome)
    VALUES (
        v_assessment.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'ASSESSMENT_REOPENED',
        'Assessment ID: ' || p_assessment_id::text,
        'Pembukaan kembali lembar penilaian final dengan skor sebelum koreksi: ' || v_assessment.final_score::text,
        TRIM(p_reason),
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Lembar penilaian berhasil dibuka kembali. Dewan hakim dapat mengoreksi nilai.'
    );
END;
$$;

-- RPC 3: Pengesahan Babak & Pelolosan Kualifikasi Atomik (Advance Stage Qualifiers — Server-Calculated Scores)
CREATE OR REPLACE FUNCTION advance_stage_qualifiers(
    p_stage_id UUID,
    p_next_stage_id UUID,
    p_qualified_participant_ids UUID[],
    p_override_reasons JSONB DEFAULT '{}'::jsonb,
    p_rankings_snapshot JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_stage RECORD;
    v_next_stage stages%ROWTYPE;
    v_rule competition_rule_configs%ROWTYPE;
    v_pid UUID;
    v_override_key TEXT;
    v_override_val TEXT;
    v_participation_count INT;
    v_qualified_count INT;
    v_assigned_judges_count INT;
    v_unassigned_maqra_count INT;
    v_incomplete_count INT;
    v_invalid_participant_count INT;
    v_unjustified_override_count INT;
    v_tie_break_fields TEXT[];
    v_crit_1 TEXT;
    v_crit_2 TEXT;
    v_crit_3 TEXT;
    v_crit_4 TEXT;
    v_authoritative_snapshot JSONB;
    v_now TIMESTAMPTZ := now();
BEGIN
    -- 1. Validasi sesi autentikasi
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    -- 2. Validasi babak asal ada dan belum difinalisasi
    SELECT * INTO v_stage FROM stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Babak ini sudah pernah difinalisasi sebelumnya.';
    END IF;

    -- 3. Validasi hak akses admin pada tenant terkait
    IF NOT is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki wewenang administrator pada tenant ini.';
    END IF;

    SELECT * INTO v_actor FROM profiles WHERE id = v_actor_id;

    -- 4. Pastikan terdapat peserta terdaftar pada babak ini
    SELECT COUNT(*) INTO v_participation_count
    FROM stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    IF v_participation_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Tidak ada peserta terdaftar pada babak ini.';
    END IF;

    -- 5. Validasi kuota kelulusan
    v_qualified_count := COALESCE(array_length(p_qualified_participant_ids, 1), 0);
    IF v_stage.qualification_quota <= 0 THEN
        RAISE EXCEPTION 'Kuota kelulusan pada babak ini tidak valid.';
    END IF;
    IF v_qualified_count > v_stage.qualification_quota THEN
        RAISE EXCEPTION 'Jumlah peserta yang diloloskan (%) melebihi kuota babak (%).', v_qualified_count, v_stage.qualification_quota;
    END IF;

    -- 6. Validasi alasan override manual (jika diberikan, wajib minimal 5 karakter)
    IF p_override_reasons IS NOT NULL AND jsonb_typeof(p_override_reasons) = 'object' THEN
        FOR v_override_key, v_override_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_override_reasons)
        LOOP
            IF v_override_val IS NULL OR LENGTH(TRIM(v_override_val)) < 5 THEN
                RAISE EXCEPTION 'Pengesahan babak ditolak: Alasan override manual untuk peserta % wajib diisi minimal 5 karakter.', v_override_key;
            END IF;
        END LOOP;
    END IF;

    -- 7. Validasi bahwa penugasan majelis hakim resmi tersedia untuk babak & cabang ini
    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_assigned_judges_count
    FROM judge_assignments ja
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
      AND ja.status = 'Aktif';

    IF v_assigned_judges_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Belum ada penugasan majelis hakim resmi (judge_assignments) pada babak ini.';
    END IF;

    -- 8. Validasi seluruh peserta yang diloloskan berasal dari babak & cabang yang benar
    IF v_qualified_count > 0 THEN
        SELECT COUNT(*) INTO v_invalid_participant_count
        FROM unnest(p_qualified_participant_ids) AS q_pid
        LEFT JOIN stage_participations sp
               ON sp.participant_id = q_pid
              AND sp.stage_id = p_stage_id
              AND sp.tenant_id = v_stage.tenant_id
        LEFT JOIN participants p
               ON p.id = q_pid
              AND p.tenant_id = v_stage.tenant_id
        WHERE sp.id IS NULL
           OR (v_stage.branch_id IS NOT NULL AND p.branch_id <> v_stage.branch_id);

        IF v_invalid_participant_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Terdapat peserta lolos yang tidak terdaftar pada babak atau cabang lomba ini.';
        END IF;
    END IF;

    -- 9. Validasi seluruh peserta pada babak ini telah memiliki minimal 1 penetapan maqra (assigned_maqras)
    SELECT COUNT(*) INTO v_unassigned_maqra_count
    FROM stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND NOT EXISTS (
          SELECT 1 FROM assigned_maqras am
          WHERE am.stage_participation_id = sp.id
            AND am.tenant_id = v_stage.tenant_id
      );

    IF v_unassigned_maqra_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang belum memiliki penetapan maqra pada babak ini.', v_unassigned_maqra_count;
    END IF;

    -- 10. Validasi seluruh kombinasi (peserta x assigned_maqras x hakim bertugas) telah berstatus finalized & terkunci
    SELECT COUNT(*) INTO v_incomplete_count
    FROM stage_participations sp
    JOIN assigned_maqras am
      ON am.stage_participation_id = sp.id
     AND am.tenant_id = sp.tenant_id
    CROSS JOIN (
        SELECT DISTINCT ja.judge_profile_id
        FROM judge_assignments ja
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
          AND ja.status = 'Aktif'
    ) req_judges
    LEFT JOIN judge_assessments jass
           ON jass.stage_participation_id = sp.id
          AND jass.assigned_maqra_id = am.id
          AND jass.judge_profile_id = req_judges.judge_profile_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND jass.id IS NULL;

    IF v_incomplete_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % lembar penilaian (peserta x maqra x hakim) yang belum difinalisasi.', v_incomplete_count;
    END IF;

    -- 11. Validasi babak lanjutan jika ada (harus dalam tenant dan cabang yang sama)
    IF p_next_stage_id IS NOT NULL THEN
        SELECT * INTO v_next_stage FROM stages WHERE id = p_next_stage_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Babak lanjutan tidak ditemukan.';
        END IF;
        IF v_next_stage.tenant_id <> v_stage.tenant_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian tenant: Babak lanjutan berada pada tenant berbeda.';
        END IF;
        IF v_stage.branch_id IS NOT NULL AND v_next_stage.branch_id IS NOT NULL AND v_next_stage.branch_id <> v_stage.branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Babak lanjutan berada pada cabang lomba berbeda.';
        END IF;
    END IF;

    -- Aktifkan flag transaksi resmi untuk stages, stage_result_snapshots, dan audit_logs
    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- Ambil konfigurasi urutan tie-break resmi cabang untuk perhitungan otoritatif di server (P1-06)
    SELECT * INTO v_rule
    FROM competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id)
    LIMIT 1;

    IF FOUND AND v_rule.tie_break_order IS NOT NULL THEN
        SELECT COALESCE(
            ARRAY(
                SELECT elem
                FROM unnest(v_rule.tie_break_order) AS elem
                WHERE LOWER(elem) <> 'total'
            ),
            ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara']
        ) INTO v_tie_break_fields;
    ELSE
        v_tie_break_fields := ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara'];
    END IF;

    v_crit_1 := v_tie_break_fields[1];
    v_crit_2 := v_tie_break_fields[2];
    v_crit_3 := v_tie_break_fields[3];
    v_crit_4 := v_tie_break_fields[4];

    -- 12A. Hitung nilai akhir resmi & tie-break per bidang (server-authoritative) langsung dari judge_assessments yang terfinalisasi di database
    WITH participant_scores AS (
        SELECT
            sp.id AS stage_participation_id,
            sp.participant_id,
            sp.lottery_number,
            ROUND(AVG(jass.final_score)::numeric, 2) AS computed_score,
            ROUND(AVG(
                CASE
                    WHEN v_crit_1 IS NOT NULL AND COALESCE(
                        jass.field_scores ->> v_crit_1,
                        CASE UPPER(v_crit_1)
                            WHEN 'TAJWID' THEN COALESCE(jass.field_scores ->> 'TJW', jass.field_scores ->> 'Tajwid')
                            WHEN 'FASHAHAH' THEN COALESCE(jass.field_scores ->> 'FSH', jass.field_scores ->> 'Fashahah')
                            WHEN 'LAGU' THEN COALESCE(jass.field_scores ->> 'LGU', jass.field_scores ->> 'LAG', jass.field_scores ->> 'Lagu')
                            WHEN 'SUARA' THEN COALESCE(jass.field_scores ->> 'SUR', jass.field_scores ->> 'SUA', jass.field_scores ->> 'Suara')
                            WHEN 'TAHFIZH' THEN COALESCE(jass.field_scores ->> 'THF', jass.field_scores ->> 'Tahfizh')
                            ELSE NULL
                        END
                    ) ~ '^-?[0-9]+(\.[0-9]+)?$'
                    THEN COALESCE(
                        jass.field_scores ->> v_crit_1,
                        CASE UPPER(v_crit_1)
                            WHEN 'TAJWID' THEN COALESCE(jass.field_scores ->> 'TJW', jass.field_scores ->> 'Tajwid')
                            WHEN 'FASHAHAH' THEN COALESCE(jass.field_scores ->> 'FSH', jass.field_scores ->> 'Fashahah')
                            WHEN 'LAGU' THEN COALESCE(jass.field_scores ->> 'LGU', jass.field_scores ->> 'LAG', jass.field_scores ->> 'Lagu')
                            WHEN 'SUARA' THEN COALESCE(jass.field_scores ->> 'SUR', jass.field_scores ->> 'SUA', jass.field_scores ->> 'Suara')
                            WHEN 'TAHFIZH' THEN COALESCE(jass.field_scores ->> 'THF', jass.field_scores ->> 'Tahfizh')
                            ELSE NULL
                        END
                    )::numeric
                    ELSE NULL
                END
            ), 2) AS crit_1_score,
            ROUND(AVG(
                CASE
                    WHEN v_crit_2 IS NOT NULL AND COALESCE(
                        jass.field_scores ->> v_crit_2,
                        CASE UPPER(v_crit_2)
                            WHEN 'TAJWID' THEN COALESCE(jass.field_scores ->> 'TJW', jass.field_scores ->> 'Tajwid')
                            WHEN 'FASHAHAH' THEN COALESCE(jass.field_scores ->> 'FSH', jass.field_scores ->> 'Fashahah')
                            WHEN 'LAGU' THEN COALESCE(jass.field_scores ->> 'LGU', jass.field_scores ->> 'LAG', jass.field_scores ->> 'Lagu')
                            WHEN 'SUARA' THEN COALESCE(jass.field_scores ->> 'SUR', jass.field_scores ->> 'SUA', jass.field_scores ->> 'Suara')
                            WHEN 'TAHFIZH' THEN COALESCE(jass.field_scores ->> 'THF', jass.field_scores ->> 'Tahfizh')
                            ELSE NULL
                        END
                    ) ~ '^-?[0-9]+(\.[0-9]+)?$'
                    THEN COALESCE(
                        jass.field_scores ->> v_crit_2,
                        CASE UPPER(v_crit_2)
                            WHEN 'TAJWID' THEN COALESCE(jass.field_scores ->> 'TJW', jass.field_scores ->> 'Tajwid')
                            WHEN 'FASHAHAH' THEN COALESCE(jass.field_scores ->> 'FSH', jass.field_scores ->> 'Fashahah')
                            WHEN 'LAGU' THEN COALESCE(jass.field_scores ->> 'LGU', jass.field_scores ->> 'LAG', jass.field_scores ->> 'Lagu')
                            WHEN 'SUARA' THEN COALESCE(jass.field_scores ->> 'SUR', jass.field_scores ->> 'SUA', jass.field_scores ->> 'Suara')
                            WHEN 'TAHFIZH' THEN COALESCE(jass.field_scores ->> 'THF', jass.field_scores ->> 'Tahfizh')
                            ELSE NULL
                        END
                    )::numeric
                    ELSE NULL
                END
            ), 2) AS crit_2_score,
            ROUND(AVG(
                CASE
                    WHEN v_crit_3 IS NOT NULL AND COALESCE(
                        jass.field_scores ->> v_crit_3,
                        CASE UPPER(v_crit_3)
                            WHEN 'TAJWID' THEN COALESCE(jass.field_scores ->> 'TJW', jass.field_scores ->> 'Tajwid')
                            WHEN 'FASHAHAH' THEN COALESCE(jass.field_scores ->> 'FSH', jass.field_scores ->> 'Fashahah')
                            WHEN 'LAGU' THEN COALESCE(jass.field_scores ->> 'LGU', jass.field_scores ->> 'LAG', jass.field_scores ->> 'Lagu')
                            WHEN 'SUARA' THEN COALESCE(jass.field_scores ->> 'SUR', jass.field_scores ->> 'SUA', jass.field_scores ->> 'Suara')
                            WHEN 'TAHFIZH' THEN COALESCE(jass.field_scores ->> 'THF', jass.field_scores ->> 'Tahfizh')
                            ELSE NULL
                        END
                    ) ~ '^-?[0-9]+(\.[0-9]+)?$'
                    THEN COALESCE(
                        jass.field_scores ->> v_crit_3,
                        CASE UPPER(v_crit_3)
                            WHEN 'TAJWID' THEN COALESCE(jass.field_scores ->> 'TJW', jass.field_scores ->> 'Tajwid')
                            WHEN 'FASHAHAH' THEN COALESCE(jass.field_scores ->> 'FSH', jass.field_scores ->> 'Fashahah')
                            WHEN 'LAGU' THEN COALESCE(jass.field_scores ->> 'LGU', jass.field_scores ->> 'LAG', jass.field_scores ->> 'Lagu')
                            WHEN 'SUARA' THEN COALESCE(jass.field_scores ->> 'SUR', jass.field_scores ->> 'SUA', jass.field_scores ->> 'Suara')
                            WHEN 'TAHFIZH' THEN COALESCE(jass.field_scores ->> 'THF', jass.field_scores ->> 'Tahfizh')
                            ELSE NULL
                        END
                    )::numeric
                    ELSE NULL
                END
            ), 2) AS crit_3_score,
            ROUND(AVG(
                CASE
                    WHEN v_crit_4 IS NOT NULL AND COALESCE(
                        jass.field_scores ->> v_crit_4,
                        CASE UPPER(v_crit_4)
                            WHEN 'TAJWID' THEN COALESCE(jass.field_scores ->> 'TJW', jass.field_scores ->> 'Tajwid')
                            WHEN 'FASHAHAH' THEN COALESCE(jass.field_scores ->> 'FSH', jass.field_scores ->> 'Fashahah')
                            WHEN 'LAGU' THEN COALESCE(jass.field_scores ->> 'LGU', jass.field_scores ->> 'LAG', jass.field_scores ->> 'Lagu')
                            WHEN 'SUARA' THEN COALESCE(jass.field_scores ->> 'SUR', jass.field_scores ->> 'SUA', jass.field_scores ->> 'Suara')
                            WHEN 'TAHFIZH' THEN COALESCE(jass.field_scores ->> 'THF', jass.field_scores ->> 'Tahfizh')
                            ELSE NULL
                        END
                    ) ~ '^-?[0-9]+(\.[0-9]+)?$'
                    THEN COALESCE(
                        jass.field_scores ->> v_crit_4,
                        CASE UPPER(v_crit_4)
                            WHEN 'TAJWID' THEN COALESCE(jass.field_scores ->> 'TJW', jass.field_scores ->> 'Tajwid')
                            WHEN 'FASHAHAH' THEN COALESCE(jass.field_scores ->> 'FSH', jass.field_scores ->> 'Fashahah')
                            WHEN 'LAGU' THEN COALESCE(jass.field_scores ->> 'LGU', jass.field_scores ->> 'LAG', jass.field_scores ->> 'Lagu')
                            WHEN 'SUARA' THEN COALESCE(jass.field_scores ->> 'SUR', jass.field_scores ->> 'SUA', jass.field_scores ->> 'Suara')
                            WHEN 'TAHFIZH' THEN COALESCE(jass.field_scores ->> 'THF', jass.field_scores ->> 'Tahfizh')
                            ELSE NULL
                        END
                    )::numeric
                    ELSE NULL
                END
            ), 2) AS crit_4_score,
            (
                SELECT (snap.elem ->> 'rank')::int
                FROM jsonb_array_elements(
                    CASE
                        WHEN p_rankings_snapshot IS NOT NULL AND jsonb_typeof(p_rankings_snapshot) = 'array'
                        THEN p_rankings_snapshot
                        ELSE '[]'::jsonb
                    END
                ) AS snap(elem)
                WHERE (snap.elem ->> 'participant_id') = sp.participant_id::text
                  AND (snap.elem ->> 'rank') ~ '^[0-9]+$'
                LIMIT 1
            ) AS client_tie_break_rank
        FROM stage_participations sp
        JOIN judge_assessments jass
          ON jass.stage_participation_id = sp.id
         AND jass.tenant_id = sp.tenant_id
         AND jass.status = 'finalized'
         AND jass.is_locked = true
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
        GROUP BY sp.id, sp.participant_id, sp.lottery_number
    ),
    ranked_scores AS (
        SELECT
            ps.stage_participation_id,
            ps.participant_id,
            ps.computed_score,
            ROW_NUMBER() OVER (
                ORDER BY
                    ps.computed_score DESC,
                    COALESCE(ps.crit_1_score, -1) DESC,
                    COALESCE(ps.crit_2_score, -1) DESC,
                    COALESCE(ps.crit_3_score, -1) DESC,
                    COALESCE(ps.crit_4_score, -1) DESC,
                    COALESCE(ps.client_tie_break_rank, 999999) ASC,
                    ps.lottery_number ASC NULLS LAST,
                    ps.participant_id ASC
            )::int AS authoritative_rank
        FROM participant_scores ps
    )
    UPDATE stage_participations sp
    SET final_score = rs.computed_score,
        rank = rs.authoritative_rank
    FROM ranked_scores rs
    WHERE sp.id = rs.stage_participation_id;

    -- 12B. Validasi 2 arah untuk override manual (P1-06):
    -- 1. Peserta di luar kuota yang diloloskan (rank > quota & qualified)
    -- 2. Peserta di dalam kuota yang digugurkan secara manual (rank <= quota & NOT qualified)
    SELECT COUNT(*) INTO v_unjustified_override_count
    FROM stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND (
          (sp.participant_id = ANY(p_qualified_participant_ids) AND sp.rank > v_stage.qualification_quota)
          OR
          (NOT (sp.participant_id = ANY(p_qualified_participant_ids)) AND sp.rank <= v_stage.qualification_quota)
      )
      AND LENGTH(TRIM(COALESCE(p_override_reasons ->> sp.participant_id::text, ''))) < 5;

    IF v_unjustified_override_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Setiap perubahan kelulusan terhadap peringkat kuota (meloloskan di luar kuota atau menggugurkan di dalam kuota) wajib disertai alasan override minimal 5 karakter.';
    END IF;

    -- 12C. Perbarui status kelulusan pada stage_participations babak asal
    UPDATE stage_participations sp
    SET is_qualified = (sp.participant_id = ANY(p_qualified_participant_ids)),
        status = 'Lengkap',
        qualification_reason = COALESCE(
            NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
            CASE WHEN sp.participant_id = ANY(p_qualified_participant_ids) THEN 'Lolos Kuota Peringkat' ELSE 'Tidak Masuk Kuota' END
        ),
        finalized_at = v_now,
        updated_at = v_now
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    -- 13. Perbarui status participants sesuai hasil babak
    UPDATE participants p
    SET status = CASE
        WHEN p.id = ANY(p_qualified_participant_ids) THEN
            CASE WHEN p_next_stage_id IS NOT NULL THEN 'Menunggu' ELSE 'Final' END
        ELSE 'Final'
    END,
    updated_at = v_now
    FROM stage_participations sp
    WHERE sp.participant_id = p.id
      AND sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    -- 14. Finalisasi babak saat ini & aktifkan babak berikutnya jika ada
    UPDATE stages
    SET is_finalized = true,
        status = 'Selesai',
        finalized_at = v_now,
        finalized_by = v_actor_id
    WHERE id = p_stage_id;

    IF p_next_stage_id IS NOT NULL THEN
        UPDATE stages
        SET status = 'Aktif'
        WHERE id = p_next_stage_id
          AND status = 'Menunggu';
    END IF;

    -- 15. Daftarkan peserta lolos ke stage_participations babak berikutnya (tanpa maqra palsu)
    IF p_next_stage_id IS NOT NULL AND v_qualified_count > 0 THEN
        FOREACH v_pid IN ARRAY p_qualified_participant_ids
        LOOP
            INSERT INTO stage_participations (
                tenant_id,
                participant_id,
                stage_id,
                lottery_number,
                status
            )
            SELECT
                v_stage.tenant_id,
                v_pid,
                p_next_stage_id,
                p.lottery_number,
                'Maqra Belum Ditetapkan'
            FROM participants p
            WHERE p.id = v_pid
              AND p.tenant_id = v_stage.tenant_id
            ON CONFLICT (tenant_id, stage_id, participant_id) DO NOTHING;
        END LOOP;
    END IF;

    -- 16. Susun snapshot peringkat resmi dari data terverifikasi server & simpan ke stage_result_snapshots
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'participant_id', sp.participant_id,
                'participant_name', p.name,
                'lottery_number', sp.lottery_number,
                'final_score', sp.final_score,
                'rank', sp.rank,
                'is_qualified', sp.is_qualified,
                'qualification_reason', sp.qualification_reason
            )
            ORDER BY sp.rank ASC
        ),
        '[]'::jsonb
    ) INTO v_authoritative_snapshot
    FROM stage_participations sp
    JOIN participants p ON p.id = sp.participant_id
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    SELECT * INTO v_rule
    FROM competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id)
    LIMIT 1;

    IF v_stage.branch_id IS NOT NULL THEN
        INSERT INTO stage_result_snapshots (
            tenant_id,
            stage_id,
            branch_id,
            quota,
            rubric_version_id,
            tie_break_rule_used,
            finalized_by,
            rankings_snapshot
        )
        VALUES (
            v_stage.tenant_id,
            p_stage_id,
            v_stage.branch_id,
            v_stage.qualification_quota,
            CASE WHEN FOUND AND v_rule.rubric_version_id IS NOT NULL THEN v_rule.rubric_version_id ELSE (SELECT id FROM rubric_versions WHERE tenant_id = v_stage.tenant_id LIMIT 1) END,
            CASE WHEN FOUND AND v_rule.tie_break_order IS NOT NULL THEN array_to_string(v_rule.tie_break_order, ' > ') ELSE 'total > Tajwid > Lagu > Fashahah' END,
            v_actor_id,
            v_authoritative_snapshot
        );
    END IF;

    -- 17. Catat immutable audit log melalui flag RPC resmi
    INSERT INTO audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_FINALIZED',
        'Babak: ' || v_stage.name,
        CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Pengesahan resmi babak ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' peserta lolos ke babak lanjutan.'
            ELSE
                'Pengesahan resmi hasil kejuaraan babak final ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' juara ditetapkan.'
        END,
        p_override_reasons::text,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Babak berhasil difinalisasi dan peserta lolos telah didaftarkan ke babak berikutnya.'
            ELSE
                'Hasil kejuaraan babak final berhasil disahkan dan dikunci secara permanen di database.'
        END,
        'rankings_snapshot', v_authoritative_snapshot
    );
END;
$$;

-- RPC 4: Pencatatan Audit Log Terotentikasi Khusus Admin (Trusted Admin Audit Log)
CREATE OR REPLACE FUNCTION append_admin_audit_log(
    p_tenant_id UUID,
    p_action TEXT,
    p_target TEXT,
    p_summary TEXT,
    p_reason TEXT DEFAULT NULL,
    p_outcome TEXT DEFAULT 'Success'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_clean_action TEXT;
    v_clean_outcome TEXT;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Permintaan tidak memiliki sesi autentikasi.';
    END IF;

    IF NOT is_tenant_admin(p_tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator atau Superadmin yang berwenang mencatat audit administrasi.';
    END IF;

    v_clean_action := UPPER(TRIM(COALESCE(p_action, '')));
    IF v_clean_action = '' THEN
        RAISE EXCEPTION 'Tindakan audit (action) wajib diisi.';
    END IF;

    IF v_clean_action IN (
        'ASSESSMENT_FINALIZED',
        'ASSESSMENT_REOPENED',
        'STAGE_FINALIZED',
        'CHAMPIONSHIP_FINALIZED',
        'INITIAL_SUPERADMIN_BOOTSTRAPPED'
    ) THEN
        RAISE EXCEPTION 'Pelanggaran Keamanan: Tindakan sistem % hanya dapat dicatat oleh prosedur transaksi utamanya.', v_clean_action;
    END IF;

    v_clean_outcome := CASE
        WHEN p_outcome IN ('Success', 'Failed', 'Warning') THEN p_outcome
        ELSE 'Success'
    END;

    SELECT * INTO v_actor FROM profiles WHERE id = v_actor_id;

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    INSERT INTO audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome)
    VALUES (
        p_tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        v_clean_action,
        LEFT(TRIM(COALESCE(p_target, '-')), 255),
        TRIM(COALESCE(p_summary, '-')),
        p_reason,
        v_clean_outcome
    );

    RETURN jsonb_build_object('success', true);
END;
$$;

-- RPC 5: Manajemen & Pemetaan Profil / Keanggotaan Tenant Terotorisasi (Admin / Superadmin)
CREATE OR REPLACE FUNCTION upsert_tenant_member_profile(
    p_tenant_id UUID,
    p_profile_id UUID,
    p_username TEXT,
    p_name TEXT,
    p_email TEXT,
    p_role TEXT,
    p_judge_category TEXT DEFAULT NULL,
    p_judge_field TEXT DEFAULT NULL,
    p_status TEXT DEFAULT 'Aktif'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_target_id UUID;
    v_auth_email TEXT;
    v_clean_role TEXT;
    v_clean_status TEXT;
    v_clean_username TEXT;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    IF p_tenant_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = p_tenant_id) THEN
        RAISE EXCEPTION 'Tenant tujuan tidak ditemukan atau tidak valid.';
    END IF;

    IF NOT is_tenant_admin(p_tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang dapat mengelola keanggotaan pengguna.';
    END IF;

    v_clean_role := LOWER(TRIM(COALESCE(p_role, 'judge')));
    IF v_clean_role NOT IN ('judge', 'admin', 'superadmin') THEN
        RAISE EXCEPTION 'Peran pengguna tidak valid: %', v_clean_role;
    END IF;

    IF v_clean_role = 'superadmin' AND NOT is_superadmin() THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Superadmin yang dapat menetapkan peran superadmin.';
    END IF;

    v_clean_status := CASE WHEN p_status = 'Nonaktif' THEN 'Nonaktif' ELSE 'Aktif' END;

    -- Prioritaskan pencarian di auth.users berdasarkan ID atau Email agar retry pasca-undangan selalu sinkron
    IF p_profile_id IS NOT NULL THEN
        SELECT u.id, u.email INTO v_target_id, v_auth_email
        FROM auth.users u
        WHERE u.id = p_profile_id
        LIMIT 1;
    END IF;

    IF v_target_id IS NULL AND NULLIF(TRIM(p_email), '') IS NOT NULL THEN
        SELECT u.id, u.email INTO v_target_id, v_auth_email
        FROM auth.users u
        WHERE LOWER(u.email) = LOWER(TRIM(p_email))
        LIMIT 1;
    END IF;

    -- Fallback ke tabel profiles jika sudah terpetakan sebelumnya
    IF v_target_id IS NULL THEN
        SELECT p.id, p.email INTO v_target_id, v_auth_email
        FROM public.profiles p
        WHERE (p_profile_id IS NOT NULL AND p.id = p_profile_id)
           OR (NULLIF(TRIM(p_email), '') IS NOT NULL AND LOWER(p.email) = LOWER(TRIM(p_email)))
           OR (NULLIF(TRIM(p_username), '') IS NOT NULL AND LOWER(p.username) = LOWER(TRIM(p_username)))
        LIMIT 1;
    END IF;

    IF v_target_id IS NULL THEN
        RAISE EXCEPTION 'AUTH_USER_NOT_FOUND: Pengguna (%) belum terdaftar di Supabase Auth (auth.users). Gunakan layanan undangan akun (Edge Function admin-provision-user) atau daftarkan email di Supabase Authentication terlebih dahulu.', COALESCE(NULLIF(TRIM(p_email), ''), NULLIF(TRIM(p_username), ''), 'tanpa-identitas');
    END IF;

    -- Cegah admin tenant biasa memodifikasi akun milik Superadmin
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_target_id AND role = 'superadmin') AND NOT is_superadmin() THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Administrator Tenant tidak memiliki wewenang untuk mengubah profil atau keanggotaan Superadmin.';
    END IF;

    v_clean_username := COALESCE(
        NULLIF(TRIM(p_username), ''),
        'user_' || SUBSTRING(v_target_id::text FROM 1 FOR 8)
    );

    IF EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE LOWER(p.username) = LOWER(v_clean_username)
          AND p.id <> v_target_id
    ) THEN
        v_clean_username := v_clean_username || '_' || SUBSTRING(v_target_id::text FROM 1 FOR 4);
    END IF;

    PERFORM set_config('mtq.rpc_role_admin_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    INSERT INTO public.profiles (id, username, name, email, role, updated_at)
    VALUES (
        v_target_id,
        v_clean_username,
        COALESCE(NULLIF(TRIM(p_name), ''), 'Pengguna MTQ'),
        COALESCE(NULLIF(TRIM(p_email), ''), v_auth_email),
        CASE WHEN is_superadmin() AND v_clean_role = 'superadmin' THEN 'superadmin'
             WHEN v_clean_role = 'admin' THEN 'admin'
             ELSE 'judge'
        END,
        now()
    )
    ON CONFLICT (id) DO UPDATE
    SET username = COALESCE(NULLIF(TRIM(EXCLUDED.username), ''), public.profiles.username),
        name = COALESCE(NULLIF(TRIM(EXCLUDED.name), ''), public.profiles.name),
        email = COALESCE(NULLIF(TRIM(EXCLUDED.email), ''), public.profiles.email),
        role = CASE
            WHEN public.profiles.role = 'superadmin' AND NOT is_superadmin() THEN 'superadmin'
            WHEN is_superadmin() AND v_clean_role = 'superadmin' THEN 'superadmin'
            WHEN public.profiles.role = 'admin' AND v_clean_role = 'judge' AND p_tenant_id <> (
                SELECT tm.tenant_id FROM public.tenant_memberships tm
                WHERE tm.profile_id = v_target_id AND tm.role = 'admin' AND tm.status = 'Aktif' LIMIT 1
            ) THEN 'admin'
            ELSE EXCLUDED.role
        END,
        updated_at = now();

    INSERT INTO public.tenant_memberships (
        tenant_id,
        profile_id,
        role,
        judge_category,
        judge_field,
        status
    )
    VALUES (
        p_tenant_id,
        v_target_id,
        v_clean_role,
        NULLIF(TRIM(p_judge_category), ''),
        NULLIF(TRIM(p_judge_field), ''),
        v_clean_status
    )
    ON CONFLICT (tenant_id, profile_id) DO UPDATE
    SET role = EXCLUDED.role,
        judge_category = EXCLUDED.judge_category,
        judge_field = EXCLUDED.judge_field,
        status = EXCLUDED.status;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        p_tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'USER_MEMBERSHIP_UPSERTED',
        'Profile ID: ' || v_target_id::text,
        'Pemetaan profil & keanggotaan ' || COALESCE(p_name, '') || ' dengan peran ' || v_clean_role || ' (' || v_clean_status || ')',
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'profile_id', v_target_id,
        'email', COALESCE(NULLIF(TRIM(p_email), ''), v_auth_email),
        'role', v_clean_role,
        'status', v_clean_status
    );
END;
$$;

-- RPC 6: Mekanisme Bootstrap Superadmin Pertama (One-Time Guarded RPC / SQL Function)
CREATE OR REPLACE FUNCTION public.bootstrap_first_superadmin(
    p_target_email TEXT DEFAULT NULL,
    p_initial_tenant_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_uid UUID;
    v_caller_role TEXT;
    v_auth_user RECORD;
    v_target_tenant_id UUID;
    v_username TEXT;
    v_display_name TEXT;
    v_tenant_rec RECORD;
BEGIN
    v_caller_uid := auth.uid();
    v_caller_role := COALESCE(current_setting('role', true), '');

    IF v_caller_uid IS NULL AND v_caller_role IN ('anon', 'authenticated') THEN
        RAISE EXCEPTION 'Otorisasi Bootstrap Ditolak: Fungsi ini tidak dapat dipanggil oleh sesi anonim.';
    END IF;

    LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;

    IF EXISTS (SELECT 1 FROM public.profiles WHERE role = 'superadmin') THEN
        RAISE EXCEPTION 'Bootstrap Ditolak: Akun Superadmin pertama sudah terdaftar di sistem. Mekanisme bootstrap satu kali telah terkunci permanen.';
    END IF;

    IF NULLIF(TRIM(p_target_email), '') IS NOT NULL THEN
        SELECT u.id, u.email, u.raw_user_meta_data
        INTO v_auth_user
        FROM auth.users u
        WHERE LOWER(u.email) = LOWER(TRIM(p_target_email))
        LIMIT 1;
    ELSIF v_caller_uid IS NOT NULL THEN
        SELECT u.id, u.email, u.raw_user_meta_data
        INTO v_auth_user
        FROM auth.users u
        WHERE u.id = v_caller_uid
        LIMIT 1;
    ELSE
        RAISE EXCEPTION 'Parameter p_target_email wajib diisi saat menjalankan bootstrap_first_superadmin dari SQL Editor.';
    END IF;

    IF v_auth_user.id IS NULL THEN
        RAISE EXCEPTION 'Bootstrap Gagal: Akun email (%) belum ditemukan di auth.users. Buat pengguna terlebih dahulu melalui Supabase Authentication -> Users.', COALESCE(p_target_email, 'UID saat ini');
    END IF;

    IF v_caller_uid IS NOT NULL AND v_caller_uid <> v_auth_user.id THEN
        RAISE EXCEPTION 'Otorisasi Bootstrap Ditolak: Sesi autentikasi aktif hanya diizinkan melakukan bootstrap untuk akun miliknya sendiri.';
    END IF;

    v_display_name := COALESCE(
        NULLIF(TRIM(v_auth_user.raw_user_meta_data->>'name'), ''),
        NULLIF(TRIM(v_auth_user.raw_user_meta_data->>'full_name'), ''),
        INITCAP(SPLIT_PART(v_auth_user.email, '@', 1)),
        'Superadmin LPTQ'
    );

    v_username := COALESCE(
        NULLIF(TRIM(v_auth_user.raw_user_meta_data->>'username'), ''),
        LOWER(REGEXP_REPLACE(SPLIT_PART(v_auth_user.email, '@', 1), '[^a-zA-Z0-9_]', '_', 'g'))
    );

    IF EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE LOWER(p.username) = LOWER(v_username)
          AND p.id <> v_auth_user.id
    ) THEN
        v_username := v_username || '_' || SUBSTRING(v_auth_user.id::text FROM 1 FOR 4);
    END IF;

    IF p_initial_tenant_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.tenants WHERE id = p_initial_tenant_id) THEN
        v_target_tenant_id := p_initial_tenant_id;
    ELSE
        SELECT t.id INTO v_target_tenant_id
        FROM public.tenants t
        WHERE t.id <> '00000000-0000-0000-0000-000000000000'::uuid
          AND t.status = 'Aktif'
        ORDER BY t.created_at ASC
        LIMIT 1;

        IF v_target_tenant_id IS NULL THEN
            SELECT t.id INTO v_target_tenant_id
            FROM public.tenants t
            ORDER BY t.created_at ASC
            LIMIT 1;
        END IF;
    END IF;

    IF v_target_tenant_id IS NULL THEN
        RAISE EXCEPTION 'Bootstrap Gagal: Belum ada data tenant di tabel public.tenants. Jalankan schema.sql / seed.sql terlebih dahulu.';
    END IF;

    PERFORM set_config('mtq.rpc_role_admin_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    INSERT INTO public.profiles (id, username, name, email, role, updated_at)
    VALUES (
        v_auth_user.id,
        v_username,
        v_display_name,
        v_auth_user.email,
        'superadmin',
        now()
    )
    ON CONFLICT (id) DO UPDATE
    SET role = 'superadmin',
        email = COALESCE(EXCLUDED.email, public.profiles.email),
        name = COALESCE(NULLIF(TRIM(public.profiles.name), ''), EXCLUDED.name),
        username = COALESCE(NULLIF(TRIM(public.profiles.username), ''), EXCLUDED.username),
        updated_at = now();

    FOR v_tenant_rec IN
        SELECT t.id
        FROM public.tenants t
        WHERE t.id = v_target_tenant_id
           OR (t.id <> '00000000-0000-0000-0000-000000000000'::uuid AND t.status = 'Aktif')
    LOOP
        INSERT INTO public.tenant_memberships (tenant_id, profile_id, role, status)
        VALUES (v_tenant_rec.id, v_auth_user.id, 'superadmin', 'Aktif')
        ON CONFLICT (tenant_id, profile_id) DO UPDATE
        SET role = 'superadmin',
            status = 'Aktif';
    END LOOP;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_target_tenant_id,
        v_auth_user.id,
        v_display_name || ' (superadmin)',
        'INITIAL_SUPERADMIN_BOOTSTRAPPED',
        'Profile ID: ' || v_auth_user.id::text,
        'Promosi satu kali (one-time bootstrap) akun Superadmin pertama sistem untuk ' || v_auth_user.email,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'profile_id', v_auth_user.id,
        'email', v_auth_user.email,
        'username', v_username,
        'role', 'superadmin',
        'initial_tenant_id', v_target_tenant_id,
        'message', 'Akun Superadmin pertama berhasil di-bootstrap dan diikat ke tenant operasional.'
    );
END;
$$;

-- RPC 7: Transaksi Atomik Undian & Penetapan Maqra (commit_lottery_draw — P0-04)
CREATE OR REPLACE FUNCTION public.commit_lottery_draw(
    p_tenant_id UUID,
    p_stage_id UUID,
    p_stage_name VARCHAR(100),
    p_branch_id UUID,
    p_branch_name VARCHAR(150),
    p_level_id UUID,
    p_level_name VARCHAR(150),
    p_actor_id UUID,
    p_actor_name VARCHAR(255),
    p_results JSONB,
    p_questions_per_participant INT DEFAULT 1,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_res_elem JSONB;
    v_participant_id UUID;
    v_q_ids_json JSONB;
    v_q_id_text TEXT;
    v_q_id UUID;
    v_question RECORD;
    v_part RECORD;
    v_sp RECORD;
    v_now TIMESTAMPTZ := now();
    v_draw_log_id UUID := gen_random_uuid();
    v_assigned_maqras JSONB := '[]'::jsonb;
    v_all_p_ids TEXT[] := ARRAY[]::TEXT[];
    v_all_q_ids TEXT[] := ARRAY[]::TEXT[];
    v_new_maqra_id UUID;
    v_questions_count INT;
BEGIN
    IF NOT is_tenant_admin(p_tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator yang berwenang menetapkan hasil undian maqra.';
    END IF;

    SELECT * INTO v_stage FROM stages WHERE id = p_stage_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan pada tenant ini.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Penetapan undian ditolak: Babak "%" telah difinalisasi secara resmi.', v_stage.name;
    END IF;

    IF jsonb_array_length(p_results) = 0 THEN
        RAISE EXCEPTION 'Hasil undian kosong.';
    END IF;

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- 1. Validasi ketat 3D untuk seluruh hasil undian
    FOR v_res_elem IN SELECT * FROM jsonb_array_elements(p_results)
    LOOP
        v_participant_id := (v_res_elem ->> 'participantId')::uuid;
        SELECT * INTO v_part FROM participants WHERE id = v_participant_id AND tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Peserta dengan ID % tidak ditemukan pada tenant ini.', v_participant_id;
        END IF;

        IF p_branch_id IS NOT NULL AND v_part.branch_id IS NOT NULL AND v_part.branch_id <> p_branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Peserta "%" terdaftar pada cabang berbeda.', v_part.name;
        END IF;

        IF p_level_id IS NOT NULL AND v_part.level_id IS NOT NULL AND v_part.level_id <> p_level_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian jenjang: Peserta "%" terdaftar pada jenjang berbeda.', v_part.name;
        END IF;

        v_q_ids_json := v_res_elem -> 'questionIds';
        v_questions_count := jsonb_array_length(v_q_ids_json);
        IF v_questions_count = 0 THEN
            RAISE EXCEPTION 'Tidak ada soal yang ditetapkan untuk peserta "%".', v_part.name;
        END IF;

        v_all_p_ids := array_append(v_all_p_ids, v_participant_id::text);

        FOR v_q_id_text IN SELECT * FROM jsonb_array_elements_text(v_q_ids_json)
        LOOP
            v_q_id := v_q_id_text::uuid;
            SELECT * INTO v_question FROM questions WHERE id = v_q_id AND tenant_id = p_tenant_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Soal dengan ID % tidak ditemukan.', v_q_id;
            END IF;

            IF v_question.status <> 'Aktif' THEN
                RAISE EXCEPTION 'Soal "%" (%) tidak berstatus Aktif.', v_question.title, v_question.code;
            END IF;

            IF p_branch_id IS NOT NULL AND v_question.branch_id IS NOT NULL AND v_question.branch_id <> p_branch_id THEN
                RAISE EXCEPTION 'Ketidaksesuaian cabang: Soal "%" berada pada cabang berbeda.', v_question.title;
            END IF;

            IF p_level_id IS NOT NULL AND v_question.level_id IS NOT NULL AND v_question.level_id <> p_level_id THEN
                RAISE EXCEPTION 'Ketidaksesuaian jenjang: Soal "%" berada pada jenjang berbeda.', v_question.title;
            END IF;

            v_all_q_ids := array_append(v_all_q_ids, v_q_id::text);
        END LOOP;
    END LOOP;

    -- 2. Eksekusi atomik pembaruan database
    FOR v_res_elem IN SELECT * FROM jsonb_array_elements(p_results)
    LOOP
        v_participant_id := (v_res_elem ->> 'participantId')::uuid;

        SELECT * INTO v_sp FROM stage_participations
        WHERE stage_id = p_stage_id AND participant_id = v_participant_id AND tenant_id = p_tenant_id
        LIMIT 1;

        IF NOT FOUND THEN
            INSERT INTO stage_participations (
                id, tenant_id, stage_id, stage_name, participant_id, lottery_number, status, created_at, updated_at
            ) VALUES (
                gen_random_uuid(), p_tenant_id, p_stage_id, p_stage_name, v_participant_id,
                (SELECT lottery_number FROM participants WHERE id = v_participant_id),
                'Belum Dimulai', v_now, v_now
            ) RETURNING * INTO v_sp;
        END IF;

        -- Hapus penetapan lama yang belum memiliki penilaian final (mendukung re-draw aman)
        DELETE FROM assigned_maqras
        WHERE stage_participation_id = v_sp.id
          AND tenant_id = p_tenant_id
          AND id NOT IN (
              SELECT assigned_maqra_id FROM judge_assessments
              WHERE stage_participation_id = v_sp.id AND status = 'finalized'
          );

        -- Sisipkan assigned_maqras baru
        FOR v_q_id_text IN SELECT * FROM jsonb_array_elements_text(v_res_elem -> 'questionIds')
        LOOP
            v_q_id := v_q_id_text::uuid;
            v_new_maqra_id := gen_random_uuid();

            INSERT INTO assigned_maqras (
                id, tenant_id, stage_participation_id, question_id, assigned_at, method, notes
            ) VALUES (
                v_new_maqra_id, p_tenant_id, v_sp.id, v_q_id, v_now, 'undian', p_notes
            );

            v_assigned_maqras := v_assigned_maqras || jsonb_build_object(
                'id', v_new_maqra_id,
                'participantId', v_participant_id,
                'stageParticipationId', v_sp.id,
                'questionId', v_q_id
            );
        END LOOP;

        UPDATE stage_participations
        SET status = CASE WHEN status = 'Maqra Belum Ditetapkan' THEN 'Belum Dimulai' ELSE status END,
            updated_at = v_now
        WHERE id = v_sp.id;
    END LOOP;

    -- Simpan riwayat undian di lottery_draw_logs
    INSERT INTO lottery_draw_logs (
        id, tenant_id, stage_id, stage_name, branch_id, branch_name, level_id, level_name,
        actor_id, actor_name, questions_per_participant, participant_ids, question_pool_ids,
        draw_results, notes, created_at
    ) VALUES (
        v_draw_log_id, p_tenant_id, p_stage_id, p_stage_name, p_branch_id, p_branch_name, p_level_id, p_level_name,
        p_actor_id, p_actor_name, p_questions_per_participant, v_all_p_ids, v_all_q_ids,
        p_results, p_notes, v_now
    );

    -- Simpan audit log
    INSERT INTO audit_logs (
        tenant_id, actor_id, actor_name, action, target, summary, outcome
    ) VALUES (
        p_tenant_id, p_actor_id, p_actor_name, 'LOTTERY_DRAW_COMMITTED',
        'Stage: ' || p_stage_name || ', Branch: ' || p_branch_name,
        'Penetapan undian maqra atomik untuk ' || jsonb_array_length(p_results)::text || ' peserta (Log ID: ' || v_draw_log_id::text || ')',
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Penetapan undian maqra berhasil dicatat secara atomik di database.',
        'drawLogId', v_draw_log_id,
        'assignedMaqras', v_assigned_maqras
    );
END;
$$;

-- 16. EXPLICIT RPC & SECURITY HELPER EXECUTION PERMISSIONS
REVOKE EXECUTE ON FUNCTION is_superadmin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_superadmin() TO authenticated;

REVOKE EXECUTE ON FUNCTION get_my_profile_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_my_profile_role() TO authenticated;

REVOKE EXECUTE ON FUNCTION get_user_tenants() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_user_tenants() TO authenticated;

REVOKE EXECUTE ON FUNCTION is_tenant_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_tenant_admin(UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION is_assigned_judge(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_assigned_judge(UUID, UUID, UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION finalize_judge_assessment(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION finalize_judge_assessment(UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION calculate_assessment_score_sql(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION calculate_assessment_score_sql(UUID, UUID, JSONB) TO authenticated;

REVOKE EXECUTE ON FUNCTION reopen_judge_assessment(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION reopen_judge_assessment(UUID, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB) TO authenticated;

REVOKE EXECUTE ON FUNCTION commit_lottery_draw(UUID, UUID, VARCHAR, UUID, VARCHAR, UUID, VARCHAR, UUID, VARCHAR, JSONB, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION commit_lottery_draw(UUID, UUID, VARCHAR, UUID, VARCHAR, UUID, VARCHAR, UUID, VARCHAR, JSONB, INT, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION append_admin_audit_log(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION append_admin_audit_log(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION upsert_tenant_member_profile(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION upsert_tenant_member_profile(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.bootstrap_first_superadmin(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bootstrap_first_superadmin(TEXT, UUID) TO authenticated;

-- 17. T1.1 & T1.2: MAQRA INTEGRITY & CENTRALIZED STAGE COMPLETION
CREATE OR REPLACE FUNCTION public.get_surah_max_ayah(p_surah_number INT)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_verse_counts INT[] := ARRAY[
        7, 286, 200, 176, 120, 165, 206, 75, 129, 109,
        123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
        112, 78, 118, 64, 77, 227, 93, 88, 69, 60,
        34, 30, 73, 54, 45, 83, 182, 88, 75, 85,
        54, 53, 89, 59, 37, 35, 38, 29, 18, 45,
        60, 49, 62, 55, 78, 96, 29, 22, 24, 13,
        14, 11, 11, 18, 12, 12, 30, 52, 52, 44,
        28, 28, 20, 56, 40, 31, 50, 40, 46, 42,
        29, 19, 36, 25, 22, 17, 19, 26, 30, 20,
        15, 21, 11, 8, 8, 19, 5, 8, 8, 11,
        11, 8, 3, 9, 5, 4, 7, 3, 6, 3,
        5, 4, 5, 6
    ];
BEGIN
    IF p_surah_number IS NULL OR p_surah_number < 1 OR p_surah_number > 114 THEN
        RETURN NULL;
    END IF;
    RETURN v_verse_counts[p_surah_number];
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_question_maqra_bounds()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_max_ayah INT;
BEGIN
    IF NEW.surah_number IS NULL OR NEW.surah_number < 1 OR NEW.surah_number > 114 THEN
        RAISE EXCEPTION 'Nomor surah tidak valid: % (harus antara 1 s.d. 114).', NEW.surah_number;
    END IF;

    v_max_ayah := public.get_surah_max_ayah(NEW.surah_number);
    IF v_max_ayah IS NULL THEN
        RAISE EXCEPTION 'Nomor surah % tidak ditemukan dalam indeks 114 surah.', NEW.surah_number;
    END IF;

    IF NEW.start_ayah IS NULL OR NEW.start_ayah < 1 OR NEW.start_ayah > v_max_ayah THEN
        RAISE EXCEPTION 'Ayat mulai (%) berada di luar batas surah ke-% (1..%).', NEW.start_ayah, NEW.surah_number, v_max_ayah;
    END IF;

    IF NEW.end_ayah IS NULL OR NEW.end_ayah < NEW.start_ayah OR NEW.end_ayah > v_max_ayah THEN
        RAISE EXCEPTION 'Ayat selesai (%) tidak valid untuk surah ke-% (harus antara %..%).', NEW.end_ayah, NEW.surah_number, NEW.start_ayah, v_max_ayah;
    END IF;

    IF NEW.page_start IS NULL OR NEW.page_start < 1 OR NEW.page_start > 604 THEN
        RAISE EXCEPTION 'Halaman mulai (%) harus berada di antara 1..604.', NEW.page_start;
    END IF;

    IF NEW.page_end IS NULL OR NEW.page_end < NEW.page_start OR NEW.page_end > 604 THEN
        RAISE EXCEPTION 'Halaman selesai (%) harus berada di antara %..604.', NEW.page_end, NEW.page_start;
    END IF;

    IF NEW.page_number IS NULL OR NEW.page_number < 1 OR NEW.page_number > 604 THEN
        NEW.page_number := NEW.page_start;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_question_maqra ON public.questions;
CREATE TRIGGER trg_validate_question_maqra
    BEFORE INSERT OR UPDATE ON public.questions
    FOR EACH ROW EXECUTE FUNCTION public.validate_question_maqra_bounds();

CREATE OR REPLACE FUNCTION public.audit_questions_consistency(p_tenant_id UUID DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_flagged_count INT := 0;
BEGIN
    UPDATE public.questions q
    SET status = 'Perlu Verifikasi'
    WHERE (p_tenant_id IS NULL OR q.tenant_id = p_tenant_id)
      AND q.status = 'Aktif'
      AND (
          q.surah_number < 1
          OR q.surah_number > 114
          OR q.start_ayah < 1
          OR q.end_ayah < q.start_ayah
          OR q.end_ayah > COALESCE(public.get_surah_max_ayah(q.surah_number), 0)
          OR q.page_start < 1
          OR q.page_end > 604
          OR q.page_end < q.page_start
      );

    GET DIAGNOSTICS v_flagged_count = ROW_COUNT;
    RETURN v_flagged_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_stage_completion_sql(p_stage_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_required_judge_count INT := 0;
    v_total_participants INT := 0;
    v_completed_participants INT := 0;
    v_missing_maqra_participants INT := 0;
    v_total_required_units INT := 0;
    v_finalized_units INT := 0;
    v_sp RECORD;
    v_sp_maqra_count INT;
    v_sp_finalized_units INT;
    v_all_complete BOOLEAN := false;
    v_blocking_code TEXT := NULL;
BEGIN
    SELECT id, tenant_id, branch_id, name
    INTO v_stage
    FROM public.stages
    WHERE id = p_stage_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'stage_id', p_stage_id,
            'total_participants_count', 0,
            'completed_participants_count', 0,
            'incomplete_participants_count', 0,
            'missing_maqra_participants_count', 0,
            'required_judge_count', 0,
            'total_required_units', 0,
            'finalized_units_count', 0,
            'all_complete', false,
            'blocking_code', 'NO_PARTICIPANTS'
        );
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id)
    INTO v_required_judge_count
    FROM public.judge_assignments ja
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = v_stage.id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    FOR v_sp IN
        SELECT sp.id, sp.participant_id
        FROM public.stage_participations sp
        WHERE sp.tenant_id = v_stage.tenant_id
          AND sp.stage_id = v_stage.id
    LOOP
        v_total_participants := v_total_participants + 1;

        SELECT COUNT(*)
        INTO v_sp_maqra_count
        FROM public.assigned_maqras am
        WHERE am.stage_participation_id = v_sp.id;

        IF v_sp_maqra_count = 0 THEN
            v_missing_maqra_participants := v_missing_maqra_participants + 1;
        END IF;

        v_total_required_units := v_total_required_units + (v_sp_maqra_count * v_required_judge_count);

        SELECT COUNT(*)
        INTO v_sp_finalized_units
        FROM public.assigned_maqras am
        JOIN public.judge_assignments ja
          ON ja.tenant_id = v_stage.tenant_id
         AND ja.stage_id = v_stage.id
         AND ja.status = 'Aktif'
         AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
        JOIN public.judge_assessments asm
          ON asm.stage_participation_id = v_sp.id
         AND asm.assigned_maqra_id = am.id
         AND asm.judge_profile_id = ja.judge_profile_id
         AND asm.status = 'finalized'
         AND asm.is_locked = true
        WHERE am.stage_participation_id = v_sp.id;

        v_finalized_units := v_finalized_units + v_sp_finalized_units;

        IF v_sp_maqra_count >= 1
           AND v_required_judge_count >= 1
           AND v_sp_finalized_units = (v_sp_maqra_count * v_required_judge_count)
        THEN
            v_completed_participants := v_completed_participants + 1;
        END IF;
    END LOOP;

    v_all_complete := (
        v_total_participants > 0
        AND v_required_judge_count > 0
        AND v_missing_maqra_participants = 0
        AND v_completed_participants = v_total_participants
    );

    IF v_total_participants = 0 THEN
        v_blocking_code := 'NO_PARTICIPANTS';
    ELSIF v_required_judge_count = 0 THEN
        v_blocking_code := 'NO_JUDGES';
    ELSIF v_missing_maqra_participants > 0 THEN
        v_blocking_code := 'NO_MAQRA';
    ELSIF v_completed_participants < v_total_participants THEN
        v_blocking_code := 'INCOMPLETE_ASSESSMENTS';
    END IF;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'total_participants_count', v_total_participants,
        'completed_participants_count', v_completed_participants,
        'incomplete_participants_count', (v_total_participants - v_completed_participants),
        'missing_maqra_participants_count', v_missing_maqra_participants,
        'required_judge_count', v_required_judge_count,
        'total_required_units', v_total_required_units,
        'finalized_units_count', v_finalized_units,
        'all_complete', v_all_complete,
        'blocking_code', v_blocking_code
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_rubric_field_cascade(
    p_rubric_version_id UUID,
    p_field_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rf RECORD;
    v_rv RECORD;
    v_is_used BOOLEAN;
BEGIN
    SELECT * INTO v_rf FROM public.rubric_fields WHERE id = p_field_id AND rubric_version_id = p_rubric_version_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Bidang rubrik tidak ditemukan.');
    END IF;

    SELECT * INTO v_rv FROM public.rubric_versions WHERE id = p_rubric_version_id;
    SELECT EXISTS (
        SELECT 1 FROM public.judge_assessments ja
        WHERE (ja.rubric_version_id = p_rubric_version_id OR ja.rubric_version = v_rv.code)
          AND ja.status = 'finalized'
    ) INTO v_is_used;

    IF v_is_used THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Bidang tidak dapat dihapus permanen karena versi rubrik ini telah digunakan pada lembar penilaian yang sudah difinalisasi. Nonaktifkan bidang sebagai gantinya.'
        );
    END IF;

    UPDATE public.error_categories
    SET rubric_field_id = NULL
    WHERE rubric_field_id = p_field_id;

    UPDATE public.judge_assignments
    SET rubric_field_id = NULL
    WHERE rubric_field_id = p_field_id;

    DELETE FROM public.deduction_rules
    WHERE criterion_id IN (SELECT id FROM public.rubric_criteria WHERE rubric_field_id = p_field_id);

    DELETE FROM public.rubric_criteria
    WHERE rubric_field_id = p_field_id;

    DELETE FROM public.rubric_fields WHERE id = p_field_id;

    RETURN jsonb_build_object(
        'success', true,
        'message', format('Bidang "%s" berhasil dihapus permanen dari versi rubrik.', v_rf.name)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_rubric_field_cascade(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_rubric_field_cascade(UUID, UUID) TO authenticated;

-- 18. T2.1: ISOLASI PROFIL LINTAS-TENANT PADA upsert_tenant_member_profile
CREATE OR REPLACE FUNCTION public.upsert_tenant_member_profile(
    p_tenant_id UUID,
    p_profile_id UUID,
    p_username TEXT,
    p_name TEXT,
    p_email TEXT,
    p_role TEXT,
    p_judge_category TEXT DEFAULT NULL,
    p_judge_field TEXT DEFAULT NULL,
    p_status TEXT DEFAULT 'Aktif'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_target_id UUID;
    v_auth_email TEXT;
    v_existing_profile RECORD;
    v_has_other_tenant_membership BOOLEAN := false;
    v_preserve_global_profile BOOLEAN := false;
    v_clean_role TEXT;
    v_clean_status TEXT;
    v_clean_username TEXT;
    v_audit_summary TEXT;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    IF p_tenant_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = p_tenant_id) THEN
        RAISE EXCEPTION 'Tenant tujuan tidak ditemukan atau tidak valid.';
    END IF;

    IF NOT public.is_tenant_admin(p_tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang dapat mengelola keanggotaan pengguna.';
    END IF;

    v_clean_role := LOWER(TRIM(COALESCE(p_role, 'judge')));
    IF v_clean_role NOT IN ('judge', 'admin', 'superadmin') THEN
        RAISE EXCEPTION 'Peran pengguna tidak valid: %', v_clean_role;
    END IF;

    IF v_clean_role = 'superadmin' AND NOT public.is_superadmin() THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Superadmin yang dapat menetapkan peran superadmin.';
    END IF;

    v_clean_status := CASE WHEN p_status = 'Nonaktif' THEN 'Nonaktif' ELSE 'Aktif' END;

    IF p_profile_id IS NOT NULL THEN
        SELECT u.id, u.email INTO v_target_id, v_auth_email
        FROM auth.users u
        WHERE u.id = p_profile_id
        LIMIT 1;
    END IF;

    IF v_target_id IS NULL AND NULLIF(TRIM(p_email), '') IS NOT NULL THEN
        SELECT u.id, u.email INTO v_target_id, v_auth_email
        FROM auth.users u
        WHERE LOWER(u.email) = LOWER(TRIM(p_email))
        LIMIT 1;
    END IF;

    IF v_target_id IS NULL THEN
        SELECT p.id, p.email INTO v_target_id, v_auth_email
        FROM public.profiles p
        WHERE (p_profile_id IS NOT NULL AND p.id = p_profile_id)
           OR (NULLIF(TRIM(p_email), '') IS NOT NULL AND LOWER(p.email) = LOWER(TRIM(p_email)))
           OR (NULLIF(TRIM(p_username), '') IS NOT NULL AND LOWER(p.username) = LOWER(TRIM(p_username)))
        LIMIT 1;
    END IF;

    IF v_target_id IS NULL THEN
        RAISE EXCEPTION 'AUTH_USER_NOT_FOUND: Pengguna (%) belum terdaftar di Supabase Auth (auth.users). Gunakan layanan undangan akun (Edge Function admin-provision-user) atau daftarkan email di Supabase Authentication terlebih dahulu.', COALESCE(NULLIF(TRIM(p_email), ''), NULLIF(TRIM(p_username), ''), 'tanpa-identitas');
    END IF;

    SELECT * INTO v_existing_profile FROM public.profiles WHERE id = v_target_id;
    IF FOUND AND v_existing_profile.role = 'superadmin' AND NOT public.is_superadmin() THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Administrator Tenant tidak memiliki wewenang untuk mengubah profil atau keanggotaan Superadmin.';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.tenant_memberships tm
        WHERE tm.profile_id = v_target_id
          AND tm.tenant_id <> p_tenant_id
    ) INTO v_has_other_tenant_membership;

    IF v_existing_profile.id IS NOT NULL
       AND NOT public.is_superadmin()
       AND v_has_other_tenant_membership
    THEN
        v_preserve_global_profile := true;
    END IF;

    PERFORM set_config('mtq.rpc_role_admin_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    IF NOT v_preserve_global_profile THEN
        v_clean_username := COALESCE(
            NULLIF(TRIM(p_username), ''),
            v_existing_profile.username,
            'user_' || SUBSTRING(v_target_id::text FROM 1 FOR 8)
        );

        IF EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE LOWER(p.username) = LOWER(v_clean_username)
              AND p.id <> v_target_id
        ) THEN
            v_clean_username := v_clean_username || '_' || SUBSTRING(v_target_id::text FROM 1 FOR 4);
        END IF;

        INSERT INTO public.profiles (id, username, name, email, role, updated_at)
        VALUES (
            v_target_id,
            v_clean_username,
            COALESCE(NULLIF(TRIM(p_name), ''), 'Pengguna MTQ'),
            COALESCE(NULLIF(TRIM(p_email), ''), v_auth_email),
            CASE
                WHEN public.is_superadmin() AND v_clean_role = 'superadmin' THEN 'superadmin'
                WHEN v_clean_role = 'admin' THEN 'admin'
                ELSE 'judge'
            END,
            now()
        )
        ON CONFLICT (id) DO UPDATE
        SET username = COALESCE(NULLIF(TRIM(EXCLUDED.username), ''), public.profiles.username),
            name = COALESCE(NULLIF(TRIM(EXCLUDED.name), ''), public.profiles.name),
            email = COALESCE(NULLIF(TRIM(EXCLUDED.email), ''), public.profiles.email),
            role = CASE
                WHEN public.profiles.role = 'superadmin' AND NOT public.is_superadmin() THEN 'superadmin'
                WHEN public.is_superadmin() AND v_clean_role = 'superadmin' THEN 'superadmin'
                ELSE EXCLUDED.role
            END,
            updated_at = now();
    END IF;

    INSERT INTO public.tenant_memberships (
        tenant_id,
        profile_id,
        role,
        judge_category,
        judge_field,
        status
    )
    VALUES (
        p_tenant_id,
        v_target_id,
        v_clean_role,
        NULLIF(TRIM(p_judge_category), ''),
        NULLIF(TRIM(p_judge_field), ''),
        v_clean_status
    )
    ON CONFLICT (tenant_id, profile_id) DO UPDATE
    SET role = EXCLUDED.role,
        judge_category = EXCLUDED.judge_category,
        judge_field = EXCLUDED.judge_field,
        status = EXCLUDED.status;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    IF v_preserve_global_profile THEN
        v_audit_summary := 'Penautan keanggotaan lintas-tenant untuk ' || COALESCE(v_existing_profile.email, '') ||
                           ' sebagai ' || v_clean_role || ' (' || v_clean_status ||
                           '); profil global (nama/username/role) dipertahankan demi isolasi lintas-tenant.';
    ELSE
        v_audit_summary := 'Pemetaan profil & keanggotaan ' || COALESCE(p_name, '') ||
                           ' dengan peran ' || v_clean_role || ' (' || v_clean_status || ')';
    END IF;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        p_tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'USER_MEMBERSHIP_UPSERTED',
        'Profile ID: ' || v_target_id::text,
        v_audit_summary,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'profile_id', v_target_id,
        'email', COALESCE(v_existing_profile.email, NULLIF(TRIM(p_email), ''), v_auth_email),
        'role', v_clean_role,
        'status', v_clean_status,
        'global_profile_preserved', v_preserve_global_profile
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.upsert_tenant_member_profile(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_tenant_member_profile(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ==============================================================================
-- 19. AUDIT FIXES 20261114 — FASE 1: KEAMANAN & MULTI-TENANT (1.1 s.d. 1.7)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.audit_questions_consistency(p_tenant_id UUID DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_flagged_count INT := 0;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    IF p_tenant_id IS NULL AND NOT public.is_superadmin() THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Parameter p_tenant_id wajib diisi kecuali oleh Superadmin.';
    END IF;

    IF NOT (public.is_superadmin() OR (p_tenant_id IS NOT NULL AND public.is_tenant_admin(p_tenant_id))) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang berwenang menjalankan audit konsistensi soal.';
    END IF;

    UPDATE public.questions q
    SET status = 'Perlu Verifikasi'
    WHERE (p_tenant_id IS NULL OR q.tenant_id = p_tenant_id)
      AND q.status = 'Aktif'
      AND (
          q.surah_number < 1
          OR q.surah_number > 114
          OR q.start_ayah < 1
          OR q.end_ayah < q.start_ayah
          OR q.end_ayah > COALESCE(public.get_surah_max_ayah(q.surah_number), 0)
          OR q.page_start < 1
          OR q.page_end > 604
          OR q.page_end < q.page_start
      );

    GET DIAGNOSTICS v_flagged_count = ROW_COUNT;
    RETURN v_flagged_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_questions_consistency(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.audit_questions_consistency(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_rubric_field_cascade(
    p_rubric_version_id UUID,
    p_field_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rf RECORD;
    v_rv RECORD;
    v_is_used BOOLEAN;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_rf FROM public.rubric_fields WHERE id = p_field_id AND rubric_version_id = p_rubric_version_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Bidang rubrik tidak ditemukan.');
    END IF;

    SELECT * INTO v_rv FROM public.rubric_versions WHERE id = p_rubric_version_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Versi rubrik tidak ditemukan.');
    END IF;

    IF NOT (public.is_tenant_admin(v_rv.tenant_id) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang dapat menghapus bidang rubrik.';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.judge_assessments ja
        WHERE ja.rubric_version_id = p_rubric_version_id
          AND ja.status = 'finalized'
    ) INTO v_is_used;

    IF v_is_used THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Bidang tidak dapat dihapus permanen karena versi rubrik ini telah digunakan pada lembar penilaian yang sudah difinalisasi. Nonaktifkan bidang sebagai gantinya.'
        );
    END IF;

    UPDATE public.error_categories
    SET rubric_field_id = NULL
    WHERE rubric_field_id = p_field_id;

    UPDATE public.judge_assignments
    SET rubric_field_id = NULL
    WHERE rubric_field_id = p_field_id;

    DELETE FROM public.deduction_rules
    WHERE criterion_id IN (SELECT id FROM public.rubric_criteria WHERE rubric_field_id = p_field_id);

    DELETE FROM public.rubric_criteria
    WHERE rubric_field_id = p_field_id;

    DELETE FROM public.rubric_fields WHERE id = p_field_id;

    RETURN jsonb_build_object(
        'success', true,
        'message', format('Bidang "%s" berhasil dihapus permanen dari versi rubrik.', v_rf.name)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_rubric_field_cascade(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_rubric_field_cascade(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_stage_completion_sql(p_stage_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_required_judge_count INT := 0;
    v_total_participants INT := 0;
    v_completed_participants INT := 0;
    v_missing_maqra_participants INT := 0;
    v_total_required_units INT := 0;
    v_finalized_units INT := 0;
    v_sp RECORD;
    v_sp_maqra_count INT;
    v_sp_finalized_units INT;
    v_all_complete BOOLEAN := false;
    v_blocking_code TEXT := NULL;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT id, tenant_id, branch_id, name
    INTO v_stage
    FROM public.stages
    WHERE id = p_stage_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'stage_id', p_stage_id,
            'total_participants_count', 0,
            'completed_participants_count', 0,
            'incomplete_participants_count', 0,
            'missing_maqra_participants_count', 0,
            'required_judge_count', 0,
            'total_required_units', 0,
            'finalized_units_count', 0,
            'all_complete', false,
            'blocking_code', 'NO_PARTICIPANTS'
        );
    END IF;

    IF NOT (public.is_superadmin() OR v_stage.tenant_id IN (SELECT public.get_user_tenants())) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki hak akses untuk membaca kelengkapan babak pada tenant lain.';
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id)
    INTO v_required_judge_count
    FROM public.judge_assignments ja
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = v_stage.id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    FOR v_sp IN
        SELECT sp.id, sp.participant_id
        FROM public.stage_participations sp
        WHERE sp.tenant_id = v_stage.tenant_id
          AND sp.stage_id = v_stage.id
    LOOP
        v_total_participants := v_total_participants + 1;

        SELECT COUNT(*)
        INTO v_sp_maqra_count
        FROM public.assigned_maqras am
        WHERE am.stage_participation_id = v_sp.id;

        IF v_sp_maqra_count = 0 THEN
            v_missing_maqra_participants := v_missing_maqra_participants + 1;
        END IF;

        v_total_required_units := v_total_required_units + (v_sp_maqra_count * v_required_judge_count);

        SELECT COUNT(*)
        INTO v_sp_finalized_units
        FROM public.assigned_maqras am
        JOIN public.judge_assignments ja
          ON ja.tenant_id = v_stage.tenant_id
         AND ja.stage_id = v_stage.id
         AND ja.status = 'Aktif'
         AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
        JOIN public.judge_assessments asm
          ON asm.stage_participation_id = v_sp.id
         AND asm.assigned_maqra_id = am.id
         AND asm.judge_profile_id = ja.judge_profile_id
         AND asm.status = 'finalized'
         AND asm.is_locked = true
        WHERE am.stage_participation_id = v_sp.id;

        v_finalized_units := v_finalized_units + v_sp_finalized_units;

        IF v_sp_maqra_count >= 1
           AND v_required_judge_count >= 1
           AND v_sp_finalized_units = (v_sp_maqra_count * v_required_judge_count)
        THEN
            v_completed_participants := v_completed_participants + 1;
        END IF;
    END LOOP;

    v_all_complete := (
        v_total_participants > 0
        AND v_required_judge_count > 0
        AND v_missing_maqra_participants = 0
        AND v_completed_participants = v_total_participants
    );

    IF v_total_participants = 0 THEN
        v_blocking_code := 'NO_PARTICIPANTS';
    ELSIF v_required_judge_count = 0 THEN
        v_blocking_code := 'NO_JUDGES';
    ELSIF v_missing_maqra_participants > 0 THEN
        v_blocking_code := 'NO_MAQRA';
    ELSIF v_completed_participants < v_total_participants THEN
        v_blocking_code := 'INCOMPLETE_ASSESSMENTS';
    END IF;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'total_participants_count', v_total_participants,
        'completed_participants_count', v_completed_participants,
        'incomplete_participants_count', (v_total_participants - v_completed_participants),
        'missing_maqra_participants_count', v_missing_maqra_participants,
        'required_judge_count', v_required_judge_count,
        'total_required_units', v_total_required_units,
        'finalized_units_count', v_finalized_units,
        'all_complete', v_all_complete,
        'blocking_code', v_blocking_code
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_stage_completion_sql(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_stage_completion_sql(UUID) TO authenticated;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kafilahs_tenant_id_id_key') THEN
        ALTER TABLE public.kafilahs ADD CONSTRAINT kafilahs_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'branches_tenant_id_id_key') THEN
        ALTER TABLE public.branches ADD CONSTRAINT branches_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'levels_tenant_id_id_key') THEN
        ALTER TABLE public.levels ADD CONSTRAINT levels_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stages_tenant_id_id_key') THEN
        ALTER TABLE public.stages ADD CONSTRAINT stages_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'participants_tenant_id_id_key') THEN
        ALTER TABLE public.participants ADD CONSTRAINT participants_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stage_participations_tenant_id_id_key') THEN
        ALTER TABLE public.stage_participations ADD CONSTRAINT stage_participations_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'questions_tenant_id_id_key') THEN
        ALTER TABLE public.questions ADD CONSTRAINT questions_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assigned_maqras_tenant_id_id_key') THEN
        ALTER TABLE public.assigned_maqras ADD CONSTRAINT assigned_maqras_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rubric_versions_tenant_id_id_key') THEN
        ALTER TABLE public.rubric_versions ADD CONSTRAINT rubric_versions_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.enforce_cross_tenant_reference_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ref_tenant UUID;
    v_system_tenant UUID := '00000000-0000-0000-0000-000000000000'::uuid;
BEGIN
    IF TG_TABLE_NAME = 'participants' THEN
        IF NEW.kafilah_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.kafilahs WHERE id = NEW.kafilah_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: kafilah_id (%) bukan milik tenant peserta (%).', NEW.kafilah_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.branch_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.branches WHERE id = NEW.branch_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: branch_id (%) bukan milik tenant peserta (%).', NEW.branch_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.level_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.levels WHERE id = NEW.level_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: level_id (%) bukan milik tenant peserta (%).', NEW.level_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.stage_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.stages WHERE id = NEW.stage_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: stage_id (%) bukan milik tenant peserta (%).', NEW.stage_id, NEW.tenant_id;
            END IF;
        END IF;

    ELSIF TG_TABLE_NAME = 'stage_participations' THEN
        IF NEW.stage_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.stages WHERE id = NEW.stage_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: stage_id (%) pada stage_participations bukan milik tenant (%).', NEW.stage_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.participant_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.participants WHERE id = NEW.participant_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: participant_id (%) pada stage_participations bukan milik tenant (%).', NEW.participant_id, NEW.tenant_id;
            END IF;
        END IF;

    ELSIF TG_TABLE_NAME = 'judge_assignments' THEN
        IF NEW.stage_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.stages WHERE id = NEW.stage_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: stage_id (%) pada judge_assignments bukan milik tenant (%).', NEW.stage_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.branch_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.branches WHERE id = NEW.branch_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: branch_id (%) pada judge_assignments bukan milik tenant (%).', NEW.branch_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.level_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.levels WHERE id = NEW.level_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: level_id (%) pada judge_assignments bukan milik tenant (%).', NEW.level_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.rubric_field_id IS NOT NULL THEN
            SELECT rv.tenant_id INTO v_ref_tenant
            FROM public.rubric_fields rf
            JOIN public.rubric_versions rv ON rv.id = rf.rubric_version_id
            WHERE rf.id = NEW.rubric_field_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id AND v_ref_tenant IS DISTINCT FROM v_system_tenant THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: rubric_field_id (%) pada judge_assignments bukan milik tenant (%).', NEW.rubric_field_id, NEW.tenant_id;
            END IF;
        END IF;

    ELSIF TG_TABLE_NAME = 'assigned_maqras' THEN
        IF NEW.stage_participation_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.stage_participations WHERE id = NEW.stage_participation_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: stage_participation_id (%) pada assigned_maqras bukan milik tenant (%).', NEW.stage_participation_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.question_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.questions WHERE id = NEW.question_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: question_id (%) pada assigned_maqras bukan milik tenant (%).', NEW.question_id, NEW.tenant_id;
            END IF;
        END IF;

    ELSIF TG_TABLE_NAME = 'judge_assessments' THEN
        IF NEW.stage_participation_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.stage_participations WHERE id = NEW.stage_participation_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: stage_participation_id (%) pada judge_assessments bukan milik tenant (%).', NEW.stage_participation_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.assigned_maqra_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.assigned_maqras WHERE id = NEW.assigned_maqra_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: assigned_maqra_id (%) pada judge_assessments bukan milik tenant (%).', NEW.assigned_maqra_id, NEW.tenant_id;
            END IF;
        END IF;

        IF NEW.rubric_version_id IS NOT NULL THEN
            SELECT tenant_id INTO v_ref_tenant FROM public.rubric_versions WHERE id = NEW.rubric_version_id;
            IF v_ref_tenant IS DISTINCT FROM NEW.tenant_id AND v_ref_tenant IS DISTINCT FROM v_system_tenant THEN
                RAISE EXCEPTION 'Pelanggaran Isolasi Lintas-Tenant: rubric_version_id (%) pada judge_assessments bukan milik tenant (%).', NEW.rubric_version_id, NEW.tenant_id;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cross_tenant_participants ON public.participants;
CREATE TRIGGER trg_cross_tenant_participants
    BEFORE INSERT OR UPDATE ON public.participants
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_reference_integrity();

DROP TRIGGER IF EXISTS trg_cross_tenant_stage_participations ON public.stage_participations;
CREATE TRIGGER trg_cross_tenant_stage_participations
    BEFORE INSERT OR UPDATE ON public.stage_participations
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_reference_integrity();

DROP TRIGGER IF EXISTS trg_cross_tenant_judge_assignments ON public.judge_assignments;
CREATE TRIGGER trg_cross_tenant_judge_assignments
    BEFORE INSERT OR UPDATE ON public.judge_assignments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_reference_integrity();

DROP TRIGGER IF EXISTS trg_cross_tenant_assigned_maqras ON public.assigned_maqras;
CREATE TRIGGER trg_cross_tenant_assigned_maqras
    BEFORE INSERT OR UPDATE ON public.assigned_maqras
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_reference_integrity();

DROP TRIGGER IF EXISTS trg_cross_tenant_judge_assessments ON public.judge_assessments;
CREATE TRIGGER trg_cross_tenant_judge_assessments
    BEFORE INSERT OR UPDATE ON public.judge_assessments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_reference_integrity();

CREATE OR REPLACE FUNCTION public.commit_lottery_draw(
    p_tenant_id UUID,
    p_stage_id UUID,
    p_stage_name VARCHAR(100),
    p_branch_id UUID,
    p_branch_name VARCHAR(150),
    p_level_id UUID,
    p_level_name VARCHAR(150),
    p_actor_id UUID,
    p_actor_name VARCHAR(255),
    p_results JSONB,
    p_questions_per_participant INT DEFAULT 1,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_real_actor_id UUID;
    v_real_actor_name VARCHAR(255);
    v_actor_profile RECORD;
    v_stage RECORD;
    v_res_elem JSONB;
    v_participant_id UUID;
    v_q_ids_json JSONB;
    v_q_id_text TEXT;
    v_q_id UUID;
    v_question RECORD;
    v_part RECORD;
    v_sp RECORD;
    v_now TIMESTAMPTZ := now();
    v_draw_log_id UUID := gen_random_uuid();
    v_assigned_maqras JSONB := '[]'::jsonb;
    v_all_p_ids TEXT[] := ARRAY[]::TEXT[];
    v_all_q_ids TEXT[] := ARRAY[]::TEXT[];
    v_new_maqra_id UUID;
    v_questions_count INT;
BEGIN
    v_real_actor_id := auth.uid();
    IF v_real_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    IF NOT public.is_tenant_admin(p_tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator yang berwenang menetapkan hasil undian maqra.';
    END IF;

    SELECT name, role INTO v_actor_profile FROM public.profiles WHERE id = v_real_actor_id;
    v_real_actor_name := COALESCE(NULLIF(TRIM(v_actor_profile.name), ''), 'Administrator MTQ');

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan pada tenant ini.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Penetapan undian ditolak: Babak "%" telah difinalisasi secara resmi.', v_stage.name;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.judge_assessments ja
        JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = p_tenant_id
    ) THEN
        RAISE EXCEPTION 'STAGE_ASSESSMENTS_ALREADY_STARTED: Penetapan undian ditolak karena penilaian dewan hakim sudah dimulai pada babak "%".', v_stage.name;
    END IF;

    IF LENGTH(TRIM(COALESCE(p_notes, ''))) < 5 THEN
        RAISE EXCEPTION 'LOTTERY_OVERRIDE_REASON_REQUIRED: Penetapan maqra manual wajib menyertakan alasan override minimal 5 karakter.';
    END IF;

    IF jsonb_array_length(p_results) = 0 THEN
        RAISE EXCEPTION 'Hasil undian kosong.';
    END IF;

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    FOR v_res_elem IN SELECT * FROM jsonb_array_elements(p_results)
    LOOP
        v_participant_id := (v_res_elem ->> 'participantId')::uuid;
        SELECT * INTO v_part FROM public.participants WHERE id = v_participant_id AND tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Peserta dengan ID % tidak ditemukan pada tenant ini.', v_participant_id;
        END IF;

        IF COALESCE(v_part.verification_status, 'Diverifikasi') <> 'Diverifikasi' THEN
            RAISE EXCEPTION 'PARTICIPANT_NOT_VERIFIED: Peserta "%" belum diverifikasi berkasnya (status: %). Hanya peserta berstatus Diverifikasi yang dapat mengikuti undian.', v_part.name, v_part.verification_status;
        END IF;

        IF p_branch_id IS NOT NULL AND v_part.branch_id IS NOT NULL AND v_part.branch_id <> p_branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Peserta "%" terdaftar pada cabang berbeda.', v_part.name;
        END IF;

        IF p_level_id IS NOT NULL AND v_part.level_id IS NOT NULL AND v_part.level_id <> p_level_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian jenjang: Peserta "%" terdaftar pada jenjang berbeda.', v_part.name;
        END IF;

        v_q_ids_json := v_res_elem -> 'questionIds';
        v_questions_count := jsonb_array_length(v_q_ids_json);
        IF v_questions_count = 0 THEN
            RAISE EXCEPTION 'Tidak ada soal yang ditetapkan untuk peserta "%".', v_part.name;
        END IF;

        v_all_p_ids := array_append(v_all_p_ids, v_participant_id::text);

        FOR v_q_id_text IN SELECT * FROM jsonb_array_elements_text(v_q_ids_json)
        LOOP
            v_q_id := v_q_id_text::uuid;
            SELECT * INTO v_question FROM public.questions WHERE id = v_q_id AND tenant_id = p_tenant_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Soal dengan ID % tidak ditemukan.', v_q_id;
            END IF;

            IF v_question.status <> 'Aktif' THEN
                RAISE EXCEPTION 'Soal "%" (%) tidak berstatus Aktif.', v_question.title, v_question.code;
            END IF;

            IF p_branch_id IS NOT NULL AND v_question.branch_id IS NOT NULL AND v_question.branch_id <> p_branch_id THEN
                RAISE EXCEPTION 'Ketidaksesuaian cabang: Soal "%" berada pada cabang berbeda.', v_question.title;
            END IF;

            IF p_level_id IS NOT NULL AND v_question.level_id IS NOT NULL AND v_question.level_id <> p_level_id THEN
                RAISE EXCEPTION 'Ketidaksesuaian jenjang: Soal "%" berada pada jenjang berbeda.', v_question.title;
            END IF;

            v_all_q_ids := array_append(v_all_q_ids, v_q_id::text);
        END LOOP;
    END LOOP;

    FOR v_res_elem IN SELECT * FROM jsonb_array_elements(p_results)
    LOOP
        v_participant_id := (v_res_elem ->> 'participantId')::uuid;

        SELECT * INTO v_sp FROM public.stage_participations
        WHERE stage_id = p_stage_id AND participant_id = v_participant_id AND tenant_id = p_tenant_id
        LIMIT 1;

        IF NOT FOUND THEN
            INSERT INTO public.stage_participations (
                id, tenant_id, stage_id, participant_id, lottery_number, status, created_at, updated_at
            ) VALUES (
                gen_random_uuid(), p_tenant_id, p_stage_id, v_participant_id,
                (SELECT lottery_number FROM public.participants WHERE id = v_participant_id),
                'Belum Dimulai', v_now, v_now
            ) RETURNING * INTO v_sp;
        END IF;

        DELETE FROM public.assigned_maqras
        WHERE stage_participation_id = v_sp.id
          AND tenant_id = p_tenant_id
          AND id NOT IN (
              SELECT assigned_maqra_id FROM public.judge_assessments
              WHERE stage_participation_id = v_sp.id AND status = 'finalized'
          );

        FOR v_q_id_text IN SELECT * FROM jsonb_array_elements_text(v_res_elem -> 'questionIds')
        LOOP
            v_q_id := v_q_id_text::uuid;
            v_new_maqra_id := gen_random_uuid();

            INSERT INTO public.assigned_maqras (
                id, tenant_id, stage_participation_id, question_id, assigned_at, assigned_by, method, notes
            ) VALUES (
                v_new_maqra_id, p_tenant_id, v_sp.id, v_q_id, v_now, v_real_actor_id, 'undian', p_notes
            );

            v_assigned_maqras := v_assigned_maqras || jsonb_build_object(
                'id', v_new_maqra_id,
                'participantId', v_participant_id,
                'stageParticipationId', v_sp.id,
                'questionId', v_q_id
            );
        END LOOP;

        UPDATE public.stage_participations
        SET status = CASE WHEN status = 'Maqra Belum Ditetapkan' THEN 'Belum Dimulai' ELSE status END,
            updated_at = v_now
        WHERE id = v_sp.id;
    END LOOP;

    INSERT INTO public.lottery_draw_logs (
        id, tenant_id, stage_id, stage_name, branch_id, branch_name, level_id, level_name,
        actor_id, actor_name, questions_per_participant, participant_ids, question_pool_ids,
        draw_results, notes, created_at
    ) VALUES (
        v_draw_log_id, p_tenant_id, p_stage_id, p_stage_name, p_branch_id, p_branch_name, p_level_id, p_level_name,
        v_real_actor_id, v_real_actor_name, p_questions_per_participant, v_all_p_ids, v_all_q_ids,
        p_results, p_notes, v_now
    );

    INSERT INTO public.audit_logs (
        tenant_id, actor_id, actor_name, action, target, summary, outcome
    ) VALUES (
        p_tenant_id, v_real_actor_id, v_real_actor_name, 'LOTTERY_DRAW_COMMITTED',
        'Stage: ' || p_stage_name || ', Branch: ' || COALESCE(p_branch_name, '-'),
        'Penetapan undian maqra atomik untuk ' || jsonb_array_length(p_results)::text || ' peserta (Log ID: ' || v_draw_log_id::text || ')',
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Penetapan undian maqra berhasil dicatat secara atomik di database.',
        'drawLogId', v_draw_log_id,
        'actorId', v_real_actor_id,
        'actorName', v_real_actor_name,
        'assignedMaqras', v_assigned_maqras
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.commit_lottery_draw(UUID, UUID, VARCHAR, UUID, VARCHAR, UUID, VARCHAR, UUID, VARCHAR, JSONB, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_lottery_draw(UUID, UUID, VARCHAR, UUID, VARCHAR, UUID, VARCHAR, UUID, VARCHAR, JSONB, INT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_raw_username TEXT;
    v_username TEXT;
    v_name TEXT;
    v_uid_short TEXT;
BEGIN
    v_uid_short := LOWER(SUBSTRING(REPLACE(NEW.id::text, '-', '') FROM 1 FOR 6));

    v_raw_username := COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'username'), ''),
        SPLIT_PART(COALESCE(NEW.email, 'user_' || v_uid_short), '@', 1)
    );

    v_username := LOWER(v_raw_username);
    v_username := REGEXP_REPLACE(v_username, '[^a-z0-9_.-]+', '_', 'g');
    v_username := REGEXP_REPLACE(v_username, '^[_.-]+|[_.-]+$', '', 'g');

    IF v_username IN ('admin', 'superadmin', 'root', 'support') THEN
        v_username := 'user_' || v_uid_short;
    END IF;

    IF LENGTH(v_username) < 3 THEN
        v_username := 'user_' || v_uid_short;
    END IF;

    IF LENGTH(v_username) > 30 THEN
        v_username := LEFT(v_username, 30);
        v_username := REGEXP_REPLACE(v_username, '[_.-]+$', '', 'g');
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE LOWER(p.username) = LOWER(v_username)
          AND p.id <> NEW.id
    ) THEN
        v_username := LEFT(v_username, 23) || '_' || v_uid_short;
    END IF;

    v_name := COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
        SPLIT_PART(COALESCE(NEW.email, 'Pengguna MTQ'), '@', 1)
    );

    INSERT INTO public.profiles (id, username, name, email, role)
    VALUES (NEW.id, v_username, v_name, NEW.email, 'judge')
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        updated_at = now();

    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- FASE 2 — PENENTUAN PERINGKAT, KELULUSAN, DAN JUARA (SERVER-AUTHORITATIVE)
-- ------------------------------------------------------------------------------
ALTER TABLE public.competition_rule_configs
    ADD COLUMN IF NOT EXISTS level_id UUID REFERENCES public.levels(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.competition_rule_configs
    DROP CONSTRAINT IF EXISTS competition_rule_configs_tenant_id_branch_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_competition_rule_configs_unique_scope
    ON public.competition_rule_configs (
        tenant_id,
        COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(level_id, '00000000-0000-0000-0000-000000000000'::uuid)
    );

ALTER TABLE public.rubric_fields
    ADD COLUMN IF NOT EXISTS weight NUMERIC NOT NULL DEFAULT 1;

DO $$
BEGIN
    ALTER TABLE public.rubric_fields DROP CONSTRAINT IF EXISTS rubric_fields_weight_check;
    ALTER TABLE public.rubric_fields
        ADD CONSTRAINT rubric_fields_weight_check CHECK (weight > 0);
END $$;

ALTER TABLE public.stages
    ADD COLUMN IF NOT EXISTS champion_count INT NOT NULL DEFAULT 3;

DO $$
BEGIN
    ALTER TABLE public.stages DROP CONSTRAINT IF EXISTS stages_champion_count_check;
    ALTER TABLE public.stages
        ADD CONSTRAINT stages_champion_count_check CHECK (champion_count >= 1);
END $$;

ALTER TABLE public.stage_participations
    ADD COLUMN IF NOT EXISTS champion_rank INT NULL,
    ADD COLUMN IF NOT EXISTS champion_title TEXT NULL;

ALTER TABLE public.stage_result_snapshots
    ALTER COLUMN branch_id DROP NOT NULL;

DROP INDEX IF EXISTS public.idx_stage_result_snapshots_unique_stage_branch;
CREATE UNIQUE INDEX IF NOT EXISTS idx_stage_result_snapshots_unique_stage
    ON public.stage_result_snapshots (tenant_id, stage_id);

CREATE OR REPLACE FUNCTION public.get_stage_completion_sql(p_stage_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_required_judge_count INT := 0;
    v_total_participants INT := 0;
    v_completed_participants INT := 0;
    v_missing_maqra_participants INT := 0;
    v_total_required_units INT := 0;
    v_finalized_units INT := 0;
    v_sp RECORD;
    v_sp_maqra_count INT;
    v_sp_finalized_units INT;
    v_all_complete BOOLEAN := false;
    v_blocking_code TEXT := NULL;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT id, tenant_id, branch_id, name
    INTO v_stage
    FROM public.stages
    WHERE id = p_stage_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'stage_id', p_stage_id,
            'total_participants_count', 0,
            'completed_participants_count', 0,
            'incomplete_participants_count', 0,
            'missing_maqra_participants_count', 0,
            'required_judge_count', 0,
            'total_required_units', 0,
            'finalized_units_count', 0,
            'all_complete', false,
            'blocking_code', 'NO_PARTICIPANTS'
        );
    END IF;

    IF NOT (public.is_superadmin() OR v_stage.tenant_id IN (SELECT public.get_user_tenants())) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki hak akses untuk membaca kelengkapan babak pada tenant lain.';
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id)
    INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = v_stage.id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    FOR v_sp IN
        SELECT sp.id, sp.participant_id
        FROM public.stage_participations sp
        WHERE sp.tenant_id = v_stage.tenant_id
          AND sp.stage_id = v_stage.id
    LOOP
        v_total_participants := v_total_participants + 1;

        SELECT COUNT(*)
        INTO v_sp_maqra_count
        FROM public.assigned_maqras am
        WHERE am.stage_participation_id = v_sp.id;

        IF v_sp_maqra_count = 0 THEN
            v_missing_maqra_participants := v_missing_maqra_participants + 1;
        END IF;

        v_total_required_units := v_total_required_units + (v_sp_maqra_count * v_required_judge_count);

        SELECT COUNT(*)
        INTO v_sp_finalized_units
        FROM public.assigned_maqras am
        JOIN (
            SELECT DISTINCT ja.judge_profile_id
            FROM public.judge_assignments ja
            JOIN public.tenant_memberships tm
              ON tm.tenant_id = ja.tenant_id
             AND tm.profile_id = ja.judge_profile_id
             AND tm.status = 'Aktif'
            WHERE ja.tenant_id = v_stage.tenant_id
              AND ja.stage_id = v_stage.id
              AND ja.status = 'Aktif'
              AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
        ) active_judges ON true
        JOIN public.judge_assessments asm
          ON asm.stage_participation_id = v_sp.id
         AND asm.assigned_maqra_id = am.id
         AND asm.judge_profile_id = active_judges.judge_profile_id
         AND asm.status = 'finalized'
         AND asm.is_locked = true
        WHERE am.stage_participation_id = v_sp.id;

        v_finalized_units := v_finalized_units + v_sp_finalized_units;

        IF v_sp_maqra_count >= 1
           AND v_required_judge_count >= 1
           AND v_sp_finalized_units = (v_sp_maqra_count * v_required_judge_count)
        THEN
            v_completed_participants := v_completed_participants + 1;
        END IF;
    END LOOP;

    v_all_complete := (
        v_total_participants > 0
        AND v_required_judge_count > 0
        AND v_missing_maqra_participants = 0
        AND v_completed_participants = v_total_participants
    );

    IF v_total_participants = 0 THEN
        v_blocking_code := 'NO_PARTICIPANTS';
    ELSIF v_required_judge_count = 0 THEN
        v_blocking_code := 'NO_JUDGES';
    ELSIF v_missing_maqra_participants > 0 THEN
        v_blocking_code := 'NO_MAQRA';
    ELSIF v_completed_participants < v_total_participants THEN
        v_blocking_code := 'INCOMPLETE_ASSESSMENTS';
    END IF;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'total_participants_count', v_total_participants,
        'completed_participants_count', v_completed_participants,
        'incomplete_participants_count', (v_total_participants - v_completed_participants),
        'missing_maqra_participants_count', v_missing_maqra_participants,
        'required_judge_count', v_required_judge_count,
        'total_required_units', v_total_required_units,
        'finalized_units_count', v_finalized_units,
        'all_complete', v_all_complete,
        'blocking_code', v_blocking_code
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_stage_completion_sql(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_stage_completion_sql(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.calculate_assessment_score_sql(
    p_tenant_id UUID,
    p_rubric_version_id UUID,
    p_error_counts JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rubric RECORD;
    v_field RECORD;
    v_cat RECORD;
    v_cat_key TEXT;
    v_count_val TEXT;
    v_count NUMERIC;
    v_target_field_name TEXT;
    v_field_max_deduction NUMERIC;
    v_deduction NUMERIC;
    v_rule_deduction_points NUMERIC;
    v_rule_max_deduction NUMERIC;
    v_crit_id UUID;
    v_crit_max_deduction NUMERIC;
    v_unit_deduction NUMERIC;
    v_raw_deduction NUMERIC;
    v_crit_deductions JSONB := '{}'::jsonb;
    v_field_deductions JSONB := '{}'::jsonb;
    v_field_scores JSONB := '{}'::jsonb;
    v_deductions JSONB := '{}'::jsonb;
    v_total_deductions NUMERIC := 0.00;
    v_final_score NUMERIC := 0.00;
    v_cur_crit_ded NUMERIC;
    v_allowed_crit NUMERIC;
    v_field_score NUMERIC;
BEGIN
    SELECT * INTO v_rubric FROM public.rubric_versions WHERE id = p_rubric_version_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Rubrik penilaian tidak ditemukan di database.';
    END IF;

    FOR v_field IN
        SELECT * FROM public.rubric_fields
        WHERE rubric_version_id = p_rubric_version_id
          AND status = 'Aktif'
        ORDER BY field_order ASC
    LOOP
        v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_field.name], '0'::jsonb);
        v_field_scores := jsonb_set(v_field_scores, ARRAY[v_field.name], to_jsonb(v_field.max_score));
    END LOOP;

    IF p_error_counts IS NOT NULL AND jsonb_typeof(p_error_counts) = 'object' THEN
        FOR v_cat_key, v_count_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_error_counts)
        LOOP
            IF v_count_val IS NULL OR TRIM(v_count_val) = '' THEN
                CONTINUE;
            END IF;

            IF NOT (v_count_val ~ '^[0-9]+$') THEN
                RAISE EXCEPTION 'Jumlah kejadian kesalahan kategori % wajib berupa bilangan bulat non-negatif.', v_cat_key;
            END IF;

            v_count := v_count_val::numeric;
            IF v_count <= 0 THEN
                CONTINUE;
            END IF;

            SELECT * INTO v_cat
            FROM public.error_categories
            WHERE tenant_id = p_tenant_id
              AND (id::text = v_cat_key OR code = v_cat_key)
              AND status = 'Aktif'
            LIMIT 1;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Kategori kesalahan % tidak ditemukan atau tidak berstatus aktif pada tenant ini.', v_cat_key;
            END IF;

            v_target_field_name := NULL;
            IF v_cat.rubric_field_id IS NOT NULL THEN
                SELECT name INTO v_target_field_name
                FROM public.rubric_fields
                WHERE id = v_cat.rubric_field_id
                  AND rubric_version_id = p_rubric_version_id
                  AND status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL AND v_cat.criterion_id IS NOT NULL THEN
                SELECT rf.name INTO v_target_field_name
                FROM public.rubric_criteria rc
                JOIN public.rubric_fields rf ON rf.id = rc.rubric_field_id
                WHERE rc.id = v_cat.criterion_id
                  AND rf.rubric_version_id = p_rubric_version_id
                  AND rf.status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL AND v_cat.deduction_rule_id IS NOT NULL THEN
                SELECT rf.name INTO v_target_field_name
                FROM public.deduction_rules dr
                JOIN public.rubric_criteria rc ON rc.id = dr.criterion_id
                JOIN public.rubric_fields rf ON rf.id = rc.rubric_field_id
                WHERE dr.id = v_cat.deduction_rule_id
                  AND rf.rubric_version_id = p_rubric_version_id
                  AND rf.status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL THEN
                SELECT name INTO v_target_field_name
                FROM public.rubric_fields
                WHERE rubric_version_id = p_rubric_version_id
                  AND status = 'Aktif'
                  AND (
                      LOWER(name) = LOWER(v_cat.name)
                      OR LOWER(code) = LOWER(v_cat.code)
                      OR (v_cat.scope IS NOT NULL AND LOWER(name) = LOWER(v_cat.scope))
                  )
                LIMIT 1;
            END IF;

            IF v_target_field_name IS NULL AND (v_rubric.code = 'RUBRIC-SENI-BACA-2025' OR v_rubric.name ILIKE '%Seni Baca%') THEN
                IF v_cat.name ILIKE '%tajwid%' OR v_cat.name ILIKE '%makharij%' OR v_cat.code IN ('tjw', 'mkh', 'idg') OR COALESCE(v_cat.scope, '') ILIKE '%tajwid%' THEN
                    v_target_field_name := 'Tajwid';
                ELSIF v_cat.name ILIKE '%fashahah%' OR v_cat.name ILIKE '%fasahah%' OR v_cat.name ILIKE '%waqf%' OR v_cat.code = 'fsh' OR COALESCE(v_cat.scope, '') ILIKE '%fashahah%' THEN
                    v_target_field_name := 'Fashahah';
                ELSIF v_cat.name ILIKE '%lagu%' OR v_cat.name ILIKE '%irama%' OR v_cat.code IN ('lag', 'lgu') OR COALESCE(v_cat.scope, '') ILIKE '%lagu%' THEN
                    v_target_field_name := 'Lagu';
                ELSIF v_cat.name ILIKE '%suara%' OR v_cat.name ILIKE '%vokal%' OR v_cat.code IN ('sua', 'sur') OR COALESCE(v_cat.scope, '') ILIKE '%suara%' THEN
                    v_target_field_name := 'Suara';
                END IF;
            END IF;

            IF v_target_field_name IS NULL THEN
                RAISE EXCEPTION 'Kategori kesalahan "%" belum terpetakan ke bidang rubrik aktif pada rubrik "%". Dilarang fallback ke bidang lain.', v_cat.name, v_rubric.name;
            END IF;

            v_unit_deduction := v_cat.default_deduction;
            v_raw_deduction := ROUND(v_count * v_unit_deduction, 2);

            IF v_cat.deduction_rule_id IS NOT NULL THEN
                SELECT dr.deduction_points, dr.max_deduction
                INTO v_rule_deduction_points, v_rule_max_deduction
                FROM public.deduction_rules dr
                WHERE dr.id = v_cat.deduction_rule_id;

                IF FOUND THEN
                    IF v_rule_deduction_points IS NOT NULL THEN
                        v_unit_deduction := v_rule_deduction_points;
                        v_raw_deduction := ROUND(v_count * v_unit_deduction, 2);
                    END IF;
                    IF v_rule_max_deduction IS NOT NULL AND v_rule_max_deduction >= 0 THEN
                        v_raw_deduction := LEAST(v_raw_deduction, v_rule_max_deduction);
                    END IF;
                END IF;
            END IF;

            IF v_cat.max_deduction IS NOT NULL AND v_cat.max_deduction >= 0 THEN
                v_raw_deduction := LEAST(v_raw_deduction, v_cat.max_deduction);
            END IF;

            IF v_cat.criterion_id IS NOT NULL THEN
                SELECT rc.id, rc.max_deduction
                INTO v_crit_id, v_crit_max_deduction
                FROM public.rubric_criteria rc
                WHERE rc.id = v_cat.criterion_id;

                IF FOUND AND v_crit_max_deduction IS NOT NULL AND v_crit_max_deduction >= 0 THEN
                    v_cur_crit_ded := COALESCE((v_crit_deductions ->> v_crit_id::text)::numeric, 0.00);
                    v_allowed_crit := GREATEST(0.00, v_crit_max_deduction - v_cur_crit_ded);
                    v_raw_deduction := LEAST(v_raw_deduction, v_allowed_crit);
                    v_crit_deductions := jsonb_set(
                        v_crit_deductions,
                        ARRAY[v_crit_id::text],
                        to_jsonb(ROUND(v_cur_crit_ded + v_raw_deduction, 2))
                    );
                END IF;
            END IF;

            v_deductions := jsonb_set(v_deductions, ARRAY[v_cat_key], to_jsonb(v_raw_deduction));

            v_deduction := COALESCE((v_field_deductions ->> v_target_field_name)::numeric, 0.00) + v_raw_deduction;
            v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_target_field_name], to_jsonb(ROUND(v_deduction, 2)));
        END LOOP;
    END IF;

    v_total_deductions := 0.00;
    v_final_score := 0.00;

    FOR v_field IN
        SELECT * FROM public.rubric_fields
        WHERE rubric_version_id = p_rubric_version_id
          AND status = 'Aktif'
        ORDER BY field_order ASC
    LOOP
        v_deduction := COALESCE((v_field_deductions ->> v_field.name)::numeric, 0.00);
        v_field_max_deduction := COALESCE(v_field.max_deduction, (v_field.max_score - v_field.min_score));
        v_deduction := LEAST(v_deduction, v_field_max_deduction);
        v_deduction := ROUND(v_deduction, 2);

        v_field_score := GREATEST(v_field.min_score, LEAST(v_field.max_score, v_field.max_score - v_deduction));
        v_field_score := ROUND(v_field_score, 2);

        v_field_scores := jsonb_set(v_field_scores, ARRAY[v_field.name], to_jsonb(v_field_score));
        v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_field.name], to_jsonb(v_deduction));

        v_total_deductions := v_total_deductions + v_deduction;
        v_final_score := v_final_score + ROUND(v_field_score * COALESCE(v_field.weight, 1), 2);
    END LOOP;

    v_total_deductions := ROUND(v_total_deductions, 2);
    v_final_score := ROUND(v_final_score, 2);

    RETURN jsonb_build_object(
        'final_score', v_final_score,
        'total_deductions', v_total_deductions,
        'field_scores', v_field_scores,
        'field_deductions', v_field_deductions,
        'deductions', v_deductions
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.calculate_assessment_score_sql(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_assessment_score_sql(UUID, UUID, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_field_score(
    p_field_scores JSONB,
    p_field_name TEXT
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_name TEXT;
    v_upper_name TEXT;
    v_raw_val TEXT;
    v_key TEXT;
    v_val TEXT;
BEGIN
    IF p_field_scores IS NULL OR jsonb_typeof(p_field_scores) <> 'object' OR p_field_name IS NULL THEN
        RETURN NULL;
    END IF;

    v_clean_name := TRIM(p_field_name);
    IF v_clean_name = '' THEN
        RETURN NULL;
    END IF;

    v_upper_name := UPPER(v_clean_name);

    v_raw_val := p_field_scores ->> v_clean_name;

    IF v_raw_val IS NULL THEN
        CASE v_upper_name
            WHEN 'TAJWID', 'TJW' THEN
                v_raw_val := COALESCE(p_field_scores ->> 'Tajwid', p_field_scores ->> 'TJW', p_field_scores ->> 'tajwid', p_field_scores ->> 'tjw');
            WHEN 'FASHAHAH', 'FSH' THEN
                v_raw_val := COALESCE(p_field_scores ->> 'Fashahah', p_field_scores ->> 'FSH', p_field_scores ->> 'fashahah', p_field_scores ->> 'fsh');
            WHEN 'LAGU', 'LGU', 'LAG' THEN
                v_raw_val := COALESCE(p_field_scores ->> 'Lagu', p_field_scores ->> 'LGU', p_field_scores ->> 'LAG', p_field_scores ->> 'lagu', p_field_scores ->> 'lgu', p_field_scores ->> 'lag');
            WHEN 'SUARA', 'SUR', 'SUA' THEN
                v_raw_val := COALESCE(p_field_scores ->> 'Suara', p_field_scores ->> 'SUR', p_field_scores ->> 'SUA', p_field_scores ->> 'suara', p_field_scores ->> 'sur', p_field_scores ->> 'sua');
            WHEN 'TAHFIZH', 'THF' THEN
                v_raw_val := COALESCE(p_field_scores ->> 'Tahfizh', p_field_scores ->> 'THF', p_field_scores ->> 'tahfizh', p_field_scores ->> 'thf');
            WHEN 'ITQAN', 'ITQ' THEN
                v_raw_val := COALESCE(p_field_scores ->> 'Itqan', p_field_scores ->> 'ITQ', p_field_scores ->> 'itqan', p_field_scores ->> 'itq');
            ELSE
                NULL;
        END CASE;
    END IF;

    IF v_raw_val IS NULL THEN
        FOR v_key, v_val IN SELECT key, value #>> '{}' FROM jsonb_each(p_field_scores)
        LOOP
            IF UPPER(TRIM(v_key)) = v_upper_name THEN
                v_raw_val := v_val;
                EXIT;
            END IF;
        END LOOP;
    END IF;

    IF v_raw_val IS NULL OR NOT (TRIM(v_raw_val) ~ '^-?[0-9]+(\.[0-9]+)?$') THEN
        RETURN NULL;
    END IF;

    RETURN TRIM(v_raw_val)::numeric;
END;
$$;

CREATE OR REPLACE FUNCTION public.compare_tie_vectors(
    p_vec_a NUMERIC[],
    p_vec_b NUMERIC[]
)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_len INT;
    v_i INT;
    v_a NUMERIC;
    v_b NUMERIC;
BEGIN
    v_len := GREATEST(COALESCE(array_length(p_vec_a, 1), 0), COALESCE(array_length(p_vec_b, 1), 0));
    IF v_len = 0 THEN
        RETURN 0;
    END IF;

    FOR v_i IN 1..v_len LOOP
        v_a := p_vec_a[v_i];
        v_b := p_vec_b[v_i];

        IF v_a IS NULL AND v_b IS NULL THEN
            CONTINUE;
        ELSIF v_a IS NOT NULL AND v_b IS NULL THEN
            RETURN -1;
        ELSIF v_a IS NULL AND v_b IS NOT NULL THEN
            RETURN 1;
        ELSIF v_a > v_b THEN
            RETURN -1;
        ELSIF v_a < v_b THEN
            RETURN 1;
        END IF;
    END LOOP;

    RETURN 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_stage_rankings(p_stage_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_rule RECORD;
    v_has_rule BOOLEAN := false;
    v_active_rules_count INT := 0;
    v_tie_break_fields TEXT[];
    v_rubric_version_id UUID := NULL;
    v_has_custom_weights BOOLEAN := false;
    v_required_judge_count INT := 0;
    v_rankings JSONB := '[]'::jsonb;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF NOT (public.is_superadmin() OR v_stage.tenant_id IN (SELECT public.get_user_tenants())) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki akses ke tenant babak ini.';
    END IF;

    SELECT COUNT(*) INTO v_active_rules_count
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (
          (v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id)
          OR (v_stage.branch_id IS NULL AND crc.branch_id IS NULL)
      );

    IF v_active_rules_count > 1 THEN
        RAISE EXCEPTION 'Konflik konfigurasi aturan kompetisi: Ditemukan % aturan berstatus Aktif untuk cabang pada babak ini.', v_active_rules_count;
    END IF;

    SELECT * INTO v_rule
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id OR crc.branch_id IS NULL)
    ORDER BY
        CASE WHEN v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC,
        crc.updated_at DESC,
        crc.created_at DESC
    LIMIT 1;

    v_has_rule := FOUND;

    IF v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN
        SELECT COALESCE(
            ARRAY(
                SELECT TRIM(elem)
                FROM unnest(v_rule.tie_break_order) WITH ORDINALITY AS t(elem, ord)
                WHERE LOWER(TRIM(elem)) <> 'total' AND TRIM(elem) <> ''
                ORDER BY ord ASC
            ),
            ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara']
        ) INTO v_tie_break_fields;
        v_rubric_version_id := v_rule.rubric_version_id;
    ELSE
        v_tie_break_fields := ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara'];
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT jass.rubric_version_id INTO v_rubric_version_id
        FROM public.stage_participations sp
        JOIN public.judge_assessments jass ON jass.stage_participation_id = sp.id
        WHERE sp.stage_id = p_stage_id AND sp.tenant_id = v_stage.tenant_id
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT rv.id INTO v_rubric_version_id
        FROM public.rubric_versions rv
        WHERE rv.tenant_id = v_stage.tenant_id AND rv.status = 'Aktif'
        ORDER BY CASE WHEN v_stage.branch_id IS NOT NULL AND rv.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.rubric_fields rf
            WHERE rf.rubric_version_id = v_rubric_version_id
              AND rf.status = 'Aktif'
              AND COALESCE(rf.weight, 1) <> 1
        ) INTO v_has_custom_weights;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    WITH active_judges AS (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND ja.status = 'Aktif'
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
    ),
    valid_assessments AS (
        SELECT jass.*
        FROM public.judge_assessments jass
        JOIN active_judges aj ON aj.judge_profile_id = jass.judge_profile_id
        WHERE jass.tenant_id = v_stage.tenant_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    ),
    participant_agg AS (
        SELECT
            sp.id AS stage_participation_id,
            sp.participant_id,
            p.name AS participant_name,
            sp.lottery_number,
            COALESCE(k.name, '-') AS kafilah_name,
            COALESCE(v_stage.branch_id, p.branch_id) AS branch_id,
            COALESCE(b.name, 'Semua Cabang') AS branch_name,
            (
                SELECT COUNT(*) FROM public.assigned_maqras am
                WHERE am.stage_participation_id = sp.id
            )::int AS maqra_count,
            (
                SELECT COUNT(*)
                FROM public.assigned_maqras am
                JOIN valid_assessments va
                  ON va.stage_participation_id = sp.id
                 AND va.assigned_maqra_id = am.id
                WHERE am.stage_participation_id = sp.id
            )::int AS finalized_units_count,
            (
                SELECT COUNT(DISTINCT va.judge_profile_id)
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            )::int AS finalized_judge_count,
            (
                SELECT CASE
                    WHEN COUNT(va.id) = 0 THEN NULL
                    WHEN v_has_custom_weights AND v_rubric_version_id IS NOT NULL THEN
                        COALESCE(
                            (
                                SELECT ROUND(SUM(field_avg * COALESCE(rf.weight, 1)), 2)
                                FROM public.rubric_fields rf
                                CROSS JOIN LATERAL (
                                    SELECT AVG(public.get_field_score(va2.field_scores, rf.name)) AS field_avg
                                    FROM valid_assessments va2
                                    WHERE va2.stage_participation_id = sp.id
                                ) fa
                                WHERE rf.rubric_version_id = v_rubric_version_id
                                  AND rf.status = 'Aktif'
                                  AND fa.field_avg IS NOT NULL
                            ),
                            ROUND(AVG(va.final_score)::numeric, 2)
                        )
                    ELSE
                        ROUND(AVG(va.final_score)::numeric, 2)
                END
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            ) AS computed_score,
            (
                SELECT COALESCE(
                    jsonb_object_agg(fname, fval) FILTER (WHERE fval IS NOT NULL),
                    '{}'::jsonb
                )
                FROM (
                    SELECT DISTINCT fname
                    FROM (
                        SELECT rf.name AS fname
                        FROM public.rubric_fields rf
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                        UNION
                        SELECT unnest(v_tie_break_fields) AS fname
                    ) fn
                    WHERE fname IS NOT NULL AND TRIM(fname) <> ''
                ) all_fields
                CROSS JOIN LATERAL (
                    SELECT ROUND(AVG(public.get_field_score(va.field_scores, all_fields.fname)), 2) AS fval
                    FROM valid_assessments va
                    WHERE va.stage_participation_id = sp.id
                ) calc
            ) AS field_scores
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
    ),
    participant_vectors AS (
        SELECT
            pa.*,
            (
                pa.maqra_count >= 1
                AND v_required_judge_count >= 1
                AND pa.finalized_units_count = (pa.maqra_count * v_required_judge_count)
            ) AS is_complete,
            CASE
                WHEN pa.computed_score IS NULL THEN NULL::numeric[]
                ELSE ARRAY[pa.computed_score] || COALESCE(
                    ARRAY(
                        SELECT (
                            SELECT ROUND(AVG(public.get_field_score(va.field_scores, crit_name)), 2)
                            FROM valid_assessments va
                            WHERE va.stage_participation_id = pa.stage_participation_id
                        )
                        FROM unnest(v_tie_break_fields) WITH ORDINALITY AS t(crit_name, ord)
                        ORDER BY ord ASC
                    ),
                    ARRAY[]::numeric[]
                )
            END AS tie_vector
        FROM participant_agg pa
    ),
    ranked_participants AS (
        SELECT
            pv.*,
            CASE
                WHEN pv.computed_score IS NULL THEN NULL::int
                ELSE (
                    1 + (
                        SELECT COUNT(*)
                        FROM participant_vectors other
                        WHERE other.computed_score IS NOT NULL
                          AND other.participant_id <> pv.participant_id
                          AND public.compare_tie_vectors(other.tie_vector, pv.tie_vector) < 0
                    )
                )::int
            END AS true_rank,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND public.compare_tie_vectors(pv.tie_vector, other.tie_vector) = 0
                )
            END AS is_tied,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND other.computed_score = pv.computed_score
                )
            END AS has_same_total_score
        FROM participant_vectors pv
    ),
    ordered_participants AS (
        SELECT
            rp.*,
            ROW_NUMBER() OVER (
                ORDER BY
                    CASE WHEN rp.computed_score IS NULL THEN 1 ELSE 0 END ASC,
                    rp.true_rank ASC NULLS LAST,
                    rp.lottery_number ASC NULLS LAST,
                    rp.participant_id ASC
            )::int AS display_order
        FROM ranked_participants rp
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'stage_participation_id', op.stage_participation_id,
                'participant_id', op.participant_id,
                'participant_name', op.participant_name,
                'lottery_number', op.lottery_number,
                'kafilah_name', op.kafilah_name,
                'branch_id', op.branch_id,
                'branch_name', op.branch_name,
                'computed_score', op.computed_score,
                'final_score', op.computed_score,
                'field_scores', op.field_scores,
                'tie_vector', to_jsonb(op.tie_vector),
                'rank', op.true_rank,
                'display_order', op.display_order,
                'is_tied', op.is_tied,
                'has_same_total_score', op.has_same_total_score,
                'is_complete', op.is_complete,
                'finalized_judge_count', op.finalized_judge_count,
                'required_judge_count', v_required_judge_count,
                'tie_break_note', CASE
                    WHEN op.is_tied THEN 'Nilai seri identik pada seluruh kriteria bidang (Perlu Keputusan Sidang Pleno / Resolusi Seri)'
                    WHEN op.has_same_total_score THEN 'Diselesaikan melalui urutan tie-break resmi (' || array_to_string(v_tie_break_fields, ' > ') || ')'
                    ELSE NULL
                END
            )
            ORDER BY op.display_order ASC
        ),
        '[]'::jsonb
    ) INTO v_rankings
    FROM ordered_participants op;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'tenant_id', v_stage.tenant_id,
        'branch_id', v_stage.branch_id,
        'qualification_quota', v_stage.qualification_quota,
        'champion_count', COALESCE(v_stage.champion_count, 3),
        'rubric_version_id', v_rubric_version_id,
        'tie_break_order', CASE
            WHEN v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN to_jsonb(v_rule.tie_break_order)
            ELSE to_jsonb(ARRAY['total'] || v_tie_break_fields)
        END,
        'required_judge_count', v_required_judge_count,
        'all_finalized', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'can_finalize', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'rankings', v_rankings
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) TO authenticated;

DROP FUNCTION IF EXISTS public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB);

CREATE OR REPLACE FUNCTION public.advance_stage_qualifiers(
    p_stage_id UUID,
    p_next_stage_id UUID,
    p_qualified_participant_ids UUID[],
    p_override_reasons JSONB DEFAULT '{}'::jsonb,
    p_rankings_snapshot JSONB DEFAULT '[]'::jsonb,
    p_tie_resolution JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_stage RECORD;
    v_next_stage public.stages%ROWTYPE;
    v_override_key TEXT;
    v_override_val TEXT;
    v_participation_count INT;
    v_qualified_count INT;
    v_assigned_judges_count INT;
    v_unassigned_maqra_count INT;
    v_incomplete_count INT;
    v_invalid_participant_count INT;
    v_unjustified_override_count INT;
    v_unresolved_critical_tie_count INT := 0;
    v_computed_data JSONB;
    v_rankings_arr JSONB;
    v_rubric_version_id UUID;
    v_tie_break_rule_used TEXT;
    v_champion_count INT;
    v_authoritative_snapshot JSONB;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Babak ini sudah pernah difinalisasi sebelumnya.';
    END IF;

    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki wewenang administrator pada tenant ini.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    SELECT COUNT(*) INTO v_participation_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    IF v_participation_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Tidak ada peserta terdaftar pada babak ini.';
    END IF;

    v_qualified_count := COALESCE(array_length(p_qualified_participant_ids, 1), 0);
    v_champion_count := GREATEST(1, COALESCE(v_stage.champion_count, 3));

    IF p_next_stage_id IS NOT NULL THEN
        IF v_stage.qualification_quota <= 0 THEN
            RAISE EXCEPTION 'Kuota kelulusan pada babak ini tidak valid.';
        END IF;
        IF v_qualified_count > v_stage.qualification_quota THEN
            RAISE EXCEPTION 'Jumlah peserta yang diloloskan (%) melebihi kuota babak (%).', v_qualified_count, v_stage.qualification_quota;
        END IF;
    END IF;

    IF p_override_reasons IS NOT NULL AND jsonb_typeof(p_override_reasons) = 'object' THEN
        FOR v_override_key, v_override_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_override_reasons)
        LOOP
            IF v_override_val IS NULL OR LENGTH(TRIM(v_override_val)) < 5 THEN
                RAISE EXCEPTION 'Pengesahan babak ditolak: Alasan override manual untuk peserta % wajib diisi minimal 5 karakter.', v_override_key;
            END IF;
        END LOOP;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_assigned_judges_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
      AND ja.status = 'Aktif';

    IF v_assigned_judges_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Belum ada penugasan majelis hakim resmi (judge_assignments) yang aktif pada babak ini.';
    END IF;

    IF v_qualified_count > 0 THEN
        SELECT COUNT(*) INTO v_invalid_participant_count
        FROM unnest(p_qualified_participant_ids) AS q_pid
        LEFT JOIN public.stage_participations sp
               ON sp.participant_id = q_pid
              AND sp.stage_id = p_stage_id
              AND sp.tenant_id = v_stage.tenant_id
        LEFT JOIN public.participants p
               ON p.id = q_pid
              AND p.tenant_id = v_stage.tenant_id
        WHERE sp.id IS NULL
           OR (v_stage.branch_id IS NOT NULL AND p.branch_id <> v_stage.branch_id);

        IF v_invalid_participant_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Terdapat peserta lolos yang tidak terdaftar pada babak atau cabang lomba ini.';
        END IF;
    END IF;

    SELECT COUNT(*) INTO v_unassigned_maqra_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND NOT EXISTS (
          SELECT 1 FROM public.assigned_maqras am
          WHERE am.stage_participation_id = sp.id
            AND am.tenant_id = v_stage.tenant_id
      );

    IF v_unassigned_maqra_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang belum memiliki penetapan maqra pada babak ini.', v_unassigned_maqra_count;
    END IF;

    SELECT COUNT(*) INTO v_incomplete_count
    FROM public.stage_participations sp
    JOIN public.assigned_maqras am
      ON am.stage_participation_id = sp.id
     AND am.tenant_id = sp.tenant_id
    CROSS JOIN (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
          AND ja.status = 'Aktif'
    ) req_judges
    LEFT JOIN public.judge_assessments jass
           ON jass.stage_participation_id = sp.id
          AND jass.assigned_maqra_id = am.id
          AND jass.judge_profile_id = req_judges.judge_profile_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND jass.id IS NULL;

    IF v_incomplete_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % lembar penilaian (peserta x maqra x hakim) yang belum difinalisasi.', v_incomplete_count;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT * INTO v_next_stage FROM public.stages WHERE id = p_next_stage_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Babak lanjutan tidak ditemukan.';
        END IF;
        IF v_next_stage.tenant_id <> v_stage.tenant_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian tenant: Babak lanjutan berada pada tenant berbeda.';
        END IF;
        IF v_stage.branch_id IS NOT NULL AND v_next_stage.branch_id IS NOT NULL AND v_next_stage.branch_id <> v_stage.branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Babak lanjutan berada pada cabang lomba berbeda.';
        END IF;
    END IF;

    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    v_computed_data := public.compute_stage_rankings(p_stage_id);
    v_rankings_arr := COALESCE(v_computed_data -> 'rankings', '[]'::jsonb);
    v_rubric_version_id := NULLIF(v_computed_data ->> 'rubric_version_id', '')::uuid;
    SELECT COALESCE(string_agg(elem, ' > '), 'total > Tajwid > Lagu > Fashahah')
    INTO v_tie_break_rule_used
    FROM jsonb_array_elements_text(COALESCE(v_computed_data -> 'tie_break_order', '["total","Tajwid","Lagu","Fashahah"]'::jsonb)) AS elem;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    tie_groups AS (
        SELECT
            pr.true_rank,
            COUNT(*) AS group_size,
            MIN(pr.display_order) AS min_order,
            MAX(pr.display_order) AS max_order,
            BOOL_OR(
                p_tie_resolution IS NOT NULL
                AND jsonb_typeof(p_tie_resolution) = 'object'
                AND (p_tie_resolution ? pr.participant_id::text)
            ) AS has_tie_resolution,
            BOOL_OR(
                p_override_reasons IS NOT NULL
                AND jsonb_typeof(p_override_reasons) = 'object'
                AND LENGTH(TRIM(COALESCE(p_override_reasons ->> pr.participant_id::text, ''))) >= 5
            ) AS has_override_reason
        FROM parsed_rankings pr
        WHERE pr.is_tied = true
        GROUP BY pr.true_rank
    )
    SELECT COUNT(*) INTO v_unresolved_critical_tie_count
    FROM tie_groups tg
    WHERE (
        (p_next_stage_id IS NOT NULL AND tg.min_order <= v_stage.qualification_quota AND tg.max_order > v_stage.qualification_quota)
        OR
        (p_next_stage_id IS NULL AND tg.true_rank <= v_champion_count)
    )
    AND NOT (tg.has_tie_resolution AND tg.has_override_reason);

    IF v_unresolved_critical_tie_count > 0 THEN
        RAISE EXCEPTION 'UNRESOLVED_CRITICAL_TIE: Pengesahan babak diblokir: Terjadi nilai seri identik pada seluruh kriteria tie-break di batas kuota atau podium juara. Keputusan wajib menyertakan resolusi seri (p_tie_resolution) dan alasan override resmi (p_override_reasons minimal 5 karakter).';
    END IF;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    resolved_order AS (
        SELECT
            pr.stage_participation_id,
            pr.participant_id,
            pr.computed_score,
            pr.true_rank,
            pr.is_tied,
            ROW_NUMBER() OVER (
                ORDER BY
                    pr.true_rank ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND (p_tie_resolution ->> pr.participant_id::text) ~ '^[0-9]+(\.[0-9]+)?$'
                        THEN (p_tie_resolution ->> pr.participant_id::text)::numeric
                        ELSE NULL
                    END ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND LOWER(COALESCE(p_tie_resolution ->> pr.participant_id::text, '')) IN ('true', 'qualified', 'lolos', 'winner')
                        THEN 0
                        WHEN pr.is_tied AND (pr.participant_id = ANY(p_qualified_participant_ids))
                        THEN 0
                        ELSE 1
                    END ASC,
                    pr.display_order ASC
            )::int AS resolved_rank
        FROM parsed_rankings pr
    )
    UPDATE public.stage_participations sp
    SET final_score = ro.computed_score,
        rank = ro.resolved_rank
    FROM resolved_order ro
    WHERE sp.id = ro.stage_participation_id;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT COUNT(*) INTO v_unjustified_override_count
        FROM public.stage_participations sp
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          AND (
              (sp.participant_id = ANY(p_qualified_participant_ids) AND sp.rank > v_stage.qualification_quota)
              OR
              (NOT (sp.participant_id = ANY(p_qualified_participant_ids)) AND sp.rank <= v_stage.qualification_quota)
          )
          AND LENGTH(TRIM(COALESCE(p_override_reasons ->> sp.participant_id::text, ''))) < 5;

        IF v_unjustified_override_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Setiap perubahan kelulusan terhadap peringkat kuota (meloloskan di luar kuota atau menggugurkan di dalam kuota) wajib disertai alasan override minimal 5 karakter.';
        END IF;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        UPDATE public.stage_participations sp
        SET is_qualified = (sp.participant_id = ANY(p_qualified_participant_ids)),
            champion_rank = NULL,
            champion_title = NULL,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE WHEN sp.participant_id = ANY(p_qualified_participant_ids) THEN 'Lolos Kuota Peringkat' ELSE 'Tidak Masuk Kuota' END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    ELSE
        UPDATE public.stage_participations sp
        SET is_qualified = false,
            champion_rank = CASE WHEN sp.rank <= v_champion_count THEN sp.rank ELSE NULL END,
            champion_title = CASE WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text ELSE NULL END,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE
                    WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text
                    ELSE 'Finalis Peringkat ' || sp.rank::text
                END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    END IF;

    UPDATE public.participants p
    SET status = CASE
        WHEN p_next_stage_id IS NOT NULL THEN
            CASE WHEN p.id = ANY(p_qualified_participant_ids) THEN 'Menunggu' ELSE 'Gugur' END
        ELSE 'Final'
    END,
    updated_at = v_now
    WHERE p.id IN (
        SELECT participant_id FROM public.stage_participations
        WHERE stage_id = p_stage_id AND tenant_id = v_stage.tenant_id
    );

    IF p_next_stage_id IS NOT NULL AND v_qualified_count > 0 THEN
        INSERT INTO public.stage_participations (
            id,
            tenant_id,
            stage_id,
            participant_id,
            lottery_number,
            status,
            created_at,
            updated_at
        )
        SELECT
            gen_random_uuid(),
            v_stage.tenant_id,
            v_next_stage.id,
            q_pid,
            (SELECT lottery_number FROM public.participants WHERE id = q_pid),
            'Belum Dimulai',
            v_now,
            v_now
        FROM unnest(p_qualified_participant_ids) AS q_pid
        WHERE NOT EXISTS (
            SELECT 1 FROM public.stage_participations sp_exist
            WHERE sp_exist.stage_id = v_next_stage.id
              AND sp_exist.participant_id = q_pid
        );
    END IF;

    UPDATE public.stages
    SET is_finalized = true,
        finalized_at = v_now,
        status = 'Selesai'
    WHERE id = p_stage_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'participant_id', sp.participant_id,
                'participantId', sp.participant_id,
                'participant_name', p.name,
                'participantName', p.name,
                'lottery_number', sp.lottery_number,
                'lotteryNumber', sp.lottery_number,
                'kafilah_name', COALESCE(k.name, '-'),
                'kafilahName', COALESCE(k.name, '-'),
                'branch_id', COALESCE(v_stage.branch_id, p.branch_id),
                'branchId', COALESCE(v_stage.branch_id, p.branch_id),
                'branch_name', COALESCE(b.name, 'Semua Cabang'),
                'branchName', COALESCE(b.name, 'Semua Cabang'),
                'stage_id', p_stage_id,
                'stageId', p_stage_id,
                'stage_name', v_stage.name,
                'stageName', v_stage.name,
                'final_score', sp.final_score,
                'totalScore', sp.final_score,
                'field_scores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'fieldScores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'rank', sp.rank,
                'is_qualified', sp.is_qualified,
                'isQualified', sp.is_qualified,
                'champion_rank', sp.champion_rank,
                'championRank', sp.champion_rank,
                'champion_title', sp.champion_title,
                'championTitle', sp.champion_title,
                'qualification_reason', sp.qualification_reason,
                'reason', sp.qualification_reason,
                'tieBreakResolvedBy', r_elem ->> 'tie_break_note'
            )
            ORDER BY sp.rank ASC, sp.lottery_number ASC
        ),
        '[]'::jsonb
    ) INTO v_authoritative_snapshot
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
    LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
    LEFT JOIN LATERAL (
        SELECT elem
        FROM jsonb_array_elements(v_rankings_arr) AS elem
        WHERE (elem ->> 'participant_id')::uuid = sp.participant_id
        LIMIT 1
    ) r_match(r_elem) ON true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    INSERT INTO public.stage_result_snapshots (
        tenant_id,
        stage_id,
        branch_id,
        quota,
        rubric_version_id,
        tie_break_rule_used,
        finalized_by,
        rankings_snapshot
    )
    VALUES (
        v_stage.tenant_id,
        p_stage_id,
        v_stage.branch_id,
        CASE WHEN p_next_stage_id IS NOT NULL THEN v_stage.qualification_quota ELSE v_champion_count END,
        v_rubric_version_id,
        v_tie_break_rule_used,
        v_actor_id,
        v_authoritative_snapshot
    )
    ON CONFLICT (tenant_id, stage_id) DO NOTHING;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_FINALIZED',
        'Stage: ' || v_stage.name || ' (ID: ' || p_stage_id::text || ')',
        CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Pengesahan resmi babak ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' peserta diloloskan ke ' || COALESCE(v_next_stage.name, 'Babak Lanjutan')
            ELSE
                'Pengesahan resmi hasil kejuaraan babak final ' || v_stage.name || ' dengan ' || LEAST(v_participation_count, v_champion_count)::text || ' juara ditetapkan.'
        END,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Babak berhasil disahkan secara resmi dan peserta lolos telah dipindahkan.',
        'qualified_count', v_qualified_count,
        'champion_count', CASE WHEN p_next_stage_id IS NULL THEN LEAST(v_participation_count, v_champion_count) ELSE 0 END,
        'next_stage_id', p_next_stage_id
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) TO authenticated;

-- T7 (Audit Lanjutan): backfill 'Diverifikasi' hanya sekali, saat kolom pertama kali dibuat.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'participants' AND column_name = 'verification_status'
    ) THEN
        ALTER TABLE public.participants
          ADD COLUMN verification_status VARCHAR(20) NOT NULL DEFAULT 'Diajukan'
            CHECK (verification_status IN ('Diajukan', 'Diverifikasi', 'Ditolak'));
        UPDATE public.participants
        SET verification_status = 'Diverifikasi'
        WHERE verification_status = 'Diajukan';
    END IF;
END $$;

ALTER TABLE public.participants
  ADD COLUMN IF NOT EXISTS verification_note TEXT NULL,
  ADD COLUMN IF NOT EXISTS verified_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ NULL;

CREATE OR REPLACE FUNCTION public.verify_participant(
    p_tenant_id UUID,
    p_participant_id UUID,
    p_status VARCHAR,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_part public.participants%ROWTYPE;
    v_clean_note TEXT;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Tidak terautentikasi.';
    END IF;

    IF NOT (public.is_tenant_admin(p_tenant_id) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang berwenang memverifikasi berkas peserta.';
    END IF;

    IF p_status NOT IN ('Diajukan', 'Diverifikasi', 'Ditolak') THEN
        RAISE EXCEPTION 'Status verifikasi "%" tidak valid. Gunakan Diajukan, Diverifikasi, atau Ditolak.', p_status;
    END IF;

    v_clean_note := NULLIF(TRIM(COALESCE(p_note, '')), '');
    IF p_status = 'Ditolak' AND (v_clean_note IS NULL OR LENGTH(v_clean_note) < 3) THEN
        RAISE EXCEPTION 'VERIFICATION_NOTE_REQUIRED: Penolakan berkas peserta wajib menyertakan alasan penolakan (minimal 3 karakter).';
    END IF;

    SELECT * INTO v_part
    FROM public.participants
    WHERE id = p_participant_id AND tenant_id = p_tenant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Peserta tidak ditemukan pada tenant ini.';
    END IF;

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    UPDATE public.participants
    SET verification_status = p_status,
        verification_note = v_clean_note,
        verified_by = v_actor_id,
        verified_at = now(),
        updated_at = now()
    WHERE id = p_participant_id
      AND tenant_id = p_tenant_id;

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    SELECT name, role INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    INSERT INTO public.audit_logs (
        tenant_id, actor_id, actor_name, action, target, summary, outcome
    ) VALUES (
        p_tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'PARTICIPANT_VERIFICATION_UPDATED',
        'Participant: ' || v_part.name || ' (' || v_part.participant_code || ')',
        'Status verifikasi berkas peserta diubah menjadi ' || p_status || COALESCE(' — Catatan: ' || v_clean_note, ''),
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'participant_id', p_participant_id,
        'verification_status', p_status,
        'verification_note', v_clean_note,
        'verified_by', v_actor_id,
        'verified_at', now()
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.verify_participant(UUID, UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_participant(UUID, UUID, VARCHAR, TEXT) TO authenticated;

ALTER TABLE public.lottery_draw_logs
  ADD COLUMN IF NOT EXISTS seed_hex TEXT NULL,
  ADD COLUMN IF NOT EXISTS seed_sha256 TEXT NULL,
  ADD COLUMN IF NOT EXISTS draw_mode VARCHAR(30) NOT NULL DEFAULT 'both'
    CHECK (draw_mode IN ('lottery_number', 'maqra', 'both'));

CREATE OR REPLACE FUNCTION public.lottery_sort_key(p_seed TEXT, p_a TEXT, p_b TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = public, pg_temp
AS $$
    SELECT encode(sha256(convert_to(p_seed || ':' || p_a || ':' || p_b, 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.draw_lottery_server(
    p_tenant_id UUID,
    p_stage_id UUID,
    p_branch_id UUID DEFAULT NULL,
    p_level_id UUID DEFAULT NULL,
    p_questions_per_participant INT DEFAULT 1,
    p_draw_mode VARCHAR DEFAULT 'both',
    p_notes TEXT DEFAULT NULL,
    p_participant_ids UUID[] DEFAULT NULL,
    p_question_pool_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_profile RECORD;
    v_actor_name VARCHAR(150);
    v_stage public.stages%ROWTYPE;
    v_branch_name VARCHAR(150);
    v_level_name VARCHAR(150);
    v_seed_hex TEXT;
    v_seed_sha256 TEXT;
    v_draw_version INT;
    v_draw_log_id UUID := gen_random_uuid();
    v_now TIMESTAMPTZ := now();
    v_unverified RECORD;
    v_part RECORD;
    v_sp public.stage_participations%ROWTYPE;
    v_idx INT := 0;
    v_new_lottery_no VARCHAR(30);
    v_used_q_ids UUID[] := ARRAY[]::uuid[];
    v_picked_q_ids UUID[];
    v_picked_q_codes TEXT[];
    v_first_q public.questions%ROWTYPE;
    v_q_id UUID;
    v_all_p_ids TEXT[] := ARRAY[]::text[];
    v_all_q_ids TEXT[] := ARRAY[]::text[];
    v_draw_results JSONB := '[]'::jsonb;
    v_target_count INT := 0;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Tidak terautentikasi: Sesi pengguna tidak ditemukan.';
    END IF;

    IF NOT (public.is_tenant_admin(p_tenant_id) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang berwenang menjalankan undian server.';
    END IF;

    IF p_draw_mode NOT IN ('lottery_number', 'maqra', 'both') THEN
        RAISE EXCEPTION 'Mode undian "%" tidak valid. Gunakan lottery_number, maqra, atau both.', p_draw_mode;
    END IF;

    IF COALESCE(p_questions_per_participant, 1) < 1 THEN
        RAISE EXCEPTION 'Jumlah maqra per peserta minimal 1.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan pada tenant ini.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'STAGE_ALREADY_FINALIZED: Pengundian ditolak karena Babak "%" telah difinalisasi secara resmi.', v_stage.name;
    END IF;

    -- Blokir pengundian ulang apabila sudah ada lembar penilaian pada babak ini
    IF EXISTS (
        SELECT 1
        FROM public.judge_assessments ja
        JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = p_tenant_id
    ) THEN
        RAISE EXCEPTION 'STAGE_ASSESSMENTS_ALREADY_STARTED: Pengundian ditolak karena penilaian dewan hakim sudah dimulai pada babak "%".', v_stage.name;
    END IF;

    SELECT name, role INTO v_actor_profile FROM public.profiles WHERE id = v_actor_id;
    v_actor_name := COALESCE(NULLIF(TRIM(v_actor_profile.name), ''), 'Administrator MTQ');

    IF p_branch_id IS NOT NULL THEN
        SELECT name INTO v_branch_name FROM public.branches WHERE id = p_branch_id AND tenant_id = p_tenant_id;
    ELSIF v_stage.branch_id IS NOT NULL THEN
        SELECT name INTO v_branch_name FROM public.branches WHERE id = v_stage.branch_id AND tenant_id = p_tenant_id;
    END IF;

    IF p_level_id IS NOT NULL THEN
        SELECT name INTO v_level_name FROM public.levels WHERE id = p_level_id AND tenant_id = p_tenant_id;
    END IF;

    -- Periksa apakah ada peserta dalam cakupan undian yang belum berstatus 'Diverifikasi'
    SELECT p.id, p.name, p.verification_status
    INTO v_unverified
    FROM public.participants p
    LEFT JOIN public.stage_participations sp
      ON sp.participant_id = p.id
     AND sp.stage_id = p_stage_id
     AND sp.tenant_id = p_tenant_id
    WHERE p.tenant_id = p_tenant_id
      AND (
          (p_participant_ids IS NOT NULL AND array_length(p_participant_ids, 1) > 0 AND p.id = ANY(p_participant_ids))
          OR (
              (p_participant_ids IS NULL OR array_length(p_participant_ids, 1) IS NULL)
              AND (sp.id IS NOT NULL OR p.stage_id = p_stage_id OR (p.stage_id IS NULL AND v_stage.stage_order = 1))
              AND (COALESCE(p_branch_id, v_stage.branch_id) IS NULL OR p.branch_id = COALESCE(p_branch_id, v_stage.branch_id))
              AND (p_level_id IS NULL OR p.level_id = p_level_id)
          )
      )
      AND COALESCE(p.verification_status, 'Diajukan') <> 'Diverifikasi'
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'PARTICIPANT_NOT_VERIFIED: Peserta "%" belum diverifikasi berkasnya (status: %). Hanya peserta berstatus Diverifikasi yang dapat mengikuti undian.', v_unverified.name, v_unverified.verification_status;
    END IF;

    -- Benih acak kriptografis di server. gen_random_bytes (pgcrypto) bila tersedia;
    -- jika tidak, gen_random_uuid() bawaan PostgreSQL 13+ (juga CSPRNG). Tidak ada fallback deterministik.
    BEGIN
        EXECUTE 'SELECT encode(gen_random_bytes(16), ''hex'')' INTO v_seed_hex;
    EXCEPTION WHEN undefined_function THEN
        v_seed_hex := replace(gen_random_uuid()::text, '-', '');
    END;
    IF v_seed_hex IS NULL OR length(v_seed_hex) < 32 THEN
        RAISE EXCEPTION 'LOTTERY_SEED_UNAVAILABLE: Benih acak server tidak dapat dibangkitkan.';
    END IF;

    -- SHA-256 asli (fungsi bawaan PostgreSQL 11+), dicatat agar benih dapat diverifikasi publik
    v_seed_sha256 := encode(sha256(convert_to(v_seed_hex, 'UTF8')), 'hex');

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- Acak urutan peserta secara deterministik dari benih (dapat direproduksi via verify_lottery_draw)
    FOR v_part IN
        SELECT p.*
        FROM public.participants p
        LEFT JOIN public.stage_participations sp
          ON sp.participant_id = p.id
         AND sp.stage_id = p_stage_id
         AND sp.tenant_id = p_tenant_id
        WHERE p.tenant_id = p_tenant_id
          AND COALESCE(p.verification_status, 'Diajukan') = 'Diverifikasi'
          AND (
              (p_participant_ids IS NOT NULL AND array_length(p_participant_ids, 1) > 0 AND p.id = ANY(p_participant_ids))
              OR (
                  (p_participant_ids IS NULL OR array_length(p_participant_ids, 1) IS NULL)
                  AND (sp.id IS NOT NULL OR p.stage_id = p_stage_id OR (p.stage_id IS NULL AND v_stage.stage_order = 1))
                  AND (COALESCE(p_branch_id, v_stage.branch_id) IS NULL OR p.branch_id = COALESCE(p_branch_id, v_stage.branch_id))
                  AND (p_level_id IS NULL OR p.level_id = p_level_id)
              )
          )
        ORDER BY public.lottery_sort_key(v_seed_hex, p.id::text, ''), p.id
    LOOP
        v_idx := v_idx + 1;
        v_target_count := v_target_count + 1;
        v_all_p_ids := array_append(v_all_p_ids, v_part.id::text);

        SELECT * INTO v_sp
        FROM public.stage_participations
        WHERE stage_id = p_stage_id
          AND participant_id = v_part.id
          AND tenant_id = p_tenant_id
        LIMIT 1;

        IF NOT FOUND THEN
            INSERT INTO public.stage_participations (
                id, tenant_id, stage_id, participant_id, lottery_number, status, created_at, updated_at
            ) VALUES (
                gen_random_uuid(), p_tenant_id, p_stage_id, v_part.id,
                v_part.lottery_number, 'Belum Dimulai', v_now, v_now
            ) RETURNING * INTO v_sp;
        END IF;

        IF p_draw_mode IN ('lottery_number', 'both') THEN
            v_new_lottery_no := LPAD(v_idx::text, 2, '0');
            UPDATE public.stage_participations
            SET lottery_number = v_new_lottery_no,
                updated_at = v_now
            WHERE id = v_sp.id;

            UPDATE public.participants
            SET stage_id = COALESCE(stage_id, p_stage_id),
                updated_at = v_now
            WHERE id = v_part.id
              AND tenant_id = p_tenant_id;
        ELSE
            v_new_lottery_no := COALESCE(v_sp.lottery_number, v_part.lottery_number, LPAD(v_idx::text, 2, '0'));
        END IF;

        v_picked_q_ids := ARRAY[]::uuid[];
        v_picked_q_codes := ARRAY[]::text[];

        IF p_draw_mode IN ('maqra', 'both') THEN
            -- Pilih p_questions_per_participant soal aktif yang sesuai 3D (cabang + jenjang + babak),
            -- prioritaskan soal yang belum terpakai pada batch ini (sampling without replacement sebelum daur ulang)
            SELECT
                ARRAY_AGG(sub.id ORDER BY sub.ord),
                ARRAY_AGG((sub.code || ' - ' || sub.title) ORDER BY sub.ord)
            INTO v_picked_q_ids, v_picked_q_codes
            FROM (
                SELECT
                    q.id,
                    q.code,
                    q.title,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            CASE WHEN q.id = ANY(v_used_q_ids) THEN 1 ELSE 0 END ASC,
                            public.lottery_sort_key(v_seed_hex, v_part.id::text, q.id::text) ASC,
                            q.id ASC
                    ) AS ord
                FROM public.questions q
                WHERE q.tenant_id = p_tenant_id
                  AND q.status = 'Aktif'
                  AND (q.stage_id IS NULL OR q.stage_id = p_stage_id)
                  AND (COALESCE(p_branch_id, v_stage.branch_id, v_part.branch_id) IS NULL OR q.branch_id IS NULL OR q.branch_id = COALESCE(p_branch_id, v_stage.branch_id, v_part.branch_id))
                  AND (COALESCE(p_level_id, v_part.level_id) IS NULL OR q.level_id IS NULL OR q.level_id = COALESCE(p_level_id, v_part.level_id))
                  AND (p_question_pool_ids IS NULL OR array_length(p_question_pool_ids, 1) IS NULL OR q.id = ANY(p_question_pool_ids))
                LIMIT p_questions_per_participant
            ) sub;

            IF v_picked_q_ids IS NULL OR COALESCE(array_length(v_picked_q_ids, 1), 0) < p_questions_per_participant THEN
                RAISE EXCEPTION 'INSUFFICIENT_QUESTION_POOL: Jumlah soal aktif yang sesuai cabang/jenjang/babak tidak mencukupi untuk peserta "%" (butuh %, tersedia %).',
                    v_part.name, p_questions_per_participant, COALESCE(array_length(v_picked_q_ids, 1), 0);
            END IF;

            DELETE FROM public.assigned_maqras
            WHERE stage_participation_id = v_sp.id
              AND tenant_id = p_tenant_id;

            FOREACH v_q_id IN ARRAY v_picked_q_ids
            LOOP
                INSERT INTO public.assigned_maqras (
                    id, tenant_id, stage_participation_id, question_id, assigned_at, assigned_by, method, notes
                ) VALUES (
                    gen_random_uuid(),
                    p_tenant_id,
                    v_sp.id,
                    v_q_id,
                    v_now,
                    v_actor_id,
                    'undian',
                    COALESCE(p_notes, 'Undian Server Terverifikasi (SHA-256: ' || LEFT(v_seed_sha256, 12) || ')')
                );
                v_used_q_ids := array_append(v_used_q_ids, v_q_id);
                IF NOT (v_q_id::text = ANY(v_all_q_ids)) THEN
                    v_all_q_ids := array_append(v_all_q_ids, v_q_id::text);
                END IF;
            END LOOP;

            SELECT * INTO v_first_q FROM public.questions WHERE id = v_picked_q_ids[1];

            UPDATE public.stage_participations
            SET status = 'Belum Dimulai',
                updated_at = v_now
            WHERE id = v_sp.id;

            UPDATE public.participants
            SET stage_id = COALESCE(stage_id, p_stage_id),
                updated_at = v_now
            WHERE id = v_part.id
              AND tenant_id = p_tenant_id;
        ELSE
            -- Jika hanya mengundi nomor tampil, pertahankan daftar maqra yang sudah ada untuk catatan log
            SELECT
                COALESCE(ARRAY_AGG(q.id), ARRAY[]::uuid[]),
                COALESCE(ARRAY_AGG(q.code || ' - ' || q.title), ARRAY[]::text[])
            INTO v_picked_q_ids, v_picked_q_codes
            FROM public.assigned_maqras am
            JOIN public.questions q ON q.id = am.question_id
            WHERE am.stage_participation_id = v_sp.id;
        END IF;

        v_draw_results := v_draw_results || jsonb_build_array(
            jsonb_build_object(
                'participantId', v_part.id,
                'participantCode', v_part.participant_code,
                'participantName', v_part.name,
                'lotteryNumber', v_new_lottery_no,
                'questionIds', to_jsonb(v_picked_q_ids),
                'assignedQuestionIds', to_jsonb(v_picked_q_ids),
                'questionTitles', to_jsonb(v_picked_q_codes),
                'assignedQuestionCodes', to_jsonb(v_picked_q_codes)
            )
        );
    END LOOP;

    IF v_target_count = 0 THEN
        RAISE EXCEPTION 'NO_ELIGIBLE_PARTICIPANTS: Tidak ada peserta berstatus Diverifikasi yang ditemukan untuk cakupan undian ini.';
    END IF;

    SELECT COALESCE(MAX(draw_version), 0) + 1 INTO v_draw_version
    FROM public.lottery_draw_logs
    WHERE tenant_id = p_tenant_id AND stage_id = p_stage_id;

    INSERT INTO public.lottery_draw_logs (
        id, tenant_id, stage_id, stage_name, branch_id, branch_name, level_id, level_name,
        actor_id, actor_name, questions_per_participant, participant_ids, question_pool_ids,
        draw_results, draw_version, notes, seed_hex, seed_sha256, draw_mode, created_at
    ) VALUES (
        v_draw_log_id, p_tenant_id, p_stage_id, v_stage.name,
        COALESCE(p_branch_id, v_stage.branch_id), COALESCE(v_branch_name, 'Semua Cabang'),
        p_level_id, COALESCE(v_level_name, 'Semua Jenjang'),
        v_actor_id, v_actor_name, p_questions_per_participant,
        v_all_p_ids, v_all_q_ids,
        v_draw_results, v_draw_version,
        COALESCE(p_notes, 'Undian Server (' || p_draw_mode || ') SHA-256: ' || LEFT(v_seed_sha256, 16)),
        v_seed_hex, v_seed_sha256, p_draw_mode, v_now
    );

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    INSERT INTO public.audit_logs (
        tenant_id, actor_id, actor_name, action, target, summary, outcome, created_at
    ) VALUES (
        p_tenant_id, v_actor_id, v_actor_name,
        'LOTTERY_DRAW_COMMITTED',
        v_stage.name || ' - ' || COALESCE(v_branch_name, 'Semua Cabang'),
        'Undian Server (' || p_draw_mode || ') versi #' || v_draw_version || ': ' || v_target_count || ' peserta (SHA-256: ' || LEFT(v_seed_sha256, 12) || ').',
        'Success', v_now
    );

    RETURN jsonb_build_object(
        'success', true,
        'draw_log_id', v_draw_log_id,
        'draw_version', v_draw_version,
        'draw_mode', p_draw_mode,
        'seed_hex', v_seed_hex,
        'seed_sha256', v_seed_sha256,
        'participants_count', v_target_count,
        'results', v_draw_results
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.draw_lottery_server(UUID, UUID, UUID, UUID, INT, VARCHAR, TEXT, UUID[], UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.draw_lottery_server(UUID, UUID, UUID, UUID, INT, VARCHAR, TEXT, UUID[], UUID[]) TO authenticated;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS group_label VARCHAR(40) NOT NULL DEFAULT 'Kafilah / Utusan';

DO $$
DECLARE
    v_fn RECORD;
BEGIN
    FOR v_fn IN
        SELECT
            p.oid,
            n.nspname,
            p.proname,
            pg_get_function_identity_arguments(p.oid) AS ident_args,
            p.proconfig
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef = true
          AND p.prorettype <> 'pg_catalog.trigger'::regtype
    LOOP
        IF v_fn.proconfig IS NULL OR NOT EXISTS (
            SELECT 1 FROM unnest(v_fn.proconfig) cfg WHERE cfg LIKE 'search_path=%'
        ) THEN
            EXECUTE format(
                'ALTER FUNCTION %I.%I(%s) SET search_path = public, pg_temp',
                v_fn.nspname, v_fn.proname, v_fn.ident_args
            );
        END IF;

        EXECUTE format(
            'REVOKE EXECUTE ON FUNCTION %I.%I(%s) FROM PUBLIC, anon',
            v_fn.nspname, v_fn.proname, v_fn.ident_args
        );
        EXECUTE format(
            'GRANT EXECUTE ON FUNCTION %I.%I(%s) TO authenticated',
            v_fn.nspname, v_fn.proname, v_fn.ident_args
        );
    END LOOP;
END $$;


CREATE OR REPLACE FUNCTION public.verify_lottery_draw(p_draw_log_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_log RECORD;
    v_expected TEXT[];
    v_sha_ok BOOLEAN;
BEGIN
    SELECT * INTO v_log FROM public.lottery_draw_logs WHERE id = p_draw_log_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Log undian tidak ditemukan.';
    END IF;
    IF NOT (v_log.tenant_id IN (SELECT public.get_user_tenants()) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Log undian berada di luar tenant Anda.';
    END IF;
    IF v_log.seed_hex IS NULL THEN
        RETURN jsonb_build_object('verifiable', false, 'reason', 'Log ini dibuat sebelum undian dapat direproduksi (tanpa seed).');
    END IF;

    SELECT ARRAY_AGG(pid ORDER BY public.lottery_sort_key(v_log.seed_hex, pid, ''), pid::uuid)
    INTO v_expected
    FROM unnest(v_log.participant_ids) AS pid;

    v_sha_ok := encode(sha256(convert_to(v_log.seed_hex, 'UTF8')), 'hex') = v_log.seed_sha256;

    RETURN jsonb_build_object(
        'verifiable', true,
        'seed_sha256_valid', v_sha_ok,
        'participant_order_valid', v_expected = v_log.participant_ids,
        'expected_order', to_jsonb(v_expected),
        'recorded_order', to_jsonb(v_log.participant_ids)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.lottery_sort_key(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lottery_sort_key(TEXT, TEXT, TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.draw_lottery_server(UUID, UUID, UUID, UUID, INT, VARCHAR, TEXT, UUID[], UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.draw_lottery_server(UUID, UUID, UUID, UUID, INT, VARCHAR, TEXT, UUID[], UUID[]) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_lottery_draw(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_lottery_draw(UUID) TO authenticated;

-- ============================================================================
-- 20261116 — Pengerasan integritas hasil lomba (Audit Lanjutan Kelompok 1–2)
--   K1 Hasil babak yang disahkan tidak bisa diubah; kolom hasil hanya via RPC
--   K2 Lembar nilai wajib memakai maqra milik peserta yang sama
--   K3 Hakim hanya boleh memotong nilai di bidang tugasnya
--   K4 Log undian bersifat append-only
--   T1 Keputusan pleno wajib lengkap & valid untuk seluruh peserta seri
--   T2 Hakim yang sudah memfinalisasi nilai tidak bisa dinonaktifkan diam-diam
--   T3 Kategori kesalahan & aturan potongan terkunci setelah dipakai
--   T4 Peserta Ditolak tidak lagi memblokir undian
--   T5 Status verifikasi hanya lewat RPC; tidak bisa dicabut setelah penilaian dimulai
--   T8 Peringkat sementara (compute_stage_rankings) hanya untuk admin
-- ============================================================================

-- ---------------------------------------------------------------------------
-- K1. Imutabilitas stage_participations
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_stage_participation_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    -- mtq.rpc_participation_setup hanya dapat diset dari SQL sisi server (tidak dapat lewat Data API/PostgREST)
    v_rpc BOOLEAN := COALESCE(current_setting('mtq.rpc_stage_finalize_active', true), 'false') = 'true'
                  OR COALESCE(current_setting('mtq.rpc_participation_setup', true), 'false') = 'true';
    v_stage_id UUID;
    v_finalized BOOLEAN;
    v_stage RECORD;
BEGIN
    IF v_rpc THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    v_stage_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.stage_id ELSE NEW.stage_id END;
    SELECT * INTO v_stage FROM public.stages WHERE id = v_stage_id;
    v_finalized := COALESCE(v_stage.is_finalized, false);

    IF TG_OP = 'DELETE' THEN
        IF v_finalized THEN
            RAISE EXCEPTION 'STAGE_RESULT_LOCKED: Data peserta pada babak "%" yang sudah disahkan tidak dapat dihapus.', v_stage.name;
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF v_finalized THEN
            RAISE EXCEPTION 'STAGE_RESULT_LOCKED: Tidak dapat menambahkan peserta ke babak "%" yang sudah disahkan.', v_stage.name;
        END IF;
        -- Babak lanjutan: peserta hanya boleh masuk lewat pengesahan resmi bila babak sebelumnya sudah disahkan
        IF EXISTS (
            SELECT 1 FROM public.stages prev
            WHERE prev.tenant_id = v_stage.tenant_id
              AND prev.id <> v_stage.id
              AND prev.stage_order < v_stage.stage_order
              AND prev.is_finalized = true
              AND (v_stage.branch_id IS NULL OR prev.branch_id IS NULL OR prev.branch_id = v_stage.branch_id)
        ) THEN
            RAISE EXCEPTION 'STAGE_ENTRY_VIA_QUALIFICATION_ONLY: Peserta hanya dapat masuk ke babak "%" melalui pengesahan babak sebelumnya (advance_stage_qualifiers).', v_stage.name;
        END IF;
        IF NEW.final_score IS NOT NULL OR NEW.rank IS NOT NULL OR COALESCE(NEW.is_qualified, false) = true
           OR NEW.champion_rank IS NOT NULL OR NEW.champion_title IS NOT NULL THEN
            RAISE EXCEPTION 'STAGE_RESULT_RPC_ONLY: Nilai akhir, peringkat, kelulusan, dan gelar juara hanya dapat ditetapkan melalui pengesahan resmi.';
        END IF;
        RETURN NEW;
    END IF;

    -- UPDATE
    IF NEW.stage_id IS DISTINCT FROM OLD.stage_id OR NEW.participant_id IS DISTINCT FROM OLD.participant_id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
        RAISE EXCEPTION 'STAGE_RESULT_LOCKED: Babak, peserta, atau tenant pada data partisipasi tidak dapat dipindahkan.';
    END IF;

    IF v_finalized AND (
        NEW.lottery_number IS DISTINCT FROM OLD.lottery_number
        OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.final_score IS DISTINCT FROM OLD.final_score
        OR NEW.rank IS DISTINCT FROM OLD.rank
        OR NEW.is_qualified IS DISTINCT FROM OLD.is_qualified
        OR NEW.champion_rank IS DISTINCT FROM OLD.champion_rank
        OR NEW.champion_title IS DISTINCT FROM OLD.champion_title
        OR NEW.qualification_reason IS DISTINCT FROM OLD.qualification_reason
        OR NEW.finalized_at IS DISTINCT FROM OLD.finalized_at
    ) THEN
        RAISE EXCEPTION 'STAGE_RESULT_LOCKED: Hasil babak "%" sudah disahkan dan tidak dapat diubah.', v_stage.name;
    END IF;

    IF NEW.final_score IS DISTINCT FROM OLD.final_score
       OR NEW.rank IS DISTINCT FROM OLD.rank
       OR NEW.is_qualified IS DISTINCT FROM OLD.is_qualified
       OR NEW.champion_rank IS DISTINCT FROM OLD.champion_rank
       OR NEW.champion_title IS DISTINCT FROM OLD.champion_title
       OR NEW.qualification_reason IS DISTINCT FROM OLD.qualification_reason THEN
        RAISE EXCEPTION 'STAGE_RESULT_RPC_ONLY: Nilai akhir, peringkat, kelulusan, dan gelar juara hanya dapat diubah melalui pengesahan resmi.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stage_participation_integrity ON public.stage_participations;
CREATE TRIGGER trg_stage_participation_integrity
    BEFORE INSERT OR UPDATE OR DELETE ON public.stage_participations
    FOR EACH ROW EXECUTE FUNCTION public.enforce_stage_participation_integrity();

-- ---------------------------------------------------------------------------
-- K2. Lembar nilai wajib memakai maqra milik peserta yang sama
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_assessment_maqra_ownership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.assigned_maqras am
        WHERE am.id = NEW.assigned_maqra_id
          AND am.stage_participation_id = NEW.stage_participation_id
    ) THEN
        RAISE EXCEPTION 'ASSESSMENT_MAQRA_MISMATCH: Maqra pada lembar penilaian bukan milik peserta tersebut.';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_maqra_ownership ON public.judge_assessments;
CREATE TRIGGER trg_assessment_maqra_ownership
    BEFORE INSERT OR UPDATE OF assigned_maqra_id, stage_participation_id ON public.judge_assessments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_assessment_maqra_ownership();

-- ---------------------------------------------------------------------------
-- K3. Daftar bidang yang boleh dipotong oleh seorang hakim pada sebuah lembar.
--     NULL = tanpa batasan (penugasan semua bidang / bidang tidak dapat dipetakan).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_judge_allowed_fields(
    p_judge_id UUID,
    p_stage_participation_id UUID,
    p_rubric_version_id UUID
)
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_unrestricted BOOLEAN := false;
    v_fields TEXT[] := ARRAY[]::text[];
    v_ja RECORD;
    v_name TEXT;
BEGIN
    FOR v_ja IN
        SELECT ja.rubric_field_id, ja.judge_field
        FROM public.judge_assignments ja
        JOIN public.stage_participations sp ON sp.id = p_stage_participation_id
        JOIN public.stages s ON s.id = sp.stage_id
        JOIN public.participants p ON p.id = sp.participant_id
        WHERE ja.stage_id = sp.stage_id
          AND ja.tenant_id = sp.tenant_id
          AND ja.judge_profile_id = p_judge_id
          AND ja.status = 'Aktif'
          AND (ja.branch_id IS NULL OR ja.branch_id = p.branch_id OR ja.branch_id = s.branch_id)
    LOOP
        v_name := NULL;
        IF v_ja.rubric_field_id IS NOT NULL THEN
            SELECT rf.name INTO v_name FROM public.rubric_fields rf WHERE rf.id = v_ja.rubric_field_id;
        ELSIF NULLIF(TRIM(COALESCE(v_ja.judge_field, '')), '') IS NOT NULL THEN
            SELECT rf.name INTO v_name
            FROM public.rubric_fields rf
            WHERE rf.rubric_version_id = p_rubric_version_id
              AND rf.status = 'Aktif'
              AND (
                  LOWER(rf.name) = regexp_replace(LOWER(TRIM(v_ja.judge_field)), '^bidang\s+', '')
                  OR LOWER(rf.code) = regexp_replace(LOWER(TRIM(v_ja.judge_field)), '^bidang\s+', '')
              )
            LIMIT 1;
        END IF;

        IF v_name IS NULL THEN
            v_unrestricted := true;
        ELSE
            v_fields := array_append(v_fields, v_name);
        END IF;
    END LOOP;

    IF v_unrestricted OR COALESCE(array_length(v_fields, 1), 0) = 0 THEN
        RETURN NULL;
    END IF;
    RETURN v_fields;
END;
$$;

-- ---------------------------------------------------------------------------
-- K4. Log undian append-only
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_lottery_draw_logs_append_only ON public.lottery_draw_logs;
CREATE TRIGGER trg_lottery_draw_logs_append_only
    BEFORE UPDATE OR DELETE ON public.lottery_draw_logs
    FOR EACH ROW EXECUTE FUNCTION public.enforce_append_only_records();

-- ---------------------------------------------------------------------------
-- T2. Hakim yang sudah memfinalisasi nilai pada babak berjalan tidak dapat
--     dinonaktifkan / dipindahkan tanpa RPC beralasan.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.judge_has_finalized_sheets_in_open_stage(
    p_tenant_id UUID,
    p_judge_id UUID,
    p_stage_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.judge_assessments jass
        JOIN public.stage_participations sp ON sp.id = jass.stage_participation_id
        JOIN public.stages s ON s.id = sp.stage_id
        WHERE jass.tenant_id = p_tenant_id
          AND jass.judge_profile_id = p_judge_id
          AND jass.status = 'finalized'
          AND s.is_finalized = false
          AND (p_stage_id IS NULL OR s.id = p_stage_id)
          AND EXISTS (
              SELECT 1 FROM public.judge_assignments ja
              WHERE ja.tenant_id = p_tenant_id
                AND ja.judge_profile_id = p_judge_id
                AND ja.stage_id = s.id
                AND ja.status = 'Aktif'
          )
    );
$$;

CREATE OR REPLACE FUNCTION public.enforce_judge_assignment_stability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('mtq.rpc_judge_change_active', true), 'false') = 'true' THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF OLD.status = 'Aktif' AND (
        TG_OP = 'DELETE'
        OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.judge_profile_id IS DISTINCT FROM OLD.judge_profile_id
        OR NEW.stage_id IS DISTINCT FROM OLD.stage_id
        OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
        OR NEW.rubric_field_id IS DISTINCT FROM OLD.rubric_field_id
    ) AND public.judge_has_finalized_sheets_in_open_stage(OLD.tenant_id, OLD.judge_profile_id, OLD.stage_id) THEN
        RAISE EXCEPTION 'JUDGE_HAS_FINALIZED_SHEETS: Hakim ini sudah memfinalisasi lembar nilai pada babak yang belum disahkan. Perubahan penugasan akan mengubah nilai peserta; gunakan release_judge_with_reason dengan alasan tertulis.';
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_judge_assignment_stability ON public.judge_assignments;
CREATE TRIGGER trg_judge_assignment_stability
    BEFORE UPDATE OR DELETE ON public.judge_assignments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_judge_assignment_stability();

CREATE OR REPLACE FUNCTION public.enforce_judge_membership_stability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('mtq.rpc_judge_change_active', true), 'false') = 'true' THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF OLD.status = 'Aktif' AND (TG_OP = 'DELETE' OR NEW.status IS DISTINCT FROM OLD.status)
       AND public.judge_has_finalized_sheets_in_open_stage(OLD.tenant_id, OLD.profile_id, NULL) THEN
        RAISE EXCEPTION 'JUDGE_HAS_FINALIZED_SHEETS: Akun ini sudah memfinalisasi lembar nilai pada babak yang belum disahkan dan tidak dapat dinonaktifkan langsung. Gunakan release_judge_with_reason dengan alasan tertulis.';
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_judge_membership_stability ON public.tenant_memberships;
CREATE TRIGGER trg_judge_membership_stability
    BEFORE UPDATE OR DELETE ON public.tenant_memberships
    FOR EACH ROW EXECUTE FUNCTION public.enforce_judge_membership_stability();

CREATE OR REPLACE FUNCTION public.release_judge_with_reason(
    p_tenant_id UUID,
    p_judge_profile_id UUID,
    p_reason TEXT,
    p_stage_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor RECORD;
    v_judge RECORD;
    v_count INT := 0;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Tidak terautentikasi.';
    END IF;
    IF NOT (public.is_tenant_admin(p_tenant_id) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin.';
    END IF;
    IF LENGTH(TRIM(COALESCE(p_reason, ''))) < 10 THEN
        RAISE EXCEPTION 'JUDGE_RELEASE_REASON_REQUIRED: Alasan pelepasan hakim wajib diisi minimal 10 karakter.';
    END IF;

    PERFORM set_config('mtq.rpc_judge_change_active', 'true', true);
    UPDATE public.judge_assignments ja
    SET status = 'Nonaktif'
    WHERE ja.tenant_id = p_tenant_id
      AND ja.judge_profile_id = p_judge_profile_id
      AND ja.status = 'Aktif'
      AND (p_stage_id IS NULL OR ja.stage_id = p_stage_id)
      AND EXISTS (SELECT 1 FROM public.stages s WHERE s.id = ja.stage_id AND s.is_finalized = false);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    PERFORM set_config('mtq.rpc_judge_change_active', 'false', true);

    SELECT name, role INTO v_actor FROM public.profiles WHERE id = v_actor_id;
    SELECT name INTO v_judge FROM public.profiles WHERE id = p_judge_profile_id;
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);
    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome)
    VALUES (
        p_tenant_id, v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'JUDGE_RELEASED',
        'Hakim: ' || COALESCE(v_judge.name, p_judge_profile_id::text),
        v_count || ' penugasan aktif pada babak berjalan dinonaktifkan. Lembar nilai hakim ini tidak lagi dihitung pada babak tersebut.',
        TRIM(p_reason),
        'Success'
    );

    RETURN jsonb_build_object('success', true, 'released_assignments', v_count);
END;
$$;

-- ---------------------------------------------------------------------------
-- T3. Kategori kesalahan & aturan potongan terkunci setelah dipakai lembar final
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.error_category_is_used(p_tenant_id UUID, p_category_id UUID, p_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.judge_assessments ja
        WHERE ja.tenant_id = p_tenant_id
          AND ja.status = 'finalized'
          AND (ja.error_counts ? p_category_id::text OR (p_code IS NOT NULL AND ja.error_counts ? p_code))
    );
$$;

CREATE OR REPLACE FUNCTION public.enforce_error_category_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF public.error_category_is_used(OLD.tenant_id, OLD.id, OLD.code) THEN
            RAISE EXCEPTION 'ERROR_CATEGORY_LOCKED: Kategori "%" sudah dipakai pada lembar nilai final dan tidak dapat dihapus. Nonaktifkan dan buat kategori baru.', OLD.name;
        END IF;
        RETURN OLD;
    END IF;

    IF (
        NEW.default_deduction IS DISTINCT FROM OLD.default_deduction
        OR NEW.max_deduction IS DISTINCT FROM OLD.max_deduction
        OR NEW.rubric_field_id IS DISTINCT FROM OLD.rubric_field_id
        OR NEW.criterion_id IS DISTINCT FROM OLD.criterion_id
        OR NEW.deduction_rule_id IS DISTINCT FROM OLD.deduction_rule_id
        OR NEW.code IS DISTINCT FROM OLD.code
        OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    ) AND public.error_category_is_used(OLD.tenant_id, OLD.id, OLD.code) THEN
        RAISE EXCEPTION 'ERROR_CATEGORY_LOCKED: Bobot/pemetaan kategori "%" sudah dipakai pada lembar nilai final dan tidak dapat diubah di tengah lomba. Buat kategori baru untuk lomba berikutnya.', OLD.name;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_error_category_immutability ON public.error_categories;
CREATE TRIGGER trg_error_category_immutability
    BEFORE UPDATE OR DELETE ON public.error_categories
    FOR EACH ROW EXECUTE FUNCTION public.enforce_error_category_immutability();

CREATE OR REPLACE FUNCTION public.enforce_deduction_rule_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF (TG_OP = 'DELETE' OR NEW.deduction_points IS DISTINCT FROM OLD.deduction_points OR NEW.max_deduction IS DISTINCT FROM OLD.max_deduction)
       AND EXISTS (
           SELECT 1 FROM public.error_categories ec
           WHERE ec.deduction_rule_id = OLD.id
             AND public.error_category_is_used(ec.tenant_id, ec.id, ec.code)
       ) THEN
        RAISE EXCEPTION 'DEDUCTION_RULE_LOCKED: Aturan potongan ini sudah dipakai pada lembar nilai final dan tidak dapat diubah atau dihapus.';
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_deduction_rule_immutability ON public.deduction_rules;
CREATE TRIGGER trg_deduction_rule_immutability
    BEFORE UPDATE OR DELETE ON public.deduction_rules
    FOR EACH ROW EXECUTE FUNCTION public.enforce_deduction_rule_immutability();

-- ---------------------------------------------------------------------------
-- T5. Status verifikasi peserta hanya dapat diubah melalui verify_participant
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_verification_via_rpc()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
       AND COALESCE(current_setting('mtq.rpc_verify_active', true), 'false') <> 'true' THEN
        RAISE EXCEPTION 'VERIFICATION_RPC_ONLY: Status verifikasi peserta hanya dapat diubah melalui menu verifikasi berkas (verify_participant).';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_verification_via_rpc ON public.participants;
CREATE TRIGGER trg_verification_via_rpc
    BEFORE UPDATE OF verification_status ON public.participants
    FOR EACH ROW EXECUTE FUNCTION public.enforce_verification_via_rpc();


CREATE OR REPLACE FUNCTION public.compute_stage_rankings(p_stage_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_rule RECORD;
    v_has_rule BOOLEAN := false;
    v_active_rules_count INT := 0;
    v_tie_break_fields TEXT[];
    v_rubric_version_id UUID := NULL;
    v_has_custom_weights BOOLEAN := false;
    v_required_judge_count INT := 0;
    v_rankings JSONB := '[]'::jsonb;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    -- T8: peringkat sementara hanya untuk admin/superadmin (menjaga independensi dewan hakim sebelum pleno)
    IF NOT (public.is_superadmin() OR public.is_tenant_admin(v_stage.tenant_id)) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Peringkat sementara hanya dapat dilihat Administrator penyelenggara.';
    END IF;

    SELECT COUNT(*) INTO v_active_rules_count
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (
          (v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id)
          OR (v_stage.branch_id IS NULL AND crc.branch_id IS NULL)
      );

    IF v_active_rules_count > 1 THEN
        RAISE EXCEPTION 'Konflik konfigurasi aturan kompetisi: Ditemukan % aturan berstatus Aktif untuk cabang pada babak ini.', v_active_rules_count;
    END IF;

    SELECT * INTO v_rule
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id OR crc.branch_id IS NULL)
    ORDER BY
        CASE WHEN v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC,
        crc.updated_at DESC,
        crc.created_at DESC
    LIMIT 1;

    v_has_rule := FOUND;

    IF v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN
        SELECT COALESCE(
            ARRAY(
                SELECT TRIM(elem)
                FROM unnest(v_rule.tie_break_order) WITH ORDINALITY AS t(elem, ord)
                WHERE LOWER(TRIM(elem)) <> 'total' AND TRIM(elem) <> ''
                ORDER BY ord ASC
            ),
            ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara']
        ) INTO v_tie_break_fields;
        v_rubric_version_id := v_rule.rubric_version_id;
    ELSE
        v_tie_break_fields := ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara'];
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT jass.rubric_version_id INTO v_rubric_version_id
        FROM public.stage_participations sp
        JOIN public.judge_assessments jass ON jass.stage_participation_id = sp.id
        WHERE sp.stage_id = p_stage_id AND sp.tenant_id = v_stage.tenant_id
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT rv.id INTO v_rubric_version_id
        FROM public.rubric_versions rv
        WHERE rv.tenant_id = v_stage.tenant_id AND rv.status = 'Aktif'
        ORDER BY CASE WHEN v_stage.branch_id IS NOT NULL AND rv.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.rubric_fields rf
            WHERE rf.rubric_version_id = v_rubric_version_id
              AND rf.status = 'Aktif'
              AND COALESCE(rf.weight, 1) <> 1
        ) INTO v_has_custom_weights;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    WITH active_judges AS (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND ja.status = 'Aktif'
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
    ),
    valid_assessments AS (
        SELECT jass.*
        FROM public.judge_assessments jass
        JOIN active_judges aj ON aj.judge_profile_id = jass.judge_profile_id
        -- K2: hanya lembar yang memakai maqra milik peserta itu sendiri
        JOIN public.assigned_maqras am_own
          ON am_own.id = jass.assigned_maqra_id
         AND am_own.stage_participation_id = jass.stage_participation_id
        WHERE jass.tenant_id = v_stage.tenant_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    ),
    participant_agg AS (
        SELECT
            sp.id AS stage_participation_id,
            sp.participant_id,
            p.name AS participant_name,
            sp.lottery_number,
            COALESCE(k.name, '-') AS kafilah_name,
            COALESCE(v_stage.branch_id, p.branch_id) AS branch_id,
            COALESCE(b.name, 'Semua Cabang') AS branch_name,
            (
                SELECT COUNT(*) FROM public.assigned_maqras am
                WHERE am.stage_participation_id = sp.id
            )::int AS maqra_count,
            (
                SELECT COUNT(*)
                FROM public.assigned_maqras am
                JOIN valid_assessments va
                  ON va.stage_participation_id = sp.id
                 AND va.assigned_maqra_id = am.id
                WHERE am.stage_participation_id = sp.id
            )::int AS finalized_units_count,
            (
                SELECT COUNT(DISTINCT va.judge_profile_id)
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            )::int AS finalized_judge_count,
            (
                SELECT CASE
                    WHEN COUNT(va.id) = 0 THEN NULL
                    WHEN v_has_custom_weights AND v_rubric_version_id IS NOT NULL THEN
                        COALESCE(
                            (
                                SELECT ROUND(SUM(field_avg * COALESCE(rf.weight, 1)), 2)
                                FROM public.rubric_fields rf
                                CROSS JOIN LATERAL (
                                    SELECT AVG(public.get_field_score(va2.field_scores, rf.name)) AS field_avg
                                    FROM valid_assessments va2
                                    WHERE va2.stage_participation_id = sp.id
                                ) fa
                                WHERE rf.rubric_version_id = v_rubric_version_id
                                  AND rf.status = 'Aktif'
                                  AND fa.field_avg IS NOT NULL
                            ),
                            ROUND(AVG(va.final_score)::numeric, 2)
                        )
                    ELSE
                        ROUND(AVG(va.final_score)::numeric, 2)
                END
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            ) AS computed_score,
            (
                SELECT COALESCE(
                    jsonb_object_agg(fname, fval) FILTER (WHERE fval IS NOT NULL),
                    '{}'::jsonb
                )
                FROM (
                    SELECT DISTINCT fname
                    FROM (
                        SELECT rf.name AS fname
                        FROM public.rubric_fields rf
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                        UNION
                        SELECT unnest(v_tie_break_fields) AS fname
                    ) fn
                    WHERE fname IS NOT NULL AND TRIM(fname) <> ''
                ) all_fields
                CROSS JOIN LATERAL (
                    SELECT ROUND(AVG(public.get_field_score(va.field_scores, all_fields.fname)), 2) AS fval
                    FROM valid_assessments va
                    WHERE va.stage_participation_id = sp.id
                ) calc
            ) AS field_scores
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
    ),
    participant_vectors AS (
        SELECT
            pa.*,
            (
                pa.maqra_count >= 1
                AND v_required_judge_count >= 1
                AND pa.finalized_units_count = (pa.maqra_count * v_required_judge_count)
            ) AS is_complete,
            CASE
                WHEN pa.computed_score IS NULL THEN NULL::numeric[]
                ELSE ARRAY[pa.computed_score] || COALESCE(
                    ARRAY(
                        SELECT (
                            SELECT ROUND(AVG(public.get_field_score(va.field_scores, crit_name)), 2)
                            FROM valid_assessments va
                            WHERE va.stage_participation_id = pa.stage_participation_id
                        )
                        FROM unnest(v_tie_break_fields) WITH ORDINALITY AS t(crit_name, ord)
                        ORDER BY ord ASC
                    ),
                    ARRAY[]::numeric[]
                )
            END AS tie_vector
        FROM participant_agg pa
    ),
    ranked_participants AS (
        SELECT
            pv.*,
            CASE
                WHEN pv.computed_score IS NULL THEN NULL::int
                ELSE (
                    1 + (
                        SELECT COUNT(*)
                        FROM participant_vectors other
                        WHERE other.computed_score IS NOT NULL
                          AND other.participant_id <> pv.participant_id
                          AND public.compare_tie_vectors(other.tie_vector, pv.tie_vector) < 0
                    )
                )::int
            END AS true_rank,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND public.compare_tie_vectors(pv.tie_vector, other.tie_vector) = 0
                )
            END AS is_tied,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND other.computed_score = pv.computed_score
                )
            END AS has_same_total_score
        FROM participant_vectors pv
    ),
    ordered_participants AS (
        SELECT
            rp.*,
            ROW_NUMBER() OVER (
                ORDER BY
                    CASE WHEN rp.computed_score IS NULL THEN 1 ELSE 0 END ASC,
                    rp.true_rank ASC NULLS LAST,
                    rp.lottery_number ASC NULLS LAST,
                    rp.participant_id ASC
            )::int AS display_order
        FROM ranked_participants rp
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'stage_participation_id', op.stage_participation_id,
                'participant_id', op.participant_id,
                'participant_name', op.participant_name,
                'lottery_number', op.lottery_number,
                'kafilah_name', op.kafilah_name,
                'branch_id', op.branch_id,
                'branch_name', op.branch_name,
                'computed_score', op.computed_score,
                'final_score', op.computed_score,
                'field_scores', op.field_scores,
                'tie_vector', to_jsonb(op.tie_vector),
                'rank', op.true_rank,
                'display_order', op.display_order,
                'is_tied', op.is_tied,
                'has_same_total_score', op.has_same_total_score,
                'is_complete', op.is_complete,
                'finalized_judge_count', op.finalized_judge_count,
                'required_judge_count', v_required_judge_count,
                'tie_break_note', CASE
                    WHEN op.is_tied THEN 'Nilai seri identik pada seluruh kriteria bidang (Perlu Keputusan Sidang Pleno / Resolusi Seri)'
                    WHEN op.has_same_total_score THEN 'Diselesaikan melalui urutan tie-break resmi (' || array_to_string(v_tie_break_fields, ' > ') || ')'
                    ELSE NULL
                END
            )
            ORDER BY op.display_order ASC
        ),
        '[]'::jsonb
    ) INTO v_rankings
    FROM ordered_participants op;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'tenant_id', v_stage.tenant_id,
        'branch_id', v_stage.branch_id,
        'qualification_quota', v_stage.qualification_quota,
        'champion_count', COALESCE(v_stage.champion_count, 3),
        'rubric_version_id', v_rubric_version_id,
        'tie_break_order', CASE
            WHEN v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN to_jsonb(v_rule.tie_break_order)
            ELSE to_jsonb(ARRAY['total'] || v_tie_break_fields)
        END,
        'required_judge_count', v_required_judge_count,
        'all_finalized', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'can_finalize', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'rankings', v_rankings
    );
END;
$$;

CREATE OR REPLACE FUNCTION finalize_judge_assessment(
    p_assessment_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_assessment RECORD;
    v_sp RECORD;
    v_stage RECORD;
    v_calc JSONB;
    v_required_units INT;
    v_finalized_units INT;
    v_now TIMESTAMPTZ := now();
    v_allowed_fields TEXT[];
    v_foreign_fields TEXT;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Permintaan tidak memiliki sesi autentikasi.';
    END IF;

    SELECT * INTO v_assessment FROM judge_assessments WHERE id = p_assessment_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Finalisasi ditolak: Lembar penilaian belum diinisialisasi di database.';
    END IF;

    IF v_assessment.judge_profile_id <> v_actor_id THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya hakim pemilik lembar penilaian yang berwenang mengunci nilai.';
    END IF;

    IF NOT is_assigned_judge(v_assessment.tenant_id, v_assessment.stage_participation_id, v_actor_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak terdaftar pada penugasan majelis hakim resmi (judge_assignments) untuk babak dan cabang peserta ini.';
    END IF;

    IF v_assessment.status = 'finalized' OR v_assessment.is_locked THEN
        RAISE EXCEPTION 'Lembar penilaian ini sudah berstatus final dan terkunci.';
    END IF;

    SELECT * INTO v_sp FROM stage_participations WHERE id = v_assessment.stage_participation_id;
    SELECT * INTO v_stage FROM stages WHERE id = v_sp.stage_id;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Finalisasi ditolak: Babak musabaqah ini telah ditutup/disahkan.';
    END IF;

    -- P0-01: Hitung ulang nilai resmi secara otoritatif dari error_counts mentah & rubrik database
    v_calc := calculate_assessment_score_sql(
        v_assessment.tenant_id,
        v_assessment.rubric_version_id,
        COALESCE(v_assessment.error_counts, '{}'::jsonb)
    );

    -- K3: hakim hanya boleh memotong nilai pada bidang tugasnya
    v_allowed_fields := public.get_judge_allowed_fields(v_actor_id, v_assessment.stage_participation_id, v_assessment.rubric_version_id);
    IF v_allowed_fields IS NOT NULL THEN
        SELECT string_agg(fd.key, ', ')
        INTO v_foreign_fields
        FROM jsonb_each_text(COALESCE(v_calc -> 'field_deductions', '{}'::jsonb)) AS fd(key, value)
        WHERE fd.value ~ '^-?[0-9]+(\.[0-9]+)?$'
          AND fd.value::numeric > 0
          AND NOT (fd.key = ANY(v_allowed_fields));
        IF v_foreign_fields IS NOT NULL THEN
            RAISE EXCEPTION 'JUDGE_FIELD_VIOLATION: Lembar ini memuat potongan pada bidang di luar tugas Anda (%). Bidang tugas: %.', v_foreign_fields, array_to_string(v_allowed_fields, ', ');
        END IF;
    END IF;

    -- Aktifkan flag transaksi lokal agar trigger imutabilitas mengizinkan finalisasi & audit resmi
    PERFORM set_config('mtq.rpc_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- Kunci lembar penilaian dan simpan hasil perhitungan server resmi
    UPDATE judge_assessments
    SET status = 'finalized',
        is_locked = true,
        final_score = (v_calc ->> 'final_score')::numeric,
        total_deductions = (v_calc ->> 'total_deductions')::numeric,
        field_scores = (v_calc -> 'field_scores'),
        finalized_at = v_now,
        updated_at = v_now
    WHERE id = p_assessment_id;

    -- Hitung total kombinasi wajib (assigned_maqras x assigned_judges) untuk peserta ini
    SELECT COUNT(*) INTO v_required_units
    FROM assigned_maqras am
    CROSS JOIN (
        SELECT DISTINCT ja.judge_profile_id
        FROM judge_assignments ja
        JOIN participants p ON p.id = v_sp.participant_id
        WHERE ja.tenant_id = v_sp.tenant_id
          AND ja.stage_id = v_sp.stage_id
          AND (ja.branch_id IS NULL OR ja.branch_id = p.branch_id OR ja.branch_id = v_stage.branch_id)
          AND ja.status = 'Aktif'
    ) req_judges
    WHERE am.stage_participation_id = v_sp.id;

    SELECT COUNT(*) INTO v_finalized_units
    FROM assigned_maqras am
    JOIN judge_assessments jass
         ON jass.stage_participation_id = am.stage_participation_id
        AND jass.assigned_maqra_id = am.id
        AND jass.status = 'finalized'
        AND jass.is_locked = true
    WHERE am.stage_participation_id = v_sp.id;

    -- Perbarui status progres stage_participations
    UPDATE stage_participations
    SET status = CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN 'Lengkap'
            WHEN v_finalized_units > 0 THEN 'Menunggu Hakim Lain'
            ELSE 'Berlangsung'
        END,
        finalized_at = CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN v_now
            ELSE finalized_at
        END,
        updated_at = v_now
    WHERE id = v_sp.id;

    SELECT * INTO v_actor FROM profiles WHERE id = v_actor_id;

    INSERT INTO audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_assessment.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Dewan Hakim') || ' (judge)',
        'ASSESSMENT_FINALIZED',
        'Assessment ID: ' || p_assessment_id::text,
        'Finalisasi dan penguncian lembar penilaian dengan nilai akhir ' || v_assessment.final_score::text,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Lembar penilaian berhasil dikunci dan difinalisasi secara permanen.',
        'participant_stage_status', CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN 'Lengkap'
            ELSE 'Menunggu Hakim Lain'
        END
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.advance_stage_qualifiers(
    p_stage_id UUID,
    p_next_stage_id UUID,
    p_qualified_participant_ids UUID[],
    p_override_reasons JSONB DEFAULT '{}'::jsonb,
    p_rankings_snapshot JSONB DEFAULT '[]'::jsonb,
    p_tie_resolution JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_stage RECORD;
    v_next_stage public.stages%ROWTYPE;
    v_override_key TEXT;
    v_override_val TEXT;
    v_participation_count INT;
    v_qualified_count INT;
    v_assigned_judges_count INT;
    v_unassigned_maqra_count INT;
    v_incomplete_count INT;
    v_invalid_participant_count INT;
    v_unjustified_override_count INT;
    v_unresolved_critical_tie_count INT := 0;
    v_computed_data JSONB;
    v_rankings_arr JSONB;
    v_rubric_version_id UUID;
    v_tie_break_rule_used TEXT;
    v_champion_count INT;
    v_authoritative_snapshot JSONB;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Babak ini sudah pernah difinalisasi sebelumnya.';
    END IF;

    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki wewenang administrator pada tenant ini.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    SELECT COUNT(*) INTO v_participation_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    IF v_participation_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Tidak ada peserta terdaftar pada babak ini.';
    END IF;

    v_qualified_count := COALESCE(array_length(p_qualified_participant_ids, 1), 0);
    v_champion_count := GREATEST(1, COALESCE(v_stage.champion_count, 3));

    IF p_next_stage_id IS NOT NULL THEN
        IF v_stage.qualification_quota <= 0 THEN
            RAISE EXCEPTION 'Kuota kelulusan pada babak ini tidak valid.';
        END IF;
        IF v_qualified_count > v_stage.qualification_quota THEN
            RAISE EXCEPTION 'Jumlah peserta yang diloloskan (%) melebihi kuota babak (%).', v_qualified_count, v_stage.qualification_quota;
        END IF;
    END IF;

    IF p_override_reasons IS NOT NULL AND jsonb_typeof(p_override_reasons) = 'object' THEN
        FOR v_override_key, v_override_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_override_reasons)
        LOOP
            IF v_override_val IS NULL OR LENGTH(TRIM(v_override_val)) < 5 THEN
                RAISE EXCEPTION 'Pengesahan babak ditolak: Alasan override manual untuk peserta % wajib diisi minimal 5 karakter.', v_override_key;
            END IF;
        END LOOP;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_assigned_judges_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
      AND ja.status = 'Aktif';

    IF v_assigned_judges_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Belum ada penugasan majelis hakim resmi (judge_assignments) yang aktif pada babak ini.';
    END IF;

    IF v_qualified_count > 0 THEN
        SELECT COUNT(*) INTO v_invalid_participant_count
        FROM unnest(p_qualified_participant_ids) AS q_pid
        LEFT JOIN public.stage_participations sp
               ON sp.participant_id = q_pid
              AND sp.stage_id = p_stage_id
              AND sp.tenant_id = v_stage.tenant_id
        LEFT JOIN public.participants p
               ON p.id = q_pid
              AND p.tenant_id = v_stage.tenant_id
        WHERE sp.id IS NULL
           OR (v_stage.branch_id IS NOT NULL AND p.branch_id <> v_stage.branch_id);

        IF v_invalid_participant_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Terdapat peserta lolos yang tidak terdaftar pada babak atau cabang lomba ini.';
        END IF;
    END IF;

    SELECT COUNT(*) INTO v_unassigned_maqra_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND NOT EXISTS (
          SELECT 1 FROM public.assigned_maqras am
          WHERE am.stage_participation_id = sp.id
            AND am.tenant_id = v_stage.tenant_id
      );

    IF v_unassigned_maqra_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang belum memiliki penetapan maqra pada babak ini.', v_unassigned_maqra_count;
    END IF;

    SELECT COUNT(*) INTO v_incomplete_count
    FROM public.stage_participations sp
    JOIN public.assigned_maqras am
      ON am.stage_participation_id = sp.id
     AND am.tenant_id = sp.tenant_id
    CROSS JOIN (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
          AND ja.status = 'Aktif'
    ) req_judges
    LEFT JOIN public.judge_assessments jass
           ON jass.stage_participation_id = sp.id
          AND jass.assigned_maqra_id = am.id
          AND jass.judge_profile_id = req_judges.judge_profile_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND jass.id IS NULL;

    IF v_incomplete_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % lembar penilaian (peserta x maqra x hakim) yang belum difinalisasi.', v_incomplete_count;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT * INTO v_next_stage FROM public.stages WHERE id = p_next_stage_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Babak lanjutan tidak ditemukan.';
        END IF;
        IF v_next_stage.tenant_id <> v_stage.tenant_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian tenant: Babak lanjutan berada pada tenant berbeda.';
        END IF;
        IF v_stage.branch_id IS NOT NULL AND v_next_stage.branch_id IS NOT NULL AND v_next_stage.branch_id <> v_stage.branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Babak lanjutan berada pada cabang lomba berbeda.';
        END IF;
    END IF;

    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    v_computed_data := public.compute_stage_rankings(p_stage_id);
    v_rankings_arr := COALESCE(v_computed_data -> 'rankings', '[]'::jsonb);
    v_rubric_version_id := NULLIF(v_computed_data ->> 'rubric_version_id', '')::uuid;
    SELECT COALESCE(string_agg(elem, ' > '), 'total > Tajwid > Lagu > Fashahah')
    INTO v_tie_break_rule_used
    FROM jsonb_array_elements_text(COALESCE(v_computed_data -> 'tie_break_order', '["total","Tajwid","Lagu","Fashahah"]'::jsonb)) AS elem;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    tie_groups AS (
        SELECT
            pr.true_rank,
            COUNT(*) AS group_size,
            MIN(pr.display_order) AS min_order,
            MAX(pr.display_order) AS max_order,
            -- T1: SETIAP peserta dalam kelompok seri wajib punya urutan pleno (bilangan bulat) dan alasan >= 5 karakter
            BOOL_AND(
                p_tie_resolution IS NOT NULL
                AND jsonb_typeof(p_tie_resolution) = 'object'
                AND COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
            ) AS has_tie_resolution,
            BOOL_AND(
                p_override_reasons IS NOT NULL
                AND jsonb_typeof(p_override_reasons) = 'object'
                AND LENGTH(TRIM(COALESCE(p_override_reasons ->> pr.participant_id::text, ''))) >= 5
            ) AS has_override_reason,
            COUNT(DISTINCT CASE
                WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                THEN (p_tie_resolution ->> pr.participant_id::text)::int
            END) AS distinct_positions,
            MIN(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS min_position,
            MAX(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS max_position
        FROM parsed_rankings pr
        WHERE pr.is_tied = true
        GROUP BY pr.true_rank
    )
    SELECT COUNT(*) INTO v_unresolved_critical_tie_count
    FROM tie_groups tg
    WHERE (
        (p_next_stage_id IS NOT NULL AND tg.min_order <= v_stage.qualification_quota AND tg.max_order > v_stage.qualification_quota)
        OR
        (p_next_stage_id IS NULL AND tg.true_rank <= v_champion_count)
    )
    AND NOT (
        tg.has_tie_resolution
        AND tg.has_override_reason
        AND tg.distinct_positions = tg.group_size
        AND tg.min_position = 1
        AND tg.max_position = tg.group_size
    );

    IF v_unresolved_critical_tie_count > 0 THEN
        RAISE EXCEPTION 'UNRESOLVED_CRITICAL_TIE: Pengesahan babak diblokir: Terjadi nilai seri identik pada seluruh kriteria tie-break di batas kuota atau podium juara. Keputusan pleno wajib mencakup SELURUH peserta yang seri dengan urutan unik 1..n (p_tie_resolution) dan alasan minimal 5 karakter untuk setiap peserta (p_override_reasons).';
    END IF;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    resolved_order AS (
        SELECT
            pr.stage_participation_id,
            pr.participant_id,
            pr.computed_score,
            pr.true_rank,
            pr.is_tied,
            ROW_NUMBER() OVER (
                ORDER BY
                    pr.true_rank ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND (p_tie_resolution ->> pr.participant_id::text) ~ '^[0-9]+(\.[0-9]+)?$'
                        THEN (p_tie_resolution ->> pr.participant_id::text)::numeric
                        ELSE NULL
                    END ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND LOWER(COALESCE(p_tie_resolution ->> pr.participant_id::text, '')) IN ('true', 'qualified', 'lolos', 'winner')
                        THEN 0
                        WHEN pr.is_tied AND (pr.participant_id = ANY(p_qualified_participant_ids))
                        THEN 0
                        ELSE 1
                    END ASC,
                    pr.display_order ASC
            )::int AS resolved_rank
        FROM parsed_rankings pr
    )
    UPDATE public.stage_participations sp
    SET final_score = ro.computed_score,
        rank = ro.resolved_rank
    FROM resolved_order ro
    WHERE sp.id = ro.stage_participation_id;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT COUNT(*) INTO v_unjustified_override_count
        FROM public.stage_participations sp
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          AND (
              (sp.participant_id = ANY(p_qualified_participant_ids) AND sp.rank > v_stage.qualification_quota)
              OR
              (NOT (sp.participant_id = ANY(p_qualified_participant_ids)) AND sp.rank <= v_stage.qualification_quota)
          )
          AND LENGTH(TRIM(COALESCE(p_override_reasons ->> sp.participant_id::text, ''))) < 5;

        IF v_unjustified_override_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Setiap perubahan kelulusan terhadap peringkat kuota (meloloskan di luar kuota atau menggugurkan di dalam kuota) wajib disertai alasan override minimal 5 karakter.';
        END IF;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        UPDATE public.stage_participations sp
        SET is_qualified = (sp.participant_id = ANY(p_qualified_participant_ids)),
            champion_rank = NULL,
            champion_title = NULL,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE WHEN sp.participant_id = ANY(p_qualified_participant_ids) THEN 'Lolos Kuota Peringkat' ELSE 'Tidak Masuk Kuota' END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    ELSE
        UPDATE public.stage_participations sp
        SET is_qualified = false,
            champion_rank = CASE WHEN sp.rank <= v_champion_count THEN sp.rank ELSE NULL END,
            champion_title = CASE WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text ELSE NULL END,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE
                    WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text
                    ELSE 'Finalis Peringkat ' || sp.rank::text
                END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    END IF;

    UPDATE public.participants p
    SET status = CASE
        WHEN p_next_stage_id IS NOT NULL THEN
            CASE WHEN p.id = ANY(p_qualified_participant_ids) THEN 'Menunggu' ELSE 'Gugur' END
        ELSE 'Final'
    END,
    updated_at = v_now
    WHERE p.id IN (
        SELECT participant_id FROM public.stage_participations
        WHERE stage_id = p_stage_id AND tenant_id = v_stage.tenant_id
    );

    IF p_next_stage_id IS NOT NULL AND v_qualified_count > 0 THEN
        INSERT INTO public.stage_participations (
            id,
            tenant_id,
            stage_id,
            participant_id,
            lottery_number,
            status,
            created_at,
            updated_at
        )
        SELECT
            gen_random_uuid(),
            v_stage.tenant_id,
            v_next_stage.id,
            q_pid,
            (SELECT lottery_number FROM public.participants WHERE id = q_pid),
            'Belum Dimulai',
            v_now,
            v_now
        FROM unnest(p_qualified_participant_ids) AS q_pid
        WHERE NOT EXISTS (
            SELECT 1 FROM public.stage_participations sp_exist
            WHERE sp_exist.stage_id = v_next_stage.id
              AND sp_exist.participant_id = q_pid
        );
    END IF;

    UPDATE public.stages
    SET is_finalized = true,
        finalized_at = v_now,
        status = 'Selesai'
    WHERE id = p_stage_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'participant_id', sp.participant_id,
                'participantId', sp.participant_id,
                'participant_name', p.name,
                'participantName', p.name,
                'lottery_number', sp.lottery_number,
                'lotteryNumber', sp.lottery_number,
                'kafilah_name', COALESCE(k.name, '-'),
                'kafilahName', COALESCE(k.name, '-'),
                'branch_id', COALESCE(v_stage.branch_id, p.branch_id),
                'branchId', COALESCE(v_stage.branch_id, p.branch_id),
                'branch_name', COALESCE(b.name, 'Semua Cabang'),
                'branchName', COALESCE(b.name, 'Semua Cabang'),
                'stage_id', p_stage_id,
                'stageId', p_stage_id,
                'stage_name', v_stage.name,
                'stageName', v_stage.name,
                'final_score', sp.final_score,
                'totalScore', sp.final_score,
                'field_scores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'fieldScores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'rank', sp.rank,
                'is_qualified', sp.is_qualified,
                'isQualified', sp.is_qualified,
                'champion_rank', sp.champion_rank,
                'championRank', sp.champion_rank,
                'champion_title', sp.champion_title,
                'championTitle', sp.champion_title,
                'qualification_reason', sp.qualification_reason,
                'reason', sp.qualification_reason,
                'tieBreakResolvedBy', r_elem ->> 'tie_break_note'
            )
            ORDER BY sp.rank ASC, sp.lottery_number ASC
        ),
        '[]'::jsonb
    ) INTO v_authoritative_snapshot
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
    LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
    LEFT JOIN LATERAL (
        SELECT elem
        FROM jsonb_array_elements(v_rankings_arr) AS elem
        WHERE (elem ->> 'participant_id')::uuid = sp.participant_id
        LIMIT 1
    ) r_match(r_elem) ON true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    INSERT INTO public.stage_result_snapshots (
        tenant_id,
        stage_id,
        branch_id,
        quota,
        rubric_version_id,
        tie_break_rule_used,
        finalized_by,
        rankings_snapshot
    )
    VALUES (
        v_stage.tenant_id,
        p_stage_id,
        v_stage.branch_id,
        CASE WHEN p_next_stage_id IS NOT NULL THEN v_stage.qualification_quota ELSE v_champion_count END,
        v_rubric_version_id,
        v_tie_break_rule_used,
        v_actor_id,
        v_authoritative_snapshot
    )
    ON CONFLICT (tenant_id, stage_id) DO NOTHING;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_FINALIZED',
        'Stage: ' || v_stage.name || ' (ID: ' || p_stage_id::text || ')',
        CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Pengesahan resmi babak ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' peserta diloloskan ke ' || COALESCE(v_next_stage.name, 'Babak Lanjutan')
            ELSE
                'Pengesahan resmi hasil kejuaraan babak final ' || v_stage.name || ' dengan ' || LEAST(v_participation_count, v_champion_count)::text || ' juara ditetapkan.'
        END,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Babak berhasil disahkan secara resmi dan peserta lolos telah dipindahkan.',
        'qualified_count', v_qualified_count,
        'champion_count', CASE WHEN p_next_stage_id IS NULL THEN LEAST(v_participation_count, v_champion_count) ELSE 0 END,
        'next_stage_id', p_next_stage_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.draw_lottery_server(
    p_tenant_id UUID,
    p_stage_id UUID,
    p_branch_id UUID DEFAULT NULL,
    p_level_id UUID DEFAULT NULL,
    p_questions_per_participant INT DEFAULT 1,
    p_draw_mode VARCHAR DEFAULT 'both',
    p_notes TEXT DEFAULT NULL,
    p_participant_ids UUID[] DEFAULT NULL,
    p_question_pool_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_profile RECORD;
    v_actor_name VARCHAR(150);
    v_stage public.stages%ROWTYPE;
    v_branch_name VARCHAR(150);
    v_level_name VARCHAR(150);
    v_seed_hex TEXT;
    v_seed_sha256 TEXT;
    v_draw_version INT;
    v_draw_log_id UUID := gen_random_uuid();
    v_now TIMESTAMPTZ := now();
    v_unverified RECORD;
    v_part RECORD;
    v_sp public.stage_participations%ROWTYPE;
    v_idx INT := 0;
    v_new_lottery_no VARCHAR(30);
    v_used_q_ids UUID[] := ARRAY[]::uuid[];
    v_picked_q_ids UUID[];
    v_picked_q_codes TEXT[];
    v_first_q public.questions%ROWTYPE;
    v_q_id UUID;
    v_all_p_ids TEXT[] := ARRAY[]::text[];
    v_all_q_ids TEXT[] := ARRAY[]::text[];
    v_draw_results JSONB := '[]'::jsonb;
    v_target_count INT := 0;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Tidak terautentikasi: Sesi pengguna tidak ditemukan.';
    END IF;

    IF NOT (public.is_tenant_admin(p_tenant_id) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang berwenang menjalankan undian server.';
    END IF;

    IF p_draw_mode NOT IN ('lottery_number', 'maqra', 'both') THEN
        RAISE EXCEPTION 'Mode undian "%" tidak valid. Gunakan lottery_number, maqra, atau both.', p_draw_mode;
    END IF;

    IF COALESCE(p_questions_per_participant, 1) < 1 THEN
        RAISE EXCEPTION 'Jumlah maqra per peserta minimal 1.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan pada tenant ini.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'STAGE_ALREADY_FINALIZED: Pengundian ditolak karena Babak "%" telah difinalisasi secara resmi.', v_stage.name;
    END IF;

    -- Blokir pengundian ulang apabila sudah ada lembar penilaian pada babak ini
    IF EXISTS (
        SELECT 1
        FROM public.judge_assessments ja
        JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = p_tenant_id
    ) THEN
        RAISE EXCEPTION 'STAGE_ASSESSMENTS_ALREADY_STARTED: Pengundian ditolak karena penilaian dewan hakim sudah dimulai pada babak "%".', v_stage.name;
    END IF;

    SELECT name, role INTO v_actor_profile FROM public.profiles WHERE id = v_actor_id;
    v_actor_name := COALESCE(NULLIF(TRIM(v_actor_profile.name), ''), 'Administrator MTQ');

    IF p_branch_id IS NOT NULL THEN
        SELECT name INTO v_branch_name FROM public.branches WHERE id = p_branch_id AND tenant_id = p_tenant_id;
    ELSIF v_stage.branch_id IS NOT NULL THEN
        SELECT name INTO v_branch_name FROM public.branches WHERE id = v_stage.branch_id AND tenant_id = p_tenant_id;
    END IF;

    IF p_level_id IS NOT NULL THEN
        SELECT name INTO v_level_name FROM public.levels WHERE id = p_level_id AND tenant_id = p_tenant_id;
    END IF;

    -- Periksa apakah ada peserta dalam cakupan undian yang belum berstatus 'Diverifikasi'
    SELECT p.id, p.name, p.verification_status
    INTO v_unverified
    FROM public.participants p
    LEFT JOIN public.stage_participations sp
      ON sp.participant_id = p.id
     AND sp.stage_id = p_stage_id
     AND sp.tenant_id = p_tenant_id
    WHERE p.tenant_id = p_tenant_id
      AND (
          (p_participant_ids IS NOT NULL AND array_length(p_participant_ids, 1) > 0 AND p.id = ANY(p_participant_ids))
          OR (
              (p_participant_ids IS NULL OR array_length(p_participant_ids, 1) IS NULL)
              AND (sp.id IS NOT NULL OR p.stage_id = p_stage_id OR (p.stage_id IS NULL AND v_stage.stage_order = 1))
              AND (COALESCE(p_branch_id, v_stage.branch_id) IS NULL OR p.branch_id = COALESCE(p_branch_id, v_stage.branch_id))
              AND (p_level_id IS NULL OR p.level_id = p_level_id)
          )
      )
      -- T4: hanya peserta yang masih menunggu verifikasi yang memblokir; peserta Ditolak dikeluarkan dari undian
      AND COALESCE(p.verification_status, 'Diajukan') = 'Diajukan'
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'PARTICIPANT_NOT_VERIFIED: Peserta "%" belum diverifikasi berkasnya (status: %). Selesaikan verifikasi (Diverifikasi/Ditolak) sebelum undian; peserta Ditolak otomatis tidak diundi.', v_unverified.name, v_unverified.verification_status;
    END IF;

    -- Benih acak kriptografis di server. gen_random_bytes (pgcrypto) bila tersedia;
    -- jika tidak, gen_random_uuid() bawaan PostgreSQL 13+ (juga CSPRNG). Tidak ada fallback deterministik.
    BEGIN
        EXECUTE 'SELECT encode(gen_random_bytes(16), ''hex'')' INTO v_seed_hex;
    EXCEPTION WHEN undefined_function THEN
        v_seed_hex := replace(gen_random_uuid()::text, '-', '');
    END;
    IF v_seed_hex IS NULL OR length(v_seed_hex) < 32 THEN
        RAISE EXCEPTION 'LOTTERY_SEED_UNAVAILABLE: Benih acak server tidak dapat dibangkitkan.';
    END IF;

    -- SHA-256 asli (fungsi bawaan PostgreSQL 11+), dicatat agar benih dapat diverifikasi publik
    v_seed_sha256 := encode(sha256(convert_to(v_seed_hex, 'UTF8')), 'hex');

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- Acak urutan peserta secara deterministik dari benih (dapat direproduksi via verify_lottery_draw)
    FOR v_part IN
        SELECT p.*
        FROM public.participants p
        LEFT JOIN public.stage_participations sp
          ON sp.participant_id = p.id
         AND sp.stage_id = p_stage_id
         AND sp.tenant_id = p_tenant_id
        WHERE p.tenant_id = p_tenant_id
          AND COALESCE(p.verification_status, 'Diajukan') = 'Diverifikasi'
          AND (
              (p_participant_ids IS NOT NULL AND array_length(p_participant_ids, 1) > 0 AND p.id = ANY(p_participant_ids))
              OR (
                  (p_participant_ids IS NULL OR array_length(p_participant_ids, 1) IS NULL)
                  AND (sp.id IS NOT NULL OR p.stage_id = p_stage_id OR (p.stage_id IS NULL AND v_stage.stage_order = 1))
                  AND (COALESCE(p_branch_id, v_stage.branch_id) IS NULL OR p.branch_id = COALESCE(p_branch_id, v_stage.branch_id))
                  AND (p_level_id IS NULL OR p.level_id = p_level_id)
              )
          )
        ORDER BY public.lottery_sort_key(v_seed_hex, p.id::text, ''), p.id
    LOOP
        v_idx := v_idx + 1;
        v_target_count := v_target_count + 1;
        v_all_p_ids := array_append(v_all_p_ids, v_part.id::text);

        SELECT * INTO v_sp
        FROM public.stage_participations
        WHERE stage_id = p_stage_id
          AND participant_id = v_part.id
          AND tenant_id = p_tenant_id
        LIMIT 1;

        IF NOT FOUND THEN
            INSERT INTO public.stage_participations (
                id, tenant_id, stage_id, participant_id, lottery_number, status, created_at, updated_at
            ) VALUES (
                gen_random_uuid(), p_tenant_id, p_stage_id, v_part.id,
                v_part.lottery_number, 'Belum Dimulai', v_now, v_now
            ) RETURNING * INTO v_sp;
        END IF;

        IF p_draw_mode IN ('lottery_number', 'both') THEN
            v_new_lottery_no := LPAD(v_idx::text, 2, '0');
            UPDATE public.stage_participations
            SET lottery_number = v_new_lottery_no,
                updated_at = v_now
            WHERE id = v_sp.id;

            UPDATE public.participants
            SET stage_id = COALESCE(stage_id, p_stage_id),
                updated_at = v_now
            WHERE id = v_part.id
              AND tenant_id = p_tenant_id;
        ELSE
            v_new_lottery_no := COALESCE(v_sp.lottery_number, v_part.lottery_number, LPAD(v_idx::text, 2, '0'));
        END IF;

        v_picked_q_ids := ARRAY[]::uuid[];
        v_picked_q_codes := ARRAY[]::text[];

        IF p_draw_mode IN ('maqra', 'both') THEN
            -- Pilih p_questions_per_participant soal aktif yang sesuai 3D (cabang + jenjang + babak),
            -- prioritaskan soal yang belum terpakai pada batch ini (sampling without replacement sebelum daur ulang)
            SELECT
                ARRAY_AGG(sub.id ORDER BY sub.ord),
                ARRAY_AGG((sub.code || ' - ' || sub.title) ORDER BY sub.ord)
            INTO v_picked_q_ids, v_picked_q_codes
            FROM (
                SELECT
                    q.id,
                    q.code,
                    q.title,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            CASE WHEN q.id = ANY(v_used_q_ids) THEN 1 ELSE 0 END ASC,
                            public.lottery_sort_key(v_seed_hex, v_part.id::text, q.id::text) ASC,
                            q.id ASC
                    ) AS ord
                FROM public.questions q
                WHERE q.tenant_id = p_tenant_id
                  AND q.status = 'Aktif'
                  AND (q.stage_id IS NULL OR q.stage_id = p_stage_id)
                  AND (COALESCE(p_branch_id, v_stage.branch_id, v_part.branch_id) IS NULL OR q.branch_id IS NULL OR q.branch_id = COALESCE(p_branch_id, v_stage.branch_id, v_part.branch_id))
                  AND (COALESCE(p_level_id, v_part.level_id) IS NULL OR q.level_id IS NULL OR q.level_id = COALESCE(p_level_id, v_part.level_id))
                  AND (p_question_pool_ids IS NULL OR array_length(p_question_pool_ids, 1) IS NULL OR q.id = ANY(p_question_pool_ids))
                LIMIT p_questions_per_participant
            ) sub;

            IF v_picked_q_ids IS NULL OR COALESCE(array_length(v_picked_q_ids, 1), 0) < p_questions_per_participant THEN
                RAISE EXCEPTION 'INSUFFICIENT_QUESTION_POOL: Jumlah soal aktif yang sesuai cabang/jenjang/babak tidak mencukupi untuk peserta "%" (butuh %, tersedia %).',
                    v_part.name, p_questions_per_participant, COALESCE(array_length(v_picked_q_ids, 1), 0);
            END IF;

            DELETE FROM public.assigned_maqras
            WHERE stage_participation_id = v_sp.id
              AND tenant_id = p_tenant_id;

            FOREACH v_q_id IN ARRAY v_picked_q_ids
            LOOP
                INSERT INTO public.assigned_maqras (
                    id, tenant_id, stage_participation_id, question_id, assigned_at, assigned_by, method, notes
                ) VALUES (
                    gen_random_uuid(),
                    p_tenant_id,
                    v_sp.id,
                    v_q_id,
                    v_now,
                    v_actor_id,
                    'undian',
                    COALESCE(p_notes, 'Undian Server Terverifikasi (SHA-256: ' || LEFT(v_seed_sha256, 12) || ')')
                );
                v_used_q_ids := array_append(v_used_q_ids, v_q_id);
                IF NOT (v_q_id::text = ANY(v_all_q_ids)) THEN
                    v_all_q_ids := array_append(v_all_q_ids, v_q_id::text);
                END IF;
            END LOOP;

            SELECT * INTO v_first_q FROM public.questions WHERE id = v_picked_q_ids[1];

            UPDATE public.stage_participations
            SET status = 'Belum Dimulai',
                updated_at = v_now
            WHERE id = v_sp.id;

            UPDATE public.participants
            SET stage_id = COALESCE(stage_id, p_stage_id),
                updated_at = v_now
            WHERE id = v_part.id
              AND tenant_id = p_tenant_id;
        ELSE
            -- Jika hanya mengundi nomor tampil, pertahankan daftar maqra yang sudah ada untuk catatan log
            SELECT
                COALESCE(ARRAY_AGG(q.id), ARRAY[]::uuid[]),
                COALESCE(ARRAY_AGG(q.code || ' - ' || q.title), ARRAY[]::text[])
            INTO v_picked_q_ids, v_picked_q_codes
            FROM public.assigned_maqras am
            JOIN public.questions q ON q.id = am.question_id
            WHERE am.stage_participation_id = v_sp.id;
        END IF;

        v_draw_results := v_draw_results || jsonb_build_array(
            jsonb_build_object(
                'participantId', v_part.id,
                'participantCode', v_part.participant_code,
                'participantName', v_part.name,
                'lotteryNumber', v_new_lottery_no,
                'questionIds', to_jsonb(v_picked_q_ids),
                'assignedQuestionIds', to_jsonb(v_picked_q_ids),
                'questionTitles', to_jsonb(v_picked_q_codes),
                'assignedQuestionCodes', to_jsonb(v_picked_q_codes)
            )
        );
    END LOOP;

    IF v_target_count = 0 THEN
        RAISE EXCEPTION 'NO_ELIGIBLE_PARTICIPANTS: Tidak ada peserta berstatus Diverifikasi yang ditemukan untuk cakupan undian ini.';
    END IF;

    SELECT COALESCE(MAX(draw_version), 0) + 1 INTO v_draw_version
    FROM public.lottery_draw_logs
    WHERE tenant_id = p_tenant_id AND stage_id = p_stage_id;

    INSERT INTO public.lottery_draw_logs (
        id, tenant_id, stage_id, stage_name, branch_id, branch_name, level_id, level_name,
        actor_id, actor_name, questions_per_participant, participant_ids, question_pool_ids,
        draw_results, draw_version, notes, seed_hex, seed_sha256, draw_mode, created_at
    ) VALUES (
        v_draw_log_id, p_tenant_id, p_stage_id, v_stage.name,
        COALESCE(p_branch_id, v_stage.branch_id), COALESCE(v_branch_name, 'Semua Cabang'),
        p_level_id, COALESCE(v_level_name, 'Semua Jenjang'),
        v_actor_id, v_actor_name, p_questions_per_participant,
        v_all_p_ids, v_all_q_ids,
        v_draw_results, v_draw_version,
        COALESCE(p_notes, 'Undian Server (' || p_draw_mode || ') SHA-256: ' || LEFT(v_seed_sha256, 16)),
        v_seed_hex, v_seed_sha256, p_draw_mode, v_now
    );

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    INSERT INTO public.audit_logs (
        tenant_id, actor_id, actor_name, action, target, summary, outcome, created_at
    ) VALUES (
        p_tenant_id, v_actor_id, v_actor_name,
        'LOTTERY_DRAW_COMMITTED',
        v_stage.name || ' - ' || COALESCE(v_branch_name, 'Semua Cabang'),
        'Undian Server (' || p_draw_mode || ') versi #' || v_draw_version || ': ' || v_target_count || ' peserta (SHA-256: ' || LEFT(v_seed_sha256, 12) || ').',
        'Success', v_now
    );

    RETURN jsonb_build_object(
        'success', true,
        'draw_log_id', v_draw_log_id,
        'draw_version', v_draw_version,
        'draw_mode', p_draw_mode,
        'seed_hex', v_seed_hex,
        'seed_sha256', v_seed_sha256,
        'participants_count', v_target_count,
        'results', v_draw_results
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_participant(
    p_tenant_id UUID,
    p_participant_id UUID,
    p_status VARCHAR,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_part public.participants%ROWTYPE;
    v_clean_note TEXT;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Tidak terautentikasi.';
    END IF;

    IF NOT (public.is_tenant_admin(p_tenant_id) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang berwenang memverifikasi berkas peserta.';
    END IF;

    IF p_status NOT IN ('Diajukan', 'Diverifikasi', 'Ditolak') THEN
        RAISE EXCEPTION 'Status verifikasi "%" tidak valid. Gunakan Diajukan, Diverifikasi, atau Ditolak.', p_status;
    END IF;

    v_clean_note := NULLIF(TRIM(COALESCE(p_note, '')), '');
    IF p_status = 'Ditolak' AND (v_clean_note IS NULL OR LENGTH(v_clean_note) < 3) THEN
        RAISE EXCEPTION 'VERIFICATION_NOTE_REQUIRED: Penolakan berkas peserta wajib menyertakan alasan penolakan (minimal 3 karakter).';
    END IF;

    SELECT * INTO v_part
    FROM public.participants
    WHERE id = p_participant_id AND tenant_id = p_tenant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Peserta tidak ditemukan pada tenant ini.';
    END IF;

    -- T5: status Diverifikasi tidak dapat dicabut setelah penilaian peserta dimulai pada babak yang belum disahkan
    IF COALESCE(v_part.verification_status, 'Diajukan') = 'Diverifikasi' AND p_status <> 'Diverifikasi' AND EXISTS (
        SELECT 1
        FROM public.judge_assessments ja
        JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
        JOIN public.stages s ON s.id = sp.stage_id
        WHERE sp.participant_id = p_participant_id
          AND s.is_finalized = false
    ) THEN
        RAISE EXCEPTION 'VERIFICATION_LOCKED_DURING_JUDGING: Penilaian peserta "%" sudah dimulai. Status verifikasi tidak dapat dicabut di tengah babak; ajukan diskualifikasi melalui keputusan dewan hakim.', v_part.name;
    END IF;

    PERFORM set_config('mtq.rpc_verify_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    UPDATE public.participants
    SET verification_status = p_status,
        verification_note = v_clean_note,
        verified_by = v_actor_id,
        verified_at = now(),
        updated_at = now()
    WHERE id = p_participant_id
      AND tenant_id = p_tenant_id;

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    SELECT name, role INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    INSERT INTO public.audit_logs (
        tenant_id, actor_id, actor_name, action, target, summary, outcome
    ) VALUES (
        p_tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'PARTICIPANT_VERIFICATION_UPDATED',
        'Participant: ' || v_part.name || ' (' || v_part.participant_code || ')',
        'Status verifikasi berkas peserta diubah menjadi ' || p_status || COALESCE(' — Catatan: ' || v_clean_note, ''),
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'participant_id', p_participant_id,
        'verification_status', p_status,
        'verification_note', v_clean_note,
        'verified_by', v_actor_id,
        'verified_at', now()
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_judge_allowed_fields(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_judge_allowed_fields(UUID, UUID, UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.judge_has_finalized_sheets_in_open_stage(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.judge_has_finalized_sheets_in_open_stage(UUID, UUID, UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.release_judge_with_reason(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_judge_with_reason(UUID, UUID, TEXT, UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.error_category_is_used(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.error_category_is_used(UUID, UUID, TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.finalize_judge_assessment(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_judge_assessment(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.draw_lottery_server(UUID, UUID, UUID, UUID, INT, VARCHAR, TEXT, UUID[], UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.draw_lottery_server(UUID, UUID, UUID, UUID, INT, VARCHAR, TEXT, UUID[], UUID[]) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_participant(UUID, UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_participant(UUID, UUID, VARCHAR, TEXT) TO authenticated;

-- ============================================================================
-- 20261117 — Konsistensi alur lomba (Audit Lanjutan Kelompok 3–4)
--   S1 Peserta seri di luar posisi kritis berbagi peringkat yang sama di hasil resmi
--   S2 Rubrik lembar nilai ditetapkan server dari aturan kompetisi babak
--   S3 is_assigned_judge mewajibkan keanggotaan tenant aktif
--   S5 Undian server mengunci baris babak (cegah undian ganda bersamaan)
--   S6 Hapus peserta / tenant lewat RPC transaksional
--   S7 Nilai akhir tidak melebihi nilai maksimal rubrik (paritas dengan klien)
--   S8 Perubahan kuota/jumlah juara tercatat di audit; soal yang sudah dinilai terkunci
--   J6 Hapus pemetaan heuristik kategori -> bidang berdasarkan nama
-- ============================================================================

-- ---------------------------------------------------------------------------
-- S2. Rubrik lembar nilai = rubrik aturan kompetisi babak (bila aturan ada)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_stage_rubric_version(p_stage_participation_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT crc.rubric_version_id
    FROM public.stage_participations sp
    JOIN public.stages s ON s.id = sp.stage_id
    JOIN public.participants p ON p.id = sp.participant_id
    JOIN public.competition_rule_configs crc
      ON crc.tenant_id = sp.tenant_id
     AND crc.status = 'Aktif'
     AND crc.rubric_version_id IS NOT NULL
     AND (crc.branch_id IS NULL OR crc.branch_id = COALESCE(s.branch_id, p.branch_id))
    WHERE sp.id = p_stage_participation_id
    ORDER BY CASE WHEN crc.branch_id = COALESCE(s.branch_id, p.branch_id) THEN 0 ELSE 1 END,
             crc.created_at DESC
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.enforce_assessment_rubric_from_rule()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rule_rubric UUID;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.rubric_version_id IS DISTINCT FROM OLD.rubric_version_id THEN
        RAISE EXCEPTION 'ASSESSMENT_RUBRIC_LOCKED: Rubrik lembar penilaian tidak dapat diganti setelah lembar dibuat.';
    END IF;
    IF TG_OP = 'INSERT' THEN
        v_rule_rubric := public.resolve_stage_rubric_version(NEW.stage_participation_id);
        IF v_rule_rubric IS NOT NULL THEN
            NEW.rubric_version_id := v_rule_rubric;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_rubric_from_rule ON public.judge_assessments;
CREATE TRIGGER trg_assessment_rubric_from_rule
    BEFORE INSERT OR UPDATE OF rubric_version_id ON public.judge_assessments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_assessment_rubric_from_rule();

-- ---------------------------------------------------------------------------
-- S6. Penghapusan transaksional
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_participant_safe(p_tenant_id UUID, p_participant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_part RECORD;
    v_actor RECORD;
    v_sheet_count INT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Tidak terautentikasi.';
    END IF;
    IF NOT (public.is_tenant_admin(p_tenant_id) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin.';
    END IF;
    SELECT * INTO v_part FROM public.participants WHERE id = p_participant_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Peserta tidak ditemukan pada tenant ini.';
    END IF;

    SELECT COUNT(*) INTO v_sheet_count
    FROM public.judge_assessments ja
    JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
    WHERE sp.participant_id = p_participant_id;
    IF v_sheet_count > 0 THEN
        RAISE EXCEPTION 'PARTICIPANT_HAS_ASSESSMENTS: Peserta "%" sudah memiliki % lembar penilaian (termasuk draf) dan tidak dapat dihapus. Gunakan keputusan diskualifikasi.', v_part.name, v_sheet_count;
    END IF;

    -- Semua langkah berjalan dalam satu transaksi: bila satu gagal, seluruhnya dibatalkan
    DELETE FROM public.assigned_maqras am
    USING public.stage_participations sp
    WHERE am.stage_participation_id = sp.id AND sp.participant_id = p_participant_id;
    DELETE FROM public.stage_participations WHERE participant_id = p_participant_id;
    DELETE FROM public.participants WHERE id = p_participant_id;

    SELECT name, role INTO v_actor FROM public.profiles WHERE id = auth.uid();
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);
    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (p_tenant_id, auth.uid(), COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
            'PARTICIPANT_DELETED', 'Peserta: ' || v_part.name || ' (' || v_part.participant_code || ')',
            'Peserta dihapus beserta data babak dan maqra yang belum dinilai.', 'Success');

    RETURN jsonb_build_object('success', true, 'participant_id', p_participant_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_tenant_safe(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tenant RECORD;
BEGIN
    IF NOT public.is_superadmin() THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Superadmin yang dapat menghapus penyelenggara.';
    END IF;
    IF p_tenant_id = '00000000-0000-0000-0000-000000000000'::uuid THEN
        RAISE EXCEPTION 'Tenant sistem tidak dapat dihapus.';
    END IF;
    SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Penyelenggara tidak ditemukan.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.judge_assessments WHERE tenant_id = p_tenant_id)
       OR EXISTS (SELECT 1 FROM public.stages WHERE tenant_id = p_tenant_id AND is_finalized = true)
       OR EXISTS (SELECT 1 FROM public.audit_logs WHERE tenant_id = p_tenant_id)
       OR EXISTS (SELECT 1 FROM public.lottery_draw_logs WHERE tenant_id = p_tenant_id) THEN
        RAISE EXCEPTION 'TENANT_HAS_HISTORY: Penyelenggara "%" sudah memiliki riwayat penilaian, undian, atau audit dan tidak dapat dihapus. Ubah statusnya menjadi Nonaktif untuk mengarsipkan.', v_tenant.name;
    END IF;

    -- Satu transaksi: seluruh data anak terhapus bersama tenant, atau tidak sama sekali
    DELETE FROM public.assigned_maqras WHERE tenant_id = p_tenant_id;
    DELETE FROM public.stage_participations WHERE tenant_id = p_tenant_id;
    DELETE FROM public.judge_assignments WHERE tenant_id = p_tenant_id;
    DELETE FROM public.questions WHERE tenant_id = p_tenant_id;
    DELETE FROM public.participants WHERE tenant_id = p_tenant_id;
    DELETE FROM public.stages WHERE tenant_id = p_tenant_id;
    DELETE FROM public.kafilahs WHERE tenant_id = p_tenant_id;
    DELETE FROM public.competition_rule_configs WHERE tenant_id = p_tenant_id;
    DELETE FROM public.error_categories WHERE tenant_id = p_tenant_id;
    DELETE FROM public.branches WHERE tenant_id = p_tenant_id;
    DELETE FROM public.levels WHERE tenant_id = p_tenant_id;
    DELETE FROM public.tenant_memberships WHERE tenant_id = p_tenant_id;
    DELETE FROM public.tenants WHERE id = p_tenant_id;

    RETURN jsonb_build_object('success', true, 'tenant_id', p_tenant_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- S8. Audit perubahan konfigurasi babak & kunci soal yang sudah dinilai
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_stage_config_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor RECORD;
BEGIN
    IF NEW.qualification_quota IS DISTINCT FROM OLD.qualification_quota
       OR NEW.champion_count IS DISTINCT FROM OLD.champion_count
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.stage_order IS DISTINCT FROM OLD.stage_order THEN
        SELECT name, role INTO v_actor FROM public.profiles WHERE id = auth.uid();
        PERFORM set_config('mtq.rpc_audit_active', 'true', true);
        INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
        VALUES (
            NEW.tenant_id, auth.uid(),
            COALESCE(v_actor.name, 'Sistem') || ' (' || COALESCE(v_actor.role, 'sistem') || ')',
            'STAGE_CONFIG_CHANGED',
            'Babak: ' || NEW.name,
            format('Kuota %s -> %s; jumlah juara %s -> %s; urutan %s -> %s; cabang %s -> %s',
                   OLD.qualification_quota, NEW.qualification_quota,
                   COALESCE(OLD.champion_count::text, '-'), COALESCE(NEW.champion_count::text, '-'),
                   OLD.stage_order, NEW.stage_order,
                   COALESCE(OLD.branch_id::text, '-'), COALESCE(NEW.branch_id::text, '-')),
            'Success'
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_stage_config_change ON public.stages;
CREATE TRIGGER trg_audit_stage_config_change
    AFTER UPDATE ON public.stages
    FOR EACH ROW EXECUTE FUNCTION public.audit_stage_config_change();

CREATE OR REPLACE FUNCTION public.enforce_question_content_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'DELETE' OR (
        NEW.surah_number IS DISTINCT FROM OLD.surah_number
        OR NEW.start_ayah IS DISTINCT FROM OLD.start_ayah
        OR NEW.end_ayah IS DISTINCT FROM OLD.end_ayah
        OR NEW.page_number IS DISTINCT FROM OLD.page_number
        OR NEW.page_start IS DISTINCT FROM OLD.page_start
        OR NEW.page_end IS DISTINCT FROM OLD.page_end
    ) THEN
        IF EXISTS (
            SELECT 1
            FROM public.assigned_maqras am
            JOIN public.judge_assessments ja ON ja.assigned_maqra_id = am.id
            WHERE am.question_id = OLD.id
        ) THEN
            RAISE EXCEPTION 'QUESTION_LOCKED: Soal "%" sudah dipakai pada lembar penilaian; rentang ayat/halaman tidak dapat diubah atau dihapus. Buat soal baru.', OLD.code;
        END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_question_content_lock ON public.questions;
CREATE TRIGGER trg_question_content_lock
    BEFORE UPDATE OR DELETE ON public.questions
    FOR EACH ROW EXECUTE FUNCTION public.enforce_question_content_lock();


CREATE OR REPLACE FUNCTION public.advance_stage_qualifiers(
    p_stage_id UUID,
    p_next_stage_id UUID,
    p_qualified_participant_ids UUID[],
    p_override_reasons JSONB DEFAULT '{}'::jsonb,
    p_rankings_snapshot JSONB DEFAULT '[]'::jsonb,
    p_tie_resolution JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_stage RECORD;
    v_next_stage public.stages%ROWTYPE;
    v_override_key TEXT;
    v_override_val TEXT;
    v_participation_count INT;
    v_qualified_count INT;
    v_assigned_judges_count INT;
    v_unassigned_maqra_count INT;
    v_incomplete_count INT;
    v_invalid_participant_count INT;
    v_unjustified_override_count INT;
    v_unresolved_critical_tie_count INT := 0;
    v_computed_data JSONB;
    v_rankings_arr JSONB;
    v_rubric_version_id UUID;
    v_tie_break_rule_used TEXT;
    v_champion_count INT;
    v_authoritative_snapshot JSONB;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Babak ini sudah pernah difinalisasi sebelumnya.';
    END IF;

    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki wewenang administrator pada tenant ini.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    SELECT COUNT(*) INTO v_participation_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    IF v_participation_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Tidak ada peserta terdaftar pada babak ini.';
    END IF;

    v_qualified_count := COALESCE(array_length(p_qualified_participant_ids, 1), 0);
    v_champion_count := GREATEST(1, COALESCE(v_stage.champion_count, 3));

    IF p_next_stage_id IS NOT NULL THEN
        IF v_stage.qualification_quota <= 0 THEN
            RAISE EXCEPTION 'Kuota kelulusan pada babak ini tidak valid.';
        END IF;
        IF v_qualified_count > v_stage.qualification_quota THEN
            RAISE EXCEPTION 'Jumlah peserta yang diloloskan (%) melebihi kuota babak (%).', v_qualified_count, v_stage.qualification_quota;
        END IF;
    END IF;

    IF p_override_reasons IS NOT NULL AND jsonb_typeof(p_override_reasons) = 'object' THEN
        FOR v_override_key, v_override_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_override_reasons)
        LOOP
            IF v_override_val IS NULL OR LENGTH(TRIM(v_override_val)) < 5 THEN
                RAISE EXCEPTION 'Pengesahan babak ditolak: Alasan override manual untuk peserta % wajib diisi minimal 5 karakter.', v_override_key;
            END IF;
        END LOOP;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_assigned_judges_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
      AND ja.status = 'Aktif';

    IF v_assigned_judges_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Belum ada penugasan majelis hakim resmi (judge_assignments) yang aktif pada babak ini.';
    END IF;

    IF v_qualified_count > 0 THEN
        SELECT COUNT(*) INTO v_invalid_participant_count
        FROM unnest(p_qualified_participant_ids) AS q_pid
        LEFT JOIN public.stage_participations sp
               ON sp.participant_id = q_pid
              AND sp.stage_id = p_stage_id
              AND sp.tenant_id = v_stage.tenant_id
        LEFT JOIN public.participants p
               ON p.id = q_pid
              AND p.tenant_id = v_stage.tenant_id
        WHERE sp.id IS NULL
           OR (v_stage.branch_id IS NOT NULL AND p.branch_id <> v_stage.branch_id);

        IF v_invalid_participant_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Terdapat peserta lolos yang tidak terdaftar pada babak atau cabang lomba ini.';
        END IF;
    END IF;

    SELECT COUNT(*) INTO v_unassigned_maqra_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND NOT EXISTS (
          SELECT 1 FROM public.assigned_maqras am
          WHERE am.stage_participation_id = sp.id
            AND am.tenant_id = v_stage.tenant_id
      );

    IF v_unassigned_maqra_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang belum memiliki penetapan maqra pada babak ini.', v_unassigned_maqra_count;
    END IF;

    SELECT COUNT(*) INTO v_incomplete_count
    FROM public.stage_participations sp
    JOIN public.assigned_maqras am
      ON am.stage_participation_id = sp.id
     AND am.tenant_id = sp.tenant_id
    CROSS JOIN (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
          AND ja.status = 'Aktif'
    ) req_judges
    LEFT JOIN public.judge_assessments jass
           ON jass.stage_participation_id = sp.id
          AND jass.assigned_maqra_id = am.id
          AND jass.judge_profile_id = req_judges.judge_profile_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND jass.id IS NULL;

    IF v_incomplete_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % lembar penilaian (peserta x maqra x hakim) yang belum difinalisasi.', v_incomplete_count;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT * INTO v_next_stage FROM public.stages WHERE id = p_next_stage_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Babak lanjutan tidak ditemukan.';
        END IF;
        IF v_next_stage.tenant_id <> v_stage.tenant_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian tenant: Babak lanjutan berada pada tenant berbeda.';
        END IF;
        IF v_stage.branch_id IS NOT NULL AND v_next_stage.branch_id IS NOT NULL AND v_next_stage.branch_id <> v_stage.branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Babak lanjutan berada pada cabang lomba berbeda.';
        END IF;
    END IF;

    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    v_computed_data := public.compute_stage_rankings(p_stage_id);
    v_rankings_arr := COALESCE(v_computed_data -> 'rankings', '[]'::jsonb);
    v_rubric_version_id := NULLIF(v_computed_data ->> 'rubric_version_id', '')::uuid;
    SELECT COALESCE(string_agg(elem, ' > '), 'total > Tajwid > Lagu > Fashahah')
    INTO v_tie_break_rule_used
    FROM jsonb_array_elements_text(COALESCE(v_computed_data -> 'tie_break_order', '["total","Tajwid","Lagu","Fashahah"]'::jsonb)) AS elem;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    tie_groups AS (
        SELECT
            pr.true_rank,
            COUNT(*) AS group_size,
            MIN(pr.display_order) AS min_order,
            MAX(pr.display_order) AS max_order,
            -- T1: SETIAP peserta dalam kelompok seri wajib punya urutan pleno (bilangan bulat) dan alasan >= 5 karakter
            BOOL_AND(
                p_tie_resolution IS NOT NULL
                AND jsonb_typeof(p_tie_resolution) = 'object'
                AND COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
            ) AS has_tie_resolution,
            BOOL_AND(
                p_override_reasons IS NOT NULL
                AND jsonb_typeof(p_override_reasons) = 'object'
                AND LENGTH(TRIM(COALESCE(p_override_reasons ->> pr.participant_id::text, ''))) >= 5
            ) AS has_override_reason,
            COUNT(DISTINCT CASE
                WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                THEN (p_tie_resolution ->> pr.participant_id::text)::int
            END) AS distinct_positions,
            MIN(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS min_position,
            MAX(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS max_position
        FROM parsed_rankings pr
        WHERE pr.is_tied = true
        GROUP BY pr.true_rank
    )
    SELECT COUNT(*) INTO v_unresolved_critical_tie_count
    FROM tie_groups tg
    WHERE (
        (p_next_stage_id IS NOT NULL AND tg.min_order <= v_stage.qualification_quota AND tg.max_order > v_stage.qualification_quota)
        OR
        (p_next_stage_id IS NULL AND tg.true_rank <= v_champion_count)
    )
    AND NOT (
        tg.has_tie_resolution
        AND tg.has_override_reason
        AND tg.distinct_positions = tg.group_size
        AND tg.min_position = 1
        AND tg.max_position = tg.group_size
    );

    IF v_unresolved_critical_tie_count > 0 THEN
        RAISE EXCEPTION 'UNRESOLVED_CRITICAL_TIE: Pengesahan babak diblokir: Terjadi nilai seri identik pada seluruh kriteria tie-break di batas kuota atau podium juara. Keputusan pleno wajib mencakup SELURUH peserta yang seri dengan urutan unik 1..n (p_tie_resolution) dan alasan minimal 5 karakter untuk setiap peserta (p_override_reasons).';
    END IF;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    resolved_order AS (
        SELECT
            pr.stage_participation_id,
            pr.participant_id,
            pr.computed_score,
            pr.true_rank,
            pr.is_tied,
            ROW_NUMBER() OVER (
                ORDER BY
                    pr.true_rank ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND (p_tie_resolution ->> pr.participant_id::text) ~ '^[0-9]+(\.[0-9]+)?$'
                        THEN (p_tie_resolution ->> pr.participant_id::text)::numeric
                        ELSE NULL
                    END ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND LOWER(COALESCE(p_tie_resolution ->> pr.participant_id::text, '')) IN ('true', 'qualified', 'lolos', 'winner')
                        THEN 0
                        WHEN pr.is_tied AND (pr.participant_id = ANY(p_qualified_participant_ids))
                        THEN 0
                        ELSE 1
                    END ASC,
                    pr.display_order ASC
            )::int AS resolved_rank
        FROM parsed_rankings pr
    )
    UPDATE public.stage_participations sp
    SET final_score = ro.computed_score,
        -- S1: seri yang tidak diputus pleno (di luar posisi kritis) berbagi peringkat yang sama;
        --     nomor undian hanya dipakai untuk urutan tampilan, bukan peringkat resmi
        rank = CASE
            WHEN ro.is_tied
                 AND NOT (COALESCE(p_tie_resolution ->> ro.participant_id::text, '') ~ '^[0-9]+$')
            THEN ro.true_rank
            ELSE ro.resolved_rank
        END
    FROM resolved_order ro
    WHERE sp.id = ro.stage_participation_id;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT COUNT(*) INTO v_unjustified_override_count
        FROM public.stage_participations sp
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          AND (
              (sp.participant_id = ANY(p_qualified_participant_ids) AND sp.rank > v_stage.qualification_quota)
              OR
              (NOT (sp.participant_id = ANY(p_qualified_participant_ids)) AND sp.rank <= v_stage.qualification_quota)
          )
          AND LENGTH(TRIM(COALESCE(p_override_reasons ->> sp.participant_id::text, ''))) < 5;

        IF v_unjustified_override_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Setiap perubahan kelulusan terhadap peringkat kuota (meloloskan di luar kuota atau menggugurkan di dalam kuota) wajib disertai alasan override minimal 5 karakter.';
        END IF;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        UPDATE public.stage_participations sp
        SET is_qualified = (sp.participant_id = ANY(p_qualified_participant_ids)),
            champion_rank = NULL,
            champion_title = NULL,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE WHEN sp.participant_id = ANY(p_qualified_participant_ids) THEN 'Lolos Kuota Peringkat' ELSE 'Tidak Masuk Kuota' END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    ELSE
        UPDATE public.stage_participations sp
        SET is_qualified = false,
            champion_rank = CASE WHEN sp.rank <= v_champion_count THEN sp.rank ELSE NULL END,
            champion_title = CASE WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text ELSE NULL END,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE
                    WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text
                    ELSE 'Finalis Peringkat ' || sp.rank::text
                END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    END IF;

    UPDATE public.participants p
    SET status = CASE
        WHEN p_next_stage_id IS NOT NULL THEN
            CASE WHEN p.id = ANY(p_qualified_participant_ids) THEN 'Menunggu' ELSE 'Gugur' END
        ELSE 'Final'
    END,
    updated_at = v_now
    WHERE p.id IN (
        SELECT participant_id FROM public.stage_participations
        WHERE stage_id = p_stage_id AND tenant_id = v_stage.tenant_id
    );

    IF p_next_stage_id IS NOT NULL AND v_qualified_count > 0 THEN
        INSERT INTO public.stage_participations (
            id,
            tenant_id,
            stage_id,
            participant_id,
            lottery_number,
            status,
            created_at,
            updated_at
        )
        SELECT
            gen_random_uuid(),
            v_stage.tenant_id,
            v_next_stage.id,
            q_pid,
            (SELECT lottery_number FROM public.participants WHERE id = q_pid),
            'Belum Dimulai',
            v_now,
            v_now
        FROM unnest(p_qualified_participant_ids) AS q_pid
        WHERE NOT EXISTS (
            SELECT 1 FROM public.stage_participations sp_exist
            WHERE sp_exist.stage_id = v_next_stage.id
              AND sp_exist.participant_id = q_pid
        );
    END IF;

    UPDATE public.stages
    SET is_finalized = true,
        finalized_at = v_now,
        status = 'Selesai'
    WHERE id = p_stage_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'participant_id', sp.participant_id,
                'participantId', sp.participant_id,
                'participant_name', p.name,
                'participantName', p.name,
                'lottery_number', sp.lottery_number,
                'lotteryNumber', sp.lottery_number,
                'kafilah_name', COALESCE(k.name, '-'),
                'kafilahName', COALESCE(k.name, '-'),
                'branch_id', COALESCE(v_stage.branch_id, p.branch_id),
                'branchId', COALESCE(v_stage.branch_id, p.branch_id),
                'branch_name', COALESCE(b.name, 'Semua Cabang'),
                'branchName', COALESCE(b.name, 'Semua Cabang'),
                'stage_id', p_stage_id,
                'stageId', p_stage_id,
                'stage_name', v_stage.name,
                'stageName', v_stage.name,
                'final_score', sp.final_score,
                'totalScore', sp.final_score,
                'field_scores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'fieldScores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'rank', sp.rank,
                'is_qualified', sp.is_qualified,
                'isQualified', sp.is_qualified,
                'champion_rank', sp.champion_rank,
                'championRank', sp.champion_rank,
                'champion_title', sp.champion_title,
                'championTitle', sp.champion_title,
                'qualification_reason', sp.qualification_reason,
                'reason', sp.qualification_reason,
                'tieBreakResolvedBy', r_elem ->> 'tie_break_note'
            )
            ORDER BY sp.rank ASC, sp.lottery_number ASC
        ),
        '[]'::jsonb
    ) INTO v_authoritative_snapshot
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
    LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
    LEFT JOIN LATERAL (
        SELECT elem
        FROM jsonb_array_elements(v_rankings_arr) AS elem
        WHERE (elem ->> 'participant_id')::uuid = sp.participant_id
        LIMIT 1
    ) r_match(r_elem) ON true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    INSERT INTO public.stage_result_snapshots (
        tenant_id,
        stage_id,
        branch_id,
        quota,
        rubric_version_id,
        tie_break_rule_used,
        finalized_by,
        rankings_snapshot
    )
    VALUES (
        v_stage.tenant_id,
        p_stage_id,
        v_stage.branch_id,
        CASE WHEN p_next_stage_id IS NOT NULL THEN v_stage.qualification_quota ELSE v_champion_count END,
        v_rubric_version_id,
        v_tie_break_rule_used,
        v_actor_id,
        v_authoritative_snapshot
    )
    ON CONFLICT (tenant_id, stage_id) DO NOTHING;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_FINALIZED',
        'Stage: ' || v_stage.name || ' (ID: ' || p_stage_id::text || ')',
        CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Pengesahan resmi babak ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' peserta diloloskan ke ' || COALESCE(v_next_stage.name, 'Babak Lanjutan')
            ELSE
                'Pengesahan resmi hasil kejuaraan babak final ' || v_stage.name || ' dengan ' || LEAST(v_participation_count, v_champion_count)::text || ' juara ditetapkan.'
        END,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Babak berhasil disahkan secara resmi dan peserta lolos telah dipindahkan.',
        'qualified_count', v_qualified_count,
        'champion_count', CASE WHEN p_next_stage_id IS NULL THEN LEAST(v_participation_count, v_champion_count) ELSE 0 END,
        'next_stage_id', p_next_stage_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.draw_lottery_server(
    p_tenant_id UUID,
    p_stage_id UUID,
    p_branch_id UUID DEFAULT NULL,
    p_level_id UUID DEFAULT NULL,
    p_questions_per_participant INT DEFAULT 1,
    p_draw_mode VARCHAR DEFAULT 'both',
    p_notes TEXT DEFAULT NULL,
    p_participant_ids UUID[] DEFAULT NULL,
    p_question_pool_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_profile RECORD;
    v_actor_name VARCHAR(150);
    v_stage public.stages%ROWTYPE;
    v_branch_name VARCHAR(150);
    v_level_name VARCHAR(150);
    v_seed_hex TEXT;
    v_seed_sha256 TEXT;
    v_draw_version INT;
    v_draw_log_id UUID := gen_random_uuid();
    v_now TIMESTAMPTZ := now();
    v_unverified RECORD;
    v_part RECORD;
    v_sp public.stage_participations%ROWTYPE;
    v_idx INT := 0;
    v_new_lottery_no VARCHAR(30);
    v_used_q_ids UUID[] := ARRAY[]::uuid[];
    v_picked_q_ids UUID[];
    v_picked_q_codes TEXT[];
    v_first_q public.questions%ROWTYPE;
    v_q_id UUID;
    v_all_p_ids TEXT[] := ARRAY[]::text[];
    v_all_q_ids TEXT[] := ARRAY[]::text[];
    v_draw_results JSONB := '[]'::jsonb;
    v_target_count INT := 0;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Tidak terautentikasi: Sesi pengguna tidak ditemukan.';
    END IF;

    IF NOT (public.is_tenant_admin(p_tenant_id) OR public.is_superadmin()) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator Tenant atau Superadmin yang berwenang menjalankan undian server.';
    END IF;

    IF p_draw_mode NOT IN ('lottery_number', 'maqra', 'both') THEN
        RAISE EXCEPTION 'Mode undian "%" tidak valid. Gunakan lottery_number, maqra, atau both.', p_draw_mode;
    END IF;

    IF COALESCE(p_questions_per_participant, 1) < 1 THEN
        RAISE EXCEPTION 'Jumlah maqra per peserta minimal 1.';
    END IF;

    -- S5: kunci baris babak agar dua undian bersamaan tidak saling menimpa
    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan pada tenant ini.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'STAGE_ALREADY_FINALIZED: Pengundian ditolak karena Babak "%" telah difinalisasi secara resmi.', v_stage.name;
    END IF;

    -- Blokir pengundian ulang apabila sudah ada lembar penilaian pada babak ini
    IF EXISTS (
        SELECT 1
        FROM public.judge_assessments ja
        JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = p_tenant_id
    ) THEN
        RAISE EXCEPTION 'STAGE_ASSESSMENTS_ALREADY_STARTED: Pengundian ditolak karena penilaian dewan hakim sudah dimulai pada babak "%".', v_stage.name;
    END IF;

    SELECT name, role INTO v_actor_profile FROM public.profiles WHERE id = v_actor_id;
    v_actor_name := COALESCE(NULLIF(TRIM(v_actor_profile.name), ''), 'Administrator MTQ');

    IF p_branch_id IS NOT NULL THEN
        SELECT name INTO v_branch_name FROM public.branches WHERE id = p_branch_id AND tenant_id = p_tenant_id;
    ELSIF v_stage.branch_id IS NOT NULL THEN
        SELECT name INTO v_branch_name FROM public.branches WHERE id = v_stage.branch_id AND tenant_id = p_tenant_id;
    END IF;

    IF p_level_id IS NOT NULL THEN
        SELECT name INTO v_level_name FROM public.levels WHERE id = p_level_id AND tenant_id = p_tenant_id;
    END IF;

    -- Periksa apakah ada peserta dalam cakupan undian yang belum berstatus 'Diverifikasi'
    SELECT p.id, p.name, p.verification_status
    INTO v_unverified
    FROM public.participants p
    LEFT JOIN public.stage_participations sp
      ON sp.participant_id = p.id
     AND sp.stage_id = p_stage_id
     AND sp.tenant_id = p_tenant_id
    WHERE p.tenant_id = p_tenant_id
      AND (
          (p_participant_ids IS NOT NULL AND array_length(p_participant_ids, 1) > 0 AND p.id = ANY(p_participant_ids))
          OR (
              (p_participant_ids IS NULL OR array_length(p_participant_ids, 1) IS NULL)
              AND (sp.id IS NOT NULL OR p.stage_id = p_stage_id OR (p.stage_id IS NULL AND v_stage.stage_order = 1))
              AND (COALESCE(p_branch_id, v_stage.branch_id) IS NULL OR p.branch_id = COALESCE(p_branch_id, v_stage.branch_id))
              AND (p_level_id IS NULL OR p.level_id = p_level_id)
          )
      )
      -- T4: hanya peserta yang masih menunggu verifikasi yang memblokir; peserta Ditolak dikeluarkan dari undian
      AND COALESCE(p.verification_status, 'Diajukan') = 'Diajukan'
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'PARTICIPANT_NOT_VERIFIED: Peserta "%" belum diverifikasi berkasnya (status: %). Selesaikan verifikasi (Diverifikasi/Ditolak) sebelum undian; peserta Ditolak otomatis tidak diundi.', v_unverified.name, v_unverified.verification_status;
    END IF;

    -- Benih acak kriptografis di server. gen_random_bytes (pgcrypto) bila tersedia;
    -- jika tidak, gen_random_uuid() bawaan PostgreSQL 13+ (juga CSPRNG). Tidak ada fallback deterministik.
    BEGIN
        EXECUTE 'SELECT encode(gen_random_bytes(16), ''hex'')' INTO v_seed_hex;
    EXCEPTION WHEN undefined_function THEN
        v_seed_hex := replace(gen_random_uuid()::text, '-', '');
    END;
    IF v_seed_hex IS NULL OR length(v_seed_hex) < 32 THEN
        RAISE EXCEPTION 'LOTTERY_SEED_UNAVAILABLE: Benih acak server tidak dapat dibangkitkan.';
    END IF;

    -- SHA-256 asli (fungsi bawaan PostgreSQL 11+), dicatat agar benih dapat diverifikasi publik
    v_seed_sha256 := encode(sha256(convert_to(v_seed_hex, 'UTF8')), 'hex');

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- Acak urutan peserta secara deterministik dari benih (dapat direproduksi via verify_lottery_draw)
    FOR v_part IN
        SELECT p.*
        FROM public.participants p
        LEFT JOIN public.stage_participations sp
          ON sp.participant_id = p.id
         AND sp.stage_id = p_stage_id
         AND sp.tenant_id = p_tenant_id
        WHERE p.tenant_id = p_tenant_id
          AND COALESCE(p.verification_status, 'Diajukan') = 'Diverifikasi'
          AND (
              (p_participant_ids IS NOT NULL AND array_length(p_participant_ids, 1) > 0 AND p.id = ANY(p_participant_ids))
              OR (
                  (p_participant_ids IS NULL OR array_length(p_participant_ids, 1) IS NULL)
                  AND (sp.id IS NOT NULL OR p.stage_id = p_stage_id OR (p.stage_id IS NULL AND v_stage.stage_order = 1))
                  AND (COALESCE(p_branch_id, v_stage.branch_id) IS NULL OR p.branch_id = COALESCE(p_branch_id, v_stage.branch_id))
                  AND (p_level_id IS NULL OR p.level_id = p_level_id)
              )
          )
        ORDER BY public.lottery_sort_key(v_seed_hex, p.id::text, ''), p.id
    LOOP
        v_idx := v_idx + 1;
        v_target_count := v_target_count + 1;
        v_all_p_ids := array_append(v_all_p_ids, v_part.id::text);

        SELECT * INTO v_sp
        FROM public.stage_participations
        WHERE stage_id = p_stage_id
          AND participant_id = v_part.id
          AND tenant_id = p_tenant_id
        LIMIT 1;

        IF NOT FOUND THEN
            INSERT INTO public.stage_participations (
                id, tenant_id, stage_id, participant_id, lottery_number, status, created_at, updated_at
            ) VALUES (
                gen_random_uuid(), p_tenant_id, p_stage_id, v_part.id,
                v_part.lottery_number, 'Belum Dimulai', v_now, v_now
            ) RETURNING * INTO v_sp;
        END IF;

        IF p_draw_mode IN ('lottery_number', 'both') THEN
            v_new_lottery_no := LPAD(v_idx::text, 2, '0');
            UPDATE public.stage_participations
            SET lottery_number = v_new_lottery_no,
                updated_at = v_now
            WHERE id = v_sp.id;

            UPDATE public.participants
            SET stage_id = COALESCE(stage_id, p_stage_id),
                updated_at = v_now
            WHERE id = v_part.id
              AND tenant_id = p_tenant_id;
        ELSE
            v_new_lottery_no := COALESCE(v_sp.lottery_number, v_part.lottery_number, LPAD(v_idx::text, 2, '0'));
        END IF;

        v_picked_q_ids := ARRAY[]::uuid[];
        v_picked_q_codes := ARRAY[]::text[];

        IF p_draw_mode IN ('maqra', 'both') THEN
            -- Pilih p_questions_per_participant soal aktif yang sesuai 3D (cabang + jenjang + babak),
            -- prioritaskan soal yang belum terpakai pada batch ini (sampling without replacement sebelum daur ulang)
            SELECT
                ARRAY_AGG(sub.id ORDER BY sub.ord),
                ARRAY_AGG((sub.code || ' - ' || sub.title) ORDER BY sub.ord)
            INTO v_picked_q_ids, v_picked_q_codes
            FROM (
                SELECT
                    q.id,
                    q.code,
                    q.title,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            CASE WHEN q.id = ANY(v_used_q_ids) THEN 1 ELSE 0 END ASC,
                            public.lottery_sort_key(v_seed_hex, v_part.id::text, q.id::text) ASC,
                            q.id ASC
                    ) AS ord
                FROM public.questions q
                WHERE q.tenant_id = p_tenant_id
                  AND q.status = 'Aktif'
                  AND (q.stage_id IS NULL OR q.stage_id = p_stage_id)
                  AND (COALESCE(p_branch_id, v_stage.branch_id, v_part.branch_id) IS NULL OR q.branch_id IS NULL OR q.branch_id = COALESCE(p_branch_id, v_stage.branch_id, v_part.branch_id))
                  AND (COALESCE(p_level_id, v_part.level_id) IS NULL OR q.level_id IS NULL OR q.level_id = COALESCE(p_level_id, v_part.level_id))
                  AND (p_question_pool_ids IS NULL OR array_length(p_question_pool_ids, 1) IS NULL OR q.id = ANY(p_question_pool_ids))
                LIMIT p_questions_per_participant
            ) sub;

            IF v_picked_q_ids IS NULL OR COALESCE(array_length(v_picked_q_ids, 1), 0) < p_questions_per_participant THEN
                RAISE EXCEPTION 'INSUFFICIENT_QUESTION_POOL: Jumlah soal aktif yang sesuai cabang/jenjang/babak tidak mencukupi untuk peserta "%" (butuh %, tersedia %).',
                    v_part.name, p_questions_per_participant, COALESCE(array_length(v_picked_q_ids, 1), 0);
            END IF;

            DELETE FROM public.assigned_maqras
            WHERE stage_participation_id = v_sp.id
              AND tenant_id = p_tenant_id;

            FOREACH v_q_id IN ARRAY v_picked_q_ids
            LOOP
                INSERT INTO public.assigned_maqras (
                    id, tenant_id, stage_participation_id, question_id, assigned_at, assigned_by, method, notes
                ) VALUES (
                    gen_random_uuid(),
                    p_tenant_id,
                    v_sp.id,
                    v_q_id,
                    v_now,
                    v_actor_id,
                    'undian',
                    COALESCE(p_notes, 'Undian Server Terverifikasi (SHA-256: ' || LEFT(v_seed_sha256, 12) || ')')
                );
                v_used_q_ids := array_append(v_used_q_ids, v_q_id);
                IF NOT (v_q_id::text = ANY(v_all_q_ids)) THEN
                    v_all_q_ids := array_append(v_all_q_ids, v_q_id::text);
                END IF;
            END LOOP;

            SELECT * INTO v_first_q FROM public.questions WHERE id = v_picked_q_ids[1];

            UPDATE public.stage_participations
            SET status = 'Belum Dimulai',
                updated_at = v_now
            WHERE id = v_sp.id;

            UPDATE public.participants
            SET stage_id = COALESCE(stage_id, p_stage_id),
                updated_at = v_now
            WHERE id = v_part.id
              AND tenant_id = p_tenant_id;
        ELSE
            -- Jika hanya mengundi nomor tampil, pertahankan daftar maqra yang sudah ada untuk catatan log
            SELECT
                COALESCE(ARRAY_AGG(q.id), ARRAY[]::uuid[]),
                COALESCE(ARRAY_AGG(q.code || ' - ' || q.title), ARRAY[]::text[])
            INTO v_picked_q_ids, v_picked_q_codes
            FROM public.assigned_maqras am
            JOIN public.questions q ON q.id = am.question_id
            WHERE am.stage_participation_id = v_sp.id;
        END IF;

        v_draw_results := v_draw_results || jsonb_build_array(
            jsonb_build_object(
                'participantId', v_part.id,
                'participantCode', v_part.participant_code,
                'participantName', v_part.name,
                'lotteryNumber', v_new_lottery_no,
                'questionIds', to_jsonb(v_picked_q_ids),
                'assignedQuestionIds', to_jsonb(v_picked_q_ids),
                'questionTitles', to_jsonb(v_picked_q_codes),
                'assignedQuestionCodes', to_jsonb(v_picked_q_codes)
            )
        );
    END LOOP;

    IF v_target_count = 0 THEN
        RAISE EXCEPTION 'NO_ELIGIBLE_PARTICIPANTS: Tidak ada peserta berstatus Diverifikasi yang ditemukan untuk cakupan undian ini.';
    END IF;

    SELECT COALESCE(MAX(draw_version), 0) + 1 INTO v_draw_version
    FROM public.lottery_draw_logs
    WHERE tenant_id = p_tenant_id AND stage_id = p_stage_id;

    INSERT INTO public.lottery_draw_logs (
        id, tenant_id, stage_id, stage_name, branch_id, branch_name, level_id, level_name,
        actor_id, actor_name, questions_per_participant, participant_ids, question_pool_ids,
        draw_results, draw_version, notes, seed_hex, seed_sha256, draw_mode, created_at
    ) VALUES (
        v_draw_log_id, p_tenant_id, p_stage_id, v_stage.name,
        COALESCE(p_branch_id, v_stage.branch_id), COALESCE(v_branch_name, 'Semua Cabang'),
        p_level_id, COALESCE(v_level_name, 'Semua Jenjang'),
        v_actor_id, v_actor_name, p_questions_per_participant,
        v_all_p_ids, v_all_q_ids,
        v_draw_results, v_draw_version,
        COALESCE(p_notes, 'Undian Server (' || p_draw_mode || ') SHA-256: ' || LEFT(v_seed_sha256, 16)),
        v_seed_hex, v_seed_sha256, p_draw_mode, v_now
    );

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    INSERT INTO public.audit_logs (
        tenant_id, actor_id, actor_name, action, target, summary, outcome, created_at
    ) VALUES (
        p_tenant_id, v_actor_id, v_actor_name,
        'LOTTERY_DRAW_COMMITTED',
        v_stage.name || ' - ' || COALESCE(v_branch_name, 'Semua Cabang'),
        'Undian Server (' || p_draw_mode || ') versi #' || v_draw_version || ': ' || v_target_count || ' peserta (SHA-256: ' || LEFT(v_seed_sha256, 12) || ').',
        'Success', v_now
    );

    RETURN jsonb_build_object(
        'success', true,
        'draw_log_id', v_draw_log_id,
        'draw_version', v_draw_version,
        'draw_mode', p_draw_mode,
        'seed_hex', v_seed_hex,
        'seed_sha256', v_seed_sha256,
        'participants_count', v_target_count,
        'results', v_draw_results
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_assessment_score_sql(
    p_tenant_id UUID,
    p_rubric_version_id UUID,
    p_error_counts JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rubric RECORD;
    v_field RECORD;
    v_cat RECORD;
    v_cat_key TEXT;
    v_count_val TEXT;
    v_count NUMERIC;
    v_target_field_name TEXT;
    v_field_max_deduction NUMERIC;
    v_deduction NUMERIC;
    v_rule_deduction_points NUMERIC;
    v_rule_max_deduction NUMERIC;
    v_crit_id UUID;
    v_crit_max_deduction NUMERIC;
    v_unit_deduction NUMERIC;
    v_raw_deduction NUMERIC;
    v_crit_deductions JSONB := '{}'::jsonb;
    v_field_deductions JSONB := '{}'::jsonb;
    v_field_scores JSONB := '{}'::jsonb;
    v_deductions JSONB := '{}'::jsonb;
    v_total_deductions NUMERIC := 0.00;
    v_final_score NUMERIC := 0.00;
    v_cur_crit_ded NUMERIC;
    v_allowed_crit NUMERIC;
    v_field_score NUMERIC;
BEGIN
    SELECT * INTO v_rubric FROM public.rubric_versions WHERE id = p_rubric_version_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Rubrik penilaian tidak ditemukan di database.';
    END IF;

    FOR v_field IN
        SELECT * FROM public.rubric_fields
        WHERE rubric_version_id = p_rubric_version_id
          AND status = 'Aktif'
        ORDER BY field_order ASC
    LOOP
        v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_field.name], '0'::jsonb);
        v_field_scores := jsonb_set(v_field_scores, ARRAY[v_field.name], to_jsonb(v_field.max_score));
    END LOOP;

    IF p_error_counts IS NOT NULL AND jsonb_typeof(p_error_counts) = 'object' THEN
        FOR v_cat_key, v_count_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_error_counts)
        LOOP
            IF v_count_val IS NULL OR TRIM(v_count_val) = '' THEN
                CONTINUE;
            END IF;

            IF NOT (v_count_val ~ '^[0-9]+$') THEN
                RAISE EXCEPTION 'Jumlah kejadian kesalahan kategori % wajib berupa bilangan bulat non-negatif.', v_cat_key;
            END IF;

            v_count := v_count_val::numeric;
            IF v_count <= 0 THEN
                CONTINUE;
            END IF;

            SELECT * INTO v_cat
            FROM public.error_categories
            WHERE tenant_id = p_tenant_id
              AND (id::text = v_cat_key OR code = v_cat_key)
              AND status = 'Aktif'
            LIMIT 1;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Kategori kesalahan % tidak ditemukan atau tidak berstatus aktif pada tenant ini.', v_cat_key;
            END IF;

            v_target_field_name := NULL;
            IF v_cat.rubric_field_id IS NOT NULL THEN
                SELECT name INTO v_target_field_name
                FROM public.rubric_fields
                WHERE id = v_cat.rubric_field_id
                  AND rubric_version_id = p_rubric_version_id
                  AND status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL AND v_cat.criterion_id IS NOT NULL THEN
                SELECT rf.name INTO v_target_field_name
                FROM public.rubric_criteria rc
                JOIN public.rubric_fields rf ON rf.id = rc.rubric_field_id
                WHERE rc.id = v_cat.criterion_id
                  AND rf.rubric_version_id = p_rubric_version_id
                  AND rf.status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL AND v_cat.deduction_rule_id IS NOT NULL THEN
                SELECT rf.name INTO v_target_field_name
                FROM public.deduction_rules dr
                JOIN public.rubric_criteria rc ON rc.id = dr.criterion_id
                JOIN public.rubric_fields rf ON rf.id = rc.rubric_field_id
                WHERE dr.id = v_cat.deduction_rule_id
                  AND rf.rubric_version_id = p_rubric_version_id
                  AND rf.status = 'Aktif';
            END IF;

            IF v_target_field_name IS NULL THEN
                SELECT name INTO v_target_field_name
                FROM public.rubric_fields
                WHERE rubric_version_id = p_rubric_version_id
                  AND status = 'Aktif'
                  AND (
                      LOWER(name) = LOWER(v_cat.name)
                      OR LOWER(code) = LOWER(v_cat.code)
                      OR (v_cat.scope IS NOT NULL AND LOWER(name) = LOWER(v_cat.scope))
                  )
                LIMIT 1;
            END IF;

            -- J6: tidak ada lagi tebakan bidang berdasarkan kemiripan nama (ILIKE); kategori wajib dipetakan eksplisit

            IF v_target_field_name IS NULL THEN
                RAISE EXCEPTION 'Kategori kesalahan "%" belum terpetakan ke bidang rubrik aktif pada rubrik "%". Dilarang fallback ke bidang lain.', v_cat.name, v_rubric.name;
            END IF;

            v_unit_deduction := v_cat.default_deduction;
            v_raw_deduction := ROUND(v_count * v_unit_deduction, 2);

            IF v_cat.deduction_rule_id IS NOT NULL THEN
                SELECT dr.deduction_points, dr.max_deduction
                INTO v_rule_deduction_points, v_rule_max_deduction
                FROM public.deduction_rules dr
                WHERE dr.id = v_cat.deduction_rule_id;

                IF FOUND THEN
                    IF v_rule_deduction_points IS NOT NULL THEN
                        v_unit_deduction := v_rule_deduction_points;
                        v_raw_deduction := ROUND(v_count * v_unit_deduction, 2);
                    END IF;
                    IF v_rule_max_deduction IS NOT NULL AND v_rule_max_deduction >= 0 THEN
                        v_raw_deduction := LEAST(v_raw_deduction, v_rule_max_deduction);
                    END IF;
                END IF;
            END IF;

            IF v_cat.max_deduction IS NOT NULL AND v_cat.max_deduction >= 0 THEN
                v_raw_deduction := LEAST(v_raw_deduction, v_cat.max_deduction);
            END IF;

            IF v_cat.criterion_id IS NOT NULL THEN
                SELECT rc.id, rc.max_deduction
                INTO v_crit_id, v_crit_max_deduction
                FROM public.rubric_criteria rc
                WHERE rc.id = v_cat.criterion_id;

                IF FOUND AND v_crit_max_deduction IS NOT NULL AND v_crit_max_deduction >= 0 THEN
                    v_cur_crit_ded := COALESCE((v_crit_deductions ->> v_crit_id::text)::numeric, 0.00);
                    v_allowed_crit := GREATEST(0.00, v_crit_max_deduction - v_cur_crit_ded);
                    v_raw_deduction := LEAST(v_raw_deduction, v_allowed_crit);
                    v_crit_deductions := jsonb_set(
                        v_crit_deductions,
                        ARRAY[v_crit_id::text],
                        to_jsonb(ROUND(v_cur_crit_ded + v_raw_deduction, 2))
                    );
                END IF;
            END IF;

            v_deductions := jsonb_set(v_deductions, ARRAY[v_cat_key], to_jsonb(v_raw_deduction));

            v_deduction := COALESCE((v_field_deductions ->> v_target_field_name)::numeric, 0.00) + v_raw_deduction;
            v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_target_field_name], to_jsonb(ROUND(v_deduction, 2)));
        END LOOP;
    END IF;

    v_total_deductions := 0.00;
    v_final_score := 0.00;

    FOR v_field IN
        SELECT * FROM public.rubric_fields
        WHERE rubric_version_id = p_rubric_version_id
          AND status = 'Aktif'
        ORDER BY field_order ASC
    LOOP
        v_deduction := COALESCE((v_field_deductions ->> v_field.name)::numeric, 0.00);
        v_field_max_deduction := COALESCE(v_field.max_deduction, (v_field.max_score - v_field.min_score));
        v_deduction := LEAST(v_deduction, v_field_max_deduction);
        v_deduction := ROUND(v_deduction, 2);

        v_field_score := GREATEST(v_field.min_score, LEAST(v_field.max_score, v_field.max_score - v_deduction));
        v_field_score := ROUND(v_field_score, 2);

        v_field_scores := jsonb_set(v_field_scores, ARRAY[v_field.name], to_jsonb(v_field_score));
        v_field_deductions := jsonb_set(v_field_deductions, ARRAY[v_field.name], to_jsonb(v_deduction));

        v_total_deductions := v_total_deductions + v_deduction;
        v_final_score := v_final_score + ROUND(v_field_score * COALESCE(v_field.weight, 1), 2);
    END LOOP;

    v_total_deductions := ROUND(v_total_deductions, 2);
    -- S7: nilai akhir tidak boleh melebihi nilai maksimal rubrik (paritas dengan scoringEngine klien)
    v_final_score := ROUND(GREATEST(0, LEAST(COALESCE(v_rubric.starting_score, 100.00), v_final_score)), 2);

    RETURN jsonb_build_object(
        'final_score', v_final_score,
        'total_deductions', v_total_deductions,
        'field_scores', v_field_scores,
        'field_deductions', v_field_deductions,
        'deductions', v_deductions
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_stage_rankings(p_stage_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_rule RECORD;
    v_has_rule BOOLEAN := false;
    v_active_rules_count INT := 0;
    v_tie_break_fields TEXT[];
    v_rubric_version_id UUID := NULL;
    v_has_custom_weights BOOLEAN := false;
    v_required_judge_count INT := 0;
    v_rankings JSONB := '[]'::jsonb;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    -- T8: peringkat sementara hanya untuk admin/superadmin (menjaga independensi dewan hakim sebelum pleno)
    IF NOT (public.is_superadmin() OR public.is_tenant_admin(v_stage.tenant_id)) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Peringkat sementara hanya dapat dilihat Administrator penyelenggara.';
    END IF;

    SELECT COUNT(*) INTO v_active_rules_count
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (
          (v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id)
          OR (v_stage.branch_id IS NULL AND crc.branch_id IS NULL)
      );

    IF v_active_rules_count > 1 THEN
        RAISE EXCEPTION 'Konflik konfigurasi aturan kompetisi: Ditemukan % aturan berstatus Aktif untuk cabang pada babak ini.', v_active_rules_count;
    END IF;

    SELECT * INTO v_rule
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id OR crc.branch_id IS NULL)
    ORDER BY
        CASE WHEN v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC,
        crc.updated_at DESC,
        crc.created_at DESC
    LIMIT 1;

    v_has_rule := FOUND;

    IF v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN
        SELECT COALESCE(
            ARRAY(
                SELECT TRIM(elem)
                FROM unnest(v_rule.tie_break_order) WITH ORDINALITY AS t(elem, ord)
                WHERE LOWER(TRIM(elem)) <> 'total' AND TRIM(elem) <> ''
                ORDER BY ord ASC
            ),
            ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara']
        ) INTO v_tie_break_fields;
        v_rubric_version_id := v_rule.rubric_version_id;
    ELSE
        v_tie_break_fields := ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara'];
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT jass.rubric_version_id INTO v_rubric_version_id
        FROM public.stage_participations sp
        JOIN public.judge_assessments jass ON jass.stage_participation_id = sp.id
        WHERE sp.stage_id = p_stage_id AND sp.tenant_id = v_stage.tenant_id
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT rv.id INTO v_rubric_version_id
        FROM public.rubric_versions rv
        WHERE rv.tenant_id = v_stage.tenant_id AND rv.status = 'Aktif'
        ORDER BY CASE WHEN v_stage.branch_id IS NOT NULL AND rv.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.rubric_fields rf
            WHERE rf.rubric_version_id = v_rubric_version_id
              AND rf.status = 'Aktif'
              AND COALESCE(rf.weight, 1) <> 1
        ) INTO v_has_custom_weights;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    WITH active_judges AS (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND ja.status = 'Aktif'
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
    ),
    valid_assessments AS (
        SELECT jass.*
        FROM public.judge_assessments jass
        JOIN active_judges aj ON aj.judge_profile_id = jass.judge_profile_id
        -- K2: hanya lembar yang memakai maqra milik peserta itu sendiri
        JOIN public.assigned_maqras am_own
          ON am_own.id = jass.assigned_maqra_id
         AND am_own.stage_participation_id = jass.stage_participation_id
        WHERE jass.tenant_id = v_stage.tenant_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    ),
    participant_agg AS (
        SELECT
            sp.id AS stage_participation_id,
            sp.participant_id,
            p.name AS participant_name,
            sp.lottery_number,
            COALESCE(k.name, '-') AS kafilah_name,
            COALESCE(v_stage.branch_id, p.branch_id) AS branch_id,
            COALESCE(b.name, 'Semua Cabang') AS branch_name,
            (
                SELECT COUNT(*) FROM public.assigned_maqras am
                WHERE am.stage_participation_id = sp.id
            )::int AS maqra_count,
            (
                SELECT COUNT(*)
                FROM public.assigned_maqras am
                JOIN valid_assessments va
                  ON va.stage_participation_id = sp.id
                 AND va.assigned_maqra_id = am.id
                WHERE am.stage_participation_id = sp.id
            )::int AS finalized_units_count,
            (
                SELECT COUNT(DISTINCT va.judge_profile_id)
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            )::int AS finalized_judge_count,
            (
                SELECT CASE
                    WHEN COUNT(va.id) = 0 THEN NULL
                    WHEN v_has_custom_weights AND v_rubric_version_id IS NOT NULL THEN
                        COALESCE(
                            (
                                SELECT ROUND(LEAST(
                                    COALESCE((SELECT rv.starting_score FROM public.rubric_versions rv WHERE rv.id = v_rubric_version_id), 100.00),
                                    SUM(field_avg * COALESCE(rf.weight, 1))
                                ), 2)
                                FROM public.rubric_fields rf
                                CROSS JOIN LATERAL (
                                    SELECT AVG(public.get_field_score(va2.field_scores, rf.name)) AS field_avg
                                    FROM valid_assessments va2
                                    WHERE va2.stage_participation_id = sp.id
                                ) fa
                                WHERE rf.rubric_version_id = v_rubric_version_id
                                  AND rf.status = 'Aktif'
                                  AND fa.field_avg IS NOT NULL
                            ),
                            ROUND(AVG(va.final_score)::numeric, 2)
                        )
                    ELSE
                        ROUND(AVG(va.final_score)::numeric, 2)
                END
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            ) AS computed_score,
            (
                SELECT COALESCE(
                    jsonb_object_agg(fname, fval) FILTER (WHERE fval IS NOT NULL),
                    '{}'::jsonb
                )
                FROM (
                    SELECT DISTINCT fname
                    FROM (
                        SELECT rf.name AS fname
                        FROM public.rubric_fields rf
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                        UNION
                        SELECT unnest(v_tie_break_fields) AS fname
                    ) fn
                    WHERE fname IS NOT NULL AND TRIM(fname) <> ''
                ) all_fields
                CROSS JOIN LATERAL (
                    SELECT ROUND(AVG(public.get_field_score(va.field_scores, all_fields.fname)), 2) AS fval
                    FROM valid_assessments va
                    WHERE va.stage_participation_id = sp.id
                ) calc
            ) AS field_scores
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
    ),
    participant_vectors AS (
        SELECT
            pa.*,
            (
                pa.maqra_count >= 1
                AND v_required_judge_count >= 1
                AND pa.finalized_units_count = (pa.maqra_count * v_required_judge_count)
            ) AS is_complete,
            CASE
                WHEN pa.computed_score IS NULL THEN NULL::numeric[]
                ELSE ARRAY[pa.computed_score] || COALESCE(
                    ARRAY(
                        SELECT (
                            SELECT ROUND(AVG(public.get_field_score(va.field_scores, crit_name)), 2)
                            FROM valid_assessments va
                            WHERE va.stage_participation_id = pa.stage_participation_id
                        )
                        FROM unnest(v_tie_break_fields) WITH ORDINALITY AS t(crit_name, ord)
                        ORDER BY ord ASC
                    ),
                    ARRAY[]::numeric[]
                )
            END AS tie_vector
        FROM participant_agg pa
    ),
    ranked_participants AS (
        SELECT
            pv.*,
            CASE
                WHEN pv.computed_score IS NULL THEN NULL::int
                ELSE (
                    1 + (
                        SELECT COUNT(*)
                        FROM participant_vectors other
                        WHERE other.computed_score IS NOT NULL
                          AND other.participant_id <> pv.participant_id
                          AND public.compare_tie_vectors(other.tie_vector, pv.tie_vector) < 0
                    )
                )::int
            END AS true_rank,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND public.compare_tie_vectors(pv.tie_vector, other.tie_vector) = 0
                )
            END AS is_tied,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND other.computed_score = pv.computed_score
                )
            END AS has_same_total_score
        FROM participant_vectors pv
    ),
    ordered_participants AS (
        SELECT
            rp.*,
            ROW_NUMBER() OVER (
                ORDER BY
                    CASE WHEN rp.computed_score IS NULL THEN 1 ELSE 0 END ASC,
                    rp.true_rank ASC NULLS LAST,
                    rp.lottery_number ASC NULLS LAST,
                    rp.participant_id ASC
            )::int AS display_order
        FROM ranked_participants rp
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'stage_participation_id', op.stage_participation_id,
                'participant_id', op.participant_id,
                'participant_name', op.participant_name,
                'lottery_number', op.lottery_number,
                'kafilah_name', op.kafilah_name,
                'branch_id', op.branch_id,
                'branch_name', op.branch_name,
                'computed_score', op.computed_score,
                'final_score', op.computed_score,
                'field_scores', op.field_scores,
                'tie_vector', to_jsonb(op.tie_vector),
                'rank', op.true_rank,
                'display_order', op.display_order,
                'is_tied', op.is_tied,
                'has_same_total_score', op.has_same_total_score,
                'is_complete', op.is_complete,
                'finalized_judge_count', op.finalized_judge_count,
                'required_judge_count', v_required_judge_count,
                'tie_break_note', CASE
                    WHEN op.is_tied THEN 'Nilai seri identik pada seluruh kriteria bidang (Perlu Keputusan Sidang Pleno / Resolusi Seri)'
                    WHEN op.has_same_total_score THEN 'Diselesaikan melalui urutan tie-break resmi (' || array_to_string(v_tie_break_fields, ' > ') || ')'
                    ELSE NULL
                END
            )
            ORDER BY op.display_order ASC
        ),
        '[]'::jsonb
    ) INTO v_rankings
    FROM ordered_participants op;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'tenant_id', v_stage.tenant_id,
        'branch_id', v_stage.branch_id,
        'qualification_quota', v_stage.qualification_quota,
        'champion_count', COALESCE(v_stage.champion_count, 3),
        'rubric_version_id', v_rubric_version_id,
        'tie_break_order', CASE
            WHEN v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN to_jsonb(v_rule.tie_break_order)
            ELSE to_jsonb(ARRAY['total'] || v_tie_break_fields)
        END,
        'required_judge_count', v_required_judge_count,
        'all_finalized', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'can_finalize', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'rankings', v_rankings
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_judge(
    p_tenant_id UUID,
    p_stage_participation_id UUID,
    p_judge_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (
        auth.uid() IS NOT NULL
        AND (p_judge_id = auth.uid() OR is_tenant_admin(p_tenant_id))
        AND EXISTS (
            SELECT 1
            FROM stage_participations sp
            JOIN stages s ON s.id = sp.stage_id
            JOIN participants p ON p.id = sp.participant_id
            JOIN judge_assignments ja ON ja.stage_id = sp.stage_id
                 AND ja.tenant_id = sp.tenant_id
                 AND (ja.branch_id IS NULL OR ja.branch_id = p.branch_id OR ja.branch_id = s.branch_id)
            WHERE sp.id = p_stage_participation_id
              AND sp.tenant_id = p_tenant_id
              AND ja.judge_profile_id = p_judge_id
              AND ja.status = 'Aktif'
              -- S3: hakim wajib masih berstatus anggota aktif tenant (sama dengan syarat compute_stage_rankings)
              AND EXISTS (
                  SELECT 1 FROM tenant_memberships tm
                  WHERE tm.tenant_id = sp.tenant_id
                    AND tm.profile_id = p_judge_id
                    AND tm.status = 'Aktif'
              )
        )
    );
$$;


REVOKE EXECUTE ON FUNCTION public.resolve_stage_rubric_version(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_stage_rubric_version(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_participant_safe(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_participant_safe(UUID, UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_tenant_safe(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_tenant_safe(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.is_assigned_judge(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_assigned_judge(UUID, UUID, UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.calculate_assessment_score_sql(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_assessment_score_sql(UUID, UUID, JSONB) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.draw_lottery_server(UUID, UUID, UUID, UUID, INT, VARCHAR, TEXT, UUID[], UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.draw_lottery_server(UUID, UUID, UUID, UUID, INT, VARCHAR, TEXT, UUID[], UUID[]) TO authenticated;

-- =============================================================================
-- MIGRASI 20261118: PENGATURAN SITUS & SEO (site_settings) DAN FONDASI HEALTH
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.site_settings (
    id TEXT PRIMARY KEY DEFAULT 'global' CHECK (id = 'global'),
    site_name TEXT NOT NULL DEFAULT 'Manajemen MTQ',
    title_template TEXT NOT NULL DEFAULT '%s — Manajemen MTQ',
    default_title TEXT NOT NULL DEFAULT 'Manajemen MTQ — Musabaqah Digital' CHECK (char_length(default_title) <= 70),
    meta_description TEXT NOT NULL DEFAULT 'Platform manajemen MTQ multi-tenant dengan penilaian digital dewan hakim, mushaf kanvas, dan rekapitulasi nilai real-time.' CHECK (char_length(meta_description) <= 200),
    meta_keywords TEXT NOT NULL DEFAULT 'MTQ, STQ, LPTQ, Musabaqah Tilawatil Quran, E-Scoring MTQ',
    canonical_url TEXT NOT NULL DEFAULT 'https://mtq.id' CHECK (canonical_url ~ '^https://'),
    robots TEXT NOT NULL DEFAULT 'index,follow' CHECK (robots IN ('index,follow', 'noindex,nofollow')),
    favicon_url TEXT NOT NULL DEFAULT '/icon.svg',
    og_title TEXT NOT NULL DEFAULT 'Manajemen MTQ — Musabaqah Digital',
    og_description TEXT NOT NULL DEFAULT 'Platform manajemen MTQ multi-tenant dengan penilaian digital dewan hakim, mushaf kanvas, dan rekapitulasi nilai real-time.',
    og_image_url TEXT NOT NULL DEFAULT 'https://mtq.id/icons/icon-512x512.png' CHECK (og_image_url ~ '^https://'),
    og_image_alt TEXT NOT NULL DEFAULT 'Logo dan Antarmuka Manajemen MTQ Digital',
    og_type TEXT NOT NULL DEFAULT 'website',
    og_locale TEXT NOT NULL DEFAULT 'id_ID',
    twitter_card TEXT NOT NULL DEFAULT 'summary_large_image' CHECK (twitter_card IN ('summary_large_image', 'summary')),
    twitter_site TEXT NOT NULL DEFAULT '@lptq_id',
    theme_color TEXT NOT NULL DEFAULT '#065f46',
    google_site_verification TEXT NOT NULL DEFAULT '',
    manual_checks JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.site_settings (id)
VALUES ('global')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS site_settings_select_policy ON public.site_settings;
CREATE POLICY site_settings_select_policy ON public.site_settings
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS site_settings_insert_policy ON public.site_settings;
CREATE POLICY site_settings_insert_policy ON public.site_settings
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_superadmin());

DROP POLICY IF EXISTS site_settings_update_policy ON public.site_settings;
CREATE POLICY site_settings_update_policy ON public.site_settings
    FOR UPDATE
    TO authenticated
    USING (public.is_superadmin())
    WITH CHECK (public.is_superadmin());

DROP POLICY IF EXISTS site_settings_delete_policy ON public.site_settings;
CREATE POLICY site_settings_delete_policy ON public.site_settings
    FOR DELETE
    TO authenticated
    USING (public.is_superadmin());

GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.site_settings TO authenticated;

CREATE OR REPLACE FUNCTION public.touch_site_settings_metadata()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    IF auth.uid() IS NOT NULL THEN
        NEW.updated_by := auth.uid();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_site_settings_metadata ON public.site_settings;
CREATE TRIGGER trg_touch_site_settings_metadata
    BEFORE UPDATE ON public.site_settings
    FOR EACH ROW EXECUTE FUNCTION public.touch_site_settings_metadata();

CREATE OR REPLACE FUNCTION public.audit_site_settings_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor RECORD;
    v_target_tenant_id UUID;
    v_changed_cols TEXT[];
    v_changed_list TEXT;
BEGIN
    SELECT array_agg(n.key ORDER BY n.key)
    INTO v_changed_cols
    FROM jsonb_each(to_jsonb(NEW)) n
    LEFT JOIN jsonb_each(to_jsonb(OLD)) o ON o.key = n.key
    WHERE n.key NOT IN ('updated_at', 'updated_by')
      AND n.value IS DISTINCT FROM o.value;

    IF v_changed_cols IS NULL OR array_length(v_changed_cols, 1) IS NULL THEN
        v_changed_cols := ARRAY['updated_at'];
    END IF;
    v_changed_list := array_to_string(v_changed_cols, ', ');

    SELECT name, role INTO v_actor FROM public.profiles WHERE id = auth.uid();

    SELECT t.id INTO v_target_tenant_id
    FROM public.tenants t
    WHERE t.id <> '00000000-0000-0000-0000-000000000000'::uuid
      AND t.status = 'Aktif'
    ORDER BY t.created_at ASC
    LIMIT 1;

    IF v_target_tenant_id IS NULL THEN
        SELECT t.id INTO v_target_tenant_id
        FROM public.tenants t
        ORDER BY t.created_at ASC
        LIMIT 1;
    END IF;

    IF v_target_tenant_id IS NOT NULL THEN
        PERFORM set_config('mtq.rpc_audit_active', 'true', true);
        INSERT INTO public.audit_logs (
            tenant_id,
            actor_id,
            actor_name,
            action,
            target,
            summary,
            outcome,
            metadata
        ) VALUES (
            v_target_tenant_id,
            auth.uid(),
            COALESCE(v_actor.name, 'Superadmin') || ' (' || COALESCE(v_actor.role, 'superadmin') || ')',
            'SITE_SETTINGS_UPDATED',
            'Pengaturan Situs & SEO (' || NEW.id || ')',
            'Memperbarui pengaturan SEO & meta situs. Kolom berubah: ' || v_changed_list,
            'Success',
            jsonb_build_object('changed_columns', to_jsonb(v_changed_cols))
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_site_settings_change ON public.site_settings;
CREATE TRIGGER trg_audit_site_settings_change
    AFTER UPDATE ON public.site_settings
    FOR EACH ROW EXECUTE FUNCTION public.audit_site_settings_change();

-- =============================================================================
-- FASE 5: TABEL VERSI SKEMA & RPC get_platform_health()
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.app_schema_versions (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.app_schema_versions (version)
VALUES
    ('20261114'),
    ('20261115'),
    ('20261116'),
    ('20261117'),
    ('20261118')
ON CONFLICT (version) DO NOTHING;

ALTER TABLE public.app_schema_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_schema_versions_select_policy ON public.app_schema_versions;
CREATE POLICY app_schema_versions_select_policy ON public.app_schema_versions
    FOR SELECT
    TO authenticated
    USING (public.is_superadmin());

DROP POLICY IF EXISTS app_schema_versions_manage_policy ON public.app_schema_versions;
CREATE POLICY app_schema_versions_manage_policy ON public.app_schema_versions
    FOR ALL
    TO authenticated
    USING (public.is_superadmin())
    WITH CHECK (public.is_superadmin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_schema_versions TO authenticated;

CREATE OR REPLACE FUNCTION public.get_platform_health()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_latest_version TEXT;
    v_schema_detail JSONB;

    v_unmapped_count INT;
    v_unmapped_detail JSONB;

    v_borrowed_count INT;
    v_borrowed_detail JSONB;

    v_unverified_rubrics_count INT;
    v_unverified_rubrics_detail JSONB;

    v_orphan_tenants_count INT;
    v_orphan_tenants_detail JSONB;

    v_stages_no_judges_count INT;
    v_stages_no_judges_detail JSONB;

    v_pending_verif_count INT;
    v_pending_verif_detail JSONB;

    v_stalled_count INT;
    v_stalled_detail JSONB;

    v_site_missing_count INT;
    v_site_missing_detail JSONB;
BEGIN
    IF NOT public.is_superadmin() THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Superadmin yang dapat menjalankan pemeriksaan kesehatan platform.';
    END IF;

    -- 1. schema_version
    SELECT MAX(version) INTO v_latest_version FROM public.app_schema_versions;
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'version', v.version,
                'applied_at', v.applied_at
            )
            ORDER BY v.version DESC
        ),
        '[]'::jsonb
    ) INTO v_schema_detail
    FROM (
        SELECT version, applied_at
        FROM public.app_schema_versions
        ORDER BY version DESC
        LIMIT 20
    ) v;

    -- 2. unmapped_error_categories
    SELECT COUNT(*)::int INTO v_unmapped_count
    FROM public.error_categories ec
    WHERE ec.status = 'Aktif'
      AND ec.rubric_field_id IS NULL
      AND ec.criterion_id IS NULL
      AND ec.deduction_rule_id IS NULL;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', u.id,
                'code', u.code,
                'name', u.name,
                'tenant_id', u.tenant_id,
                'tenant_name', u.tenant_name
            )
        ),
        '[]'::jsonb
    ) INTO v_unmapped_detail
    FROM (
        SELECT ec.id, ec.code, ec.name, ec.tenant_id, t.name AS tenant_name
        FROM public.error_categories ec
        JOIN public.tenants t ON t.id = ec.tenant_id
        WHERE ec.status = 'Aktif'
          AND ec.rubric_field_id IS NULL
          AND ec.criterion_id IS NULL
          AND ec.deduction_rule_id IS NULL
        ORDER BY t.name ASC, ec.code ASC
        LIMIT 20
    ) u;

    -- 3. borrowed_maqra_sheets
    SELECT COUNT(*)::int INTO v_borrowed_count
    FROM public.judge_assessments ja
    JOIN public.assigned_maqras am ON am.id = ja.assigned_maqra_id
    WHERE am.stage_participation_id <> ja.stage_participation_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'assessment_id', b.id,
                'stage_participation_id', b.stage_participation_id,
                'maqra_stage_participation_id', b.maqra_sp_id,
                'tenant_id', b.tenant_id,
                'tenant_name', b.tenant_name
            )
        ),
        '[]'::jsonb
    ) INTO v_borrowed_detail
    FROM (
        SELECT
            ja.id,
            ja.stage_participation_id,
            am.stage_participation_id AS maqra_sp_id,
            ja.tenant_id,
            t.name AS tenant_name
        FROM public.judge_assessments ja
        JOIN public.assigned_maqras am ON am.id = ja.assigned_maqra_id
        JOIN public.tenants t ON t.id = ja.tenant_id
        WHERE am.stage_participation_id <> ja.stage_participation_id
        ORDER BY ja.created_at DESC
        LIMIT 20
    ) b;

    -- 4. rubrics_without_official_source
    WITH unverified_items AS (
        SELECT
            'rubrik'::text AS jenis,
            rv.code AS identifier,
            rv.name AS item_name,
            COALESCE(NULLIF(TRIM(rv.official_source), ''), 'Belum diisi') AS official_source,
            rv.tenant_id,
            t.name AS tenant_name
        FROM public.rubric_versions rv
        JOIN public.tenants t ON t.id = rv.tenant_id
        WHERE COALESCE(TRIM(rv.official_source), '') = ''
        UNION ALL
        SELECT
            'aturan'::text AS jenis,
            COALESCE(crc.branch_name, 'Cabang') AS identifier,
            'Aturan Kompetisi ' || COALESCE(crc.branch_name, '') AS item_name,
            COALESCE(NULLIF(TRIM(crc.official_source), ''), 'Belum terverifikasi resmi') AS official_source,
            crc.tenant_id,
            t.name AS tenant_name
        FROM public.competition_rule_configs crc
        JOIN public.tenants t ON t.id = crc.tenant_id
        WHERE COALESCE(TRIM(crc.official_source), '') = ''
           OR crc.is_verified_official = false
    )
    SELECT
        COUNT(*)::int,
        COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'jenis', ui.jenis,
                        'identifier', ui.identifier,
                        'name', ui.item_name,
                        'official_source', ui.official_source,
                        'tenant_id', ui.tenant_id,
                        'tenant_name', ui.tenant_name
                    )
                )
                FROM (SELECT * FROM unverified_items LIMIT 20) ui
            ),
            '[]'::jsonb
        )
    INTO v_unverified_rubrics_count, v_unverified_rubrics_detail
    FROM unverified_items;

    -- 5. tenants_without_active_admin
    SELECT COUNT(*)::int INTO v_orphan_tenants_count
    FROM public.tenants t
    WHERE t.status = 'Aktif'
      AND t.id <> '00000000-0000-0000-0000-000000000000'::uuid
      AND NOT EXISTS (
          SELECT 1 FROM public.tenant_memberships tm
          WHERE tm.tenant_id = t.id
            AND tm.role = 'admin'
            AND tm.status = 'Aktif'
      );

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'tenant_id', ot.id,
                'code', ot.code,
                'name', ot.name,
                'event_name', ot.event_name
            )
        ),
        '[]'::jsonb
    ) INTO v_orphan_tenants_detail
    FROM (
        SELECT t.id, t.code, t.name, t.event_name
        FROM public.tenants t
        WHERE t.status = 'Aktif'
          AND t.id <> '00000000-0000-0000-0000-000000000000'::uuid
          AND NOT EXISTS (
              SELECT 1 FROM public.tenant_memberships tm
              WHERE tm.tenant_id = t.id
                AND tm.role = 'admin'
                AND tm.status = 'Aktif'
          )
        ORDER BY t.created_at DESC
        LIMIT 20
    ) ot;

    -- 6. stages_without_judges
    SELECT COUNT(*)::int INTO v_stages_no_judges_count
    FROM public.stages s
    WHERE s.is_finalized = false
      AND EXISTS (
          SELECT 1 FROM public.stage_participations sp
          WHERE sp.stage_id = s.id
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.judge_assignments ja
          WHERE ja.stage_id = s.id
            AND ja.status = 'Aktif'
      );

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'stage_id', sj.id,
                'stage_name', sj.name,
                'tenant_id', sj.tenant_id,
                'tenant_name', sj.tenant_name
            )
        ),
        '[]'::jsonb
    ) INTO v_stages_no_judges_detail
    FROM (
        SELECT s.id, s.name, s.tenant_id, t.name AS tenant_name
        FROM public.stages s
        JOIN public.tenants t ON t.id = s.tenant_id
        WHERE s.is_finalized = false
          AND EXISTS (
              SELECT 1 FROM public.stage_participations sp
              WHERE sp.stage_id = s.id
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.judge_assignments ja
              WHERE ja.stage_id = s.id
                AND ja.status = 'Aktif'
          )
        ORDER BY t.name ASC, s.stage_order ASC
        LIMIT 20
    ) sj;

    -- 7. pending_verifications
    SELECT COUNT(*)::int INTO v_pending_verif_count
    FROM public.participants p
    WHERE p.verification_status = 'Diajukan';

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'tenant_id', pv.tenant_id,
                'tenant_name', pv.tenant_name,
                'pending_count', pv.pending_count
            )
        ),
        '[]'::jsonb
    ) INTO v_pending_verif_detail
    FROM (
        SELECT
            t.id AS tenant_id,
            t.name AS tenant_name,
            COUNT(p.id)::int AS pending_count
        FROM public.participants p
        JOIN public.tenants t ON t.id = p.tenant_id
        WHERE p.verification_status = 'Diajukan'
        GROUP BY t.id, t.name
        ORDER BY COUNT(p.id) DESC
        LIMIT 20
    ) pv;

    -- 8. stalled_assessments
    SELECT COUNT(*)::int INTO v_stalled_count
    FROM public.judge_assessments ja
    WHERE ja.status = 'in_progress'
      AND ja.updated_at < (now() - interval '24 hours');

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'assessment_id', sa.id,
                'judge_name', sa.judge_name,
                'updated_at', sa.updated_at,
                'tenant_id', sa.tenant_id,
                'tenant_name', sa.tenant_name
            )
        ),
        '[]'::jsonb
    ) INTO v_stalled_detail
    FROM (
        SELECT
            ja.id,
            COALESCE(pr.name, 'Dewan Hakim') AS judge_name,
            ja.updated_at,
            ja.tenant_id,
            t.name AS tenant_name
        FROM public.judge_assessments ja
        JOIN public.tenants t ON t.id = ja.tenant_id
        LEFT JOIN public.profiles pr ON pr.id = ja.judge_profile_id
        WHERE ja.status = 'in_progress'
          AND ja.updated_at < (now() - interval '24 hours')
        ORDER BY ja.updated_at ASC
        LIMIT 20
    ) sa;

    -- 9. site_settings_missing
    SELECT COUNT(*)::int INTO v_site_missing_count
    FROM (
        SELECT 1
        WHERE NOT EXISTS (SELECT 1 FROM public.site_settings WHERE id = 'global')
           OR EXISTS (
               SELECT 1 FROM public.site_settings
               WHERE id = 'global'
                 AND (
                     COALESCE(TRIM(site_name), '') = ''
                     OR COALESCE(TRIM(default_title), '') = ''
                     OR COALESCE(TRIM(og_image_url), '') = ''
                 )
           )
    ) sm;

    IF v_site_missing_count > 0 THEN
        v_site_missing_detail := jsonb_build_array(
            jsonb_build_object(
                'id', 'global',
                'issue', 'Baris site_settings belum lengkap atau og_image_url kosong'
            )
        );
    ELSE
        v_site_missing_detail := '[]'::jsonb;
    END IF;

    RETURN jsonb_build_array(
        jsonb_build_object(
            'key', 'schema_version',
            'label', 'Versi Migrasi Skema Database',
            'status', CASE WHEN COALESCE(v_latest_version, '') = '20261118' THEN 'ok' ELSE 'critical' END,
            'count', CASE WHEN COALESCE(v_latest_version, '') = '20261118' THEN 0 ELSE 1 END,
            'detail', v_schema_detail,
            'how_to_fix', 'Pastikan seluruh migrasi hingga 20261118_site_settings_and_health.sql telah dijalankan secara berurutan sesuai panduan di README.md.'
        ),
        jsonb_build_object(
            'key', 'unmapped_error_categories',
            'label', 'Kategori Kesalahan Aktif Tanpa Pemetaan Bidang Rubrik',
            'status', CASE WHEN v_unmapped_count > 0 THEN 'critical' ELSE 'ok' END,
            'count', v_unmapped_count,
            'detail', v_unmapped_detail,
            'how_to_fix', 'Buka menu Master Data & Rubrik pada penyelenggara terkait, lalu petakan setiap kategori kesalahan aktif ke bidang rubrik (rubric_field_id), kriteria, atau aturan potongan.'
        ),
        jsonb_build_object(
            'key', 'borrowed_maqra_sheets',
            'label', 'Lembar Penilaian dengan Maqra Milik Peserta Lain',
            'status', CASE WHEN v_borrowed_count > 0 THEN 'critical' ELSE 'ok' END,
            'count', v_borrowed_count,
            'detail', v_borrowed_detail,
            'how_to_fix', 'Periksa integritas lembar penilaian terkait dan pastikan assigned_maqra_id merujuk pada maqra milik stage_participation_id peserta yang sama.'
        ),
        jsonb_build_object(
            'key', 'rubrics_without_official_source',
            'label', 'Rubrik & Aturan Kompetisi Tanpa Rujukan Resmi',
            'status', CASE WHEN v_unverified_rubrics_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_unverified_rubrics_count,
            'detail', v_unverified_rubrics_detail,
            'how_to_fix', 'Buka Master Data & Rubrik, isi nomor SK/Juknis resmi LPTQ pada kolom official_source, dan tandai is_verified_official = true setelah diverifikasi.'
        ),
        jsonb_build_object(
            'key', 'tenants_without_active_admin',
            'label', 'Penyelenggara Aktif Tanpa Keanggotaan Admin Aktif',
            'status', CASE WHEN v_orphan_tenants_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_orphan_tenants_count,
            'detail', v_orphan_tenants_detail,
            'how_to_fix', 'Buka menu Manajemen Akun di Superadmin, lalu tambahkan atau aktifkan minimal satu akun Admin MTQ untuk penyelenggara tersebut.'
        ),
        jsonb_build_object(
            'key', 'stages_without_judges',
            'label', 'Babak Belum Disahkan Berpeserta Tanpa Penugasan Hakim Aktif',
            'status', CASE WHEN v_stages_no_judges_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_stages_no_judges_count,
            'detail', v_stages_no_judges_detail,
            'how_to_fix', 'Buka menu Manajemen Babak pada penyelenggara terkait dan tugaskan dewan hakim aktif pada babak yang memiliki peserta.'
        ),
        jsonb_build_object(
            'key', 'pending_verifications',
            'label', 'Peserta Berstatus Diajukan (Menunggu Verifikasi Berkas)',
            'status', CASE WHEN v_pending_verif_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_pending_verif_count,
            'detail', v_pending_verif_detail,
            'how_to_fix', 'Buka menu Grup & Peserta MTQ pada penyelenggara terkait untuk memverifikasi atau menolak berkas peserta sebelum undian dimulai.'
        ),
        jsonb_build_object(
            'key', 'stalled_assessments',
            'label', 'Lembar Penilaian In-Progress Lebih dari 24 Jam',
            'status', CASE WHEN v_stalled_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_stalled_count,
            'detail', v_stalled_detail,
            'how_to_fix', 'Buka menu Monitoring Penilaian Dewan Hakim untuk meninjau lembar penilaian yang tertahan lebih dari 24 jam.'
        ),
        jsonb_build_object(
            'key', 'site_settings_missing',
            'label', 'Kelengkapan Pengaturan SEO & Gambar Open Graph Situs',
            'status', CASE WHEN v_site_missing_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_site_missing_count,
            'detail', v_site_missing_detail,
            'how_to_fix', 'Buka menu Pengaturan di Superadmin dan pastikan Nama Situs, Judul Bawaan, serta URL Gambar Open Graph (https://) telah terisi.'
        )
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_platform_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_platform_health() TO authenticated;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261119 (salinan utuh dari supabase/migrations/20261119_realtime_and_site_content.sql)
-- #############################################################################

-- =============================================================================
-- 20261119 — Realtime hemat kuota & CMS ringan (konten landing + halaman publik)
-- Aman dijalankan berulang (idempotent).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. REALTIME: daftarkan tabel ke publikasi supabase_realtime
--    Tanpa ini, langganan realtime di aplikasi tidak menerima perubahan apa pun.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_table TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH v_table IN ARRAY ARRAY['judge_assessments', 'stage_participations', 'stages'] LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_table
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
            END IF;
        END LOOP;
    END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. KONTEN SITUS (landing page). Satu baris per kunci; isi berupa JSON parsial
--    yang menimpa teks/gambar bawaan di src/content/landing.ts.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_content (
    key TEXT PRIMARY KEY CHECK (key IN ('landing')),
    content JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

ALTER TABLE public.site_content ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS site_content_select_policy ON public.site_content;
CREATE POLICY site_content_select_policy ON public.site_content
    FOR SELECT TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS site_content_write_policy ON public.site_content;
CREATE POLICY site_content_write_policy ON public.site_content
    FOR ALL TO authenticated
    USING (public.is_superadmin())
    WITH CHECK (public.is_superadmin());

GRANT SELECT ON public.site_content TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.site_content TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. HALAMAN PUBLIK (Panduan, Kebijakan Privasi, Ketentuan Penggunaan, dll.)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_pages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE
        CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)?$' AND char_length(slug) <= 80),
    title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 3 AND 120),
    summary TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 300),
    category TEXT NOT NULL DEFAULT 'panduan' CHECK (category IN ('panduan', 'kebijakan', 'lainnya')),
    body_md TEXT NOT NULL DEFAULT '' CHECK (char_length(body_md) <= 100000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    effective_date DATE,
    sort_order INT NOT NULL DEFAULT 100,
    show_in_footer BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_site_pages_status_category ON public.site_pages (status, category, sort_order);

ALTER TABLE public.site_pages ENABLE ROW LEVEL SECURITY;

-- Pengunjung (tanpa login) hanya melihat halaman yang sudah terbit.
-- Kebijakan dipisah per peran agar pengunjung anonim tidak pernah memanggil is_superadmin()
-- (fungsi itu tidak boleh dijalankan oleh peran anon).
DROP POLICY IF EXISTS site_pages_public_select_policy ON public.site_pages;
CREATE POLICY site_pages_public_select_policy ON public.site_pages
    FOR SELECT TO anon, authenticated
    USING (status = 'published');

DROP POLICY IF EXISTS site_pages_superadmin_select_policy ON public.site_pages;
CREATE POLICY site_pages_superadmin_select_policy ON public.site_pages
    FOR SELECT TO authenticated
    USING (public.is_superadmin());

DROP POLICY IF EXISTS site_pages_superadmin_write_policy ON public.site_pages;
CREATE POLICY site_pages_superadmin_write_policy ON public.site_pages
    FOR ALL TO authenticated
    USING (public.is_superadmin())
    WITH CHECK (public.is_superadmin());

GRANT SELECT ON public.site_pages TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.site_pages TO authenticated;

-- Riwayat versi halaman (untuk kebijakan privasi & ketentuan: versi mana yang berlaku kapan)
CREATE TABLE IF NOT EXISTS public.site_page_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    page_id UUID NOT NULL REFERENCES public.site_pages(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    body_md TEXT NOT NULL,
    status TEXT NOT NULL,
    effective_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_site_page_versions_page ON public.site_page_versions (page_id, created_at DESC);

ALTER TABLE public.site_page_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS site_page_versions_select_policy ON public.site_page_versions;
CREATE POLICY site_page_versions_select_policy ON public.site_page_versions
    FOR SELECT TO authenticated
    USING (public.is_superadmin());

GRANT SELECT ON public.site_page_versions TO authenticated;
-- Tidak ada GRANT INSERT/UPDATE/DELETE: versi hanya ditulis oleh trigger (append-only).

-- Isi updated_at / updated_by otomatis
CREATE OR REPLACE FUNCTION public.touch_site_cms_metadata()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    IF auth.uid() IS NOT NULL THEN
        NEW.updated_by := auth.uid();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_site_content ON public.site_content;
CREATE TRIGGER trg_touch_site_content
    BEFORE INSERT OR UPDATE ON public.site_content
    FOR EACH ROW EXECUTE FUNCTION public.touch_site_cms_metadata();

DROP TRIGGER IF EXISTS trg_touch_site_pages ON public.site_pages;
CREATE TRIGGER trg_touch_site_pages
    BEFORE INSERT OR UPDATE ON public.site_pages
    FOR EACH ROW EXECUTE FUNCTION public.touch_site_cms_metadata();

-- Simpan versi setiap kali halaman dibuat / isinya berubah
CREATE OR REPLACE FUNCTION public.record_site_page_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'INSERT'
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body_md IS DISTINCT FROM OLD.body_md
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.effective_date IS DISTINCT FROM OLD.effective_date THEN
        INSERT INTO public.site_page_versions (page_id, slug, title, body_md, status, effective_date, created_by)
        VALUES (NEW.id, NEW.slug, NEW.title, NEW.body_md, NEW.status, NEW.effective_date, auth.uid());
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_record_site_page_version ON public.site_pages;
CREATE TRIGGER trg_record_site_page_version
    AFTER INSERT OR UPDATE ON public.site_pages
    FOR EACH ROW EXECUTE FUNCTION public.record_site_page_version();

-- -----------------------------------------------------------------------------
-- 4. Pengaturan situs: ganti domain lama (mtq.id) ke domain resmi bila masih bawaan
-- -----------------------------------------------------------------------------
UPDATE public.site_settings
SET canonical_url = 'https://mtqsystem.web.id'
WHERE id = 'global' AND canonical_url = 'https://mtq.id';

UPDATE public.site_settings
SET og_image_url = 'https://mtqsystem.web.id/og-image.jpg'
WHERE id = 'global' AND og_image_url = 'https://mtq.id/icons/icon-512x512.png';

-- -----------------------------------------------------------------------------
-- 5. Catat versi skema (dipakai Health Check)
-- -----------------------------------------------------------------------------
INSERT INTO public.app_schema_versions (version)
VALUES ('20261119')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261120 (salinan utuh dari supabase/migrations/20261120_multi_branch_integrity.sql)
-- #############################################################################

-- =============================================================================
-- 20261120 — Integritas multi-cabang & hakim multi-bidang
-- Aman dijalankan berulang (idempotent). Tidak mengubah data yang sudah ada.
--
-- Latar belakang: setiap cabang lomba memiliki babaknya sendiri, dan nama babak
-- ("Penyisihan", "Final") berulang di tiap cabang. Sebelum migrasi ini database
-- menerima peserta maupun penugasan hakim yang menempel pada babak milik cabang
-- lain, sehingga cabang-cabang bisa tercampur dalam satu babak.
--
-- Isi:
--   1. Peserta hanya boleh masuk babak milik cabangnya sendiri
--   2. Penugasan hakim harus sesuai cabang babak, tidak boleh kembar, dan
--      bidangnya harus ada di rubrik cabang itu
--   3. Satu aturan kompetisi aktif per cabang; rubrik terkunci setelah ada nilai final
--   4. Babak tanpa cabang tidak boleh bernama kembar
--   5. Peserta berstatus Ditolak tidak lagi memblokir babak; hakim boleh
--      memegang satu, beberapa, atau semua bidang dengan nilai bidang yang
--      dirata-rata hanya dari hakim bidang itu
--   6. RPC audit_multi_branch_consistency untuk memeriksa data lama
--   7. Health Check tidak lagi salah melaporkan versi skema sebagai critical
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PESERTA <-> BABAK: cabang harus sama
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_stage_participation_branch()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_part RECORD;
BEGIN
    -- Baris lama yang tidak diubah babak/pesertanya dibiarkan (perbaikan data lama dilakukan terpisah).
    IF TG_OP = 'UPDATE'
       AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id
       AND NEW.participant_id IS NOT DISTINCT FROM OLD.participant_id THEN
        RETURN NEW;
    END IF;

    SELECT s.branch_id, s.name, b.name AS branch_name
    INTO v_stage
    FROM public.stages s
    LEFT JOIN public.branches b ON b.id = s.branch_id
    WHERE s.id = NEW.stage_id;

    SELECT p.branch_id, p.name, b.name AS branch_name
    INTO v_part
    FROM public.participants p
    LEFT JOIN public.branches b ON b.id = p.branch_id
    WHERE p.id = NEW.participant_id;

    IF v_stage.branch_id IS NOT NULL
       AND v_part.branch_id IS NOT NULL
       AND v_stage.branch_id <> v_part.branch_id THEN
        RAISE EXCEPTION 'STAGE_BRANCH_MISMATCH: Peserta "%" terdaftar pada cabang "%", sedangkan babak "%" adalah milik cabang "%". Buat babak "%" untuk cabang "%" terlebih dahulu, lalu daftarkan peserta ke babak tersebut.',
            v_part.name, COALESCE(v_part.branch_name, '-'), v_stage.name, COALESCE(v_stage.branch_name, '-'),
            v_stage.name, COALESCE(v_part.branch_name, '-');
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_stage_participation_branch ON public.stage_participations;
CREATE TRIGGER trg_enforce_stage_participation_branch
    BEFORE INSERT OR UPDATE ON public.stage_participations
    FOR EACH ROW EXECUTE FUNCTION public.enforce_stage_participation_branch();

CREATE OR REPLACE FUNCTION public.enforce_participant_stage_branch()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_branch_name TEXT;
BEGIN
    IF NEW.stage_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id
       AND NEW.branch_id IS NOT DISTINCT FROM OLD.branch_id THEN
        RETURN NEW;
    END IF;

    SELECT s.branch_id, s.name, b.name AS branch_name
    INTO v_stage
    FROM public.stages s
    LEFT JOIN public.branches b ON b.id = s.branch_id
    WHERE s.id = NEW.stage_id;

    IF v_stage.branch_id IS NOT NULL AND v_stage.branch_id <> NEW.branch_id THEN
        SELECT name INTO v_branch_name FROM public.branches WHERE id = NEW.branch_id;
        RAISE EXCEPTION 'STAGE_BRANCH_MISMATCH: Peserta "%" terdaftar pada cabang "%", sedangkan babak "%" adalah milik cabang "%". Buat babak "%" untuk cabang "%" terlebih dahulu.',
            NEW.name, COALESCE(v_branch_name, '-'), v_stage.name, COALESCE(v_stage.branch_name, '-'),
            v_stage.name, COALESCE(v_branch_name, '-');
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_participant_stage_branch ON public.participants;
CREATE TRIGGER trg_enforce_participant_stage_branch
    BEFORE INSERT OR UPDATE ON public.participants
    FOR EACH ROW EXECUTE FUNCTION public.enforce_participant_stage_branch();

-- -----------------------------------------------------------------------------
-- 2. PENUGASAN HAKIM: sesuai cabang babak, tidak kembar, bidang ada di rubrik cabang
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_judge_assignment_branch()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_branch_name TEXT;
    v_field_name TEXT;
    v_rubric_id UUID;
    v_rubric_name TEXT;
    v_active_config_count INTEGER;
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id
       AND NEW.branch_id IS NOT DISTINCT FROM OLD.branch_id
       AND NEW.rubric_field_id IS NOT DISTINCT FROM OLD.rubric_field_id
       AND NEW.judge_field IS NOT DISTINCT FROM OLD.judge_field
       AND NEW.judge_profile_id IS NOT DISTINCT FROM OLD.judge_profile_id
       AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NEW;
    END IF;

    SELECT s.branch_id, s.name, b.name AS branch_name
    INTO v_stage
    FROM public.stages s
    LEFT JOIN public.branches b ON b.id = s.branch_id
    WHERE s.id = NEW.stage_id;

    IF v_stage.branch_id IS NOT NULL THEN
        IF NEW.branch_id IS NULL THEN
            -- Babak sudah milik satu cabang: isi cabang penugasan agar konsisten.
            NEW.branch_id := v_stage.branch_id;
        ELSIF NEW.branch_id <> v_stage.branch_id THEN
            SELECT name INTO v_branch_name FROM public.branches WHERE id = NEW.branch_id;
            RAISE EXCEPTION 'JUDGE_ASSIGNMENT_BRANCH_MISMATCH: Penugasan untuk cabang "%" tidak dapat ditempelkan pada babak "%" milik cabang "%". Pilih babak "%" milik cabang "%" (buat dulu bila belum ada).',
                COALESCE(v_branch_name, '-'), v_stage.name, COALESCE(v_stage.branch_name, '-'),
                v_stage.name, COALESCE(v_branch_name, '-');
        END IF;
    END IF;

    IF NEW.status = 'Aktif' THEN
        IF EXISTS (
            SELECT 1
            FROM public.judge_assignments ja
            WHERE ja.tenant_id = NEW.tenant_id
              AND ja.stage_id = NEW.stage_id
              AND ja.judge_profile_id = NEW.judge_profile_id
              AND ja.status = 'Aktif'
              AND ja.id <> NEW.id
              AND ja.rubric_field_id IS NOT DISTINCT FROM NEW.rubric_field_id
              AND (
                  NEW.rubric_field_id IS NOT NULL
                  OR LOWER(TRIM(COALESCE(ja.judge_field, ''))) = LOWER(TRIM(COALESCE(NEW.judge_field, '')))
              )
        ) THEN
            RAISE EXCEPTION 'JUDGE_ASSIGNMENT_DUPLICATE: Hakim ini sudah ditugaskan pada babak dan bidang yang sama.';
        END IF;

        -- Bidang yang ditugaskan harus ada di rubrik aktif cabang babak ini.
        IF NEW.rubric_field_id IS NOT NULL AND v_stage.branch_id IS NOT NULL THEN
            SELECT rf.name INTO v_field_name FROM public.rubric_fields rf WHERE rf.id = NEW.rubric_field_id;

            SELECT COUNT(*) INTO v_active_config_count
            FROM public.competition_rule_configs crc
            WHERE crc.tenant_id = NEW.tenant_id
              AND crc.status = 'Aktif'
              AND crc.branch_id = v_stage.branch_id;

            IF v_active_config_count = 1 AND v_field_name IS NOT NULL THEN
                SELECT crc.rubric_version_id, rv.name
                INTO v_rubric_id, v_rubric_name
                FROM public.competition_rule_configs crc
                JOIN public.rubric_versions rv ON rv.id = crc.rubric_version_id
                WHERE crc.tenant_id = NEW.tenant_id
                  AND crc.status = 'Aktif'
                  AND crc.branch_id = v_stage.branch_id;

                IF v_rubric_id IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM public.rubric_fields rf
                    WHERE rf.rubric_version_id = v_rubric_id
                      AND rf.status = 'Aktif'
                      AND LOWER(TRIM(rf.name)) = LOWER(TRIM(v_field_name))
                ) THEN
                    RAISE EXCEPTION 'JUDGE_FIELD_NOT_IN_RUBRIC: Bidang "%" tidak ada pada rubrik "%" yang dipakai cabang "%". Pilih bidang dari rubrik cabang tersebut.',
                        v_field_name, v_rubric_name, COALESCE(v_stage.branch_name, '-');
                END IF;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_judge_assignment_branch ON public.judge_assignments;
CREATE TRIGGER trg_enforce_judge_assignment_branch
    BEFORE INSERT OR UPDATE ON public.judge_assignments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_judge_assignment_branch();

-- -----------------------------------------------------------------------------
-- 3. ATURAN KOMPETISI: satu aturan aktif per cabang; rubrik terkunci setelah ada nilai final
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_rule_config_uniqueness()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_branch_name TEXT;
BEGIN
    IF NEW.status = 'Aktif'
       AND NOT (
           TG_OP = 'UPDATE'
           AND OLD.status = 'Aktif'
           AND NEW.branch_id IS NOT DISTINCT FROM OLD.branch_id
       )
       AND EXISTS (
           SELECT 1
           FROM public.competition_rule_configs crc
           WHERE crc.tenant_id = NEW.tenant_id
             AND crc.status = 'Aktif'
             AND crc.id <> NEW.id
             AND crc.branch_id IS NOT DISTINCT FROM NEW.branch_id
       ) THEN
        SELECT name INTO v_branch_name FROM public.branches WHERE id = NEW.branch_id;
        RAISE EXCEPTION 'RULE_CONFIG_DUPLICATE_ACTIVE: Cabang "%" sudah memiliki aturan kompetisi berstatus Aktif. Ubah aturan yang sudah ada, atau arsipkan dulu. Aturan berbeda per jenjang dalam satu cabang belum didukung: buat cabang terpisah untuk tiap golongan.',
            COALESCE(v_branch_name, COALESCE(NEW.branch_name, 'Semua Cabang'));
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.status = 'Aktif'
       AND NEW.rubric_version_id IS DISTINCT FROM OLD.rubric_version_id
       AND EXISTS (
           SELECT 1
           FROM public.judge_assessments ja
           JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
           JOIN public.stages s ON s.id = sp.stage_id
           WHERE ja.tenant_id = NEW.tenant_id
             AND ja.status = 'finalized'
             AND s.is_finalized = false
             AND (NEW.branch_id IS NULL OR s.branch_id = NEW.branch_id)
       ) THEN
        RAISE EXCEPTION 'RULE_CONFIG_RUBRIC_LOCKED: Rubrik tidak dapat diganti karena sudah ada lembar nilai final pada babak yang belum disahkan. Mengganti rubrik di tengah babak membuat nilai peserta dihitung dengan rubrik berbeda.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_rule_config_uniqueness ON public.competition_rule_configs;
CREATE TRIGGER trg_enforce_rule_config_uniqueness
    BEFORE INSERT OR UPDATE ON public.competition_rule_configs
    FOR EACH ROW EXECUTE FUNCTION public.enforce_rule_config_uniqueness();

-- -----------------------------------------------------------------------------
-- 4. BABAK TANPA CABANG tidak boleh bernama kembar
--    (batasan unik lama tidak menjangkau branch_id NULL). Dilewati bila data lama
--    sudah punya nama kembar; periksa lewat audit_multi_branch_consistency.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.stages
        WHERE branch_id IS NULL
        GROUP BY tenant_id, name
        HAVING COUNT(*) > 1
    ) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS stages_tenant_name_generic_key
            ON public.stages (tenant_id, name)
            WHERE branch_id IS NULL;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 5. KELENGKAPAN, PERINGKAT, DAN PENGESAHAN BABAK
--    a. Peserta berstatus Ditolak tidak dihitung (tidak diundi, tidak dinilai).
--    b. Hakim multi-bidang: nilai tiap bidang dirata-rata hanya dari hakim yang
--       memegang bidang itu; total = jumlah (rata-rata bidang x bobot).
--    c. Babak tidak bisa disahkan bila ada bidang rubrik tanpa hakim (FIELD_WITHOUT_JUDGE).
--    d. Status "Lengkap" hanya menghitung lembar dari hakim yang saat ini bertugas;
--       log audit finalisasi mencatat nilai hasil hitung server.
--    Fungsi di bawah identik dengan versi 20261118 kecuali bagian yang diberi komentar.
-- -----------------------------------------------------------------------------
-- -----------------------------------------------------------------------------
-- 5a. HAKIM MULTI-BIDANG: cakupan bidang per hakim per babak
--    Seorang hakim boleh ditugaskan pada satu bidang, beberapa bidang, atau semua
--    bidang (penugasan tanpa bidang). Nilai tiap bidang dirata-rata HANYA dari
--    hakim yang memegang bidang itu, sehingga lembar hakim bidang lain (yang
--    otomatis bernilai penuh di bidang yang bukan tugasnya) tidak lagi
--    mengencerkan potongan.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_judge_stage_fields(p_judge_id UUID, p_stage_id UUID, p_rubric_version_id UUID)
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_unrestricted BOOLEAN := false;
    v_fields TEXT[] := ARRAY[]::text[];
    v_ja RECORD;
    v_name TEXT;
BEGIN
    FOR v_ja IN
        SELECT ja.rubric_field_id, ja.judge_field
        FROM public.judge_assignments ja
        JOIN public.stages s ON s.id = ja.stage_id
        WHERE ja.stage_id = p_stage_id
          AND ja.judge_profile_id = p_judge_id
          AND ja.status = 'Aktif'
          AND (ja.branch_id IS NULL OR s.branch_id IS NULL OR ja.branch_id = s.branch_id)
    LOOP
        v_name := NULL;
        IF v_ja.rubric_field_id IS NOT NULL THEN
            SELECT rf.name INTO v_name FROM public.rubric_fields rf WHERE rf.id = v_ja.rubric_field_id;
        ELSIF NULLIF(TRIM(COALESCE(v_ja.judge_field, '')), '') IS NOT NULL THEN
            SELECT rf.name INTO v_name
            FROM public.rubric_fields rf
            WHERE rf.rubric_version_id = p_rubric_version_id
              AND rf.status = 'Aktif'
              AND (
                  LOWER(rf.name) = regexp_replace(LOWER(TRIM(v_ja.judge_field)), '^bidang\s+', '')
                  OR LOWER(rf.code) = regexp_replace(LOWER(TRIM(v_ja.judge_field)), '^bidang\s+', '')
              )
            LIMIT 1;
        END IF;
        IF v_name IS NULL THEN
            v_unrestricted := true;
        ELSIF NOT (v_name = ANY (v_fields)) THEN
            v_fields := array_append(v_fields, v_name);
        END IF;
    END LOOP;

    -- NULL berarti hakim menilai semua bidang (sama dengan get_judge_allowed_fields)
    IF v_unrestricted OR COALESCE(array_length(v_fields, 1), 0) = 0 THEN
        RETURN NULL;
    END IF;
    RETURN v_fields;
END;
$$;

-- Bidang aktif rubrik yang belum dipegang satu hakim pun pada babak ini.
-- Kosong bila semua bidang tercakup, atau bila babak belum punya hakim (ditangani NO_JUDGES).
CREATE OR REPLACE FUNCTION public.get_stage_uncovered_fields(p_stage_id UUID, p_rubric_version_id UUID)
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_scopes TEXT[][];
    v_judge RECORD;
    v_scope TEXT[];
    v_any_unrestricted BOOLEAN := false;
    v_any_judge BOOLEAN := false;
    v_covered TEXT[] := ARRAY[]::text[];
    v_result TEXT[];
BEGIN
    IF p_rubric_version_id IS NULL THEN
        RETURN ARRAY[]::text[];
    END IF;
    SELECT id, tenant_id, branch_id INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RETURN ARRAY[]::text[];
    END IF;

    FOR v_judge IN
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND ja.status = 'Aktif'
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
    LOOP
        v_any_judge := true;
        v_scope := public.get_judge_stage_fields(v_judge.judge_profile_id, p_stage_id, p_rubric_version_id);
        IF v_scope IS NULL THEN
            v_any_unrestricted := true;
        ELSE
            v_covered := v_covered || (SELECT array_agg(LOWER(TRIM(x))) FROM unnest(v_scope) x);
        END IF;
    END LOOP;

    IF NOT v_any_judge OR v_any_unrestricted THEN
        RETURN ARRAY[]::text[];
    END IF;

    SELECT COALESCE(array_agg(rf.name ORDER BY rf.field_order), ARRAY[]::text[])
    INTO v_result
    FROM public.rubric_fields rf
    WHERE rf.rubric_version_id = p_rubric_version_id
      AND rf.status = 'Aktif'
      AND NOT (LOWER(TRIM(rf.name)) = ANY (v_covered));

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_judge_stage_fields(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_stage_uncovered_fields(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Rubrik resmi babak (aturan kompetisi aktif cabang babak itu)
CREATE OR REPLACE FUNCTION public.resolve_stage_rubric_by_stage(p_stage_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT crc.rubric_version_id
    FROM public.stages s
    JOIN public.competition_rule_configs crc
      ON crc.tenant_id = s.tenant_id
     AND crc.status = 'Aktif'
     AND crc.rubric_version_id IS NOT NULL
     AND (crc.branch_id IS NULL OR crc.branch_id = s.branch_id)
    WHERE s.id = p_stage_id
    ORDER BY CASE WHEN crc.branch_id = s.branch_id THEN 0 ELSE 1 END, crc.created_at DESC
    LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.resolve_stage_rubric_by_stage(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_stage_completion_sql(p_stage_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_stage RECORD;
    v_required_judge_count INT := 0;
    v_total_participants INT := 0;
    v_completed_participants INT := 0;
    v_missing_maqra_participants INT := 0;
    v_total_required_units INT := 0;
    v_finalized_units INT := 0;
    v_sp RECORD;
    v_sp_maqra_count INT;
    v_sp_finalized_units INT;
    v_all_complete BOOLEAN := false;
    v_blocking_code TEXT := NULL;
    v_uncovered_fields TEXT[] := ARRAY[]::text[];
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT id, tenant_id, branch_id, name
    INTO v_stage
    FROM public.stages
    WHERE id = p_stage_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'stage_id', p_stage_id,
            'total_participants_count', 0,
            'completed_participants_count', 0,
            'incomplete_participants_count', 0,
            'missing_maqra_participants_count', 0,
            'required_judge_count', 0,
            'total_required_units', 0,
            'finalized_units_count', 0,
            'all_complete', false,
            'blocking_code', 'NO_PARTICIPANTS'
        );
    END IF;

    IF NOT (public.is_superadmin() OR v_stage.tenant_id IN (SELECT public.get_user_tenants())) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki hak akses untuk membaca kelengkapan babak pada tenant lain.';
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id)
    INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = v_stage.id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    FOR v_sp IN
        SELECT sp.id, sp.participant_id
        FROM public.stage_participations sp
        WHERE sp.tenant_id = v_stage.tenant_id
          AND sp.stage_id = v_stage.id
          -- Peserta Ditolak tidak diundi/dinilai: tidak ikut syarat kelengkapan babak
          AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak')
    LOOP
        v_total_participants := v_total_participants + 1;

        SELECT COUNT(*)
        INTO v_sp_maqra_count
        FROM public.assigned_maqras am
        WHERE am.stage_participation_id = v_sp.id;

        IF v_sp_maqra_count = 0 THEN
            v_missing_maqra_participants := v_missing_maqra_participants + 1;
        END IF;

        v_total_required_units := v_total_required_units + (v_sp_maqra_count * v_required_judge_count);

        SELECT COUNT(*)
        INTO v_sp_finalized_units
        FROM public.assigned_maqras am
        JOIN (
            SELECT DISTINCT ja.judge_profile_id
            FROM public.judge_assignments ja
            JOIN public.tenant_memberships tm
              ON tm.tenant_id = ja.tenant_id
             AND tm.profile_id = ja.judge_profile_id
             AND tm.status = 'Aktif'
            WHERE ja.tenant_id = v_stage.tenant_id
              AND ja.stage_id = v_stage.id
              AND ja.status = 'Aktif'
              AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
        ) active_judges ON true
        JOIN public.judge_assessments asm
          ON asm.stage_participation_id = v_sp.id
         AND asm.assigned_maqra_id = am.id
         AND asm.judge_profile_id = active_judges.judge_profile_id
         AND asm.status = 'finalized'
         AND asm.is_locked = true
        WHERE am.stage_participation_id = v_sp.id;

        v_finalized_units := v_finalized_units + v_sp_finalized_units;

        IF v_sp_maqra_count >= 1
           AND v_required_judge_count >= 1
           AND v_sp_finalized_units = (v_sp_maqra_count * v_required_judge_count)
        THEN
            v_completed_participants := v_completed_participants + 1;
        END IF;
    END LOOP;

    v_uncovered_fields := COALESCE(
        public.get_stage_uncovered_fields(v_stage.id, public.resolve_stage_rubric_by_stage(v_stage.id)),
        ARRAY[]::text[]
    );

    v_all_complete := (
        COALESCE(array_length(v_uncovered_fields, 1), 0) = 0 AND
        v_total_participants > 0
        AND v_required_judge_count > 0
        AND v_missing_maqra_participants = 0
        AND v_completed_participants = v_total_participants
    );

    IF v_total_participants = 0 THEN
        v_blocking_code := 'NO_PARTICIPANTS';
    ELSIF v_required_judge_count = 0 THEN
        v_blocking_code := 'NO_JUDGES';
    ELSIF COALESCE(array_length(v_uncovered_fields, 1), 0) > 0 THEN
        v_blocking_code := 'FIELD_WITHOUT_JUDGE';
    ELSIF v_missing_maqra_participants > 0 THEN
        v_blocking_code := 'NO_MAQRA';
    ELSIF v_completed_participants < v_total_participants THEN
        v_blocking_code := 'INCOMPLETE_ASSESSMENTS';
    END IF;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'total_participants_count', v_total_participants,
        'completed_participants_count', v_completed_participants,
        'incomplete_participants_count', (v_total_participants - v_completed_participants),
        'missing_maqra_participants_count', v_missing_maqra_participants,
        'required_judge_count', v_required_judge_count,
        'total_required_units', v_total_required_units,
        'finalized_units_count', v_finalized_units,
        'all_complete', v_all_complete,
        'blocking_code', v_blocking_code,
        'uncovered_fields', to_jsonb(v_uncovered_fields)
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.advance_stage_qualifiers(p_stage_id uuid, p_next_stage_id uuid, p_qualified_participant_ids uuid[], p_override_reasons jsonb DEFAULT '{}'::jsonb, p_rankings_snapshot jsonb DEFAULT '[]'::jsonb, p_tie_resolution jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_stage RECORD;
    v_next_stage public.stages%ROWTYPE;
    v_override_key TEXT;
    v_override_val TEXT;
    v_participation_count INT;
    v_qualified_count INT;
    v_assigned_judges_count INT;
    v_unassigned_maqra_count INT;
    v_incomplete_count INT;
    v_invalid_participant_count INT;
    v_unjustified_override_count INT;
    v_unresolved_critical_tie_count INT := 0;
    v_computed_data JSONB;
    v_rankings_arr JSONB;
    v_rubric_version_id UUID;
    v_tie_break_rule_used TEXT;
    v_champion_count INT;
    v_authoritative_snapshot JSONB;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Babak ini sudah pernah difinalisasi sebelumnya.';
    END IF;

    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki wewenang administrator pada tenant ini.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    SELECT COUNT(*) INTO v_participation_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak');

    IF v_participation_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Tidak ada peserta terdaftar pada babak ini.';
    END IF;

    v_qualified_count := COALESCE(array_length(p_qualified_participant_ids, 1), 0);
    v_champion_count := GREATEST(1, COALESCE(v_stage.champion_count, 3));

    IF p_next_stage_id IS NOT NULL THEN
        IF v_stage.qualification_quota <= 0 THEN
            RAISE EXCEPTION 'Kuota kelulusan pada babak ini tidak valid.';
        END IF;
        IF v_qualified_count > v_stage.qualification_quota THEN
            RAISE EXCEPTION 'Jumlah peserta yang diloloskan (%) melebihi kuota babak (%).', v_qualified_count, v_stage.qualification_quota;
        END IF;
    END IF;

    IF p_override_reasons IS NOT NULL AND jsonb_typeof(p_override_reasons) = 'object' THEN
        FOR v_override_key, v_override_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_override_reasons)
        LOOP
            IF v_override_val IS NULL OR LENGTH(TRIM(v_override_val)) < 5 THEN
                RAISE EXCEPTION 'Pengesahan babak ditolak: Alasan override manual untuk peserta % wajib diisi minimal 5 karakter.', v_override_key;
            END IF;
        END LOOP;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_assigned_judges_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
      AND ja.status = 'Aktif';

    IF v_assigned_judges_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Belum ada penugasan majelis hakim resmi (judge_assignments) yang aktif pada babak ini.';
    END IF;

    IF v_qualified_count > 0 THEN
        SELECT COUNT(*) INTO v_invalid_participant_count
        FROM unnest(p_qualified_participant_ids) AS q_pid
        LEFT JOIN public.stage_participations sp
               ON sp.participant_id = q_pid
              AND sp.stage_id = p_stage_id
              AND sp.tenant_id = v_stage.tenant_id
        LEFT JOIN public.participants p
               ON p.id = q_pid
              AND p.tenant_id = v_stage.tenant_id
        WHERE sp.id IS NULL
           OR (v_stage.branch_id IS NOT NULL AND p.branch_id <> v_stage.branch_id);

        IF v_invalid_participant_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Terdapat peserta lolos yang tidak terdaftar pada babak atau cabang lomba ini.';
        END IF;
    END IF;

    SELECT COUNT(*) INTO v_unassigned_maqra_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      -- Peserta Ditolak memang tidak diundi, jadi tidak dihitung "belum punya maqra"
      AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak')
      AND NOT EXISTS (
          SELECT 1 FROM public.assigned_maqras am
          WHERE am.stage_participation_id = sp.id
            AND am.tenant_id = v_stage.tenant_id
      );

    IF v_unassigned_maqra_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang belum memiliki penetapan maqra pada babak ini.', v_unassigned_maqra_count;
    END IF;

    SELECT COUNT(*) INTO v_incomplete_count
    FROM public.stage_participations sp
    JOIN public.assigned_maqras am
      ON am.stage_participation_id = sp.id
     AND am.tenant_id = sp.tenant_id
    CROSS JOIN (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
          AND ja.status = 'Aktif'
    ) req_judges
    LEFT JOIN public.judge_assessments jass
           ON jass.stage_participation_id = sp.id
          AND jass.assigned_maqra_id = am.id
          AND jass.judge_profile_id = req_judges.judge_profile_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND jass.id IS NULL;

    IF v_incomplete_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % lembar penilaian (peserta x maqra x hakim) yang belum difinalisasi.', v_incomplete_count;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT * INTO v_next_stage FROM public.stages WHERE id = p_next_stage_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Babak lanjutan tidak ditemukan.';
        END IF;
        IF v_next_stage.tenant_id <> v_stage.tenant_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian tenant: Babak lanjutan berada pada tenant berbeda.';
        END IF;
        IF v_stage.branch_id IS NOT NULL AND v_next_stage.branch_id IS NOT NULL AND v_next_stage.branch_id <> v_stage.branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Babak lanjutan berada pada cabang lomba berbeda.';
        END IF;
    END IF;

    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    v_computed_data := public.compute_stage_rankings(p_stage_id);
    v_rankings_arr := COALESCE(v_computed_data -> 'rankings', '[]'::jsonb);

    -- Hakim multi-bidang: setiap bidang rubrik wajib dipegang minimal satu hakim
    IF jsonb_array_length(COALESCE(v_computed_data -> 'uncovered_fields', '[]'::jsonb)) > 0 THEN
        RAISE EXCEPTION 'FIELD_WITHOUT_JUDGE: Pengesahan babak ditolak: bidang % belum dipegang hakim mana pun pada babak ini. Tugaskan hakim untuk bidang tersebut, lalu nilai ulang pesertanya.',
            (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_computed_data -> 'uncovered_fields') x);
    END IF;
    v_rubric_version_id := NULLIF(v_computed_data ->> 'rubric_version_id', '')::uuid;
    SELECT COALESCE(string_agg(elem, ' > '), 'total > Tajwid > Lagu > Fashahah')
    INTO v_tie_break_rule_used
    FROM jsonb_array_elements_text(COALESCE(v_computed_data -> 'tie_break_order', '["total","Tajwid","Lagu","Fashahah"]'::jsonb)) AS elem;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    tie_groups AS (
        SELECT
            pr.true_rank,
            COUNT(*) AS group_size,
            MIN(pr.display_order) AS min_order,
            MAX(pr.display_order) AS max_order,
            -- T1: SETIAP peserta dalam kelompok seri wajib punya urutan pleno (bilangan bulat) dan alasan >= 5 karakter
            BOOL_AND(
                p_tie_resolution IS NOT NULL
                AND jsonb_typeof(p_tie_resolution) = 'object'
                AND COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
            ) AS has_tie_resolution,
            BOOL_AND(
                p_override_reasons IS NOT NULL
                AND jsonb_typeof(p_override_reasons) = 'object'
                AND LENGTH(TRIM(COALESCE(p_override_reasons ->> pr.participant_id::text, ''))) >= 5
            ) AS has_override_reason,
            COUNT(DISTINCT CASE
                WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                THEN (p_tie_resolution ->> pr.participant_id::text)::int
            END) AS distinct_positions,
            MIN(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS min_position,
            MAX(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS max_position
        FROM parsed_rankings pr
        WHERE pr.is_tied = true
        GROUP BY pr.true_rank
    )
    SELECT COUNT(*) INTO v_unresolved_critical_tie_count
    FROM tie_groups tg
    WHERE (
        (p_next_stage_id IS NOT NULL AND tg.min_order <= v_stage.qualification_quota AND tg.max_order > v_stage.qualification_quota)
        OR
        (p_next_stage_id IS NULL AND tg.true_rank <= v_champion_count)
    )
    AND NOT (
        tg.has_tie_resolution
        AND tg.has_override_reason
        AND tg.distinct_positions = tg.group_size
        AND tg.min_position = 1
        AND tg.max_position = tg.group_size
    );

    IF v_unresolved_critical_tie_count > 0 THEN
        RAISE EXCEPTION 'UNRESOLVED_CRITICAL_TIE: Pengesahan babak diblokir: Terjadi nilai seri identik pada seluruh kriteria tie-break di batas kuota atau podium juara. Keputusan pleno wajib mencakup SELURUH peserta yang seri dengan urutan unik 1..n (p_tie_resolution) dan alasan minimal 5 karakter untuk setiap peserta (p_override_reasons).';
    END IF;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    resolved_order AS (
        SELECT
            pr.stage_participation_id,
            pr.participant_id,
            pr.computed_score,
            pr.true_rank,
            pr.is_tied,
            ROW_NUMBER() OVER (
                ORDER BY
                    pr.true_rank ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND (p_tie_resolution ->> pr.participant_id::text) ~ '^[0-9]+(\.[0-9]+)?$'
                        THEN (p_tie_resolution ->> pr.participant_id::text)::numeric
                        ELSE NULL
                    END ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND LOWER(COALESCE(p_tie_resolution ->> pr.participant_id::text, '')) IN ('true', 'qualified', 'lolos', 'winner')
                        THEN 0
                        WHEN pr.is_tied AND (pr.participant_id = ANY(p_qualified_participant_ids))
                        THEN 0
                        ELSE 1
                    END ASC,
                    pr.display_order ASC
            )::int AS resolved_rank
        FROM parsed_rankings pr
    )
    UPDATE public.stage_participations sp
    SET final_score = ro.computed_score,
        -- S1: seri yang tidak diputus pleno (di luar posisi kritis) berbagi peringkat yang sama;
        --     nomor undian hanya dipakai untuk urutan tampilan, bukan peringkat resmi
        rank = CASE
            WHEN ro.is_tied
                 AND NOT (COALESCE(p_tie_resolution ->> ro.participant_id::text, '') ~ '^[0-9]+$')
            THEN ro.true_rank
            ELSE ro.resolved_rank
        END
    FROM resolved_order ro
    WHERE sp.id = ro.stage_participation_id;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT COUNT(*) INTO v_unjustified_override_count
        FROM public.stage_participations sp
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          AND (
              (sp.participant_id = ANY(p_qualified_participant_ids) AND sp.rank > v_stage.qualification_quota)
              OR
              (NOT (sp.participant_id = ANY(p_qualified_participant_ids)) AND sp.rank <= v_stage.qualification_quota)
          )
          AND LENGTH(TRIM(COALESCE(p_override_reasons ->> sp.participant_id::text, ''))) < 5;

        IF v_unjustified_override_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Setiap perubahan kelulusan terhadap peringkat kuota (meloloskan di luar kuota atau menggugurkan di dalam kuota) wajib disertai alasan override minimal 5 karakter.';
        END IF;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        UPDATE public.stage_participations sp
        SET is_qualified = (sp.participant_id = ANY(p_qualified_participant_ids)),
            champion_rank = NULL,
            champion_title = NULL,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE WHEN sp.participant_id = ANY(p_qualified_participant_ids) THEN 'Lolos Kuota Peringkat' ELSE 'Tidak Masuk Kuota' END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    ELSE
        UPDATE public.stage_participations sp
        SET is_qualified = false,
            champion_rank = CASE WHEN sp.rank <= v_champion_count THEN sp.rank ELSE NULL END,
            champion_title = CASE WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text ELSE NULL END,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE
                    WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text
                    ELSE 'Finalis Peringkat ' || sp.rank::text
                END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    END IF;

    UPDATE public.participants p
    SET status = CASE
        WHEN p_next_stage_id IS NOT NULL THEN
            CASE WHEN p.id = ANY(p_qualified_participant_ids) THEN 'Menunggu' ELSE 'Gugur' END
        ELSE 'Final'
    END,
    updated_at = v_now
    WHERE p.id IN (
        SELECT participant_id FROM public.stage_participations
        WHERE stage_id = p_stage_id AND tenant_id = v_stage.tenant_id
    );

    IF p_next_stage_id IS NOT NULL AND v_qualified_count > 0 THEN
        INSERT INTO public.stage_participations (
            id,
            tenant_id,
            stage_id,
            participant_id,
            lottery_number,
            status,
            created_at,
            updated_at
        )
        SELECT
            gen_random_uuid(),
            v_stage.tenant_id,
            v_next_stage.id,
            q_pid,
            (SELECT lottery_number FROM public.participants WHERE id = q_pid),
            'Belum Dimulai',
            v_now,
            v_now
        FROM unnest(p_qualified_participant_ids) AS q_pid
        WHERE NOT EXISTS (
            SELECT 1 FROM public.stage_participations sp_exist
            WHERE sp_exist.stage_id = v_next_stage.id
              AND sp_exist.participant_id = q_pid
        );
    END IF;

    UPDATE public.stages
    SET is_finalized = true,
        finalized_at = v_now,
        status = 'Selesai'
    WHERE id = p_stage_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'participant_id', sp.participant_id,
                'participantId', sp.participant_id,
                'participant_name', p.name,
                'participantName', p.name,
                'lottery_number', sp.lottery_number,
                'lotteryNumber', sp.lottery_number,
                'kafilah_name', COALESCE(k.name, '-'),
                'kafilahName', COALESCE(k.name, '-'),
                'branch_id', COALESCE(v_stage.branch_id, p.branch_id),
                'branchId', COALESCE(v_stage.branch_id, p.branch_id),
                'branch_name', COALESCE(b.name, 'Semua Cabang'),
                'branchName', COALESCE(b.name, 'Semua Cabang'),
                'stage_id', p_stage_id,
                'stageId', p_stage_id,
                'stage_name', v_stage.name,
                'stageName', v_stage.name,
                'final_score', sp.final_score,
                'totalScore', sp.final_score,
                'field_scores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'fieldScores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'rank', sp.rank,
                'is_qualified', sp.is_qualified,
                'isQualified', sp.is_qualified,
                'champion_rank', sp.champion_rank,
                'championRank', sp.champion_rank,
                'champion_title', sp.champion_title,
                'championTitle', sp.champion_title,
                'qualification_reason', sp.qualification_reason,
                'reason', sp.qualification_reason,
                'tieBreakResolvedBy', r_elem ->> 'tie_break_note'
            )
            ORDER BY sp.rank ASC, sp.lottery_number ASC
        ),
        '[]'::jsonb
    ) INTO v_authoritative_snapshot
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
    LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
    LEFT JOIN LATERAL (
        SELECT elem
        FROM jsonb_array_elements(v_rankings_arr) AS elem
        WHERE (elem ->> 'participant_id')::uuid = sp.participant_id
        LIMIT 1
    ) r_match(r_elem) ON true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    INSERT INTO public.stage_result_snapshots (
        tenant_id,
        stage_id,
        branch_id,
        quota,
        rubric_version_id,
        tie_break_rule_used,
        finalized_by,
        rankings_snapshot
    )
    VALUES (
        v_stage.tenant_id,
        p_stage_id,
        v_stage.branch_id,
        CASE WHEN p_next_stage_id IS NOT NULL THEN v_stage.qualification_quota ELSE v_champion_count END,
        v_rubric_version_id,
        v_tie_break_rule_used,
        v_actor_id,
        v_authoritative_snapshot
    )
    ON CONFLICT (tenant_id, stage_id) DO NOTHING;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_FINALIZED',
        'Stage: ' || v_stage.name || ' (ID: ' || p_stage_id::text || ')',
        CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Pengesahan resmi babak ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' peserta diloloskan ke ' || COALESCE(v_next_stage.name, 'Babak Lanjutan')
            ELSE
                'Pengesahan resmi hasil kejuaraan babak final ' || v_stage.name || ' dengan ' || LEAST(v_participation_count, v_champion_count)::text || ' juara ditetapkan.'
        END,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Babak berhasil disahkan secara resmi dan peserta lolos telah dipindahkan.',
        'qualified_count', v_qualified_count,
        'champion_count', CASE WHEN p_next_stage_id IS NULL THEN LEAST(v_participation_count, v_champion_count) ELSE 0 END,
        'next_stage_id', p_next_stage_id
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.compute_stage_rankings(p_stage_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_stage RECORD;
    v_rule RECORD;
    v_has_rule BOOLEAN := false;
    v_active_rules_count INT := 0;
    v_tie_break_fields TEXT[];
    v_rubric_version_id UUID := NULL;
    v_has_custom_weights BOOLEAN := false;
    v_required_judge_count INT := 0;
    v_rankings JSONB := '[]'::jsonb;
    v_starting_score NUMERIC := 100.00;
    v_uncovered_fields TEXT[] := ARRAY[]::text[];
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    -- T8: peringkat sementara hanya untuk admin/superadmin (menjaga independensi dewan hakim sebelum pleno)
    IF NOT (public.is_superadmin() OR public.is_tenant_admin(v_stage.tenant_id)) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Peringkat sementara hanya dapat dilihat Administrator penyelenggara.';
    END IF;

    SELECT COUNT(*) INTO v_active_rules_count
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (
          (v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id)
          OR (v_stage.branch_id IS NULL AND crc.branch_id IS NULL)
      );

    IF v_active_rules_count > 1 THEN
        RAISE EXCEPTION 'Konflik konfigurasi aturan kompetisi: Ditemukan % aturan berstatus Aktif untuk cabang pada babak ini.', v_active_rules_count;
    END IF;

    SELECT * INTO v_rule
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id OR crc.branch_id IS NULL)
    ORDER BY
        CASE WHEN v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC,
        crc.updated_at DESC,
        crc.created_at DESC
    LIMIT 1;

    v_has_rule := FOUND;

    IF v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN
        SELECT COALESCE(
            ARRAY(
                SELECT TRIM(elem)
                FROM unnest(v_rule.tie_break_order) WITH ORDINALITY AS t(elem, ord)
                WHERE LOWER(TRIM(elem)) <> 'total' AND TRIM(elem) <> ''
                ORDER BY ord ASC
            ),
            ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara']
        ) INTO v_tie_break_fields;
        v_rubric_version_id := v_rule.rubric_version_id;
    ELSE
        v_tie_break_fields := ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara'];
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT jass.rubric_version_id INTO v_rubric_version_id
        FROM public.stage_participations sp
        JOIN public.judge_assessments jass ON jass.stage_participation_id = sp.id
        WHERE sp.stage_id = p_stage_id AND sp.tenant_id = v_stage.tenant_id
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT rv.id INTO v_rubric_version_id
        FROM public.rubric_versions rv
        WHERE rv.tenant_id = v_stage.tenant_id AND rv.status = 'Aktif'
        ORDER BY CASE WHEN v_stage.branch_id IS NOT NULL AND rv.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.rubric_fields rf
            WHERE rf.rubric_version_id = v_rubric_version_id
              AND rf.status = 'Aktif'
              AND COALESCE(rf.weight, 1) <> 1
        ) INTO v_has_custom_weights;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT COALESCE(rv.starting_score, 100.00) INTO v_starting_score
        FROM public.rubric_versions rv WHERE rv.id = v_rubric_version_id;
        v_uncovered_fields := public.get_stage_uncovered_fields(p_stage_id, v_rubric_version_id);
    END IF;

    WITH active_judges AS (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND ja.status = 'Aktif'
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
    ),
    valid_assessments AS (
        SELECT jass.*
        FROM public.judge_assessments jass
        JOIN active_judges aj ON aj.judge_profile_id = jass.judge_profile_id
        -- K2: hanya lembar yang memakai maqra milik peserta itu sendiri
        JOIN public.assigned_maqras am_own
          ON am_own.id = jass.assigned_maqra_id
         AND am_own.stage_participation_id = jass.stage_participation_id
        WHERE jass.tenant_id = v_stage.tenant_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    ),
    -- Hakim multi-bidang: cakupan bidang tiap hakim (NULL = semua bidang)
    judge_scope AS (
        SELECT aj.judge_profile_id,
               public.get_judge_stage_fields(aj.judge_profile_id, p_stage_id, v_rubric_version_id) AS scope
        FROM active_judges aj
    ),
    -- Nilai bidang per peserta: rata-rata HANYA dari hakim yang memegang bidang itu
    scoped_field_scores AS (
        SELECT va.stage_participation_id,
               rf.name AS field_name,
               ROUND(AVG(public.get_field_score(va.field_scores, rf.name)), 2) AS field_avg
        FROM valid_assessments va
        JOIN judge_scope js ON js.judge_profile_id = va.judge_profile_id
        JOIN public.rubric_fields rf
          ON rf.rubric_version_id = v_rubric_version_id
         AND rf.status = 'Aktif'
        WHERE js.scope IS NULL
           OR LOWER(TRIM(rf.name)) IN (SELECT LOWER(TRIM(x)) FROM unnest(js.scope) x)
        GROUP BY va.stage_participation_id, rf.name
    ),
    participant_agg AS (
        SELECT
            sp.id AS stage_participation_id,
            sp.participant_id,
            p.name AS participant_name,
            sp.lottery_number,
            COALESCE(k.name, '-') AS kafilah_name,
            COALESCE(v_stage.branch_id, p.branch_id) AS branch_id,
            COALESCE(b.name, 'Semua Cabang') AS branch_name,
            (
                SELECT COUNT(*) FROM public.assigned_maqras am
                WHERE am.stage_participation_id = sp.id
            )::int AS maqra_count,
            (
                SELECT COUNT(*)
                FROM public.assigned_maqras am
                JOIN valid_assessments va
                  ON va.stage_participation_id = sp.id
                 AND va.assigned_maqra_id = am.id
                WHERE am.stage_participation_id = sp.id
            )::int AS finalized_units_count,
            (
                SELECT COUNT(DISTINCT va.judge_profile_id)
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            )::int AS finalized_judge_count,
            (
                SELECT CASE
                    WHEN COUNT(va.id) = 0 THEN NULL
                    WHEN v_rubric_version_id IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.rubric_fields rf0
                        WHERE rf0.rubric_version_id = v_rubric_version_id AND rf0.status = 'Aktif'
                    ) THEN COALESCE((
                        -- Total = jumlah (rata-rata bidang x bobot), sama dengan cara lembar hakim dihitung.
                        -- Bidang yang belum dinilai hakimnya (peserta belum lengkap) memakai rata-rata semua lembar.
                        -- Bila ada bidang tanpa nilai sama sekali (data lembar tidak lengkap), jangan anggap
                        -- nilai penuh: pakai rata-rata nilai akhir lembar seperti sebelumnya.
                        SELECT CASE
                            WHEN COUNT(*) FILTER (WHERE COALESCE(sfs.field_avg, ufa.field_avg) IS NULL) > 0 THEN NULL
                            ELSE ROUND(GREATEST(0, LEAST(
                                v_starting_score,
                                SUM(ROUND(COALESCE(sfs.field_avg, ufa.field_avg) * COALESCE(rf.weight, 1), 2))
                            )), 2)
                        END
                        FROM public.rubric_fields rf
                        LEFT JOIN scoped_field_scores sfs
                          ON sfs.stage_participation_id = sp.id
                         AND sfs.field_name = rf.name
                        LEFT JOIN LATERAL (
                            SELECT ROUND(AVG(public.get_field_score(va3.field_scores, rf.name)), 2) AS field_avg
                            FROM valid_assessments va3
                            WHERE va3.stage_participation_id = sp.id
                        ) ufa ON true
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                    ), ROUND(AVG(va.final_score)::numeric, 2))
                    ELSE
                        ROUND(AVG(va.final_score)::numeric, 2)
                END
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            ) AS computed_score,
            (
                SELECT COALESCE(
                    jsonb_object_agg(fname, fval) FILTER (WHERE fval IS NOT NULL),
                    '{}'::jsonb
                )
                FROM (
                    SELECT DISTINCT fname
                    FROM (
                        SELECT rf.name AS fname
                        FROM public.rubric_fields rf
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                        UNION
                        SELECT unnest(v_tie_break_fields) AS fname
                    ) fn
                    WHERE fname IS NOT NULL AND TRIM(fname) <> ''
                ) all_fields
                CROSS JOIN LATERAL (
                    SELECT COALESCE(
                        (
                            SELECT sfs.field_avg
                            FROM scoped_field_scores sfs
                            WHERE sfs.stage_participation_id = sp.id
                              AND LOWER(sfs.field_name) = LOWER(all_fields.fname)
                            LIMIT 1
                        ),
                        (
                            SELECT ROUND(AVG(public.get_field_score(va.field_scores, all_fields.fname)), 2)
                            FROM valid_assessments va
                            WHERE va.stage_participation_id = sp.id
                        )
                    ) AS fval
                ) calc
            ) AS field_scores
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          -- Peserta Ditolak tidak ikut peringkat
          AND p.verification_status <> 'Ditolak'
    ),
    participant_vectors AS (
        SELECT
            pa.*,
            (
                pa.maqra_count >= 1
                AND v_required_judge_count >= 1
                AND pa.finalized_units_count = (pa.maqra_count * v_required_judge_count)
            ) AS is_complete,
            CASE
                WHEN pa.computed_score IS NULL THEN NULL::numeric[]
                ELSE ARRAY[pa.computed_score] || COALESCE(
                    ARRAY(
                        SELECT public.get_field_score(pa.field_scores, crit_name)
                        FROM unnest(v_tie_break_fields) WITH ORDINALITY AS t(crit_name, ord)
                        ORDER BY ord ASC
                    ),
                    ARRAY[]::numeric[]
                )
            END AS tie_vector
        FROM participant_agg pa
    ),
    ranked_participants AS (
        SELECT
            pv.*,
            CASE
                WHEN pv.computed_score IS NULL THEN NULL::int
                ELSE (
                    1 + (
                        SELECT COUNT(*)
                        FROM participant_vectors other
                        WHERE other.computed_score IS NOT NULL
                          AND other.participant_id <> pv.participant_id
                          AND public.compare_tie_vectors(other.tie_vector, pv.tie_vector) < 0
                    )
                )::int
            END AS true_rank,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND public.compare_tie_vectors(pv.tie_vector, other.tie_vector) = 0
                )
            END AS is_tied,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND other.computed_score = pv.computed_score
                )
            END AS has_same_total_score
        FROM participant_vectors pv
    ),
    ordered_participants AS (
        SELECT
            rp.*,
            ROW_NUMBER() OVER (
                ORDER BY
                    CASE WHEN rp.computed_score IS NULL THEN 1 ELSE 0 END ASC,
                    rp.true_rank ASC NULLS LAST,
                    rp.lottery_number ASC NULLS LAST,
                    rp.participant_id ASC
            )::int AS display_order
        FROM ranked_participants rp
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'stage_participation_id', op.stage_participation_id,
                'participant_id', op.participant_id,
                'participant_name', op.participant_name,
                'lottery_number', op.lottery_number,
                'kafilah_name', op.kafilah_name,
                'branch_id', op.branch_id,
                'branch_name', op.branch_name,
                'computed_score', op.computed_score,
                'final_score', op.computed_score,
                'field_scores', op.field_scores,
                'tie_vector', to_jsonb(op.tie_vector),
                'rank', op.true_rank,
                'display_order', op.display_order,
                'is_tied', op.is_tied,
                'has_same_total_score', op.has_same_total_score,
                'is_complete', op.is_complete,
                'finalized_judge_count', op.finalized_judge_count,
                'required_judge_count', v_required_judge_count,
                'tie_break_note', CASE
                    WHEN op.is_tied THEN 'Nilai seri identik pada seluruh kriteria bidang (Perlu Keputusan Sidang Pleno / Resolusi Seri)'
                    WHEN op.has_same_total_score THEN 'Diselesaikan melalui urutan tie-break resmi (' || array_to_string(v_tie_break_fields, ' > ') || ')'
                    ELSE NULL
                END
            )
            ORDER BY op.display_order ASC
        ),
        '[]'::jsonb
    ) INTO v_rankings
    FROM ordered_participants op;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'tenant_id', v_stage.tenant_id,
        'branch_id', v_stage.branch_id,
        'qualification_quota', v_stage.qualification_quota,
        'champion_count', COALESCE(v_stage.champion_count, 3),
        'rubric_version_id', v_rubric_version_id,
        'tie_break_order', CASE
            WHEN v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN to_jsonb(v_rule.tie_break_order)
            ELSE to_jsonb(ARRAY['total'] || v_tie_break_fields)
        END,
        'required_judge_count', v_required_judge_count,
        'uncovered_fields', to_jsonb(COALESCE(v_uncovered_fields, ARRAY[]::text[])),
        'all_finalized', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'can_finalize', (
            v_required_judge_count >= 1
            AND COALESCE(array_length(v_uncovered_fields, 1), 0) = 0
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'rankings', v_rankings
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_judge_assessment(p_assessment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_assessment RECORD;
    v_sp RECORD;
    v_stage RECORD;
    v_calc JSONB;
    v_required_units INT;
    v_finalized_units INT;
    v_now TIMESTAMPTZ := now();
    v_allowed_fields TEXT[];
    v_foreign_fields TEXT;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Permintaan tidak memiliki sesi autentikasi.';
    END IF;

    SELECT * INTO v_assessment FROM judge_assessments WHERE id = p_assessment_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Finalisasi ditolak: Lembar penilaian belum diinisialisasi di database.';
    END IF;

    IF v_assessment.judge_profile_id <> v_actor_id THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya hakim pemilik lembar penilaian yang berwenang mengunci nilai.';
    END IF;

    IF NOT is_assigned_judge(v_assessment.tenant_id, v_assessment.stage_participation_id, v_actor_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak terdaftar pada penugasan majelis hakim resmi (judge_assignments) untuk babak dan cabang peserta ini.';
    END IF;

    IF v_assessment.status = 'finalized' OR v_assessment.is_locked THEN
        RAISE EXCEPTION 'Lembar penilaian ini sudah berstatus final dan terkunci.';
    END IF;

    SELECT * INTO v_sp FROM stage_participations WHERE id = v_assessment.stage_participation_id;
    SELECT * INTO v_stage FROM stages WHERE id = v_sp.stage_id;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Finalisasi ditolak: Babak musabaqah ini telah ditutup/disahkan.';
    END IF;

    -- P0-01: Hitung ulang nilai resmi secara otoritatif dari error_counts mentah & rubrik database
    v_calc := calculate_assessment_score_sql(
        v_assessment.tenant_id,
        v_assessment.rubric_version_id,
        COALESCE(v_assessment.error_counts, '{}'::jsonb)
    );

    -- K3: hakim hanya boleh memotong nilai pada bidang tugasnya
    v_allowed_fields := public.get_judge_allowed_fields(v_actor_id, v_assessment.stage_participation_id, v_assessment.rubric_version_id);
    IF v_allowed_fields IS NOT NULL THEN
        SELECT string_agg(fd.key, ', ')
        INTO v_foreign_fields
        FROM jsonb_each_text(COALESCE(v_calc -> 'field_deductions', '{}'::jsonb)) AS fd(key, value)
        WHERE fd.value ~ '^-?[0-9]+(\.[0-9]+)?$'
          AND fd.value::numeric > 0
          AND NOT (fd.key = ANY(v_allowed_fields));
        IF v_foreign_fields IS NOT NULL THEN
            RAISE EXCEPTION 'JUDGE_FIELD_VIOLATION: Lembar ini memuat potongan pada bidang di luar tugas Anda (%). Bidang tugas: %.', v_foreign_fields, array_to_string(v_allowed_fields, ', ');
        END IF;
    END IF;

    -- Aktifkan flag transaksi lokal agar trigger imutabilitas mengizinkan finalisasi & audit resmi
    PERFORM set_config('mtq.rpc_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- Kunci lembar penilaian dan simpan hasil perhitungan server resmi
    UPDATE judge_assessments
    SET status = 'finalized',
        is_locked = true,
        final_score = (v_calc ->> 'final_score')::numeric,
        total_deductions = (v_calc ->> 'total_deductions')::numeric,
        field_scores = (v_calc -> 'field_scores'),
        finalized_at = v_now,
        updated_at = v_now
    WHERE id = p_assessment_id;

    -- Hitung total kombinasi wajib (assigned_maqras x assigned_judges) untuk peserta ini
    SELECT COUNT(*) INTO v_required_units
    FROM assigned_maqras am
    CROSS JOIN (
        SELECT DISTINCT ja.judge_profile_id
        FROM judge_assignments ja
        JOIN participants p ON p.id = v_sp.participant_id
        WHERE ja.tenant_id = v_sp.tenant_id
          AND ja.stage_id = v_sp.stage_id
          AND (ja.branch_id IS NULL OR ja.branch_id = p.branch_id OR ja.branch_id = v_stage.branch_id)
          AND ja.status = 'Aktif'
    ) req_judges
    WHERE am.stage_participation_id = v_sp.id;

    -- Hanya lembar final dari hakim yang saat ini wajib menilai (hakim yang sudah dilepas tidak dihitung)
    SELECT COUNT(*) INTO v_finalized_units
    FROM assigned_maqras am
    JOIN judge_assessments jass
         ON jass.stage_participation_id = am.stage_participation_id
        AND jass.assigned_maqra_id = am.id
        AND jass.status = 'finalized'
        AND jass.is_locked = true
    WHERE am.stage_participation_id = v_sp.id
      AND jass.judge_profile_id IN (
          SELECT ja.judge_profile_id
          FROM judge_assignments ja
          JOIN participants p ON p.id = v_sp.participant_id
          WHERE ja.tenant_id = v_sp.tenant_id
            AND ja.stage_id = v_sp.stage_id
            AND (ja.branch_id IS NULL OR ja.branch_id = p.branch_id OR ja.branch_id = v_stage.branch_id)
            AND ja.status = 'Aktif'
      );

    -- Perbarui status progres stage_participations
    UPDATE stage_participations
    SET status = CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN 'Lengkap'
            WHEN v_finalized_units > 0 THEN 'Menunggu Hakim Lain'
            ELSE 'Berlangsung'
        END,
        finalized_at = CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN v_now
            ELSE finalized_at
        END,
        updated_at = v_now
    WHERE id = v_sp.id;

    SELECT * INTO v_actor FROM profiles WHERE id = v_actor_id;

    INSERT INTO audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_assessment.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Dewan Hakim') || ' (judge)',
        'ASSESSMENT_FINALIZED',
        'Assessment ID: ' || p_assessment_id::text,
        'Finalisasi dan penguncian lembar penilaian dengan nilai akhir ' || (v_calc ->> 'final_score'),
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Lembar penilaian berhasil dikunci dan difinalisasi secara permanen.',
        'participant_stage_status', CASE
            WHEN v_required_units > 0 AND v_finalized_units >= v_required_units THEN 'Lengkap'
            ELSE 'Menunggu Hakim Lain'
        END
    );
END;
$function$;


REVOKE EXECUTE ON FUNCTION public.get_stage_completion_sql(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_stage_completion_sql(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. PEMERIKSAAN DATA LAMA
--    Mengembalikan daftar ketidaksesuaian multi-cabang pada satu tenant. Hanya
--    membaca; tidak mengubah apa pun. Jalankan setelah migrasi:
--      select public.audit_multi_branch_consistency('<tenant_id>');
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_multi_branch_consistency(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_result JSONB;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;
    IF NOT (public.is_superadmin() OR public.is_tenant_admin(p_tenant_id)) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator penyelenggara atau Superadmin yang dapat menjalankan pemeriksaan ini.';
    END IF;

    SELECT jsonb_build_object(
        'peserta_di_babak_cabang_lain', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'kode_peserta', p.participant_code,
                'nama', p.name,
                'cabang_peserta', pb.name,
                'babak', s.name,
                'cabang_babak', sb.name,
                'babak_sudah_disahkan', s.is_finalized,
                'jumlah_lembar_nilai', (SELECT COUNT(*) FROM public.judge_assessments ja WHERE ja.stage_participation_id = sp.id)
            ) ORDER BY pb.name, p.participant_code)
            FROM public.stage_participations sp
            JOIN public.participants p ON p.id = sp.participant_id
            JOIN public.stages s ON s.id = sp.stage_id
            LEFT JOIN public.branches pb ON pb.id = p.branch_id
            LEFT JOIN public.branches sb ON sb.id = s.branch_id
            WHERE sp.tenant_id = p_tenant_id
              AND s.branch_id IS NOT NULL
              AND p.branch_id <> s.branch_id
        ), '[]'::jsonb),
        'penugasan_hakim_di_babak_cabang_lain', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'hakim', pr.name,
                'cabang_penugasan', jb.name,
                'babak', s.name,
                'cabang_babak', sb.name,
                'bidang', ja.judge_field
            ) ORDER BY pr.name)
            FROM public.judge_assignments ja
            JOIN public.stages s ON s.id = ja.stage_id
            LEFT JOIN public.profiles pr ON pr.id = ja.judge_profile_id
            LEFT JOIN public.branches jb ON jb.id = ja.branch_id
            LEFT JOIN public.branches sb ON sb.id = s.branch_id
            WHERE ja.tenant_id = p_tenant_id
              AND ja.status = 'Aktif'
              AND s.branch_id IS NOT NULL
              AND ja.branch_id IS NOT NULL
              AND ja.branch_id <> s.branch_id
        ), '[]'::jsonb),
        'cabang_dengan_lebih_dari_satu_aturan_aktif', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('cabang', COALESCE(x.branch_name, 'Semua Cabang'), 'jumlah_aturan_aktif', x.n))
            FROM (
                SELECT b.name AS branch_name, COUNT(*) AS n
                FROM public.competition_rule_configs crc
                LEFT JOIN public.branches b ON b.id = crc.branch_id
                WHERE crc.tenant_id = p_tenant_id AND crc.status = 'Aktif'
                GROUP BY crc.branch_id, b.name
                HAVING COUNT(*) > 1
            ) x
        ), '[]'::jsonb),
        'cabang_aktif_tanpa_babak', COALESCE((
            SELECT jsonb_agg(b.name ORDER BY b.name)
            FROM public.branches b
            WHERE b.tenant_id = p_tenant_id
              AND b.status = 'Aktif'
              AND NOT EXISTS (
                  SELECT 1 FROM public.stages s
                  WHERE s.tenant_id = b.tenant_id AND (s.branch_id = b.id OR s.branch_id IS NULL)
              )
        ), '[]'::jsonb),
        'cabang_aktif_tanpa_aturan_aktif', COALESCE((
            SELECT jsonb_agg(b.name ORDER BY b.name)
            FROM public.branches b
            WHERE b.tenant_id = p_tenant_id
              AND b.status = 'Aktif'
              AND NOT EXISTS (
                  SELECT 1 FROM public.competition_rule_configs crc
                  WHERE crc.tenant_id = b.tenant_id
                    AND crc.status = 'Aktif'
                    AND (crc.branch_id = b.id OR crc.branch_id IS NULL)
              )
        ), '[]'::jsonb),
        'babak_dengan_peserta_campuran_jenjang', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('cabang', x.branch_name, 'babak', x.stage_name, 'jumlah_jenjang', x.n))
            FROM (
                SELECT b.name AS branch_name, s.name AS stage_name, COUNT(DISTINCT p.level_id) AS n
                FROM public.stage_participations sp
                JOIN public.participants p ON p.id = sp.participant_id
                JOIN public.stages s ON s.id = sp.stage_id
                LEFT JOIN public.branches b ON b.id = s.branch_id
                WHERE sp.tenant_id = p_tenant_id AND p.level_id IS NOT NULL
                GROUP BY s.id, s.name, b.name
                HAVING COUNT(DISTINCT p.level_id) > 1
            ) x
        ), '[]'::jsonb)
    ) INTO v_result;

    RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_multi_branch_consistency(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.audit_multi_branch_consistency(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. HEALTH CHECK: versi skema yang diharapkan
--    Versi lama membandingkan dengan '20261118' secara persis, sehingga sejak migrasi
--    20261119 dijalankan Health Check selalu melaporkan versi skema "critical".
--    Fungsi di bawah identik dengan versi 20261118 kecuali pembanding versi tersebut.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_platform_health()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_latest_version TEXT;
    v_schema_detail JSONB;

    v_unmapped_count INT;
    v_unmapped_detail JSONB;

    v_borrowed_count INT;
    v_borrowed_detail JSONB;

    v_unverified_rubrics_count INT;
    v_unverified_rubrics_detail JSONB;

    v_orphan_tenants_count INT;
    v_orphan_tenants_detail JSONB;

    v_stages_no_judges_count INT;
    v_stages_no_judges_detail JSONB;

    v_pending_verif_count INT;
    v_pending_verif_detail JSONB;

    v_stalled_count INT;
    v_stalled_detail JSONB;

    v_site_missing_count INT;
    v_site_missing_detail JSONB;
BEGIN
    IF NOT public.is_superadmin() THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Superadmin yang dapat menjalankan pemeriksaan kesehatan platform.';
    END IF;

    -- 1. schema_version
    SELECT MAX(version) INTO v_latest_version FROM public.app_schema_versions;
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'version', v.version,
                'applied_at', v.applied_at
            )
            ORDER BY v.version DESC
        ),
        '[]'::jsonb
    ) INTO v_schema_detail
    FROM (
        SELECT version, applied_at
        FROM public.app_schema_versions
        ORDER BY version DESC
        LIMIT 20
    ) v;

    -- 2. unmapped_error_categories
    SELECT COUNT(*)::int INTO v_unmapped_count
    FROM public.error_categories ec
    WHERE ec.status = 'Aktif'
      AND ec.rubric_field_id IS NULL
      AND ec.criterion_id IS NULL
      AND ec.deduction_rule_id IS NULL;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', u.id,
                'code', u.code,
                'name', u.name,
                'tenant_id', u.tenant_id,
                'tenant_name', u.tenant_name
            )
        ),
        '[]'::jsonb
    ) INTO v_unmapped_detail
    FROM (
        SELECT ec.id, ec.code, ec.name, ec.tenant_id, t.name AS tenant_name
        FROM public.error_categories ec
        JOIN public.tenants t ON t.id = ec.tenant_id
        WHERE ec.status = 'Aktif'
          AND ec.rubric_field_id IS NULL
          AND ec.criterion_id IS NULL
          AND ec.deduction_rule_id IS NULL
        ORDER BY t.name ASC, ec.code ASC
        LIMIT 20
    ) u;

    -- 3. borrowed_maqra_sheets
    SELECT COUNT(*)::int INTO v_borrowed_count
    FROM public.judge_assessments ja
    JOIN public.assigned_maqras am ON am.id = ja.assigned_maqra_id
    WHERE am.stage_participation_id <> ja.stage_participation_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'assessment_id', b.id,
                'stage_participation_id', b.stage_participation_id,
                'maqra_stage_participation_id', b.maqra_sp_id,
                'tenant_id', b.tenant_id,
                'tenant_name', b.tenant_name
            )
        ),
        '[]'::jsonb
    ) INTO v_borrowed_detail
    FROM (
        SELECT
            ja.id,
            ja.stage_participation_id,
            am.stage_participation_id AS maqra_sp_id,
            ja.tenant_id,
            t.name AS tenant_name
        FROM public.judge_assessments ja
        JOIN public.assigned_maqras am ON am.id = ja.assigned_maqra_id
        JOIN public.tenants t ON t.id = ja.tenant_id
        WHERE am.stage_participation_id <> ja.stage_participation_id
        ORDER BY ja.created_at DESC
        LIMIT 20
    ) b;

    -- 4. rubrics_without_official_source
    WITH unverified_items AS (
        SELECT
            'rubrik'::text AS jenis,
            rv.code AS identifier,
            rv.name AS item_name,
            COALESCE(NULLIF(TRIM(rv.official_source), ''), 'Belum diisi') AS official_source,
            rv.tenant_id,
            t.name AS tenant_name
        FROM public.rubric_versions rv
        JOIN public.tenants t ON t.id = rv.tenant_id
        WHERE COALESCE(TRIM(rv.official_source), '') = ''
        UNION ALL
        SELECT
            'aturan'::text AS jenis,
            COALESCE(crc.branch_name, 'Cabang') AS identifier,
            'Aturan Kompetisi ' || COALESCE(crc.branch_name, '') AS item_name,
            COALESCE(NULLIF(TRIM(crc.official_source), ''), 'Belum terverifikasi resmi') AS official_source,
            crc.tenant_id,
            t.name AS tenant_name
        FROM public.competition_rule_configs crc
        JOIN public.tenants t ON t.id = crc.tenant_id
        WHERE COALESCE(TRIM(crc.official_source), '') = ''
           OR crc.is_verified_official = false
    )
    SELECT
        COUNT(*)::int,
        COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'jenis', ui.jenis,
                        'identifier', ui.identifier,
                        'name', ui.item_name,
                        'official_source', ui.official_source,
                        'tenant_id', ui.tenant_id,
                        'tenant_name', ui.tenant_name
                    )
                )
                FROM (SELECT * FROM unverified_items LIMIT 20) ui
            ),
            '[]'::jsonb
        )
    INTO v_unverified_rubrics_count, v_unverified_rubrics_detail
    FROM unverified_items;

    -- 5. tenants_without_active_admin
    SELECT COUNT(*)::int INTO v_orphan_tenants_count
    FROM public.tenants t
    WHERE t.status = 'Aktif'
      AND t.id <> '00000000-0000-0000-0000-000000000000'::uuid
      AND NOT EXISTS (
          SELECT 1 FROM public.tenant_memberships tm
          WHERE tm.tenant_id = t.id
            AND tm.role = 'admin'
            AND tm.status = 'Aktif'
      );

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'tenant_id', ot.id,
                'code', ot.code,
                'name', ot.name,
                'event_name', ot.event_name
            )
        ),
        '[]'::jsonb
    ) INTO v_orphan_tenants_detail
    FROM (
        SELECT t.id, t.code, t.name, t.event_name
        FROM public.tenants t
        WHERE t.status = 'Aktif'
          AND t.id <> '00000000-0000-0000-0000-000000000000'::uuid
          AND NOT EXISTS (
              SELECT 1 FROM public.tenant_memberships tm
              WHERE tm.tenant_id = t.id
                AND tm.role = 'admin'
                AND tm.status = 'Aktif'
          )
        ORDER BY t.created_at DESC
        LIMIT 20
    ) ot;

    -- 6. stages_without_judges
    SELECT COUNT(*)::int INTO v_stages_no_judges_count
    FROM public.stages s
    WHERE s.is_finalized = false
      AND EXISTS (
          SELECT 1 FROM public.stage_participations sp
          WHERE sp.stage_id = s.id
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.judge_assignments ja
          WHERE ja.stage_id = s.id
            AND ja.status = 'Aktif'
      );

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'stage_id', sj.id,
                'stage_name', sj.name,
                'tenant_id', sj.tenant_id,
                'tenant_name', sj.tenant_name
            )
        ),
        '[]'::jsonb
    ) INTO v_stages_no_judges_detail
    FROM (
        SELECT s.id, s.name, s.tenant_id, t.name AS tenant_name
        FROM public.stages s
        JOIN public.tenants t ON t.id = s.tenant_id
        WHERE s.is_finalized = false
          AND EXISTS (
              SELECT 1 FROM public.stage_participations sp
              WHERE sp.stage_id = s.id
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.judge_assignments ja
              WHERE ja.stage_id = s.id
                AND ja.status = 'Aktif'
          )
        ORDER BY t.name ASC, s.stage_order ASC
        LIMIT 20
    ) sj;

    -- 7. pending_verifications
    SELECT COUNT(*)::int INTO v_pending_verif_count
    FROM public.participants p
    WHERE p.verification_status = 'Diajukan';

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'tenant_id', pv.tenant_id,
                'tenant_name', pv.tenant_name,
                'pending_count', pv.pending_count
            )
        ),
        '[]'::jsonb
    ) INTO v_pending_verif_detail
    FROM (
        SELECT
            t.id AS tenant_id,
            t.name AS tenant_name,
            COUNT(p.id)::int AS pending_count
        FROM public.participants p
        JOIN public.tenants t ON t.id = p.tenant_id
        WHERE p.verification_status = 'Diajukan'
        GROUP BY t.id, t.name
        ORDER BY COUNT(p.id) DESC
        LIMIT 20
    ) pv;

    -- 8. stalled_assessments
    SELECT COUNT(*)::int INTO v_stalled_count
    FROM public.judge_assessments ja
    WHERE ja.status = 'in_progress'
      AND ja.updated_at < (now() - interval '24 hours');

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'assessment_id', sa.id,
                'judge_name', sa.judge_name,
                'updated_at', sa.updated_at,
                'tenant_id', sa.tenant_id,
                'tenant_name', sa.tenant_name
            )
        ),
        '[]'::jsonb
    ) INTO v_stalled_detail
    FROM (
        SELECT
            ja.id,
            COALESCE(pr.name, 'Dewan Hakim') AS judge_name,
            ja.updated_at,
            ja.tenant_id,
            t.name AS tenant_name
        FROM public.judge_assessments ja
        JOIN public.tenants t ON t.id = ja.tenant_id
        LEFT JOIN public.profiles pr ON pr.id = ja.judge_profile_id
        WHERE ja.status = 'in_progress'
          AND ja.updated_at < (now() - interval '24 hours')
        ORDER BY ja.updated_at ASC
        LIMIT 20
    ) sa;

    -- 9. site_settings_missing
    SELECT COUNT(*)::int INTO v_site_missing_count
    FROM (
        SELECT 1
        WHERE NOT EXISTS (SELECT 1 FROM public.site_settings WHERE id = 'global')
           OR EXISTS (
               SELECT 1 FROM public.site_settings
               WHERE id = 'global'
                 AND (
                     COALESCE(TRIM(site_name), '') = ''
                     OR COALESCE(TRIM(default_title), '') = ''
                     OR COALESCE(TRIM(og_image_url), '') = ''
                 )
           )
    ) sm;

    IF v_site_missing_count > 0 THEN
        v_site_missing_detail := jsonb_build_array(
            jsonb_build_object(
                'id', 'global',
                'issue', 'Baris site_settings belum lengkap atau og_image_url kosong'
            )
        );
    ELSE
        v_site_missing_detail := '[]'::jsonb;
    END IF;

    RETURN jsonb_build_array(
        jsonb_build_object(
            'key', 'schema_version',
            'label', 'Versi Migrasi Skema Database',
            'status', CASE WHEN COALESCE(v_latest_version, '') >= '20261120' THEN 'ok' ELSE 'critical' END,
            'count', CASE WHEN COALESCE(v_latest_version, '') >= '20261120' THEN 0 ELSE 1 END,
            'detail', v_schema_detail,
            'how_to_fix', 'Pastikan seluruh migrasi hingga 20261120_multi_branch_integrity.sql telah dijalankan secara berurutan sesuai panduan di README.md.'
        ),
        jsonb_build_object(
            'key', 'unmapped_error_categories',
            'label', 'Kategori Kesalahan Aktif Tanpa Pemetaan Bidang Rubrik',
            'status', CASE WHEN v_unmapped_count > 0 THEN 'critical' ELSE 'ok' END,
            'count', v_unmapped_count,
            'detail', v_unmapped_detail,
            'how_to_fix', 'Buka menu Master Data & Rubrik pada penyelenggara terkait, lalu petakan setiap kategori kesalahan aktif ke bidang rubrik (rubric_field_id), kriteria, atau aturan potongan.'
        ),
        jsonb_build_object(
            'key', 'borrowed_maqra_sheets',
            'label', 'Lembar Penilaian dengan Maqra Milik Peserta Lain',
            'status', CASE WHEN v_borrowed_count > 0 THEN 'critical' ELSE 'ok' END,
            'count', v_borrowed_count,
            'detail', v_borrowed_detail,
            'how_to_fix', 'Periksa integritas lembar penilaian terkait dan pastikan assigned_maqra_id merujuk pada maqra milik stage_participation_id peserta yang sama.'
        ),
        jsonb_build_object(
            'key', 'rubrics_without_official_source',
            'label', 'Rubrik & Aturan Kompetisi Tanpa Rujukan Resmi',
            'status', CASE WHEN v_unverified_rubrics_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_unverified_rubrics_count,
            'detail', v_unverified_rubrics_detail,
            'how_to_fix', 'Buka Master Data & Rubrik, isi nomor SK/Juknis resmi LPTQ pada kolom official_source, dan tandai is_verified_official = true setelah diverifikasi.'
        ),
        jsonb_build_object(
            'key', 'tenants_without_active_admin',
            'label', 'Penyelenggara Aktif Tanpa Keanggotaan Admin Aktif',
            'status', CASE WHEN v_orphan_tenants_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_orphan_tenants_count,
            'detail', v_orphan_tenants_detail,
            'how_to_fix', 'Buka menu Manajemen Akun di Superadmin, lalu tambahkan atau aktifkan minimal satu akun Admin MTQ untuk penyelenggara tersebut.'
        ),
        jsonb_build_object(
            'key', 'stages_without_judges',
            'label', 'Babak Belum Disahkan Berpeserta Tanpa Penugasan Hakim Aktif',
            'status', CASE WHEN v_stages_no_judges_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_stages_no_judges_count,
            'detail', v_stages_no_judges_detail,
            'how_to_fix', 'Buka menu Manajemen Babak pada penyelenggara terkait dan tugaskan dewan hakim aktif pada babak yang memiliki peserta.'
        ),
        jsonb_build_object(
            'key', 'pending_verifications',
            'label', 'Peserta Berstatus Diajukan (Menunggu Verifikasi Berkas)',
            'status', CASE WHEN v_pending_verif_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_pending_verif_count,
            'detail', v_pending_verif_detail,
            'how_to_fix', 'Buka menu Grup & Peserta MTQ pada penyelenggara terkait untuk memverifikasi atau menolak berkas peserta sebelum undian dimulai.'
        ),
        jsonb_build_object(
            'key', 'stalled_assessments',
            'label', 'Lembar Penilaian In-Progress Lebih dari 24 Jam',
            'status', CASE WHEN v_stalled_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_stalled_count,
            'detail', v_stalled_detail,
            'how_to_fix', 'Buka menu Monitoring Penilaian Dewan Hakim untuk meninjau lembar penilaian yang tertahan lebih dari 24 jam.'
        ),
        jsonb_build_object(
            'key', 'site_settings_missing',
            'label', 'Kelengkapan Pengaturan SEO & Gambar Open Graph Situs',
            'status', CASE WHEN v_site_missing_count > 0 THEN 'warning' ELSE 'ok' END,
            'count', v_site_missing_count,
            'detail', v_site_missing_detail,
            'how_to_fix', 'Buka menu Pengaturan di Superadmin dan pastikan Nama Situs, Judul Bawaan, serta URL Gambar Open Graph (https://) telah terisi.'
        )
    );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.get_platform_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_platform_health() TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. Catat versi skema (dipakai Health Check)
-- -----------------------------------------------------------------------------
INSERT INTO public.app_schema_versions (version)
VALUES ('20261120')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261121 (salinan utuh dari supabase/migrations/20261121_remove_levels_usage.sql)
-- #############################################################################

-- =============================================================================
-- 20261121 — Jenjang tidak dipakai lagi
-- Aman dijalankan berulang (idempotent). Tidak mengubah nilai, lembar penilaian,
-- peringkat, maupun hasil babak.
--
-- Keputusan: golongan dan jenis kelamin menjadi bagian dari nama cabang
-- (mis. "Tilawah Anak Putra"), jadi kolom jenjang terpisah tidak dipakai lagi.
-- Aplikasi sudah berhenti mengisi jenjang. Migrasi ini mengosongkan tautan
-- jenjang pada data lama, supaya:
--   * pencocokan soal dan undian tidak lagi menyaring berdasarkan jenjang
--     (undian server masih membandingkan level_id bila terisi);
--   * impor tidak lagi gagal karena jenjang.
--
-- Struktur tabel tidak diubah: kolom level_id dan tabel levels dibiarkan agar
-- aman. Riwayat undian (lottery_draw_logs) tidak diubah karena bersifat arsip.
--
-- Tambahan: nama, cabang, dan urutan babak dikunci di server setelah babak itu
-- memiliki lembar penilaian; kuota dan jumlah juara dikunci setelah babak disahkan.
-- =============================================================================

UPDATE public.questions SET level_id = NULL WHERE level_id IS NOT NULL;

-- Peserta: penjaga babak/verifikasi tidak terpicu karena hanya level_id yang berubah
UPDATE public.participants SET level_id = NULL WHERE level_id IS NOT NULL;

UPDATE public.judge_assignments
SET level_id = NULL, level_name = NULL
WHERE level_id IS NOT NULL OR level_name IS NOT NULL;

UPDATE public.rubric_versions SET level_id = NULL WHERE level_id IS NOT NULL;

-- Aturan kompetisi: indeks unik per (penyelenggara, cabang, jenjang). Aturan berjenjang
-- hanya dikosongkan bila cabangnya belum punya aturan tanpa jenjang; sisanya dilaporkan.
UPDATE public.competition_rule_configs crc
SET level_id = NULL
WHERE crc.level_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.competition_rule_configs other
      WHERE other.tenant_id = crc.tenant_id
        AND other.id <> crc.id
        AND other.level_id IS NULL
        AND other.branch_id IS NOT DISTINCT FROM crc.branch_id
  )
  AND crc.id = (
      SELECT min(x.id::text)::uuid FROM public.competition_rule_configs x
      WHERE x.tenant_id = crc.tenant_id
        AND x.level_id IS NOT NULL
        AND x.branch_id IS NOT DISTINCT FROM crc.branch_id
  );

DO $$
DECLARE
    v_left INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_left FROM public.competition_rule_configs WHERE level_id IS NOT NULL;
    IF v_left > 0 THEN
        RAISE NOTICE 'Masih ada % aturan kompetisi berjenjang karena cabangnya punya aturan lain. Periksa di Master Data > Aturan Cabang dan arsipkan yang tidak dipakai.', v_left;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- Struktur babak terkunci setelah penilaian dimulai
-- Mengubah nama, cabang, atau urutan babak di tengah lomba memindahkan lembar
-- penilaian ke babak lain. Itu dikunci begitu ada lembar penilaian.
-- Kuota lolos dan jumlah juara masih boleh dikoreksi (tercatat di audit log)
-- sampai babak disahkan; setelah disahkan, keduanya ikut terkunci.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_stage_structure_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF (NEW.name IS DISTINCT FROM OLD.name
        OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
        OR NEW.stage_order IS DISTINCT FROM OLD.stage_order)
       AND EXISTS (
           SELECT 1
           FROM public.judge_assessments ja
           JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
           WHERE sp.stage_id = OLD.id
       ) THEN
        RAISE EXCEPTION 'STAGE_STRUCTURE_LOCKED: Babak "%" sudah memiliki lembar penilaian. Nama, cabang, dan urutan babak tidak dapat diubah lagi.', OLD.name;
    END IF;

    IF OLD.is_finalized = true
       AND (NEW.qualification_quota IS DISTINCT FROM OLD.qualification_quota
            OR NEW.champion_count IS DISTINCT FROM OLD.champion_count) THEN
        RAISE EXCEPTION 'STAGE_STRUCTURE_LOCKED: Babak "%" sudah disahkan. Kuota lolos dan jumlah juara tidak dapat diubah lagi.', OLD.name;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_stage_structure_lock ON public.stages;
CREATE TRIGGER trg_enforce_stage_structure_lock
    BEFORE UPDATE ON public.stages
    FOR EACH ROW EXECUTE FUNCTION public.enforce_stage_structure_lock();

INSERT INTO public.app_schema_versions (version)
VALUES ('20261121')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261122 (salinan utuh dari supabase/migrations/20261122_move_member_and_supervision_log.sql)
-- #############################################################################

-- =============================================================================
-- 20261122 — Pindah pengguna antar-penyelenggara & catatan supervisi Superadmin
-- Aman dijalankan berulang (idempotent). Tidak mengubah data yang sudah ada.
--
-- 1. move_member_to_tenant: "Pindah MTQ" sebelumnya hanya MENAMBAH keanggotaan di
--    penyelenggara tujuan; keanggotaan lama tetap aktif sehingga pengguna masih bisa
--    bekerja di penyelenggara lama dan tampilan kembali ke penyelenggara lama setelah
--    dimuat ulang. Fungsi ini memindahkan dalam satu transaksi:
--      * keanggotaan lama dinonaktifkan (riwayat dan nilai tetap utuh);
--      * penugasan hakim di penyelenggara lama dinonaktifkan;
--      * keanggotaan di penyelenggara tujuan dibuat/diaktifkan dengan peran yang sama;
--      * dicatat di audit log kedua penyelenggara.
--    Ditolak bila hakim masih punya lembar penilaian yang belum final, atau lembar
--    final pada babak yang belum disahkan.
--
-- 2. record_supervision_event: mencatat Superadmin masuk/keluar workspace
--    penyelenggara (Mode Supervisi) beserta alasannya, di audit log penyelenggara itu.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.move_member_to_tenant(
    p_profile_id UUID,
    p_from_tenant_id UUID,
    p_to_tenant_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor RECORD;
    v_profile RECORD;
    v_from RECORD;
    v_from_name TEXT;
    v_to_name TEXT;
    v_pending INT;
    v_released INT := 0;
    v_actor_label TEXT;
    v_reason TEXT := NULLIF(TRIM(COALESCE(p_reason, '')), '');
BEGIN
    IF v_actor_id IS NULL OR NOT public.is_superadmin() THEN
        RAISE EXCEPTION 'MOVE_DENIED: Hanya Superadmin yang dapat memindahkan pengguna antar-penyelenggara.';
    END IF;

    IF p_from_tenant_id IS NULL OR p_to_tenant_id IS NULL OR p_from_tenant_id = p_to_tenant_id THEN
        RAISE EXCEPTION 'MOVE_INVALID: Penyelenggara asal dan tujuan wajib diisi dan harus berbeda.';
    END IF;

    IF p_to_tenant_id = '00000000-0000-0000-0000-000000000000'::uuid THEN
        RAISE EXCEPTION 'MOVE_INVALID: Pengguna tidak dapat dipindahkan ke tenant sistem platform.';
    END IF;

    SELECT name INTO v_to_name FROM public.tenants WHERE id = p_to_tenant_id;
    IF v_to_name IS NULL THEN
        RAISE EXCEPTION 'MOVE_INVALID: Penyelenggara tujuan tidak ditemukan.';
    END IF;
    SELECT name INTO v_from_name FROM public.tenants WHERE id = p_from_tenant_id;

    SELECT * INTO v_profile FROM public.profiles WHERE id = p_profile_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'MOVE_INVALID: Akun pengguna tidak ditemukan.';
    END IF;
    IF v_profile.role = 'superadmin' THEN
        RAISE EXCEPTION 'MOVE_INVALID: Akun Superadmin tidak terikat penyelenggara dan tidak perlu dipindahkan.';
    END IF;

    SELECT * INTO v_from
    FROM public.tenant_memberships
    WHERE tenant_id = p_from_tenant_id AND profile_id = p_profile_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'MOVE_INVALID: Pengguna ini bukan anggota penyelenggara asal.';
    END IF;

    -- Lembar penilaian yang masih dikerjakan
    SELECT COUNT(*) INTO v_pending
    FROM public.judge_assessments ja
    WHERE ja.tenant_id = p_from_tenant_id
      AND ja.judge_profile_id = p_profile_id
      AND ja.status IN ('not_started', 'in_progress');
    IF v_pending > 0 THEN
        RAISE EXCEPTION 'MOVE_BLOCKED: Hakim ini masih memiliki % lembar penilaian yang belum difinalisasi di "%". Selesaikan atau hapus lembar tersebut sebelum memindahkan.', v_pending, COALESCE(v_from_name, 'penyelenggara asal');
    END IF;

    -- Lembar final pada babak yang belum disahkan: nilai peserta masih bergantung pada hakim ini
    IF public.judge_has_finalized_sheets_in_open_stage(p_from_tenant_id, p_profile_id, NULL) THEN
        RAISE EXCEPTION 'MOVE_BLOCKED: Hakim ini sudah memfinalisasi lembar nilai pada babak yang belum disahkan di "%". Pindahkan setelah babak tersebut disahkan.', COALESCE(v_from_name, 'penyelenggara asal');
    END IF;

    -- Penugasan hakim di penyelenggara lama dinonaktifkan
    UPDATE public.judge_assignments
    SET status = 'Nonaktif'
    WHERE tenant_id = p_from_tenant_id
      AND judge_profile_id = p_profile_id
      AND status = 'Aktif';
    GET DIAGNOSTICS v_released = ROW_COUNT;

    UPDATE public.tenant_memberships
    SET status = 'Nonaktif'
    WHERE id = v_from.id;

    INSERT INTO public.tenant_memberships (tenant_id, profile_id, role, judge_category, judge_field, status)
    VALUES (p_to_tenant_id, p_profile_id, v_from.role, v_from.judge_category, v_from.judge_field, 'Aktif')
    ON CONFLICT (tenant_id, profile_id) DO UPDATE
    SET role = EXCLUDED.role,
        judge_category = COALESCE(public.tenant_memberships.judge_category, EXCLUDED.judge_category),
        judge_field = COALESCE(public.tenant_memberships.judge_field, EXCLUDED.judge_field),
        status = 'Aktif';

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
    v_actor_label := COALESCE(v_actor.name, 'Superadmin') || ' (superadmin)';

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);
    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome)
    VALUES
    (
        p_from_tenant_id, v_actor_id, v_actor_label, 'USER_MOVED_OUT',
        'Pengguna: ' || COALESCE(v_profile.name, v_profile.email, p_profile_id::text),
        'Dipindahkan ke "' || v_to_name || '". Keanggotaan di sini dinonaktifkan' ||
            CASE WHEN v_released > 0 THEN '; ' || v_released || ' penugasan hakim dinonaktifkan.' ELSE '.' END,
        v_reason, 'Success'
    ),
    (
        p_to_tenant_id, v_actor_id, v_actor_label, 'USER_MOVED_IN',
        'Pengguna: ' || COALESCE(v_profile.name, v_profile.email, p_profile_id::text),
        'Dipindahkan dari "' || COALESCE(v_from_name, '-') || '" sebagai ' || v_from.role || '.',
        v_reason, 'Success'
    );
    PERFORM set_config('mtq.rpc_audit_active', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'profile_id', p_profile_id,
        'from_tenant_id', p_from_tenant_id,
        'to_tenant_id', p_to_tenant_id,
        'role', v_from.role,
        'released_assignments', v_released,
        'message', 'Pengguna dipindahkan ke "' || v_to_name || '". Keanggotaan lama dinonaktifkan' ||
            CASE WHEN v_released > 0 THEN ' dan ' || v_released || ' penugasan hakim lama dilepas.' ELSE '.' END
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.move_member_to_tenant(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_member_to_tenant(UUID, UUID, UUID, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- Catatan Mode Supervisi
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_supervision_event(
    p_tenant_id UUID,
    p_event TEXT,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor RECORD;
    v_tenant_name TEXT;
    v_event TEXT := UPPER(TRIM(COALESCE(p_event, '')));
    v_reason TEXT := NULLIF(TRIM(COALESCE(p_reason, '')), '');
    v_log_id UUID;
BEGIN
    IF v_actor_id IS NULL OR NOT public.is_superadmin() THEN
        RAISE EXCEPTION 'SUPERVISION_DENIED: Hanya Superadmin yang dapat masuk Mode Supervisi.';
    END IF;

    IF v_event NOT IN ('STARTED', 'ENDED') THEN
        RAISE EXCEPTION 'SUPERVISION_INVALID: Jenis catatan supervisi tidak dikenal.';
    END IF;

    IF v_event = 'STARTED' AND (v_reason IS NULL OR length(v_reason) < 5) THEN
        RAISE EXCEPTION 'SUPERVISION_INVALID: Alasan supervisi wajib diisi (minimal 5 karakter).';
    END IF;

    SELECT name INTO v_tenant_name FROM public.tenants WHERE id = p_tenant_id;
    IF v_tenant_name IS NULL OR p_tenant_id = '00000000-0000-0000-0000-000000000000'::uuid THEN
        RAISE EXCEPTION 'SUPERVISION_INVALID: Penyelenggara tidak ditemukan.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    PERFORM set_config('mtq.rpc_audit_active', 'true', true);
    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome)
    VALUES (
        p_tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Superadmin') || ' (superadmin)',
        'SUPERVISION_' || v_event,
        'Workspace: ' || v_tenant_name,
        CASE WHEN v_event = 'STARTED'
            THEN 'Superadmin masuk Mode Supervisi workspace "' || v_tenant_name || '".'
            ELSE 'Superadmin keluar dari Mode Supervisi workspace "' || v_tenant_name || '".'
        END,
        v_reason,
        'Success'
    )
    RETURNING id INTO v_log_id;
    PERFORM set_config('mtq.rpc_audit_active', 'false', true);

    RETURN jsonb_build_object('success', true, 'audit_log_id', v_log_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_supervision_event(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_supervision_event(UUID, TEXT, TEXT) TO authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261122')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261123 (salinan utuh dari supabase/migrations/20261123_question_stage_branch.sql)
-- #############################################################################

-- =============================================================================
-- 20261123 — Soal harus tertaut ke babak milik cabangnya sendiri
-- Aman dijalankan berulang (idempotent).
--
-- Masalah: soal lama (sebelum babak dicari per cabang) bisa tertaut ke babak
-- bernama sama milik cabang LAIN, misalnya soal "Final" cabang Marhalah
-- Mutawassithah tertaut ke babak Final cabang Marhalah Ibtidaiyyah. Daftar soal
-- di layar undian tetap menampilkannya (menyaring berdasarkan nama babak), tetapi
-- undian server menolaknya: INSUFFICIENT_QUESTION_POOL (tersedia 0).
--
-- Migrasi ini:
--   3a. memindahkan soal seperti itu ke babak bernama sama milik cabangnya sendiri;
--   3b. memasang penjaga: tautan ke babak cabang lain diluruskan otomatis bila
--       cabang soal punya babak bernama sama, dan ditolak bila tidak ada.
-- Hanya kolom stage_id pada soal yang salah tautan yang diubah.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Soal harus tertaut ke babak milik cabangnya sendiri
-- -----------------------------------------------------------------------------

-- 3a. Luruskan data lama: pindahkan ke babak bernama sama di cabang soal itu
UPDATE public.questions q
SET stage_id = own.id
FROM public.stages wrong, public.stages own
WHERE q.stage_id = wrong.id
  AND q.branch_id IS NOT NULL
  AND wrong.branch_id IS NOT NULL
  AND wrong.branch_id <> q.branch_id
  AND own.tenant_id = q.tenant_id
  AND own.branch_id = q.branch_id
  AND own.name = wrong.name;

DO $$
DECLARE
    v_left INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_left
    FROM public.questions q
    JOIN public.stages s ON s.id = q.stage_id
    WHERE q.branch_id IS NOT NULL
      AND s.branch_id IS NOT NULL
      AND s.branch_id <> q.branch_id;
    IF v_left > 0 THEN
        RAISE NOTICE 'Masih ada % soal yang tertaut ke babak cabang lain karena cabangnya belum punya babak bernama sama. Buat babaknya di Master Data > Babak Musabaqah, lalu jalankan migrasi ini sekali lagi.', v_left;
    END IF;
END $$;

-- 3b. Penjaga: tautan ke babak cabang lain diluruskan otomatis bila cabang soal punya
--     babak bernama sama; bila tidak ada, ditolak dengan pesan jelas.
CREATE OR REPLACE FUNCTION public.enforce_question_stage_branch()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_own_stage_id UUID;
    v_branch_name TEXT;
BEGIN
    IF NEW.stage_id IS NULL OR NEW.branch_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id
       AND NEW.branch_id IS NOT DISTINCT FROM OLD.branch_id THEN
        RETURN NEW;
    END IF;

    SELECT s.branch_id, s.name, b.name AS branch_name
    INTO v_stage
    FROM public.stages s
    LEFT JOIN public.branches b ON b.id = s.branch_id
    WHERE s.id = NEW.stage_id;

    IF v_stage.branch_id IS NULL OR v_stage.branch_id = NEW.branch_id THEN
        RETURN NEW;
    END IF;

    SELECT id INTO v_own_stage_id
    FROM public.stages
    WHERE tenant_id = NEW.tenant_id
      AND branch_id = NEW.branch_id
      AND name = v_stage.name
    LIMIT 1;

    IF v_own_stage_id IS NOT NULL THEN
        NEW.stage_id := v_own_stage_id;
        RETURN NEW;
    END IF;

    SELECT name INTO v_branch_name FROM public.branches WHERE id = NEW.branch_id;
    RAISE EXCEPTION 'QUESTION_STAGE_BRANCH_MISMATCH: Soal "%" milik cabang "%", sedangkan babak "%" adalah milik cabang "%". Buat babak "%" untuk cabang "%" terlebih dahulu.',
        NEW.code, COALESCE(v_branch_name, '-'), v_stage.name, COALESCE(v_stage.branch_name, '-'),
        v_stage.name, COALESCE(v_branch_name, '-');
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_question_stage_branch ON public.questions;
CREATE TRIGGER trg_enforce_question_stage_branch
    BEFORE INSERT OR UPDATE ON public.questions
    FOR EACH ROW EXECUTE FUNCTION public.enforce_question_stage_branch();

INSERT INTO public.app_schema_versions (version)
VALUES ('20261123')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261124 (salinan utuh dari supabase/migrations/20261124_completion_per_field.sql)
-- #############################################################################

-- =============================================================================
-- 20261124 — Kelengkapan babak per bidang (bukan per hakim)
-- Aman dijalankan berulang (idempotent). Tidak mengubah data.
--
-- Sebelumnya babak/juara baru bisa disahkan bila SETIAP hakim yang ditugaskan sudah
-- menilai SETIAP peserta. Itu tidak cocok bila dewan hakim dibagi menjadi beberapa tim
-- dalam satu babak (mis. Tim A dan Tim B masing-masing menilai separuh peserta).
--
-- Aturan baru: peserta dianggap lengkap bila untuk setiap maqra dan setiap bidang rubrik
-- aktif sudah ada minimal satu lembar FINAL dari hakim yang memegang bidang itu.
-- Nilai bidang tetap rata-rata dari hakim pemegang bidang yang menilai (perhitungan nilai
-- tidak berubah). Peserta yang terlewat, atau bidangnya belum dinilai, tetap menghalangi
-- pengesahan. Bidang tanpa hakim sama sekali (FIELD_WITHOUT_JUDGE) tetap ditolak.
--
-- Fungsi yang diganti (salinan definisi 20261120 dengan aturan kelengkapan baru):
--   get_stage_completion_sql, compute_stage_rankings, advance_stage_qualifiers
-- Fungsi baru: stage_effective_rubric, stage_participation_field_coverage
-- =============================================================================

-- Rubrik yang berlaku untuk sebuah babak (urutan sama dengan compute_stage_rankings:
-- aturan cabang aktif -> rubrik yang dipakai lembar penilaian -> rubrik aktif cabang)
CREATE OR REPLACE FUNCTION public.stage_effective_rubric(p_stage_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_rubric_version_id UUID;
BEGIN
    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT crc.rubric_version_id INTO v_rubric_version_id
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id OR crc.branch_id IS NULL)
    ORDER BY
        CASE WHEN v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC,
        crc.updated_at DESC,
        crc.created_at DESC
    LIMIT 1;

    IF v_rubric_version_id IS NULL THEN
        SELECT jass.rubric_version_id INTO v_rubric_version_id
        FROM public.stage_participations sp
        JOIN public.judge_assessments jass ON jass.stage_participation_id = sp.id
        WHERE sp.stage_id = p_stage_id AND sp.tenant_id = v_stage.tenant_id
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT rv.id INTO v_rubric_version_id
        FROM public.rubric_versions rv
        WHERE rv.tenant_id = v_stage.tenant_id AND rv.status = 'Aktif'
        ORDER BY CASE WHEN v_stage.branch_id IS NOT NULL AND rv.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC
        LIMIT 1;
    END IF;

    RETURN v_rubric_version_id;
END;
$$;

-- Cakupan penilaian satu peserta pada babaknya:
--   required_units = jumlah maqra x jumlah bidang aktif yang dipegang minimal satu hakim aktif
--                    (x 1 bila rubrik tanpa bidang). Bidang tanpa hakim sama sekali ditangani
--                    terpisah (FIELD_WITHOUT_JUDGE) dan tetap memblokir pengesahan.
--   covered_units  = pasangan (maqra, bidang) yang sudah punya lembar final terkunci dari
--                    hakim aktif babak itu yang memegang bidang tersebut
CREATE OR REPLACE FUNCTION public.stage_participation_field_coverage(
    p_stage_participation_id uuid,
    p_rubric_version_id uuid
)
RETURNS TABLE (required_units integer, covered_units integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sp RECORD;
    v_stage RECORD;
    v_maqra_count INT := 0;
    v_field_count INT := 0;
BEGIN
    SELECT * INTO v_sp FROM public.stage_participations WHERE id = p_stage_participation_id;
    IF NOT FOUND THEN
        required_units := 0;
        covered_units := 0;
        RETURN NEXT;
        RETURN;
    END IF;
    SELECT * INTO v_stage FROM public.stages WHERE id = v_sp.stage_id;

    SELECT COUNT(*) INTO v_maqra_count
    FROM public.assigned_maqras am
    WHERE am.stage_participation_id = v_sp.id;

    WITH active_judges AS (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = v_stage.id
          AND ja.status = 'Aktif'
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
    ),
    judge_scope AS (
        SELECT aj.judge_profile_id,
               public.get_judge_stage_fields(aj.judge_profile_id, v_stage.id, p_rubric_version_id) AS scope
        FROM active_judges aj
    ),
    held_fields AS (
        -- Bidang aktif yang dipegang minimal satu hakim aktif babak ini
        SELECT rf.name
        FROM public.rubric_fields rf
        WHERE p_rubric_version_id IS NOT NULL
          AND rf.rubric_version_id = p_rubric_version_id
          AND rf.status = 'Aktif'
          AND EXISTS (
              SELECT 1 FROM judge_scope js
              WHERE js.scope IS NULL
                 OR LOWER(TRIM(rf.name)) IN (SELECT LOWER(TRIM(x)) FROM unnest(js.scope) x)
          )
    ),
    final_sheets AS (
        SELECT jass.assigned_maqra_id, js.scope
        FROM public.judge_assessments jass
        JOIN judge_scope js ON js.judge_profile_id = jass.judge_profile_id
        JOIN public.assigned_maqras am
          ON am.id = jass.assigned_maqra_id
         AND am.stage_participation_id = v_sp.id
        WHERE jass.stage_participation_id = v_sp.id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    )
    SELECT
        (SELECT COUNT(*)::int FROM held_fields),
        CASE WHEN (SELECT COUNT(*) FROM held_fields) > 0 THEN (
            SELECT COUNT(*)::int
            FROM public.assigned_maqras am
            CROSS JOIN held_fields rf
            WHERE am.stage_participation_id = v_sp.id
              AND EXISTS (
                  SELECT 1 FROM final_sheets fs
                  WHERE fs.assigned_maqra_id = am.id
                    AND (fs.scope IS NULL
                         OR LOWER(TRIM(rf.name)) IN (SELECT LOWER(TRIM(x)) FROM unnest(fs.scope) x))
              )
        ) ELSE (
            SELECT COUNT(*)::int
            FROM public.assigned_maqras am
            WHERE am.stage_participation_id = v_sp.id
              AND EXISTS (SELECT 1 FROM final_sheets fs WHERE fs.assigned_maqra_id = am.id)
        ) END
    INTO v_field_count, covered_units;

    required_units := v_maqra_count * GREATEST(v_field_count, 1);
    covered_units := COALESCE(covered_units, 0);
    RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.stage_effective_rubric(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stage_participation_field_coverage(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_stage_completion_sql(p_stage_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_stage RECORD;
    v_required_judge_count INT := 0;
    v_total_participants INT := 0;
    v_completed_participants INT := 0;
    v_missing_maqra_participants INT := 0;
    v_total_required_units INT := 0;
    v_finalized_units INT := 0;
    v_sp RECORD;
    v_sp_maqra_count INT;
    v_sp_finalized_units INT;
    v_all_complete BOOLEAN := false;
    v_blocking_code TEXT := NULL;
    v_uncovered_fields TEXT[] := ARRAY[]::text[];
    v_rubric_version_id UUID;
    v_cov RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT id, tenant_id, branch_id, name
    INTO v_stage
    FROM public.stages
    WHERE id = p_stage_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'stage_id', p_stage_id,
            'total_participants_count', 0,
            'completed_participants_count', 0,
            'incomplete_participants_count', 0,
            'missing_maqra_participants_count', 0,
            'required_judge_count', 0,
            'total_required_units', 0,
            'finalized_units_count', 0,
            'all_complete', false,
            'blocking_code', 'NO_PARTICIPANTS'
        );
    END IF;

    IF NOT (public.is_superadmin() OR v_stage.tenant_id IN (SELECT public.get_user_tenants())) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki hak akses untuk membaca kelengkapan babak pada tenant lain.';
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id)
    INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = v_stage.id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    FOR v_sp IN
        SELECT sp.id, sp.participant_id
        FROM public.stage_participations sp
        WHERE sp.tenant_id = v_stage.tenant_id
          AND sp.stage_id = v_stage.id
          -- Peserta Ditolak tidak diundi/dinilai: tidak ikut syarat kelengkapan babak
          AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak')
    LOOP
        v_total_participants := v_total_participants + 1;

        SELECT COUNT(*)
        INTO v_sp_maqra_count
        FROM public.assigned_maqras am
        WHERE am.stage_participation_id = v_sp.id;

        IF v_sp_maqra_count = 0 THEN
            v_missing_maqra_participants := v_missing_maqra_participants + 1;
        END IF;

        -- Kelengkapan per bidang: setiap (maqra x bidang) cukup dinilai satu hakim pemegang bidang itu
        IF v_rubric_version_id IS NULL THEN
            v_rubric_version_id := public.stage_effective_rubric(v_stage.id);
        END IF;
        SELECT * INTO v_cov FROM public.stage_participation_field_coverage(v_sp.id, v_rubric_version_id);
        v_total_required_units := v_total_required_units + COALESCE(v_cov.required_units, 0);

        v_sp_finalized_units := COALESCE(v_cov.covered_units, 0);

        v_finalized_units := v_finalized_units + v_sp_finalized_units;

        IF v_sp_maqra_count >= 1
           AND v_required_judge_count >= 1
           AND COALESCE(v_cov.required_units, 0) > 0
           AND v_sp_finalized_units = v_cov.required_units
        THEN
            v_completed_participants := v_completed_participants + 1;
        END IF;
    END LOOP;

    v_uncovered_fields := COALESCE(
        public.get_stage_uncovered_fields(v_stage.id, public.resolve_stage_rubric_by_stage(v_stage.id)),
        ARRAY[]::text[]
    );

    v_all_complete := (
        COALESCE(array_length(v_uncovered_fields, 1), 0) = 0 AND
        v_total_participants > 0
        AND v_required_judge_count > 0
        AND v_missing_maqra_participants = 0
        AND v_completed_participants = v_total_participants
    );

    IF v_total_participants = 0 THEN
        v_blocking_code := 'NO_PARTICIPANTS';
    ELSIF v_required_judge_count = 0 THEN
        v_blocking_code := 'NO_JUDGES';
    ELSIF COALESCE(array_length(v_uncovered_fields, 1), 0) > 0 THEN
        v_blocking_code := 'FIELD_WITHOUT_JUDGE';
    ELSIF v_missing_maqra_participants > 0 THEN
        v_blocking_code := 'NO_MAQRA';
    ELSIF v_completed_participants < v_total_participants THEN
        v_blocking_code := 'INCOMPLETE_ASSESSMENTS';
    END IF;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'total_participants_count', v_total_participants,
        'completed_participants_count', v_completed_participants,
        'incomplete_participants_count', (v_total_participants - v_completed_participants),
        'missing_maqra_participants_count', v_missing_maqra_participants,
        'required_judge_count', v_required_judge_count,
        'total_required_units', v_total_required_units,
        'finalized_units_count', v_finalized_units,
        'all_complete', v_all_complete,
        'blocking_code', v_blocking_code,
        'uncovered_fields', to_jsonb(v_uncovered_fields)
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.advance_stage_qualifiers(p_stage_id uuid, p_next_stage_id uuid, p_qualified_participant_ids uuid[], p_override_reasons jsonb DEFAULT '{}'::jsonb, p_rankings_snapshot jsonb DEFAULT '[]'::jsonb, p_tie_resolution jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_stage RECORD;
    v_next_stage public.stages%ROWTYPE;
    v_override_key TEXT;
    v_override_val TEXT;
    v_participation_count INT;
    v_qualified_count INT;
    v_assigned_judges_count INT;
    v_unassigned_maqra_count INT;
    v_incomplete_count INT;
    v_invalid_participant_count INT;
    v_unjustified_override_count INT;
    v_unresolved_critical_tie_count INT := 0;
    v_computed_data JSONB;
    v_rankings_arr JSONB;
    v_rubric_version_id UUID;
    v_tie_break_rule_used TEXT;
    v_champion_count INT;
    v_authoritative_snapshot JSONB;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Babak ini sudah pernah difinalisasi sebelumnya.';
    END IF;

    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki wewenang administrator pada tenant ini.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    SELECT COUNT(*) INTO v_participation_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak');

    IF v_participation_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Tidak ada peserta terdaftar pada babak ini.';
    END IF;

    v_qualified_count := COALESCE(array_length(p_qualified_participant_ids, 1), 0);
    v_champion_count := GREATEST(1, COALESCE(v_stage.champion_count, 3));

    IF p_next_stage_id IS NOT NULL THEN
        IF v_stage.qualification_quota <= 0 THEN
            RAISE EXCEPTION 'Kuota kelulusan pada babak ini tidak valid.';
        END IF;
        IF v_qualified_count > v_stage.qualification_quota THEN
            RAISE EXCEPTION 'Jumlah peserta yang diloloskan (%) melebihi kuota babak (%).', v_qualified_count, v_stage.qualification_quota;
        END IF;
    END IF;

    IF p_override_reasons IS NOT NULL AND jsonb_typeof(p_override_reasons) = 'object' THEN
        FOR v_override_key, v_override_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_override_reasons)
        LOOP
            IF v_override_val IS NULL OR LENGTH(TRIM(v_override_val)) < 5 THEN
                RAISE EXCEPTION 'Pengesahan babak ditolak: Alasan override manual untuk peserta % wajib diisi minimal 5 karakter.', v_override_key;
            END IF;
        END LOOP;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_assigned_judges_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
      AND ja.status = 'Aktif';

    IF v_assigned_judges_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Belum ada penugasan majelis hakim resmi (judge_assignments) yang aktif pada babak ini.';
    END IF;

    IF v_qualified_count > 0 THEN
        SELECT COUNT(*) INTO v_invalid_participant_count
        FROM unnest(p_qualified_participant_ids) AS q_pid
        LEFT JOIN public.stage_participations sp
               ON sp.participant_id = q_pid
              AND sp.stage_id = p_stage_id
              AND sp.tenant_id = v_stage.tenant_id
        LEFT JOIN public.participants p
               ON p.id = q_pid
              AND p.tenant_id = v_stage.tenant_id
        WHERE sp.id IS NULL
           OR (v_stage.branch_id IS NOT NULL AND p.branch_id <> v_stage.branch_id);

        IF v_invalid_participant_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Terdapat peserta lolos yang tidak terdaftar pada babak atau cabang lomba ini.';
        END IF;
    END IF;

    SELECT COUNT(*) INTO v_unassigned_maqra_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      -- Peserta Ditolak memang tidak diundi, jadi tidak dihitung "belum punya maqra"
      AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak')
      AND NOT EXISTS (
          SELECT 1 FROM public.assigned_maqras am
          WHERE am.stage_participation_id = sp.id
            AND am.tenant_id = v_stage.tenant_id
      );

    IF v_unassigned_maqra_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang belum memiliki penetapan maqra pada babak ini.', v_unassigned_maqra_count;
    END IF;

    -- Bidang tanpa hakim sama sekali dilaporkan lebih dulu (pesan paling jelas)
    IF COALESCE(array_length(public.get_stage_uncovered_fields(p_stage_id, public.stage_effective_rubric(p_stage_id)), 1), 0) > 0 THEN
        RAISE EXCEPTION 'FIELD_WITHOUT_JUDGE: Pengesahan babak ditolak: bidang % belum dipegang hakim mana pun pada babak ini. Tugaskan hakim untuk bidang tersebut, lalu nilai ulang pesertanya.',
            array_to_string(public.get_stage_uncovered_fields(p_stage_id, public.stage_effective_rubric(p_stage_id)), ', ');
    END IF;

    -- Kelengkapan per bidang: setiap peserta (kecuali Ditolak) wajib punya lembar final untuk
    -- setiap (maqra x bidang) dari minimal satu hakim pemegang bidang itu. Tidak harus semua hakim.
    SELECT COUNT(*) INTO v_incomplete_count
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    CROSS JOIN LATERAL public.stage_participation_field_coverage(sp.id, public.stage_effective_rubric(p_stage_id)) cov
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND p.verification_status <> 'Ditolak'
      AND (COALESCE(cov.required_units, 0) = 0 OR cov.covered_units < cov.required_units);

    IF v_incomplete_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang penilaiannya belum difinalisasi untuk semua bidang rubrik. Setiap bidang wajib punya minimal satu lembar final dari hakim pemegang bidang itu.', v_incomplete_count;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT * INTO v_next_stage FROM public.stages WHERE id = p_next_stage_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Babak lanjutan tidak ditemukan.';
        END IF;
        IF v_next_stage.tenant_id <> v_stage.tenant_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian tenant: Babak lanjutan berada pada tenant berbeda.';
        END IF;
        IF v_stage.branch_id IS NOT NULL AND v_next_stage.branch_id IS NOT NULL AND v_next_stage.branch_id <> v_stage.branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Babak lanjutan berada pada cabang lomba berbeda.';
        END IF;
    END IF;

    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    v_computed_data := public.compute_stage_rankings(p_stage_id);
    v_rankings_arr := COALESCE(v_computed_data -> 'rankings', '[]'::jsonb);

    -- Hakim multi-bidang: setiap bidang rubrik wajib dipegang minimal satu hakim
    IF jsonb_array_length(COALESCE(v_computed_data -> 'uncovered_fields', '[]'::jsonb)) > 0 THEN
        RAISE EXCEPTION 'FIELD_WITHOUT_JUDGE: Pengesahan babak ditolak: bidang % belum dipegang hakim mana pun pada babak ini. Tugaskan hakim untuk bidang tersebut, lalu nilai ulang pesertanya.',
            (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_computed_data -> 'uncovered_fields') x);
    END IF;
    v_rubric_version_id := NULLIF(v_computed_data ->> 'rubric_version_id', '')::uuid;
    SELECT COALESCE(string_agg(elem, ' > '), 'total > Tajwid > Lagu > Fashahah')
    INTO v_tie_break_rule_used
    FROM jsonb_array_elements_text(COALESCE(v_computed_data -> 'tie_break_order', '["total","Tajwid","Lagu","Fashahah"]'::jsonb)) AS elem;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    tie_groups AS (
        SELECT
            pr.true_rank,
            COUNT(*) AS group_size,
            MIN(pr.display_order) AS min_order,
            MAX(pr.display_order) AS max_order,
            -- T1: SETIAP peserta dalam kelompok seri wajib punya urutan pleno (bilangan bulat) dan alasan >= 5 karakter
            BOOL_AND(
                p_tie_resolution IS NOT NULL
                AND jsonb_typeof(p_tie_resolution) = 'object'
                AND COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
            ) AS has_tie_resolution,
            BOOL_AND(
                p_override_reasons IS NOT NULL
                AND jsonb_typeof(p_override_reasons) = 'object'
                AND LENGTH(TRIM(COALESCE(p_override_reasons ->> pr.participant_id::text, ''))) >= 5
            ) AS has_override_reason,
            COUNT(DISTINCT CASE
                WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                THEN (p_tie_resolution ->> pr.participant_id::text)::int
            END) AS distinct_positions,
            MIN(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS min_position,
            MAX(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS max_position
        FROM parsed_rankings pr
        WHERE pr.is_tied = true
        GROUP BY pr.true_rank
    )
    SELECT COUNT(*) INTO v_unresolved_critical_tie_count
    FROM tie_groups tg
    WHERE (
        (p_next_stage_id IS NOT NULL AND tg.min_order <= v_stage.qualification_quota AND tg.max_order > v_stage.qualification_quota)
        OR
        (p_next_stage_id IS NULL AND tg.true_rank <= v_champion_count)
    )
    AND NOT (
        tg.has_tie_resolution
        AND tg.has_override_reason
        AND tg.distinct_positions = tg.group_size
        AND tg.min_position = 1
        AND tg.max_position = tg.group_size
    );

    IF v_unresolved_critical_tie_count > 0 THEN
        RAISE EXCEPTION 'UNRESOLVED_CRITICAL_TIE: Pengesahan babak diblokir: Terjadi nilai seri identik pada seluruh kriteria tie-break di batas kuota atau podium juara. Keputusan pleno wajib mencakup SELURUH peserta yang seri dengan urutan unik 1..n (p_tie_resolution) dan alasan minimal 5 karakter untuk setiap peserta (p_override_reasons).';
    END IF;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    resolved_order AS (
        SELECT
            pr.stage_participation_id,
            pr.participant_id,
            pr.computed_score,
            pr.true_rank,
            pr.is_tied,
            ROW_NUMBER() OVER (
                ORDER BY
                    pr.true_rank ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND (p_tie_resolution ->> pr.participant_id::text) ~ '^[0-9]+(\.[0-9]+)?$'
                        THEN (p_tie_resolution ->> pr.participant_id::text)::numeric
                        ELSE NULL
                    END ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND LOWER(COALESCE(p_tie_resolution ->> pr.participant_id::text, '')) IN ('true', 'qualified', 'lolos', 'winner')
                        THEN 0
                        WHEN pr.is_tied AND (pr.participant_id = ANY(p_qualified_participant_ids))
                        THEN 0
                        ELSE 1
                    END ASC,
                    pr.display_order ASC
            )::int AS resolved_rank
        FROM parsed_rankings pr
    )
    UPDATE public.stage_participations sp
    SET final_score = ro.computed_score,
        -- S1: seri yang tidak diputus pleno (di luar posisi kritis) berbagi peringkat yang sama;
        --     nomor undian hanya dipakai untuk urutan tampilan, bukan peringkat resmi
        rank = CASE
            WHEN ro.is_tied
                 AND NOT (COALESCE(p_tie_resolution ->> ro.participant_id::text, '') ~ '^[0-9]+$')
            THEN ro.true_rank
            ELSE ro.resolved_rank
        END
    FROM resolved_order ro
    WHERE sp.id = ro.stage_participation_id;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT COUNT(*) INTO v_unjustified_override_count
        FROM public.stage_participations sp
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          AND (
              (sp.participant_id = ANY(p_qualified_participant_ids) AND sp.rank > v_stage.qualification_quota)
              OR
              (NOT (sp.participant_id = ANY(p_qualified_participant_ids)) AND sp.rank <= v_stage.qualification_quota)
          )
          AND LENGTH(TRIM(COALESCE(p_override_reasons ->> sp.participant_id::text, ''))) < 5;

        IF v_unjustified_override_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Setiap perubahan kelulusan terhadap peringkat kuota (meloloskan di luar kuota atau menggugurkan di dalam kuota) wajib disertai alasan override minimal 5 karakter.';
        END IF;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        UPDATE public.stage_participations sp
        SET is_qualified = (sp.participant_id = ANY(p_qualified_participant_ids)),
            champion_rank = NULL,
            champion_title = NULL,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE WHEN sp.participant_id = ANY(p_qualified_participant_ids) THEN 'Lolos Kuota Peringkat' ELSE 'Tidak Masuk Kuota' END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    ELSE
        UPDATE public.stage_participations sp
        SET is_qualified = false,
            champion_rank = CASE WHEN sp.rank <= v_champion_count THEN sp.rank ELSE NULL END,
            champion_title = CASE WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text ELSE NULL END,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE
                    WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text
                    ELSE 'Finalis Peringkat ' || sp.rank::text
                END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    END IF;

    UPDATE public.participants p
    SET status = CASE
        WHEN p_next_stage_id IS NOT NULL THEN
            CASE WHEN p.id = ANY(p_qualified_participant_ids) THEN 'Menunggu' ELSE 'Gugur' END
        ELSE 'Final'
    END,
    updated_at = v_now
    WHERE p.id IN (
        SELECT participant_id FROM public.stage_participations
        WHERE stage_id = p_stage_id AND tenant_id = v_stage.tenant_id
    );

    IF p_next_stage_id IS NOT NULL AND v_qualified_count > 0 THEN
        INSERT INTO public.stage_participations (
            id,
            tenant_id,
            stage_id,
            participant_id,
            lottery_number,
            status,
            created_at,
            updated_at
        )
        SELECT
            gen_random_uuid(),
            v_stage.tenant_id,
            v_next_stage.id,
            q_pid,
            (SELECT lottery_number FROM public.participants WHERE id = q_pid),
            'Belum Dimulai',
            v_now,
            v_now
        FROM unnest(p_qualified_participant_ids) AS q_pid
        WHERE NOT EXISTS (
            SELECT 1 FROM public.stage_participations sp_exist
            WHERE sp_exist.stage_id = v_next_stage.id
              AND sp_exist.participant_id = q_pid
        );
    END IF;

    UPDATE public.stages
    SET is_finalized = true,
        finalized_at = v_now,
        status = 'Selesai'
    WHERE id = p_stage_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'participant_id', sp.participant_id,
                'participantId', sp.participant_id,
                'participant_name', p.name,
                'participantName', p.name,
                'lottery_number', sp.lottery_number,
                'lotteryNumber', sp.lottery_number,
                'kafilah_name', COALESCE(k.name, '-'),
                'kafilahName', COALESCE(k.name, '-'),
                'branch_id', COALESCE(v_stage.branch_id, p.branch_id),
                'branchId', COALESCE(v_stage.branch_id, p.branch_id),
                'branch_name', COALESCE(b.name, 'Semua Cabang'),
                'branchName', COALESCE(b.name, 'Semua Cabang'),
                'stage_id', p_stage_id,
                'stageId', p_stage_id,
                'stage_name', v_stage.name,
                'stageName', v_stage.name,
                'final_score', sp.final_score,
                'totalScore', sp.final_score,
                'field_scores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'fieldScores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'rank', sp.rank,
                'is_qualified', sp.is_qualified,
                'isQualified', sp.is_qualified,
                'champion_rank', sp.champion_rank,
                'championRank', sp.champion_rank,
                'champion_title', sp.champion_title,
                'championTitle', sp.champion_title,
                'qualification_reason', sp.qualification_reason,
                'reason', sp.qualification_reason,
                'tieBreakResolvedBy', r_elem ->> 'tie_break_note'
            )
            ORDER BY sp.rank ASC, sp.lottery_number ASC
        ),
        '[]'::jsonb
    ) INTO v_authoritative_snapshot
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
    LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
    LEFT JOIN LATERAL (
        SELECT elem
        FROM jsonb_array_elements(v_rankings_arr) AS elem
        WHERE (elem ->> 'participant_id')::uuid = sp.participant_id
        LIMIT 1
    ) r_match(r_elem) ON true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    INSERT INTO public.stage_result_snapshots (
        tenant_id,
        stage_id,
        branch_id,
        quota,
        rubric_version_id,
        tie_break_rule_used,
        finalized_by,
        rankings_snapshot
    )
    VALUES (
        v_stage.tenant_id,
        p_stage_id,
        v_stage.branch_id,
        CASE WHEN p_next_stage_id IS NOT NULL THEN v_stage.qualification_quota ELSE v_champion_count END,
        v_rubric_version_id,
        v_tie_break_rule_used,
        v_actor_id,
        v_authoritative_snapshot
    )
    ON CONFLICT (tenant_id, stage_id) DO NOTHING;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_FINALIZED',
        'Stage: ' || v_stage.name || ' (ID: ' || p_stage_id::text || ')',
        CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Pengesahan resmi babak ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' peserta diloloskan ke ' || COALESCE(v_next_stage.name, 'Babak Lanjutan')
            ELSE
                'Pengesahan resmi hasil kejuaraan babak final ' || v_stage.name || ' dengan ' || LEAST(v_participation_count, v_champion_count)::text || ' juara ditetapkan.'
        END,
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Babak berhasil disahkan secara resmi dan peserta lolos telah dipindahkan.',
        'qualified_count', v_qualified_count,
        'champion_count', CASE WHEN p_next_stage_id IS NULL THEN LEAST(v_participation_count, v_champion_count) ELSE 0 END,
        'next_stage_id', p_next_stage_id
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.compute_stage_rankings(p_stage_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_stage RECORD;
    v_rule RECORD;
    v_has_rule BOOLEAN := false;
    v_active_rules_count INT := 0;
    v_tie_break_fields TEXT[];
    v_rubric_version_id UUID := NULL;
    v_has_custom_weights BOOLEAN := false;
    v_required_judge_count INT := 0;
    v_rankings JSONB := '[]'::jsonb;
    v_starting_score NUMERIC := 100.00;
    v_uncovered_fields TEXT[] := ARRAY[]::text[];
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    -- T8: peringkat sementara hanya untuk admin/superadmin (menjaga independensi dewan hakim sebelum pleno)
    IF NOT (public.is_superadmin() OR public.is_tenant_admin(v_stage.tenant_id)) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Peringkat sementara hanya dapat dilihat Administrator penyelenggara.';
    END IF;

    SELECT COUNT(*) INTO v_active_rules_count
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (
          (v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id)
          OR (v_stage.branch_id IS NULL AND crc.branch_id IS NULL)
      );

    IF v_active_rules_count > 1 THEN
        RAISE EXCEPTION 'Konflik konfigurasi aturan kompetisi: Ditemukan % aturan berstatus Aktif untuk cabang pada babak ini.', v_active_rules_count;
    END IF;

    SELECT * INTO v_rule
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id OR crc.branch_id IS NULL)
    ORDER BY
        CASE WHEN v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC,
        crc.updated_at DESC,
        crc.created_at DESC
    LIMIT 1;

    v_has_rule := FOUND;

    IF v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN
        SELECT COALESCE(
            ARRAY(
                SELECT TRIM(elem)
                FROM unnest(v_rule.tie_break_order) WITH ORDINALITY AS t(elem, ord)
                WHERE LOWER(TRIM(elem)) <> 'total' AND TRIM(elem) <> ''
                ORDER BY ord ASC
            ),
            ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara']
        ) INTO v_tie_break_fields;
        v_rubric_version_id := v_rule.rubric_version_id;
    ELSE
        v_tie_break_fields := ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara'];
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT jass.rubric_version_id INTO v_rubric_version_id
        FROM public.stage_participations sp
        JOIN public.judge_assessments jass ON jass.stage_participation_id = sp.id
        WHERE sp.stage_id = p_stage_id AND sp.tenant_id = v_stage.tenant_id
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT rv.id INTO v_rubric_version_id
        FROM public.rubric_versions rv
        WHERE rv.tenant_id = v_stage.tenant_id AND rv.status = 'Aktif'
        ORDER BY CASE WHEN v_stage.branch_id IS NOT NULL AND rv.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.rubric_fields rf
            WHERE rf.rubric_version_id = v_rubric_version_id
              AND rf.status = 'Aktif'
              AND COALESCE(rf.weight, 1) <> 1
        ) INTO v_has_custom_weights;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT COALESCE(rv.starting_score, 100.00) INTO v_starting_score
        FROM public.rubric_versions rv WHERE rv.id = v_rubric_version_id;
        v_uncovered_fields := public.get_stage_uncovered_fields(p_stage_id, v_rubric_version_id);
    END IF;

    WITH active_judges AS (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND ja.status = 'Aktif'
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
    ),
    valid_assessments AS (
        SELECT jass.*
        FROM public.judge_assessments jass
        JOIN active_judges aj ON aj.judge_profile_id = jass.judge_profile_id
        -- K2: hanya lembar yang memakai maqra milik peserta itu sendiri
        JOIN public.assigned_maqras am_own
          ON am_own.id = jass.assigned_maqra_id
         AND am_own.stage_participation_id = jass.stage_participation_id
        WHERE jass.tenant_id = v_stage.tenant_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    ),
    -- Hakim multi-bidang: cakupan bidang tiap hakim (NULL = semua bidang)
    judge_scope AS (
        SELECT aj.judge_profile_id,
               public.get_judge_stage_fields(aj.judge_profile_id, p_stage_id, v_rubric_version_id) AS scope
        FROM active_judges aj
    ),
    -- Nilai bidang per peserta: rata-rata HANYA dari hakim yang memegang bidang itu
    scoped_field_scores AS (
        SELECT va.stage_participation_id,
               rf.name AS field_name,
               ROUND(AVG(public.get_field_score(va.field_scores, rf.name)), 2) AS field_avg
        FROM valid_assessments va
        JOIN judge_scope js ON js.judge_profile_id = va.judge_profile_id
        JOIN public.rubric_fields rf
          ON rf.rubric_version_id = v_rubric_version_id
         AND rf.status = 'Aktif'
        WHERE js.scope IS NULL
           OR LOWER(TRIM(rf.name)) IN (SELECT LOWER(TRIM(x)) FROM unnest(js.scope) x)
        GROUP BY va.stage_participation_id, rf.name
    ),
    participant_agg AS (
        SELECT
            sp.id AS stage_participation_id,
            sp.participant_id,
            p.name AS participant_name,
            sp.lottery_number,
            COALESCE(k.name, '-') AS kafilah_name,
            COALESCE(v_stage.branch_id, p.branch_id) AS branch_id,
            COALESCE(b.name, 'Semua Cabang') AS branch_name,
            (
                SELECT COUNT(*) FROM public.assigned_maqras am
                WHERE am.stage_participation_id = sp.id
            )::int AS maqra_count,
            (
                SELECT COUNT(*)
                FROM public.assigned_maqras am
                JOIN valid_assessments va
                  ON va.stage_participation_id = sp.id
                 AND va.assigned_maqra_id = am.id
                WHERE am.stage_participation_id = sp.id
            )::int AS finalized_units_count,
            (
                SELECT COUNT(DISTINCT va.judge_profile_id)
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            )::int AS finalized_judge_count,
            cov.required_units AS coverage_required_units,
            cov.covered_units AS coverage_covered_units,
            (
                SELECT CASE
                    WHEN COUNT(va.id) = 0 THEN NULL
                    WHEN v_rubric_version_id IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.rubric_fields rf0
                        WHERE rf0.rubric_version_id = v_rubric_version_id AND rf0.status = 'Aktif'
                    ) THEN COALESCE((
                        -- Total = jumlah (rata-rata bidang x bobot), sama dengan cara lembar hakim dihitung.
                        -- Bidang yang belum dinilai hakimnya (peserta belum lengkap) memakai rata-rata semua lembar.
                        -- Bila ada bidang tanpa nilai sama sekali (data lembar tidak lengkap), jangan anggap
                        -- nilai penuh: pakai rata-rata nilai akhir lembar seperti sebelumnya.
                        SELECT CASE
                            WHEN COUNT(*) FILTER (WHERE COALESCE(sfs.field_avg, ufa.field_avg) IS NULL) > 0 THEN NULL
                            ELSE ROUND(GREATEST(0, LEAST(
                                v_starting_score,
                                SUM(ROUND(COALESCE(sfs.field_avg, ufa.field_avg) * COALESCE(rf.weight, 1), 2))
                            )), 2)
                        END
                        FROM public.rubric_fields rf
                        LEFT JOIN scoped_field_scores sfs
                          ON sfs.stage_participation_id = sp.id
                         AND sfs.field_name = rf.name
                        LEFT JOIN LATERAL (
                            SELECT ROUND(AVG(public.get_field_score(va3.field_scores, rf.name)), 2) AS field_avg
                            FROM valid_assessments va3
                            WHERE va3.stage_participation_id = sp.id
                        ) ufa ON true
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                    ), ROUND(AVG(va.final_score)::numeric, 2))
                    ELSE
                        ROUND(AVG(va.final_score)::numeric, 2)
                END
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            ) AS computed_score,
            (
                SELECT COALESCE(
                    jsonb_object_agg(fname, fval) FILTER (WHERE fval IS NOT NULL),
                    '{}'::jsonb
                )
                FROM (
                    SELECT DISTINCT fname
                    FROM (
                        SELECT rf.name AS fname
                        FROM public.rubric_fields rf
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                        UNION
                        SELECT unnest(v_tie_break_fields) AS fname
                    ) fn
                    WHERE fname IS NOT NULL AND TRIM(fname) <> ''
                ) all_fields
                CROSS JOIN LATERAL (
                    SELECT COALESCE(
                        (
                            SELECT sfs.field_avg
                            FROM scoped_field_scores sfs
                            WHERE sfs.stage_participation_id = sp.id
                              AND LOWER(sfs.field_name) = LOWER(all_fields.fname)
                            LIMIT 1
                        ),
                        (
                            SELECT ROUND(AVG(public.get_field_score(va.field_scores, all_fields.fname)), 2)
                            FROM valid_assessments va
                            WHERE va.stage_participation_id = sp.id
                        )
                    ) AS fval
                ) calc
            ) AS field_scores
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        CROSS JOIN LATERAL public.stage_participation_field_coverage(sp.id, v_rubric_version_id) cov
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          -- Peserta Ditolak tidak ikut peringkat
          AND p.verification_status <> 'Ditolak'
    ),
    participant_vectors AS (
        SELECT
            pa.*,
            (
                -- Lengkap = setiap (maqra x bidang) sudah punya lembar final dari hakim pemegang bidang itu.
                -- Tidak harus dinilai semua hakim (mis. dua tim juri dalam satu babak).
                pa.maqra_count >= 1
                AND v_required_judge_count >= 1
                AND COALESCE(pa.coverage_required_units, 0) > 0
                AND pa.coverage_covered_units = pa.coverage_required_units
            ) AS is_complete,
            CASE
                WHEN pa.computed_score IS NULL THEN NULL::numeric[]
                ELSE ARRAY[pa.computed_score] || COALESCE(
                    ARRAY(
                        SELECT public.get_field_score(pa.field_scores, crit_name)
                        FROM unnest(v_tie_break_fields) WITH ORDINALITY AS t(crit_name, ord)
                        ORDER BY ord ASC
                    ),
                    ARRAY[]::numeric[]
                )
            END AS tie_vector
        FROM participant_agg pa
    ),
    ranked_participants AS (
        SELECT
            pv.*,
            CASE
                WHEN pv.computed_score IS NULL THEN NULL::int
                ELSE (
                    1 + (
                        SELECT COUNT(*)
                        FROM participant_vectors other
                        WHERE other.computed_score IS NOT NULL
                          AND other.participant_id <> pv.participant_id
                          AND public.compare_tie_vectors(other.tie_vector, pv.tie_vector) < 0
                    )
                )::int
            END AS true_rank,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND public.compare_tie_vectors(pv.tie_vector, other.tie_vector) = 0
                )
            END AS is_tied,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND other.computed_score = pv.computed_score
                )
            END AS has_same_total_score
        FROM participant_vectors pv
    ),
    ordered_participants AS (
        SELECT
            rp.*,
            ROW_NUMBER() OVER (
                ORDER BY
                    CASE WHEN rp.computed_score IS NULL THEN 1 ELSE 0 END ASC,
                    rp.true_rank ASC NULLS LAST,
                    rp.lottery_number ASC NULLS LAST,
                    rp.participant_id ASC
            )::int AS display_order
        FROM ranked_participants rp
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'stage_participation_id', op.stage_participation_id,
                'participant_id', op.participant_id,
                'participant_name', op.participant_name,
                'lottery_number', op.lottery_number,
                'kafilah_name', op.kafilah_name,
                'branch_id', op.branch_id,
                'branch_name', op.branch_name,
                'computed_score', op.computed_score,
                'final_score', op.computed_score,
                'field_scores', op.field_scores,
                'tie_vector', to_jsonb(op.tie_vector),
                'rank', op.true_rank,
                'display_order', op.display_order,
                'is_tied', op.is_tied,
                'has_same_total_score', op.has_same_total_score,
                'is_complete', op.is_complete,
                'finalized_judge_count', op.finalized_judge_count,
                'required_units', op.coverage_required_units,
                'covered_units', op.coverage_covered_units,
                'required_judge_count', v_required_judge_count,
                'tie_break_note', CASE
                    WHEN op.is_tied THEN 'Nilai seri identik pada seluruh kriteria bidang (Perlu Keputusan Sidang Pleno / Resolusi Seri)'
                    WHEN op.has_same_total_score THEN 'Diselesaikan melalui urutan tie-break resmi (' || array_to_string(v_tie_break_fields, ' > ') || ')'
                    ELSE NULL
                END
            )
            ORDER BY op.display_order ASC
        ),
        '[]'::jsonb
    ) INTO v_rankings
    FROM ordered_participants op;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'tenant_id', v_stage.tenant_id,
        'branch_id', v_stage.branch_id,
        'qualification_quota', v_stage.qualification_quota,
        'champion_count', COALESCE(v_stage.champion_count, 3),
        'rubric_version_id', v_rubric_version_id,
        'tie_break_order', CASE
            WHEN v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN to_jsonb(v_rule.tie_break_order)
            ELSE to_jsonb(ARRAY['total'] || v_tie_break_fields)
        END,
        'required_judge_count', v_required_judge_count,
        'uncovered_fields', to_jsonb(COALESCE(v_uncovered_fields, ARRAY[]::text[])),
        'all_finalized', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'can_finalize', (
            v_required_judge_count >= 1
            AND COALESCE(array_length(v_uncovered_fields, 1), 0) = 0
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'rankings', v_rankings
    );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.get_stage_completion_sql(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_stage_completion_sql(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) TO authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261124')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261126 (salinan utuh dari supabase/migrations/20261126_combined_champion_score.sql)
-- #############################################################################

-- =============================================================================
-- 20261126 — Nilai Juara Gabungan per babak
-- Aman dijalankan berulang (idempotent). Tidak mengubah data peserta atau nilai.
--
-- Babak setelah Penyisihan boleh memakai gabungan nilai beberapa babak, misalnya
-- Penyisihan x1 + Final x2. Nilai gabungan = jumlah (nilai babak x bobot) / jumlah bobot,
-- sehingga tetap berskala 100. Nilai babak sebelumnya diambil dari snapshot hasil resmi
-- (stage_result_snapshots) babak tersebut, jadi babak sumber wajib sudah disahkan.
-- Peringkat, kelulusan, dan juara memakai nilai gabungan. Bila nilai gabungan sama,
-- nilai babak ini yang lebih tinggi didahulukan, lalu urutan tie-break bidang yang berlaku.
-- Babak tanpa konfigurasi tetap memakai nilai babak itu sendiri (perilaku lama).
--
-- Perubahan:
--   1. Kolom stages.combined_scoring (JSONB, null = tidak memakai nilai gabungan), contoh:
--      {"self_weight": 2, "sources": [{"stage_id": "<id babak Penyisihan>", "weight": 1}]}
--      Divalidasi trigger: babak sumber harus di penyelenggara & cabang yang sama dengan urutan
--      lebih awal, bobot > 0 dan <= 100. Terkunci setelah babak disahkan.
--   2. compute_stage_rankings_base = salinan utuh compute_stage_rankings versi 20261124.
--   3. compute_stage_rankings = base + nilai juara gabungan (keluaran tambahan: stage_score,
--      combined_score, combined_components, combined_missing, dan objek combined_scoring).
--      Bila memakai nilai gabungan, computed_score/final_score berisi nilai gabungan.
--   4. advance_stage_qualifiers = salinan 20261124 + tolak bila babak sumber belum disahkan
--      (COMBINED_SOURCE_NOT_RATIFIED), snapshot menyimpan stage_score dan rincian gabungan,
--      log audit mencatat rumus nilai gabungan.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Kolom konfigurasi + validasi + kunci setelah disahkan
-- -----------------------------------------------------------------------------
ALTER TABLE public.stages ADD COLUMN IF NOT EXISTS combined_scoring JSONB;

COMMENT ON COLUMN public.stages.combined_scoring IS
    'Nilai juara gabungan: {"self_weight": n, "sources": [{"stage_id": uuid, "weight": n}]}. NULL = nilai babak ini saja.';

CREATE OR REPLACE FUNCTION public.enforce_stage_combined_scoring()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_src JSONB;
    v_src_stage public.stages%ROWTYPE;
    v_src_id UUID;
    v_weight NUMERIC;
    v_self_weight NUMERIC;
    v_seen UUID[] := ARRAY[]::uuid[];
    v_clean JSONB := '[]'::jsonb;
BEGIN
    IF NEW.combined_scoring IS NOT NULL AND jsonb_typeof(NEW.combined_scoring) = 'null' THEN
        NEW.combined_scoring := NULL;
    END IF;

    IF NEW.combined_scoring IS NOT NULL THEN
        IF jsonb_typeof(NEW.combined_scoring) <> 'object'
           OR jsonb_typeof(COALESCE(NEW.combined_scoring -> 'sources', '[]'::jsonb)) <> 'array' THEN
            RAISE EXCEPTION 'COMBINED_SCORING_INVALID: Format nilai juara gabungan tidak valid.';
        END IF;

        FOR v_src IN SELECT value FROM jsonb_array_elements(COALESCE(NEW.combined_scoring -> 'sources', '[]'::jsonb))
        LOOP
            BEGIN
                v_src_id := NULLIF(v_src ->> 'stage_id', '')::uuid;
                v_weight := (v_src ->> 'weight')::numeric;
            EXCEPTION WHEN others THEN
                RAISE EXCEPTION 'COMBINED_SCORING_INVALID: Babak sumber atau bobot nilai juara gabungan tidak valid.';
            END;
            IF v_src_id IS NULL THEN
                RAISE EXCEPTION 'COMBINED_SCORING_INVALID: Babak sumber nilai juara gabungan wajib diisi.';
            END IF;
            IF v_weight IS NULL OR v_weight <= 0 OR v_weight > 100 OR ROUND(v_weight, 2) <> v_weight THEN
                RAISE EXCEPTION 'COMBINED_SCORING_INVALID: Bobot nilai juara gabungan harus lebih dari 0 dan paling besar 100 (maksimal 2 desimal).';
            END IF;
            IF v_src_id = NEW.id OR v_src_id = ANY(v_seen) THEN
                RAISE EXCEPTION 'COMBINED_SCORING_INVALID: Babak sumber nilai juara gabungan tidak boleh ganda atau babak itu sendiri.';
            END IF;
            SELECT * INTO v_src_stage FROM public.stages WHERE id = v_src_id;
            IF NOT FOUND
               OR v_src_stage.tenant_id <> NEW.tenant_id
               OR v_src_stage.branch_id IS DISTINCT FROM NEW.branch_id
               OR COALESCE(v_src_stage.stage_order, 0) >= COALESCE(NEW.stage_order, 0) THEN
                RAISE EXCEPTION 'COMBINED_SCORING_INVALID: Nilai juara gabungan hanya boleh memakai babak sebelumnya (urutan lebih awal) di cabang yang sama.';
            END IF;
            v_seen := v_seen || v_src_id;
            v_clean := v_clean || jsonb_build_array(jsonb_build_object('stage_id', v_src_id, 'weight', v_weight));
        END LOOP;

        IF jsonb_array_length(v_clean) = 0 THEN
            NEW.combined_scoring := NULL;
        ELSE
            BEGIN
                v_self_weight := COALESCE((NEW.combined_scoring ->> 'self_weight')::numeric, 1);
            EXCEPTION WHEN others THEN
                RAISE EXCEPTION 'COMBINED_SCORING_INVALID: Bobot babak ini tidak valid.';
            END;
            IF v_self_weight <= 0 OR v_self_weight > 100 OR ROUND(v_self_weight, 2) <> v_self_weight THEN
                RAISE EXCEPTION 'COMBINED_SCORING_INVALID: Bobot babak ini harus lebih dari 0 dan paling besar 100 (maksimal 2 desimal).';
            END IF;
            NEW.combined_scoring := jsonb_build_object('self_weight', v_self_weight, 'sources', v_clean);
        END IF;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.is_finalized = true
       AND NEW.combined_scoring IS DISTINCT FROM OLD.combined_scoring THEN
        RAISE EXCEPTION 'STAGE_STRUCTURE_LOCKED: Babak "%" sudah disahkan. Nilai juara gabungan tidak dapat diubah lagi.', OLD.name;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_stage_combined_scoring ON public.stages;
CREATE TRIGGER trg_enforce_stage_combined_scoring
    BEFORE INSERT OR UPDATE OF combined_scoring, stage_order, branch_id ON public.stages
    FOR EACH ROW EXECUTE FUNCTION public.enforce_stage_combined_scoring();

-- -----------------------------------------------------------------------------
-- 2. Perhitungan dasar (salinan utuh compute_stage_rankings 20261124, hanya namanya berbeda)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_stage_rankings_base(p_stage_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_stage RECORD;
    v_rule RECORD;
    v_has_rule BOOLEAN := false;
    v_active_rules_count INT := 0;
    v_tie_break_fields TEXT[];
    v_rubric_version_id UUID := NULL;
    v_has_custom_weights BOOLEAN := false;
    v_required_judge_count INT := 0;
    v_rankings JSONB := '[]'::jsonb;
    v_starting_score NUMERIC := 100.00;
    v_uncovered_fields TEXT[] := ARRAY[]::text[];
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    -- T8: peringkat sementara hanya untuk admin/superadmin (menjaga independensi dewan hakim sebelum pleno)
    IF NOT (public.is_superadmin() OR public.is_tenant_admin(v_stage.tenant_id)) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Peringkat sementara hanya dapat dilihat Administrator penyelenggara.';
    END IF;

    SELECT COUNT(*) INTO v_active_rules_count
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (
          (v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id)
          OR (v_stage.branch_id IS NULL AND crc.branch_id IS NULL)
      );

    IF v_active_rules_count > 1 THEN
        RAISE EXCEPTION 'Konflik konfigurasi aturan kompetisi: Ditemukan % aturan berstatus Aktif untuk cabang pada babak ini.', v_active_rules_count;
    END IF;

    SELECT * INTO v_rule
    FROM public.competition_rule_configs crc
    WHERE crc.tenant_id = v_stage.tenant_id
      AND crc.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR crc.branch_id = v_stage.branch_id OR crc.branch_id IS NULL)
    ORDER BY
        CASE WHEN v_stage.branch_id IS NOT NULL AND crc.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC,
        crc.updated_at DESC,
        crc.created_at DESC
    LIMIT 1;

    v_has_rule := FOUND;

    IF v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN
        SELECT COALESCE(
            ARRAY(
                SELECT TRIM(elem)
                FROM unnest(v_rule.tie_break_order) WITH ORDINALITY AS t(elem, ord)
                WHERE LOWER(TRIM(elem)) <> 'total' AND TRIM(elem) <> ''
                ORDER BY ord ASC
            ),
            ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara']
        ) INTO v_tie_break_fields;
        v_rubric_version_id := v_rule.rubric_version_id;
    ELSE
        v_tie_break_fields := ARRAY['Tajwid', 'Lagu', 'Fashahah', 'Suara'];
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT jass.rubric_version_id INTO v_rubric_version_id
        FROM public.stage_participations sp
        JOIN public.judge_assessments jass ON jass.stage_participation_id = sp.id
        WHERE sp.stage_id = p_stage_id AND sp.tenant_id = v_stage.tenant_id
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NULL THEN
        SELECT rv.id INTO v_rubric_version_id
        FROM public.rubric_versions rv
        WHERE rv.tenant_id = v_stage.tenant_id AND rv.status = 'Aktif'
        ORDER BY CASE WHEN v_stage.branch_id IS NOT NULL AND rv.branch_id = v_stage.branch_id THEN 0 ELSE 1 END ASC
        LIMIT 1;
    END IF;

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.rubric_fields rf
            WHERE rf.rubric_version_id = v_rubric_version_id
              AND rf.status = 'Aktif'
              AND COALESCE(rf.weight, 1) <> 1
        ) INTO v_has_custom_weights;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_required_judge_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND ja.status = 'Aktif'
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id);

    IF v_rubric_version_id IS NOT NULL THEN
        SELECT COALESCE(rv.starting_score, 100.00) INTO v_starting_score
        FROM public.rubric_versions rv WHERE rv.id = v_rubric_version_id;
        v_uncovered_fields := public.get_stage_uncovered_fields(p_stage_id, v_rubric_version_id);
    END IF;

    WITH active_judges AS (
        SELECT DISTINCT ja.judge_profile_id
        FROM public.judge_assignments ja
        JOIN public.tenant_memberships tm
          ON tm.tenant_id = ja.tenant_id
         AND tm.profile_id = ja.judge_profile_id
         AND tm.status = 'Aktif'
        WHERE ja.tenant_id = v_stage.tenant_id
          AND ja.stage_id = p_stage_id
          AND ja.status = 'Aktif'
          AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
    ),
    valid_assessments AS (
        SELECT jass.*
        FROM public.judge_assessments jass
        JOIN active_judges aj ON aj.judge_profile_id = jass.judge_profile_id
        -- K2: hanya lembar yang memakai maqra milik peserta itu sendiri
        JOIN public.assigned_maqras am_own
          ON am_own.id = jass.assigned_maqra_id
         AND am_own.stage_participation_id = jass.stage_participation_id
        WHERE jass.tenant_id = v_stage.tenant_id
          AND jass.status = 'finalized'
          AND jass.is_locked = true
    ),
    -- Hakim multi-bidang: cakupan bidang tiap hakim (NULL = semua bidang)
    judge_scope AS (
        SELECT aj.judge_profile_id,
               public.get_judge_stage_fields(aj.judge_profile_id, p_stage_id, v_rubric_version_id) AS scope
        FROM active_judges aj
    ),
    -- Nilai bidang per peserta: rata-rata HANYA dari hakim yang memegang bidang itu
    scoped_field_scores AS (
        SELECT va.stage_participation_id,
               rf.name AS field_name,
               ROUND(AVG(public.get_field_score(va.field_scores, rf.name)), 2) AS field_avg
        FROM valid_assessments va
        JOIN judge_scope js ON js.judge_profile_id = va.judge_profile_id
        JOIN public.rubric_fields rf
          ON rf.rubric_version_id = v_rubric_version_id
         AND rf.status = 'Aktif'
        WHERE js.scope IS NULL
           OR LOWER(TRIM(rf.name)) IN (SELECT LOWER(TRIM(x)) FROM unnest(js.scope) x)
        GROUP BY va.stage_participation_id, rf.name
    ),
    participant_agg AS (
        SELECT
            sp.id AS stage_participation_id,
            sp.participant_id,
            p.name AS participant_name,
            sp.lottery_number,
            COALESCE(k.name, '-') AS kafilah_name,
            COALESCE(v_stage.branch_id, p.branch_id) AS branch_id,
            COALESCE(b.name, 'Semua Cabang') AS branch_name,
            (
                SELECT COUNT(*) FROM public.assigned_maqras am
                WHERE am.stage_participation_id = sp.id
            )::int AS maqra_count,
            (
                SELECT COUNT(*)
                FROM public.assigned_maqras am
                JOIN valid_assessments va
                  ON va.stage_participation_id = sp.id
                 AND va.assigned_maqra_id = am.id
                WHERE am.stage_participation_id = sp.id
            )::int AS finalized_units_count,
            (
                SELECT COUNT(DISTINCT va.judge_profile_id)
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            )::int AS finalized_judge_count,
            cov.required_units AS coverage_required_units,
            cov.covered_units AS coverage_covered_units,
            (
                SELECT CASE
                    WHEN COUNT(va.id) = 0 THEN NULL
                    WHEN v_rubric_version_id IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.rubric_fields rf0
                        WHERE rf0.rubric_version_id = v_rubric_version_id AND rf0.status = 'Aktif'
                    ) THEN COALESCE((
                        -- Total = jumlah (rata-rata bidang x bobot), sama dengan cara lembar hakim dihitung.
                        -- Bidang yang belum dinilai hakimnya (peserta belum lengkap) memakai rata-rata semua lembar.
                        -- Bila ada bidang tanpa nilai sama sekali (data lembar tidak lengkap), jangan anggap
                        -- nilai penuh: pakai rata-rata nilai akhir lembar seperti sebelumnya.
                        SELECT CASE
                            WHEN COUNT(*) FILTER (WHERE COALESCE(sfs.field_avg, ufa.field_avg) IS NULL) > 0 THEN NULL
                            ELSE ROUND(GREATEST(0, LEAST(
                                v_starting_score,
                                SUM(ROUND(COALESCE(sfs.field_avg, ufa.field_avg) * COALESCE(rf.weight, 1), 2))
                            )), 2)
                        END
                        FROM public.rubric_fields rf
                        LEFT JOIN scoped_field_scores sfs
                          ON sfs.stage_participation_id = sp.id
                         AND sfs.field_name = rf.name
                        LEFT JOIN LATERAL (
                            SELECT ROUND(AVG(public.get_field_score(va3.field_scores, rf.name)), 2) AS field_avg
                            FROM valid_assessments va3
                            WHERE va3.stage_participation_id = sp.id
                        ) ufa ON true
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                    ), ROUND(AVG(va.final_score)::numeric, 2))
                    ELSE
                        ROUND(AVG(va.final_score)::numeric, 2)
                END
                FROM valid_assessments va
                WHERE va.stage_participation_id = sp.id
            ) AS computed_score,
            (
                SELECT COALESCE(
                    jsonb_object_agg(fname, fval) FILTER (WHERE fval IS NOT NULL),
                    '{}'::jsonb
                )
                FROM (
                    SELECT DISTINCT fname
                    FROM (
                        SELECT rf.name AS fname
                        FROM public.rubric_fields rf
                        WHERE rf.rubric_version_id = v_rubric_version_id
                          AND rf.status = 'Aktif'
                        UNION
                        SELECT unnest(v_tie_break_fields) AS fname
                    ) fn
                    WHERE fname IS NOT NULL AND TRIM(fname) <> ''
                ) all_fields
                CROSS JOIN LATERAL (
                    SELECT COALESCE(
                        (
                            SELECT sfs.field_avg
                            FROM scoped_field_scores sfs
                            WHERE sfs.stage_participation_id = sp.id
                              AND LOWER(sfs.field_name) = LOWER(all_fields.fname)
                            LIMIT 1
                        ),
                        (
                            SELECT ROUND(AVG(public.get_field_score(va.field_scores, all_fields.fname)), 2)
                            FROM valid_assessments va
                            WHERE va.stage_participation_id = sp.id
                        )
                    ) AS fval
                ) calc
            ) AS field_scores
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        CROSS JOIN LATERAL public.stage_participation_field_coverage(sp.id, v_rubric_version_id) cov
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          -- Peserta Ditolak tidak ikut peringkat
          AND p.verification_status <> 'Ditolak'
    ),
    participant_vectors AS (
        SELECT
            pa.*,
            (
                -- Lengkap = setiap (maqra x bidang) sudah punya lembar final dari hakim pemegang bidang itu.
                -- Tidak harus dinilai semua hakim (mis. dua tim juri dalam satu babak).
                pa.maqra_count >= 1
                AND v_required_judge_count >= 1
                AND COALESCE(pa.coverage_required_units, 0) > 0
                AND pa.coverage_covered_units = pa.coverage_required_units
            ) AS is_complete,
            CASE
                WHEN pa.computed_score IS NULL THEN NULL::numeric[]
                ELSE ARRAY[pa.computed_score] || COALESCE(
                    ARRAY(
                        SELECT public.get_field_score(pa.field_scores, crit_name)
                        FROM unnest(v_tie_break_fields) WITH ORDINALITY AS t(crit_name, ord)
                        ORDER BY ord ASC
                    ),
                    ARRAY[]::numeric[]
                )
            END AS tie_vector
        FROM participant_agg pa
    ),
    ranked_participants AS (
        SELECT
            pv.*,
            CASE
                WHEN pv.computed_score IS NULL THEN NULL::int
                ELSE (
                    1 + (
                        SELECT COUNT(*)
                        FROM participant_vectors other
                        WHERE other.computed_score IS NOT NULL
                          AND other.participant_id <> pv.participant_id
                          AND public.compare_tie_vectors(other.tie_vector, pv.tie_vector) < 0
                    )
                )::int
            END AS true_rank,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND public.compare_tie_vectors(pv.tie_vector, other.tie_vector) = 0
                )
            END AS is_tied,
            CASE
                WHEN pv.computed_score IS NULL THEN false
                ELSE EXISTS (
                    SELECT 1
                    FROM participant_vectors other
                    WHERE other.computed_score IS NOT NULL
                      AND other.participant_id <> pv.participant_id
                      AND other.computed_score = pv.computed_score
                )
            END AS has_same_total_score
        FROM participant_vectors pv
    ),
    ordered_participants AS (
        SELECT
            rp.*,
            ROW_NUMBER() OVER (
                ORDER BY
                    CASE WHEN rp.computed_score IS NULL THEN 1 ELSE 0 END ASC,
                    rp.true_rank ASC NULLS LAST,
                    rp.lottery_number ASC NULLS LAST,
                    rp.participant_id ASC
            )::int AS display_order
        FROM ranked_participants rp
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'stage_participation_id', op.stage_participation_id,
                'participant_id', op.participant_id,
                'participant_name', op.participant_name,
                'lottery_number', op.lottery_number,
                'kafilah_name', op.kafilah_name,
                'branch_id', op.branch_id,
                'branch_name', op.branch_name,
                'computed_score', op.computed_score,
                'final_score', op.computed_score,
                'field_scores', op.field_scores,
                'tie_vector', to_jsonb(op.tie_vector),
                'rank', op.true_rank,
                'display_order', op.display_order,
                'is_tied', op.is_tied,
                'has_same_total_score', op.has_same_total_score,
                'is_complete', op.is_complete,
                'finalized_judge_count', op.finalized_judge_count,
                'required_units', op.coverage_required_units,
                'covered_units', op.coverage_covered_units,
                'required_judge_count', v_required_judge_count,
                'tie_break_note', CASE
                    WHEN op.is_tied THEN 'Nilai seri identik pada seluruh kriteria bidang (Perlu Keputusan Sidang Pleno / Resolusi Seri)'
                    WHEN op.has_same_total_score THEN 'Diselesaikan melalui urutan tie-break resmi (' || array_to_string(v_tie_break_fields, ' > ') || ')'
                    ELSE NULL
                END
            )
            ORDER BY op.display_order ASC
        ),
        '[]'::jsonb
    ) INTO v_rankings
    FROM ordered_participants op;

    RETURN jsonb_build_object(
        'stage_id', v_stage.id,
        'tenant_id', v_stage.tenant_id,
        'branch_id', v_stage.branch_id,
        'qualification_quota', v_stage.qualification_quota,
        'champion_count', COALESCE(v_stage.champion_count, 3),
        'rubric_version_id', v_rubric_version_id,
        'tie_break_order', CASE
            WHEN v_has_rule AND v_rule.tie_break_order IS NOT NULL THEN to_jsonb(v_rule.tie_break_order)
            ELSE to_jsonb(ARRAY['total'] || v_tie_break_fields)
        END,
        'required_judge_count', v_required_judge_count,
        'uncovered_fields', to_jsonb(COALESCE(v_uncovered_fields, ARRAY[]::text[])),
        'all_finalized', (
            v_required_judge_count >= 1
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'can_finalize', (
            v_required_judge_count >= 1
            AND COALESCE(array_length(v_uncovered_fields, 1), 0) = 0
            AND jsonb_array_length(v_rankings) > 0
            AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_rankings) elem
                WHERE COALESCE((elem ->> 'is_complete')::boolean, false) = false
            )
        ),
        'rankings', v_rankings
    );
END;
$function$;

-- -----------------------------------------------------------------------------
-- 3. Peringkat resmi + nilai juara gabungan
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_stage_rankings(p_stage_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_base JSONB;
    v_stage public.stages%ROWTYPE;
    v_self_weight NUMERIC;
    v_sources JSONB := '[]'::jsonb;
    v_pending TEXT[] := ARRAY[]::text[];
    v_formula TEXT;
    v_rankings JSONB;
    v_tie_fields JSONB;
BEGIN
    -- Otorisasi (sesi & admin penyelenggara) diperiksa di fungsi dasar
    v_base := public.compute_stage_rankings_base(p_stage_id);

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF v_stage.combined_scoring IS NULL
       OR jsonb_array_length(COALESCE(v_stage.combined_scoring -> 'sources', '[]'::jsonb)) = 0 THEN
        RETURN v_base || jsonb_build_object('combined_scoring', NULL);
    END IF;

    v_self_weight := COALESCE((v_stage.combined_scoring ->> 'self_weight')::numeric, 1);

    -- Babak sumber yang masih ada (urut babak), beserta status pengesahannya
    SELECT
        COALESCE(jsonb_agg(jsonb_build_object(
            'stage_id', s.id,
            'stage_name', s.name,
            'weight', src.w,
            'ratified', srs.id IS NOT NULL
        ) ORDER BY s.stage_order, src.ord), '[]'::jsonb),
        COALESCE(array_agg(s.name ORDER BY s.stage_order, src.ord) FILTER (WHERE srs.id IS NULL), ARRAY[]::text[])
    INTO v_sources, v_pending
    FROM jsonb_array_elements(v_stage.combined_scoring -> 'sources') WITH ORDINALITY AS x(e, ord)
    CROSS JOIN LATERAL (
        SELECT (x.e ->> 'stage_id')::uuid AS sid, (x.e ->> 'weight')::numeric AS w, x.ord AS ord
    ) src
    JOIN public.stages s ON s.id = src.sid AND s.tenant_id = v_stage.tenant_id
    LEFT JOIN public.stage_result_snapshots srs ON srs.stage_id = s.id AND srs.tenant_id = v_stage.tenant_id;

    IF jsonb_array_length(v_sources) = 0 THEN
        RETURN v_base || jsonb_build_object('combined_scoring', NULL);
    END IF;

    SELECT '(' || string_agg((e ->> 'stage_name') || '×' || (e ->> 'weight'), ' + ' ORDER BY ord) || ' + '
           || v_stage.name || '×' || v_self_weight::text || ') ÷ '
           || (SUM((e ->> 'weight')::numeric) + v_self_weight)::text
    INTO v_formula
    FROM jsonb_array_elements(v_sources) WITH ORDINALITY AS t(e, ord);

    WITH base_r AS (
        SELECT e AS elem,
               (e ->> 'participant_id')::uuid AS pid,
               NULLIF(e ->> 'computed_score', '')::numeric AS stage_score,
               e ->> 'lottery_number' AS lottery_number
        FROM jsonb_array_elements(COALESCE(v_base -> 'rankings', '[]'::jsonb)) AS e
    ),
    src AS (
        SELECT (x ->> 'stage_id')::uuid AS sid, x ->> 'stage_name' AS sname, (x ->> 'weight')::numeric AS w, ord
        FROM jsonb_array_elements(v_sources) WITH ORDINALITY AS t(x, ord)
    ),
    -- Nilai babak sumber = nilai babak itu sendiri di snapshot resmi (snapshot lama: final_score)
    snap AS (
        SELECT src.sid,
               COALESCE(re ->> 'participant_id', re ->> 'participantId')::uuid AS pid,
               MAX(COALESCE(NULLIF(re ->> 'stage_score', ''), NULLIF(re ->> 'final_score', ''), NULLIF(re ->> 'totalScore', ''))::numeric) AS score
        FROM src
        JOIN public.stage_result_snapshots srs ON srs.stage_id = src.sid AND srs.tenant_id = v_stage.tenant_id
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(srs.rankings_snapshot, '[]'::jsonb)) AS re
        WHERE COALESCE(re ->> 'participant_id', re ->> 'participantId') IS NOT NULL
        GROUP BY src.sid, COALESCE(re ->> 'participant_id', re ->> 'participantId')::uuid
    ),
    comp AS (
        SELECT br.pid,
               jsonb_agg(jsonb_build_object(
                   'stage_id', src.sid,
                   'stage_name', src.sname,
                   'weight', src.w,
                   'score', sn.score,
                   'missing', sn.score IS NULL
               ) ORDER BY src.ord) AS comps,
               SUM(COALESCE(sn.score, 0) * src.w) AS wsum,
               SUM(src.w) AS wtotal,
               BOOL_OR(sn.score IS NULL) AS any_missing
        FROM base_r br
        CROSS JOIN src
        LEFT JOIN snap sn ON sn.sid = src.sid AND sn.pid = br.pid
        GROUP BY br.pid
    ),
    scored AS (
        SELECT br.*,
               c.comps || jsonb_build_array(jsonb_build_object(
                   'stage_id', p_stage_id,
                   'stage_name', v_stage.name,
                   'weight', v_self_weight,
                   'score', br.stage_score,
                   'missing', br.stage_score IS NULL,
                   'is_current', true
               )) AS comps,
               c.any_missing,
               CASE WHEN br.stage_score IS NULL THEN NULL
                    ELSE ROUND((c.wsum + br.stage_score * v_self_weight) / (c.wtotal + v_self_weight), 2)
               END AS combined
        FROM base_r br
        JOIN comp c ON c.pid = br.pid
    ),
    -- Tie-break: nilai gabungan > nilai babak ini > urutan bidang resmi (dari vektor dasar)
    vec AS (
        SELECT sc.*,
               CASE WHEN sc.combined IS NULL THEN NULL::numeric[]
                    ELSE ARRAY[sc.combined, sc.stage_score] || COALESCE(ARRAY(
                        SELECT NULLIF(v, '')::numeric
                        FROM jsonb_array_elements_text(
                            CASE WHEN jsonb_typeof(sc.elem -> 'tie_vector') = 'array' THEN sc.elem -> 'tie_vector' ELSE '[]'::jsonb END
                        ) WITH ORDINALITY AS t(v, o)
                        WHERE o > 1
                        ORDER BY o
                    ), ARRAY[]::numeric[])
               END AS tv
        FROM scored sc
    ),
    ranked AS (
        SELECT v.*,
               CASE WHEN v.combined IS NULL THEN NULL::int
                    ELSE (1 + (SELECT COUNT(*) FROM vec o
                               WHERE o.combined IS NOT NULL AND o.pid <> v.pid
                                 AND public.compare_tie_vectors(o.tv, v.tv) < 0))::int
               END AS true_rank,
               CASE WHEN v.combined IS NULL THEN false
                    ELSE EXISTS (SELECT 1 FROM vec o
                                 WHERE o.combined IS NOT NULL AND o.pid <> v.pid
                                   AND public.compare_tie_vectors(v.tv, o.tv) = 0)
               END AS is_tied,
               CASE WHEN v.combined IS NULL THEN false
                    ELSE EXISTS (SELECT 1 FROM vec o
                                 WHERE o.combined IS NOT NULL AND o.pid <> v.pid AND o.combined = v.combined)
               END AS same_total
        FROM vec v
    ),
    ordered AS (
        SELECT r.*,
               ROW_NUMBER() OVER (
                   ORDER BY CASE WHEN r.combined IS NULL THEN 1 ELSE 0 END,
                            r.true_rank ASC NULLS LAST,
                            r.lottery_number ASC NULLS LAST,
                            r.pid ASC
               )::int AS display_order
        FROM ranked r
    )
    SELECT COALESCE(jsonb_agg(
        o.elem || jsonb_build_object(
            'computed_score', o.combined,
            'final_score', o.combined,
            'stage_score', o.stage_score,
            'combined_score', o.combined,
            'combined_components', o.comps,
            'combined_missing', COALESCE(o.any_missing, false),
            'tie_vector', to_jsonb(o.tv),
            'rank', o.true_rank,
            'display_order', o.display_order,
            'is_tied', o.is_tied,
            'has_same_total_score', o.same_total,
            'tie_break_note', CASE
                WHEN o.is_tied THEN 'Nilai seri identik pada nilai gabungan, nilai babak ini, dan seluruh kriteria bidang (Perlu Keputusan Sidang Pleno / Resolusi Seri)'
                WHEN o.same_total THEN 'Nilai gabungan sama: diselesaikan melalui nilai babak ' || v_stage.name || ', lalu urutan tie-break resmi'
                ELSE NULL
            END
        ) ORDER BY o.display_order
    ), '[]'::jsonb)
    INTO v_rankings
    FROM ordered o;

    SELECT COALESCE(jsonb_agg(x ORDER BY ord), '[]'::jsonb) INTO v_tie_fields
    FROM jsonb_array_elements_text(COALESCE(v_base -> 'tie_break_order', '[]'::jsonb)) WITH ORDINALITY AS t(x, ord)
    WHERE LOWER(TRIM(x)) <> 'total';

    RETURN v_base || jsonb_build_object(
        'rankings', v_rankings,
        'tie_break_order', jsonb_build_array('Nilai Gabungan', 'Nilai ' || v_stage.name) || v_tie_fields,
        'can_finalize', COALESCE((v_base ->> 'can_finalize')::boolean, false) AND COALESCE(array_length(v_pending, 1), 0) = 0,
        'combined_scoring', jsonb_build_object(
            'self_weight', v_self_weight,
            'sources', v_sources,
            'pending_sources', to_jsonb(v_pending),
            'formula', v_formula
        )
    );
END;
$function$;

-- -----------------------------------------------------------------------------
-- 4. Pengesahan babak (salinan 20261124 + bagian bertanda 20261126)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.advance_stage_qualifiers(p_stage_id uuid, p_next_stage_id uuid, p_qualified_participant_ids uuid[], p_override_reasons jsonb DEFAULT '{}'::jsonb, p_rankings_snapshot jsonb DEFAULT '[]'::jsonb, p_tie_resolution jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_stage RECORD;
    v_next_stage public.stages%ROWTYPE;
    v_override_key TEXT;
    v_override_val TEXT;
    v_participation_count INT;
    v_qualified_count INT;
    v_assigned_judges_count INT;
    v_unassigned_maqra_count INT;
    v_incomplete_count INT;
    v_invalid_participant_count INT;
    v_unjustified_override_count INT;
    v_unresolved_critical_tie_count INT := 0;
    v_computed_data JSONB;
    v_rankings_arr JSONB;
    v_rubric_version_id UUID;
    v_tie_break_rule_used TEXT;
    v_champion_count INT;
    v_authoritative_snapshot JSONB;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Babak ini sudah pernah difinalisasi sebelumnya.';
    END IF;

    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki wewenang administrator pada tenant ini.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    SELECT COUNT(*) INTO v_participation_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak');

    IF v_participation_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Tidak ada peserta terdaftar pada babak ini.';
    END IF;

    v_qualified_count := COALESCE(array_length(p_qualified_participant_ids, 1), 0);
    v_champion_count := GREATEST(1, COALESCE(v_stage.champion_count, 3));

    IF p_next_stage_id IS NOT NULL THEN
        IF v_stage.qualification_quota <= 0 THEN
            RAISE EXCEPTION 'Kuota kelulusan pada babak ini tidak valid.';
        END IF;
        IF v_qualified_count > v_stage.qualification_quota THEN
            RAISE EXCEPTION 'Jumlah peserta yang diloloskan (%) melebihi kuota babak (%).', v_qualified_count, v_stage.qualification_quota;
        END IF;
    END IF;

    IF p_override_reasons IS NOT NULL AND jsonb_typeof(p_override_reasons) = 'object' THEN
        FOR v_override_key, v_override_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_override_reasons)
        LOOP
            IF v_override_val IS NULL OR LENGTH(TRIM(v_override_val)) < 5 THEN
                RAISE EXCEPTION 'Pengesahan babak ditolak: Alasan override manual untuk peserta % wajib diisi minimal 5 karakter.', v_override_key;
            END IF;
        END LOOP;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_assigned_judges_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
      AND ja.status = 'Aktif';

    IF v_assigned_judges_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Belum ada penugasan majelis hakim resmi (judge_assignments) yang aktif pada babak ini.';
    END IF;

    IF v_qualified_count > 0 THEN
        SELECT COUNT(*) INTO v_invalid_participant_count
        FROM unnest(p_qualified_participant_ids) AS q_pid
        LEFT JOIN public.stage_participations sp
               ON sp.participant_id = q_pid
              AND sp.stage_id = p_stage_id
              AND sp.tenant_id = v_stage.tenant_id
        LEFT JOIN public.participants p
               ON p.id = q_pid
              AND p.tenant_id = v_stage.tenant_id
        WHERE sp.id IS NULL
           OR (v_stage.branch_id IS NOT NULL AND p.branch_id <> v_stage.branch_id);

        IF v_invalid_participant_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Terdapat peserta lolos yang tidak terdaftar pada babak atau cabang lomba ini.';
        END IF;
    END IF;

    SELECT COUNT(*) INTO v_unassigned_maqra_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      -- Peserta Ditolak memang tidak diundi, jadi tidak dihitung "belum punya maqra"
      AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak')
      AND NOT EXISTS (
          SELECT 1 FROM public.assigned_maqras am
          WHERE am.stage_participation_id = sp.id
            AND am.tenant_id = v_stage.tenant_id
      );

    IF v_unassigned_maqra_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang belum memiliki penetapan maqra pada babak ini.', v_unassigned_maqra_count;
    END IF;

    -- Bidang tanpa hakim sama sekali dilaporkan lebih dulu (pesan paling jelas)
    IF COALESCE(array_length(public.get_stage_uncovered_fields(p_stage_id, public.stage_effective_rubric(p_stage_id)), 1), 0) > 0 THEN
        RAISE EXCEPTION 'FIELD_WITHOUT_JUDGE: Pengesahan babak ditolak: bidang % belum dipegang hakim mana pun pada babak ini. Tugaskan hakim untuk bidang tersebut, lalu nilai ulang pesertanya.',
            array_to_string(public.get_stage_uncovered_fields(p_stage_id, public.stage_effective_rubric(p_stage_id)), ', ');
    END IF;

    -- Kelengkapan per bidang: setiap peserta (kecuali Ditolak) wajib punya lembar final untuk
    -- setiap (maqra x bidang) dari minimal satu hakim pemegang bidang itu. Tidak harus semua hakim.
    SELECT COUNT(*) INTO v_incomplete_count
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    CROSS JOIN LATERAL public.stage_participation_field_coverage(sp.id, public.stage_effective_rubric(p_stage_id)) cov
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND p.verification_status <> 'Ditolak'
      AND (COALESCE(cov.required_units, 0) = 0 OR cov.covered_units < cov.required_units);

    IF v_incomplete_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang penilaiannya belum difinalisasi untuk semua bidang rubrik. Setiap bidang wajib punya minimal satu lembar final dari hakim pemegang bidang itu.', v_incomplete_count;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT * INTO v_next_stage FROM public.stages WHERE id = p_next_stage_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Babak lanjutan tidak ditemukan.';
        END IF;
        IF v_next_stage.tenant_id <> v_stage.tenant_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian tenant: Babak lanjutan berada pada tenant berbeda.';
        END IF;
        IF v_stage.branch_id IS NOT NULL AND v_next_stage.branch_id IS NOT NULL AND v_next_stage.branch_id <> v_stage.branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Babak lanjutan berada pada cabang lomba berbeda.';
        END IF;
    END IF;

    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    v_computed_data := public.compute_stage_rankings(p_stage_id);
    v_rankings_arr := COALESCE(v_computed_data -> 'rankings', '[]'::jsonb);

    -- 20261126: nilai juara gabungan wajib memakai babak sumber yang sudah disahkan
    IF jsonb_array_length(COALESCE(v_computed_data -> 'combined_scoring' -> 'pending_sources', '[]'::jsonb)) > 0 THEN
        RAISE EXCEPTION 'COMBINED_SOURCE_NOT_RATIFIED: Pengesahan babak ditolak: nilai juara gabungan memakai nilai babak % yang belum disahkan. Sahkan babak tersebut lebih dulu.',
            (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_computed_data -> 'combined_scoring' -> 'pending_sources') x);
    END IF;

    -- Hakim multi-bidang: setiap bidang rubrik wajib dipegang minimal satu hakim
    IF jsonb_array_length(COALESCE(v_computed_data -> 'uncovered_fields', '[]'::jsonb)) > 0 THEN
        RAISE EXCEPTION 'FIELD_WITHOUT_JUDGE: Pengesahan babak ditolak: bidang % belum dipegang hakim mana pun pada babak ini. Tugaskan hakim untuk bidang tersebut, lalu nilai ulang pesertanya.',
            (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_computed_data -> 'uncovered_fields') x);
    END IF;
    v_rubric_version_id := NULLIF(v_computed_data ->> 'rubric_version_id', '')::uuid;
    SELECT COALESCE(string_agg(elem, ' > '), 'total > Tajwid > Lagu > Fashahah')
    INTO v_tie_break_rule_used
    FROM jsonb_array_elements_text(COALESCE(v_computed_data -> 'tie_break_order', '["total","Tajwid","Lagu","Fashahah"]'::jsonb)) AS elem;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    tie_groups AS (
        SELECT
            pr.true_rank,
            COUNT(*) AS group_size,
            MIN(pr.display_order) AS min_order,
            MAX(pr.display_order) AS max_order,
            -- T1: SETIAP peserta dalam kelompok seri wajib punya urutan pleno (bilangan bulat) dan alasan >= 5 karakter
            BOOL_AND(
                p_tie_resolution IS NOT NULL
                AND jsonb_typeof(p_tie_resolution) = 'object'
                AND COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
            ) AS has_tie_resolution,
            BOOL_AND(
                p_override_reasons IS NOT NULL
                AND jsonb_typeof(p_override_reasons) = 'object'
                AND LENGTH(TRIM(COALESCE(p_override_reasons ->> pr.participant_id::text, ''))) >= 5
            ) AS has_override_reason,
            COUNT(DISTINCT CASE
                WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                THEN (p_tie_resolution ->> pr.participant_id::text)::int
            END) AS distinct_positions,
            MIN(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS min_position,
            MAX(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS max_position
        FROM parsed_rankings pr
        WHERE pr.is_tied = true
        GROUP BY pr.true_rank
    )
    SELECT COUNT(*) INTO v_unresolved_critical_tie_count
    FROM tie_groups tg
    WHERE (
        (p_next_stage_id IS NOT NULL AND tg.min_order <= v_stage.qualification_quota AND tg.max_order > v_stage.qualification_quota)
        OR
        (p_next_stage_id IS NULL AND tg.true_rank <= v_champion_count)
    )
    AND NOT (
        tg.has_tie_resolution
        AND tg.has_override_reason
        AND tg.distinct_positions = tg.group_size
        AND tg.min_position = 1
        AND tg.max_position = tg.group_size
    );

    IF v_unresolved_critical_tie_count > 0 THEN
        RAISE EXCEPTION 'UNRESOLVED_CRITICAL_TIE: Pengesahan babak diblokir: Terjadi nilai seri identik pada seluruh kriteria tie-break di batas kuota atau podium juara. Keputusan pleno wajib mencakup SELURUH peserta yang seri dengan urutan unik 1..n (p_tie_resolution) dan alasan minimal 5 karakter untuk setiap peserta (p_override_reasons).';
    END IF;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    resolved_order AS (
        SELECT
            pr.stage_participation_id,
            pr.participant_id,
            pr.computed_score,
            pr.true_rank,
            pr.is_tied,
            ROW_NUMBER() OVER (
                ORDER BY
                    pr.true_rank ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND (p_tie_resolution ->> pr.participant_id::text) ~ '^[0-9]+(\.[0-9]+)?$'
                        THEN (p_tie_resolution ->> pr.participant_id::text)::numeric
                        ELSE NULL
                    END ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND LOWER(COALESCE(p_tie_resolution ->> pr.participant_id::text, '')) IN ('true', 'qualified', 'lolos', 'winner')
                        THEN 0
                        WHEN pr.is_tied AND (pr.participant_id = ANY(p_qualified_participant_ids))
                        THEN 0
                        ELSE 1
                    END ASC,
                    pr.display_order ASC
            )::int AS resolved_rank
        FROM parsed_rankings pr
    )
    UPDATE public.stage_participations sp
    SET final_score = ro.computed_score,
        -- S1: seri yang tidak diputus pleno (di luar posisi kritis) berbagi peringkat yang sama;
        --     nomor undian hanya dipakai untuk urutan tampilan, bukan peringkat resmi
        rank = CASE
            WHEN ro.is_tied
                 AND NOT (COALESCE(p_tie_resolution ->> ro.participant_id::text, '') ~ '^[0-9]+$')
            THEN ro.true_rank
            ELSE ro.resolved_rank
        END
    FROM resolved_order ro
    WHERE sp.id = ro.stage_participation_id;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT COUNT(*) INTO v_unjustified_override_count
        FROM public.stage_participations sp
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          AND (
              (sp.participant_id = ANY(p_qualified_participant_ids) AND sp.rank > v_stage.qualification_quota)
              OR
              (NOT (sp.participant_id = ANY(p_qualified_participant_ids)) AND sp.rank <= v_stage.qualification_quota)
          )
          AND LENGTH(TRIM(COALESCE(p_override_reasons ->> sp.participant_id::text, ''))) < 5;

        IF v_unjustified_override_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Setiap perubahan kelulusan terhadap peringkat kuota (meloloskan di luar kuota atau menggugurkan di dalam kuota) wajib disertai alasan override minimal 5 karakter.';
        END IF;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        UPDATE public.stage_participations sp
        SET is_qualified = (sp.participant_id = ANY(p_qualified_participant_ids)),
            champion_rank = NULL,
            champion_title = NULL,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE WHEN sp.participant_id = ANY(p_qualified_participant_ids) THEN 'Lolos Kuota Peringkat' ELSE 'Tidak Masuk Kuota' END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    ELSE
        UPDATE public.stage_participations sp
        SET is_qualified = false,
            champion_rank = CASE WHEN sp.rank <= v_champion_count THEN sp.rank ELSE NULL END,
            champion_title = CASE WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text ELSE NULL END,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE
                    WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text
                    ELSE 'Finalis Peringkat ' || sp.rank::text
                END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    END IF;

    UPDATE public.participants p
    SET status = CASE
        WHEN p_next_stage_id IS NOT NULL THEN
            CASE WHEN p.id = ANY(p_qualified_participant_ids) THEN 'Menunggu' ELSE 'Gugur' END
        ELSE 'Final'
    END,
    updated_at = v_now
    WHERE p.id IN (
        SELECT participant_id FROM public.stage_participations
        WHERE stage_id = p_stage_id AND tenant_id = v_stage.tenant_id
    );

    IF p_next_stage_id IS NOT NULL AND v_qualified_count > 0 THEN
        INSERT INTO public.stage_participations (
            id,
            tenant_id,
            stage_id,
            participant_id,
            lottery_number,
            status,
            created_at,
            updated_at
        )
        SELECT
            gen_random_uuid(),
            v_stage.tenant_id,
            v_next_stage.id,
            q_pid,
            (SELECT lottery_number FROM public.participants WHERE id = q_pid),
            'Belum Dimulai',
            v_now,
            v_now
        FROM unnest(p_qualified_participant_ids) AS q_pid
        WHERE NOT EXISTS (
            SELECT 1 FROM public.stage_participations sp_exist
            WHERE sp_exist.stage_id = v_next_stage.id
              AND sp_exist.participant_id = q_pid
        );
    END IF;

    UPDATE public.stages
    SET is_finalized = true,
        finalized_at = v_now,
        status = 'Selesai'
    WHERE id = p_stage_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'participant_id', sp.participant_id,
                'participantId', sp.participant_id,
                'participant_name', p.name,
                'participantName', p.name,
                'lottery_number', sp.lottery_number,
                'lotteryNumber', sp.lottery_number,
                'kafilah_name', COALESCE(k.name, '-'),
                'kafilahName', COALESCE(k.name, '-'),
                'branch_id', COALESCE(v_stage.branch_id, p.branch_id),
                'branchId', COALESCE(v_stage.branch_id, p.branch_id),
                'branch_name', COALESCE(b.name, 'Semua Cabang'),
                'branchName', COALESCE(b.name, 'Semua Cabang'),
                'stage_id', p_stage_id,
                'stageId', p_stage_id,
                'stage_name', v_stage.name,
                'stageName', v_stage.name,
                'final_score', sp.final_score,
                'totalScore', sp.final_score,
                'field_scores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'fieldScores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'rank', sp.rank,
                'is_qualified', sp.is_qualified,
                'isQualified', sp.is_qualified,
                'champion_rank', sp.champion_rank,
                'championRank', sp.champion_rank,
                'champion_title', sp.champion_title,
                'championTitle', sp.champion_title,
                'qualification_reason', sp.qualification_reason,
                'reason', sp.qualification_reason,
                'tieBreakResolvedBy', r_elem ->> 'tie_break_note',
                -- 20261126: nilai babak ini sendiri dan rincian nilai juara gabungan (null bila tidak memakai gabungan)
                'stage_score', COALESCE((r_elem ->> 'stage_score')::numeric, sp.final_score),
                'stageScore', COALESCE((r_elem ->> 'stage_score')::numeric, sp.final_score),
                'combined_score', r_elem -> 'combined_score',
                'combinedScore', r_elem -> 'combined_score',
                'combined_components', r_elem -> 'combined_components',
                'combinedComponents', r_elem -> 'combined_components'
            )
            ORDER BY sp.rank ASC, sp.lottery_number ASC
        ),
        '[]'::jsonb
    ) INTO v_authoritative_snapshot
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
    LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
    LEFT JOIN LATERAL (
        SELECT elem
        FROM jsonb_array_elements(v_rankings_arr) AS elem
        WHERE (elem ->> 'participant_id')::uuid = sp.participant_id
        LIMIT 1
    ) r_match(r_elem) ON true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    INSERT INTO public.stage_result_snapshots (
        tenant_id,
        stage_id,
        branch_id,
        quota,
        rubric_version_id,
        tie_break_rule_used,
        finalized_by,
        rankings_snapshot
    )
    VALUES (
        v_stage.tenant_id,
        p_stage_id,
        v_stage.branch_id,
        CASE WHEN p_next_stage_id IS NOT NULL THEN v_stage.qualification_quota ELSE v_champion_count END,
        v_rubric_version_id,
        v_tie_break_rule_used,
        v_actor_id,
        v_authoritative_snapshot
    )
    ON CONFLICT (tenant_id, stage_id) DO NOTHING;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_FINALIZED',
        'Stage: ' || v_stage.name || ' (ID: ' || p_stage_id::text || ')',
        CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Pengesahan resmi babak ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' peserta diloloskan ke ' || COALESCE(v_next_stage.name, 'Babak Lanjutan')
            ELSE
                'Pengesahan resmi hasil kejuaraan babak final ' || v_stage.name || ' dengan ' || LEAST(v_participation_count, v_champion_count)::text || ' juara ditetapkan.'
        END || COALESCE(' Nilai juara gabungan: ' || (v_computed_data -> 'combined_scoring' ->> 'formula') || '.', ''),
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Babak berhasil disahkan secara resmi dan peserta lolos telah dipindahkan.',
        'qualified_count', v_qualified_count,
        'champion_count', CASE WHEN p_next_stage_id IS NULL THEN LEAST(v_participation_count, v_champion_count) ELSE 0 END,
        'next_stage_id', p_next_stage_id
    );
END;
$function$;

-- Fungsi dasar hanya dipanggil dari compute_stage_rankings (SECURITY DEFINER)
REVOKE EXECUTE ON FUNCTION public.compute_stage_rankings_base(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_stage_rankings(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) TO authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261126')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261127 (salinan utuh dari supabase/migrations/20261127_live_scoring.sql)
-- #############################################################################

-- =============================================================================
-- 20261127 — Live Scoring (layar publik peserta yang sedang tampil)
-- Aman dijalankan berulang (idempotent). Tidak mengubah data peserta atau nilai.
--
-- Halaman publik /live/<KODE PENYELENGGARA> menampilkan peserta yang sedang tampil:
-- nomor undian, nama lengkap, nama ayah, asal (kafilah/instansi), cabang, dan babak. TIDAK ADA NILAI.
-- Maqra bersifat rahasia: TERSEMBUNYI secara bawaan. Admin menampilkan satu maqra
-- (Maqra 1, Maqra 2, ...) bila sudah waktunya; maqra yang belum ditampilkan tidak pernah
-- dikirim ke publik. Pindah peserta otomatis menyembunyikan maqra lagi.
--
-- Rancangan:
--   1. Tabel live_sessions: satu baris per babak (babak sudah spesifik per cabang).
--      Kolom `display` berisi salinan ringkas data yang boleh tampil di layar publik,
--      dibuat oleh server. Saat sesi dihentikan, `display` dikosongkan sehingga nama
--      peserta tidak lagi terbuka untuk publik.
--   2. Tabel hanya bisa diubah lewat RPC live_session_control (admin penyelenggara).
--   3. Pengunjung tanpa login membaca lewat RPC get_live_sessions(kode) dan menerima
--      pembaruan lewat realtime (tabel didaftarkan ke publikasi supabase_realtime).
--      get_live_sessions berjalan dengan hak pengunjung (SECURITY INVOKER) dan hanya
--      membaca live_sessions; tidak ada fungsi SECURITY DEFINER yang dibuka untuk publik.
--   4. Mulai dan berhenti sesi tercatat di audit_logs (LIVE_SESSION_STARTED/STOPPED).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tabel sesi
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.live_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    stage_id UUID NOT NULL REFERENCES public.stages(id) ON DELETE CASCADE,
    branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT false,
    hide_names BOOLEAN NOT NULL DEFAULT false,
    current_stage_participation_id UUID REFERENCES public.stage_participations(id) ON DELETE SET NULL,
    display JSONB NOT NULL DEFAULT '{}'::jsonb,
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT live_sessions_stage_unique UNIQUE (stage_id)
);

-- Identitas penyelenggara disalin ke baris sesi agar halaman publik tidak perlu membaca
-- tabel tenants (yang tertutup untuk publik). Diperbarui setiap kali sesi diatur.
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS tenant_code TEXT;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS tenant_name TEXT;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS event_name TEXT;
CREATE INDEX IF NOT EXISTS idx_live_sessions_code ON public.live_sessions (UPPER(tenant_code));

-- Maqra yang sedang ditampilkan ke publik (1, 2, ...). NULL = maqra disembunyikan.
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS shown_maqra_index INT;

-- Versi awal fungsi (tanpa parameter maqra) diganti: hapus agar tidak ada fungsi ganda
DROP FUNCTION IF EXISTS public.live_session_build_display(UUID, UUID, BOOLEAN);
DROP FUNCTION IF EXISTS public.live_session_control(UUID, TEXT, UUID, BOOLEAN);

CREATE INDEX IF NOT EXISTS idx_live_sessions_tenant ON public.live_sessions (tenant_id, is_active);

ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;

-- Baris boleh dibaca siapa pun (dibutuhkan realtime pengunjung tanpa login).
-- Isinya hanya data layar publik; sesi yang tidak aktif tidak memuat data peserta.
DROP POLICY IF EXISTS live_sessions_public_select ON public.live_sessions;
CREATE POLICY live_sessions_public_select ON public.live_sessions
    FOR SELECT TO anon, authenticated
    USING (true);

REVOKE ALL ON public.live_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.live_sessions TO anon, authenticated;

-- Realtime: kirim baris lengkap saat UPDATE
ALTER TABLE public.live_sessions REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
           SELECT 1 FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'live_sessions'
       ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.live_sessions;
    END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Urutan tampil: nomor undian (angka), lalu teks undian, lalu nama.
--    Peserta berstatus Ditolak tidak ikut.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.live_stage_order(p_stage_id UUID)
RETURNS TABLE (stage_participation_id UUID, pos INT, total INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT x.id, x.rn::int, (COUNT(*) OVER ())::int
    FROM (
        SELECT sp.id,
               ROW_NUMBER() OVER (
                   ORDER BY NULLIF(regexp_replace(COALESCE(NULLIF(sp.lottery_number, ''), p.lottery_number, ''), '[^0-9]', '', 'g'), '')::numeric NULLS LAST,
                            COALESCE(NULLIF(sp.lottery_number, ''), p.lottery_number) NULLS LAST,
                            p.name,
                            sp.id
               ) AS rn
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        WHERE sp.stage_id = p_stage_id
          AND COALESCE(p.verification_status, '') <> 'Ditolak'
    ) x;
$$;

-- -----------------------------------------------------------------------------
-- 2b. Daftar maqra peserta berurutan (Maqra 1, Maqra 2, ...): halaman, lalu waktu penetapan
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.live_participation_maqras(p_stage_participation_id UUID)
RETURNS TABLE (idx INT, surah_name TEXT, surah_number INT, start_ayah INT, end_ayah INT, page_start INT, page_end INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (ROW_NUMBER() OVER (ORDER BY q.page_start, am.assigned_at, q.id))::int,
           q.surah_name::text, q.surah_number, q.start_ayah, q.end_ayah, q.page_start, q.page_end
    FROM public.assigned_maqras am
    JOIN public.questions q ON q.id = am.question_id
    WHERE am.stage_participation_id = p_stage_participation_id;
$$;

-- -----------------------------------------------------------------------------
-- 3. Isi layar publik untuk satu sesi (tanpa nilai). Hanya maqra ke-p_maqra_index
--    yang disertakan; bila NULL, tidak ada data maqra sama sekali (hanya jumlahnya).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.live_session_build_display(
    p_stage_id UUID,
    p_stage_participation_id UUID,
    p_hide_names BOOLEAN,
    p_maqra_index INT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_participant JSONB := NULL;
    v_position INT := NULL;
    v_total INT := 0;
BEGIN
    SELECT s.id, s.name, s.branch_id, COALESCE(b.name, 'Semua Cabang') AS branch_name
    INTO v_stage
    FROM public.stages s
    LEFT JOIN public.branches b ON b.id = s.branch_id
    WHERE s.id = p_stage_id;

    SELECT COUNT(*)::int INTO v_total FROM public.live_stage_order(p_stage_id);

    IF p_stage_participation_id IS NOT NULL THEN
        SELECT o.pos INTO v_position
        FROM public.live_stage_order(p_stage_id) o
        WHERE o.stage_participation_id = p_stage_participation_id;

        SELECT jsonb_build_object(
            'lottery_number', COALESCE(NULLIF(sp.lottery_number, ''), p.lottery_number, '-'),
            'name', CASE WHEN p_hide_names THEN NULL ELSE p.name END,
            'father_name', CASE WHEN p_hide_names THEN NULL ELSE NULLIF(TRIM(COALESCE(p.father_name, '')), '') END,
            'name_hidden', COALESCE(p_hide_names, false),
            'origin', COALESCE(NULLIF(k.name, ''), '-'),
            'branch_name', COALESCE(bp.name, v_stage.branch_name),
            'maqra_count', (
                SELECT COUNT(*)::int FROM public.assigned_maqras am WHERE am.stage_participation_id = sp.id
            ),
            'maqra', CASE WHEN p_maqra_index IS NULL THEN NULL ELSE (
                SELECT jsonb_build_object(
                    'index', m.idx,
                    'surah_name', m.surah_name,
                    'surah_number', m.surah_number,
                    'start_ayah', m.start_ayah,
                    'end_ayah', m.end_ayah,
                    'page_start', m.page_start,
                    'page_end', m.page_end
                )
                FROM public.live_participation_maqras(sp.id) m
                WHERE m.idx = p_maqra_index
            ) END
        )
        INTO v_participant
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches bp ON bp.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.id = p_stage_participation_id
          AND sp.stage_id = p_stage_id;
    END IF;

    RETURN jsonb_build_object(
        'stage_name', v_stage.name,
        'branch_name', v_stage.branch_name,
        'hide_names', COALESCE(p_hide_names, false),
        'participant', v_participant,
        'position', v_position,
        'total', v_total,
        'updated_at', now()
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Kendali sesi (admin penyelenggara)
--    p_action: start | stop | set | next | prev | options | refresh | show_maqra | hide_maqra
--    show_maqra memakai p_maqra_index (1, 2, ...). Pindah peserta menyembunyikan maqra.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.live_session_control(
    p_stage_id UUID,
    p_action TEXT,
    p_stage_participation_id UUID DEFAULT NULL,
    p_hide_names BOOLEAN DEFAULT NULL,
    p_maqra_index INT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor RECORD;
    v_stage public.stages%ROWTYPE;
    v_session public.live_sessions%ROWTYPE;
    v_action TEXT := LOWER(TRIM(COALESCE(p_action, '')));
    v_current UUID;
    v_hide BOOLEAN;
    v_pos INT;
    v_branch_name TEXT;
    v_tenant RECORD;
    v_maqra INT;
    v_maqra_count INT;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;
    IF v_action NOT IN ('start', 'stop', 'set', 'next', 'prev', 'options', 'refresh', 'show_maqra', 'hide_maqra') THEN
        RAISE EXCEPTION 'LIVE_INVALID_ACTION: Perintah sesi live tidak dikenal (%).', p_action;
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;
    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator penyelenggara yang dapat mengatur sesi live.';
    END IF;

    SELECT * INTO v_session FROM public.live_sessions WHERE stage_id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        IF v_action NOT IN ('start', 'options') THEN
            RAISE EXCEPTION 'LIVE_NOT_ACTIVE: Sesi live untuk babak ini belum dimulai.';
        END IF;
        INSERT INTO public.live_sessions (tenant_id, stage_id, branch_id)
        VALUES (v_stage.tenant_id, v_stage.id, v_stage.branch_id)
        RETURNING * INTO v_session;
    END IF;

    SELECT code, name, event_name INTO v_tenant FROM public.tenants WHERE id = v_stage.tenant_id;
    UPDATE public.live_sessions
    SET tenant_code = v_tenant.code, tenant_name = v_tenant.name, event_name = v_tenant.event_name
    WHERE id = v_session.id;

    IF v_action NOT IN ('start', 'stop', 'options') AND NOT v_session.is_active THEN
        RAISE EXCEPTION 'LIVE_NOT_ACTIVE: Sesi live untuk babak ini belum dimulai.';
    END IF;

    -- Peserta yang dipilih wajib terdaftar di babak ini dan tidak Ditolak
    IF p_stage_participation_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.live_stage_order(p_stage_id) o WHERE o.stage_participation_id = p_stage_participation_id
    ) THEN
        RAISE EXCEPTION 'LIVE_INVALID_PARTICIPANT: Peserta tidak terdaftar pada babak ini.';
    END IF;

    v_hide := COALESCE(p_hide_names, v_session.hide_names, false);
    v_current := v_session.current_stage_participation_id;
    v_maqra := v_session.shown_maqra_index;
    -- Peserta lama sudah tidak berlaku (dipindah/Ditolak): mulai dari awal
    IF v_current IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.live_stage_order(p_stage_id) o WHERE o.stage_participation_id = v_current
    ) THEN
        v_current := NULL;
    END IF;

    IF v_action = 'start' THEN
        v_current := COALESCE(
            p_stage_participation_id,
            v_current,
            (SELECT o.stage_participation_id FROM public.live_stage_order(p_stage_id) o ORDER BY o.pos LIMIT 1)
        );
    ELSIF v_action = 'set' THEN
        IF p_stage_participation_id IS NULL THEN
            RAISE EXCEPTION 'LIVE_INVALID_PARTICIPANT: Pilih peserta yang sedang tampil.';
        END IF;
        v_current := p_stage_participation_id;
    ELSIF v_action IN ('next', 'prev') THEN
        SELECT o.pos INTO v_pos FROM public.live_stage_order(p_stage_id) o WHERE o.stage_participation_id = v_current;
        IF v_pos IS NULL THEN
            v_current := (SELECT o.stage_participation_id FROM public.live_stage_order(p_stage_id) o
                          ORDER BY CASE WHEN v_action = 'next' THEN o.pos ELSE -o.pos END LIMIT 1);
        ELSE
            v_current := COALESCE(
                (SELECT o.stage_participation_id FROM public.live_stage_order(p_stage_id) o
                 WHERE o.pos = v_pos + CASE WHEN v_action = 'next' THEN 1 ELSE -1 END),
                v_current
            );
        END IF;
    END IF;

    -- Maqra: bawaan tersembunyi; disembunyikan lagi setiap kali peserta berganti atau sesi dimulai/berhenti
    IF v_action IN ('start', 'stop', 'hide_maqra')
       OR v_current IS DISTINCT FROM v_session.current_stage_participation_id THEN
        v_maqra := NULL;
    END IF;
    IF v_action = 'show_maqra' THEN
        SELECT COUNT(*)::int INTO v_maqra_count FROM public.assigned_maqras am WHERE am.stage_participation_id = v_current;
        IF v_current IS NULL OR p_maqra_index IS NULL OR p_maqra_index < 1 OR p_maqra_index > COALESCE(v_maqra_count, 0) THEN
            RAISE EXCEPTION 'LIVE_INVALID_MAQRA: Maqra yang dipilih tidak ada untuk peserta ini.';
        END IF;
        v_maqra := p_maqra_index;
    END IF;

    IF v_action = 'stop' THEN
        UPDATE public.live_sessions
        SET is_active = false,
            hide_names = v_hide,
            current_stage_participation_id = v_current,
            shown_maqra_index = NULL,
            display = '{}'::jsonb,
            ended_at = now(),
            updated_at = now()
        WHERE id = v_session.id
        RETURNING * INTO v_session;
    ELSE
        UPDATE public.live_sessions
        SET is_active = CASE WHEN v_action = 'start' THEN true ELSE is_active END,
            hide_names = v_hide,
            current_stage_participation_id = v_current,
            shown_maqra_index = v_maqra,
            branch_id = v_stage.branch_id,
            started_at = CASE WHEN v_action = 'start' AND NOT is_active THEN now() ELSE started_at END,
            ended_at = CASE WHEN v_action = 'start' THEN NULL ELSE ended_at END,
            display = CASE
                WHEN v_action = 'start' OR is_active THEN public.live_session_build_display(p_stage_id, v_current, v_hide, v_maqra)
                ELSE '{}'::jsonb
            END,
            updated_at = now()
        WHERE id = v_session.id
        RETURNING * INTO v_session;
    END IF;

    IF v_action IN ('start', 'stop') THEN
        SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
        SELECT COALESCE(b.name, 'Semua Cabang') INTO v_branch_name FROM public.branches b WHERE b.id = v_stage.branch_id;
        PERFORM set_config('mtq.rpc_audit_active', 'true', true);
        INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
        VALUES (
            v_stage.tenant_id,
            v_actor_id,
            COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
            CASE WHEN v_action = 'start' THEN 'LIVE_SESSION_STARTED' ELSE 'LIVE_SESSION_STOPPED' END,
            'Live: ' || v_stage.name || ' (' || COALESCE(v_branch_name, 'Semua Cabang') || ')',
            CASE WHEN v_action = 'start'
                THEN 'Sesi live scoring dimulai untuk babak ' || v_stage.name || ' cabang ' || COALESCE(v_branch_name, 'Semua Cabang')
                     || CASE WHEN v_hide THEN ' (nama peserta disembunyikan).' ELSE '.' END
                ELSE 'Sesi live scoring dihentikan untuk babak ' || v_stage.name || ' cabang ' || COALESCE(v_branch_name, 'Semua Cabang') || '.'
            END,
            'Success'
        );
    END IF;

    RETURN to_jsonb(v_session);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Bacaan publik (tanpa login) berdasarkan kode penyelenggara
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_live_sessions(p_tenant_code TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    WITH sess AS (
        SELECT ls.*
        FROM public.live_sessions ls
        WHERE UPPER(ls.tenant_code) = UPPER(TRIM(COALESCE(p_tenant_code, '')))
    ),
    info AS (
        SELECT tenant_id, tenant_name, event_name, tenant_code
        FROM sess
        ORDER BY updated_at DESC
        LIMIT 1
    )
    SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM info) THEN jsonb_build_object('found', false)
        ELSE (
            SELECT jsonb_build_object(
                'found', true,
                'tenant_id', i.tenant_id,
                'tenant_name', i.tenant_name,
                'event_name', i.event_name,
                'tenant_code', i.tenant_code,
                'sessions', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', r.id,
                        'stage_id', r.stage_id,
                        'display', r.display,
                        'updated_at', r.updated_at
                    ) ORDER BY r.display ->> 'branch_name', r.display ->> 'stage_name', r.started_at)
                    FROM sess r
                    WHERE r.is_active = true
                ), '[]'::jsonb)
            )
            FROM info i
        )
    END;
$$;

REVOKE EXECUTE ON FUNCTION public.live_stage_order(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.live_participation_maqras(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.live_session_build_display(UUID, UUID, BOOLEAN, INT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.live_session_control(UUID, TEXT, UUID, BOOLEAN, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_session_control(UUID, TEXT, UUID, BOOLEAN, INT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_live_sessions(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_live_sessions(TEXT) TO anon, authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261127')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261128 (salinan utuh dari supabase/migrations/20261128_optional_lottery_number.sql)
-- #############################################################################

-- =============================================================================
-- 20261128 — Nomor undian peserta boleh kosong saat pendaftaran/impor
-- Aman dijalankan berulang (idempotent). Tidak mengubah data.
--
-- Sebelumnya kolom participants.lottery_number wajib unik per (penyelenggara, cabang),
-- sehingga dua peserta di cabang yang sama tanpa nomor undian (string kosong) saling
-- bertabrakan dan impor gagal. Nomor undian resmi per babak diberikan saat undian
-- (draw_lottery_server, disimpan di stage_participations), jadi saat pendaftaran
-- nomor ini boleh kosong.
--
-- Perubahan: batasan unik lama diganti indeks unik parsial yang hanya berlaku untuk
-- nomor undian yang terisi. Nomor yang terisi tetap tidak boleh ganda dalam satu cabang.
-- =============================================================================

DO $$
DECLARE
    v_con RECORD;
BEGIN
    FOR v_con IN
        SELECT c.conname
        FROM pg_constraint c
        WHERE c.conrelid = 'public.participants'::regclass
          AND c.contype = 'u'
          AND (
              SELECT array_agg(a.attname::text ORDER BY a.attname::text)
              FROM unnest(c.conkey) k(attnum)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
          ) = ARRAY['branch_id', 'lottery_number', 'tenant_id']
    LOOP
        EXECUTE format('ALTER TABLE public.participants DROP CONSTRAINT %I', v_con.conname);
    END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_participants_branch_lottery_filled
    ON public.participants (tenant_id, branch_id, lottery_number)
    WHERE btrim(lottery_number) <> '';

ALTER TABLE public.participants ALTER COLUMN lottery_number SET DEFAULT '';

INSERT INTO public.app_schema_versions (version)
VALUES ('20261128')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261129 (salinan utuh dari supabase/migrations/20261129_tenant_logo.sql)
-- #############################################################################

-- =============================================================================
-- 20261129 — Logo penyelenggara (tenant) untuk header layar Live publik
-- Aman dijalankan berulang (idempotent).
--
-- 1. tenants.logo_url: tautan https:// ATAU gambar terunggah yang disimpan sebagai
--    data URI (png/jpeg/webp/gif, diperkecil di peramban, maks. ±150 KB).
-- 2. live_sessions.tenant_logo_url: salinan logo untuk layar publik. Tabel tenants
--    tertutup bagi anon, jadi logo ikut didenormalisasi seperti tenant_name.
--    Disinkronkan otomatis lewat trigger (saat sesi dibuat/diubah dan saat logo diubah).
-- 3. get_live_sessions mengembalikan tenant_logo_url.
-- =============================================================================

ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS logo_url TEXT;

ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_logo_url_check;
ALTER TABLE public.tenants ADD CONSTRAINT tenants_logo_url_check CHECK (
    logo_url IS NULL
    OR (
        length(logo_url) <= 200000
        AND (
            logo_url ~* '^https://[^[:space:]"''<>]+$'
            OR logo_url ~ '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$'
        )
    )
);

ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS tenant_logo_url TEXT;

-- Isi logo pada sesi live setiap kali baris dibuat atau diubah
CREATE OR REPLACE FUNCTION public.live_sessions_fill_tenant_logo()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    SELECT t.logo_url INTO NEW.tenant_logo_url FROM public.tenants t WHERE t.id = NEW.tenant_id;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_live_sessions_fill_tenant_logo ON public.live_sessions;
CREATE TRIGGER trg_live_sessions_fill_tenant_logo
    BEFORE INSERT OR UPDATE ON public.live_sessions
    FOR EACH ROW EXECUTE FUNCTION public.live_sessions_fill_tenant_logo();

-- Saat logo penyelenggara diubah, perbarui sesi live miliknya
CREATE OR REPLACE FUNCTION public.tenants_sync_live_logo()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE public.live_sessions
    SET tenant_logo_url = NEW.logo_url
    WHERE tenant_id = NEW.id
      AND tenant_logo_url IS DISTINCT FROM NEW.logo_url;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenants_sync_live_logo ON public.tenants;
CREATE TRIGGER trg_tenants_sync_live_logo
    AFTER UPDATE OF logo_url ON public.tenants
    FOR EACH ROW
    WHEN (OLD.logo_url IS DISTINCT FROM NEW.logo_url)
    EXECUTE FUNCTION public.tenants_sync_live_logo();

REVOKE EXECUTE ON FUNCTION public.live_sessions_fill_tenant_logo() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tenants_sync_live_logo() FROM PUBLIC, anon, authenticated;

-- Isi logo untuk sesi yang sudah ada
UPDATE public.live_sessions ls
SET tenant_logo_url = t.logo_url
FROM public.tenants t
WHERE t.id = ls.tenant_id
  AND ls.tenant_logo_url IS DISTINCT FROM t.logo_url;

-- Bacaan publik: sama seperti 20261127, ditambah tenant_logo_url
CREATE OR REPLACE FUNCTION public.get_live_sessions(p_tenant_code TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    WITH sess AS (
        SELECT ls.*
        FROM public.live_sessions ls
        WHERE UPPER(ls.tenant_code) = UPPER(TRIM(COALESCE(p_tenant_code, '')))
    ),
    info AS (
        SELECT tenant_id, tenant_name, event_name, tenant_code, tenant_logo_url
        FROM sess
        ORDER BY updated_at DESC
        LIMIT 1
    )
    SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM info) THEN jsonb_build_object('found', false)
        ELSE (
            SELECT jsonb_build_object(
                'found', true,
                'tenant_id', i.tenant_id,
                'tenant_name', i.tenant_name,
                'event_name', i.event_name,
                'tenant_code', i.tenant_code,
                'tenant_logo_url', i.tenant_logo_url,
                'sessions', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', r.id,
                        'stage_id', r.stage_id,
                        'display', r.display,
                        'updated_at', r.updated_at
                    ) ORDER BY r.display ->> 'branch_name', r.display ->> 'stage_name', r.started_at)
                    FROM sess r
                    WHERE r.is_active = true
                ), '[]'::jsonb)
            )
            FROM info i
        )
    END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_live_sessions(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_live_sessions(TEXT) TO anon, authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261129')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261130 (salinan utuh dari supabase/migrations/20261130_birth_date_lottery_guard.sql)
-- #############################################################################

-- =============================================================================
-- 20261130 — Tanggal lahir peserta, usia di layar Live, dan perlindungan nomor undian
-- Aman dijalankan berulang (idempotent).
--
-- 1. participants.birth_date (boleh kosong).
-- 2. live_session_build_display menambahkan 'age' (usia dalam tahun, dihitung server
--    pada hari tampil). Tanggal lahir sendiri TIDAK dikirim ke layar publik.
-- 3. Nomor undian hasil undian babak (stage_participations.lottery_number) tidak boleh
--    dikosongkan oleh penyimpanan data peserta. Sebelumnya, mengedit/mengimpor peserta
--    menyalin nomor undian pendaftaran (yang kini boleh kosong) ke seluruh babak peserta.
-- 4. Pemulihan: nomor undian yang terhapus dipulihkan dari riwayat undian terakhir
--    (lottery_draw_logs) per babak yang belum disahkan.
-- =============================================================================

-- 1. Tanggal lahir ---------------------------------------------------------------
ALTER TABLE public.participants ADD COLUMN IF NOT EXISTS birth_date DATE;
ALTER TABLE public.participants DROP CONSTRAINT IF EXISTS participants_birth_date_check;
ALTER TABLE public.participants ADD CONSTRAINT participants_birth_date_check
    CHECK (birth_date IS NULL OR birth_date >= DATE '1900-01-01');

-- 2. Usia di layar Live (sama dengan 20261127, ditambah 'age') --------------------
CREATE OR REPLACE FUNCTION public.live_session_build_display(
    p_stage_id UUID,
    p_stage_participation_id UUID,
    p_hide_names BOOLEAN,
    p_maqra_index INT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_participant JSONB := NULL;
    v_position INT := NULL;
    v_total INT := 0;
BEGIN
    SELECT s.id, s.name, s.branch_id, COALESCE(b.name, 'Semua Cabang') AS branch_name
    INTO v_stage
    FROM public.stages s
    LEFT JOIN public.branches b ON b.id = s.branch_id
    WHERE s.id = p_stage_id;

    SELECT COUNT(*)::int INTO v_total FROM public.live_stage_order(p_stage_id);

    IF p_stage_participation_id IS NOT NULL THEN
        SELECT o.pos INTO v_position
        FROM public.live_stage_order(p_stage_id) o
        WHERE o.stage_participation_id = p_stage_participation_id;

        SELECT jsonb_build_object(
            'lottery_number', COALESCE(NULLIF(sp.lottery_number, ''), p.lottery_number, '-'),
            'name', CASE WHEN p_hide_names THEN NULL ELSE p.name END,
            'father_name', CASE WHEN p_hide_names THEN NULL ELSE NULLIF(TRIM(COALESCE(p.father_name, '')), '') END,
            'age', CASE
                WHEN p.birth_date IS NULL OR p.birth_date > CURRENT_DATE THEN NULL
                ELSE date_part('year', age(CURRENT_DATE, p.birth_date))::int
            END,
            'name_hidden', COALESCE(p_hide_names, false),
            'origin', COALESCE(NULLIF(k.name, ''), '-'),
            'branch_name', COALESCE(bp.name, v_stage.branch_name),
            'maqra_count', (
                SELECT COUNT(*)::int FROM public.assigned_maqras am WHERE am.stage_participation_id = sp.id
            ),
            'maqra', CASE WHEN p_maqra_index IS NULL THEN NULL ELSE (
                SELECT jsonb_build_object(
                    'index', m.idx,
                    'surah_name', m.surah_name,
                    'surah_number', m.surah_number,
                    'start_ayah', m.start_ayah,
                    'end_ayah', m.end_ayah,
                    'page_start', m.page_start,
                    'page_end', m.page_end
                )
                FROM public.live_participation_maqras(sp.id) m
                WHERE m.idx = p_maqra_index
            ) END
        )
        INTO v_participant
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches bp ON bp.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.id = p_stage_participation_id
          AND sp.stage_id = p_stage_id;
    END IF;

    RETURN jsonb_build_object(
        'stage_name', v_stage.name,
        'branch_name', v_stage.branch_name,
        'hide_names', COALESCE(p_hide_names, false),
        'participant', v_participant,
        'position', v_position,
        'total', v_total,
        'updated_at', now()
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.live_session_build_display(UUID, UUID, BOOLEAN, INT) FROM PUBLIC, anon, authenticated;

-- 3. Nomor undian babak tidak boleh dikosongkan oleh penyimpanan biasa -------------
CREATE OR REPLACE FUNCTION public.stage_participations_keep_lottery()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    -- Pengecualian: atur nomor undian manual (set_stage_lottery_numbers, migrasi 20261201)
    IF COALESCE(current_setting('mtq.lottery_manual_active', true), 'false') = 'true' THEN
        RETURN NEW;
    END IF;
    IF btrim(COALESCE(OLD.lottery_number, '')) <> ''
       AND btrim(COALESCE(NEW.lottery_number, '')) = '' THEN
        NEW.lottery_number := OLD.lottery_number;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.stage_participations_keep_lottery() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sp_keep_lottery ON public.stage_participations;
CREATE TRIGGER trg_sp_keep_lottery
    BEFORE UPDATE OF lottery_number ON public.stage_participations
    FOR EACH ROW EXECUTE FUNCTION public.stage_participations_keep_lottery();

-- 4. Pulihkan nomor undian dari riwayat undian terakhir per babak -----------------
--    Hanya baris yang nomornya kosong atau sama dengan nomor pendaftaran (tanda tertimpa),
--    dan hanya babak yang belum disahkan.
WITH latest_log AS (
    SELECT DISTINCT ON (l.stage_id) l.stage_id, l.draw_results
    FROM public.lottery_draw_logs l
    WHERE l.stage_id IS NOT NULL
      AND COALESCE(l.draw_mode, 'both') IN ('lottery_number', 'both')
    ORDER BY l.stage_id, l.draw_version DESC, l.created_at DESC
),
drawn AS (
    SELECT ll.stage_id,
           (elem ->> 'participantId') AS participant_id,
           NULLIF(btrim(elem ->> 'lotteryNumber'), '') AS lottery_number
    FROM latest_log ll
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(ll.draw_results) = 'array' THEN ll.draw_results ELSE '[]'::jsonb END
    ) elem
)
UPDATE public.stage_participations sp
SET lottery_number = d.lottery_number,
    updated_at = now()
FROM drawn d, public.participants p, public.stages s
WHERE d.lottery_number IS NOT NULL
  AND d.participant_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND sp.stage_id = d.stage_id
  AND sp.participant_id = d.participant_id::uuid
  AND p.id = sp.participant_id
  AND s.id = sp.stage_id
  AND COALESCE(s.is_finalized, false) = false
  AND (
      btrim(COALESCE(sp.lottery_number, '')) = ''
      OR btrim(sp.lottery_number) = btrim(COALESCE(p.lottery_number, ''))
  )
  AND sp.lottery_number IS DISTINCT FROM d.lottery_number;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261130')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261201 (salinan utuh dari supabase/migrations/20261201_stage_lottery_manual.sql)
-- #############################################################################

-- =============================================================================
-- 20261201 — Nomor undian melekat pada babak + atur nomor undian manual
-- Aman dijalankan berulang (idempotent).
--
-- 1. advance_stage_qualifiers: peserta yang lolos ke babak berikutnya (Semifinal/Final)
--    masuk TANPA nomor undian. Sebelumnya nomor undian pendaftaran disalin ke babak baru,
--    sehingga Final memakai nomor lama, bukan hasil undian Final.
--    (Sama dengan 20261126; hanya kolom lottery_number pada INSERT yang berubah.)
-- 2. set_stage_lottery_numbers(p_stage_id, p_entries): admin penyelenggara mengatur nomor undian
--    babak secara manual. Nomor tidak boleh kembar dalam satu babak, babak yang sudah disahkan
--    terkunci, dan setiap perubahan tercatat di audit_logs (LOTTERY_MANUAL_SET).
-- 3. Perlindungan 20261130 (nomor undian tidak bisa dikosongkan) dikecualikan untuk RPC manual,
--    agar admin bisa mengosongkan nomor dengan sengaja.
-- 4. Layar Live: babak yang belum diundi menampilkan "-" (tidak lagi memakai nomor pendaftaran).
-- =============================================================================

-- 1. Pengesahan babak: peserta lolos masuk tanpa nomor undian ------------------
CREATE OR REPLACE FUNCTION public.advance_stage_qualifiers(p_stage_id uuid, p_next_stage_id uuid, p_qualified_participant_ids uuid[], p_override_reasons jsonb DEFAULT '{}'::jsonb, p_rankings_snapshot jsonb DEFAULT '[]'::jsonb, p_tie_resolution jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor_id UUID;
    v_actor RECORD;
    v_stage RECORD;
    v_next_stage public.stages%ROWTYPE;
    v_override_key TEXT;
    v_override_val TEXT;
    v_participation_count INT;
    v_qualified_count INT;
    v_assigned_judges_count INT;
    v_unassigned_maqra_count INT;
    v_incomplete_count INT;
    v_invalid_participant_count INT;
    v_unjustified_override_count INT;
    v_unresolved_critical_tie_count INT := 0;
    v_computed_data JSONB;
    v_rankings_arr JSONB;
    v_rubric_version_id UUID;
    v_tie_break_rule_used TEXT;
    v_champion_count INT;
    v_authoritative_snapshot JSONB;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;

    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'Babak ini sudah pernah difinalisasi sebelumnya.';
    END IF;

    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda tidak memiliki wewenang administrator pada tenant ini.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;

    SELECT COUNT(*) INTO v_participation_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak');

    IF v_participation_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Tidak ada peserta terdaftar pada babak ini.';
    END IF;

    v_qualified_count := COALESCE(array_length(p_qualified_participant_ids, 1), 0);
    v_champion_count := GREATEST(1, COALESCE(v_stage.champion_count, 3));

    IF p_next_stage_id IS NOT NULL THEN
        IF v_stage.qualification_quota <= 0 THEN
            RAISE EXCEPTION 'Kuota kelulusan pada babak ini tidak valid.';
        END IF;
        IF v_qualified_count > v_stage.qualification_quota THEN
            RAISE EXCEPTION 'Jumlah peserta yang diloloskan (%) melebihi kuota babak (%).', v_qualified_count, v_stage.qualification_quota;
        END IF;
    END IF;

    IF p_override_reasons IS NOT NULL AND jsonb_typeof(p_override_reasons) = 'object' THEN
        FOR v_override_key, v_override_val IN
            SELECT key, value #>> '{}' FROM jsonb_each(p_override_reasons)
        LOOP
            IF v_override_val IS NULL OR LENGTH(TRIM(v_override_val)) < 5 THEN
                RAISE EXCEPTION 'Pengesahan babak ditolak: Alasan override manual untuk peserta % wajib diisi minimal 5 karakter.', v_override_key;
            END IF;
        END LOOP;
    END IF;

    SELECT COUNT(DISTINCT ja.judge_profile_id) INTO v_assigned_judges_count
    FROM public.judge_assignments ja
    JOIN public.tenant_memberships tm
      ON tm.tenant_id = ja.tenant_id
     AND tm.profile_id = ja.judge_profile_id
     AND tm.status = 'Aktif'
    WHERE ja.tenant_id = v_stage.tenant_id
      AND ja.stage_id = p_stage_id
      AND (v_stage.branch_id IS NULL OR ja.branch_id IS NULL OR ja.branch_id = v_stage.branch_id)
      AND ja.status = 'Aktif';

    IF v_assigned_judges_count = 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Belum ada penugasan majelis hakim resmi (judge_assignments) yang aktif pada babak ini.';
    END IF;

    IF v_qualified_count > 0 THEN
        SELECT COUNT(*) INTO v_invalid_participant_count
        FROM unnest(p_qualified_participant_ids) AS q_pid
        LEFT JOIN public.stage_participations sp
               ON sp.participant_id = q_pid
              AND sp.stage_id = p_stage_id
              AND sp.tenant_id = v_stage.tenant_id
        LEFT JOIN public.participants p
               ON p.id = q_pid
              AND p.tenant_id = v_stage.tenant_id
        WHERE sp.id IS NULL
           OR (v_stage.branch_id IS NOT NULL AND p.branch_id <> v_stage.branch_id);

        IF v_invalid_participant_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Terdapat peserta lolos yang tidak terdaftar pada babak atau cabang lomba ini.';
        END IF;
    END IF;

    SELECT COUNT(*) INTO v_unassigned_maqra_count
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      -- Peserta Ditolak memang tidak diundi, jadi tidak dihitung "belum punya maqra"
      AND NOT EXISTS (SELECT 1 FROM public.participants px WHERE px.id = sp.participant_id AND px.verification_status = 'Ditolak')
      AND NOT EXISTS (
          SELECT 1 FROM public.assigned_maqras am
          WHERE am.stage_participation_id = sp.id
            AND am.tenant_id = v_stage.tenant_id
      );

    IF v_unassigned_maqra_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang belum memiliki penetapan maqra pada babak ini.', v_unassigned_maqra_count;
    END IF;

    -- Bidang tanpa hakim sama sekali dilaporkan lebih dulu (pesan paling jelas)
    IF COALESCE(array_length(public.get_stage_uncovered_fields(p_stage_id, public.stage_effective_rubric(p_stage_id)), 1), 0) > 0 THEN
        RAISE EXCEPTION 'FIELD_WITHOUT_JUDGE: Pengesahan babak ditolak: bidang % belum dipegang hakim mana pun pada babak ini. Tugaskan hakim untuk bidang tersebut, lalu nilai ulang pesertanya.',
            array_to_string(public.get_stage_uncovered_fields(p_stage_id, public.stage_effective_rubric(p_stage_id)), ', ');
    END IF;

    -- Kelengkapan per bidang: setiap peserta (kecuali Ditolak) wajib punya lembar final untuk
    -- setiap (maqra x bidang) dari minimal satu hakim pemegang bidang itu. Tidak harus semua hakim.
    SELECT COUNT(*) INTO v_incomplete_count
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    CROSS JOIN LATERAL public.stage_participation_field_coverage(sp.id, public.stage_effective_rubric(p_stage_id)) cov
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id
      AND p.verification_status <> 'Ditolak'
      AND (COALESCE(cov.required_units, 0) = 0 OR cov.covered_units < cov.required_units);

    IF v_incomplete_count > 0 THEN
        RAISE EXCEPTION 'Pengesahan babak ditolak: Masih terdapat % peserta yang penilaiannya belum difinalisasi untuk semua bidang rubrik. Setiap bidang wajib punya minimal satu lembar final dari hakim pemegang bidang itu.', v_incomplete_count;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT * INTO v_next_stage FROM public.stages WHERE id = p_next_stage_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Babak lanjutan tidak ditemukan.';
        END IF;
        IF v_next_stage.tenant_id <> v_stage.tenant_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian tenant: Babak lanjutan berada pada tenant berbeda.';
        END IF;
        IF v_stage.branch_id IS NOT NULL AND v_next_stage.branch_id IS NOT NULL AND v_next_stage.branch_id <> v_stage.branch_id THEN
            RAISE EXCEPTION 'Ketidaksesuaian cabang: Babak lanjutan berada pada cabang lomba berbeda.';
        END IF;
    END IF;

    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    v_computed_data := public.compute_stage_rankings(p_stage_id);
    v_rankings_arr := COALESCE(v_computed_data -> 'rankings', '[]'::jsonb);

    -- 20261126: nilai juara gabungan wajib memakai babak sumber yang sudah disahkan
    IF jsonb_array_length(COALESCE(v_computed_data -> 'combined_scoring' -> 'pending_sources', '[]'::jsonb)) > 0 THEN
        RAISE EXCEPTION 'COMBINED_SOURCE_NOT_RATIFIED: Pengesahan babak ditolak: nilai juara gabungan memakai nilai babak % yang belum disahkan. Sahkan babak tersebut lebih dulu.',
            (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_computed_data -> 'combined_scoring' -> 'pending_sources') x);
    END IF;

    -- Hakim multi-bidang: setiap bidang rubrik wajib dipegang minimal satu hakim
    IF jsonb_array_length(COALESCE(v_computed_data -> 'uncovered_fields', '[]'::jsonb)) > 0 THEN
        RAISE EXCEPTION 'FIELD_WITHOUT_JUDGE: Pengesahan babak ditolak: bidang % belum dipegang hakim mana pun pada babak ini. Tugaskan hakim untuk bidang tersebut, lalu nilai ulang pesertanya.',
            (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_computed_data -> 'uncovered_fields') x);
    END IF;
    v_rubric_version_id := NULLIF(v_computed_data ->> 'rubric_version_id', '')::uuid;
    SELECT COALESCE(string_agg(elem, ' > '), 'total > Tajwid > Lagu > Fashahah')
    INTO v_tie_break_rule_used
    FROM jsonb_array_elements_text(COALESCE(v_computed_data -> 'tie_break_order', '["total","Tajwid","Lagu","Fashahah"]'::jsonb)) AS elem;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    tie_groups AS (
        SELECT
            pr.true_rank,
            COUNT(*) AS group_size,
            MIN(pr.display_order) AS min_order,
            MAX(pr.display_order) AS max_order,
            -- T1: SETIAP peserta dalam kelompok seri wajib punya urutan pleno (bilangan bulat) dan alasan >= 5 karakter
            BOOL_AND(
                p_tie_resolution IS NOT NULL
                AND jsonb_typeof(p_tie_resolution) = 'object'
                AND COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
            ) AS has_tie_resolution,
            BOOL_AND(
                p_override_reasons IS NOT NULL
                AND jsonb_typeof(p_override_reasons) = 'object'
                AND LENGTH(TRIM(COALESCE(p_override_reasons ->> pr.participant_id::text, ''))) >= 5
            ) AS has_override_reason,
            COUNT(DISTINCT CASE
                WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                THEN (p_tie_resolution ->> pr.participant_id::text)::int
            END) AS distinct_positions,
            MIN(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS min_position,
            MAX(CASE WHEN COALESCE(p_tie_resolution ->> pr.participant_id::text, '') ~ '^[0-9]+$'
                     THEN (p_tie_resolution ->> pr.participant_id::text)::int END) AS max_position
        FROM parsed_rankings pr
        WHERE pr.is_tied = true
        GROUP BY pr.true_rank
    )
    SELECT COUNT(*) INTO v_unresolved_critical_tie_count
    FROM tie_groups tg
    WHERE (
        (p_next_stage_id IS NOT NULL AND tg.min_order <= v_stage.qualification_quota AND tg.max_order > v_stage.qualification_quota)
        OR
        (p_next_stage_id IS NULL AND tg.true_rank <= v_champion_count)
    )
    AND NOT (
        tg.has_tie_resolution
        AND tg.has_override_reason
        AND tg.distinct_positions = tg.group_size
        AND tg.min_position = 1
        AND tg.max_position = tg.group_size
    );

    IF v_unresolved_critical_tie_count > 0 THEN
        RAISE EXCEPTION 'UNRESOLVED_CRITICAL_TIE: Pengesahan babak diblokir: Terjadi nilai seri identik pada seluruh kriteria tie-break di batas kuota atau podium juara. Keputusan pleno wajib mencakup SELURUH peserta yang seri dengan urutan unik 1..n (p_tie_resolution) dan alasan minimal 5 karakter untuk setiap peserta (p_override_reasons).';
    END IF;

    WITH parsed_rankings AS (
        SELECT
            (elem ->> 'stage_participation_id')::uuid AS stage_participation_id,
            (elem ->> 'participant_id')::uuid AS participant_id,
            elem ->> 'lottery_number' AS lottery_number,
            (elem ->> 'computed_score')::numeric AS computed_score,
            (elem ->> 'rank')::int AS true_rank,
            (elem ->> 'display_order')::int AS display_order,
            COALESCE((elem ->> 'is_tied')::boolean, false) AS is_tied
        FROM jsonb_array_elements(v_rankings_arr) AS elem
    ),
    resolved_order AS (
        SELECT
            pr.stage_participation_id,
            pr.participant_id,
            pr.computed_score,
            pr.true_rank,
            pr.is_tied,
            ROW_NUMBER() OVER (
                ORDER BY
                    pr.true_rank ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND (p_tie_resolution ->> pr.participant_id::text) ~ '^[0-9]+(\.[0-9]+)?$'
                        THEN (p_tie_resolution ->> pr.participant_id::text)::numeric
                        ELSE NULL
                    END ASC NULLS LAST,
                    CASE
                        WHEN pr.is_tied
                             AND p_tie_resolution IS NOT NULL
                             AND jsonb_typeof(p_tie_resolution) = 'object'
                             AND LOWER(COALESCE(p_tie_resolution ->> pr.participant_id::text, '')) IN ('true', 'qualified', 'lolos', 'winner')
                        THEN 0
                        WHEN pr.is_tied AND (pr.participant_id = ANY(p_qualified_participant_ids))
                        THEN 0
                        ELSE 1
                    END ASC,
                    pr.display_order ASC
            )::int AS resolved_rank
        FROM parsed_rankings pr
    )
    UPDATE public.stage_participations sp
    SET final_score = ro.computed_score,
        -- S1: seri yang tidak diputus pleno (di luar posisi kritis) berbagi peringkat yang sama;
        --     nomor undian hanya dipakai untuk urutan tampilan, bukan peringkat resmi
        rank = CASE
            WHEN ro.is_tied
                 AND NOT (COALESCE(p_tie_resolution ->> ro.participant_id::text, '') ~ '^[0-9]+$')
            THEN ro.true_rank
            ELSE ro.resolved_rank
        END
    FROM resolved_order ro
    WHERE sp.id = ro.stage_participation_id;

    IF p_next_stage_id IS NOT NULL THEN
        SELECT COUNT(*) INTO v_unjustified_override_count
        FROM public.stage_participations sp
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id
          AND (
              (sp.participant_id = ANY(p_qualified_participant_ids) AND sp.rank > v_stage.qualification_quota)
              OR
              (NOT (sp.participant_id = ANY(p_qualified_participant_ids)) AND sp.rank <= v_stage.qualification_quota)
          )
          AND LENGTH(TRIM(COALESCE(p_override_reasons ->> sp.participant_id::text, ''))) < 5;

        IF v_unjustified_override_count > 0 THEN
            RAISE EXCEPTION 'Pengesahan babak ditolak: Setiap perubahan kelulusan terhadap peringkat kuota (meloloskan di luar kuota atau menggugurkan di dalam kuota) wajib disertai alasan override minimal 5 karakter.';
        END IF;
    END IF;

    IF p_next_stage_id IS NOT NULL THEN
        UPDATE public.stage_participations sp
        SET is_qualified = (sp.participant_id = ANY(p_qualified_participant_ids)),
            champion_rank = NULL,
            champion_title = NULL,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE WHEN sp.participant_id = ANY(p_qualified_participant_ids) THEN 'Lolos Kuota Peringkat' ELSE 'Tidak Masuk Kuota' END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    ELSE
        UPDATE public.stage_participations sp
        SET is_qualified = false,
            champion_rank = CASE WHEN sp.rank <= v_champion_count THEN sp.rank ELSE NULL END,
            champion_title = CASE WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text ELSE NULL END,
            status = 'Lengkap',
            qualification_reason = COALESCE(
                NULLIF(TRIM(p_override_reasons ->> sp.participant_id::text), ''),
                CASE
                    WHEN sp.rank <= v_champion_count THEN 'Juara ' || sp.rank::text
                    ELSE 'Finalis Peringkat ' || sp.rank::text
                END
            ),
            finalized_at = v_now,
            updated_at = v_now
        WHERE sp.stage_id = p_stage_id
          AND sp.tenant_id = v_stage.tenant_id;
    END IF;

    UPDATE public.participants p
    SET status = CASE
        WHEN p_next_stage_id IS NOT NULL THEN
            CASE WHEN p.id = ANY(p_qualified_participant_ids) THEN 'Menunggu' ELSE 'Gugur' END
        ELSE 'Final'
    END,
    updated_at = v_now
    WHERE p.id IN (
        SELECT participant_id FROM public.stage_participations
        WHERE stage_id = p_stage_id AND tenant_id = v_stage.tenant_id
    );

    IF p_next_stage_id IS NOT NULL AND v_qualified_count > 0 THEN
        INSERT INTO public.stage_participations (
            id,
            tenant_id,
            stage_id,
            participant_id,
            lottery_number,
            status,
            created_at,
            updated_at
        )
        SELECT
            gen_random_uuid(),
            v_stage.tenant_id,
            v_next_stage.id,
            q_pid,
            '', -- nomor undian babak baru diberikan lewat undian / atur manual
            'Belum Dimulai',
            v_now,
            v_now
        FROM unnest(p_qualified_participant_ids) AS q_pid
        WHERE NOT EXISTS (
            SELECT 1 FROM public.stage_participations sp_exist
            WHERE sp_exist.stage_id = v_next_stage.id
              AND sp_exist.participant_id = q_pid
        );
    END IF;

    UPDATE public.stages
    SET is_finalized = true,
        finalized_at = v_now,
        status = 'Selesai'
    WHERE id = p_stage_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'participant_id', sp.participant_id,
                'participantId', sp.participant_id,
                'participant_name', p.name,
                'participantName', p.name,
                'lottery_number', sp.lottery_number,
                'lotteryNumber', sp.lottery_number,
                'kafilah_name', COALESCE(k.name, '-'),
                'kafilahName', COALESCE(k.name, '-'),
                'branch_id', COALESCE(v_stage.branch_id, p.branch_id),
                'branchId', COALESCE(v_stage.branch_id, p.branch_id),
                'branch_name', COALESCE(b.name, 'Semua Cabang'),
                'branchName', COALESCE(b.name, 'Semua Cabang'),
                'stage_id', p_stage_id,
                'stageId', p_stage_id,
                'stage_name', v_stage.name,
                'stageName', v_stage.name,
                'final_score', sp.final_score,
                'totalScore', sp.final_score,
                'field_scores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'fieldScores', COALESCE(r_elem -> 'field_scores', '{}'::jsonb),
                'rank', sp.rank,
                'is_qualified', sp.is_qualified,
                'isQualified', sp.is_qualified,
                'champion_rank', sp.champion_rank,
                'championRank', sp.champion_rank,
                'champion_title', sp.champion_title,
                'championTitle', sp.champion_title,
                'qualification_reason', sp.qualification_reason,
                'reason', sp.qualification_reason,
                'tieBreakResolvedBy', r_elem ->> 'tie_break_note',
                -- 20261126: nilai babak ini sendiri dan rincian nilai juara gabungan (null bila tidak memakai gabungan)
                'stage_score', COALESCE((r_elem ->> 'stage_score')::numeric, sp.final_score),
                'stageScore', COALESCE((r_elem ->> 'stage_score')::numeric, sp.final_score),
                'combined_score', r_elem -> 'combined_score',
                'combinedScore', r_elem -> 'combined_score',
                'combined_components', r_elem -> 'combined_components',
                'combinedComponents', r_elem -> 'combined_components'
            )
            ORDER BY sp.rank ASC, sp.lottery_number ASC
        ),
        '[]'::jsonb
    ) INTO v_authoritative_snapshot
    FROM public.stage_participations sp
    JOIN public.participants p ON p.id = sp.participant_id
    LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
    LEFT JOIN public.branches b ON b.id = COALESCE(v_stage.branch_id, p.branch_id)
    LEFT JOIN LATERAL (
        SELECT elem
        FROM jsonb_array_elements(v_rankings_arr) AS elem
        WHERE (elem ->> 'participant_id')::uuid = sp.participant_id
        LIMIT 1
    ) r_match(r_elem) ON true
    WHERE sp.stage_id = p_stage_id
      AND sp.tenant_id = v_stage.tenant_id;

    INSERT INTO public.stage_result_snapshots (
        tenant_id,
        stage_id,
        branch_id,
        quota,
        rubric_version_id,
        tie_break_rule_used,
        finalized_by,
        rankings_snapshot
    )
    VALUES (
        v_stage.tenant_id,
        p_stage_id,
        v_stage.branch_id,
        CASE WHEN p_next_stage_id IS NOT NULL THEN v_stage.qualification_quota ELSE v_champion_count END,
        v_rubric_version_id,
        v_tie_break_rule_used,
        v_actor_id,
        v_authoritative_snapshot
    )
    ON CONFLICT (tenant_id, stage_id) DO NOTHING;

    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_FINALIZED',
        'Stage: ' || v_stage.name || ' (ID: ' || p_stage_id::text || ')',
        CASE
            WHEN p_next_stage_id IS NOT NULL THEN
                'Pengesahan resmi babak ' || v_stage.name || ' dengan ' || v_qualified_count::text || ' peserta diloloskan ke ' || COALESCE(v_next_stage.name, 'Babak Lanjutan')
            ELSE
                'Pengesahan resmi hasil kejuaraan babak final ' || v_stage.name || ' dengan ' || LEAST(v_participation_count, v_champion_count)::text || ' juara ditetapkan.'
        END || COALESCE(' Nilai juara gabungan: ' || (v_computed_data -> 'combined_scoring' ->> 'formula') || '.', ''),
        'Success'
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Babak berhasil disahkan secara resmi dan peserta lolos telah dipindahkan.',
        'qualified_count', v_qualified_count,
        'champion_count', CASE WHEN p_next_stage_id IS NULL THEN LEAST(v_participation_count, v_champion_count) ELSE 0 END,
        'next_stage_id', p_next_stage_id
    );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_stage_qualifiers(UUID, UUID, UUID[], JSONB, JSONB, JSONB) TO authenticated;

-- 3. Perlindungan nomor undian: boleh dikosongkan hanya lewat RPC manual -------
CREATE OR REPLACE FUNCTION public.stage_participations_keep_lottery()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('mtq.lottery_manual_active', true), 'false') = 'true' THEN
        RETURN NEW;
    END IF;
    IF btrim(COALESCE(OLD.lottery_number, '')) <> ''
       AND btrim(COALESCE(NEW.lottery_number, '')) = '' THEN
        NEW.lottery_number := OLD.lottery_number;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.stage_participations_keep_lottery() FROM PUBLIC, anon, authenticated;

-- 2. Atur nomor undian babak secara manual -------------------------------------
--    p_entries: [{"stage_participation_id": "<uuid>", "lottery_number": "07"}, ...]
--    Nomor kosong ("") = dikosongkan. Peserta babak yang tidak disebut tidak berubah.
CREATE OR REPLACE FUNCTION public.set_stage_lottery_numbers(p_stage_id UUID, p_entries JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor RECORD;
    v_stage RECORD;
    v_entry JSONB;
    v_sp RECORD;
    v_number TEXT;
    v_changes TEXT[] := ARRAY[]::TEXT[];
    v_changed INT := 0;
    v_dup TEXT;
    v_started BOOLEAN;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Anda harus masuk terlebih dahulu.';
    END IF;

    SELECT s.*, COALESCE(b.name, 'Semua Cabang') AS branch_name
    INTO v_stage
    FROM public.stages s
    LEFT JOIN public.branches b ON b.id = s.branch_id
    WHERE s.id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'STAGE_NOT_FOUND: Babak tidak ditemukan.';
    END IF;
    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator penyelenggara yang dapat mengatur nomor undian.';
    END IF;
    IF COALESCE(v_stage.is_finalized, false) THEN
        RAISE EXCEPTION 'STAGE_RESULT_LOCKED: Babak "%" sudah disahkan; nomor undian tidak dapat diubah.', v_stage.name;
    END IF;
    IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
        RAISE EXCEPTION 'LOTTERY_INVALID: Daftar nomor undian tidak valid.';
    END IF;

    -- Validasi semua baris dulu (semua atau tidak sama sekali)
    CREATE TEMP TABLE IF NOT EXISTS pg_temp.tmp_lottery_manual (
        sp_id UUID PRIMARY KEY,
        lottery_number TEXT NOT NULL
    ) ON COMMIT DROP;
    DELETE FROM pg_temp.tmp_lottery_manual;

    FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
        IF COALESCE(v_entry ->> 'stage_participation_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            RAISE EXCEPTION 'LOTTERY_INVALID: Data peserta tidak valid.';
        END IF;
        v_number := btrim(COALESCE(v_entry ->> 'lottery_number', ''));
        IF length(v_number) > 10 OR (v_number <> '' AND v_number !~ '^[0-9A-Za-z-]+$') THEN
            RAISE EXCEPTION 'LOTTERY_INVALID: Nomor undian "%" tidak valid (maks. 10 karakter: angka, huruf, atau tanda -).', v_number;
        END IF;
        SELECT sp.id INTO v_sp
        FROM public.stage_participations sp
        WHERE sp.id = (v_entry ->> 'stage_participation_id')::uuid AND sp.stage_id = p_stage_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'LOTTERY_INVALID_PARTICIPANT: Peserta tidak terdaftar pada babak ini.';
        END IF;
        INSERT INTO pg_temp.tmp_lottery_manual (sp_id, lottery_number)
        VALUES (v_sp.id, v_number)
        ON CONFLICT (sp_id) DO UPDATE SET lottery_number = EXCLUDED.lottery_number;
    END LOOP;

    -- Nomor tidak boleh kembar dalam satu babak (setelah perubahan diterapkan)
    SELECT n INTO v_dup FROM (
        SELECT COALESCE(t.lottery_number, btrim(COALESCE(sp.lottery_number, ''))) AS n
        FROM public.stage_participations sp
        LEFT JOIN pg_temp.tmp_lottery_manual t ON t.sp_id = sp.id
        WHERE sp.stage_id = p_stage_id
    ) x
    WHERE n <> ''
    GROUP BY n
    HAVING COUNT(*) > 1
    LIMIT 1;
    IF v_dup IS NOT NULL THEN
        RAISE EXCEPTION 'LOTTERY_DUPLICATE: Nomor undian "%" dipakai lebih dari satu peserta pada babak ini.', v_dup;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.judge_assessments ja
        JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
        WHERE sp.stage_id = p_stage_id
    ) INTO v_started;

    PERFORM set_config('mtq.lottery_manual_active', 'true', true);
    FOR v_sp IN
        SELECT sp.id, btrim(COALESCE(sp.lottery_number, '')) AS old_number, t.lottery_number AS new_number, p.name
        FROM pg_temp.tmp_lottery_manual t
        JOIN public.stage_participations sp ON sp.id = t.sp_id
        JOIN public.participants p ON p.id = sp.participant_id
        WHERE btrim(COALESCE(sp.lottery_number, '')) IS DISTINCT FROM t.lottery_number
        ORDER BY p.name
    LOOP
        UPDATE public.stage_participations
        SET lottery_number = v_sp.new_number, updated_at = now()
        WHERE id = v_sp.id;
        v_changed := v_changed + 1;
        v_changes := v_changes || (v_sp.name || ': ' || COALESCE(NULLIF(v_sp.old_number, ''), '-') || ' → ' || COALESCE(NULLIF(v_sp.new_number, ''), '-'));
    END LOOP;
    PERFORM set_config('mtq.lottery_manual_active', 'false', true);

    IF v_changed > 0 THEN
        SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
        PERFORM set_config('mtq.rpc_audit_active', 'true', true);
        INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
        VALUES (
            v_stage.tenant_id,
            v_actor_id,
            COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
            'LOTTERY_MANUAL_SET',
            v_stage.name || ' - ' || v_stage.branch_name,
            'Nomor undian diatur manual (' || v_changed || ' peserta'
                || CASE WHEN v_started THEN ', penilaian babak sudah berjalan' ELSE '' END || '): '
                || left(array_to_string(v_changes, '; '), 1800),
            'Success'
        );
        PERFORM set_config('mtq.rpc_audit_active', 'false', true);
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'changed', v_changed,
        'assessments_started', v_started,
        'entries', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('stage_participation_id', sp.id, 'lottery_number', sp.lottery_number))
            FROM public.stage_participations sp
            WHERE sp.stage_id = p_stage_id
        ), '[]'::jsonb)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_stage_lottery_numbers(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_stage_lottery_numbers(UUID, JSONB) TO authenticated;

-- 4. Layar Live: nomor undian hanya dari babak --------------------------------
CREATE OR REPLACE FUNCTION public.live_session_build_display(
    p_stage_id UUID,
    p_stage_participation_id UUID,
    p_hide_names BOOLEAN,
    p_maqra_index INT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stage RECORD;
    v_participant JSONB := NULL;
    v_position INT := NULL;
    v_total INT := 0;
BEGIN
    SELECT s.id, s.name, s.branch_id, COALESCE(b.name, 'Semua Cabang') AS branch_name
    INTO v_stage
    FROM public.stages s
    LEFT JOIN public.branches b ON b.id = s.branch_id
    WHERE s.id = p_stage_id;

    SELECT COUNT(*)::int INTO v_total FROM public.live_stage_order(p_stage_id);

    IF p_stage_participation_id IS NOT NULL THEN
        SELECT o.pos INTO v_position
        FROM public.live_stage_order(p_stage_id) o
        WHERE o.stage_participation_id = p_stage_participation_id;

        SELECT jsonb_build_object(
            'lottery_number', COALESCE(NULLIF(btrim(sp.lottery_number), ''), '-'),
            'name', CASE WHEN p_hide_names THEN NULL ELSE p.name END,
            'father_name', CASE WHEN p_hide_names THEN NULL ELSE NULLIF(TRIM(COALESCE(p.father_name, '')), '') END,
            'age', CASE
                WHEN p.birth_date IS NULL OR p.birth_date > CURRENT_DATE THEN NULL
                ELSE date_part('year', age(CURRENT_DATE, p.birth_date))::int
            END,
            'name_hidden', COALESCE(p_hide_names, false),
            'origin', COALESCE(NULLIF(k.name, ''), '-'),
            'branch_name', COALESCE(bp.name, v_stage.branch_name),
            'maqra_count', (
                SELECT COUNT(*)::int FROM public.assigned_maqras am WHERE am.stage_participation_id = sp.id
            ),
            'maqra', CASE WHEN p_maqra_index IS NULL THEN NULL ELSE (
                SELECT jsonb_build_object(
                    'index', m.idx,
                    'surah_name', m.surah_name,
                    'surah_number', m.surah_number,
                    'start_ayah', m.start_ayah,
                    'end_ayah', m.end_ayah,
                    'page_start', m.page_start,
                    'page_end', m.page_end
                )
                FROM public.live_participation_maqras(sp.id) m
                WHERE m.idx = p_maqra_index
            ) END
        )
        INTO v_participant
        FROM public.stage_participations sp
        JOIN public.participants p ON p.id = sp.participant_id
        LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
        LEFT JOIN public.branches bp ON bp.id = COALESCE(v_stage.branch_id, p.branch_id)
        WHERE sp.id = p_stage_participation_id
          AND sp.stage_id = p_stage_id;
    END IF;

    RETURN jsonb_build_object(
        'stage_name', v_stage.name,
        'branch_name', v_stage.branch_name,
        'hide_names', COALESCE(p_hide_names, false),
        'participant', v_participant,
        'position', v_position,
        'total', v_total,
        'updated_at', now()
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.live_session_build_display(UUID, UUID, BOOLEAN, INT) FROM PUBLIC, anon, authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261201')
ON CONFLICT (version) DO NOTHING;


-- #############################################################################
-- KONSOLIDASI MIGRASI 20261202 (salinan utuh dari supabase/migrations/20261202_live_branding_settings.sql)
-- #############################################################################

-- =============================================================================
-- 20261202 — Layar Live: pengaturan Konten Situs, logo pendukung, logo tidak ikut realtime
-- Aman dijalankan berulang (idempotent).
--
-- 1. site_content menerima key 'live' (pengaturan layar Live dari Superadmin → Konten Situs).
-- 2. tenants.live_sponsor_logos: maks. 6 logo pendukung [{url, name}] (https:// atau data URI gambar).
-- 3. tenant_live_branding: salinan publik logo penyelenggara + logo pendukung (boleh dibaca anon),
--    disinkronkan otomatis dari tabel tenants lewat trigger.
-- 4. Logo TIDAK lagi disimpan di live_sessions. Sebelumnya logo ikut terkirim di setiap pembaruan
--    realtime layar Live (berat bila logo diunggah). Kini logo diambil SEKALI saat halaman dibuka lewat
--    get_live_branding(kode), terpisah dari get_live_sessions yang dibaca ulang berkala.
-- =============================================================================

-- 1. site_content: key 'landing' dan 'live' --------------------------------------
DO $$
DECLARE
    v_con RECORD;
BEGIN
    FOR v_con IN
        SELECT c.conname
        FROM pg_constraint c
        WHERE c.conrelid = 'public.site_content'::regclass
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%key%'
    LOOP
        EXECUTE format('ALTER TABLE public.site_content DROP CONSTRAINT %I', v_con.conname);
    END LOOP;
END;
$$;
ALTER TABLE public.site_content ADD CONSTRAINT site_content_key_check CHECK (key IN ('landing', 'live'));

-- 2. Logo pendukung penyelenggara -------------------------------------------------
CREATE OR REPLACE FUNCTION public.valid_live_sponsor_logos(p_logos JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_item JSONB;
    v_url TEXT;
BEGIN
    IF p_logos IS NULL THEN
        RETURN true;
    END IF;
    IF jsonb_typeof(p_logos) <> 'array' OR jsonb_array_length(p_logos) > 6 OR length(p_logos::text) > 500000 THEN
        RETURN false;
    END IF;
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_logos) LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN
            RETURN false;
        END IF;
        v_url := COALESCE(v_item ->> 'url', '');
        IF NOT (
            (v_url ~* '^https://[^[:space:]"''<>]+$' AND length(v_url) <= 2000)
            OR (v_url ~ '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$' AND length(v_url) <= 80000)
        ) THEN
            RETURN false;
        END IF;
        IF length(COALESCE(v_item ->> 'name', '')) > 80 THEN
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.valid_live_sponsor_logos(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.valid_live_sponsor_logos(JSONB) TO authenticated;

ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS live_sponsor_logos JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_live_sponsor_logos_check;
ALTER TABLE public.tenants ADD CONSTRAINT tenants_live_sponsor_logos_check
    CHECK (public.valid_live_sponsor_logos(live_sponsor_logos));

-- 3. Salinan publik untuk layar Live ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenant_live_branding (
    tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
    logo_url TEXT,
    sponsor_logos JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tenant_live_branding ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_live_branding_select_policy ON public.tenant_live_branding;
CREATE POLICY tenant_live_branding_select_policy ON public.tenant_live_branding
    FOR SELECT TO anon, authenticated
    USING (true);
REVOKE ALL ON public.tenant_live_branding FROM anon, authenticated;
GRANT SELECT ON public.tenant_live_branding TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.tenants_sync_live_branding()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    INSERT INTO public.tenant_live_branding (tenant_id, logo_url, sponsor_logos, updated_at)
    VALUES (NEW.id, NEW.logo_url, COALESCE(NEW.live_sponsor_logos, '[]'::jsonb), now())
    ON CONFLICT (tenant_id) DO UPDATE
    SET logo_url = EXCLUDED.logo_url,
        sponsor_logos = EXCLUDED.sponsor_logos,
        updated_at = now()
    WHERE public.tenant_live_branding.logo_url IS DISTINCT FROM EXCLUDED.logo_url
       OR public.tenant_live_branding.sponsor_logos IS DISTINCT FROM EXCLUDED.sponsor_logos;
    RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.tenants_sync_live_branding() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tenants_sync_live_branding ON public.tenants;
CREATE TRIGGER trg_tenants_sync_live_branding
    AFTER INSERT OR UPDATE OF logo_url, live_sponsor_logos ON public.tenants
    FOR EACH ROW EXECUTE FUNCTION public.tenants_sync_live_branding();

INSERT INTO public.tenant_live_branding (tenant_id, logo_url, sponsor_logos)
SELECT t.id, t.logo_url, COALESCE(t.live_sponsor_logos, '[]'::jsonb)
FROM public.tenants t
ON CONFLICT (tenant_id) DO UPDATE
SET logo_url = EXCLUDED.logo_url, sponsor_logos = EXCLUDED.sponsor_logos, updated_at = now();

-- 4. Logo tidak lagi ikut di data sesi Live (realtime) ---------------------------
DROP TRIGGER IF EXISTS trg_live_sessions_fill_tenant_logo ON public.live_sessions;
DROP TRIGGER IF EXISTS trg_tenants_sync_live_logo ON public.tenants;
UPDATE public.live_sessions SET tenant_logo_url = NULL WHERE tenant_logo_url IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_live_sessions(p_tenant_code TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    WITH sess AS (
        SELECT ls.*
        FROM public.live_sessions ls
        WHERE UPPER(ls.tenant_code) = UPPER(TRIM(COALESCE(p_tenant_code, '')))
    ),
    info AS (
        SELECT tenant_id, tenant_name, event_name, tenant_code
        FROM sess
        ORDER BY updated_at DESC
        LIMIT 1
    )
    SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM info) THEN jsonb_build_object('found', false)
        ELSE (
            SELECT jsonb_build_object(
                'found', true,
                'tenant_id', i.tenant_id,
                'tenant_name', i.tenant_name,
                'event_name', i.event_name,
                'tenant_code', i.tenant_code,
                'sessions', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', r.id,
                        'stage_id', r.stage_id,
                        'display', r.display,
                        'updated_at', r.updated_at
                    ) ORDER BY r.display ->> 'branch_name', r.display ->> 'stage_name', r.started_at)
                    FROM sess r
                    WHERE r.is_active = true
                ), '[]'::jsonb)
            )
            FROM info i
        )
    END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_live_sessions(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_live_sessions(TEXT) TO anon, authenticated;

-- Logo penyelenggara + logo pendukung untuk layar Live (dibaca sekali saat halaman dibuka)
CREATE OR REPLACE FUNCTION public.get_live_branding(p_tenant_code TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE((
        SELECT jsonb_build_object(
            'tenant_id', b.tenant_id,
            'tenant_logo_url', b.logo_url,
            'sponsor_logos', COALESCE(b.sponsor_logos, '[]'::jsonb)
        )
        FROM public.tenant_live_branding b
        WHERE b.tenant_id = (
            SELECT ls.tenant_id
            FROM public.live_sessions ls
            WHERE UPPER(ls.tenant_code) = UPPER(TRIM(COALESCE(p_tenant_code, '')))
            ORDER BY ls.updated_at DESC
            LIMIT 1
        )
    ), jsonb_build_object('tenant_logo_url', NULL, 'sponsor_logos', '[]'::jsonb));
$$;

REVOKE EXECUTE ON FUNCTION public.get_live_branding(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_live_branding(TEXT) TO anon, authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261202')
ON CONFLICT (version) DO NOTHING;
