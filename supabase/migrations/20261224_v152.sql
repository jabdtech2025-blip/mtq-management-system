-- =============================================================================
-- v1.5.2 — Aturan Cabang opsional & layar pembuka Live
--   1. Peringkat tanpa urutan penentu bawaan: cabang yang tidak punya aturan cabang (atau memakai
--      rubrik bawaan) TIDAK lagi memakai urutan Tajwid > Lagu > Fashahah > Suara. Nilai yang sama
--      di batas kuota/posisi juara menjadi seri dan diputuskan sidang pleno.
--      Aturan cabang yang sudah ada tidak berubah.
--   2. Rubrik bawaan = aturan tanpa cabang (branch_id NULL) dengan urutan ['total']; dipakai semua
--      cabang yang tidak punya aturan sendiri (sudah didukung resolve_stage_rubric_version).
--   3. Layar pembuka Live: kolom show_cover & cover_message, perintah 'cover' dan 'participant',
--      serta wilayah/edisi/periode acara untuk layar publik.
-- Aman dijalankan berulang (idempoten).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PERINGKAT: tanpa urutan penentu bawaan (salinan compute_stage_rankings_base 20261126;
--    hanya urutan bawaan yang diganti menjadi kosong)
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
            ARRAY[]::text[]
        ) INTO v_tie_break_fields;
        v_rubric_version_id := v_rule.rubric_version_id;
    ELSE
        v_tie_break_fields := ARRAY[]::text[];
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
            ELSE to_jsonb(ARRAY['total']::text[])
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
-- 2. LAYAR PEMBUKA LIVE
-- -----------------------------------------------------------------------------
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS show_cover BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS cover_message TEXT;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS tenant_region TEXT;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS event_edition TEXT;
ALTER TABLE public.live_sessions ADD COLUMN IF NOT EXISTS event_period TEXT;
ALTER TABLE public.live_sessions DROP CONSTRAINT IF EXISTS live_sessions_cover_message_check;
ALTER TABLE public.live_sessions ADD CONSTRAINT live_sessions_cover_message_check
    CHECK (cover_message IS NULL OR char_length(cover_message) <= 120);

-- Versi lama (tanpa pesan layar pembuka) diganti
DROP FUNCTION IF EXISTS public.live_session_control(UUID, TEXT, UUID, BOOLEAN, INT);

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
            branch_id = v_stage.branch_id,
            started_at = CASE WHEN v_action = 'start' AND NOT is_active THEN now() ELSE started_at END,
            ended_at = CASE WHEN v_action = 'start' THEN NULL ELSE ended_at END,
            display = CASE
                WHEN v_action = 'start' OR is_active THEN
                    public.live_session_build_display(p_stage_id, v_current, v_hide, v_maqra)
                    || jsonb_build_object('cover', v_cover, 'cover_message', v_cover_message)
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
        SELECT tenant_id, tenant_name, event_name, tenant_code, tenant_region, event_edition, event_period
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
                'tenant_region', i.tenant_region,
                'event_edition', i.event_edition,
                'event_period', i.event_period,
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
VALUES ('20261224')
ON CONFLICT (version) DO NOTHING;
