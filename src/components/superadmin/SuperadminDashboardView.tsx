import React, { useState } from 'react';
import {
  Building,
  Users,
  ShieldCheck,
  ArrowRight,
  Clock,
  Activity
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { Tenant } from '../../types/mtq';
import { SupervisionModal } from './SupervisionModal';
import { Badge, PageHeader, StatCard } from '../ui';

export const SuperadminDashboardView: React.FC = () => {
  const {
    tenants,
    users,
    auditLogs,
    setCurrentView,
    enterTenantWorkspace
  } = useMtq();

  const activeTenants = tenants.filter((t) => t.status === 'Aktif');
  const totalTenants = activeTenants.length;
  const totalUsers = users.length;
  const totalJudges = users.filter((u) => u.role === 'judge').length;
  const totalAdmins = users.filter((u) => u.role === 'admin').length;

  const [superviseTenant, setSuperviseTenant] = useState<Tenant | null>(null);

  const handleOpenTenantWorkspace = (tId: string) => {
    const found = activeTenants.find((t) => t.id === tId) || null;
    setSuperviseTenant(found);
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Dashboard Superadmin MTQ Digital"
        badge={<Badge variant="purple">Platform Multi-Tenant</Badge>}
        description="Kementerian Agama RI & Lembaga Pengembangan Tilawatil Qur’an (LPTQ) Nasional"
        actions={
          <>
            <button
              type="button"
              onClick={() => setCurrentView('superadmin_health')}
              aria-label="Buka Kesehatan Sistem"
              className="inline-flex items-center gap-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-xs px-3.5 py-2.5 rounded-lg shadow-sm transition-all cursor-pointer"
            >
              <Activity className="w-4 h-4 text-purple-700" />
              <span>Kesehatan Sistem</span>
            </button>
            <button
              type="button"
              onClick={() => setCurrentView('superadmin_tenants')}
              className="inline-flex items-center gap-2 bg-purple-800 hover:bg-purple-900 text-white font-semibold text-xs px-4 py-2.5 rounded-lg shadow-sm transition-all cursor-pointer"
            >
              <Building className="w-4 h-4" />
              <span>Kelola Seluruh MTQ</span>
            </button>
          </>
        }
      />

      {/* 4 Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Penyelenggara MTQ"
          value={totalTenants}
          subtitle={
            tenants.length > activeTenants.length
              ? `Aktif (dari ${tenants.length} terdaftar)`
              : 'LPTQ Provinsi terdaftar'
          }
          icon={<Building />}
          tone="purple"
        />
        <StatCard
          label="Total Akun Pengguna"
          value={totalUsers}
          subtitle="Seluruh wilayah & dewan hakim"
          icon={<Users />}
          tone="sky"
        />
        <StatCard
          label="Dewan Hakim"
          value={totalJudges}
          subtitle="Hakim penilai bersertifikasi"
          icon={<ShieldCheck />}
          tone="emerald"
        />
        <StatCard
          label="Administrator MTQ"
          value={totalAdmins}
          subtitle="Admin wilayah aktif"
          icon={<Users />}
          tone="amber"
        />
      </div>

      {/* Tenant List Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-slate-900">
            Daftar Event Musabaqah yang Sedang Berjalan
          </h2>
          <button
            type="button"
            onClick={() => setCurrentView('superadmin_tenants')}
            className="text-xs text-purple-800 font-bold hover:underline cursor-pointer"
          >
            Lihat Tabel Lengkap
          </button>
        </div>
        {activeTenants.length === 0 ? (
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 text-center text-xs text-slate-500">
            Belum ada penyelenggara MTQ berstatus aktif saat ini.
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {activeTenants.map((t, idx) => (
            <div
              key={`${t.id}-${idx}`}
              className="bg-white rounded-lg border border-slate-200 p-5 shadow-sm flex flex-col justify-between hover:border-purple-300 transition-all"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-purple-900 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200">
                    {t.code}
                  </span>
                  <Badge variant="success">{t.status}</Badge>
                </div>
                <h3 className="font-extrabold text-base text-slate-900 mt-2.5">{t.name}</h3>
                <p className="text-xs text-slate-500 mt-1">{t.eventName}</p>
                <p className="text-xs text-slate-400 mt-2">
                  Wilayah: {t.region} · Periode: {t.period}
                </p>
              </div>

              <div className="pt-5 border-t border-slate-100 mt-4 flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  {users.filter((u) => u.tenantId === t.id).length} Akun Terdaftar
                </span>
                <button
                  type="button"
                  onClick={() => handleOpenTenantWorkspace(t.id)}
                  className="px-3 py-1.5 bg-purple-800 hover:bg-purple-900 text-white font-bold text-xs rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span>Buka Workspace</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
        )}
      </div>

      {/* Recent Audit Logs */}
      <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-purple-700" />
            <h2 className="font-bold text-sm text-slate-900">
              Audit Log Platform Terakhir
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setCurrentView('superadmin_audit')}
            className="text-xs text-purple-800 font-bold hover:underline cursor-pointer"
          >
            Lihat Semua Log
          </button>
        </div>

        <div className="space-y-2">
          {auditLogs.slice(0, 4).map((log, idx) => (
            <div
              key={`${log.id}-${idx}`}
              className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs"
            >
              <div>
                <p className="font-bold text-slate-900">
                  {log.actor} · <span className="font-mono text-purple-800">{log.action}</span>
                </p>
                <p className="text-slate-500 mt-0.5">{log.summary}</p>
              </div>
              <span className="text-xs font-mono text-slate-400 shrink-0">
                {log.timestamp}
              </span>
            </div>
          ))}
        </div>
      </div>

      <SupervisionModal
        tenant={superviseTenant}
        onClose={() => setSuperviseTenant(null)}
        onConfirm={(tenantId, reason) => enterTenantWorkspace(tenantId, reason)}
      />
    </div>
  );
};
