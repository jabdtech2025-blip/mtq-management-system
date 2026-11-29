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
