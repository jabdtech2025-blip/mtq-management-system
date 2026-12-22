import {
  ErrorCategory,
  RubricVersion,
  RubricField,
  RubricCriterion,
  DeductionRule,
  JudgeAssessment,
  AssignedMaqraItem,
  Question,
  Participant
} from '../types/mtq';
import { OFFICIAL_SENI_BACA_RUBRIC } from './competitionRules';

export interface ScoreCalculationResult {
  deductions: Record<string, number>;          // { [categoryId]: deductionPoints }
  fieldDeductions: Record<string, number>;     // { "Tajwid": 1.5, "Lagu": 0.5, ... }
  fieldScores: Record<string, number>;         // { "Tajwid": 28.5, "Lagu": 24.5, ... }
  totalDeductions: number;
  finalScore: number;
  startingScore: number;
  rubricVersionId: string;
  validationErrors: string[];
}

export function getActiveRubricFields(rubric: RubricVersion): RubricField[] {
  return (rubric.fields || []).filter(
    (f) => f.status !== 'Nonaktif' && f.status !== 'Arsip'
  );
}

/**
 * Resolusi pemetaan kategori error ke bidang rubrik aktif secara relasional.
 * Prioritas:
 * 1. Relasi eksplisit ID bidang (category.fieldId === rubricField.id)
 * 2. Relasi eksplisit ID kriteria (category.criterionId === criterion.id)
 * 3. Pencocokan kode bidang (category.code === rubricField.code atau field code termaktub)
 * 4. Pencocokan nama bidang persis
 *
 * HAPUS FALLBACK KE TAJWID: Kategori yang tidak terpetakan mengembalikan null
 * dan menghasilkan validation error agar administrator segera memperbaikinya di UI.
 */
export function resolveCategoryField(category: ErrorCategory, rubric: RubricVersion): string | null {
  const activeFields = getActiveRubricFields(rubric);

  // 1. Relasi ID eksplisit ke bidang aktif
  if (category.fieldId) {
    const matchedField = activeFields.find((f) => f.id === category.fieldId);
    if (matchedField) return matchedField.name;
    // Jika fieldId mengarah ke bidang yang sudah Nonaktif/Arsip, tolak!
    const inactiveField = (rubric.fields || []).find((f) => f.id === category.fieldId);
    if (inactiveField) return null;
  }

  // 2. Relasi eksplisit ke kriteria di dalam bidang aktif
  if (category.criterionId) {
    for (const f of activeFields) {
      if (f.criteria?.some((cr) => cr.id === category.criterionId)) {
        return f.name;
      }
    }
  }

  // 3. Pencocokan kode bidang aktif
  const catCode = (category.code || '').trim().toLowerCase();
  if (catCode) {
    const matchedByCode = activeFields.find(
      (f) => f.code.trim().toLowerCase() === catCode || f.id.toLowerCase().includes(catCode)
    );
    if (matchedByCode) return matchedByCode.name;

    // Cek kode kriteria pada bidang aktif
    for (const f of activeFields) {
      if (f.criteria?.some((cr) => (cr.code || '').trim().toLowerCase() === catCode)) {
        return f.name;
      }
    }
  }

  // 4. Pencocokan nama bidang persis pada bidang aktif
  const catName = (category.name || '').trim().toLowerCase();
  const matchedByName = activeFields.find(
    (f) => f.name.trim().toLowerCase() === catName
  );
  if (matchedByName) return matchedByName.name;

  // 5. Kompatibilitas cerdas untuk rubrik standar Seni Baca bila fieldId belum diset
  if (rubric.code === 'RUBRIC-SENI-BACA-2025' || rubric.id === 'rubric-seni-baca-2025') {
    const scope = (category.scope || '').toLowerCase();
    if (catName.includes('tajwid') || catName.includes('makharij') || catName.includes('idgham') || scope.includes('tajwid') || catCode === 'mkh' || catCode === 'idg' || catCode === 'tjw') {
      const f = activeFields.find((rf) => rf.name === 'Tajwid');
      if (f) return f.name;
    }
    if (catName.includes('fasahah') || catName.includes('waqf') || catName.includes('ibtida') || scope.includes('fasahah') || catCode === 'fsh') {
      const f = activeFields.find((rf) => rf.name === 'Fashahah');
      if (f) return f.name;
    }
    if (catName.includes('lagu') || catName.includes('irama') || catName.includes('maqam') || scope.includes('lagu') || catCode === 'lag') {
      const f = activeFields.find((rf) => rf.name === 'Lagu');
      if (f) return f.name;
    }
    if (catName.includes('suara') || catName.includes('vokal') || scope.includes('suara') || catCode === 'sua') {
      const f = activeFields.find((rf) => rf.name === 'Suara');
      if (f) return f.name;
    }
  }

  // JANGAN PERNAH FALLBACK KE TAJWID! Return null jika tidak dapat dipetakan secara sah.
  return null;
}

/**
 * MESIN PENGHITUNG NILAI RESMI TERPUSAT (Scoring Engine)
 *
 * Satu-satunya sumber perhitungan nilai di seluruh aplikasi.
 * Menjamin:
 * 1. Filter kategori aktif & bidang rubrik aktif (non-aktif/arsip diabaikan).
 * 2. Pemetaan relasional ke bidang dan kriteria rubrik yang aktif (tanpa fallback sembarangan).
 * 3. Penegakan DeductionRule, RubricCriterion.maxDeduction, dan RubricField.maxDeduction.
 * 4. Penolakan eksplisit metode "Pengurangan berbobot" jika belum didefinisikan rumusnya.
 * 5. Nilai dipisahkan per bidang rubrik dinamis (minScore <= score <= maxScore).
 * 6. Pembulatan standar 2 tempat desimal untuk akurasi MTQ.
 */
export function calculateAssessmentScore(
  errorCounts: Record<string, number>,
  errorCategories: ErrorCategory[],
  rubric: RubricVersion = OFFICIAL_SENI_BACA_RUBRIC,
  customStartingScore?: number
): ScoreCalculationResult {
  const validationErrors: string[] = [];
  const deductions: Record<string, number> = {};
  const fieldDeductions: Record<string, number> = {};
  const fieldScores: Record<string, number> = {};
  const criterionDeductions: Record<string, number> = {};

  if (!rubric || !Array.isArray(rubric.fields) || rubric.fields.length === 0) {
    return {
      deductions: {},
      fieldDeductions: {},
      fieldScores: {},
      totalDeductions: 0,
      finalScore: 0,
      startingScore: customStartingScore ?? 0,
      rubricVersionId: rubric?.id || '',
      validationErrors: ['Konfigurasi rubrik penilaian kosong atau tidak memiliki bidang penilaian.']
    };
  }

  const activeFields = getActiveRubricFields(rubric);
  if (activeFields.length === 0) {
    return {
      deductions: {},
      fieldDeductions: {},
      fieldScores: {},
      totalDeductions: 0,
      finalScore: 0,
      startingScore: customStartingScore ?? rubric.startingScore,
      rubricVersionId: rubric.id,
      validationErrors: [`Rubrik "${rubric.name}" tidak memiliki bidang penilaian yang berstatus Aktif.`]
    };
  }

  // Validasi struktur bidang dan relasi kriteria ke bidang
  activeFields.forEach((field) => {
    fieldDeductions[field.name] = 0;
    fieldScores[field.name] = field.maxScore;

    if (typeof field.maxScore !== 'number' || isNaN(field.maxScore) || field.maxScore <= 0) {
      validationErrors.push(`Batas skor maksimum bidang "${field.name}" tidak valid (${field.maxScore}).`);
    }
    if (typeof field.minScore !== 'number' || isNaN(field.minScore) || field.minScore < 0 || field.minScore > field.maxScore) {
      validationErrors.push(`Batas skor minimum bidang "${field.name}" tidak valid (${field.minScore}).`);
    }

    if (field.criteria && field.criteria.length > 0) {
      field.criteria.forEach((cr) => {
        if (cr.fieldId && cr.fieldId !== field.id) {
          validationErrors.push(
            `Kriteria "${cr.name}" (${cr.code}) memiliki relasi fieldId "${cr.fieldId}" yang tidak sesuai dengan bidang "${field.name}" (${field.id}).`
          );
        }
        cr.deductionRules?.forEach((dr) => {
          if (dr.criterionId && dr.criterionId !== cr.id) {
            validationErrors.push(
              `Aturan potongan "${dr.name}" memiliki criterionId "${dr.criterionId}" yang tidak sesuai dengan kriteria "${cr.name}" (${cr.id}).`
            );
          }
        });
      });
    }
  });

  // Filter hanya kategori aktif
  const activeCategories = errorCategories.filter((c) => c.status === 'Aktif');

  activeCategories.forEach((cat) => {
    const rawCount = errorCounts[cat.id] ?? 0;

    // P0-B: Validasi ketat jumlah kesalahan (wajib integer non-negatif)
    if (typeof rawCount !== 'number' || isNaN(rawCount) || !isFinite(rawCount) || rawCount < 0) {
      validationErrors.push(
        `Jumlah kesalahan kategori "${cat.name}" (${cat.code}) tidak valid: ${rawCount}. Harus berupa bilangan bulat non-negatif.`
      );
      return;
    }

    if (!Number.isInteger(rawCount)) {
      validationErrors.push(
        `Jumlah kejadian kesalahan kategori "${cat.name}" (${cat.code}) harus berupa bilangan bulat non-negatif (diterima: ${rawCount}). Pengurangan per kejadian (${cat.defaultDeduction}) yang dapat berupa angka desimal.`
      );
      return;
    }

    // Petakan secara relasional ke bidang rubrik aktif
    const fieldName = resolveCategoryField(cat, rubric);

    if (!fieldName) {
      // Multi-cabang: kategori milik rubrik cabang lain (mis. kategori Tahfizh saat menilai Tilawah)
      // tidak relevan untuk lembar ini. Selama tidak ada kesalahan yang dicatat padanya, lewati saja,
      // sama seperti perhitungan resmi di server. Bila ada jumlahnya, tetap ditolak di bawah.
      if (rawCount === 0) {
        return;
      }
      // P0: Kategori tanpa pemetaan valid DILARANG dialihkan ke Tajwid.
      validationErrors.push(
        `Kategori "${cat.name}" (${cat.code}) belum dipetakan ke bidang rubrik aktif yang valid pada rubrik "${rubric.name}". Pemetaan wajib diperbaiki oleh Admin sebelum finalisasi.`
      );
      return;
    }

    const targetField = activeFields.find((f) => f.name === fieldName)!;

    // Cari kriteria & DeductionRule terkait jika didefinisikan
    let matchedCriterion: RubricCriterion | undefined;
    let matchedRule: DeductionRule | undefined;

    if (targetField.criteria && targetField.criteria.length > 0) {
      if (cat.criterionId) {
        matchedCriterion = targetField.criteria.find((cr) => cr.id === cat.criterionId);
        if (!matchedCriterion) {
          validationErrors.push(
            `Kategori "${cat.name}" merujuk pada criterionId "${cat.criterionId}" yang tidak ditemukan di bidang "${targetField.name}".`
          );
          return;
        }
      } else {
        const catCodeLower = (cat.code || '').trim().toLowerCase();
        matchedCriterion = targetField.criteria.find(
          (cr) => (cr.code || '').trim().toLowerCase() === catCodeLower
        );
      }

      if (cat.deductionRuleId) {
        for (const cr of targetField.criteria) {
          const r = cr.deductionRules?.find((dr) => dr.id === cat.deductionRuleId);
          if (r) {
            matchedCriterion = cr;
            matchedRule = r;
            break;
          }
        }
        if (!matchedRule) {
          validationErrors.push(
            `Kategori "${cat.name}" merujuk pada deductionRuleId "${cat.deductionRuleId}" yang tidak ditemukan di bidang "${targetField.name}".`
          );
          return;
        }
      } else if (matchedCriterion && matchedCriterion.deductionRules?.length === 1) {
        matchedRule = matchedCriterion.deductionRules[0];
      }
    }

    const effectiveMethod = matchedRule?.methodType || cat.methodType;
    if (effectiveMethod === 'Pengurangan berbobot') {
      validationErrors.push(
        `Metode penilaian "Pengurangan berbobot" pada kategori "${cat.name}" belum memiliki definisi rumus resmi yang disepakati (Blocker Konfigurasi). Gunakan "Pengurangan tetap".`
      );
      return;
    }

    const unitDeduction = matchedRule
      ? (matchedRule.deductionPoints ?? matchedRule.deductionPerError ?? cat.defaultDeduction)
      : cat.defaultDeduction;
    if (typeof unitDeduction !== 'number' || isNaN(unitDeduction) || !isFinite(unitDeduction) || unitDeduction < 0) {
      validationErrors.push(
        `Besaran pengurangan per kejadian pada kategori "${cat.name}" tidak valid (${unitDeduction}).`
      );
      return;
    }

    const count = rawCount;
    // Potongan per kejadian mendukung desimal (misal 0.5, 1.0, 1.5) dengan presisi aritmetika aman
    const rawDeduction = count * unitDeduction;
    let deductionAmount = Math.round((rawDeduction + Number.EPSILON) * 100) / 100;

    // Batas potongan maksimum tingkat aturan pengurangan (DeductionRule.maxDeduction)
    if (matchedRule && matchedRule.maxDeduction !== undefined && matchedRule.maxDeduction >= 0) {
      deductionAmount = Math.min(deductionAmount, matchedRule.maxDeduction);
    }

    // Batas potongan maksimum tingkat kategori
    if (cat.maxDeduction !== undefined && cat.maxDeduction >= 0) {
      deductionAmount = Math.min(deductionAmount, cat.maxDeduction);
    }

    // Batas potongan maksimum tingkat kriteria (RubricCriterion.maxDeduction)
    if (matchedCriterion && matchedCriterion.maxDeduction !== undefined && matchedCriterion.maxDeduction >= 0) {
      const prevCritDed = criterionDeductions[matchedCriterion.id] || 0;
      const allowedRemaining = Math.max(0, matchedCriterion.maxDeduction - prevCritDed);
      deductionAmount = Math.min(deductionAmount, allowedRemaining);
      criterionDeductions[matchedCriterion.id] = Math.round((prevCritDed + deductionAmount + Number.EPSILON) * 100) / 100;
    }

    deductions[cat.id] = deductionAmount;

    if (fieldDeductions[fieldName] === undefined) {
      fieldDeductions[fieldName] = 0;
    }
    fieldDeductions[fieldName] = Math.round(((fieldDeductions[fieldName] || 0) + deductionAmount + Number.EPSILON) * 100) / 100;
  });

  // Hitung nilai per bidang aktif dengan batas minScore, maxScore, dan bobot bidang (weight) dinamis
  let totalCalculatedScore = 0;
  let totalDeductions = 0;
  let totalActiveMaxScore = 0;

  activeFields.forEach((field) => {
    const fieldWeight =
      typeof field.weight === 'number' && !isNaN(field.weight) && field.weight > 0
        ? field.weight
        : 1;

    totalActiveMaxScore += field.maxScore * fieldWeight;
    let deduction = fieldDeductions[field.name] || 0;

    // Dukungan batas potongan maksimum per bidang (field.maxDeduction atau maxScore - minScore)
    const fieldMaxDeduction = field.maxDeduction ?? (field.maxScore - field.minScore);
    deduction = Math.min(deduction, fieldMaxDeduction);
    fieldDeductions[field.name] = Math.round((deduction + Number.EPSILON) * 100) / 100;

    totalDeductions += fieldDeductions[field.name];

    // Batasi nilai bidang: minScore <= score <= maxScore
    const calculatedFieldScore = Math.max(
      field.minScore,
      Math.min(field.maxScore, field.maxScore - fieldDeductions[field.name])
    );

    fieldScores[field.name] = Math.round((calculatedFieldScore + Number.EPSILON) * 100) / 100;
    totalCalculatedScore += fieldScores[field.name] * fieldWeight;
  });

  totalDeductions = Math.round((totalDeductions + Number.EPSILON) * 100) / 100;
  totalActiveMaxScore = Math.round((totalActiveMaxScore + Number.EPSILON) * 100) / 100;
  const startingScore = customStartingScore ?? rubric.startingScore;

  if (Math.abs(totalActiveMaxScore - startingScore) > 0.01) {
    validationErrors.push(
      `Ketidaksesuaian konfigurasi rubrik "${rubric.name}": Total skor maksimal bidang aktif (${totalActiveMaxScore}) tidak sama dengan nilai maksimal rubrik (${startingScore}).`
    );
  }

  const finalScore = Math.round((Math.max(0, Math.min(startingScore, totalCalculatedScore)) + Number.EPSILON) * 100) / 100;

  return {
    deductions,
    fieldDeductions,
    fieldScores,
    totalDeductions,
    finalScore,
    startingScore,
    rubricVersionId: rubric.id,
    validationErrors
  };
}

/**
 * Validasi relasional (Cabang + Babak) untuk penetapan Maqra peserta (P0-03).
 * Digunakan secara konsisten pada:
 * 1. Pengundian otomatis (BankSoalView & conductLotteryDraw)
 * 2. Penetapan manual (addQuestionToParticipant)
 * 3. Pengesahan / commit hasil undian (commitLotteryDrawResults)
 */
export function validateMaqraAssignmentForParticipant(
  paramsOrParticipant:
    | {
        question: Question;
        participant: Participant;
        targetStageName: string;
        targetStageId?: string;
        existingStageQuestions?: AssignedMaqraItem[];
        existingQuestionIds?: string[];
      }
    | Participant,
  questionArg?: Question,
  targetStageNameArg?: string,
  existingQuestionIdsArg?: string[]
): { valid: boolean; message?: string; reason?: string } {
  const isPositional = Boolean(questionArg);
  const participant: Participant = isPositional
    ? (paramsOrParticipant as Participant)
    : (paramsOrParticipant as { participant: Participant }).participant;
  const question: Question = isPositional
    ? questionArg!
    : (paramsOrParticipant as { question: Question }).question;
  const targetStageName: string = isPositional
    ? targetStageNameArg || ''
    : (paramsOrParticipant as { targetStageName: string }).targetStageName;
  const targetStageId: string | undefined = isPositional
    ? undefined
    : (paramsOrParticipant as { targetStageId?: string }).targetStageId;
  const existingStageQuestions: AssignedMaqraItem[] | undefined = isPositional
    ? undefined
    : (paramsOrParticipant as { existingStageQuestions?: AssignedMaqraItem[] }).existingStageQuestions;
  const existingQuestionIds: string[] = isPositional
    ? existingQuestionIdsArg || []
    : (paramsOrParticipant as { existingQuestionIds?: string[] }).existingQuestionIds ||
      (existingStageQuestions ? existingStageQuestions.map((eq) => eq.questionId) : []);

  const fail = (msg: string) => ({ valid: false, message: msg, reason: msg });

  if (!question) {
    return fail('Paket soal maqra tidak ditemukan di Bank Soal.');
  }

  if (question.status !== 'Aktif') {
    return fail(
      `Paket soal "${question.code} - ${question.title}" berstatus Nonaktif dan tidak dapat ditetapkan.`
    );
  }

  // 1. Validasi Babak (Stage)
  if (targetStageId && question.stageId) {
    if (question.stageId !== targetStageId && question.stageName !== targetStageName) {
      return fail(
        `Ketidaksesuaian babak: Paket soal "${question.code}" diperuntukkan bagi Babak ${question.stageName}, bukan Babak ${targetStageName}.`
      );
    }
  } else if (
    question.stageName &&
    targetStageName &&
    targetStageName !== 'Semua Babak' &&
    question.stageName !== 'Semua Babak' &&
    question.stageName !== targetStageName
  ) {
    return fail(
      `Ketidaksesuaian babak: Paket soal "${question.code}" diperuntukkan bagi Babak ${question.stageName}, bukan Babak ${targetStageName}.`
    );
  }

  // 2. Validasi Cabang Lomba (Branch)
  const qBranchName = (question.branchName || '').trim().toLowerCase();
  const pBranchName = (participant.branchName || '').trim().toLowerCase();
  if (question.branchId && participant.branchId) {
    if (question.branchId !== participant.branchId) {
      return fail(
        `Ketidaksesuaian cabang lomba: Paket soal "${question.code}" (${question.branchName}) tidak sesuai dengan cabang peserta ${participant.name} (${participant.branchName}).`
      );
    }
  } else if (qBranchName && pBranchName && qBranchName !== 'semua cabang' && qBranchName !== pBranchName) {
    return fail(
      `Ketidaksesuaian cabang lomba: Paket soal "${question.code}" (${question.branchName}) tidak sesuai dengan cabang peserta ${participant.name} (${participant.branchName}).`
    );
  }

  // Jenjang tidak diperiksa: golongan menjadi bagian dari nama cabang (sudah diperiksa di atas).

  // 4. Validasi Duplikasi Soal pada Peserta & Babak yang Sama
  if (existingQuestionIds.includes(question.id)) {
    return fail(
      `Paket soal "${question.code} - ${question.title}" sudah terdaftar pada peserta ${participant.name} di Babak ${targetStageName}.`
    );
  }

  return { valid: true };
}

/**
 * HAKIM MULTI-BIDANG
 * Cakupan bidang seorang hakim pada satu babak, dari seluruh penugasannya di babak itu.
 * Mengembalikan daftar nama bidang, atau null bila hakim menilai SEMUA bidang
 * (ada penugasan tanpa bidang / bidang yang tidak dikenali). Aturan ini identik
 * dengan fungsi database get_judge_stage_fields.
 */
export function resolveJudgeFieldScope(
  judgeAssignmentsInStage: Array<{
    rubricFieldId?: string;
    judgeFieldId?: string;
    rubricFieldName?: string;
    judgeField?: string;
  }>,
  activeRubricFields: Array<{ id: string; name: string; code?: string }>,
  fieldNameById: Map<string, string>
): string[] | null {
  if (judgeAssignmentsInStage.length === 0) return null;
  const names: string[] = [];
  for (const ja of judgeAssignmentsInStage) {
    const fieldId = ja.rubricFieldId || ja.judgeFieldId;
    let name: string | undefined;
    if (fieldId) {
      name = fieldNameById.get(fieldId);
    } else {
      const label = (ja.judgeField || ja.rubricFieldName || '').trim().toLowerCase().replace(/^bidang\s+/, '');
      if (label) {
        name = activeRubricFields.find(
          (f) => f.name.trim().toLowerCase() === label || (f.code || '').trim().toLowerCase() === label
        )?.name;
      }
    }
    if (!name) return null;
    if (!names.includes(name)) names.push(name);
  }
  return names.length > 0 ? names : null;
}

/** Benar bila cakupan hakim memuat bidang tersebut (null = semua bidang). */
export function judgeScopeIncludesField(scope: string[] | null | undefined, fieldName: string): boolean {
  if (!scope) return true;
  const target = fieldName.trim().toLowerCase();
  return scope.some((name) => name.trim().toLowerCase() === target);
}

/**
 * Bidang rubrik aktif yang belum dipegang hakim mana pun. Kosong bila ada hakim yang
 * menilai semua bidang, atau bila belum ada hakim sama sekali.
 */
export function findUncoveredRubricFields(
  judgeScopes: Array<string[] | null>,
  activeRubricFields: Array<{ name: string }>
): string[] {
  if (judgeScopes.length === 0 || judgeScopes.some((scope) => scope === null)) return [];
  return activeRubricFields
    .map((f) => f.name)
    .filter((name) => !judgeScopes.some((scope) => judgeScopeIncludesField(scope, name)));
}

export interface FieldScopedAggregation {
  /** Cakupan bidang per hakim (judgeId -> nama bidang, atau null = semua bidang) */
  judgeFieldScope: Record<string, string[] | null>;
  /** Bidang aktif rubrik babak ini */
  rubricFields: Array<{ name: string; maxScore: number; weight?: number }>;
  startingScore: number;
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Total nilai dari sekumpulan lembar dengan rata-rata bidang yang HANYA memakai lembar hakim
 * pemegang bidang itu. Bidang yang belum dinilai pemegangnya memakai rata-rata seluruh lembar
 * (peserta belum lengkap). Identik dengan compute_stage_rankings di database.
 */
function scopedFieldAverages(
  sheets: Array<{ judgeId: string; fieldScores?: Record<string, number> }>,
  scope: FieldScopedAggregation
): Record<string, number> {
  const result: Record<string, number> = {};
  scope.rubricFields.forEach((field) => {
    const valueOf = (sheet: { fieldScores?: Record<string, number> }) => {
      const raw = sheet.fieldScores?.[field.name];
      return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
    };
    const scopedValues = sheets
      .filter((sheet) => judgeScopeIncludesField(scope.judgeFieldScope[sheet.judgeId], field.name))
      .map(valueOf)
      .filter((v): v is number => v !== null);
    const allValues = sheets.map(valueOf).filter((v): v is number => v !== null);
    const values = scopedValues.length > 0 ? scopedValues : allValues;
    // Bidang tanpa nilai sama sekali dibiarkan kosong (tidak dianggap nilai penuh)
    if (values.length > 0) {
      result[field.name] = round2(values.reduce((a, b) => a + b, 0) / values.length);
    }
  });
  return result;
}

/** null bila ada bidang tanpa nilai (data lembar tidak lengkap): pemanggil memakai rata-rata nilai akhir lembar. */
function scopedTotal(fieldAvgs: Record<string, number>, scope: FieldScopedAggregation): number | null {
  if (scope.rubricFields.some((field) => fieldAvgs[field.name] === undefined)) return null;
  const sum = scope.rubricFields.reduce(
    (acc, field) => acc + round2(fieldAvgs[field.name] * (field.weight ?? 1)),
    0
  );
  return round2(Math.max(0, Math.min(scope.startingScore, sum)));
}

/**
 * Nilai sementara: lembar yang belum dikunci (draf) kadang belum menyimpan nilai per bidang.
 * Agar nilai sementara sama dengan nilai resmi saat lembar dikunci, nilai bidang lembar draf
 * dihitung ulang dari catatan kesalahannya dengan cara yang sama seperti saat dikunci.
 * Lembar yang sudah dikunci tidak diubah.
 */
export function withDraftFieldScores(
  sheets: JudgeAssessment[],
  rubric: RubricVersion | null | undefined,
  errorCategories: ErrorCategory[]
): JudgeAssessment[] {
  if (!rubric) return sheets;
  const fields = getActiveRubricFields(rubric);
  if (fields.length === 0) return sheets;
  return sheets.map((sheet) => {
    if (sheet.status === 'finalized') return sheet;
    const hasAll = fields.every((f) => typeof sheet.fieldScores?.[f.name] === 'number');
    if (hasAll) return sheet;
    const calc = calculateAssessmentScore(sheet.errorCounts || {}, errorCategories, rubric, rubric.startingScore);
    if (Object.keys(calc.fieldScores).length === 0) return sheet;
    return { ...sheet, fieldScores: { ...calc.fieldScores, ...(sheet.fieldScores || {}) } };
  });
}

/**
 * Agregasi penilaian multi-hakim dan multi-maqra untuk satu peserta pada satu babak.
 * Mendukung isolasi ketat berdasarkan stageId, stageParticipationId, dan questionId/assignedMaqraId
 * agar tidak mencampur penilaian dari cabang, babak, atau maqra lain (P0-04).
 */
export function aggregateParticipantScores(
  participantId: string,
  stageName: string,
  stageQuestions: AssignedMaqraItem[],
  requiredJudgeIds: string[],
  assessments: JudgeAssessment[],
  stageId?: string,
  stageParticipationId?: string,
  fieldScope?: FieldScopedAggregation
): {
  isFullyFinalized: boolean;
  finalizedCount: number;
  totalRequiredUnits: number;
  /** Mode per bidang: pasangan (maqra x bidang) yang sudah dinilai / yang wajib. 0 bila tanpa rubrik bidang. */
  coveredFieldUnits: number;
  requiredFieldUnits: number;
  averageFinalScore: number | null;
  provisionalScore: number | null;
  fieldAverages: Record<string, number>;
  perMaqraSummary: Array<{
    questionId: string;
    maqraTitle: string;
    averageScore: number | null;
    isFinalized: boolean;
  }>;
} {
  const totalRequiredUnits = requiredJudgeIds.length * stageQuestions.length;
  if (totalRequiredUnits === 0) {
    return {
      isFullyFinalized: false,
      finalizedCount: 0,
      totalRequiredUnits: 0,
      coveredFieldUnits: 0,
      requiredFieldUnits: 0,
      averageFinalScore: null,
      provisionalScore: null,
      fieldAverages: {},
      perMaqraSummary: []
    };
  }

  const validFinalizedScores: number[] = [];
  const allAvailableScores: number[] = [];
  const fieldTotals: Record<string, { sum: number; count: number }> = {};
  // Lembar per hakim, dipakai agregasi per bidang (hakim multi-bidang)
  const finalizedSheets: Array<{ judgeId: string; fieldScores?: Record<string, number> }> = [];
  const availableSheets: Array<{ judgeId: string; fieldScores?: Record<string, number> }> = [];

  // Hakim yang sudah memfinalisasi tiap maqra (dipakai kelengkapan per bidang)
  const finalizedJudgesPerMaqra: string[][] = [];
  // Bidang yang dipegang minimal satu hakim wajib (bidang tanpa hakim diblokir terpisah: FIELD_WITHOUT_JUDGE)
  const heldFields = fieldScope
    ? fieldScope.rubricFields.filter((field) =>
        requiredJudgeIds.some((judgeId) => judgeScopeIncludesField(fieldScope.judgeFieldScope[judgeId], field.name))
      )
    : [];
  const useFieldCoverage = heldFields.length > 0;
  const maqraFieldCoverage = (judgeIds: string[]): number =>
    heldFields.filter((field) =>
      judgeIds.some((judgeId) => judgeScopeIncludesField(fieldScope!.judgeFieldScope[judgeId], field.name))
    ).length;

  const perMaqraSummary = stageQuestions.map((q) => {
    const maqraFinalizedScores: number[] = [];
    const maqraAvailableScores: number[] = [];
    const maqraFinalizedJudges: string[] = [];

    requiredJudgeIds.forEach((judgeId) => {
      // 1. Pencocokan utama secara ketat (participantId + judgeId + questionId/assignedMaqraId + stageParticipationId/stageId)
      let match = assessments.find((a) => {
        if (a.participantId !== participantId) return false;
        if (a.judgeId !== judgeId) return false;
        if (a.questionId !== q.questionId && !(q.id && a.assignedMaqraId === q.id)) return false;
        if (stageParticipationId && a.stageParticipationId) {
          if (a.stageParticipationId !== stageParticipationId) return false;
        }
        if (stageId && a.stageId) {
          if (a.stageId !== stageId) return false;
        } else if (a.stageName !== stageName) {
          return false;
        }
        return true;
      });

      // 2. Fallback pada stageName yang sama jika terjadi duplikasi baris babak (misal beberapa babak "Penyisihan" di DB)
      // namun WAJIB tetap cocok pada participantId, judgeId, stageName, dan questionId/assignedMaqraId (P0-04).
      if (!match) {
        match = assessments.find((a) => {
          if (a.participantId !== participantId) return false;
          if (a.judgeId !== judgeId) return false;
          if (a.stageName !== stageName) return false;
          return a.questionId === q.questionId || Boolean(q.id && a.assignedMaqraId === q.id);
        });
      }

      // 3. Fallback terkendali jika peserta memiliki 1 maqra di babak ini dan penilaian berasal dari baris assigned_maqras DB nyata (assignedMaqraId terisi)
      if (!match && stageQuestions.length === 1) {
        match = assessments.find((a) => {
          if (a.participantId !== participantId) return false;
          if (a.judgeId !== judgeId) return false;
          if (a.stageName !== stageName) return false;
          return Boolean(a.assignedMaqraId);
        });
      }

      if (match) {
        allAvailableScores.push(match.finalScore);
        maqraAvailableScores.push(match.finalScore);
        availableSheets.push({ judgeId, fieldScores: match.fieldScores });

        if (match.status === 'finalized') {
          validFinalizedScores.push(match.finalScore);
          maqraFinalizedScores.push(match.finalScore);
          maqraFinalizedJudges.push(judgeId);
          finalizedSheets.push({ judgeId, fieldScores: match.fieldScores });

          // Akumulasi skor bidang
          if (match.fieldScores) {
            Object.entries(match.fieldScores).forEach(([fieldName, score]) => {
              if (!fieldTotals[fieldName]) fieldTotals[fieldName] = { sum: 0, count: 0 };
              fieldTotals[fieldName].sum += score;
              fieldTotals[fieldName].count += 1;
            });
          }
        }
      }
    });

    finalizedJudgesPerMaqra.push(maqraFinalizedJudges);
    // Kelengkapan per bidang: setiap bidang cukup dinilai satu hakim pemegangnya (mis. dua tim juri).
    // Tanpa rubrik bidang, tetap wajib semua hakim.
    const isMaqraFinalized = useFieldCoverage
      ? maqraFieldCoverage(maqraFinalizedJudges) === heldFields.length
      : requiredJudgeIds.length > 0 && maqraFinalizedScores.length === requiredJudgeIds.length;

    const avgMaqraScore =
      maqraFinalizedScores.length > 0
        ? Number((maqraFinalizedScores.reduce((a, b) => a + b, 0) / maqraFinalizedScores.length).toFixed(2))
        : maqraAvailableScores.length > 0
        ? Number((maqraAvailableScores.reduce((a, b) => a + b, 0) / maqraAvailableScores.length).toFixed(2))
        : null;

    return {
      questionId: q.questionId,
      maqraTitle: q.title,
      averageScore: avgMaqraScore,
      isFinalized: isMaqraFinalized
    };
  });

  // Sama dengan server (stage_participation_field_coverage): satuan = maqra x bidang
  const coverageRequiredUnits = useFieldCoverage ? stageQuestions.length * heldFields.length : 0;
  const coverageCoveredUnits = useFieldCoverage
    ? finalizedJudgesPerMaqra.reduce((acc, judgeIds) => acc + maqraFieldCoverage(judgeIds), 0)
    : 0;
  const isFullyFinalized = useFieldCoverage
    ? coverageRequiredUnits > 0 && coverageCoveredUnits === coverageRequiredUnits
    : validFinalizedScores.length === totalRequiredUnits;

  const averageFinalScore =
    isFullyFinalized && validFinalizedScores.length > 0
      ? Number((validFinalizedScores.reduce((a, b) => a + b, 0) / validFinalizedScores.length).toFixed(2))
      : null;

  const provisionalScore =
    allAvailableScores.length > 0
      ? Number((allAvailableScores.reduce((a, b) => a + b, 0) / allAvailableScores.length).toFixed(2))
      : null;

  const fieldAverages: Record<string, number> = {};
  Object.entries(fieldTotals).forEach(([fieldName, data]) => {
    if (data.count > 0) {
      fieldAverages[fieldName] = Number((data.sum / data.count).toFixed(2));
    }
  });

  // Hakim multi-bidang: nilai bidang dirata-rata hanya dari hakim pemegang bidang itu,
  // total = jumlah (rata-rata bidang x bobot). Tanpa rubrik, tetap rata-rata nilai akhir lembar.
  if (fieldScope && fieldScope.rubricFields.length > 0) {
    if (finalizedSheets.length > 0) {
      Object.assign(fieldAverages, scopedFieldAverages(finalizedSheets, fieldScope));
    }
    const scopedFinal =
      isFullyFinalized && finalizedSheets.length > 0
        ? scopedTotal(scopedFieldAverages(finalizedSheets, fieldScope), fieldScope) ?? averageFinalScore
        : null;
    const scopedProvisional =
      availableSheets.length > 0
        ? scopedTotal(scopedFieldAverages(availableSheets, fieldScope), fieldScope) ?? provisionalScore
        : null;
    return {
      isFullyFinalized,
      finalizedCount: validFinalizedScores.length,
      totalRequiredUnits,
      coveredFieldUnits: coverageCoveredUnits,
      requiredFieldUnits: coverageRequiredUnits,
      averageFinalScore: scopedFinal,
      provisionalScore: scopedProvisional,
      fieldAverages,
      perMaqraSummary
    };
  }

  return {
    isFullyFinalized,
    finalizedCount: validFinalizedScores.length,
    totalRequiredUnits,
    coveredFieldUnits: coverageCoveredUnits,
    requiredFieldUnits: coverageRequiredUnits,
    averageFinalScore,
    provisionalScore,
    fieldAverages,
    perMaqraSummary
  };
}
