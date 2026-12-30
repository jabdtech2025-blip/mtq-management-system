import React, { useEffect, useMemo, useState } from 'react';
import { useMtq } from '../../context/MtqContext';
import { Info } from 'lucide-react';
import { AuditLogItem } from '../../types/mtq';

/** Catatan yang tidak biasa di Log Aktivitas, disampaikan dengan bahasa yang tenang. */
export interface ReviewNote {
  key: string;
  text: string;
  detail?: string;
  when: string;
}

const MAQRA_ACTIONS = new Set(['MAQRA_CHANGED', 'MAQRA_REMOVED', 'QUESTION_RANGE_CORRECTED']);

export function buildReviewNotes(logs: AuditLogItem[]): ReviewNote[] {
  const notes: ReviewNote[] = [];
  const byTarget = new Map<string, AuditLogItem[]>();
  const reopenByTarget = new Map<string, AuditLogItem[]>();
  logs.forEach((l) => {
    const meta = l.metadata || {};
    if (MAQRA_ACTIONS.has(l.action)) {
      byTarget.set(l.target, [...(byTarget.get(l.target) || []), l]);
      if (meta.after_scoring) {
        notes.push({
          key: `scored-${l.id}`,
          text: `Maqra ${l.target} diubah setelah dinilai`,
          detail: [l.actor, l.reason ? `Alasan: ${l.reason}` : null].filter(Boolean).join(' · '),
          when: l.timestamp
        });
      } else if (meta.method === 'undian') {
        notes.push({
          key: `draw-${l.id}`,
          text: `Maqra hasil undian untuk ${l.target} diganti`,
          detail: [l.actor, l.reason ? `Alasan: ${l.reason}` : null].filter(Boolean).join(' · '),
          when: l.timestamp
        });
      }
    }
    if (l.action === 'ASSESSMENT_REOPENED') reopenByTarget.set(l.target, [...(reopenByTarget.get(l.target) || []), l]);
    if (l.action === 'STAGE_RESULT_REVISED') {
      notes.push({ key: `rev-${l.id}`, text: `Hasil ${l.target} direvisi setelah disahkan`, detail: [l.actor, l.reason ? `Alasan: ${l.reason}` : null].filter(Boolean).join(' · '), when: l.timestamp });
    }
  });
  byTarget.forEach((list, target) => {
    if (list.length >= 2) notes.push({ key: `multi-${target}`, text: `Maqra ${target} sudah diubah ${list.length} kali`, when: list[0].timestamp });
  });
  reopenByTarget.forEach((list, target) => {
    if (list.length >= 2) notes.push({ key: `reopen-${target}`, text: `Lembar ${target} dibuka kuncinya ${list.length} kali`, when: list[0].timestamp });
  });
  return notes;
}

const SEEN_EVENT = 'mtq-review-notes-seen';
const seenKey = (userId: string, tenantId: string) => `mtq_review_notes_seen_v1:${tenantId}:${userId}`;
const readSeen = (key: string): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
  } catch {
    return new Set();
  }
};

/** Catatan untuk ditinjau milik penyelenggara aktif, beserta tanda "sudah dicek" per admin di perangkat ini. */
export function useReviewNotes() {
  const { auditLogs, currentTenant, currentUser } = useMtq();
  const key = seenKey(currentUser?.id || 'anon', currentTenant?.id || 'none');
  const logs = useMemo(
    () => (auditLogs || []).filter((l) => !l.tenantId || l.tenantId === currentTenant?.id),
    [auditLogs, currentTenant?.id]
  );
  const notes = useMemo(() => buildReviewNotes(logs), [logs]);
  const [seen, setSeen] = useState<Set<string>>(() => readSeen(key));
  useEffect(() => {
    setSeen(readSeen(key));
    const sync = () => setSeen(readSeen(key));
    window.addEventListener(SEEN_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SEEN_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [key]);
  const open = notes.filter((n) => !seen.has(n.key));
  const markSeen = (noteKey: string) => {
    const next = readSeen(key);
    next.add(noteKey);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      // abaikan
    }
    setSeen(next);
    window.dispatchEvent(new Event(SEEN_EVENT));
  };
  return { open, markSeen };
}

export const ReviewNotes: React.FC = () => {
  const { open, markSeen } = useReviewNotes();
  if (open.length === 0) return null;
  return (
    <section className="rounded-lg border border-sky-200 bg-sky-50/60 p-4" data-testid="review-notes">
      <div className="flex items-start gap-2.5">
        <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900">Catatan untuk ditinjau ({open.length})</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Kegiatan berikut jarang terjadi saat lomba. Biasanya ada alasan yang wajar; tidak ada salahnya dicek bersama panitia.
          </p>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-sky-100 rounded-md border border-sky-100 bg-white">
        {open.map((n) => (
          <li key={n.key} className="flex flex-col sm:flex-row sm:items-center gap-2 px-3 py-2.5">
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold text-slate-900">{n.text}</p>
              <p className="text-xs text-slate-500">
                {n.when}
                {n.detail ? ` · ${n.detail}` : ''}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => markSeen(n.key)} data-testid="review-note-seen" className="text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md px-2.5 py-1">
                Sudah dicek
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
