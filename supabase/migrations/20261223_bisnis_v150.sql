-- =============================================================================
-- v1.5.0 — Paket bisnis
--   1. Tautan undangan Mode Demo (demo_invites): demo tidak lagi ditawarkan di halaman masuk.
--   2. Kuota harian Asisten AI (ai_assistant_usage): dipakai Edge Function `ai-assistant`.
--   3. Pembersihan Konten Situs: bagian landing page lama yang diganti di v1.5.0 dihapus dari isi
--      tersimpan agar teks baru tampil. Pilihan Superadmin yang lain (mis. tagline, gambar hero,
--      kontak) tetap dipertahankan.
-- Aman dijalankan berulang (idempoten).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TAUTAN UNDANGAN MODE DEMO
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.demo_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$'),
    recipient TEXT NOT NULL CHECK (char_length(btrim(recipient)) BETWEEN 1 AND 120),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    open_count INTEGER NOT NULL DEFAULT 0 CHECK (open_count >= 0),
    last_opened_at TIMESTAMPTZ,
    created_by UUID DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.demo_invites ENABLE ROW LEVEL SECURITY;

-- Hanya Superadmin yang dapat melihat, membuat, dan mencabut tautan. Pengunjung tidak membaca tabel ini;
-- mereka hanya memeriksa satu kode lewat fungsi di bawah.
DROP POLICY IF EXISTS demo_invites_superadmin_policy ON public.demo_invites;
CREATE POLICY demo_invites_superadmin_policy ON public.demo_invites
    FOR ALL TO authenticated
    USING (public.is_superadmin())
    WITH CHECK (public.is_superadmin());

REVOKE ALL ON public.demo_invites FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.demo_invites TO authenticated;

-- Status satu kode undangan: aktif | kedaluwarsa | dicabut | tidak_ditemukan
CREATE OR REPLACE FUNCTION public.demo_invite_status(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_code TEXT := upper(btrim(coalesce(p_code, '')));
    v_row public.demo_invites%ROWTYPE;
BEGIN
    IF v_code !~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$' THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    SELECT * INTO v_row FROM public.demo_invites WHERE code = v_code;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    RETURN jsonb_build_object(
        'status', CASE
            WHEN v_row.revoked_at IS NOT NULL THEN 'dicabut'
            WHEN v_row.expires_at <= now() THEN 'kedaluwarsa'
            ELSE 'aktif'
        END,
        'recipient', v_row.recipient,
        'expires_at', v_row.expires_at
    );
END;
$$;

-- Dipanggil saat pengunjung menekan "Mulai Demo": mencatat pembukaan bila tautan masih aktif.
CREATE OR REPLACE FUNCTION public.open_demo_invite(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_result JSONB := public.demo_invite_status(p_code);
BEGIN
    IF v_result->>'status' = 'aktif' THEN
        UPDATE public.demo_invites
           SET open_count = open_count + 1,
               last_opened_at = now()
         WHERE code = upper(btrim(p_code));
    END IF;
    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.demo_invite_status(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.open_demo_invite(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.demo_invite_status(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_demo_invite(TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. KUOTA HARIAN ASISTEN AI
--    Hari dihitung menurut zona Pasifik, sama dengan pergantian kuota harian Gemini API.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_assistant_usage (
    usage_date DATE NOT NULL,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    question_count INTEGER NOT NULL DEFAULT 0 CHECK (question_count >= 0),
    PRIMARY KEY (usage_date, user_id)
);

ALTER TABLE public.ai_assistant_usage ENABLE ROW LEVEL SECURITY;
-- Tanpa policy: tabel hanya diakses lewat fungsi di bawah (oleh Edge Function dengan kunci server).
REVOKE ALL ON public.ai_assistant_usage FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_ai_quota(p_user UUID, p_user_limit INTEGER, p_global_limit INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_day DATE := (now() AT TIME ZONE 'America/Los_Angeles')::date;
    v_total INTEGER;
    v_mine INTEGER;
BEGIN
    IF p_user IS NULL OR p_user_limit < 1 OR p_global_limit < 1 THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'invalid');
    END IF;
    -- Kunci per hari agar hitungan global tidak terlewati saat banyak pertanyaan bersamaan
    PERFORM pg_advisory_xact_lock(hashtext('ai_quota:' || v_day::text));
    SELECT coalesce(sum(question_count), 0) INTO v_total FROM public.ai_assistant_usage WHERE usage_date = v_day;
    SELECT coalesce(max(question_count), 0) INTO v_mine FROM public.ai_assistant_usage WHERE usage_date = v_day AND user_id = p_user;
    IF v_total >= p_global_limit THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'global');
    END IF;
    IF v_mine >= p_user_limit THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'user');
    END IF;
    INSERT INTO public.ai_assistant_usage (usage_date, user_id, question_count)
    VALUES (v_day, p_user, 1)
    ON CONFLICT (usage_date, user_id) DO UPDATE SET question_count = public.ai_assistant_usage.question_count + 1;
    RETURN jsonb_build_object('ok', true, 'remaining', p_user_limit - v_mine - 1);
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_quota(UUID, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_ai_quota(UUID, INTEGER, INTEGER) FROM anon, authenticated;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.consume_ai_quota(UUID, INTEGER, INTEGER) TO service_role;
        GRANT SELECT, INSERT, UPDATE ON public.ai_assistant_usage TO service_role;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. KONTEN SITUS: hapus bagian landing page lama yang diganti di v1.5.0
--    (Pengelola Platform, tahapan Pendaftaran/Verifikasi Berkas, kartu bergambar, tombol & tanya jawab lama).
--    Mulai v1.5.0 Konten Situs hanya menyimpan bagian yang benar-benar diubah Superadmin.
-- -----------------------------------------------------------------------------
UPDATE public.site_content
   SET content = (content
        #- '{hero,chip}' #- '{hero,subtitle}' #- '{hero,primaryCta}' #- '{hero,secondaryCta}'
        #- '{background,cards}'
        #- '{integrity,body}'
        #- '{faq,items}'
        #- '{footer,about}')
        - 'roles' - 'steps' - 'features' - 'cta' - 'nav'
 WHERE key = 'landing'
   AND content ?| ARRAY['hero', 'background', 'roles', 'steps', 'features', 'integrity', 'faq', 'cta', 'footer', 'nav'];
