import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Circle } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { requestMasterDataTab, MasterDataTabId } from '../../utils/masterDataTab';

/**
 * Kartu "Persiapan Acara" di Dashboard (admin). Menunjukkan 6 langkah persiapan dan tautan ke halamannya.
 * Status dihitung dari data acara. Kartu hilang sendiri setelah semua selesai, atau setelah penilaian dimulai.
 */

type ViewId = 'master_data' | 'kafilah' | 'user_management' | 'bank_soal';
interface Step {
  key: string;
  title: string;
  link: string;
  view: ViewId;
  tab?: MasterDataTabId;
  done: boolean;
}

const readinessKey = (tenantId: string) => `mtq_readiness_checked_v1:${tenantId}`;

export const PreparationChecklist: React.FC = () => {
  const {
    currentUser,
    currentTenant,
    cabangList,
    competitionRules,
    stages,
    participants,
    judgeAssignments,
    stageParticipations,
    assessments,
    setCurrentView
  } = useMtq();

  const [readinessChecked, setReadinessChecked] = useState<boolean>(() => {
    try {
      return localStorage.getItem(readinessKey(currentTenant.id)) === 'true';
    } catch {
      return false;
    }
  });

  const steps: Step[] = useMemo(
    () => [
      {
        key: 'cabang',
        title: 'Cabang, rubrik & aturan cabang',
        link: 'Master Data & Rubrik',
        view: 'master_data',
        tab: 'aturan_cabang',
        done: cabangList.length > 0 && competitionRules.some((r) => r.status !== 'Arsip')
      },
      { key: 'babak', title: 'Babak & kuota lolos', link: 'Atur Babak', view: 'master_data', tab: 'babak', done: stages.length > 0 },
      { key: 'peserta', title: 'Kafilah & peserta', link: 'Kafilah & Peserta', view: 'kafilah', done: participants.length > 0 },
      {
        key: 'hakim',
        title: 'Akun hakim & penugasan',
        link: 'Penugasan Hakim',
        view: 'master_data',
        tab: 'hakim',
        done: judgeAssignments.length > 0
      },
      {
        key: 'maqra',
        title: 'Maqra & nomor tampil',
        link: 'Bank Soal & Maqra',
        view: 'bank_soal',
        done: stageParticipations.some((sp) => Boolean(sp.questionId) || (sp.assignedQuestions?.length ?? 0) > 0)
      },
      { key: 'siap', title: 'Periksa kesiapan lomba', link: 'Siap lomba?', view: 'master_data', done: readinessChecked }
    ],
    [cabangList, competitionRules, stages, participants, judgeAssignments, stageParticipations, readinessChecked]
  );

  const doneCount = steps.filter((s) => s.done).length;
  if (currentUser.role !== 'admin' || assessments.length > 0 || doneCount === steps.length) return null;

  const go = (step: Step) => {
    if (step.key === 'siap') {
      try {
        localStorage.setItem(readinessKey(currentTenant.id), 'true');
      } catch {
        /* abaikan */
      }
      setReadinessChecked(true);
    }
    if (step.tab) requestMasterDataTab(step.tab);
    setCurrentView(step.view);
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white px-5 py-4" data-testid="preparation-checklist" aria-labelledby="persiapan-acara">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="persiapan-acara" className="m-0 text-base font-bold text-slate-900">
            Persiapan Acara
          </h2>
          <p className="m-0 mt-0.5 text-[13px] text-slate-500">
            {doneCount} dari {steps.length} langkah selesai · daftar ini hilang sendiri setelah semua selesai
          </p>
        </div>
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-slate-100 sm:w-[220px]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={doneCount}
          aria-label="Kemajuan persiapan acara"
        >
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
      </div>
      <ol className="m-0 mt-4 grid list-none grid-cols-1 gap-2.5 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((step, i) => (
          <li
            key={step.key}
            className={`flex items-center justify-between gap-2.5 rounded-lg border border-slate-200 px-3.5 py-2.5 ${step.done ? 'bg-slate-50' : 'bg-white'}`}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              {step.done ? (
                <Check className="h-4 w-4 shrink-0 text-emerald-500" aria-label="Selesai" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-slate-400" aria-label="Belum" />
              )}
              <span className={`text-[13px] font-semibold ${step.done ? 'text-slate-500 line-through decoration-slate-300' : 'text-slate-900'}`}>
                {i + 1}. {step.title}
              </span>
            </span>
            {!step.done && (
              <button
                type="button"
                onClick={() => go(step)}
                className="inline-flex min-h-8 shrink-0 items-center gap-1 whitespace-nowrap text-xs font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
              >
                {step.link} <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
};
