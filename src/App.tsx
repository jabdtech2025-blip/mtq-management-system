import React from 'react';
import { FlaskConical, ArrowLeft } from 'lucide-react';
import { MtqProvider, useMtq } from './context/MtqContext';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { DemoAccountModal } from './components/layout/DemoAccountModal';
import { DashboardView } from './components/dashboard/DashboardView';
import { Skeleton } from './components/ui';
import { PWAUpdateToast } from './components/pwa/PWAUpdateToast';
import { WorkspaceLoadToast } from './components/pwa/WorkspaceLoadToast';

// Halaman dimuat sesuai kebutuhan (code-splitting) agar bundel awal kecil
const KafilahPesertaView = React.lazy(() => import('./components/kafilah/KafilahPesertaView').then((m) => ({ default: m.KafilahPesertaView })));
const BankSoalView = React.lazy(() => import('./components/bankSoal/BankSoalView').then((m) => ({ default: m.BankSoalView })));
const MasterDataView = React.lazy(() => import('./components/masterData/MasterDataView').then((m) => ({ default: m.MasterDataView })));
const PenilaianHakimListView = React.lazy(() => import('./components/penilaian/PenilaianHakimListView').then((m) => ({ default: m.PenilaianHakimListView })));
const RekapNilaiView = React.lazy(() => import('./components/rekap/RekapNilaiView').then((m) => ({ default: m.RekapNilaiView })));
const PenilaianDualPanelView = React.lazy(() => import('./components/penilaian/PenilaianDualPanelView').then((m) => ({ default: m.PenilaianDualPanelView })));
const UserManagementView = React.lazy(() => import('./components/users/UserManagementView').then((m) => ({ default: m.UserManagementView })));
const HasilKelulusanView = React.lazy(() => import('./components/stages/HasilKelulusanView').then((m) => ({ default: m.HasilKelulusanView })));
const SuperadminDashboardView = React.lazy(() => import('./components/superadmin/SuperadminDashboardView').then((m) => ({ default: m.SuperadminDashboardView })));
const SuperadminTenantsView = React.lazy(() => import('./components/superadmin/SuperadminTenantsView').then((m) => ({ default: m.SuperadminTenantsView })));
const SuperadminUsersView = React.lazy(() => import('./components/superadmin/SuperadminUsersView').then((m) => ({ default: m.SuperadminUsersView })));
const SuperadminHealthView = React.lazy(() => import('./components/superadmin/SuperadminHealthView').then((m) => ({ default: m.SuperadminHealthView })));
const SuperadminAuditView = React.lazy(() => import('./components/superadmin/SuperadminAuditView').then((m) => ({ default: m.SuperadminAuditView })));
const SuperadminContentView = React.lazy(() => import('./components/superadmin/SuperadminContentView').then((m) => ({ default: m.SuperadminContentView })));
const SuperadminDemoInvitesView = React.lazy(() => import('./components/superadmin/SuperadminDemoInvitesView').then((m) => ({ default: m.SuperadminDemoInvitesView })));
const SuperadminSettingsView = React.lazy(() => import('./components/superadmin/SuperadminSettingsView').then((m) => ({ default: m.SuperadminSettingsView })));
const LiveScoringControlView = React.lazy(() => import('./components/live/LiveScoringControlView').then((m) => ({ default: m.LiveScoringControlView })));
const ActivityLogView = React.lazy(() => import('./components/activityLog/ActivityLogView').then((m) => ({ default: m.ActivityLogView })));
import { useDocumentMeta } from './hooks/useDocumentMeta';
import { requestMasterDataTab } from './utils/masterDataTab';
import { LogoTile } from './components/brand/Logo';
import { AuthenticationGateView } from './components/auth/AuthenticationGateView';
import { HelpProvider } from './components/help/HelpProvider';

/** Membuka Master Data pada tab tertentu (pengganti halaman lama, mis. Manajemen Babak). */
const OpenMasterDataTab: React.FC<{ tab: 'babak' | 'hakim' }> = ({ tab }) => {
  const { setCurrentView } = useMtq();
  React.useEffect(() => {
    requestMasterDataTab(tab);
    setCurrentView('master_data');
  }, [tab, setCurrentView]);
  return null;
};

/** Layar memuat data penyelenggara (mode live). Setelah 15 detik muncul tombol muat ulang. */
const WorkspaceLoadingScreen: React.FC = () => {
  const [slow, setSlow] = React.useState(false);
  React.useEffect(() => {
    const t = setTimeout(() => setSlow(true), 15000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="workspace-loading"
      className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 text-slate-600 px-6 text-center"
    >
      <LogoTile size={56} />
      <div className="flex items-center gap-2 text-sm font-semibold">
        <span className="w-4 h-4 rounded-full border-2 border-emerald-700 border-t-transparent animate-spin" />
        Memuat data penyelenggara…
      </div>
      {slow && (
        <div className="flex flex-col items-center gap-3 text-sm">
          <p>Pemuatan lebih lama dari biasanya. Periksa koneksi internet Anda.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-10 px-4 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
          >
            Muat ulang
          </button>
        </div>
      )}
    </div>
  );
};

const MainLayout: React.FC = () => {
  const {
    currentView,
    currentTenant,
    siteSettings,
    isLiveAccessAuthorized,
    isPasswordRecoveryMode,
    isOfflineDemoSimulation,
    exitOfflineDemoSimulation,
    isSuperadminWorkspaceMode,
    exitTenantWorkspace,
    isRestoringSession,
    isWorkspaceLoaded
  } = useMtq();

  const showAuthGate = !isLiveAccessAuthorized || isPasswordRecoveryMode;
  const showRestoring = showAuthGate && isRestoringSession && !isPasswordRecoveryMode;
  useDocumentMeta(currentView, siteSettings, showRestoring ? 'Memuat' : showAuthGate ? 'Masuk' : undefined);

  // Sesi tersimpan sedang dipulihkan (setelah refresh/F5): layar memuat, bukan halaman login.
  // Aplikasi tetap tertutup sampai sesi & hak akses terverifikasi (fail-closed).
  if (showRestoring) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="session-restoring"
        className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 text-slate-600"
      >
        <LogoTile size={56} />
        <div className="flex items-center gap-2 text-sm font-semibold">
          <span className="w-4 h-4 rounded-full border-2 border-emerald-700 border-t-transparent animate-spin" />
          Memuat Manajemen MTQ…
        </div>
      </div>
    );
  }

  // P0 Mandatory Fail-Closed Authentication Gate:
  if (showAuthGate) {
    return <AuthenticationGateView />;
  }

  // Mode live: tunggu data penyelenggara selesai dimuat. Tanpa ini, layar sempat menampilkan angka 0 /
  // data kosong lalu melompat saat data asli masuk (layout shift).
  if (!isOfflineDemoSimulation && !isWorkspaceLoaded) {
    return <WorkspaceLoadingScreen />;
  }

  const renderCurrentView = () => {
    switch (currentView) {
      // Admin MTQ
      case 'dashboard':
        return <DashboardView />;
      case 'kafilah':
        return <KafilahPesertaView />;
      case 'bank_soal':
        return <BankSoalView />;
      case 'master_data':
        return <MasterDataView />;
      case 'user_management':
        return <UserManagementView />;
      case 'penilaian_hakim':
        return <PenilaianHakimListView />;
      case 'rekap_nilai':
        return <RekapNilaiView />;
      case 'stage_management':
        // Halaman Manajemen Babak dihapus (DESIGN.md §8): tautan lama diarahkan ke Master Data → tab Babak
        return <OpenMasterDataTab tab="babak" />;
      case 'hasil_kelulusan':
        return <HasilKelulusanView />;
      case 'penilaian_dual_panel':
        return <PenilaianDualPanelView />;
      case 'log_aktivitas':
        return <ActivityLogView />;
      case 'live_scoring':
        return <LiveScoringControlView />;

      // Superadmin Platform
      case 'superadmin_dashboard':
        return <SuperadminDashboardView />;
      case 'superadmin_tenants':
        return <SuperadminTenantsView />;
      case 'superadmin_users':
        return <SuperadminUsersView />;
      case 'superadmin_health':
        return <SuperadminHealthView />;
      case 'superadmin_audit':
        return <SuperadminAuditView />;
      case 'superadmin_settings':
        return <SuperadminSettingsView />;
      case 'superadmin_content':
        return <SuperadminContentView />;
      case 'superadmin_demo':
        return <SuperadminDemoInvitesView />;

      default:
        return <DashboardView />;
    }
  };

  const isScoringView = currentView === 'penilaian_dual_panel';
  const isWideStickyTableView = currentView === 'rekap_nilai';

  return (
    <HelpProvider>
    <div className="flex h-screen w-screen bg-white font-sans text-slate-900 overflow-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-emerald-900 focus:shadow-md focus:outline focus:outline-2 focus:outline-emerald-600"
      >
        Lewati ke konten utama
      </a>
      {/* Sidebar: persistent on desktop, off-canvas drawer on tablet & mobile */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        {/* Offline Demo Simulation Isolation Banner */}
        {isOfflineDemoSimulation && (
          <div className="bg-amber-50 text-amber-900 px-4 py-1.5 text-xs font-medium flex flex-row items-center justify-between gap-2 shrink-0 z-40 border-b border-amber-200">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                <span className="sm:hidden">Mode Demo (data tidak disimpan)</span>
                <span className="hidden sm:inline">
                  Mode Demo — data hanya tersimpan di browser ini, bukan di database lomba.
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={exitOfflineDemoSimulation}
              className="inline-flex items-center min-h-8 border border-amber-200 bg-white hover:bg-amber-50 text-amber-950 px-3 py-1 rounded-sm text-xs font-medium cursor-pointer transition-all shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
            >
              Keluar dari Demo
            </button>
          </div>
        )}

        {/* Mode Supervisi Workspace Tenant untuk Superadmin */}
        {isSuperadminWorkspaceMode && (
          <div className="bg-slate-100 text-slate-700 px-4 py-1.5 text-xs font-medium flex flex-row items-center justify-between gap-3 shrink-0 z-40 border-b border-slate-200">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-sm bg-slate-900 text-white text-[11px] font-medium shrink-0">
                Supervisi Aktif
              </span>
              <span className="truncate">
                Anda sedang membuka workspace operasional:{' '}
                <strong className="text-slate-900 font-semibold">{currentTenant?.name || 'Tenant'}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={exitTenantWorkspace}
              className="inline-flex items-center gap-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-900 px-3 py-1 rounded-sm text-xs font-medium cursor-pointer transition-all shrink-0 shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Panel Platform</span>
            </button>
          </div>
        )}

        {/* Render unified TopHeader across all views */}
        <TopHeader />

        <main
          id="main-content"
          className={`flex-1 min-w-0 ${
            isScoringView
              ? 'overflow-hidden'
              : isWideStickyTableView
              ? 'overflow-auto'
              : 'overflow-y-auto overflow-x-hidden'
          }`}
        >
          <React.Suspense
            fallback={
              <div className="p-6 space-y-4">
                <Skeleton className="h-8 w-64" />
                <Skeleton lines={3} />
              </div>
            }
          >
            {renderCurrentView()}
          </React.Suspense>
        </main>
      </div>

      {/* Auth & Persona Modal */}
      <DemoAccountModal />
    </div>
    </HelpProvider>
  );
};

export default function App() {
  return (
    <MtqProvider>
      <MainLayout />
      <PWAUpdateToast />
      <WorkspaceLoadToast />
    </MtqProvider>
  );
}
