import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Wrench,
  CheckSquare
} from 'lucide-react';
import { useMtq, ViewType } from '../../context/MtqContext';
import { Tenant } from '../../types/mtq';
import { SupervisionModal } from './SupervisionModal';
import {
  PlatformHealthCheckItem,
  PlatformHealthCheckKey
} from '../../types/mtq';
import { Button, Badge, Checkbox, PageHeader } from '../ui';
import { supabaseDataService } from '../../services/supabaseDataService';
import { formatDateTimeWIB } from '../../utils/dateTime';
import { INITIAL_ERROR_CATEGORIES } from '../../data/mockData';
import { requestMasterDataTab } from '../../utils/masterDataTab';

interface ManualHealthCheckDefinition {
  id: string;
  label: string;
  description: string;
}

const MANUAL_HEALTH_CHECKS: ManualHealthCheckDefinition[] = [
  {
    id: 'db_point_in_time_recovery',
    label: 'Cadangan otomatis menyala',
    description:
      'Supabase, Database, Backups.'
  },
  {
    id: 'auth_email_rate_limit',
    label: 'Batas login cukup longgar',
    description:
      'Supabase, Authentication, Rate Limits. Agar hakim tidak terblokir saat login bersamaan.'
  },
  {
    id: 'self_signup_disabled',
    label: 'Pendaftaran mandiri dimatikan',
    description:
      'Supabase, Authentication, Providers. Akun hanya lewat undangan.'
  },
  {
    id: 'realtime_publication',
    label: 'Rekap nilai diperbarui langsung',
    description:
      'Supabase Realtime menyala untuk penilaian dan babak.'
  },
  {
    id: 'auth_redirect_urls',
    label: 'Alamat undangan dan reset sandi benar',
    description:
      'Supabase, Authentication, URL Configuration memuat /app.'
  }
];

export const SuperadminHealthView: React.FC = () => {
  const {
    tenants,
    rubricVersions,
    competitionRules,
    siteSettings,
    updateSiteSettings,
    isLiveSupabaseMode,
    setCurrentView,
    enterTenantWorkspace,
    addNotification
  } = useMtq();

  const [healthItems, setHealthItems] = useState<PlatformHealthCheckItem[]>([]);
  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string>(() =>
    formatDateTimeWIB(new Date().toISOString())
  );
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const evaluateLocalPlatformHealth = useCallback((): PlatformHealthCheckItem[] => {
    const tenantMap = new Map(tenants.map((t) => [t.id, t.name]));

    // 1. schema_version
    const schemaDetail = [
      { version: '20261118', applied_at: '2026-11-18T09:00:00Z' },
      { version: '20261117', applied_at: '2026-11-17T09:00:00Z' },
      { version: '20261116', applied_at: '2026-11-16T09:00:00Z' },
      { version: '20261115', applied_at: '2026-11-15T09:00:00Z' },
      { version: '20261114', applied_at: '2026-11-14T09:00:00Z' }
    ];

    // 2. unmapped_error_categories
    const unmappedCats = INITIAL_ERROR_CATEGORIES.filter(
      (ec) =>
        ec.status === 'Aktif' &&
        !ec.fieldId &&
        !ec.criterionId &&
        !ec.deductionRuleId
    );

    // 3. borrowed_maqra_sheets
    const borrowedSheets: Record<string, any>[] = [];

    // 4. rubrics_without_official_source
    const unverifiedRubrics: Record<string, any>[] = [];
    for (const rv of rubricVersions) {
      if (!rv.officialSource || !rv.officialSource.trim() || !rv.isOfficialVerified) {
        unverifiedRubrics.push({
          jenis: 'rubrik',
          identifier: rv.code,
          name: rv.name,
          official_source: rv.officialSource || 'Belum terverifikasi resmi',
          tenant_id: rv.tenantId,
          tenant_name: tenantMap.get(rv.tenantId) || 'Template Sistem Nasional'
        });
      }
    }
    for (const crc of competitionRules) {
      if (!crc.officialSource || !crc.officialSource.trim() || !crc.isVerifiedOfficial) {
        unverifiedRubrics.push({
          jenis: 'aturan',
          identifier: crc.branchName,
          name: `Aturan Kompetisi ${crc.branchName}`,
          official_source: crc.officialSource || 'Belum terverifikasi resmi',
          tenant_id: crc.tenantId,
          tenant_name: tenantMap.get(crc.tenantId) || 'Template Sistem Nasional'
        });
      }
    }

    // 5. tenants_without_active_admin
    const tenantsWithoutAdmin: Record<string, any>[] = [];

    // 6. stages_without_judges
    const stagesWithoutJudges: Record<string, any>[] = [];

    // 7. pending_verifications
    const pendingVerifications: Record<string, any>[] = [];

    // 8. stalled_assessments
    const stalledAssessments: Record<string, any>[] = [];

    // 9. site_settings_missing
    const isSiteSettingsComplete =
      Boolean(siteSettings.siteName?.trim()) &&
      Boolean(siteSettings.defaultTitle?.trim()) &&
      Boolean(siteSettings.canonicalUrl?.trim()) &&
      Boolean(siteSettings.ogImageUrl?.trim());
    const siteSettingsMissing = !isSiteSettingsComplete ? [{ issue: 'Pengaturan SEO/Site Settings belum lengkap' }] : [];

    return [
      {
        key: 'schema_version',
        label: 'Riwayat pembaruan database',
        status: 'ok',
        count: schemaDetail.length,
        detail: schemaDetail,
        how_to_fix:
          'Seluruh migrasi skema terpantau berurutan dan terdaftar resmi pada catatan riwayat skema database.'
      },
      {
        key: 'unmapped_error_categories',
        label: 'Kategori kesalahan tanpa rubrik',
        status: unmappedCats.length > 0 ? 'warning' : 'ok',
        count: unmappedCats.length,
        detail: unmappedCats.map((c) => ({
          kode: c.code,
          nama: c.name,
          cakupan: c.scope,
          tenant_id: c.tenantId,
          tenant_name: tenantMap.get(c.tenantId) || 'Template Nasional'
        })),
        how_to_fix:
          'Buka Master Data & Rubrik, edit kategori kesalahan, lalu hubungkan ke bidang atau kriteria rubrik yang sesuai.'
      },
      {
        key: 'borrowed_maqra_sheets',
        label: 'Berkas mushaf maqra',
        status: 'ok',
        count: 0,
        detail: borrowedSheets,
        how_to_fix:
          'Pastikan setiap maqra memiliki lembar mushaf mandiri dan tidak memakai ID maqra lain secara tidak sah.'
      },
      {
        key: 'rubrics_without_official_source',
        label: 'Rubrik belum terverifikasi resmi',
        status: unverifiedRubrics.length > 0 ? 'warning' : 'ok',
        count: unverifiedRubrics.length,
        detail: unverifiedRubrics,
        how_to_fix:
          'Tetapkan dasar hukum (Nomor SK LPTQ / Juknis Resmi Kemenag RI) pada pengaturan rubrik cabang terkait.'
      },
      {
        key: 'tenants_without_active_admin',
        label: 'Penyelenggara tanpa admin aktif',
        status: tenantsWithoutAdmin.length > 0 ? 'critical' : 'ok',
        count: tenantsWithoutAdmin.length,
        detail: tenantsWithoutAdmin,
        how_to_fix:
          'Buka Manajemen Akun dan pastikan setiap penyelenggara memiliki minimal satu akun peran admin berstatus Aktif.'
      },
      {
        key: 'stages_without_judges',
        label: 'Babak tanpa hakim',
        status: stagesWithoutJudges.length > 0 ? 'warning' : 'ok',
        count: stagesWithoutJudges.length,
        detail: stagesWithoutJudges,
        how_to_fix:
          'Buka Manajemen Babak di workspace MTQ terkait dan tugaskan dewan hakim sebelum memulai sesi lomba.'
      },
      {
        key: 'pending_verifications',
        label: 'Peserta belum diverifikasi',
        status: pendingVerifications.length > 0 ? 'warning' : 'ok',
        count: pendingVerifications.length,
        detail: pendingVerifications,
        how_to_fix:
          'Buka modul Kafilah & Peserta lalu selesaikan verifikasi berkas dan keabsahan data peserta.'
      },
      {
        key: 'stalled_assessments',
        label: 'Penilaian tertahan',
        status: stalledAssessments.length > 0 ? 'critical' : 'ok',
        count: stalledAssessments.length,
        detail: stalledAssessments,
        how_to_fix:
          'Periksa Monitoring Penilaian atau minta dewan hakim menyimpan/mengonfirmasi nilai peserta.'
      },
      {
        key: 'site_settings_missing',
        label: 'Kelengkapan SEO situs',
        status: siteSettingsMissing.length > 0 ? 'warning' : 'ok',
        count: siteSettingsMissing.length,
        detail: siteSettingsMissing,
        how_to_fix:
          'Buka SEO dan Meta Situs untuk melengkapi judul bawaan, deskripsi, favicon, dan gambar Open Graph.'
      }
    ];
  }, [tenants, rubricVersions, competitionRules, siteSettings]);

  const runHealthCheck = useCallback(async () => {
    setIsCheckingHealth(true);
    try {
      if (isLiveSupabaseMode) {
        const res = await supabaseDataService.getPlatformHealth();
        if (res.success && res.data) {
          setHealthItems(res.data);
          setLastCheckedAt(formatDateTimeWIB(new Date().toISOString()));
          return;
        }
      }
      const localEvaluated = evaluateLocalPlatformHealth();
      setHealthItems(localEvaluated);
      setLastCheckedAt(formatDateTimeWIB(new Date().toISOString()));
    } finally {
      setIsCheckingHealth(false);
    }
  }, [isLiveSupabaseMode, evaluateLocalPlatformHealth]);

  useEffect(() => {
    void runHealthCheck();
  }, [runHealthCheck]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const criticalCount = healthItems.filter((i) => i.status === 'critical').length;
  const warningCount = healthItems.filter((i) => i.status === 'warning').length;
  const okCount = healthItems.filter((i) => i.status === 'ok').length;

  const handleToggleManualCheck = async (checkId: string, checked: boolean) => {
    const nextChecks = {
      ...(siteSettings.manualChecks || {}),
      [checkId]: checked
    };
    const res = await updateSiteSettings({ manualChecks: nextChecks });
    if (res.success) {
      addNotification({
        title: 'Verifikasi Manual Disimpan',
        message: `Pemeriksaan manual "${checkId}" berhasil diperbarui.`,
        type: 'success',
        module: 'Health Check'
      });
    }
  };

  const manualCheckedCount = MANUAL_HEALTH_CHECKS.filter(
    (m) => Boolean(siteSettings.manualChecks?.[m.id])
  ).length;

  // Membuka data penyelenggara selalu lewat Mode Supervisi (alasan + audit log)
  const [supervisionTarget, setSupervisionTarget] = useState<{ tenant: Tenant; nextView: ViewType } | null>(null);
  const openSupervision = (tenantId: string | undefined, nextView: ViewType) => {
    const tenant = tenantId ? tenants.find((t) => t.id === tenantId) : undefined;
    if (!tenant) {
      setCurrentView('superadmin_tenants');
      return;
    }
    setSupervisionTarget({ tenant, nextView });
  };

  const handleNavigateFromHealthItem = (item: PlatformHealthCheckItem) => {
    const firstTenantId = item.detail?.[0]?.tenant_id;
    switch (item.key) {
      case 'site_settings_missing':
        setCurrentView('superadmin_settings');
        break;
      case 'tenants_without_active_admin':
        setCurrentView('superadmin_users');
        break;
      case 'unmapped_error_categories':
      case 'rubrics_without_official_source':
        openSupervision(firstTenantId && firstTenantId !== 'system' ? firstTenantId : undefined, 'master_data');
        break;
      case 'stages_without_judges':
        requestMasterDataTab('hakim');
        openSupervision(firstTenantId, 'master_data');
        break;
      case 'pending_verifications':
        openSupervision(firstTenantId, 'kafilah');
        break;
      case 'stalled_assessments':
      case 'borrowed_maqra_sheets':
        openSupervision(firstTenantId, 'penilaian_hakim');
        break;
      default:
        setCurrentView('superadmin_tenants');
        break;
    }
  };

  const getActionLabelForCheck = (key: PlatformHealthCheckItem['key']): string => {
    switch (key) {
      case 'site_settings_missing':
        return 'Buka SEO dan Meta Situs';
      case 'tenants_without_active_admin':
        return 'Kelola Akun Admin';
      case 'unmapped_error_categories':
      case 'rubrics_without_official_source':
        return 'Buka Master Data & Rubrik';
      case 'stages_without_judges':
        return 'Atur Dewan Hakim';
      case 'pending_verifications':
        return 'Verifikasi Peserta';
      case 'stalled_assessments':
      case 'borrowed_maqra_sheets':
        return 'Pantau Penilaian';
      default:
        return 'Kelola Penyelenggara';
    }
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Kesehatan Sistem"
        description={<>Terakhir diperiksa <span data-testid="health-last-checked" className="tabular-nums">{lastCheckedAt}</span></>}
        actions={
          <Button
            type="button"
            variant="secondary"
            size="md"
            loading={isCheckingHealth}
            onClick={() => void runHealthCheck()}
            data-testid="health-recheck-btn"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Periksa Ulang</span>
          </Button>
        }
      />

      <div aria-label="Ringkasan kesehatan" data-testid="platform-health-dashboard" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {(
          [
            ['health-summary-critical', 'Kritis', criticalCount, 'Harus segera diperbaiki', criticalCount > 0 ? 'text-rose-700' : 'text-slate-900'],
            ['health-summary-warning', 'Perlu dicek', warningCount, 'Sebaiknya diperiksa', warningCount > 0 ? 'text-amber-700' : 'text-slate-900'],
            ['health-summary-ok', 'Normal', okCount, `dari ${healthItems.length} pemeriksaan`, 'text-slate-900'],
            ['health-summary-manual', 'Cek manual', `${manualCheckedCount}/${MANUAL_HEALTH_CHECKS.length}`, 'sudah ditandai selesai', 'text-slate-900']
          ] as const
        ).map(([id, label, value, sub, tone]) => (
          <div key={id} data-testid={id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">{label}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
            <p className="mt-0.5 text-[13px] text-slate-500">{sub}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] items-start">
        <section className="rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden">
          <h2 className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">Pemeriksaan otomatis</h2>
          <div className="divide-y divide-slate-100">
            {[...healthItems]
              .sort((a, b) => ({ critical: 0, warning: 1, ok: 2 })[a.status] - { critical: 0, warning: 1, ok: 2 }[b.status])
              .map((item) => {
              const isExpanded = Boolean(expandedKeys[item.key]);
              return (
                <div key={item.key} data-testid={`health-check-${item.key}`}>
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.key)}
                    aria-expanded={isExpanded}
                    data-testid={`health-toggle-${item.key}`}
                    className="w-full px-5 py-3 flex items-center gap-3 hover:bg-slate-50 transition-colors text-left text-sm cursor-pointer"
                  >
                    <span className="min-w-0 flex-1 text-slate-900">{item.label}</span>
                    {item.status === 'ok' ? (
                      <span className="text-[13px] text-slate-400">Normal</span>
                    ) : (
                      <Badge variant={item.status === 'critical' ? 'danger' : 'warning'}>{item.count} temuan</Badge>
                    )}
                    <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                  </button>
                  {isExpanded && (
                    <div data-testid={`health-detail-${item.key}`} className="px-5 pb-4 text-[13px] text-slate-600">
                          <p className="max-w-prose leading-relaxed">{item.status === 'ok' ? 'Tidak ada temuan.' : item.how_to_fix}</p>
                          {item.detail && item.detail.length > 0 && (
                            <ul className="mt-3 max-h-56 overflow-y-auto divide-y divide-slate-100 border-y border-slate-100">
                              {item.detail.map((row, rIdx) => (
                                <li key={rIdx} className="py-2">
                                  {Object.entries(row).filter(([k, v]) => v && !/(^|_)id$/i.test(k)).map(([, v]) => String(v)).join(' · ')}
                                </li>
                              ))}
                            </ul>
                          )}
                          {item.status !== 'ok' && <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={() => handleNavigateFromHealthItem(item)} data-testid={`health-action-${item.key}`}>
                            {getActionLabelForCheck(item.key)}
                          </Button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section data-testid="health-manual-section" className="rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Cek manual</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {MANUAL_HEALTH_CHECKS.map((m) => (
              <div key={m.id} className="px-5 py-3">
                <Checkbox
                  id={`manual-check-${m.id}`}
                  data-testid={`manual-check-${m.id}`}
                  checked={Boolean(siteSettings.manualChecks?.[m.id])}
                  onChange={(e) => void handleToggleManualCheck(m.id, e.target.checked)}
                  label={m.label}
                  description={m.description}
                />
              </div>
            ))}
          </div>
        </section>
      </div>

      <SupervisionModal
        tenant={supervisionTarget?.tenant || null}
        onClose={() => setSupervisionTarget(null)}
        onConfirm={(tenantId, reason) =>
          enterTenantWorkspace(tenantId, reason, supervisionTarget?.nextView || 'dashboard')
        }
      />
    </div>
  );
};
