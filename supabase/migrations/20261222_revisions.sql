-- =============================================================================
-- 20261222 — v1.4.0 (Tahap 3): pengaman bertingkat dengan Revisi yang tercatat
--
-- 1) revise_error_category(...)  : ubah potongan / bidang kategori kesalahan yang sudah dipakai
--                                  lembar terkunci. Lembar terkunci pada babak yang BELUM disahkan
--                                  dihitung ulang oleh server. Babak yang sudah disahkan tidak berubah.
--                                  Mode pratinjau (p_apply = false) mengembalikan dampaknya tanpa
--                                  mengubah apa pun.
-- 2) revise_stage_result(...)    : revisi hasil pengesahan babak (tukar satu peserta lolos dengan satu
--                                  peserta gugur). Peserta masuk mengambil alih nomor undian dan maqra
--                                  peserta keluar di babak berikutnya. Arsip hasil lama disimpan di
--                                  Log Aktivitas (metadata).
--
-- Aman dijalankan ulang. Semua perubahan memakai jalur RPC resmi (flag transaksi lokal) seperti
-- fungsi pengesahan yang sudah ada; tidak ada pemicu yang dimatikan.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Pemicu yang perlu mengenali jalur revisi resmi
-- -----------------------------------------------------------------------------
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

    -- Jalur revisi resmi (revise_error_category): potongan & bidang boleh berubah, kode/tenant tetap.
    IF COALESCE(current_setting('mtq.rpc_category_revision_active', true), 'false') = 'true'
       AND NEW.code IS NOT DISTINCT FROM OLD.code
       AND NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id THEN
        RETURN NEW;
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
        RAISE EXCEPTION 'ERROR_CATEGORY_LOCKED: Potongan atau bidang kategori "%" sudah dipakai pada lembar nilai yang dikunci. Ubah lewat tombol Revisi agar nilai dihitung ulang dan tercatat.', OLD.name;
    END IF;
    RETURN NEW;
END;
$$;

-- Arsip hasil resmi: tetap append-only, kecuali isi peringkatnya diperbarui oleh revise_stage_result.
CREATE OR REPLACE FUNCTION public.enforce_stage_snapshot_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND COALESCE(current_setting('mtq.rpc_stage_result_revision', true), 'false') = 'true'
       AND NEW.id = OLD.id
       AND NEW.tenant_id = OLD.tenant_id
       AND NEW.stage_id = OLD.stage_id
       AND NEW.branch_id IS NOT DISTINCT FROM OLD.branch_id
       AND NEW.quota = OLD.quota
       AND NEW.finalized_by = OLD.finalized_by
       AND NEW.created_at = OLD.created_at THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Pelanggaran Integritas: Tabel % bersifat append-only (rekaman historis permanen) dan tidak dapat diubah atau dihapus.', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_stage_snapshots_append_only ON public.stage_result_snapshots;
CREATE TRIGGER trg_stage_snapshots_append_only
    BEFORE UPDATE OR DELETE ON public.stage_result_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.enforce_stage_snapshot_append_only();

-- -----------------------------------------------------------------------------
-- 1. Revisi kategori kesalahan
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revise_error_category(
    p_category_id UUID,
    p_default_deduction NUMERIC,
    p_rubric_field_id UUID,
    p_reason TEXT,
    p_apply BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor RECORD;
    v_cat public.error_categories%ROWTYPE;
    v_old_effective NUMERIC;
    v_rule_points NUMERIC;
    v_old_field_name TEXT;
    v_new_field_name TEXT;
    v_stage_ids UUID[];
    v_ratified_sheets INT := 0;
    v_sheet RECORD;
    v_calc JSONB;
    v_sheet_count INT := 0;
    v_before JSONB := '{}'::jsonb;
    v_after JSONB := '{}'::jsonb;
    v_stage_id UUID;
    v_impact JSONB := '[]'::jsonb;
    v_changed_participants INT := 0;
    v_rank_changes INT := 0;
    v_dry_marker CONSTANT TEXT := 'MTQ_REVISION_DRY_RUN';
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_cat FROM public.error_categories WHERE id = p_category_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Kategori kesalahan tidak ditemukan.';
    END IF;
    IF NOT (public.is_superadmin() OR public.is_tenant_admin(v_cat.tenant_id)) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Revisi kategori hanya dapat dilakukan Administrator penyelenggara.';
    END IF;
    IF p_default_deduction IS NULL OR p_default_deduction < 0 OR p_default_deduction > 100 THEN
        RAISE EXCEPTION 'REVISION_INVALID: Potongan baru harus berupa angka 0–100.';
    END IF;
    IF p_apply AND LENGTH(TRIM(COALESCE(p_reason, ''))) < 10 THEN
        RAISE EXCEPTION 'REVISION_REASON_REQUIRED: Alasan revisi wajib diisi (minimal 10 karakter).';
    END IF;

    -- Potongan yang berlaku sekarang (aturan potongan mengalahkan potongan bawaan, sama seperti perhitungan resmi)
    v_old_effective := v_cat.default_deduction;
    IF v_cat.deduction_rule_id IS NOT NULL THEN
        SELECT dr.deduction_points INTO v_rule_points FROM public.deduction_rules dr WHERE dr.id = v_cat.deduction_rule_id;
        IF v_rule_points IS NOT NULL THEN
            v_old_effective := v_rule_points;
        END IF;
    END IF;

    SELECT name INTO v_old_field_name FROM public.rubric_fields WHERE id = v_cat.rubric_field_id;
    IF p_rubric_field_id IS NOT NULL THEN
        SELECT name INTO v_new_field_name FROM public.rubric_fields WHERE id = p_rubric_field_id;
        IF v_new_field_name IS NULL THEN
            RAISE EXCEPTION 'REVISION_INVALID: Bidang rubrik tujuan tidak ditemukan.';
        END IF;
    ELSE
        v_new_field_name := v_old_field_name;
    END IF;

    IF ROUND(p_default_deduction, 2) = ROUND(v_old_effective, 2)
       AND COALESCE(p_rubric_field_id, v_cat.rubric_field_id) IS NOT DISTINCT FROM v_cat.rubric_field_id THEN
        RAISE EXCEPTION 'REVISION_NO_CHANGE: Potongan dan bidang sama dengan yang berlaku sekarang.';
    END IF;

    -- Babak (belum disahkan) yang punya lembar terkunci memakai kategori ini
    SELECT COALESCE(array_agg(DISTINCT sp.stage_id), ARRAY[]::uuid[])
    INTO v_stage_ids
    FROM public.judge_assessments ja
    JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
    JOIN public.stages s ON s.id = sp.stage_id
    WHERE ja.tenant_id = v_cat.tenant_id
      AND ja.status = 'finalized'
      AND s.is_finalized = false
      AND (ja.error_counts ? v_cat.id::text OR ja.error_counts ? v_cat.code);

    SELECT COUNT(*) INTO v_ratified_sheets
    FROM public.judge_assessments ja
    JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
    JOIN public.stages s ON s.id = sp.stage_id
    WHERE ja.tenant_id = v_cat.tenant_id
      AND ja.status = 'finalized'
      AND s.is_finalized = true
      AND (ja.error_counts ? v_cat.id::text OR ja.error_counts ? v_cat.code);

    -- Peringkat sebelum revisi
    FOREACH v_stage_id IN ARRAY v_stage_ids LOOP
        v_before := v_before || jsonb_build_object(v_stage_id::text, public.compute_stage_rankings(v_stage_id) -> 'rankings');
    END LOOP;

    BEGIN
        PERFORM set_config('mtq.rpc_category_revision_active', 'true', true);
        PERFORM set_config('mtq.rpc_reopen_active', 'true', true);
        PERFORM set_config('mtq.rpc_audit_active', 'true', true);

        UPDATE public.error_categories
        SET default_deduction = ROUND(p_default_deduction, 2),
            -- aturan potongan lama dilepas agar potongan baru benar-benar berlaku
            deduction_rule_id = CASE WHEN ROUND(p_default_deduction, 2) <> ROUND(v_old_effective, 2) THEN NULL ELSE deduction_rule_id END,
            rubric_field_id = COALESCE(p_rubric_field_id, rubric_field_id),
            criterion_id = CASE WHEN p_rubric_field_id IS NOT NULL AND p_rubric_field_id IS DISTINCT FROM v_cat.rubric_field_id THEN NULL ELSE criterion_id END
        WHERE id = v_cat.id;

        -- Hitung ulang lembar terkunci pada babak yang belum disahkan, dengan perhitungan resmi server
        FOR v_sheet IN
            SELECT ja.id, ja.tenant_id, ja.rubric_version_id, ja.error_counts
            FROM public.judge_assessments ja
            JOIN public.stage_participations sp ON sp.id = ja.stage_participation_id
            WHERE sp.stage_id = ANY(v_stage_ids)
              AND ja.status = 'finalized'
              AND (ja.error_counts ? v_cat.id::text OR ja.error_counts ? v_cat.code)
        LOOP
            v_calc := public.calculate_assessment_score_sql(v_sheet.tenant_id, v_sheet.rubric_version_id, COALESCE(v_sheet.error_counts, '{}'::jsonb));
            UPDATE public.judge_assessments
            SET final_score = (v_calc ->> 'final_score')::numeric,
                total_deductions = (v_calc ->> 'total_deductions')::numeric,
                field_scores = (v_calc -> 'field_scores')
            WHERE id = v_sheet.id;
            v_sheet_count := v_sheet_count + 1;
        END LOOP;

        FOREACH v_stage_id IN ARRAY v_stage_ids LOOP
            v_after := v_after || jsonb_build_object(v_stage_id::text, public.compute_stage_rankings(v_stage_id) -> 'rankings');
        END LOOP;

        -- Dampak per peserta (nilai lama -> nilai baru)
        SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.stage_name, x.new_rank NULLS LAST, x.participant_name), '[]'::jsonb)
        INTO v_impact
        FROM (
            SELECT
                a.participant_id,
                a.participant_name,
                a.lottery_number,
                s.id AS stage_id,
                s.name AS stage_name,
                b.old_score,
                a.new_score,
                b.old_rank,
                a.new_rank
            FROM public.stages s
            CROSS JOIN LATERAL (
                SELECT (e ->> 'participant_id') AS participant_id,
                       (e ->> 'participant_name') AS participant_name,
                       (e ->> 'lottery_number') AS lottery_number,
                       NULLIF(e ->> 'computed_score', '')::numeric AS new_score,
                       NULLIF(e ->> 'rank', '')::int AS new_rank
                FROM jsonb_array_elements(COALESCE(v_after -> s.id::text, '[]'::jsonb)) e
            ) a
            LEFT JOIN LATERAL (
                SELECT NULLIF(e ->> 'computed_score', '')::numeric AS old_score,
                       NULLIF(e ->> 'rank', '')::int AS old_rank
                FROM jsonb_array_elements(COALESCE(v_before -> s.id::text, '[]'::jsonb)) e
                WHERE (e ->> 'participant_id') = a.participant_id
                LIMIT 1
            ) b ON true
            WHERE s.id = ANY(v_stage_ids)
              AND (b.old_score IS DISTINCT FROM a.new_score OR b.old_rank IS DISTINCT FROM a.new_rank)
        ) x;

        SELECT COUNT(*) FILTER (WHERE (e ->> 'old_score') IS DISTINCT FROM (e ->> 'new_score')),
               COUNT(*) FILTER (WHERE (e ->> 'old_rank') IS DISTINCT FROM (e ->> 'new_rank'))
        INTO v_changed_participants, v_rank_changes
        FROM jsonb_array_elements(v_impact) e;

        IF NOT p_apply THEN
            RAISE EXCEPTION '%', v_dry_marker;
        END IF;

        SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
        INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome, metadata)
        VALUES (
            v_cat.tenant_id,
            v_actor_id,
            COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
            'ERROR_CATEGORY_REVISED',
            'Kategori: ' || v_cat.code || ' · ' || v_cat.name,
            'Revisi kategori ' || v_cat.code || ': potongan ' || TRIM(to_char(v_old_effective, 'FM990.00')) || ' → ' || TRIM(to_char(ROUND(p_default_deduction, 2), 'FM990.00'))
                || CASE WHEN v_new_field_name IS DISTINCT FROM v_old_field_name THEN ', bidang ' || COALESCE(v_old_field_name, '-') || ' → ' || COALESCE(v_new_field_name, '-') ELSE '' END
                || '. ' || v_sheet_count || ' lembar terkunci dihitung ulang, nilai ' || v_changed_participants || ' peserta berubah'
                || CASE WHEN v_rank_changes > 0 THEN ', ' || v_rank_changes || ' peringkat bergeser' ELSE '' END || '.',
            TRIM(p_reason),
            'Success',
            jsonb_build_object(
                'category_id', v_cat.id,
                'old_deduction', v_old_effective,
                'new_deduction', ROUND(p_default_deduction, 2),
                'old_field', v_old_field_name,
                'new_field', v_new_field_name,
                'recalculated_sheets', v_sheet_count,
                'impact', v_impact
            )
        );
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> v_dry_marker THEN
            RAISE;
        END IF;
    END;

    RETURN jsonb_build_object(
        'success', true,
        'applied', p_apply,
        'category_code', v_cat.code,
        'category_name', v_cat.name,
        'old_deduction', v_old_effective,
        'new_deduction', ROUND(p_default_deduction, 2),
        'old_field', v_old_field_name,
        'new_field', v_new_field_name,
        'recalculated_sheets', v_sheet_count,
        'ratified_sheets_unchanged', v_ratified_sheets,
        'changed_participants', v_changed_participants,
        'rank_changes', v_rank_changes,
        'impact', v_impact
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revise_error_category(UUID, NUMERIC, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revise_error_category(UUID, NUMERIC, UUID, TEXT, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Revisi hasil pengesahan babak
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revise_stage_result(
    p_stage_id UUID,
    p_out_participant_id UUID,
    p_in_participant_id UUID,
    p_reason TEXT,
    p_apply BOOLEAN DEFAULT false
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
    v_next public.stages%ROWTYPE;
    v_out_sp public.stage_participations%ROWTYPE;
    v_in_sp public.stage_participations%ROWTYPE;
    v_out_next_sp public.stage_participations%ROWTYPE;
    v_out_name TEXT;
    v_in_name TEXT;
    v_out_status TEXT;
    v_in_verification TEXT;
    v_sheet_count INT;
    v_maqra_count INT;
    v_old_snapshot JSONB;
    v_reason TEXT := TRIM(COALESCE(p_reason, ''));
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Sesi tidak terautentikasi.';
    END IF;

    SELECT * INTO v_stage FROM public.stages WHERE id = p_stage_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Babak musabaqah tidak ditemukan.';
    END IF;
    IF NOT (public.is_superadmin() OR public.is_tenant_admin(v_stage.tenant_id)) THEN
        RAISE EXCEPTION 'Otorisasi ditolak: Revisi hasil hanya dapat dilakukan Administrator penyelenggara.';
    END IF;
    IF NOT v_stage.is_finalized THEN
        RAISE EXCEPTION 'REVISION_STAGE_NOT_RATIFIED: Babak "%" belum disahkan. Ubah kelulusan langsung di Hasil & Kelulusan.', v_stage.name;
    END IF;
    IF p_out_participant_id IS NULL OR p_in_participant_id IS NULL OR p_out_participant_id = p_in_participant_id THEN
        RAISE EXCEPTION 'REVISION_INVALID: Pilih satu peserta keluar dan satu peserta masuk yang berbeda.';
    END IF;
    IF p_apply AND LENGTH(v_reason) < 10 THEN
        RAISE EXCEPTION 'REVISION_REASON_REQUIRED: Alasan revisi wajib diisi (minimal 10 karakter).';
    END IF;

    SELECT * INTO v_out_sp FROM public.stage_participations
    WHERE stage_id = p_stage_id AND participant_id = p_out_participant_id FOR UPDATE;
    IF NOT FOUND OR NOT v_out_sp.is_qualified THEN
        RAISE EXCEPTION 'REVISION_INVALID: Peserta keluar harus peserta yang berstatus Lolos di babak ini.';
    END IF;

    SELECT * INTO v_in_sp FROM public.stage_participations
    WHERE stage_id = p_stage_id AND participant_id = p_in_participant_id FOR UPDATE;
    IF NOT FOUND OR v_in_sp.is_qualified THEN
        RAISE EXCEPTION 'REVISION_INVALID: Peserta masuk harus peserta yang berstatus Tidak lolos di babak ini.';
    END IF;

    SELECT name, status INTO v_out_name, v_out_status FROM public.participants WHERE id = p_out_participant_id;
    SELECT name, verification_status INTO v_in_name, v_in_verification FROM public.participants WHERE id = p_in_participant_id;
    IF v_in_verification = 'Ditolak' THEN
        RAISE EXCEPTION 'REVISION_INVALID: Peserta "%" berstatus Ditolak dan tidak dapat diloloskan.', v_in_name;
    END IF;

    -- Tempat peserta keluar di babak berikutnya (cabang sama, urutan babak lebih besar)
    SELECT sp.* INTO v_out_next_sp
    FROM public.stage_participations sp
    JOIN public.stages s ON s.id = sp.stage_id
    WHERE sp.participant_id = p_out_participant_id
      AND sp.tenant_id = v_stage.tenant_id
      AND s.stage_order > v_stage.stage_order
      AND (v_stage.branch_id IS NULL OR s.branch_id IS NULL OR s.branch_id = v_stage.branch_id)
    ORDER BY s.stage_order ASC
    LIMIT 1
    FOR UPDATE OF sp;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'REVISION_NO_NEXT_STAGE: Tempat % di babak berikutnya tidak ditemukan.', v_out_name;
    END IF;

    SELECT * INTO v_next FROM public.stages WHERE id = v_out_next_sp.stage_id;
    IF v_next.is_finalized THEN
        RAISE EXCEPTION 'REVISION_NEXT_RATIFIED: Babak "%" sudah disahkan, jadi hasil babak "%" tidak dapat direvisi lagi.', v_next.name, v_stage.name;
    END IF;

    SELECT COUNT(*) INTO v_sheet_count FROM public.judge_assessments WHERE stage_participation_id = v_out_next_sp.id;
    IF v_sheet_count > 0 THEN
        RAISE EXCEPTION 'REVISION_NEXT_STARTED: % sudah mulai dinilai di Babak % (% lembar), jadi revisi tidak dapat dilakukan.', v_out_name, v_next.name, v_sheet_count;
    END IF;

    IF EXISTS (SELECT 1 FROM public.stage_participations WHERE stage_id = v_next.id AND participant_id = p_in_participant_id) THEN
        RAISE EXCEPTION 'REVISION_INVALID: % sudah terdaftar di Babak %.', v_in_name, v_next.name;
    END IF;

    SELECT COUNT(*) INTO v_maqra_count FROM public.assigned_maqras WHERE stage_participation_id = v_out_next_sp.id;

    IF NOT p_apply THEN
        RETURN jsonb_build_object(
            'success', true,
            'applied', false,
            'stage_name', v_stage.name,
            'next_stage_id', v_next.id,
            'next_stage_name', v_next.name,
            'out_name', v_out_name,
            'in_name', v_in_name,
            'out_rank', v_out_sp.rank,
            'in_rank', v_in_sp.rank,
            'next_lottery_number', v_out_next_sp.lottery_number,
            'next_maqra_count', v_maqra_count
        );
    END IF;

    -- ---------- Perubahan (jalur resmi, sama dengan pengesahan) ----------
    PERFORM set_config('mtq.rpc_stage_finalize_active', 'true', true);
    PERFORM set_config('mtq.rpc_stage_result_revision', 'true', true);
    PERFORM set_config('mtq.rpc_audit_active', 'true', true);

    -- 1) Babak ini: tukar status lolos/gugur (nilai & peringkat tetap)
    UPDATE public.stage_participations
       SET is_qualified = false, qualification_reason = 'Revisi: ' || v_reason, updated_at = now()
     WHERE id = v_out_sp.id;
    UPDATE public.stage_participations
       SET is_qualified = true, qualification_reason = 'Revisi: ' || v_reason, updated_at = now()
     WHERE id = v_in_sp.id;

    -- 2) Status peserta: yang masuk mengambil status yang keluar
    UPDATE public.participants SET status = COALESCE(v_out_status, 'Menunggu'), updated_at = now() WHERE id = p_in_participant_id;
    UPDATE public.participants SET status = 'Gugur', updated_at = now() WHERE id = p_out_participant_id;

    -- 3) Babak berikutnya: yang masuk mengambil alih tempat (nomor undian + maqra tetap)
    UPDATE public.stage_participations
       SET participant_id = p_in_participant_id, updated_at = now()
     WHERE id = v_out_next_sp.id;

    -- 4) Arsip hasil resmi disamakan; arsip lama disimpan di Log Aktivitas
    SELECT rankings_snapshot INTO v_old_snapshot
    FROM public.stage_result_snapshots
    WHERE tenant_id = v_stage.tenant_id AND stage_id = p_stage_id;

    IF v_old_snapshot IS NOT NULL THEN
        UPDATE public.stage_result_snapshots s
           SET rankings_snapshot = (
               SELECT COALESCE(jsonb_agg(
                   CASE
                     WHEN (e ->> 'participant_id')::uuid = p_out_participant_id THEN
                       e || jsonb_build_object('is_qualified', false, 'isQualified', false,
                                               'qualification_reason', 'Revisi: ' || v_reason, 'reason', 'Revisi: ' || v_reason)
                     WHEN (e ->> 'participant_id')::uuid = p_in_participant_id THEN
                       e || jsonb_build_object('is_qualified', true, 'isQualified', true,
                                               'qualification_reason', 'Revisi: ' || v_reason, 'reason', 'Revisi: ' || v_reason)
                     ELSE e
                   END
                   ORDER BY ord), '[]'::jsonb)
               FROM jsonb_array_elements(s.rankings_snapshot) WITH ORDINALITY AS t(e, ord)
           )
         WHERE s.tenant_id = v_stage.tenant_id AND s.stage_id = p_stage_id;
    END IF;

    -- 5) Log Aktivitas
    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_name, action, target, summary, reason, outcome, metadata)
    VALUES (
        v_stage.tenant_id,
        v_actor_id,
        COALESCE(v_actor.name, 'Admin') || ' (' || COALESCE(v_actor.role, 'admin') || ')',
        'STAGE_RESULT_REVISED',
        'Stage: ' || v_stage.name || ' (ID: ' || p_stage_id::text || ')',
        'Revisi hasil pengesahan Babak ' || v_stage.name || ': ' || v_in_name
            || COALESCE(' (peringkat ' || v_in_sp.rank || ')', '') || ' diloloskan menggantikan ' || v_out_name
            || COALESCE(' (peringkat ' || v_out_sp.rank || ')', '') || '. Tempat di Babak ' || v_next.name
            || COALESCE(' (nomor undian ' || NULLIF(v_out_next_sp.lottery_number, '') || ')', '')
            || ' beserta ' || v_maqra_count || ' maqra diambil alih ' || v_in_name || '.',
        v_reason,
        'Success',
        jsonb_build_object(
            'stage_id', p_stage_id,
            'next_stage_id', v_next.id,
            'out_participant_id', p_out_participant_id,
            'in_participant_id', p_in_participant_id,
            'next_stage_participation_id', v_out_next_sp.id,
            'previous_snapshot', v_old_snapshot
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'applied', true,
        'stage_name', v_stage.name,
        'next_stage_id', v_next.id,
        'next_stage_name', v_next.name,
        'out_name', v_out_name,
        'in_name', v_in_name,
        'next_lottery_number', v_out_next_sp.lottery_number,
        'next_maqra_count', v_maqra_count
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revise_stage_result(UUID, UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revise_stage_result(UUID, UUID, UUID, TEXT, BOOLEAN) TO authenticated;
