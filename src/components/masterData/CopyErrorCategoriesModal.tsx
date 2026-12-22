import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Info } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { Modal } from '../ui/Modal';
import { planErrorCategoryCopy, sanitizeCodeSuffix } from '../../utils/errorCategoryCopy';
import { ui } from '../ui/formStyles';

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

  const runCopy = async () => {
    if (!target || chosen.length === 0) return;
    setBusy(true);
    try {
      const failures: string[] = [];
      for (const [i, item] of chosen.entries()) {
        const res = await addErrorCategory({
          code: item.newCode,
          name: item.source.name.trim(),
          scope: item.source.scope,
          fieldId: item.targetFieldId,
          defaultDeduction: item.source.defaultDeduction,
          maxDeduction: item.source.maxDeduction,
          methodType: item.source.methodType,
          status: item.source.status,
          order: categories.length + i + 1
        });
        if (!res.success) failures.push(`${item.source.name}: ${res.message}`);
      }
      const saved = chosen.length - failures.length;
      onDone(
        failures.length === 0
          ? `${saved} kategori kesalahan disalin ke rubrik "${target.name}".`
          : `${saved} kategori disalin, ${failures.length} gagal: ${failures.join('; ')}`
      );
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
      subtitle="Kategori dicocokkan ke bidang bernama sama di rubrik tujuan."
      icon={
        <div className="w-10 h-10 rounded-md bg-emerald-50 text-emerald-800 flex items-center justify-center">
          <Copy className="w-5 h-5" />
        </div>
      }
      size="md"
      footerStart={
        <span>
          {target ? `${chosen.length} dari ${copyable.length} kategori dipilih` : 'Pilih rubrik tujuan dulu.'}
        </span>
      }
      footer={
        <>
          <button type="button" onClick={onClose} className={ui.btnSecondary}>
            Batal
          </button>
          <button
            type="button"
            disabled={busy || chosen.length === 0}
            onClick={runCopy}
            data-testid="copy-categories-submit"
            className={ui.btnPrimary}
          >
            <Copy className="w-4 h-4" />
            {chosen.length > 0 ? `Salin ${chosen.length} Kategori` : 'Salin Kategori'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block">
            <span className={ui.label}>
              Rubrik sumber <span className={ui.required}>*</span>
            </span>
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              data-testid="copy-categories-source"
              className={ui.input}
            >
              {rubrics.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.branchName} ({countFor(r.id)} kategori)
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={ui.label}>
              Rubrik tujuan <span className={ui.required}>*</span>
            </span>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              data-testid="copy-categories-target"
              className={ui.input}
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
            <span className={ui.label}>Akhiran kode baru</span>
            <input
              type="text"
              value={suffix}
              onChange={(e) => setSuffix(sanitizeCodeSuffix(e.target.value))}
              placeholder="Mis. IBT"
              data-testid="copy-categories-suffix"
              className={`${ui.input} font-mono uppercase placeholder:normal-case placeholder:font-sans`}
            />
            <span className="block text-xs text-slate-500 mt-1">Kode kategori harus unik.</span>
          </label>
        </div>

        {!target ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-600">
            <Info className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" />
            <span>Pilih rubrik tujuan untuk melihat kategori yang akan disalin.</span>
          </div>
        ) : plan.length === 0 ? (
          <p className="text-[13px] text-slate-500">Rubrik sumber belum punya kategori kesalahan yang terhubung ke bidangnya.</p>
        ) : (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className={ui.thead}>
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
                    <th className="py-2 px-3">Kode baru</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plan.map((item) => (
                    <tr key={item.source.id} className={item.status !== 'copy' ? 'text-slate-500' : ''}>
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
                      <td className="py-2 px-3 text-right">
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
