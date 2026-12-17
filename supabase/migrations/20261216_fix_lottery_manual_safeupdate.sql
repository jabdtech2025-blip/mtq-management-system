-- =============================================================================
-- 20261216 · Perbaikan: simpan nomor undian gagal di Supabase
-- -----------------------------------------------------------------------------
-- Gejala  : "DELETE requires a WHERE clause" saat Simpan nomor undian (panel manual)
--           maupun Import Nomor Undian dari Excel.
-- Penyebab: set_stage_lottery_numbers (migrasi 20261201) mengosongkan tabel sementara
--           dengan DELETE tanpa WHERE. Supabase memasang ekstensi pg_safeupdate untuk
--           setiap panggilan lewat API (PostgREST), sehingga perintah itu selalu ditolak.
-- Perbaikan: fungsi yang sama persis, hanya baris DELETE diberi "WHERE true".
-- Aman dijalankan berulang (CREATE OR REPLACE). Tidak mengubah data.
-- =============================================================================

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
    -- WHERE true: Supabase memasang pg_safeupdate untuk panggilan API; DELETE tanpa WHERE ditolak
    -- ("DELETE requires a WHERE clause"). Tabel sementara ini milik sesi sendiri, jadi aman dikosongkan.
    DELETE FROM pg_temp.tmp_lottery_manual WHERE true;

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
