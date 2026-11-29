import React, { useState, useMemo } from 'react';
import {
  History,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  RefreshCw,
  Eye
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { formatTimestampDisplay } from '../../utils/dateTime';
import { Badge, Modal, PageHeader, StatCard } from '../ui';

interface NormalizedLogEntry {
  id: string;
  timestamp: string;
  sortOrder: number;
  actorName: string;
  actorRole: string;
  module: string;
  action: string;
  summary: string;
  target?: string;
  outcome: 'Success' | 'Warning' | 'Error';
}

export const ActivityLogView: React.FC = () => {
  const {
    auditLogs,
    activityLogs,
    notifications,
    currentTenant,
    refreshSupabaseConnection
  } = useMtq();

  const groupLabel = currentTenant?.groupLabel || 'Grup';
  const formatOutcomeLabel = (outcome: NormalizedLogEntry['outcome']) =>
    outcome === 'Error' ? 'Gagal' : outcome === 'Warning' ? 'Peringatan' : 'Berhasil';

  const [searchQuery, setSearchQuery] = useState('');
  const [filterOutcome, setFilterOutcome] = useState<string>('ALL');
  const [filterModule, setFilterModule] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedLog, setSelectedLog] = useState<NormalizedLogEntry | null>(null);
  const pageSize = 20;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshSupabaseConnection();
    } finally {
      setIsRefreshing(false);
    }
  };

  // Combine and normalize auditLogs, activityLogs, and runtime notifications into unified log entries
  const normalizedLogs = useMemo(() => {
    const list: NormalizedLogEntry[] = [];

    // 1. Runtime notifications (including errors, warnings, and saved actions)
    (notifications || []).forEach((notif, idx) => {
      list.push({
        id: notif.id || `notif-${idx}`,
        timestamp: notif.timestamp,
        sortOrder: 300000 - idx,
        actorName: 'Sesi Aktif',
        actorRole: 'Admin / Hakim',
        module: notif.module || 'Sistem',
        action: notif.title,
        summary: notif.message,
        target: undefined,
        outcome:
          notif.type === 'error'
            ? 'Error'
            : notif.type === 'warning'
            ? 'Warning'
            : 'Success'
      });
    });

    // 2. From auditLogs
    (auditLogs || []).forEach((log, idx) => {
      const outcomeStr = log.outcome || 'Success';
      const outcome: 'Success' | 'Warning' | 'Error' =
        outcomeStr === 'Failed'
          ? 'Error'
          : outcomeStr === 'Warning'
          ? 'Warning'
          : 'Success';

      let mod = 'Sistem';
      const act = (log.action || '').toLowerCase();
      if (act.includes('penilaian') || act.includes('score') || act.includes('hakim') || act.includes('final')) {
        mod = 'Penilaian';
      } else if (act.includes('peserta') || act.includes('kafilah')) {
        mod = 'Peserta';
      } else if (act.includes('babak') || act.includes('stage') || act.includes('qualifier')) {
        mod = 'Babak';
      } else if (act.includes('rubrik') || act.includes('soal') || act.includes('maqra') || act.includes('master')) {
        mod = 'Master Data';
      } else if (act.includes('auth') || act.includes('login') || act.includes('user') || act.includes('superadmin')) {
        mod = 'Autentikasi';
      }

      list.push({
        id: log.id || `audit-${idx}`,
        timestamp: log.timestamp || '-',
        sortOrder: 200000 - idx,
        actorName: log.actor || 'Sistem MTQ',
        actorRole: log.tenantName || currentTenant?.name || 'Operator',
        module: mod,
        action: log.action,
        summary: log.reason ? `${log.summary} (Alasan: ${log.reason})` : log.summary,
        target: log.target,
        outcome
      });
    });

    // 3. From activityLogs (filtered by currentTenant where applicable)
    (activityLogs || [])
      .filter((act) => !act.tenantId || act.tenantId === currentTenant.id)
      .forEach((act, idx) => {
        if (list.some((l) => l.summary === act.description)) return;

        let mod = 'Sistem';
        if (act.type === 'finalized' || act.type === 'annotation' || act.type === 'autosave') {
          mod = 'Penilaian';
        } else if (act.type === 'stage' || act.type === 'qualification') {
          mod = 'Babak';
        } else if (act.type === 'config') {
          mod = 'Master Data';
        }

        list.push({
          id: act.id || `act-${idx}`,
          timestamp: act.timestamp || '-',
          sortOrder: 100000 - idx,
          actorName: act.actorName || 'Admin / Hakim',
          actorRole: currentTenant?.name || 'Panitia',
          module: mod,
          action: act.title,
          summary: act.description,
          target: undefined,
          outcome: 'Success'
        });
      });

    return list.sort((a, b) => b.sortOrder - a.sortOrder);
  }, [auditLogs, activityLogs, notifications, currentTenant]);

  // Filtered logs
  const filteredLogs = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return normalizedLogs.filter((log) => {
      if (filterOutcome !== 'ALL' && log.outcome !== filterOutcome) return false;
      if (filterModule !== 'ALL' && log.module !== filterModule) return false;
      if (!q) return true;
      return (
        log.actorName.toLowerCase().includes(q) ||
        log.actorRole.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        (log.target && log.target.toLowerCase().includes(q)) ||
        log.module.toLowerCase().includes(q)
      );
    });
  }, [normalizedLogs, searchQuery, filterOutcome, filterModule]);

  // Statistics
  const stats = useMemo(() => {
    const total = normalizedLogs.length;
    const errors = normalizedLogs.filter((l) => l.outcome === 'Error').length;
    const warnings = normalizedLogs.filter((l) => l.outcome === 'Warning').length;
    const success = total - errors - warnings;
    return { total, success, errors, warnings };
  }, [normalizedLogs]);

  const totalPages = Math.ceil(filteredLogs.length / pageSize) || 1;
  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, currentPage, pageSize]);

  // Export CSV
  const handleExportCSV = () => {
    if (filteredLogs.length === 0) return;
    const headers = ['Waktu', 'Aktor', 'Unit/Tenant', 'Modul', 'Aksi', 'Ringkasan', 'Target', 'Status'];
    const rows = filteredLogs.map((l) => [
      `"${l.timestamp}"`,
      `"${l.actorName.replace(/"/g, '""')}"`,
      `"${l.actorRole.replace(/"/g, '""')}"`,
      `"${l.module}"`,
      `"${l.action.replace(/"/g, '""')}"`,
      `"${l.summary.replace(/"/g, '""')}"`,
      `"${(l.target || '-').replace(/"/g, '""')}"`,
      `"${l.outcome}"`
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `log_aktivitas_${currentTenant?.name || 'mtq'}_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Log Aktivitas"
        description={`${currentTenant.name} · Rekaman audit operasional, penilaian, perubahan data, dan peristiwa sistem`}
        actions={
          <>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-sm cursor-pointer transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-emerald-700' : ''}`} />
              <span>Segarkan</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-xs font-semibold shadow-sm cursor-pointer transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>
          </>
        }
      />

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Log Aktivitas"
          value={stats.total}
          subtitle="Seluruh rekaman sistem"
          icon={<History />}
          tone="slate"
        />
        <StatCard
          label="Aktivitas Berhasil"
          value={stats.success}
          subtitle="Operasi sukses"
          icon={<CheckCircle2 />}
          tone="emerald"
        />
        <StatCard
          label="Peringatan"
          value={stats.warnings}
          subtitle="Perlu perhatian"
          icon={<AlertTriangle />}
          tone="amber"
        />
        <StatCard
          label="Error / Ditolak"
          value={stats.errors}
          subtitle="Penolakan / kegagalan"
          icon={<XCircle />}
          tone="rose"
        />
      </div>

      {/* Filter Toolbar */}
      <div className="p-3.5 sm:p-4 bg-white rounded-lg border border-slate-200 shadow-sm flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="relative flex-[2] min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari aktor, hakim, admin, aksi, sasaran, atau rincian error..."
            className="w-full h-10 pl-9 pr-3 text-xs bg-white border border-slate-200 hover:border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 text-slate-800 placeholder-slate-400 transition-all"
          />
        </div>

        {/* Status Filter */}
        <select
          value={filterOutcome}
          onChange={(e) => {
            setFilterOutcome(e.target.value);
            setCurrentPage(1);
          }}
          className="flex-1 sm:flex-none min-w-[150px] h-10 px-3 text-xs bg-white border border-slate-200 hover:border-slate-300 rounded-lg font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 cursor-pointer"
        >
          <option value="ALL">Semua Status</option>
          <option value="Success">Hanya Berhasil</option>
          <option value="Warning">Hanya Peringatan</option>
          <option value="Error">Hanya Error / Ditolak</option>
        </select>

        {/* Module Filter */}
        <select
          value={filterModule}
          onChange={(e) => {
            setFilterModule(e.target.value);
            setCurrentPage(1);
          }}
          className="flex-1 sm:flex-none min-w-[160px] h-10 px-3 text-xs bg-white border border-slate-200 hover:border-slate-300 rounded-lg font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 cursor-pointer"
        >
          <option value="ALL">Semua Modul</option>
          <option value="Penilaian">Penilaian</option>
          <option value="Peserta">Peserta & {groupLabel}</option>
          <option value="Babak">Babak & Hasil</option>
          <option value="Master Data">Master Data & Soal</option>
          <option value="Autentikasi">Autentikasi</option>
          <option value="Sistem">Sistem & Platform</option>
        </select>

        {(searchQuery || filterOutcome !== 'ALL' || filterModule !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setFilterOutcome('ALL');
              setFilterModule('ALL');
              setCurrentPage(1);
            }}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 h-10 cursor-pointer transition-colors"
          >
            Reset
          </button>
        )}
      </div>

      {/* Log Table with Clean Wrapping & Sticky Header */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[840px] text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="py-3 px-4 whitespace-nowrap w-36">Waktu</th>
                <th className="py-3 px-4 whitespace-nowrap w-36">Aktor</th>
                <th className="py-3 px-3 whitespace-nowrap w-28">Modul</th>
                <th className="py-3 px-4 w-56">Aksi / Peristiwa</th>
                <th className="py-3 px-4">Rincian Aktivitas</th>
                <th className="py-3 px-3 text-center whitespace-nowrap w-28">Status</th>
                <th className="py-3 px-4 text-right whitespace-nowrap w-24">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    <History className="w-6 h-6 mx-auto mb-1.5 text-slate-300" />
                    <p className="font-medium text-slate-700 text-xs">Tidak ada riwayat aktivitas</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Belum ada log yang sesuai dengan filter pencarian Anda.
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((log) => {
                  const isErr = log.outcome === 'Error';
                  const isWarn = log.outcome === 'Warning';

                  return (
                    <tr
                      key={log.id}
                      className="hover:bg-slate-50/70 transition-colors align-top"
                    >
                      {/* Timestamp */}
                      <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums text-xs text-slate-500">
                        {formatTimestampDisplay(log.timestamp)}
                      </td>

                      {/* Actor */}
                      <td className="py-3 px-4 font-semibold text-slate-900 break-words">
                        {log.actorName}
                      </td>

                      {/* Module */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <Badge variant="neutral">{log.module}</Badge>
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 max-w-[240px] break-words">
                        <p className="font-semibold text-slate-900 leading-snug">{log.action}</p>
                        {log.target && (
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5 break-all">
                            {log.target}
                          </p>
                        )}
                      </td>

                      {/* Summary */}
                      <td className="py-3 px-4 max-w-md text-slate-600 leading-relaxed">
                        <p className="line-clamp-2 break-words" title={log.summary}>
                          {log.summary}
                        </p>
                      </td>

                      {/* Outcome Status */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <Badge
                          variant={isErr ? 'danger' : isWarn ? 'warning' : 'success'}
                          icon={isErr ? <XCircle /> : isWarn ? <AlertTriangle /> : <CheckCircle2 />}
                        >
                          {formatOutcomeLabel(log.outcome)}
                        </Badge>
                      </td>

                      {/* Action Column */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5 text-slate-500" />
                          <span>Detail</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="px-3 py-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 bg-slate-50/50">
            <span>
              Menampilkan {(currentPage - 1) * pageSize + 1} -{' '}
              {Math.min(currentPage * pageSize, filteredLogs.length)} dari {filteredLogs.length} entri
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-medium cursor-pointer"
              >
                Sebelumnya
              </button>
              <span className="px-2 font-medium text-slate-700">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-medium cursor-pointer"
              >
                Selanjutnya
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Lihat Detail Log Aktivitas */}
      {selectedLog && (
        <Modal
          isOpen={Boolean(selectedLog)}
          onClose={() => setSelectedLog(null)}
          title="Detail Log Aktivitas"
          subtitle={<span className="font-mono text-xs">{selectedLog.id}</span>}
          maxWidthClass="max-w-lg"
          footer={
            <button
              type="button"
              onClick={() => setSelectedLog(null)}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              Tutup
            </button>
          }
        >
          <div className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
              <div>
                <span className="text-xs uppercase tracking-wider text-slate-400 font-medium block">
                  Waktu Kejadian
                </span>
                <span className="font-mono text-slate-800 font-medium mt-0.5 block">
                  {formatTimestampDisplay(selectedLog.timestamp)}
                </span>
              </div>
              <div>
                <span className="text-xs uppercase tracking-wider text-slate-400 font-medium block">
                  Status
                </span>
                <div className="mt-1">
                  <Badge
                    variant={
                      selectedLog.outcome === 'Error'
                        ? 'danger'
                        : selectedLog.outcome === 'Warning'
                        ? 'warning'
                        : 'success'
                    }
                    icon={
                      selectedLog.outcome === 'Error' ? (
                        <XCircle />
                      ) : selectedLog.outcome === 'Warning' ? (
                        <AlertTriangle />
                      ) : (
                        <CheckCircle2 />
                      )
                    }
                  >
                    {formatOutcomeLabel(selectedLog.outcome)}
                  </Badge>
                </div>
              </div>
              <div>
                <span className="text-xs uppercase tracking-wider text-slate-400 font-medium block">
                  Aktor / Pengguna
                </span>
                <span className="font-medium text-slate-900 mt-0.5 block">
                  {selectedLog.actorName}
                </span>
              </div>
              <div>
                <span className="text-xs uppercase tracking-wider text-slate-400 font-medium block">
                  Modul Sistem
                </span>
                <span className="font-medium text-slate-800 mt-0.5 block">
                  {selectedLog.module}
                </span>
              </div>
            </div>

            <div>
              <span className="text-xs uppercase tracking-wider text-slate-400 font-medium block mb-1">
                Aksi / Peristiwa
              </span>
              <div className="p-3 rounded-lg border border-slate-200 bg-white font-medium text-slate-900">
                {selectedLog.action}
                {selectedLog.target && (
                  <span className="block text-xs font-mono text-slate-500 mt-1">
                    Sasaran / Target: {selectedLog.target}
                  </span>
                )}
              </div>
            </div>

            <div>
              <span className="text-xs uppercase tracking-wider text-slate-400 font-medium block mb-1">
                Rincian Lengkap Aktivitas
              </span>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                {selectedLog.summary}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

