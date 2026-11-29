import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Filter,
  RefreshCw
} from 'lucide-react';
import { AuditLogItem } from '../../types/mtq';
import { useMtq } from '../../context/MtqContext';
import { formatDateTimeWIB } from '../../utils/dateTime';
import { Badge, PageHeader } from '../ui';

export const SuperadminAuditView: React.FC = () => {
  const { tenants, fetchPlatformAuditLogs } = useMtq();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOutcome, setSelectedOutcome] = useState('Semua Status');
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [platformLogs, setPlatformLogs] = useState<AuditLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Log dimuat dari semua penyelenggara (bukan hanya penyelenggara yang terakhir dibuka)
  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const res = await fetchPlatformAuditLogs(selectedTenantId || undefined);
      if (res.success) {
        setPlatformLogs(res.logs);
      } else {
        setLoadError(res.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [fetchPlatformAuditLogs, selectedTenantId]);

  useEffect(() => {
    void loadLogs();
  }, [selectedTenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredLogs = platformLogs.filter((log) => {
    const matchesSearch =
      log.actor.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.action.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.target.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (log.reason || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.tenantName.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesOutcome =
      selectedOutcome === 'Semua Status' || log.outcome === selectedOutcome;

    return matchesSearch && matchesOutcome;
  });

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Audit Log Platform Global"
        badge={<Badge variant="purple">Pusat Pengawasan Sistem</Badge>}
        description="Catatan riwayat aktivitas operasional penting, pemindahan akun, konfigurasi babak, dan integritas multi-tenant"
        actions={
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 shadow-sm cursor-pointer transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        }
      />

      {/* Filter and Search Bar */}
      <div className="bg-white p-3.5 sm:p-4 rounded-lg border border-slate-200 shadow-sm flex flex-wrap items-center gap-3">
        <div className="relative flex-[2] min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari aktor, tindakan, target, atau tenant..."
            className="w-full h-10 pl-9 pr-4 text-xs border border-slate-200 hover:border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-600/20 focus:border-purple-700 text-slate-800 placeholder-slate-400 bg-white transition-all"
          />
        </div>

        <select
          value={selectedOutcome}
          onChange={(e) => setSelectedOutcome(e.target.value)}
          className="flex-1 sm:max-w-xs min-w-[170px] h-10 px-3 border border-slate-200 hover:border-slate-300 rounded-lg text-xs outline-none bg-white font-medium text-slate-700 cursor-pointer focus:ring-2 focus:ring-purple-600/20 focus:border-purple-700"
        >
          <option value="Semua Status">Semua Status Hasil</option>
          <option value="Success">Berhasil</option>
          <option value="Warning">Peringatan</option>
          <option value="Failed">Gagal</option>
        </select>

        <select
          value={selectedTenantId}
          onChange={(e) => setSelectedTenantId(e.target.value)}
          aria-label="Filter penyelenggara"
          className="flex-1 sm:max-w-xs min-w-[180px] h-10 px-3 border border-slate-200 hover:border-slate-300 rounded-lg text-xs outline-none bg-white font-medium text-slate-700 cursor-pointer focus:ring-2 focus:ring-purple-600/20 focus:border-purple-700"
        >
          <option value="">Semua Penyelenggara</option>
          {tenants.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        {(searchQuery || selectedOutcome !== 'Semua Status' || selectedTenantId) && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedOutcome('Semua Status');
              setSelectedTenantId('');
            }}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 h-10 cursor-pointer transition-colors"
          >
            Reset
          </button>
        )}
      </div>

      {loadError && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{loadError}</div>
      )}

      {/* Audit Log Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px] text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="px-5 py-3 w-40 whitespace-nowrap">Waktu (WIB)</th>
                <th className="px-4 py-3 whitespace-nowrap">Aktor Pengguna</th>
                <th className="px-4 py-3">Tindakan & Tenant</th>
                <th className="px-4 py-3">Target Entitas</th>
                <th className="px-5 py-3">Ringkasan Aktivitas</th>
                <th className="px-4 py-3 text-center w-28 whitespace-nowrap">Hasil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-slate-400">
                    {isLoading
                      ? 'Memuat riwayat audit platform...'
                      : 'Tidak ada catatan audit yang sesuai dengan filter saat ini.'}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log, idx) => (
                  <tr key={`${log.id}-${idx}`} className="hover:bg-slate-50/70 align-top">
                    <td className="px-5 py-3.5 font-mono tabular-nums text-slate-500 text-xs whitespace-nowrap">
                      {formatDateTimeWIB(log.timestamp)}
                    </td>
                    <td className="px-4 py-3.5 font-bold text-slate-900 break-words">{log.actor}</td>
                    <td className="px-4 py-3.5">
                      <span className="inline-block font-mono text-xs font-bold text-purple-900 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-md break-all">
                        {log.action}
                      </span>
                      <p className="text-xs text-slate-500 mt-1">{log.tenantName}</p>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-800 max-w-[200px] break-words">
                      {log.target}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600 leading-relaxed max-w-sm break-words">
                      {log.summary}
                      {log.reason && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          <span className="font-semibold">Alasan:</span> {log.reason}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-center whitespace-nowrap">
                      <Badge
                        variant={
                          log.outcome === 'Success'
                            ? 'success'
                            : log.outcome === 'Warning'
                            ? 'warning'
                            : 'danger'
                        }
                        icon={
                          log.outcome === 'Success' ? (
                            <CheckCircle2 />
                          ) : log.outcome === 'Warning' ? (
                            <AlertTriangle />
                          ) : (
                            <XCircle />
                          )
                        }
                      >
                        {log.outcome === 'Success'
                          ? 'Berhasil'
                          : log.outcome === 'Warning'
                          ? 'Peringatan'
                          : 'Gagal'}
                      </Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
