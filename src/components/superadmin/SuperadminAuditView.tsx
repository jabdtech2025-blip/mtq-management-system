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
import { auditActionLabel } from '../../utils/auditLabels';
import { ui } from '../ui/formStyles';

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
        title="Audit Log"
        description="Riwayat aktivitas penting di seluruh platform."
        actions={
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={isLoading}
            className={ui.btnSecondary}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        }
      />

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-[2] min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Cari pengguna, aksi, atau penyelenggara"
            placeholder="Cari pengguna, aksi, atau penyelenggara..."
            className={`${ui.input} pl-9 pr-4`}
          />
        </div>

        <select
          value={selectedOutcome}
          onChange={(e) => setSelectedOutcome(e.target.value)}
          className={`${ui.control} flex-1 sm:max-w-xs min-w-[170px] cursor-pointer`}
        >
          <option value="Semua Status">Semua Status</option>
          <option value="Success">Berhasil</option>
          <option value="Warning">Peringatan</option>
          <option value="Failed">Gagal</option>
        </select>

        <select
          value={selectedTenantId}
          onChange={(e) => setSelectedTenantId(e.target.value)}
          aria-label="Filter penyelenggara"
          className={`${ui.control} flex-1 sm:max-w-xs min-w-[180px] cursor-pointer`}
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
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px] text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5 w-40 whitespace-nowrap">Waktu</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Pengguna</th>
                <th className="px-4 py-2.5">Aksi</th>
                <th className="px-4 py-2.5">Sasaran</th>
                <th className="px-5 py-2.5">Rincian</th>
                <th className="px-4 py-2.5 text-center w-28 whitespace-nowrap">Status</th>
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
                    <td className="px-5 py-3 tabular-nums text-slate-500 text-xs whitespace-nowrap">
                      {formatDateTimeWIB(log.timestamp).replace(/^-$/, '—')}
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900 break-words">{log.actor}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900" title={log.action}>
                        {auditActionLabel(log.action)}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">{log.tenantName}</p>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800 max-w-[200px] break-words">
                      {log.target}
                    </td>
                    <td className="px-5 py-3 text-slate-600 leading-relaxed max-w-sm break-words">
                      {log.summary}
                      {log.reason && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          <span className="font-semibold">Alasan:</span> {log.reason}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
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
