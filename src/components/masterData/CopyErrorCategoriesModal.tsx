import React, { useEffect, useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { Modal } from '../ui/Modal';
import { planErrorCategoryCopy, sanitizeCodeSuffix } from '../../utils/errorCategoryCopy';

/**
 * Salin kategori kesalahan dari rubrik lain, agar tidak perlu membuat ulang kategori untuk setiap cabang.
 */
export const CopyErrorCategoriesModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}> = ({ isOpen, onClose, onDone }) => {
  // Data dari konteks sudah milik penyelenggara aktif (sama seperti daftar di Master Data)
  const { rubricVersions: rubrics, errorCategories: categories, addErrorCategory } = useMtq();

  const countFor = (rubricId: string) => {
    const r = rubrics.find((x) => x.id === rubricId);
    if (!r) return 0;
    const ids = new Set(r.fields.map((f) => f.id));
    return categories.filter((c) => c.fieldId && ids.has(c.fieldId)).length;
  };

  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [suffix, setSuffix] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const firstWithCats = rubrics.find((r) => countFor(r.id) > 0);
    setSourceId(firstWithCats?.id || rubrics[0]?.id || '');
    setTargetId('');
    setSuffix('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const source = rubrics.find((r) => r.id === sourceId);
  const target = rubrics.find((r) => r.id === targetId);

  useEffect(() => {
    if (target) setSuffix(sanitizeCodeSuffix(target.branchCode || target.code || ''));
  }, [target?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const plan = useMemo(
    () =>
      source && target && source.id !== target.id
        ? planErrorCategoryCopy({ categories, sourceRubric: source, targetRubric: target, codeSuffix: suffix })
        : [],
    [categories, source, target, suffix]
  );

  useEffect(() => {
    setSelected(new Set(plan.filter((p) => p.status === 'copy').map((p) => p.source.id)));
  }, [plan.map((p) => `${p.source.id}:${p.status}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyable = plan.filter((p) => p.status === 'copy');
  const chosen = copyable.filter((p) => selected.has(p.source.id));

  const runCopy = () => {
    if (!target || chosen.length === 0) return;
    setBusy(true);
    try {
      chosen.forEach((item, i) => {
        addErrorCategory({
          code: item.newCode,
          name: item.source.name,
          scope: item.source.scope,
          fieldId: item.targetFieldId,
          defaultDeduction: item.source.defaultDeduction,
          maxDeduction: item.source.maxDeduction,
          methodType: item.source.methodType,
          status: item.source.status,
          order: categories.length + i + 1
        });
      });
      onDone(`${chosen.length} kategori kesalahan disalin ke rubrik "${target.name}".`);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = (s: string) =>
    s === 'exists' ? 'Sudah ada di rubrik tujuan' : s === 'no_field' ? 'Bidang tidak ada di rubrik tujuan' : '';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      isBusy={busy}
      title="Salin Kategori Kesalahan dari Rubrik Lain"
      subtitle="Kategori dicocokkan ke bidang dengan nama yang sama di rubrik tujuan. Salinan mendapat kode baru karena kode kategori harus unik."
      icon={<Copy className="w-5 h-5" />}
      maxWidthClass="max-w-3xl"
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            {target ? `${chosen.length} dari ${copyable.length} kategori dipilih` : 'Pilih rubrik tujuan'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer">
              Batal
            </button>
            <button
              type="button"
              disabled={busy || chosen.length === 0}
              onClick={runCopy}
              data-testid="copy-categories-submit"
              className="px-4 py-2 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 rounded-lg cursor-pointer"
            >
              Salin {chosen.length} Kategori
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="font-bold text-slate-600 block mb-1">Rubrik sumber</span>
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              data-testid="copy-categories-source"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {rubrics.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.branchName} ({countFor(r.id)} kategori)
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="font-bold text-slate-600 block mb-1">Rubrik tujuan</span>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              data-testid="copy-categories-target"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">— Pilih rubrik tujuan —</option>
              {rubrics
                .filter((r) => r.id !== sourceId)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.branchName}
                  </option>
                ))}
            </select>
          </label>
          <label className="block">
            <span className="font-bold text-slate-600 block mb-1">Akhiran kode baru</span>
            <input
              type="text"
              value={suffix}
              onChange={(e) => setSuffix(sanitizeCodeSuffix(e.target.value))}
              placeholder="mis. IBT"
              data-testid="copy-categories-suffix"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase"
            />
          </label>
        </div>

        {!target ? (
          <p className="text-slate-500">Pilih rubrik tujuan untuk melihat pratinjau kategori yang akan disalin.</p>
        ) : plan.length === 0 ? (
          <p className="text-slate-500">Rubrik sumber belum punya kategori kesalahan yang terhubung ke bidangnya.</p>
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="py-2 px-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua"
                        checked={copyable.length > 0 && chosen.length === copyable.length}
                        onChange={(e) =>
                          setSelected(e.target.checked ? new Set(copyable.map((p) => p.source.id)) : new Set())
                        }
                      />
                    </th>
                    <th className="py-2 px-3">Kategori</th>
                    <th className="py-2 px-3">Bidang</th>
                    <th className="py-2 px-3 text-right">Potongan</th>
                    <th className="py-2 px-3">Kode Baru</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plan.map((item) => (
                    <tr key={item.source.id} className={item.status !== 'copy' ? 'text-slate-400' : ''}>
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          disabled={item.status !== 'copy'}
                          checked={selected.has(item.source.id)}
                          aria-label={`Salin ${item.source.name}`}
                          onChange={(e) =>
                            setSelected((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(item.source.id);
                              else next.delete(item.source.id);
                              return next;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-semibold text-slate-800">{item.source.name}</span>
                        <span className="block font-mono text-slate-500">{item.source.code}</span>
                      </td>
                      <td className="py-2 px-3">
                        {item.sourceFieldName}
                        {item.targetFieldName && item.targetFieldName !== item.sourceFieldName && ` → ${item.targetFieldName}`}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        -{Number(item.source.defaultDeduction).toFixed(2)}
                        {item.source.maxDeduction ? <span className="block text-slate-500">maks. {item.source.maxDeduction}</span> : null}
                      </td>
                      <td className="py-2 px-3">
                        {item.status === 'copy' ? (
                          <span className="font-mono font-bold text-emerald-800">{item.newCode}</span>
                        ) : (
                          <span className="text-amber-700">{statusLabel(item.status)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default CopyErrorCategoriesModal;
