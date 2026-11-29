import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Lock, Save } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { resolveStageForBranch } from '../../services/stageResolver';
import { compareByLotteryNumber, compareByName } from '../../utils/participantSort';
import {
  findDuplicateLotteryNumbers,
  lotteryNumberError,
  sequentialLotteryNumbers
} from '../../utils/stageLottery';

/**
 * Atur nomor undian babak secara manual (Bank Soal & Maqra → Nomor Undian).
 * Nomor undian melekat pada babak (stage_participations), jadi setiap babak (Penyisihan,
 * Semifinal, Final) punya nomornya sendiri.
 */
export const StageLotteryManualPanel: React.FC<{ branchName: string; stageName: string; searchQuery: string }> = ({
  branchName,
  stageName,
  searchQuery
}) => {
  const { currentTenant, stages, stageParticipations, participants, cabangList, assessments, setStageLotteryNumbers } = useMtq();

  const branch = cabangList.find((c) => c.name === branchName);
  const stage =
    branchName !== 'Semua Cabang' && stageName !== 'Semua Babak'
      ? resolveStageForBranch(stages, {
          tenantId: currentTenant.id,
          stageName,
          branchId: branch?.id,
          branchName
        })
      : undefined;

  const rows = useMemo(() => {
    if (!stage) return [];
    return stageParticipations
      .filter((sp) => sp.tenantId === currentTenant.id && sp.stageId === stage.id)
      .map((sp) => {
        const p = participants.find((item) => item.id === sp.participantId);
        return {
          spId: sp.id,
          participantId: sp.participantId,
          code: p?.participantId || '-',
          name: p?.name || '(peserta tidak ditemukan)',
          kafilahName: p?.kafilahName || '-',
          verification: p?.verificationStatus || 'Diverifikasi',
          lotteryNumber: (sp.lotteryNumber || '').trim()
        };
      })
      .sort((a, b) => compareByLotteryNumber(a, b) || compareByName(a, b));
  }, [stage, stageParticipations, participants, currentTenant.id]);

  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmStarted, setConfirmStarted] = useState(false);

  // Mulai ulang draf saat babak berganti atau data tersimpan berubah
  const rowsKey = rows.map((r) => `${r.spId}:${r.lotteryNumber}`).join('|');
  useEffect(() => {
    setDraft(Object.fromEntries(rows.map((r) => [r.spId, r.lotteryNumber])));
    setConfirmStarted(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowsKey, stage?.id]);

  const entries = rows.map((r) => ({ stageParticipationId: r.spId, lotteryNumber: draft[r.spId] ?? r.lotteryNumber }));
  const duplicates = findDuplicateLotteryNumbers(
    rows.map((r) => ({ id: r.spId, lotteryNumber: r.lotteryNumber })),
    entries
  );
  const changedCount = entries.filter((e, i) => e.lotteryNumber.trim() !== rows[i].lotteryNumber).length;
  const invalidCount = entries.filter((e) => lotteryNumberError(e.lotteryNumber)).length;
  const assessmentsStarted = Boolean(
    stage && assessments.some((a) => a.tenantId === currentTenant.id && (a.stageId === stage.id || (a.stageName === stage.name && rows.some((r) => r.participantId === a.participantId))))
  );
  const locked = Boolean(stage?.isFinalized);

  const q = searchQuery.trim().toLowerCase();
  const visibleRows = q
    ? rows.filter((r) => [r.name, r.code, r.kafilahName, draft[r.spId] || ''].some((v) => v.toLowerCase().includes(q)))
    : rows;

  if (!stage) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-10 text-center text-xs text-slate-500" data-testid="manual-lottery-pick-stage">
        Pilih satu <b>cabang</b> dan satu <b>babak</b> pada penyaring di atas untuk mengatur nomor undian babak tersebut.
      </div>
    );
  }

  const save = async () => {
    if (changedCount === 0 || duplicates.size > 0 || invalidCount > 0) return;
    if (assessmentsStarted && !confirmStarted) {
      setConfirmStarted(true);
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await setStageLotteryNumbers(
        stage.id,
        entries.filter((e, i) => e.lotteryNumber.trim() !== rows[i].lotteryNumber)
      );
      setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
      if (res.success) setConfirmStarted(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden" data-testid="manual-lottery-panel">
      <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900">
            Nomor Undian · Babak {stage.name} · {branchName}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Nomor undian melekat pada babak. Isi atau ubah manual, lalu simpan. Nomor tidak boleh kembar dalam satu babak.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={locked || busy || rows.length === 0}
            onClick={() => {
              const nums = sequentialLotteryNumbers(rows.length);
              setDraft(Object.fromEntries(rows.map((r, i) => [r.spId, nums[i]])));
            }}
            data-testid="manual-lottery-sequential"
            className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            Isi Berurutan
          </button>
          <button
            type="button"
            disabled={locked || busy || rows.length === 0}
            onClick={() => setDraft(Object.fromEntries(rows.map((r) => [r.spId, ''])))}
            className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            Kosongkan Semua
          </button>
          <button
            type="button"
            disabled={locked || busy || changedCount === 0}
            onClick={() => setDraft(Object.fromEntries(rows.map((r) => [r.spId, r.lotteryNumber])))}
            className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg disabled:opacity-50 cursor-pointer"
          >
            Batalkan Perubahan
          </button>
          <button
            type="button"
            disabled={locked || busy || changedCount === 0 || duplicates.size > 0 || invalidCount > 0}
            onClick={() => void save()}
            data-testid="manual-lottery-save"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {busy ? 'Menyimpan…' : confirmStarted ? 'Ya, Simpan Perubahan' : `Simpan${changedCount > 0 ? ` (${changedCount})` : ''}`}
          </button>
        </div>
      </div>

      {locked && (
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5" /> Babak ini sudah disahkan; nomor undian terkunci.
        </div>
      )}
      {!locked && assessmentsStarted && (
        <div
          className={`px-4 py-2.5 border-b text-xs flex items-start gap-2 ${
            confirmStarted ? 'bg-amber-100 border-amber-300 text-amber-900' : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
          data-testid="manual-lottery-started-warning"
        >
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            Penilaian babak ini sudah berjalan. Ubah nomor undian hanya untuk koreksi.
            {confirmStarted && ' Tekan "Ya, Simpan Perubahan" sekali lagi untuk melanjutkan.'}
          </span>
        </div>
      )}
      {duplicates.size > 0 && (
        <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 text-xs text-rose-800" data-testid="manual-lottery-duplicate">
          Nomor kembar: {Array.from(duplicates).join(', ')}. Perbaiki sebelum menyimpan.
        </div>
      )}
      {feedback && (
        <div
          className={`px-4 py-2.5 border-b text-xs ${
            feedback.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
          data-testid="manual-lottery-feedback"
        >
          {feedback.text}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-500">
          Belum ada peserta pada babak ini. Peserta babak lanjutan masuk setelah babak sebelumnya disahkan.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[560px]">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4 w-32 whitespace-nowrap">Nomor Undian</th>
                <th className="py-3 px-4">Peserta</th>
                <th className="py-3 px-4">Grup</th>
                <th className="py-3 px-4 whitespace-nowrap">Sebelumnya</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.map((r) => {
                const value = draft[r.spId] ?? r.lotteryNumber;
                const err = lotteryNumberError(value);
                const isDup = Boolean(value.trim()) && duplicates.has(value.trim().toLowerCase());
                const changed = value.trim() !== r.lotteryNumber;
                return (
                  <tr key={r.spId} className={changed ? 'bg-amber-50/50' : ''}>
                    <td className="py-2 px-4">
                      <input
                        type="text"
                        value={value}
                        disabled={locked || busy}
                        maxLength={10}
                        onChange={(e) => setDraft((d) => ({ ...d, [r.spId]: e.target.value }))}
                        aria-label={`Nomor undian ${r.name}`}
                        placeholder="—"
                        className={`w-24 px-2 py-1.5 font-mono font-bold text-sm border rounded-lg outline-none focus:ring-1 ${
                          err || isDup ? 'border-rose-400 bg-rose-50 focus:ring-rose-500' : 'border-slate-200 focus:ring-emerald-700'
                        }`}
                      />
                      {err && <span className="block text-[11px] text-rose-700 mt-0.5">{err}</span>}
                    </td>
                    <td className="py-2 px-4">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <span className="block font-mono text-slate-500">{r.code}</span>
                    </td>
                    <td className="py-2 px-4 text-slate-700">{r.kafilahName}</td>
                    <td className="py-2 px-4 font-mono text-slate-500">{r.lotteryNumber ? `#${r.lotteryNumber}` : 'Belum diundi'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default StageLotteryManualPanel;
