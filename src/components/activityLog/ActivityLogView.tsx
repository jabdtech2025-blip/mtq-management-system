import React, { useState, useMemo } from 'react';
import { TableScroll } from '../ui/TableScroll';
import { groupLabelOf } from '../../utils/groupLabel';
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
import { ReviewNotes } from './ReviewNotes';
import { ui } from '../ui/formStyles';
import { auditActionLabel } from '../../utils/auditLabels';
import { StatusPill } from '../ui/StatusPill';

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

  const groupLabel = groupLabelOf(currentTenant);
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
    const headers = ['Waktu', 'Aktor', 'Penyelenggara', 'Modul', 'Aksi', 'Ringkasan', 'Target', 'Status'];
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
        description="Catatan penilaian, perubahan data, dan peristiwa sistem."
        actions={
          <>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className={ui.btnSecondary}
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={filteredLogs.length === 0}
              className={ui.btnPrimary}
            >
              <Download className="w-4 h-4" />
              <span>Ekspor CSV</span>
            </button>
          </>
        }
      />

      <ReviewNotes />

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total catatan" value={stats.total} />
        <StatCard label="Berhasil" value={stats.success} />
        <StatCard label="Peringatan" value={stats.warnings} tone={stats.warnings > 0 ? 'amber' : undefined} />
        <StatCard label="Gagal / ditolak" value={stats.errors} tone={stats.errors > 0 ? 'rose' : undefined} />
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Search */}
        <div className="relative flex-[2] min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Cari pengguna, aksi, atau rincian"
            placeholder="Cari pengguna, aksi, atau rincian"
            className={`${ui.input} pl-9 pr-3`}
          />
        </div>

        {/* Status Filter */}
        <select aria-label="Filter status"
          value={filterOutcome}
          onChange={(e) => {
            setFilterOutcome(e.target.value);
            setCurrentPage(1);
          }}
          className={`${ui.control} flex-1 sm:flex-none min-w-[150px] cursor-pointer`}
        >
          <option value="ALL">Semua Status</option>
          <option value="Success">Berhasil</option>
          <option value="Warning">Peringatan</option>
          <option value="Error">Gagal / ditolak</option>
        </select>

        {/* Module Filter */}
        <select aria-label="Filter modul"
          value={filterModule}
          onChange={(e) => {
            setFilterModule(e.target.value);
            setCurrentPage(1);
          }}
          className={`${ui.control} flex-1 sm:flex-none min-w-[160px] cursor-pointer`}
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
            className="text-[13px] font-semibold text-slate-500 hover:text-slate-800 px-2.5 h-10 cursor-pointer transition-colors"
          >
            Reset
          </button>
        )}
      </div>

      {/* Log Table with Clean Wrapping & Sticky Header */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        {/* Ponsel: kartu per catatan */}
        <div className="md:hidden divide-y divide-slate-100" data-testid="log-mobile-cards">
          {paginatedLogs.length === 0 ? (
            <p className="py-10 text-center text-slate-500 text-[13px]">Belum ada catatan yang cocok.</p>
          ) : (
            paginatedLogs.map((log) => {
              const isErr = log.outcome === 'Error';
              const isWarn = log.outcome === 'Warning';
              const t = formatTimestampDisplay(log.timestamp);
              return (
                <button
                  type="button"
                  key={`m-${log.id}`}
                  onClick={() => setSelectedLog(log)}
                  className="w-full text-left p-4 space-y-1.5 hover:bg-slate-50 cursor-pointer"
                  aria-label={`Lihat detail: ${auditActionLabel(log.action)}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-semibold text-sm text-slate-900 leading-snug">{auditActionLabel(log.action)}</p>
                    <Badge variant={isErr ? 'danger' : isWarn ? 'warning' : 'success'}>{formatOutcomeLabel(log.outcome)}</Badge>
                  </div>
                  <p className="text-xs text-slate-500">
                    {[t && t !== '-' ? t : '', log.actorName].filter(Boolean).join(' · ')}
                  </p>
                  {log.summary && <p className="text-[13px] text-slate-600 line-clamp-2 break-words">{log.summary}</p>}
                </button>
              );
            })
          )}
        </div>
        <TableScroll className="hidden md:block">
          <table className="w-full min-w-[840px] text-left border-collapse text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap w-32">Waktu</th>
                <th className="py-2.5 px-4 w-44">Pengguna</th>
                <th className="py-2.5 px-4 w-56">Aksi</th>
                <th className="py-2.5 px-4">Rincian</th>
                <th className="py-2.5 px-4 whitespace-nowrap w-28">Status</th>
                <th className="relative py-2.5 px-4 w-14"><span className="sr-only">Detail</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Belum ada catatan yang cocok.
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
                      <td className="py-3 px-4 whitespace-nowrap tabular-nums text-xs text-slate-500">
                        {(() => {
                          const t = formatTimestampDisplay(log.timestamp);
                          return t && t !== '-' ? t : <span className="text-slate-300">—</span>;
                        })()}
                      </td>

                      {/* Actor */}
                      <td className="py-3 px-4 font-semibold text-slate-900 break-words">
                        {log.actorName}
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 max-w-[260px] break-words">
                        <p className="font-semibold text-slate-900 leading-snug">{auditActionLabel(log.action)}</p>
                        <p className="text-xs text-slate-500 mt-0.5 break-words">
                          {[log.module, log.target].filter(Boolean).join(' · ')}
                        </p>
                      </td>

                      {/* Summary */}
                      <td className="py-3 px-4 max-w-md text-slate-600 leading-relaxed">
                        <p className="line-clamp-2 break-words" title={log.summary}>
                          {log.summary}
                        </p>
                      </td>

                      {/* Outcome Status */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Badge variant={isErr ? 'danger' : isWarn ? 'warning' : 'success'}>
                          {formatOutcomeLabel(log.outcome)}
                        </Badge>
                      </td>

                      {/* Action Column */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className={ui.iconBtn}
                          title="Lihat detail"
                          aria-label="Lihat detail catatan"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TableScroll>

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="px-3 py-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 bg-slate-50/50">
            <span>
              Menampilkan {(currentPage - 1) * pageSize + 1}–
              {Math.min(currentPage * pageSize, filteredLogs.length)} dari {filteredLogs.length} entri
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className={ui.btnSmall}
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
                className={ui.btnSmall}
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
          title="Detail Aktivitas"
          subtitle={<span className="font-mono">{selectedLog.id}</span>}
          size="sm"
          footer={
            <button type="button" onClick={() => setSelectedLog(null)} className={ui.btnSecondary}>
              Tutup
            </button>
          }
        >
          {(() => {
            const t = formatTimestampDisplay(selectedLog.timestamp);
            const rows: [string, React.ReactNode][] = [
              ['Waktu', t && t !== '-' ? t : null],
              [
                'Status',
                <StatusPill
                  key="status"
                  tone={selectedLog.outcome === 'Error' ? 'red' : selectedLog.outcome === 'Warning' ? 'amber' : 'green'}
                >
                  {formatOutcomeLabel(selectedLog.outcome)}
                </StatusPill>
              ],
              ['Pengguna', selectedLog.actorName],
              ['Modul', selectedLog.module],
              ['Aksi', auditActionLabel(selectedLog.action)],
              ['Sasaran', selectedLog.target],
              ['Rincian', selectedLog.summary]
            ];
            return (
              <dl className="divide-y divide-slate-100 text-[13px]">
                {rows.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[96px_1fr] gap-3 py-2.5">
                    <dt className="text-slate-500">{k}</dt>
                    <dd className="text-slate-900 min-w-0 break-words whitespace-pre-wrap">
                      {v || <span className="text-slate-300">—</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            );
          })()}
        </Modal>
      )}
    </div>
  );
};

