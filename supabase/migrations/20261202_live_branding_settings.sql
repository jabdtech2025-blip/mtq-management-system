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
