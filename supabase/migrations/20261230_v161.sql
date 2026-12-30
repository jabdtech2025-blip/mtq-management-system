-- =============================================================================
-- v1.6.1 — Pengumuman juara: tampilkan per juara (bukan "berikutnya")
--   * live_sessions.announce_revealed_ranks: peringkat juara yang sedang tampil.
--   * live_session_announce: perintah 'reveal' / 'hide' per peringkat (p_rank),
--     'show' (masuk mode, selalu tertutup), 'options'. 'next' / 'all' tetap diterima
--     agar aplikasi lama tidak gagal.
--   * Nama juara yang belum ditampilkan tetap TIDAK dikirim ke layar publik.
-- Aman dijalankan berulang (idempoten). Jalankan setelah 20261225_v160.sql.
-- =============================================================================

ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS announce_revealed_ranks INT[] NOT NULL DEFAULT '{}'::int[];

DROP FUNCTION IF EXISTS public.live_session_announce(UUID, TEXT, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS public.live_announcement_payload(UUID, INT, BOOLEAN, BOOLEAN);

CREATE OR REPLACE FUNCTION public.live_announcement_payload(
    p_stage_id UUID,
    p_revealed_ranks INT[],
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
    SELECT COUNT(*)::int, COUNT(*) FILTER (WHERE sp.champion_rank = ANY(COALESCE(p_revealed_ranks, '{}'::int[])))::int
    INTO v_total, v_revealed
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id AND sp.champion_rank IS NOT NULL;

    SELECT COALESCE(jsonb_agg(w.obj ORDER BY w.ord), '[]'::jsonb) INTO v_winners
    FROM (
        SELECT
            x.ord,
            CASE WHEN x.champion_rank = ANY(COALESCE(p_revealed_ranks, '{}'::int[])) THEN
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
REVOKE EXECUTE ON FUNCTION public.live_announcement_payload(UUID, INT[], BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.live_session_announce(
    p_stage_id UUID,
    p_action TEXT,
    p_show_score BOOLEAN DEFAULT NULL,
    p_show_origin BOOLEAN DEFAULT NULL,
    p_rank INT DEFAULT NULL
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
    v_ranks INT[];
    v_all INT[];
    v_score BOOLEAN;
    v_origin BOOLEAN;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;
    IF v_action NOT IN ('show', 'reveal', 'hide', 'options', 'next', 'all') THEN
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
    SELECT COALESCE(array_agg(DISTINCT sp.champion_rank ORDER BY sp.champion_rank), '{}'::int[]) INTO v_all
    FROM public.stage_participations sp
    WHERE sp.stage_id = p_stage_id AND sp.champion_rank IS NOT NULL;

    -- Juara yang tampil disimpan per peringkat. Masuk mode pengumuman selalu dimulai tertutup.
    v_ranks := CASE WHEN v_session.announce THEN COALESCE(v_session.announce_revealed_ranks, '{}'::int[]) ELSE '{}'::int[] END;
    IF v_action IN ('reveal', 'hide') THEN
        IF p_rank IS NULL OR NOT (p_rank = ANY(v_all)) THEN
            RAISE EXCEPTION 'LIVE_INVALID_RANK: Peringkat juara tidak ditemukan pada babak ini.';
        END IF;
    END IF;
    IF v_action = 'reveal' THEN
        v_ranks := ARRAY(SELECT DISTINCT x FROM unnest(v_ranks || p_rank) x ORDER BY x);
    ELSIF v_action = 'hide' THEN
        v_ranks := array_remove(v_ranks, p_rank);
    ELSIF v_action = 'next' THEN
        -- Kompatibilitas aplikasi lama: buka peringkat terakhir yang belum tampil
        v_ranks := ARRAY(SELECT DISTINCT x FROM unnest(v_ranks || ARRAY(
            SELECT r FROM unnest(v_all) r WHERE NOT (r = ANY(v_ranks)) ORDER BY r DESC LIMIT 1)) x ORDER BY x);
    ELSIF v_action = 'all' THEN
        v_ranks := v_all;
    END IF;

    UPDATE public.live_sessions
    SET announce = true,
        announce_revealed_ranks = v_ranks,
        announce_revealed = (SELECT COUNT(*)::int FROM public.stage_participations sp
                             WHERE sp.stage_id = p_stage_id AND sp.champion_rank = ANY(v_ranks)),
        announce_show_score = v_score,
        announce_show_origin = v_origin,
        show_cover = false,
        shown_maqra_index = NULL,
        display = public.live_session_build_display(p_stage_id, current_stage_participation_id, false, NULL)
            || jsonb_build_object(
                'cover', false,
                'cover_message', cover_message,
                'announcement', public.live_announcement_payload(p_stage_id, v_ranks, v_score, v_origin)
            ),
        updated_at = now()
    WHERE id = v_session.id
    RETURNING * INTO v_session;

    RETURN to_jsonb(v_session);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.live_session_announce(UUID, TEXT, BOOLEAN, BOOLEAN, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_session_announce(UUID, TEXT, BOOLEAN, BOOLEAN, INT) TO authenticated;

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
            announce_revealed_ranks = '{}'::int[],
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
                             THEN public.live_announcement_payload(p_stage_id, announce_revealed_ranks, announce_show_score, announce_show_origin)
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

-- =============================================================================
-- v1.6.1 (lanjutan): maqra peserta bisa ditambah oleh admin atau hakim yang bertugas,
-- serta diubah dan dihapus oleh admin, kapan saja sebelum babak disahkan. Semua tercatat di audit.
--   * Hapus hanya untuk maqra yang belum dinilai (nilai tidak pernah hilang).
--   * Ubah dan hapus wajib alasan.
--   * Soal yang dipakai beberapa peserta: "ganti untuk peserta ini saja" atau "perbaiki untuk semua".
--   * Layar Live ikut diperbarui; maqra yang baru ditambahkan langsung tampil.
-- =============================================================================

-- Penanda perubahan maqra peserta: memicu muat ulang realtime di perangkat lain
ALTER TABLE public.stage_participations ADD COLUMN IF NOT EXISTS maqra_revision INT NOT NULL DEFAULT 0;

-- Rentang soal yang sudah dinilai hanya boleh dikoreksi lewat fungsi koreksi tepercaya
CREATE OR REPLACE FUNCTION public.enforce_question_content_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('mtq.rpc_question_correct_active', true), 'false') = 'true' AND TG_OP = 'UPDATE' THEN
        RETURN NEW;
    END IF;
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
            RAISE EXCEPTION 'QUESTION_LOCKED: Soal "%" sudah dipakai pada lembar penilaian; rentang ayat/halaman tidak dapat diubah atau dihapus. Gunakan Koreksi Rentang.', OLD.code;
        END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

-- Perbarui tampilan Live untuk peserta yang sedang tampil setelah maqranya berubah.
-- p_show_assigned_maqra_id: maqra yang baru ditambahkan, langsung ditampilkan.
CREATE OR REPLACE FUNCTION public.live_refresh_participation(p_stage_participation_id UUID, p_show_assigned_maqra_id UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_session RECORD;
    v_count INT;
    v_idx INT;
BEGIN
    FOR v_session IN
        SELECT * FROM public.live_sessions
        WHERE current_stage_participation_id = p_stage_participation_id AND is_active AND NOT COALESCE(announce, false)
    LOOP
        SELECT COUNT(*) INTO v_count FROM public.assigned_maqras WHERE stage_participation_id = p_stage_participation_id;
        v_idx := v_session.shown_maqra_index;
        IF p_show_assigned_maqra_id IS NOT NULL THEN
            SELECT x.idx INTO v_idx FROM (
                SELECT am.id, (ROW_NUMBER() OVER (ORDER BY q.page_start, am.assigned_at, q.id))::int AS idx
                FROM public.assigned_maqras am JOIN public.questions q ON q.id = am.question_id
                WHERE am.stage_participation_id = p_stage_participation_id
            ) x WHERE x.id = p_show_assigned_maqra_id;
        END IF;
        IF v_idx IS NOT NULL AND (v_idx < 1 OR v_idx > v_count) THEN
            v_idx := NULL;
        END IF;
        UPDATE public.live_sessions
        SET shown_maqra_index = v_idx,
            display = public.live_session_build_display(v_session.stage_id, p_stage_participation_id, v_session.hide_names, v_idx)
                || jsonb_build_object('cover', v_session.show_cover, 'cover_message', v_session.cover_message)
                || jsonb_build_object('announcement', NULL),
            updated_at = now()
        WHERE id = v_session.id;
    END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.live_refresh_participation(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Kode unik untuk soal yang dibuat saat lomba
CREATE OR REPLACE FUNCTION public.new_onsite_question_code(p_tenant_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_code TEXT;
BEGIN
    LOOP
        v_code := 'LMB-' || UPPER(SUBSTRING(md5(random()::text || clock_timestamp()::text) FOR 6));
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.questions WHERE tenant_id = p_tenant_id AND code = v_code);
    END LOOP;
    RETURN v_code;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.new_onsite_question_code(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.participant_maqra_update(
    p_stage_participation_id UUID,
    p_action TEXT,
    p_assigned_maqra_id UUID DEFAULT NULL,
    p_surah_number INT DEFAULT NULL,
    p_surah_name TEXT DEFAULT NULL,
    p_start_ayah INT DEFAULT NULL,
    p_end_ayah INT DEFAULT NULL,
    p_page_start INT DEFAULT NULL,
    p_page_end INT DEFAULT NULL,
    p_scope TEXT DEFAULT 'one',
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
    v_sp RECORD;
    v_stage RECORD;
    v_part RECORD;
    v_am RECORD;
    v_old RECORD;
    v_new_q UUID;
    v_new_am UUID;
    v_action TEXT := LOWER(TRIM(COALESCE(p_action, '')));
    v_scope TEXT := CASE WHEN LOWER(COALESCE(p_scope, 'one')) = 'all' THEN 'all' ELSE 'one' END;
    v_reason TEXT := NULLIF(TRIM(COALESCE(p_reason, '')), '');
    v_is_admin BOOLEAN;
    v_sheets INT := 0;
    v_shared INT := 0;
    v_surah_name TEXT := LEFT(NULLIF(TRIM(COALESCE(p_surah_name, '')), ''), 100);
    v_new_label TEXT;
    v_old_label TEXT;
    v_audit_action TEXT;
    v_summary TEXT;
    v_remaining INT;
    v_method TEXT;
    v_old_am_id UUID;
    v_old_q_id UUID;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'MAQRA_FORBIDDEN: Sesi masuk diperlukan.';
    END IF;

    SELECT * INTO v_sp FROM public.stage_participations WHERE id = p_stage_participation_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'MAQRA_NOT_FOUND: Peserta pada babak ini tidak ditemukan.';
    END IF;
    SELECT * INTO v_stage FROM public.stages WHERE id = v_sp.stage_id;
    SELECT * INTO v_part FROM public.participants WHERE id = v_sp.participant_id;

    v_is_admin := public.is_tenant_admin(v_sp.tenant_id);
    IF NOT v_is_admin AND NOT public.is_assigned_judge(v_sp.tenant_id, v_sp.id, v_actor_id) THEN
        RAISE EXCEPTION 'MAQRA_FORBIDDEN: Hanya admin atau hakim yang bertugas di babak ini yang dapat mengatur maqra peserta.';
    END IF;
    IF v_stage.is_finalized THEN
        RAISE EXCEPTION 'MAQRA_STAGE_FINALIZED: Babak % sudah disahkan. Maqra tidak dapat diubah lagi.', v_stage.name;
    END IF;
    -- Hakim hanya dapat menambah maqra; ubah dan hapus dilakukan panitia (admin)
    IF NOT v_is_admin AND v_action IN ('change', 'remove') THEN
        RAISE EXCEPTION 'MAQRA_FORBIDDEN: Perubahan dan penghapusan maqra dilakukan oleh panitia.';
    END IF;
    IF v_action NOT IN ('add', 'change', 'remove') THEN
        RAISE EXCEPTION 'MAQRA_INVALID_ACTION: Tindakan "%" tidak dikenal.', p_action;
    END IF;
    IF v_action IN ('change', 'remove') AND (v_reason IS NULL OR char_length(v_reason) < 5) THEN
        RAISE EXCEPTION 'MAQRA_REASON_REQUIRED: Alasan wajib diisi (minimal 5 huruf).';
    END IF;
    IF v_reason IS NOT NULL AND char_length(v_reason) > 300 THEN
        v_reason := LEFT(v_reason, 300);
    END IF;
    IF v_action IN ('add', 'change') AND (p_surah_number IS NULL OR p_start_ayah IS NULL OR p_end_ayah IS NULL
        OR p_page_start IS NULL OR p_page_end IS NULL OR v_surah_name IS NULL) THEN
        RAISE EXCEPTION 'MAQRA_INVALID_RANGE: Surah, ayat, dan halaman wajib diisi.';
    END IF;

    IF v_action IN ('change', 'remove') THEN
        SELECT * INTO v_am FROM public.assigned_maqras WHERE id = p_assigned_maqra_id AND stage_participation_id = v_sp.id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'MAQRA_NOT_FOUND: Maqra peserta tidak ditemukan.';
        END IF;
        SELECT * INTO v_old FROM public.questions WHERE id = v_am.question_id;
        v_method := v_am.method;
        v_old_am_id := v_am.id;
        v_old_q_id := v_old.id;
        SELECT COUNT(*) INTO v_sheets FROM public.judge_assessments WHERE assigned_maqra_id = v_am.id;
        SELECT COUNT(DISTINCT am.stage_participation_id) INTO v_shared
        FROM public.assigned_maqras am WHERE am.question_id = v_am.question_id AND am.stage_participation_id <> v_sp.id;
        v_old_label := 'QS. ' || v_old.surah_name || ' ' || v_old.start_ayah || '–' || v_old.end_ayah;
    END IF;

    IF v_action IN ('add', 'change') THEN
        v_new_label := 'QS. ' || v_surah_name || ' ' || p_start_ayah || '–' || p_end_ayah;
    END IF;

    IF v_action = 'remove' THEN
        IF v_sheets > 0 THEN
            RAISE EXCEPTION 'MAQRA_ALREADY_SCORED: Maqra ini sudah dinilai (% lembar), jadi tidak dapat dihapus. Gunakan Ubah.', v_sheets;
        END IF;
        DELETE FROM public.assigned_maqras WHERE id = v_am.id;
        SELECT COUNT(*) INTO v_remaining FROM public.assigned_maqras WHERE stage_participation_id = v_sp.id;
        UPDATE public.stage_participations
        SET maqra_revision = maqra_revision + 1,
            status = CASE WHEN v_remaining = 0 AND status = 'Belum Dimulai' THEN 'Maqra Belum Ditetapkan' ELSE status END,
            updated_at = now()
        WHERE id = v_sp.id;
        v_audit_action := 'MAQRA_REMOVED';
        v_summary := 'Babak ' || v_stage.name || ' · ' || v_old_label || ' dilepas';
    ELSIF v_action = 'add' THEN
        INSERT INTO public.questions (tenant_id, code, title, surah_name, surah_number, start_ayah, end_ayah, page_number, page_start, page_end, branch_id, stage_id, status, description)
        VALUES (v_sp.tenant_id, public.new_onsite_question_code(v_sp.tenant_id), 'Saat lomba: ' || v_new_label, v_surah_name, p_surah_number, p_start_ayah, p_end_ayah,
                p_page_start, p_page_start, p_page_end, v_part.branch_id, v_stage.id, 'Aktif', 'Ditetapkan saat lomba')
        RETURNING id INTO v_new_q;
        INSERT INTO public.assigned_maqras (tenant_id, stage_participation_id, question_id, assigned_by, method, notes)
        VALUES (v_sp.tenant_id, v_sp.id, v_new_q, v_actor_id, 'manual', 'Ditetapkan saat lomba')
        RETURNING id INTO v_new_am;
        UPDATE public.stage_participations
        SET maqra_revision = maqra_revision + 1,
            status = CASE WHEN status = 'Maqra Belum Ditetapkan' THEN 'Belum Dimulai' ELSE status END,
            updated_at = now()
        WHERE id = v_sp.id;
        v_audit_action := 'MAQRA_ADDED';
        v_summary := 'Babak ' || v_stage.name || ' · ' || v_new_label;
    ELSE
        IF v_old.surah_number = p_surah_number AND v_old.start_ayah = p_start_ayah AND v_old.end_ayah = p_end_ayah
           AND v_old.page_start = p_page_start AND v_old.page_end = p_page_end THEN
            RAISE EXCEPTION 'MAQRA_UNCHANGED: Rentang maqra tidak berubah.';
        END IF;
        IF (v_scope = 'all' OR v_shared = 0) AND EXISTS (
            SELECT 1 FROM public.assigned_maqras am
            JOIN public.stage_participations sp ON sp.id = am.stage_participation_id
            JOIN public.stages s ON s.id = sp.stage_id
            WHERE am.question_id = v_old.id AND s.is_finalized
        ) THEN
            RAISE EXCEPTION 'MAQRA_STAGE_FINALIZED: Soal ini juga dipakai di babak yang sudah disahkan. Pilih "Ganti untuk peserta ini saja".';
        END IF;
        IF v_scope = 'all' OR v_shared = 0 THEN
            -- Perbaiki soal itu sendiri (semua peserta yang memakainya ikut berubah)
            PERFORM set_config('mtq.rpc_question_correct_active', 'true', true);
            UPDATE public.questions
            SET surah_name = v_surah_name, surah_number = p_surah_number, start_ayah = p_start_ayah, end_ayah = p_end_ayah,
                page_number = p_page_start, page_start = p_page_start, page_end = p_page_end
            WHERE id = v_old.id;
            PERFORM set_config('mtq.rpc_question_correct_active', 'false', true);
            UPDATE public.stage_participations
            SET maqra_revision = maqra_revision + 1, updated_at = now()
            WHERE id IN (SELECT stage_participation_id FROM public.assigned_maqras WHERE question_id = v_old.id);
            v_new_q := v_old.id;
        ELSE
            -- Ganti untuk peserta ini saja: soal baru, baris penetapan (dan lembar nilainya) tetap sama
            INSERT INTO public.questions (tenant_id, code, title, surah_name, surah_number, start_ayah, end_ayah, page_number, page_start, page_end, branch_id, stage_id, status, description)
            VALUES (v_sp.tenant_id, public.new_onsite_question_code(v_sp.tenant_id), 'Saat lomba: ' || v_new_label, v_surah_name, p_surah_number, p_start_ayah, p_end_ayah,
                    p_page_start, p_page_start, p_page_end, v_part.branch_id, v_stage.id, 'Aktif', 'Pengganti ' || v_old.code || ' untuk satu peserta')
            RETURNING id INTO v_new_q;
            UPDATE public.assigned_maqras SET question_id = v_new_q WHERE id = v_am.id;
            UPDATE public.stage_participations SET maqra_revision = maqra_revision + 1, updated_at = now() WHERE id = v_sp.id;
        END IF;
        v_audit_action := 'MAQRA_CHANGED';
        v_summary := 'Babak ' || v_stage.name || ' · ' || v_old_label || ' → ' || v_new_label
            || CASE WHEN v_scope = 'all' AND v_shared > 0 THEN ' (berlaku untuk ' || (v_shared + 1) || ' peserta)' ELSE '' END;
    END IF;

    -- Layar Live: maqra baru langsung tampil; perubahan lain memperbarui tampilan
    IF v_action = 'change' AND (v_scope = 'all' OR v_shared = 0) THEN
        PERFORM public.live_refresh_participation(x.stage_participation_id, NULL)
        FROM (SELECT DISTINCT stage_participation_id FROM public.assigned_maqras WHERE question_id = v_new_q) x;
    ELSE
        PERFORM public.live_refresh_participation(v_sp.id, v_new_am);
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);
    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome, metadata)
    VALUES (
        v_sp.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Pengguna') || ' (' || COALESCE(v_actor.role, CASE WHEN v_is_admin THEN 'admin' ELSE 'judge' END) || ')',
        v_audit_action,
        '#' || COALESCE(NULLIF(v_sp.lottery_number, ''), '-') || ' ' || COALESCE(v_part.name, '-'),
        v_summary,
        v_reason,
        'Success',
        jsonb_build_object(
            'stage_id', v_stage.id,
            'stage_participation_id', v_sp.id,
            'assigned_maqra_id', COALESCE(v_new_am, v_old_am_id),
            'question_id', COALESCE(v_new_q, v_old_q_id),
            'scope', CASE WHEN v_action = 'change' THEN v_scope END,
            'shared_with', v_shared,
            'after_scoring', v_sheets > 0,
            'sheets', v_sheets,
            'method', v_method,
            'by_judge', NOT v_is_admin
        )
    );
    PERFORM set_config('mtq.rpc_audit_active', 'false', true);

    RETURN jsonb_build_object('action', v_action, 'assigned_maqra_id', COALESCE(v_new_am, v_old_am_id), 'question_id', COALESCE(v_new_q, v_old_q_id));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.participant_maqra_update(UUID, TEXT, UUID, INT, TEXT, INT, INT, INT, INT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.participant_maqra_update(UUID, TEXT, UUID, INT, TEXT, INT, INT, INT, INT, TEXT, TEXT) TO authenticated;

-- Koreksi rentang soal di Bank Soal (admin): berlaku untuk semua peserta yang memakai soal itu
CREATE OR REPLACE FUNCTION public.question_correct_range(
    p_question_id UUID,
    p_surah_number INT,
    p_surah_name TEXT,
    p_start_ayah INT,
    p_end_ayah INT,
    p_page_start INT,
    p_page_end INT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor RECORD;
    v_q RECORD;
    v_reason TEXT := LEFT(NULLIF(TRIM(COALESCE(p_reason, '')), ''), 300);
    v_sheets INT;
    v_participants INT;
    v_surah_name TEXT := LEFT(NULLIF(TRIM(COALESCE(p_surah_name, '')), ''), 100);
BEGIN
    SELECT * INTO v_q FROM public.questions WHERE id = p_question_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'MAQRA_NOT_FOUND: Soal tidak ditemukan.';
    END IF;
    IF v_actor_id IS NULL OR NOT public.is_tenant_admin(v_q.tenant_id) THEN
        RAISE EXCEPTION 'MAQRA_FORBIDDEN: Hanya admin yang dapat mengoreksi rentang soal.';
    END IF;
    IF v_reason IS NULL OR char_length(v_reason) < 5 THEN
        RAISE EXCEPTION 'MAQRA_REASON_REQUIRED: Alasan koreksi wajib diisi (minimal 5 huruf).';
    END IF;
    IF p_surah_number IS NULL OR p_start_ayah IS NULL OR p_end_ayah IS NULL OR p_page_start IS NULL OR p_page_end IS NULL OR v_surah_name IS NULL THEN
        RAISE EXCEPTION 'MAQRA_INVALID_RANGE: Surah, ayat, dan halaman wajib diisi.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.assigned_maqras am
        JOIN public.stage_participations sp ON sp.id = am.stage_participation_id
        JOIN public.stages s ON s.id = sp.stage_id
        WHERE am.question_id = v_q.id AND s.is_finalized
    ) THEN
        RAISE EXCEPTION 'MAQRA_STAGE_FINALIZED: Soal ini dipakai di babak yang sudah disahkan.';
    END IF;
    IF v_q.surah_number = p_surah_number AND v_q.start_ayah = p_start_ayah AND v_q.end_ayah = p_end_ayah
       AND v_q.page_start = p_page_start AND v_q.page_end = p_page_end THEN
        RAISE EXCEPTION 'MAQRA_UNCHANGED: Rentang soal tidak berubah.';
    END IF;

    SELECT COUNT(*) INTO v_sheets FROM public.judge_assessments ja JOIN public.assigned_maqras am ON am.id = ja.assigned_maqra_id WHERE am.question_id = v_q.id;
    SELECT COUNT(DISTINCT stage_participation_id) INTO v_participants FROM public.assigned_maqras WHERE question_id = v_q.id;

    PERFORM set_config('mtq.rpc_question_correct_active', 'true', true);
    UPDATE public.questions
    SET surah_name = v_surah_name, surah_number = p_surah_number, start_ayah = p_start_ayah, end_ayah = p_end_ayah,
        page_number = p_page_start, page_start = p_page_start, page_end = p_page_end
    WHERE id = v_q.id;
    PERFORM set_config('mtq.rpc_question_correct_active', 'false', true);

    UPDATE public.stage_participations
    SET maqra_revision = maqra_revision + 1, updated_at = now()
    WHERE id IN (SELECT stage_participation_id FROM public.assigned_maqras WHERE question_id = v_q.id);
    PERFORM public.live_refresh_participation(x.stage_participation_id, NULL)
    FROM (SELECT DISTINCT stage_participation_id FROM public.assigned_maqras WHERE question_id = v_q.id) x;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);
    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome, metadata)
    VALUES (
        v_q.tenant_id, v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'QUESTION_RANGE_CORRECTED',
        'Soal ' || v_q.code,
        'QS. ' || v_q.surah_name || ' ' || v_q.start_ayah || '–' || v_q.end_ayah || ' → QS. ' || v_surah_name || ' ' || p_start_ayah || '–' || p_end_ayah
            || ' (' || v_participants || ' peserta, ' || v_sheets || ' lembar)',
        v_reason, 'Success',
        jsonb_build_object('question_id', v_q.id, 'after_scoring', v_sheets > 0, 'sheets', v_sheets, 'participants', v_participants)
    );
    PERFORM set_config('mtq.rpc_audit_active', 'false', true);

    RETURN jsonb_build_object('question_id', v_q.id, 'participants', v_participants, 'sheets', v_sheets);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.question_correct_range(UUID, INT, TEXT, INT, INT, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.question_correct_range(UUID, INT, TEXT, INT, INT, INT, INT, TEXT) TO authenticated;

INSERT INTO public.app_schema_versions (version)
VALUES ('20261230')
ON CONFLICT (version) DO NOTHING;
