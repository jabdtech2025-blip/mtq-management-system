-- =============================================================================
-- v1.6.0 — Cetak hasil & Pengumuman juara di layar Live
--   1. tenant_print_settings: penanda tangan & tempat cetak hasil per penyelenggara
--      (sama untuk semua admin penyelenggara itu).
--   2. Pengumuman juara di layar Live: kolom announce* di live_sessions,
--      live_announcement_payload() dan live_session_announce(). Hanya untuk babak yang
--      sudah disahkan dan punya juara; nama juara yang belum dibuka TIDAK dikirim ke layar publik.
--   3. live_session_control: perintah tampilan lain menutup pengumuman juara.
-- Aman dijalankan berulang (idempoten). Jalankan setelah 20261224_v152.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PENGATURAN CETAK
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenant_print_settings (
    tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tenant_print_settings DROP CONSTRAINT IF EXISTS tenant_print_settings_size_check;
ALTER TABLE public.tenant_print_settings ADD CONSTRAINT tenant_print_settings_size_check
    CHECK (jsonb_typeof(settings) = 'object' AND octet_length(settings::text) <= 4000);
ALTER TABLE public.tenant_print_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_print_settings_admin_policy ON public.tenant_print_settings;
CREATE POLICY tenant_print_settings_admin_policy ON public.tenant_print_settings
    FOR ALL TO authenticated
    USING (public.is_tenant_admin(tenant_id))
    WITH CHECK (public.is_tenant_admin(tenant_id));
REVOKE ALL ON public.tenant_print_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.tenant_print_settings TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. PENGUMUMAN JUARA (LIVE)
-- -----------------------------------------------------------------------------
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS announce BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS announce_revealed INT NOT NULL DEFAULT 0;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS announce_show_score BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS announce_show_origin BOOLEAN NOT NULL DEFAULT true;

-- Data juara untuk layar publik. Juara dibuka dari peringkat terakhir ke juara 1;
-- juara yang belum dibuka hanya dikirim peringkatnya (tanpa nama, asal, nilai).
CREATE OR REPLACE FUNCTION public.live_announcement_payload(
    p_stage_id UUID,
    p_revealed INT,
    p_show_score BOOLEAN,
    p_show_origin BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_total INT;
    v_revealed INT;
    v_winners JSONB;
BEGIN
    SELECT COUNT(*)::int INTO v_total
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id AND sp.champion_rank IS NOT NULL;

    v_revealed := LEAST(GREATEST(COALESCE(p_revealed, 0), 0), v_total);

    SELECT COALESCE(jsonb_agg(w.obj ORDER BY w.ord), '[]'::jsonb) INTO v_winners
    FROM (
        SELECT
            x.ord,
            CASE WHEN x.ord > v_total - v_revealed THEN
                jsonb_build_object(
                    'rank', x.champion_rank,
                    'revealed', true,
                    'name', x.name,
                    'origin', CASE WHEN p_show_origin THEN x.origin ELSE NULL END,
                    'score', CASE WHEN p_show_score THEN x.final_score ELSE NULL END
                )
            ELSE
                jsonb_build_object('rank', x.champion_rank, 'revealed', false)
            END AS obj
        FROM (
            SELECT
                ROW_NUMBER() OVER (ORDER BY sp.champion_rank, p.name)::int AS ord,
                sp.champion_rank,
                p.name,
                NULLIF(k.name, '') AS origin,
                ROUND(sp.final_score::numeric, 2) AS final_score
            FROM public.stage_participations sp
            JOIN public.participants p ON p.id = sp.participant_id
            LEFT JOIN public.kafilahs k ON k.id = p.kafilah_id
            WHERE sp.stage_id = p_stage_id AND sp.champion_rank IS NOT NULL
        ) x
    ) w;

    RETURN jsonb_build_object(
        'total', v_total,
        'revealed', v_revealed,
        'show_score', COALESCE(p_show_score, false),
        'show_origin', COALESCE(p_show_origin, true),
        'winners', v_winners
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.live_announcement_payload(UUID, INT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- Perintah pengumuman: show (buka layar, juara tertutup), next (buka juara berikutnya),
-- all (buka semua), options (ubah tampil nilai/asal).
CREATE OR REPLACE FUNCTION public.live_session_announce(
    p_stage_id UUID,
    p_action TEXT,
    p_show_score BOOLEAN DEFAULT NULL,
    p_show_origin BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_action TEXT := LOWER(TRIM(COALESCE(p_action, '')));
    v_stage public.stages%ROWTYPE;
    v_session public.live_sessions%ROWTYPE;
    v_total INT;
    v_revealed INT;
    v_score BOOLEAN;
    v_origin BOOLEAN;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;
    IF v_action NOT IN ('show', 'next', 'all', 'options') THEN
        RAISE EXCEPTION 'LIVE_INVALID_ACTION: Perintah pengumuman tidak dikenal (%).', p_action;
    END IF;
    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;
    IF NOT public.is_tenant_admin(v_stage.tenant_id) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Hanya Administrator penyelenggara yang dapat mengatur sesi live.';
    END IF;
    SELECT * INTO v_session FROM public.live_sessions WHERE stage_id = p_stage_id FOR UPDATE;
    IF NOT FOUND OR NOT v_session.is_active THEN
        RAISE EXCEPTION 'LIVE_NOT_ACTIVE: Sesi live untuk babak ini belum dimulai.';
    END IF;

    SELECT COUNT(*)::int INTO v_total
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id AND sp.champion_rank IS NOT NULL;
    IF NOT COALESCE(v_stage.is_finalized, false) OR v_total = 0 THEN
        RAISE EXCEPTION 'LIVE_NO_CHAMPIONS: Pengumuman juara tersedia setelah babak final disahkan.';
    END IF;

    v_score := COALESCE(p_show_score, v_session.announce_show_score, false);
    v_origin := COALESCE(p_show_origin, v_session.announce_show_origin, true);
    v_revealed := CASE
        WHEN v_action = 'show' AND NOT v_session.announce THEN 0
        WHEN v_action = 'next' THEN LEAST(COALESCE(v_session.announce_revealed, 0) + 1, v_total)
        WHEN v_action = 'all' THEN v_total
        ELSE LEAST(COALESCE(v_session.announce_revealed, 0), v_total)
    END;

    UPDATE public.live_sessions
    SET announce = true,
        announce_revealed = v_revealed,
        announce_show_score = v_score,
        announce_show_origin = v_origin,
        show_cover = false,
        shown_maqra_index = NULL,
        display = public.live_session_build_display(p_stage_id, current_stage_participation_id, false, NULL)
            || jsonb_build_object(
                'cover', false,
                'cover_message', cover_message,
                'announcement', public.live_announcement_payload(p_stage_id, v_revealed, v_score, v_origin)
            ),
        updated_at = now()
    WHERE id = v_session.id
    RETURNING * INTO v_session;

    RETURN to_jsonb(v_session);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.live_session_announce(UUID, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_session_announce(UUID, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. live_session_control (salinan 20261224 + penutupan pengumuman juara)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.live_session_control(
    p_stage_id UUID,
    p_action TEXT,
    p_stage_participation_id UUID DEFAULT NULL,
    p_hide_names BOOLEAN DEFAULT NULL,
    p_maqra_index INT DEFAULT NULL,
    p_cover_message TEXT DEFAULT NULL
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
    v_cover BOOLEAN;
    v_cover_message TEXT;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;
    IF v_action NOT IN ('start', 'stop', 'set', 'next', 'prev', 'options', 'refresh', 'show_maqra', 'hide_maqra', 'cover', 'participant') THEN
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

    SELECT code, name, event_name, region, edition, period INTO v_tenant FROM public.tenants WHERE id = v_stage.tenant_id;
    UPDATE public.live_sessions
    SET tenant_code = v_tenant.code,
        tenant_name = v_tenant.name,
        event_name = v_tenant.event_name,
        tenant_region = v_tenant.region,
        event_edition = v_tenant.edition,
        event_period = v_tenant.period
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

    -- Nama peserta kini diatur Superadmin (Konten Situs → Halaman Live), bukan per sesi:
    -- nilai lama tidak diwarisi, hanya dipakai bila dikirim langsung.
    v_hide := COALESCE(p_hide_names, false);
    v_cover := COALESCE(v_session.show_cover, false);
    v_cover_message := v_session.cover_message;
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
    -- Layar pembuka: tampil saat sesi dimulai dan saat panitia mengalihkannya (cover).
    -- Berpindah peserta atau menampilkan maqra kembali ke layar peserta.
    IF v_action = 'start' THEN
        v_cover := true;
        v_cover_message := NULL;
    ELSIF v_action = 'stop' THEN
        v_cover := false;
        v_cover_message := NULL;
    ELSIF v_action = 'cover' THEN
        v_cover := true;
        IF p_cover_message IS NOT NULL THEN
            v_cover_message := NULLIF(LEFT(BTRIM(REGEXP_REPLACE(p_cover_message, '\s+', ' ', 'g')), 120), '');
        END IF;
    ELSIF v_action IN ('participant', 'set', 'next', 'prev', 'show_maqra') THEN
        v_cover := false;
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
            show_cover = false,
            cover_message = NULL,
            announce = false,
            announce_revealed = 0,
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
            show_cover = v_cover,
            cover_message = v_cover_message,
            -- Pengumuman juara ditutup oleh perintah tampilan lain (pembuka, peserta, pindah peserta, maqra)
            announce = CASE WHEN v_action IN ('options', 'refresh', 'hide_maqra') THEN announce ELSE false END,
            branch_id = v_stage.branch_id,
            started_at = CASE WHEN v_action = 'start' AND NOT is_active THEN now() ELSE started_at END,
            ended_at = CASE WHEN v_action = 'start' THEN NULL ELSE ended_at END,
            display = CASE
                WHEN v_action = 'start' OR is_active THEN
                    public.live_session_build_display(p_stage_id, v_current, v_hide, v_maqra)
                    || jsonb_build_object('cover', v_cover, 'cover_message', v_cover_message)
                    || jsonb_build_object('announcement',
                        CASE WHEN announce AND v_action IN ('options', 'refresh', 'hide_maqra')
                             THEN public.live_announcement_payload(p_stage_id, announce_revealed, announce_show_score, announce_show_origin)
                             ELSE NULL END)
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
                     || '.'
                ELSE 'Sesi live scoring dihentikan untuk babak ' || v_stage.name || ' cabang ' || COALESCE(v_branch_name, 'Semua Cabang') || '.'
            END,
            'Success'
        );
    END IF;

    RETURN to_jsonb(v_session);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.live_session_control(UUID, TEXT, UUID, BOOLEAN, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_session_control(UUID, TEXT, UUID, BOOLEAN, INT, TEXT) TO authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261225')
ON CONFLICT (version) DO NOTHING;
