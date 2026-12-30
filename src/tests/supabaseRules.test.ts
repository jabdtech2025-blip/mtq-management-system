import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import {
  supabase,
  isSupabaseConfigured,
  getSupabaseConnectionInfo,
  setRuntimeSupabaseConnectionState,
  evaluateWorkspaceAccessGate
} from '../lib/supabaseClient';
import { supabaseDataService } from '../services/supabaseDataService';
import { outboxSyncService } from '../services/outboxSyncService';
import { DEFAULT_COMPETITION_RULES, INITIAL_RUBRIC_VERSIONS } from '../services/competitionRules';
import { isValidUuid, generateUuid, toDeterministicUuid } from '../utils/uuid';
import { handleProvisionRpcFailureRollback } from '../utils/provisionSecurity';

/**
 * Lightweight PostgREST-compatible query builder over PGlite for testing
 * `supabaseDataService` end-to-end against a real PostgreSQL 16 engine.
 */
function createPgliteSupabaseAdapter(
  pg: PGlite,
  getActiveUser: () => { id: string; email: string } | null,
  options?: { forceFailRpc?: string | null; forceFailTable?: string | null }
) {
  async function execWithAuth<T>(fn: () => Promise<T>): Promise<T> {
    const user = getActiveUser();
    if (user) {
      await pg.exec(`SELECT set_config('request.jwt.claim.sub', '${user.id}', false);`);
    } else {
      await pg.exec(`SELECT set_config('request.jwt.claim.sub', '', false);`);
    }
    return fn();
  }

  function formatSqlVal(val: unknown): string {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
    if (Array.isArray(val)) {
      if (val.length === 0) return `'{}'`;
      const allUuid = val.every((x) => typeof x === 'string' && isValidUuid(x));
      if (allUuid) {
        return `ARRAY[${val.map((x) => `'${x}'::uuid`).join(', ')}]`;
      }
      return `'${JSON.stringify(val).replace(/'/g, "''")}'::jsonb`;
    }
    if (typeof val === 'object') {
      return `'${JSON.stringify(val).replace(/'/g, "''")}'::jsonb`;
    }
    return `'${String(val).replace(/'/g, "''")}'`;
  }

  function createQueryBuilder(table: string) {
    let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
    let payloadData: Record<string, unknown> | Array<Record<string, unknown>> = {};
    let conflictCols = 'id';
    const filters: string[] = [];
    let orderClause = '';
    let limitClause = '';
    let singleRow = false;
    let maybeSingleRow = false;
    // Daftar kolom sederhana (tanpa relasi) dihormati agar tes bisa memastikan kolom berat tidak ikut terunduh
    let selectColumns: string | null = null;

    const builder: any = {
      select(cols?: string) {
        if (op === 'select' && cols && !cols.includes('*') && !cols.includes('(')) {
          selectColumns = cols
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
            .join(', ');
        }
        return builder;
      },
      insert(data: Record<string, unknown> | Array<Record<string, unknown>>) {
        op = 'insert';
        payloadData = data;
        return builder;
      },
      upsert(data: Record<string, unknown> | Array<Record<string, unknown>>, opts?: { onConflict?: string }) {
        op = 'upsert';
        payloadData = data;
        conflictCols = opts?.onConflict || 'id';
        return builder;
      },
      update(data: Record<string, unknown>) {
        op = 'update';
        payloadData = data;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push(`${col} = ${formatSqlVal(val)}`);
        return builder;
      },
      neq(col: string, val: unknown) {
        filters.push(`${col} <> ${formatSqlVal(val)}`);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        if (!vals || vals.length === 0) {
          filters.push('FALSE');
        } else {
          filters.push(`${col} IN (${vals.map(formatSqlVal).join(', ')})`);
        }
        return builder;
      },
      or(expr: string) {
        const parts = expr.split(',').map((part) => {
          const [col, operator, rawVal] = part.trim().split('.');
          if (operator === 'eq') return `${col} = ${formatSqlVal(rawVal)}`;
          if (operator === 'is' && rawVal === 'null') return `${col} IS NULL`;
          return 'TRUE';
        });
        filters.push(`(${parts.join(' OR ')})`);
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        const dir = opts?.ascending === false ? 'DESC' : 'ASC';
        orderClause = orderClause ? `${orderClause}, ${col} ${dir}` : `ORDER BY ${col} ${dir}`;
        return builder;
      },
      range(from: number, to: number) {
        limitClause = `LIMIT ${to - from + 1} OFFSET ${from}`;
        return builder;
      },
      limit(n: number) {
        limitClause = `LIMIT ${n}`;
        return builder;
      },
      single() {
        singleRow = true;
        return builder;
      },
      maybeSingle() {
        maybeSingleRow = true;
        return builder;
      },
      async then(resolve: (res: { data: any; error: any }) => void) {
        try {
          if (options?.forceFailTable === table) {
            return resolve({
              data: null,
              error: { message: `Simulated database query error on table ${table}` }
            });
          }

          const res = await execWithAuth(async () => {
            const whereSql = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';

            if (op === 'select') {
              const sql = `SELECT ${selectColumns || '*'} FROM ${table} ${whereSql} ${orderClause} ${limitClause};`;
              const qRes = await pg.query(sql);
              let rows: any[] = qRes.rows || [];

              // Enrich joined relations expected by supabaseDataService
              if (table === 'tenant_memberships' && rows.length > 0) {
                const enriched = [];
                for (const r of rows) {
                  const pRes = await pg.query(
                    `SELECT id, username, name, email, role FROM profiles WHERE id = ${formatSqlVal(
                      r.profile_id
                    )} LIMIT 1;`
                  );
                  enriched.push({
                    ...r,
                    profiles: pRes.rows[0] || null
                  });
                }
                rows = enriched;
              } else if (table === 'judge_assignments' && rows.length > 0) {
                const enriched = [];
                for (const r of rows) {
                  const pRes = await pg.query(
                    `SELECT name FROM profiles WHERE id = ${formatSqlVal(r.judge_profile_id)} LIMIT 1;`
                  );
                  enriched.push({
                    ...r,
                    profiles: pRes.rows[0] || null
                  });
                }
                rows = enriched;
              }

              if (singleRow) {
                if (rows.length === 0) {
                  return { data: null, error: { message: `No rows found in ${table}` } };
                }
                return { data: rows[0], error: null };
              }
              if (maybeSingleRow) {
                return { data: rows[0] || null, error: null };
              }
              return { data: rows, error: null };
            }

            if (op === 'insert' || op === 'upsert') {
              const items = Array.isArray(payloadData) ? payloadData : [payloadData];
              const returnedRows: any[] = [];
              for (const item of items) {
                const cols = Object.keys(item).filter((k) => item[k] !== undefined);
                const vals = cols.map((k) => formatSqlVal(item[k]));
                let sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${vals.join(', ')})`;
                if (op === 'upsert') {
                  const conflictList = conflictCols.split(',').map((x) => x.trim());
                  const updateAssignments = cols
                    .filter((c) => !conflictList.includes(c) && c !== 'id')
                    .map((c) => `${c} = EXCLUDED.${c}`);
                  if (updateAssignments.length > 0) {
                    sql += ` ON CONFLICT (${conflictCols}) DO UPDATE SET ${updateAssignments.join(', ')}`;
                  } else {
                    sql += ` ON CONFLICT (${conflictCols}) DO NOTHING`;
                  }
                }
                sql += ` RETURNING *;`;
                const qRes = await pg.query(sql);
                if (qRes.rows?.[0]) {
                  returnedRows.push(qRes.rows[0]);
                }
              }
              if (singleRow || maybeSingleRow) {
                return { data: returnedRows[0] || null, error: null };
              }
              return { data: returnedRows, error: null };
            }

            if (op === 'update') {
              const item = payloadData as Record<string, unknown>;
              const cols = Object.keys(item).filter((k) => item[k] !== undefined);
              const setClause = cols.map((k) => `${k} = ${formatSqlVal(item[k])}`).join(', ');
              const sql = `UPDATE ${table} SET ${setClause} ${whereSql} RETURNING *;`;
              const qRes = await pg.query(sql);
              if (singleRow || maybeSingleRow) {
                return { data: qRes.rows?.[0] || null, error: null };
              }
              return { data: qRes.rows || [], error: null };
            }

            if (op === 'delete') {
              const sql = `DELETE FROM ${table} ${whereSql} RETURNING *;`;
              const qRes = await pg.query(sql);
              return { data: qRes.rows || [], error: null };
            }

            return { data: null, error: null };
          });

          resolve(res);
        } catch (err: any) {
          resolve({ data: null, error: { message: err?.message || String(err) } });
        }
      }
    };

    return builder;
  }

  return {
    auth: {
      async getSession() {
        const user = getActiveUser();
        return {
          data: {
            session: user ? { user: { id: user.id, email: user.email } } : null
          },
          error: null
        };
      },
      async signInWithPassword({ email }: { email: string; password?: string }) {
        return { data: { user: { email } }, error: null };
      },
      async signUp({
        email,
        password,
        options: signUpOpts
      }: {
        email: string;
        password: string;
        options?: { data?: { name?: string; username?: string } };
      }) {
        if (!email || !password || password.length < 8) {
          return { data: null, error: { message: 'Invalid email or password too short' } };
        }
        const metaJson = JSON.stringify(signUpOpts?.data || {});
        const insRes = await pg.query<{ id: string; email: string }>(
          `INSERT INTO auth.users (id, email, raw_user_meta_data)
           VALUES (gen_random_uuid(), ${formatSqlVal(email)}, ${formatSqlVal(metaJson)}::jsonb)
           RETURNING id::text, email;`
        );
        const createdUser = insRes.rows[0];
        if (!createdUser) {
          return { data: null, error: { message: 'Failed to insert into auth.users' } };
        }
        return {
          data: {
            user: { id: createdUser.id, email: createdUser.email },
            session: { access_token: 'mock-jwt-token', user: { id: createdUser.id, email: createdUser.email } }
          },
          error: null
        };
      },
      async signOut() {
        return { error: null };
      },
      async resetPasswordForEmail(email: string, opts?: { redirectTo?: string }) {
        if (!email || !email.includes('@')) {
          return { data: null, error: { message: 'Invalid email' } };
        }
        return { data: { email, redirectTo: opts?.redirectTo }, error: null };
      },
      async updateUser(attrs: { password?: string }) {
        const user = getActiveUser();
        if (!user) {
          return { data: null, error: { message: 'Auth session missing' } };
        }
        return { data: { user: { id: user.id, email: user.email, updated: Boolean(attrs.password) } }, error: null };
      }
    },
    from(table: string) {
      return createQueryBuilder(table);
    },
    async rpc(fnName: string, args: Record<string, unknown>) {
      if (options?.forceFailRpc === fnName) {
        return {
          data: null,
          error: { message: `Simulated RPC network/transaction failure in ${fnName}` }
        };
      }
      try {
        return await execWithAuth(async () => {
          let sql = '';
          if (fnName === 'finalize_judge_assessment') {
            sql = `SELECT finalize_judge_assessment(${formatSqlVal(args.p_assessment_id)}::uuid) AS res;`;
          } else if (fnName === 'reopen_judge_assessment') {
            sql = `SELECT reopen_judge_assessment(${formatSqlVal(args.p_assessment_id)}::uuid, ${formatSqlVal(
              args.p_reason
            )}::text) AS res;`;
          } else if (fnName === 'advance_stage_qualifiers') {
            const qualArr = Array.isArray(args.p_qualified_participant_ids)
              ? args.p_qualified_participant_ids
              : [];
            const qualSql =
              qualArr.length === 0
                ? `'{}'::uuid[]`
                : `ARRAY[${qualArr.map((id) => `${formatSqlVal(id)}::uuid`).join(', ')}]`;
            const nextStgSql = args.p_next_stage_id ? `${formatSqlVal(args.p_next_stage_id)}::uuid` : 'NULL::uuid';
            sql = `SELECT advance_stage_qualifiers(
              ${formatSqlVal(args.p_stage_id)}::uuid,
              ${nextStgSql},
              ${qualSql},
              ${formatSqlVal(args.p_override_reasons || {})}::jsonb,
              ${formatSqlVal(args.p_rankings_snapshot || [])}::jsonb,
              ${formatSqlVal(args.p_tie_resolution || {})}::jsonb
            ) AS res;`;
          } else if (fnName === 'compute_stage_rankings') {
            sql = `SELECT compute_stage_rankings(${formatSqlVal(args.p_stage_id)}::uuid) AS res;`;
          } else if (fnName === 'append_admin_audit_log') {
            sql = `SELECT append_admin_audit_log(
              ${formatSqlVal(args.p_tenant_id)}::uuid,
              ${formatSqlVal(args.p_action)}::text,
              ${formatSqlVal(args.p_target)}::text,
              ${formatSqlVal(args.p_summary)}::text,
              ${args.p_reason ? `${formatSqlVal(args.p_reason)}::text` : 'NULL::text'}
            ) AS res;`;
          } else if (fnName === 'upsert_tenant_member_profile') {
            const profIdSql = args.p_profile_id ? `${formatSqlVal(args.p_profile_id)}::uuid` : 'NULL::uuid';
            sql = `SELECT upsert_tenant_member_profile(
              ${formatSqlVal(args.p_tenant_id)}::uuid,
              ${profIdSql},
              ${formatSqlVal(args.p_username)}::text,
              ${formatSqlVal(args.p_name)}::text,
              ${formatSqlVal(args.p_email)}::text,
              ${formatSqlVal(args.p_role)}::text,
              ${args.p_judge_category ? `${formatSqlVal(args.p_judge_category)}::text` : 'NULL::text'},
              ${args.p_judge_field ? `${formatSqlVal(args.p_judge_field)}::text` : 'NULL::text'},
              ${formatSqlVal(args.p_status || 'Aktif')}::text
            ) AS res;`;
          } else if (fnName === 'bootstrap_first_superadmin') {
            const targetEmailSql = args.p_target_email ? `${formatSqlVal(args.p_target_email)}::text` : 'NULL::text';
            const initTenantSql = args.p_initial_tenant_id
              ? `${formatSqlVal(args.p_initial_tenant_id)}::uuid`
              : 'NULL::uuid';
            sql = `SELECT bootstrap_first_superadmin(${targetEmailSql}, ${initTenantSql}) AS res;`;
          } else if (fnName === 'delete_rubric_field_cascade') {
            sql = `SELECT delete_rubric_field_cascade(${formatSqlVal(args.p_rubric_version_id)}::uuid, ${formatSqlVal(
              args.p_field_id
            )}::uuid) AS res;`;
          } else if (fnName === 'verify_participant') {
            const noteSql = args.p_note ? `${formatSqlVal(args.p_note)}::text` : 'NULL::text';
            sql = `SELECT verify_participant(
              ${formatSqlVal(args.p_tenant_id)}::uuid,
              ${formatSqlVal(args.p_participant_id)}::uuid,
              ${formatSqlVal(args.p_status)}::varchar,
              ${noteSql}
            ) AS res;`;
          } else if (fnName === 'draw_lottery_server') {
            const partArr = Array.isArray(args.p_participant_ids) ? args.p_participant_ids : [];
            const qArr = Array.isArray(args.p_question_pool_ids) ? args.p_question_pool_ids : [];
            const partSql =
              partArr.length === 0
                ? 'NULL::uuid[]'
                : `ARRAY[${partArr.map((id) => `${formatSqlVal(id)}::uuid`).join(', ')}]`;
            const qSql =
              qArr.length === 0
                ? 'NULL::uuid[]'
                : `ARRAY[${qArr.map((id) => `${formatSqlVal(id)}::uuid`).join(', ')}]`;
            const bSql = args.p_branch_id ? `${formatSqlVal(args.p_branch_id)}::uuid` : 'NULL::uuid';
            const lSql = args.p_level_id ? `${formatSqlVal(args.p_level_id)}::uuid` : 'NULL::uuid';
            const noteSql = args.p_notes ? `${formatSqlVal(args.p_notes)}::text` : 'NULL::text';

            sql = `SELECT draw_lottery_server(
              ${formatSqlVal(args.p_tenant_id)}::uuid,
              ${formatSqlVal(args.p_stage_id)}::uuid,
              ${bSql},
              ${lSql},
              ${Number(args.p_questions_per_participant || 1)}::integer,
              ${formatSqlVal(args.p_draw_mode || 'both')}::varchar,
              ${noteSql},
              ${partSql},
              ${qSql}
            ) AS res;`;
          } else if (fnName === 'commit_lottery_draw') {
            const bSql = args.p_branch_id ? `${formatSqlVal(args.p_branch_id)}::uuid` : 'NULL::uuid';
            const bNameSql = args.p_branch_name ? `${formatSqlVal(args.p_branch_name)}::text` : 'NULL::text';
            const lSql = args.p_level_id ? `${formatSqlVal(args.p_level_id)}::uuid` : 'NULL::uuid';
            const lNameSql = args.p_level_name ? `${formatSqlVal(args.p_level_name)}::text` : 'NULL::text';
            const noteSql = args.p_notes ? `${formatSqlVal(args.p_notes)}::text` : 'NULL::text';

            sql = `SELECT commit_lottery_draw(
              ${formatSqlVal(args.p_tenant_id)}::uuid,
              ${formatSqlVal(args.p_stage_id)}::uuid,
              ${formatSqlVal(args.p_stage_name)}::text,
              ${bSql},
              ${bNameSql},
              ${lSql},
              ${lNameSql},
              NULL::uuid,
              NULL::text,
              ${formatSqlVal(args.p_results || [])}::jsonb,
              ${Number(args.p_questions_per_participant || 1)}::integer,
              ${noteSql}
            ) AS res;`;
          } else if (fnName === 'delete_participant_safe') {
            sql = `SELECT delete_participant_safe(${formatSqlVal(args.p_tenant_id)}::uuid, ${formatSqlVal(args.p_participant_id)}::uuid) AS res;`;
          } else if (fnName === 'delete_tenant_safe') {
            sql = `SELECT delete_tenant_safe(${formatSqlVal(args.p_tenant_id)}::uuid) AS res;`;
          } else {
            throw new Error(`Unsupported RPC: ${fnName}`);
          }

          const qRes = await pg.query(sql);
          const firstRow = (qRes.rows?.[0] as Record<string, any> | undefined);
          return { data: firstRow?.res ?? true, error: null };
        });
      } catch (err: any) {
        return { data: null, error: { message: err?.message || String(err) } };
      }
    }
  };
}

export async function runSupabaseTests(): Promise<{
  passed: number;
  failed: number;
  results: Array<{ name: string; success: boolean; details?: string }>;
}> {
  const results: Array<{ name: string; success: boolean; details?: string }> = [];
  let passed = 0;
  let failed = 0;

  function assert(name: string, condition: boolean, details?: string) {
    if (condition) {
      passed++;
      results.push({ name, success: true });
    } else {
      failed++;
      results.push({ name, success: false, details: details || 'Assertion failed' });
    }
  }

  const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/schema.sql'), 'utf-8');
  const migrationSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261027_production_hardening.sql'),
    'utf-8'
  );
  const hardening20261029Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261029_security_and_crud_hardening.sql'),
    'utf-8'
  );
  const provisioning20261030Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261030_auth_provisioning_and_bootstrap.sql'),
    'utf-8'
  );
  const complete20261109Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261109_complete_system_improvement.sql'),
    'utf-8'
  );
  const masterData20261110Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261110_master_data_pure_db.sql'),
    'utf-8'
  );
  const serverScoring20261110Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261110_server_scoring_and_atomic_lottery.sql'),
    'utf-8'
  );
  const fix20261111Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261111_fix_v_rule_unassigned.sql'),
    'utf-8'
  );
  const maqra20261112Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261112_maqra_integrity_and_completion.sql'),
    'utf-8'
  );
  const isolation20261113Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261113_security_tenant_profile_isolation.sql'),
    'utf-8'
  );
  const auditFixes20261114Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261114_audit_fixes.sql'),
    'utf-8'
  );
  const lottery20261115Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261115_lottery_reproducible.sql'),
    'utf-8'
  );
  const integrity20261116Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261116_integrity_hardening.sql'),
    'utf-8'
  );
  const flow20261117Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261117_flow_consistency.sql'),
    'utf-8'
  );
  const siteSettings20261118Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261118_site_settings_and_health.sql'),
    'utf-8'
  );
  const realtimeCms20261119Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261119_realtime_and_site_content.sql'),
    'utf-8'
  );
  const multiBranch20261120Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261120_multi_branch_integrity.sql'),
    'utf-8'
  );
  const removeLevels20261121Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261121_remove_levels_usage.sql'),
    'utf-8'
  );
  const moveMember20261122Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261122_move_member_and_supervision_log.sql'),
    'utf-8'
  );
  const questionStage20261123Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261123_question_stage_branch.sql'),
    'utf-8'
  );
  const completionPerField20261124Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261124_completion_per_field.sql'),
    'utf-8'
  );
  const annotationCount20261125Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261125_annotation_count.sql'),
    'utf-8'
  );
  const combinedScore20261126Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261126_combined_champion_score.sql'),
    'utf-8'
  );
  const liveScoring20261127Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261127_live_scoring.sql'),
    'utf-8'
  );
  const optionalLottery20261128Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261128_optional_lottery_number.sql'),
    'utf-8'
  );
  const tenantLogo20261129Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261129_tenant_logo.sql'),
    'utf-8'
  );
  const birthDate20261130Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261130_birth_date_lottery_guard.sql'),
    'utf-8'
  );
  const stageLottery20261201Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261201_stage_lottery_manual.sql'),
    'utf-8'
  );
  const liveBranding20261202Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261202_live_branding_settings.sql'),
    'utf-8'
  );
  const lotterySafeupdate20261216Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261216_fix_lottery_manual_safeupdate.sql'),
    'utf-8'
  );
  const revisions20261222Sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261222_revisions.sql'),
    'utf-8'
  );
  const v152Sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261224_v152.sql'), 'utf-8');
  const v160Sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261225_v160.sql'), 'utf-8');
  const v161Sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261230_v161.sql'), 'utf-8');
  const seedSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/seed.sql'), 'utf-8');

  // 36. Honest connection state & schema_missing detection
  const initialConn = getSupabaseConnectionInfo();
  const isConfigured = isSupabaseConfigured();

  setRuntimeSupabaseConnectionState({
    state: 'schema_missing',
    isDatabaseReady: false,
    isAuthenticated: false,
    lastError: 'relation "public.tenants" does not exist'
  });
  const missingSchemaConn = getSupabaseConnectionInfo();

  setRuntimeSupabaseConnectionState({
    state: isConfigured ? 'checking' : 'unconfigured',
    isDatabaseReady: false,
    isAuthenticated: false,
    lastError: null
  });

  assert(
    '36. Supabase Client & Probe: Deteksi jujur konfigurasi & fallback otomatis saat skema SQL belum dijalankan (schema_missing)',
    ((!isConfigured && supabase === null && initialConn.mode === 'local_offline_fallback') ||
      (isConfigured && supabase !== null)) &&
      (!isConfigured || (missingSchemaConn.mode === 'local_offline_fallback' && !missingSchemaConn.isDatabaseReady)),
    `isConfigured: ${isConfigured}, missingSchemaMode: ${missingSchemaConn.mode}`
  );

  // 37. Separation of data service layer & UUID validation guard before upsert/RPC
  const invalidAssessmentSync = supabaseDataService.validateReferences({
    id: 'asm-non-uuid',
    tenant_id: 'tenant-jabar',
    stage_participation_id: 'sp-01'
  });
  const validAssessmentSync = supabaseDataService.validateReferences({
    id: generateUuid(),
    tenant_id: toDeterministicUuid('tenant-jabar'),
    stage_participation_id: toDeterministicUuid('sp-01')
  });

  assert(
    '37. Validasi UUID Referensi: Menolak upsert/RPC jika ID referensi bukan UUID database yang valid',
    invalidAssessmentSync.valid === false &&
      invalidAssessmentSync.invalidFields.length === 3 &&
      validAssessmentSync.valid === true &&
      isValidUuid(toDeterministicUuid('tenant-jabar')),
    `invalidCount: ${invalidAssessmentSync.invalidFields.length}, valid: ${validAssessmentSync.valid}`
  );

  // 38. Seed & Competition Rule Honesty Check (Only Tilawah is marked isVerifiedOfficial = true)
  const tilawahRule = DEFAULT_COMPETITION_RULES['Tilawah'];
  const tahfizhRule = DEFAULT_COMPETITION_RULES['Tahfizh'];
  const fahmilRule = DEFAULT_COMPETITION_RULES['Fahmil'];
  const seniBacaRubric = INITIAL_RUBRIC_VERSIONS.find((r) => r.code === 'RUBRIC-SENI-BACA-2025');
  const tahfizhRubric = INITIAL_RUBRIC_VERSIONS.find((r) => r.code === 'RUBRIC-TAHFIZH-2025');

  assert(
    '38. Kejujuran Aturan & Seed: Hanya cabang Seni Baca (Tilawah) yang ditandai terverifikasi resmi; Tahfizh & Fahmil berstatus template konfigurasi',
    tilawahRule.isVerifiedOfficial === true &&
      tahfizhRule.isVerifiedOfficial === false &&
      fahmilRule.isVerifiedOfficial === false &&
      seniBacaRubric?.isOfficialVerified === true &&
      tahfizhRubric?.isOfficialVerified === false,
    `tilawah: ${tilawahRule.isVerifiedOfficial}, tahfizh: ${tahfizhRule.isVerifiedOfficial}, fahmil: ${fahmilRule.isVerifiedOfficial}, tahfizhRubricVerified: ${tahfizhRubric?.isOfficialVerified}`
  );

  // =========================================================================
  // REAL POSTGRESQL 16 EXECUTION TESTS VIA PGLITE (ISOLATED LOCAL DATABASE)
  // =========================================================================
  const pg = new PGlite();

  try {
    // Bootstrap Supabase-compatible auth schema and roles in isolated PGlite
    await pg.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
      END $$;

      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (
        id UUID PRIMARY KEY,
        email TEXT UNIQUE,
        raw_user_meta_data JSONB DEFAULT '{}'::jsonb
      );

      CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$ LANGUAGE sql STABLE;

      GRANT USAGE ON SCHEMA public TO anon, authenticated;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      GRANT SELECT ON auth.users TO anon, authenticated;
    `);

    // 39. Execute schema.sql, migration, and seed.sql on an empty PostgreSQL 16 database
    let schemaBootSuccess = false;
    let schemaBootError = '';
    try {
      await pg.exec(schemaSql);
      await pg.exec(migrationSql);
      await pg.exec(seedSql);
      // Verify idempotent incremental migrations on top of already-seeded database
      await pg.exec(hardening20261029Sql);
      await pg.exec(provisioning20261030Sql);
      await pg.exec(complete20261109Sql);
      await pg.exec(maqra20261112Sql);
      await pg.exec(isolation20261113Sql);
      await pg.exec(auditFixes20261114Sql);
      await pg.exec(lottery20261115Sql);
      await pg.exec(integrity20261116Sql);
      await pg.exec(flow20261117Sql);
      await pg.exec(siteSettings20261118Sql);
      await pg.exec(realtimeCms20261119Sql);
      await pg.exec(multiBranch20261120Sql);
      await pg.exec(removeLevels20261121Sql);
      await pg.exec(moveMember20261122Sql);
      await pg.exec(questionStage20261123Sql);
      await pg.exec(completionPerField20261124Sql);
      await pg.exec(annotationCount20261125Sql);
      await pg.exec(combinedScore20261126Sql);
      await pg.exec(liveScoring20261127Sql);
      await pg.exec(optionalLottery20261128Sql);
      await pg.exec(tenantLogo20261129Sql);
      await pg.exec(birthDate20261130Sql);
      await pg.exec(stageLottery20261201Sql);
      await pg.exec(liveBranding20261202Sql);
      await pg.exec(lotterySafeupdate20261216Sql);
      await pg.exec(revisions20261222Sql);
      await pg.exec(v152Sql);
      await pg.exec(v160Sql);
      await pg.exec(v161Sql);
      // Data uji lama menyisipkan stage_participations langsung (sebagai superuser) ke babak-babak acak.
      // Flag sesi ini mengizinkan setup tersebut; tes K1 mematikannya secara eksplisit.
      await pg.exec(`SELECT set_config('mtq.rpc_participation_setup', 'true', false);`);
      await pg.exec(`
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
        GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;
      `);
      schemaBootSuccess = true;
    } catch (err: any) {
      schemaBootError = err?.message || String(err);
    }

    const tahfizhFieldsCheck = schemaBootSuccess
      ? await pg.query<{ cnt: string; total_score: string }>(`
          SELECT COUNT(*)::text AS cnt, COALESCE(SUM(max_score), 0)::text AS total_score
          FROM rubric_fields
          WHERE rubric_version_id = '33333333-3333-4333-8333-333333333302';
        `)
      : { rows: [{ cnt: '0', total_score: '0' }] };
    const seniBacaFieldsCheck = schemaBootSuccess
      ? await pg.query<{ cnt: string; total_score: string }>(`
          SELECT COUNT(*)::text AS cnt, COALESCE(SUM(max_score), 0)::text AS total_score
          FROM rubric_fields
          WHERE rubric_version_id = '33333333-3333-4333-8333-333333333301';
        `)
      : { rows: [{ cnt: '0', total_score: '0' }] };

    assert(
      '39. Eksekusi PostgreSQL 16 Nyata (PGlite): schema.sql + migrasi + seed.sql berhasil dieksekusi dari database kosong termasuk rubric_fields lengkap',
      schemaBootSuccess &&
        Number(seniBacaFieldsCheck.rows[0]?.cnt) === 4 &&
        Number(seniBacaFieldsCheck.rows[0]?.total_score) === 100 &&
        Number(tahfizhFieldsCheck.rows[0]?.cnt) === 3 &&
        Number(tahfizhFieldsCheck.rows[0]?.total_score) === 100,
      schemaBootError ||
        `seniBacaFields: ${seniBacaFieldsCheck.rows[0]?.cnt}, tahfizhFields: ${tahfizhFieldsCheck.rows[0]?.cnt}`
    );

    // Exact UUIDs from supabase/seed.sql
    const tenantJabarId = '11111111-1111-4111-8111-111111111101';
    const tenantDkiId = '11111111-1111-4111-8111-111111111102';
    const branchTilawahPutraId = '55555555-5555-4555-8555-555555555501';
    const stagePenyisihanId = '44444444-4444-4444-8444-444444444401';
    const stageFinalId = '44444444-4444-4444-8444-444444444403';
    const rubricSeniBacaId = '33333333-3333-4333-8333-333333333301';
    const kafilahBandungId = '99999999-9999-4999-8999-999999999901';
    const questionPenyisihanId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
    const questionFinalId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04';

    const adminUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb0';
    const judge1UserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
    const judge2UserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
    const unassignedJudgeId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
    const otherTenantJudgeId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

    await pg.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${adminUserId}', 'admin@jabar.mtq.id', '{"name": "H. Ridwan Hakim", "username": "admin_jabar"}'::jsonb),
        ('${judge1UserId}', 'hakim1@jabar.mtq.id', '{"name": "KH. Ahmad Syahid", "username": "hakim_tajwid"}'::jsonb),
        ('${judge2UserId}', 'hakim2@jabar.mtq.id', '{"name": "Dr. Hj. Maria Ulfah", "username": "hakim_lagu"}'::jsonb),
        ('${unassignedJudgeId}', 'hakim3@jabar.mtq.id', '{"name": "Ust. Hakim Cadangan", "username": "hakim_cadangan"}'::jsonb),
        ('${otherTenantJudgeId}', 'hakim@dki.mtq.id', '{"name": "KH. Hakim DKI", "username": "hakim_dki"}'::jsonb)
      ON CONFLICT (id) DO NOTHING;

      -- Trigger on_auth_user_created automatically creates profiles with role = 'judge'.
      -- Promote adminUserId to 'admin' role in profiles and assign tenant_memberships:
      UPDATE profiles SET role = 'admin' WHERE id = '${adminUserId}';

      INSERT INTO tenant_memberships (tenant_id, profile_id, role, judge_category, judge_field, status) VALUES
        ('${tenantJabarId}', '${adminUserId}', 'admin', NULL, NULL, 'Aktif'),
        ('${tenantJabarId}', '${judge1UserId}', 'judge', 'Hakim Tajwid', 'Bidang Tajwid', 'Aktif'),
        ('${tenantJabarId}', '${judge2UserId}', 'judge', 'Hakim Lagu', 'Bidang Suara & Lagu', 'Aktif'),
        ('${tenantJabarId}', '${unassignedJudgeId}', 'judge', 'Hakim Fashahah', 'Bidang Fashahah', 'Aktif'),
        ('${tenantDkiId}', '${otherTenantJudgeId}', 'judge', 'Hakim Tajwid', 'Bidang Tajwid', 'Aktif')
      ON CONFLICT (tenant_id, profile_id) DO NOTHING;
    `);

    // 40. Test RLS Cross-Tenant Isolation & Audit Log Forgery Protection under real `ROLE authenticated`
    let directAuditInsertRejected = false;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${judge1UserId}', true);
        INSERT INTO audit_logs (tenant_id, actor_id, actor_name, action, target, summary, outcome)
        VALUES ('${tenantJabarId}', '${judge1UserId}', 'Fake Actor', 'FAKE_AUDIT_ACTION', 'Target', 'Attempted forgery', 'Success');
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      directAuditInsertRejected = true;
    }

    await pg.exec(`
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${otherTenantJudgeId}', true);
    `);
    const crossTenantKafilahQuery = await pg.query(
      `SELECT id FROM kafilahs WHERE tenant_id = '${tenantJabarId}';`
    );
    await pg.exec('COMMIT;');

    assert(
      '40. Keamanan RLS & Trigger Audit Log: Menolak pemalsuan INSERT audit_logs via Data API & mengisolasi data antar-tenant',
      directAuditInsertRejected && crossTenantKafilahQuery.rows.length === 0,
      `directAuditInsertRejected: ${directAuditInsertRejected}, crossTenantRows: ${crossTenantKafilahQuery.rows.length}`
    );

    // =========================================================================
    // END-TO-END WORKFLOW VIA supabaseDataService BACKED BY REAL PGLITE DB
    // =========================================================================
    let currentAuthUser: { id: string; email: string } | null = {
      id: adminUserId,
      email: 'admin@jabar.mtq.id'
    };
    const faultControl = { forceFailRpc: null as string | null, forceFailTable: null as string | null };
    const adapter = createPgliteSupabaseAdapter(pg, () => currentAuthUser, faultControl);
    supabaseDataService.setTestDatabaseClient(adapter);

    // 41. Login as Admin, verify database connection, and hydrate workspace (including rubrics + fields)
    const connInfo = await supabaseDataService.verifyDatabaseConnection();
    const authProfile = await supabaseDataService.fetchAuthenticatedUserProfile();
    const activeTenantId = authProfile?.memberships[0]?.tenantId || '';
    const hydrationRes = await supabaseDataService.fetchTenantWorkspaceResult(activeTenantId);

    const hydratedSeniBaca = hydrationRes.payload?.rubricVersions?.find(
      (r) => r.code === 'RUBRIC-SENI-BACA-2025'
    );
    const hydratedTahfizh = hydrationRes.payload?.rubricVersions?.find(
      (r) => r.code === 'RUBRIC-TAHFIZH-2025'
    );

    // Also test explicit workspace query error handling (no silent fallback to demo data)
    faultControl.forceFailTable = 'participants';
    const failedHydrationRes = await supabaseDataService.fetchTenantWorkspaceResult(activeTenantId);
    faultControl.forceFailTable = null;

    assert(
      '41. Hidrasi Workspace & Pemetaan Rubrik Nyata: Memuat rubric_versions, rubric_fields, stages, dan competition_rule_configs berdasarkan tenant aktif serta gagal secara eksplisit bila query error',
      connInfo.isDatabaseReady === true &&
        connInfo.isAuthenticated === true &&
        activeTenantId === tenantJabarId &&
        hydrationRes.success === true &&
        (hydrationRes.payload?.rubricVersions?.length || 0) >= 2 &&
        hydratedSeniBaca?.fields.length === 4 &&
        hydratedTahfizh?.fields.length === 3 &&
        hydratedSeniBaca?.isOfficialVerified === true &&
        hydratedTahfizh?.isOfficialVerified === false &&
        failedHydrationRes.success === false &&
        failedHydrationRes.payload === null,
      `ready: ${connInfo.isDatabaseReady}, tenant: ${activeTenantId}, seniBacaFields: ${hydratedSeniBaca?.fields.length}, tahfizhFields: ${hydratedTahfizh?.fields.length}, failedHydrationBlocked: ${!failedHydrationRes.success}`
    );

    // 42. Foreign Key Existence Check before Upsert & Participant + Maqra Assignment Persistence
    const missingFkCheck = await supabaseDataService.verifyDatabaseReferencesExist({
      tenantId: tenantJabarId,
      branchId: '55555555-5555-4555-8555-999999999999' // Non-existent branch UUID
    });

    const participantUuid = generateUuid();
    const penyisihanSpUuid = generateUuid();

    const createPartRes = await supabaseDataService.upsertParticipantWithStage({
      participant: {
        id: participantUuid,
        tenantId: tenantJabarId,
        participantId: 'MTQ-26-101',
        name: 'Muhammad Farhan Al-Farisi',
        gender: 'Putra',
        kafilahId: kafilahBandungId,
        kafilahName: 'Kota Bandung',
        branchId: branchTilawahPutraId,
        branchName: 'Tilawah Dewasa Putra',
        levelName: 'Ulya (Dewasa)',
        lotteryNumber: 'A-101',
        stageName: 'Penyisihan',
        status: 'Menunggu',
        questionId: '',
        assignedMaqra: 'Belum Ditetapkan',
        pageNumber: 282
      },
      stageParticipation: {
        id: penyisihanSpUuid,
        tenantId: tenantJabarId,
        participantId: participantUuid,
        stageId: stagePenyisihanId,
        stageName: 'Penyisihan',
        branchId: branchTilawahPutraId,
        branchName: 'Tilawah Dewasa Putra',
        lotteryNumber: 'A-101',
        questionId: '',
        assignedMaqra: 'Belum Ditetapkan',
        pageNumber: 282,
        status: 'Maqra Belum Ditetapkan'
      }
    });

    const assignMaqraRes = await supabaseDataService.assignMaqraRecord({
      id: generateUuid(),
      tenantId: tenantJabarId,
      stageParticipationId: penyisihanSpUuid,
      questionId: questionPenyisihanId,
      method: 'undian'
    });
    const realAssignedMaqraId = (assignMaqraRes.data as { assignedMaqraId?: string })?.assignedMaqraId || '';

    const dbAssignedMaqraCheck = await pg.query<{ id: string }>(
      `SELECT id FROM assigned_maqras WHERE id = '${realAssignedMaqraId}';`
    );

    assert(
      '42. Relasi FK & Penetapan Maqra: Menolak referensi FK yang tidak ada di DB, menyimpan stage_participations & assigned_maqras, dan mengembalikan ID baris nyata',
      missingFkCheck.valid === false &&
        createPartRes.success === true &&
        assignMaqraRes.success === true &&
        isValidUuid(realAssignedMaqraId) &&
        dbAssignedMaqraCheck.rows.length === 1,
      `missingFkRejected: ${!missingFkCheck.valid}, createPart: ${createPartRes.success} (${createPartRes.message}), maqraId: ${realAssignedMaqraId}`
    );

    // Assign Judge 1 & Judge 2 to Penyisihan Tilawah Putra
    const asg1Res = await supabaseDataService.upsertJudgeAssignment({
      id: generateUuid(),
      tenantId: tenantJabarId,
      stageId: stagePenyisihanId,
      stageName: 'Penyisihan',
      branchId: branchTilawahPutraId,
      branchName: 'Tilawah Dewasa Putra',
      judgeId: judge1UserId,
      judgeName: 'KH. Ahmad Syahid',
      judgeField: 'Bidang Tajwid'
    });
    const asg2Res = await supabaseDataService.upsertJudgeAssignment({
      id: generateUuid(),
      tenantId: tenantJabarId,
      stageId: stagePenyisihanId,
      stageName: 'Penyisihan',
      branchId: branchTilawahPutraId,
      branchName: 'Tilawah Dewasa Putra',
      judgeId: judge2UserId,
      judgeName: 'Dr. Hj. Maria Ulfah',
      judgeField: 'Bidang Suara & Lagu'
    });

    // 43. Unassigned Judge Rejection & Direct Data API Finalization Rejection (RLS + Trigger)
    let unassignedJudgeInsertRejected = false;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${unassignedJudgeId}', true);
        INSERT INTO judge_assessments (
          id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id,
          status, is_locked, final_score
        ) VALUES (
          '${generateUuid()}', '${tenantJabarId}', '${penyisihanSpUuid}', '${realAssignedMaqraId}',
          '${unassignedJudgeId}', '${rubricSeniBacaId}', 'in_progress', false, 95.00
        );
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      unassignedJudgeInsertRejected = true;
    }

    // Switch active user to Judge 1 and save draft assessment via supabaseDataService
    currentAuthUser = { id: judge1UserId, email: 'hakim1@jabar.mtq.id' };
    const judge1AssessmentId = generateUuid();
    const syncDraft1Res = await supabaseDataService.syncAssessmentToRemote(
      {
        id: judge1AssessmentId,
        tenantId: tenantJabarId,
        stageParticipationId: penyisihanSpUuid,
        stageId: stagePenyisihanId,
        stageName: 'Penyisihan',
        participantId: participantUuid,
        judgeId: judge1UserId,
        judgeName: 'KH. Ahmad Syahid',
        judgeField: 'Bidang Tajwid',
        questionId: questionPenyisihanId,
        assignedMaqraId: realAssignedMaqraId,
        rubricVersion: 'RUBRIC-SENI-BACA-2025',
        rubricVersionId: rubricSeniBacaId,
        status: 'in_progress',
        isLocked: false,
        errorCounts: { MKH: 1 },
        deductions: { MKH: 1.0 },
        fieldScores: { TJW: 29, FSH: 28, SUR: 15, LGU: 25 },
        totalDeductions: 3.0,
        finalScore: 97.0,
        annotations: [],
        lastUpdated: '10:00 WIB'
      },
      realAssignedMaqraId
    );

    // 43h. HEMAT EGRESS: simpan berikutnya pada lembar yang sama cukup 1 permintaan (upsert),
    // tanpa memastikan ulang partisipasi babak, maqra, dan referensi lain.
    const countedTables: string[] = [];
    const countingClient = {
      ...adapter,
      from(table: string) {
        countedTables.push(table);
        return (adapter as any).from(table);
      }
    };
    supabaseDataService.setTestDatabaseClient(countingClient as any);
    const draft1Second = await supabaseDataService.syncAssessmentToRemote(
      {
        id: judge1AssessmentId,
        tenantId: tenantJabarId,
        stageParticipationId: penyisihanSpUuid,
        stageId: stagePenyisihanId,
        stageName: 'Penyisihan',
        participantId: participantUuid,
        judgeId: judge1UserId,
        judgeName: 'KH. Ahmad Syahid',
        judgeField: 'Bidang Tajwid',
        questionId: questionPenyisihanId,
        assignedMaqraId: realAssignedMaqraId,
        rubricVersion: 'RUBRIC-SENI-BACA-2025',
        rubricVersionId: rubricSeniBacaId,
        status: 'in_progress',
        isLocked: false,
        errorCounts: { MKH: 1 },
        deductions: { MKH: 1.0 },
        fieldScores: { TJW: 29, FSH: 28, SUR: 15, LGU: 25 },
        totalDeductions: 3.0,
        finalScore: 97.0,
        annotations: [],
        lastUpdated: '10:00 WIB'
      },
      realAssignedMaqraId
    );
    const secondSaveTables = [...countedTables];
    supabaseDataService.setTestDatabaseClient(adapter);
    assert(
      '43h. Hemat egress: simpan kedua lembar yang sama hanya 1 permintaan ke judge_assessments',
      draft1Second.success === true &&
        secondSaveTables.length === 1 &&
        secondSaveTables[0] === 'judge_assessments',
      `success: ${draft1Second.success} (${draft1Second.message}), permintaan: ${JSON.stringify(secondSaveTables)}`
    );

    // Attempt direct Data API UPDATE to set status = 'finalized' without RPC
    let directFinalizeUpdateRejected = false;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${judge1UserId}', true);
        UPDATE judge_assessments
        SET status = 'finalized', is_locked = true
        WHERE id = '${judge1AssessmentId}';
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      directFinalizeUpdateRejected = true;
    }

    assert(
      '43. Proteksi Penugasan Hakim & Larangan Finalisasi Langsung Data API: Hakim tanpa penugasan ditolak, dan hakim tidak dapat mengubah status ke finalized langsung lewat UPDATE biasa',
      asg1Res.success &&
        asg2Res.success &&
        unassignedJudgeInsertRejected &&
        syncDraft1Res.success &&
        directFinalizeUpdateRejected,
      `asg1: ${asg1Res.success}, asg2: ${asg2Res.success}, unassignedRejected: ${unassignedJudgeInsertRejected}, syncDraft1: ${syncDraft1Res.success} (${syncDraft1Res.message}), directFinalizeRejected: ${directFinalizeUpdateRejected}`
    );

    // 44. Official Finalization via RPC + Immutability Lock on Finalized Score + Incomplete Stage Ratification Rejection
    const finalize1Res = await supabaseDataService.finalizeJudgeAssessmentRpc(judge1AssessmentId);

    // 44a. Attempt to modify finalized score as Judge 1 under RLS (`ROLE authenticated`) -> RLS blocks row (final_score remains 97.00)
    await pg.exec(`
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${judge1UserId}', true);
      UPDATE judge_assessments
      SET final_score = 100.00
      WHERE id = '${judge1AssessmentId}';
      COMMIT;
    `);
    const scoreAfterRlsUpdateAttempt = await pg.query<{ final_score: string }>(
      `SELECT final_score::text FROM judge_assessments WHERE id = '${judge1AssessmentId}';`
    );

    // 44b. Attempt direct UPDATE bypassing RLS -> Immutability Trigger raises exception
    let triggerImmutabilityRejected = false;
    try {
      await pg.exec(`
        UPDATE judge_assessments
        SET final_score = 100.00
        WHERE id = '${judge1AssessmentId}';
      `);
    } catch {
      triggerImmutabilityRejected = true;
    }

    // Switch to Admin and try to ratify Penyisihan before Judge 2 has scored -> MUST FAIL
    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    const prematureAdvanceRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: stagePenyisihanId,
      nextStageId: stageFinalId,
      qualifiedParticipantIds: [participantUuid],
      overrideReasons: {},
      rankingsSnapshot: [{ participant_id: participantUuid, final_score: 97.0, rank: 1 }]
    });

    assert(
      '44. RPC Finalisasi Hakim, Kunci Imutabilitas Nilai Final (RLS + Trigger), & Penolakan Pengesahan Babak yang Belum Lengkap',
      finalize1Res.success === true &&
        // Nilai resmi dihitung ulang server dari error_counts {MKH: 1} = 99.00 (nilai klien 97 diabaikan)
        Number(scoreAfterRlsUpdateAttempt.rows[0]?.final_score) === 99 &&
        triggerImmutabilityRejected === true &&
        prematureAdvanceRes.success === false &&
        prematureAdvanceRes.message.includes('belum difinalisasi'),
      `finalize1: ${finalize1Res.success}, scoreUnchanged: ${scoreAfterRlsUpdateAttempt.rows[0]?.final_score}, triggerBlocked: ${triggerImmutabilityRejected}, prematureAdvanceMsg: ${prematureAdvanceRes.message}`
    );

    // 45. Admin Reopen via RPC -> Judge 1 Re-score & Re-finalize -> Judge 2 Finalize -> Admin Advance Penyisihan to Final -> Final Stage Championship Ratification (nextStageId = null)
    const reopenRes = await supabaseDataService.reopenJudgeAssessmentRpc(
      judge1AssessmentId,
      'Koreksi resmi berita acara majelis hakim bidang tajwid'
    );

    // Judge 1 updates score to 96.5 and re-finalizes
    currentAuthUser = { id: judge1UserId, email: 'hakim1@jabar.mtq.id' };
    await supabaseDataService.syncAssessmentToRemote(
      {
        id: judge1AssessmentId,
        tenantId: tenantJabarId,
        stageParticipationId: penyisihanSpUuid,
        stageId: stagePenyisihanId,
        stageName: 'Penyisihan',
        participantId: participantUuid,
        judgeId: judge1UserId,
        judgeName: 'KH. Ahmad Syahid',
        judgeField: 'Bidang Tajwid',
        questionId: questionPenyisihanId,
        assignedMaqraId: realAssignedMaqraId,
        rubricVersion: 'RUBRIC-SENI-BACA-2025',
        rubricVersionId: rubricSeniBacaId,
        status: 'in_progress',
        isLocked: false,
        errorCounts: { MKH: 1, SFT: 1 },
        deductions: { MKH: 1.0, SFT: 0.5 },
        fieldScores: { TJW: 28.5, FSH: 28, SUR: 15, LGU: 25 },
        totalDeductions: 3.5,
        finalScore: 96.5,
        annotations: [],
        lastUpdated: '10:15 WIB'
      },
      realAssignedMaqraId
    );
    const refinalize1Res = await supabaseDataService.finalizeJudgeAssessmentRpc(judge1AssessmentId);

    // Judge 2 creates and finalizes assessment
    currentAuthUser = { id: judge2UserId, email: 'hakim2@jabar.mtq.id' };
    const judge2AssessmentId = generateUuid();
    await supabaseDataService.syncAssessmentToRemote(
      {
        id: judge2AssessmentId,
        tenantId: tenantJabarId,
        stageParticipationId: penyisihanSpUuid,
        stageId: stagePenyisihanId,
        stageName: 'Penyisihan',
        participantId: participantUuid,
        judgeId: judge2UserId,
        judgeName: 'Dr. Hj. Maria Ulfah',
        judgeField: 'Bidang Suara & Lagu',
        questionId: questionPenyisihanId,
        assignedMaqraId: realAssignedMaqraId,
        rubricVersion: 'RUBRIC-SENI-BACA-2025',
        rubricVersionId: rubricSeniBacaId,
        status: 'in_progress',
        isLocked: false,
        errorCounts: {},
        deductions: {},
        fieldScores: { TJW: 30, FSH: 28, SUR: 14.5, LGU: 25 },
        totalDeductions: 2.5,
        finalScore: 97.5,
        annotations: [],
        lastUpdated: '10:20 WIB'
      },
      realAssignedMaqraId
    );
    const finalize2Res = await supabaseDataService.finalizeJudgeAssessmentRpc(judge2AssessmentId);

    // Admin advances Penyisihan -> Final
    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    const advancePenyisihanRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: stagePenyisihanId,
      nextStageId: stageFinalId,
      qualifiedParticipantIds: [participantUuid],
      overrideReasons: {},
      rankingsSnapshot: [{ participant_id: participantUuid, final_score: 97.0, rank: 1 }]
    });
    console.log('advancePenyisihanRes:', advancePenyisihanRes);

    // Verify Final stage participation was created by the RPC in PostgreSQL
    const finalSpQuery = await pg.query<{ id: string }>(`
      SELECT id FROM stage_participations
      WHERE stage_id = '${stageFinalId}' AND participant_id = '${participantUuid}';
    `);
    console.log('finalSpQuery rows:', finalSpQuery.rows);
    const finalSpId = finalSpQuery.rows[0]?.id || '';

    // Assign maqra and judge on Final stage, score, finalize, and ratify Final Championship (nextStageId = null)
    const assignFinalMaqra = await supabaseDataService.assignMaqraRecord({
      id: generateUuid(),
      tenantId: tenantJabarId,
      stageParticipationId: finalSpId,
      questionId: questionFinalId,
      method: 'undian'
    });
    const finalAssignedMaqraId =
      (assignFinalMaqra.data as { assignedMaqraId?: string })?.assignedMaqraId || '';

    await supabaseDataService.upsertJudgeAssignment({
      id: generateUuid(),
      tenantId: tenantJabarId,
      stageId: stageFinalId,
      stageName: 'Final',
      branchId: branchTilawahPutraId,
      branchName: 'Tilawah Dewasa Putra',
      judgeId: judge1UserId,
      judgeName: 'KH. Ahmad Syahid',
      // Satu-satunya hakim babak Final: menilai semua bidang
      judgeField: 'Semua Bidang'
    });

    currentAuthUser = { id: judge1UserId, email: 'hakim1@jabar.mtq.id' };
    const finalAssessmentId = generateUuid();
    await supabaseDataService.syncAssessmentToRemote(
      {
        id: finalAssessmentId,
        tenantId: tenantJabarId,
        stageParticipationId: finalSpId,
        stageId: stageFinalId,
        stageName: 'Final',
        participantId: participantUuid,
        judgeId: judge1UserId,
        judgeName: 'KH. Ahmad Syahid',
        judgeField: 'Bidang Tajwid',
        questionId: questionFinalId,
        assignedMaqraId: finalAssignedMaqraId,
        rubricVersion: 'RUBRIC-SENI-BACA-2025',
        rubricVersionId: rubricSeniBacaId,
        status: 'in_progress',
        isLocked: false,
        errorCounts: {},
        deductions: {},
        fieldScores: { TJW: 29.5, FSH: 28, SUR: 15, LGU: 26 },
        totalDeductions: 1.5,
        finalScore: 98.5,
        annotations: [],
        lastUpdated: '11:00 WIB'
      },
      finalAssignedMaqraId
    );
    await supabaseDataService.finalizeJudgeAssessmentRpc(finalAssessmentId);

    // Test simulated RPC failure first: verify error is returned and Final stage is NOT marked finalized in DB
    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    faultControl.forceFailRpc = 'advance_stage_qualifiers';
    const simulatedFailedFinalAdvance = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: stageFinalId,
      nextStageId: null,
      qualifiedParticipantIds: [participantUuid],
      overrideReasons: {},
      rankingsSnapshot: [{ participant_id: participantUuid, final_score: 98.5, rank: 1 }]
    });
    const finalStageBeforeSuccess = await pg.query<{ is_finalized: boolean }>(
      `SELECT is_finalized FROM stages WHERE id = '${stageFinalId}';`
    );
    faultControl.forceFailRpc = null;

    // Now execute real Final Stage Championship Ratification with nextStageId = null
    const advanceFinalChampionshipRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: stageFinalId,
      nextStageId: null,
      qualifiedParticipantIds: [participantUuid],
      overrideReasons: {},
      rankingsSnapshot: [{ participant_id: participantUuid, final_score: 98.5, rank: 1 }]
    });

    const finalStageAfterSuccess = await pg.query<{ is_finalized: boolean; status: string }>(
      `SELECT is_finalized, status FROM stages WHERE id = '${stageFinalId}';`
    );
    const finalSpAfterSuccess = await pg.query<{ final_score: string; rank: number; is_qualified: boolean }>(
      `SELECT final_score::text, rank, is_qualified FROM stage_participations WHERE id = '${finalSpId}';`
    );
    const auditLogsCheck = await pg.query<{ action: string; summary: string }>(`
      SELECT action, summary FROM audit_logs WHERE tenant_id = '${tenantJabarId}';
    `);
    const auditActions = new Set(auditLogsCheck.rows.map((r) => r.action));
    const hasFinalChampionshipSummary = auditLogsCheck.rows.some((r) =>
      r.summary.includes('Pengesahan resmi hasil kejuaraan babak final')
    );

    assert(
      '45. Alur End-to-End Lengkap di Database Nyata: Reopen oleh Admin, Re-finalisasi, Pelolosan Penyisihan -> Final, Pengesahan Babak Final (nextStageId = null), & Penanganan Kegagalan RPC',
      reopenRes.success === true &&
        refinalize1Res.success === true &&
        finalize2Res.success === true &&
        advancePenyisihanRes.success === true &&
        isValidUuid(finalSpId) &&
        simulatedFailedFinalAdvance.success === false &&
        finalStageBeforeSuccess.rows[0]?.is_finalized === false &&
        advanceFinalChampionshipRes.success === true &&
        finalStageAfterSuccess.rows[0]?.is_finalized === true &&
        finalStageAfterSuccess.rows[0]?.status === 'Selesai' &&
        // Server menghitung ulang dari error_counts kosong = 100.00 (nilai klien 98.5 diabaikan)
        Number(finalSpAfterSuccess.rows[0]?.final_score) === 100 &&
        finalSpAfterSuccess.rows[0]?.rank === 1 &&
        auditActions.has('ASSESSMENT_FINALIZED') &&
        auditActions.has('ASSESSMENT_REOPENED') &&
        auditActions.has('STAGE_FINALIZED') &&
        hasFinalChampionshipSummary,
      `reopen: ${reopenRes.success}, advancePenyisihan: ${advancePenyisihanRes.success}, simulatedFailBlocked: ${
        !simulatedFailedFinalAdvance.success && !finalStageBeforeSuccess.rows[0]?.is_finalized
      }, finalChampionship: ${advanceFinalChampionshipRes.success} (${advanceFinalChampionshipRes.message || ''}), auditActions: ${Array.from(auditActions).join(',')}`
    );

    // =========================================================================
    // 46. P0 SECURITY: Stage Ratification Bypass Blocked (Direct UPDATE on stages)
    // =========================================================================
    const stageSemifinalId = '44444444-4444-4444-8444-444444444402';
    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    const createSemiStageRes = await supabaseDataService.upsertStage({
      id: stageSemifinalId,
      tenantId: tenantJabarId,
      branchId: branchTilawahPutraId,
      branchName: 'Tilawah Dewasa Putra',
      name: 'Semifinal',
      order: 2,
      qualificationQuota: 3,
      qualificationMethod: 'top_n',
      status: 'Aktif',
      isFinalized: false
    });
    let directStageFinalizeBlocked = false;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        UPDATE stages
        SET is_finalized = true, status = 'Selesai'
        WHERE id = '${stageSemifinalId}';
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      directStageFinalizeBlocked = true;
    }

    const semifinalAfterBypassAttempt = await pg.query<{ is_finalized: boolean; status: string }>(
      `SELECT is_finalized, status FROM stages WHERE id = '${stageSemifinalId}';`
    );

    assert(
      '46. P0 Keamanan Babak: Menolak bypass pengesahan babak melalui UPDATE langsung pada tabel stages (is_finalized / status Selesai)',
      createSemiStageRes.success === true &&
        directStageFinalizeBlocked === true &&
        semifinalAfterBypassAttempt.rows[0]?.is_finalized === false &&
        semifinalAfterBypassAttempt.rows[0]?.status !== 'Selesai',
      `createStage: ${createSemiStageRes.success}, directStageFinalizeBlocked: ${directStageFinalizeBlocked}, is_finalized: ${semifinalAfterBypassAttempt.rows[0]?.is_finalized}`
    );

    // =========================================================================
    // 47. P0 SECURITY: Snapshot Insert Bypass Blocked (Direct INSERT on stage_result_snapshots)
    // =========================================================================
    let directSnapshotInsertBlocked = false;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        INSERT INTO stage_result_snapshots (tenant_id, stage_id, branch_id, quota, tie_break_rule_used, finalized_by, rankings_snapshot)
        VALUES ('${tenantJabarId}', '${stageSemifinalId}', '${branchTilawahPutraId}', 3, 'highest_tajwid', '${adminUserId}', '[]'::jsonb);
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      directSnapshotInsertBlocked = true;
    }

    assert(
      '47. P0 Keamanan Snapshot Hasil: Menolak INSERT langsung ke stage_result_snapshots di luar transaksi RPC advance_stage_qualifiers',
      directSnapshotInsertBlocked === true,
      `directSnapshotInsertBlocked: ${directSnapshotInsertBlocked}`
    );

    // =========================================================================
    // 48. P0 SECURITY: Server-Authoritative Score Calculation & Out-of-Quota Override Enforcement
    // =========================================================================
    // Verify that Penyisihan stage snapshot & participation stored the server-computed average (96.5 + 97.5)/2 = 97.00
    const penyisihanSpScoreCheck = await pg.query<{ final_score: string; rank: number }>(
      `SELECT final_score::text, rank FROM stage_participations WHERE id = '${penyisihanSpUuid}';`
    );
    const penyisihanSnapshotCheck = await pg.query<{ rankings_snapshot: Array<{ final_score: number; rank: number }> }>(
      `SELECT rankings_snapshot FROM stage_result_snapshots WHERE stage_id = '${stagePenyisihanId}' ORDER BY created_at DESC LIMIT 1;`
    );
    const snapshotFirstEntry = penyisihanSnapshotCheck.rows[0]?.rankings_snapshot?.[0];

    assert(
      '48. P0 Integritas Nilai & Ranking Server-Authoritative: advance_stage_qualifiers menghitung rata-rata nilai murni dari tabel judge_assessments di PostgreSQL',
      // Rata-rata nilai resmi server: hakim 1 {MKH:1, SFT:1} = 98.50, hakim 2 {} = 100.00 -> 99.25
      Number(penyisihanSpScoreCheck.rows[0]?.final_score) === 99.25 &&
        penyisihanSpScoreCheck.rows[0]?.rank === 1 &&
        Number(snapshotFirstEntry?.final_score) === 99.25 &&
        Number(snapshotFirstEntry?.rank) === 1,
      `spScore: ${penyisihanSpScoreCheck.rows[0]?.final_score}, snapshotScore: ${snapshotFirstEntry?.final_score}`
    );

    // =========================================================================
    // 49. P1 SECURITY: Profile Self-Role Escalation Blocked & is_assigned_judge Caller Restriction
    // =========================================================================
    let selfRoleEscalationBlocked = false;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${judge1UserId}', true);
        UPDATE profiles SET role = 'superadmin' WHERE id = '${judge1UserId}';
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      selfRoleEscalationBlocked = true;
    }

    const judgeRoleAfterEscalationAttempt = await pg.query<{ role: string }>(
      `SELECT role FROM profiles WHERE id = '${judge1UserId}';`
    );

    // Unassigned judge probing another judge's assignment via is_assigned_judge() must return false
    await pg.exec(`
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${unassignedJudgeId}', true);
    `);
    const probeOtherJudgeRes = await pg.query<{ allowed: boolean }>(
      `SELECT is_assigned_judge('${tenantJabarId}'::uuid, '${penyisihanSpUuid}'::uuid, '${judge1UserId}'::uuid) AS allowed;`
    );
    await pg.exec('COMMIT;');

    assert(
      '49. P1 Proteksi Eskalasi Role & Pembatasan Helper SECURITY DEFINER: Menolak perubahan role ke superadmin & membatasi pemanggilan is_assigned_judge lintas pengguna',
      (selfRoleEscalationBlocked || judgeRoleAfterEscalationAttempt.rows[0]?.role === 'judge') &&
        judgeRoleAfterEscalationAttempt.rows[0]?.role === 'judge' &&
        probeOtherJudgeRes.rows[0]?.allowed === false,
      `roleRemainedJudge: ${judgeRoleAfterEscalationAttempt.rows[0]?.role}, probeAllowed: ${probeOtherJudgeRes.rows[0]?.allowed}`
    );

    // =========================================================================
    // 50. P1 COMPLETE CRUD & MUSHAF ANNOTATION PERSISTENCE
    // =========================================================================
    // Create a draft assessment on Semifinal with Mushaf annotations and verify persistence + hydration
    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    const semifinalSpUuid = generateUuid();
    await supabaseDataService.upsertParticipantWithStage({
      participant: {
        id: participantUuid,
        tenantId: tenantJabarId,
        participantId: 'MTQ-26-101',
        name: 'Muhammad Farhan Al-Farisi (Updated)',
        gender: 'Putra',
        kafilahId: kafilahBandungId,
        kafilahName: 'Kota Bandung',
        branchId: branchTilawahPutraId,
        branchName: 'Tilawah Dewasa Putra',
        levelName: 'Ulya (Dewasa)',
        lotteryNumber: 'A-101',
        stageName: 'Semifinal',
        status: 'Menunggu',
        questionId: '',
        assignedMaqra: 'Belum Ditetapkan',
        pageNumber: 282
      },
      stageParticipation: {
        id: semifinalSpUuid,
        tenantId: tenantJabarId,
        participantId: participantUuid,
        stageId: stageSemifinalId,
        stageName: 'Semifinal',
        branchId: branchTilawahPutraId,
        branchName: 'Tilawah Dewasa Putra',
        lotteryNumber: 'A-101',
        questionId: '',
        assignedMaqra: 'Belum Ditetapkan',
        pageNumber: 282,
        status: 'Maqra Belum Ditetapkan'
      }
    });

    const assignSemiMaqra = await supabaseDataService.assignMaqraRecord({
      id: generateUuid(),
      tenantId: tenantJabarId,
      stageParticipationId: semifinalSpUuid,
      questionId: questionPenyisihanId,
      method: 'manual'
    });
    const semiAssignedMaqraId =
      (assignSemiMaqra.data as { assignedMaqraId?: string })?.assignedMaqraId || '';

    const semiAsgId = generateUuid();
    await supabaseDataService.upsertJudgeAssignment({
      id: semiAsgId,
      tenantId: tenantJabarId,
      stageId: stageSemifinalId,
      stageName: 'Semifinal',
      branchId: branchTilawahPutraId,
      branchName: 'Tilawah Dewasa Putra',
      judgeId: judge1UserId,
      judgeName: 'KH. Ahmad Syahid',
      judgeField: 'Bidang Tajwid'
    });

    // Save Mushaf annotations as Judge 1
    currentAuthUser = { id: judge1UserId, email: 'hakim1@jabar.mtq.id' };
    const semiAssessmentId = generateUuid();
    const sampleAnnotations = [
      {
        id: 'ann-01',
        tool: 'pen' as const,
        color: '#ef4444',
        size: 3,
        page: 282,
        points: [
          { x: 0.25, y: 0.45 },
          { x: 0.35, y: 0.55 }
        ]
      }
    ];
    const syncAnnotationRes = await supabaseDataService.syncAssessmentToRemote(
      {
        id: semiAssessmentId,
        tenantId: tenantJabarId,
        stageParticipationId: semifinalSpUuid,
        stageId: stageSemifinalId,
        stageName: 'Semifinal',
        participantId: participantUuid,
        judgeId: judge1UserId,
        judgeName: 'KH. Ahmad Syahid',
        judgeField: 'Bidang Tajwid',
        questionId: questionPenyisihanId,
        assignedMaqraId: semiAssignedMaqraId,
        rubricVersion: 'RUBRIC-SENI-BACA-2025',
        rubricVersionId: rubricSeniBacaId,
        status: 'in_progress',
        isLocked: false,
        errorCounts: { MKH: 1 },
        deductions: { MKH: 1.0 },
        fieldScores: { TJW: 29, FSH: 28, SUR: 15, LGU: 25 },
        totalDeductions: 3.0,
        finalScore: 97.0,
        annotations: sampleAnnotations,
        note: 'Catatan tajwid halaman 282',
        lastUpdated: '11:30 WIB'
      },
      semiAssignedMaqraId
    );

    const dbAnnotationQuery = await pg.query<{ annotations: any[] }>(
      `SELECT annotations FROM judge_assessments WHERE id = '${semiAssessmentId}';`
    );

    // 50e. HEMAT EGRESS TAHAP 2: muat penuh tanpa coretan; coretan diunduh saat dibutuhkan; simpan tanpa
    // coretan yang belum termuat TIDAK menghapus coretan di database.
    const egWorkspace = await supabaseDataService.fetchTenantWorkspaceResult(tenantJabarId);
    const egSheet = egWorkspace.payload?.assessments.find((a) => a.id === semiAssessmentId);
    const egLoadedFromWorkspace = Boolean(
      egSheet && egSheet.annotationsLoaded === false && egSheet.annotations.length === 0 && egSheet.annotationCount === 1
    );
    const egSaveWithoutAnnotations = await supabaseDataService.syncAssessmentToRemote(
      { ...(egSheet as any), errorCounts: { MKH: 2 }, totalDeductions: 4.0, finalScore: 96.0, judgeName: 'KH. Ahmad Syahid' },
      semiAssignedMaqraId
    );
    const egAfterSave = await pg.query<{ annotation_count: number; error_counts: any }>(
      `SELECT annotation_count, error_counts FROM judge_assessments WHERE id = '${semiAssessmentId}';`
    );
    const egFetched = await supabaseDataService.fetchAssessmentAnnotations([semiAssessmentId]);
    assert(
      '50e. Hemat egress tahap 2: muat penuh tanpa coretan, simpan tidak menghapus coretan, coretan diunduh sesuai kebutuhan',
      egWorkspace.success === true &&
        egLoadedFromWorkspace &&
        egSaveWithoutAnnotations.success === true &&
        Number(egAfterSave.rows[0]?.annotation_count) === 1 &&
        Number(egAfterSave.rows[0]?.error_counts?.MKH) === 2 &&
        egFetched.success === true &&
        (egFetched.annotationsById[semiAssessmentId] || []).length === 1 &&
        egFetched.annotationsById[semiAssessmentId]?.[0]?.id === 'ann-01',
      `workspace: ${egWorkspace.success}, sheet: ${JSON.stringify({ loaded: egSheet?.annotationsLoaded, n: egSheet?.annotations?.length, count: egSheet?.annotationCount })}, save: ${egSaveWithoutAnnotations.success} (${egSaveWithoutAnnotations.message}), dbCount: ${egAfterSave.rows[0]?.annotation_count}, fetched: ${JSON.stringify(egFetched)}`
    );

    // Kembalikan lembar ke keadaan semula agar tes berikutnya (55) tidak terpengaruh
    await pg.exec(
      `UPDATE judge_assessments SET error_counts = '{"MKH": 1}'::jsonb, total_deductions = 3.00, final_score = 97.00 WHERE id = '${semiAssessmentId}';`
    );

    const egSnapshot = (egWorkspace.payload?.stageSnapshots || [])[0];
    const egSnapRankings = egSnapshot ? await supabaseDataService.fetchStageSnapshotRankings(egSnapshot.id) : null;
    assert(
      '50f. Hemat egress tahap 2: snapshot hasil babak dimuat tanpa daftar peringkat, lalu diunduh saat dibutuhkan',
      Boolean(egSnapshot) &&
        egSnapshot!.rankingsLoaded === false &&
        egSnapshot!.rankings.length === 0 &&
        egSnapRankings?.success === true &&
        (egSnapRankings?.rankings || []).length > 0,
      `snapshot: ${JSON.stringify(egSnapshot ? { loaded: egSnapshot.rankingsLoaded, n: egSnapshot.rankings.length } : null)}, fetched: ${egSnapRankings?.success} (${egSnapRankings?.rankings?.length})`
    );

    // Test Admin CRUD operations (Level, ErrorCategory, User Provisioning RPC)
    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    const newLevelId = generateUuid();
    const levelCrudRes = await supabaseDataService.upsertLevel(tenantJabarId, {
      id: newLevelId,
      tenantId: tenantJabarId,
      code: 'TST-LVL',
      name: 'Jenjang Uji',
      description: 'Deskripsi uji',
      status: 'Aktif'
    });
    const deleteLevelRes = await supabaseDataService.deleteLevel(tenantJabarId, newLevelId);

    const errorCatCrudRes = await supabaseDataService.upsertErrorCategory({
      id: generateUuid(),
      tenantId: tenantJabarId,
      code: 'TST-ERR',
      name: 'Kategori Kesalahan Uji',
      scope: 'Tajwid',
      defaultDeduction: 1.5,
      methodType: 'Pengurangan tetap',
      status: 'Aktif',
      order: 99
    });

    const userProvisionRes = await supabaseDataService.upsertUserAndMembership({
      tenantId: tenantJabarId,
      user: {
        id: unassignedJudgeId,
        tenantId: tenantJabarId,
        username: 'hakim_cadangan_updated',
        name: 'Ust. Hakim Cadangan (Diperbarui)',
        email: 'hakim3@jabar.mtq.id',
        role: 'judge',
        judgeCategory: 'Hakim Tajwid',
        judgeField: 'Bidang Tajwid',
        status: 'Aktif'
      }
    });

    assert(
      '50. P1 Persistensi Anotasi Mushaf & Operasi CRUD Lengkap: Menyimpan anotasi Mushaf (JSONB), master jenjang, kategori kesalahan, dan manajemen pengguna via RPC secara persisten di PostgreSQL',
      syncAnnotationRes.success === true &&
        Array.isArray(dbAnnotationQuery.rows[0]?.annotations) &&
        dbAnnotationQuery.rows[0]?.annotations.length === 1 &&
        dbAnnotationQuery.rows[0]?.annotations[0]?.id === 'ann-01' &&
        levelCrudRes.success === true &&
        deleteLevelRes.success === true &&
        errorCatCrudRes.success === true &&
        userProvisionRes.success === true,
      `syncAnn: ${syncAnnotationRes.success}, annLen: ${dbAnnotationQuery.rows[0]?.annotations?.length}, levelCrud: ${levelCrudRes.success}, deleteLevel: ${deleteLevelRes.success}, errCat: ${errorCatCrudRes.success}, userRpc: ${userProvisionRes.success} (${userProvisionRes.message})`
    );

    // =========================================================================
    // 51. P0 FAIL-CLOSED ACCESS GATE (PRODUCTION & LIVE MODE)
    // =========================================================================
    const baseConnectedInfo = {
      isConfigured: true,
      state: 'connected_authenticated' as const,
      mode: 'supabase_live' as const,
      isDatabaseReady: true,
      isAuthenticated: true,
      endpointHost: 'project.supabase.co',
      statusLabel: 'Terhubung',
      lastError: null
    };
    const validAuthProfile = {
      authUserId: adminUserId,
      globalRole: 'admin' as const,
      hasProfileRow: true,
      inactiveMembershipsCount: 0,
      memberships: [{ tenantId: tenantJabarId, role: 'admin', status: 'Aktif' }]
    };

    const gateUnconfigured = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: {
        ...baseConnectedInfo,
        isConfigured: false,
        state: 'unconfigured',
        isDatabaseReady: false,
        isAuthenticated: false
      },
      authenticatedProfile: null
    });
    const gateChecking = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: {
        ...baseConnectedInfo,
        state: 'checking',
        isDatabaseReady: false,
        isAuthenticated: false
      },
      authenticatedProfile: null
    });
    const gateSchemaMissing = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: {
        ...baseConnectedInfo,
        state: 'schema_missing',
        isDatabaseReady: false
      },
      authenticatedProfile: null
    });
    const gateConnError = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: {
        ...baseConnectedInfo,
        state: 'connection_error',
        isDatabaseReady: false
      },
      authenticatedProfile: validAuthProfile
    });
    const gateUnauthenticated = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: {
        ...baseConnectedInfo,
        state: 'connected_unauthenticated',
        isAuthenticated: false
      },
      authenticatedProfile: null
    });
    const gateQueryError = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: baseConnectedInfo,
      authenticatedProfile: {
        ...validAuthProfile,
        hasProfileRow: false,
        verificationError: 'Timeout querying profiles'
      }
    });
    const gateProfileMissing = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: baseConnectedInfo,
      authenticatedProfile: {
        ...validAuthProfile,
        hasProfileRow: false,
        memberships: []
      }
    });
    const gateMembershipEmpty = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: baseConnectedInfo,
      authenticatedProfile: {
        ...validAuthProfile,
        memberships: []
      }
    });
    const gateMembershipInactive = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: baseConnectedInfo,
      authenticatedProfile: {
        ...validAuthProfile,
        inactiveMembershipsCount: 1,
        memberships: [{ tenantId: tenantJabarId, role: 'admin', status: 'Nonaktif' }]
      }
    });
    const gateHydrationError = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: baseConnectedInfo,
      authenticatedProfile: validAuthProfile,
      dataSourceMode: 'supabase_error',
      workspaceError: 'Failed to load workspace'
    });
    const gateAuthorized = evaluateWorkspaceAccessGate({
      isOfflineDemoSimulation: false,
      connectionInfo: baseConnectedInfo,
      authenticatedProfile: validAuthProfile,
      dataSourceMode: 'supabase_live',
      workspaceError: null
    });

    assert(
      '51. P0 Fail-Closed Access Gate: Menolak akses tanpa autentikasi pada seluruh kondisi gagal (unconfigured, schema_missing, error, unauthenticated, profile_missing, membership_empty, membership_inactive, query_error, hydration_error)',
      !gateUnconfigured.isAuthorized &&
        gateUnconfigured.reason === 'supabase_unconfigured' &&
        !gateChecking.isAuthorized &&
        gateChecking.reason === 'connection_checking' &&
        !gateSchemaMissing.isAuthorized &&
        gateSchemaMissing.reason === 'schema_missing' &&
        !gateConnError.isAuthorized &&
        gateConnError.reason === 'connection_error' &&
        !gateUnauthenticated.isAuthorized &&
        gateUnauthenticated.reason === 'unauthenticated' &&
        !gateQueryError.isAuthorized &&
        gateQueryError.reason === 'query_error' &&
        !gateProfileMissing.isAuthorized &&
        gateProfileMissing.reason === 'profile_missing' &&
        !gateMembershipEmpty.isAuthorized &&
        gateMembershipEmpty.reason === 'membership_empty' &&
        !gateMembershipInactive.isAuthorized &&
        gateMembershipInactive.reason === 'membership_inactive' &&
        !gateHydrationError.isAuthorized &&
        gateHydrationError.reason === 'workspace_hydration_error' &&
        gateAuthorized.isAuthorized &&
        gateAuthorized.reason === null,
      `unconf: ${gateUnconfigured.reason}, unauth: ${gateUnauthenticated.reason}, profMissing: ${gateProfileMissing.reason}, auth: ${gateAuthorized.isAuthorized}`
    );

    // =========================================================================
    // 52. P0 FIRST SUPERADMIN BOOTSTRAP & SECOND-BOOTSTRAP LOCK
    // =========================================================================
    const bootstrapUserId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
    const secondCandidateId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
    await pg.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${bootstrapUserId}', 'superadmin@nasional.mtq.id', '{"name": "Dr. H. Superadmin Utama", "username": "superadmin_utama"}'::jsonb),
        ('${secondCandidateId}', 'second@nasional.mtq.id', '{"name": "Kandidat Kedua", "username": "kandidat_dua"}'::jsonb)
      ON CONFLICT (id) DO NOTHING;
    `);

    // Ensure 0 superadmins exist before bootstrap
    const preSuperadminCount = await pg.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM profiles WHERE role = 'superadmin';`
    );

    // Bootstrap first superadmin as authenticated bootstrapUserId
    currentAuthUser = { id: bootstrapUserId, email: 'superadmin@nasional.mtq.id' };
    const firstBootstrapRes = await supabaseDataService.bootstrapFirstSuperadmin({
      targetEmail: 'superadmin@nasional.mtq.id',
      initialTenantId: tenantJabarId
    });

    // Attempt second bootstrap from another user — MUST FAIL with BOOTSTRAP_LOCKED
    currentAuthUser = { id: secondCandidateId, email: 'second@nasional.mtq.id' };
    const secondBootstrapRes = await supabaseDataService.bootstrapFirstSuperadmin({
      targetEmail: 'second@nasional.mtq.id',
      initialTenantId: tenantJabarId
    });

    // Verify audit log entry INITIAL_SUPERADMIN_BOOTSTRAPPED exists and cannot be spoofed via append_admin_audit_log
    const bootstrapAuditCheck = await pg.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM audit_logs WHERE action = 'INITIAL_SUPERADMIN_BOOTSTRAPPED' AND actor_id = '${bootstrapUserId}';`
    );

    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    const spoofBootstrapAuditRes = await adapter.rpc('append_admin_audit_log', {
      p_tenant_id: tenantJabarId,
      p_action: 'INITIAL_SUPERADMIN_BOOTSTRAPPED',
      p_target: 'Spoofed Superadmin',
      p_summary: 'Attempted to spoof bootstrap log'
    });

    assert(
      '52. P0 Bootstrap Superadmin Pertama Sekali Pakai: Berhasil saat belum ada superadmin, mencatat INITIAL_SUPERADMIN_BOOTSTRAPPED di audit_logs, dan menolak percobaan bootstrap kedua maupun pemalsuan log',
      Number(preSuperadminCount.rows[0]?.cnt) === 0 &&
        firstBootstrapRes.success === true &&
        secondBootstrapRes.success === false &&
        Number(bootstrapAuditCheck.rows[0]?.cnt) === 1 &&
        spoofBootstrapAuditRes.error !== null,
      `firstBootstrap: ${firstBootstrapRes.success} (${firstBootstrapRes.message}), secondBootstrap: ${secondBootstrapRes.success} (${secondBootstrapRes.message}), auditCnt: ${bootstrapAuditCheck.rows[0]?.cnt}, spoofErr: ${spoofBootstrapAuditRes.error?.message}`
    );

    // =========================================================================
    // 53. P0 EMAIL-BASED ACCOUNT PROVISIONING & PARTIAL FAILURE RECOVERY
    // =========================================================================
    const invitedAuthUserId = 'ffffffff-ffff-4fff-8fff-fffffffffff1';
    await pg.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${invitedAuthUserId}', 'hakim.baru@jabar.mtq.id', '{"name": "KH. Hakim Baru", "username": "hakim_baru"}'::jsonb)
      ON CONFLICT (id) DO NOTHING;
    `);

    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    // Simulate admin provisioning a user whose auth.users row exists (e.g., created by invite or partial failure)
    // using a synthetic local ID that does NOT match invitedAuthUserId: RPC must resolve by email!
    const syntheticFrontendId = 'usr-local-temp-999';
    const provisionByEmailRes = await supabaseDataService.upsertUserAndMembership({
      tenantId: tenantJabarId,
      user: {
        id: syntheticFrontendId,
        tenantId: tenantJabarId,
        username: 'hakim_baru',
        name: 'KH. Hakim Baru, M.Ag',
        email: 'hakim.baru@jabar.mtq.id',
        role: 'judge',
        judgeCategory: 'Hakim 3',
        judgeField: 'Bidang Suara',
        status: 'Aktif'
      }
    });

    // Retry the exact same provisioning call — must be idempotent without duplicating profiles or memberships
    const retryProvisionByEmailRes = await supabaseDataService.upsertUserAndMembership({
      tenantId: tenantJabarId,
      user: {
        id: syntheticFrontendId,
        tenantId: tenantJabarId,
        username: 'hakim_baru',
        name: 'KH. Hakim Baru, M.Ag (Retry Updated)',
        email: 'hakim.baru@jabar.mtq.id',
        role: 'judge',
        judgeCategory: 'Hakim 3',
        judgeField: 'Bidang Suara & Lagu',
        status: 'Aktif'
      }
    });

    const resolvedProfileCheck = await pg.query<{ id: string; name: string; cnt: string }>(
      `SELECT id::text, name, (SELECT COUNT(*)::text FROM tenant_memberships WHERE profile_id = '${invitedAuthUserId}' AND tenant_id = '${tenantJabarId}') AS cnt FROM profiles WHERE id = '${invitedAuthUserId}';`
    );

    // Tenant admin attempting to escalate a user to superadmin via upsert_tenant_member_profile MUST FAIL
    const adminEscalateToSuperadmin = await adapter.rpc('upsert_tenant_member_profile', {
      p_tenant_id: tenantJabarId,
      p_profile_id: invitedAuthUserId,
      p_username: 'hakim_baru',
      p_name: 'Escalated Superadmin',
      p_email: 'hakim.baru@jabar.mtq.id',
      p_role: 'superadmin',
      p_judge_category: null,
      p_judge_field: null,
      p_status: 'Aktif'
    });

    assert(
      '53. P0 Provisioning Akun Berbasis Email & Pemulihan Kegagalan Parsial: Menautkan auth.users berdasarkan email secara idempoten saat retry tanpa duplikasi dan menolak eskalasi ke superadmin oleh admin tenant',
      provisionByEmailRes.success === true &&
        provisionByEmailRes.data?.profileId === invitedAuthUserId &&
        retryProvisionByEmailRes.success === true &&
        resolvedProfileCheck.rows[0]?.id === invitedAuthUserId &&
        resolvedProfileCheck.rows[0]?.name === 'KH. Hakim Baru, M.Ag (Retry Updated)' &&
        Number(resolvedProfileCheck.rows[0]?.cnt) === 1 &&
        adminEscalateToSuperadmin.error !== null,
      `provSuccess: ${provisionByEmailRes.success}, resolvedId: ${provisionByEmailRes.data?.profileId}, retrySuccess: ${retryProvisionByEmailRes.success}, membershipCnt: ${resolvedProfileCheck.rows[0]?.cnt}, escalateErr: ${adminEscalateToSuperadmin.error?.message}`
    );

    // =========================================================================
    // 54. P0 PASSWORD RESET & REDIRECT URL VALIDATION
    // =========================================================================
    const validHttpsRedirect = supabaseDataService.validateRedirectUrl('https://mtq-nasional.id/reset');
    const validLocalRedirect = supabaseDataService.validateRedirectUrl('http://localhost:3000/');
    const invalidHttpExternalRedirect = supabaseDataService.validateRedirectUrl('http://evil-phishing.com/steal');
    const invalidProtocolRedirect = supabaseDataService.validateRedirectUrl('javascript:alert(1)');

    const badEmailReset = await supabaseDataService.requestPasswordReset(
      'bukan-email',
      'https://mtq-nasional.id'
    );
    const badRedirectReset = await supabaseDataService.requestPasswordReset(
      'admin@jabar.mtq.id',
      'http://insecure-external.org/reset'
    );
    const validPasswordResetReq = await supabaseDataService.requestPasswordReset(
      'admin@jabar.mtq.id',
      'https://mtq-nasional.id'
    );

    const shortPasswordUpdate = await supabaseDataService.updatePasswordWithRecoverySession('12345');
    const validPasswordUpdate = await supabaseDataService.updatePasswordWithRecoverySession('SandiBaruAman2026!');

    assert(
      '54. P0 Alur Reset Kata Sandi & Validasi Redirect Aman: Menolak URL redirect eksternal non-HTTPS, menolak email tidak valid/sandi pendek, dan memproses pemulihan kata sandi secara aman',
      validHttpsRedirect.valid === true &&
        validLocalRedirect.valid === true &&
        invalidHttpExternalRedirect.valid === false &&
        invalidProtocolRedirect.valid === false &&
        badEmailReset.success === false &&
        badRedirectReset.success === false &&
        validPasswordResetReq.success === true &&
        shortPasswordUpdate.success === false &&
        validPasswordUpdate.success === true,
      `httpsValid: ${validHttpsRedirect.valid}, httpExtValid: ${invalidHttpExternalRedirect.valid}, validReset: ${validPasswordResetReq.success}, validPassUpdate: ${validPasswordUpdate.success}`
    );

    // =========================================================================
    // 55. P1 AUTOSAVE PERSISTENCE FAILURE DETECTION (NO FALSE SAVED CLAIM)
    // =========================================================================
    const failingAssessmentClient = createPgliteSupabaseAdapter(
      pg,
      () => ({ id: judge1UserId, email: 'hakim1@jabar.mtq.id' }),
      { forceFailTable: 'judge_assessments' }
    );
    supabaseDataService.setTestDatabaseClient(failingAssessmentClient);

    const failedAutosaveRes = await supabaseDataService.syncAssessmentToRemote(
      {
        id: semiAssessmentId,
        tenantId: tenantJabarId,
        stageParticipationId: semifinalSpUuid,
        stageId: stageSemifinalId,
        stageName: 'Semifinal',
        participantId: participantUuid,
        judgeId: judge1UserId,
        judgeName: 'KH. Ahmad Syahid',
        judgeField: 'Bidang Tajwid',
        questionId: questionPenyisihanId,
        assignedMaqraId: semiAssignedMaqraId,
        rubricVersion: 'RUBRIC-SENI-BACA-2025',
        rubricVersionId: rubricSeniBacaId,
        status: 'in_progress',
        isLocked: false,
        errorCounts: { MKH: 3 },
        deductions: { MKH: 3.0 },
        fieldScores: { TJW: 27, FSH: 28, SUR: 15, LGU: 25 },
        totalDeductions: 5.0,
        finalScore: 95.0,
        annotations: sampleAnnotations,
        note: 'Percobaan simpan saat jaringan gagal',
        lastUpdated: '11:35 WIB'
      },
      semiAssignedMaqraId
    );

    // Restore working client and verify database still holds the previous valid score (97.0)
    supabaseDataService.setTestDatabaseClient(adapter);
    const scoreAfterFailedAutosave = await pg.query<{ final_score: string }>(
      `SELECT final_score::text FROM judge_assessments WHERE id = '${semiAssessmentId}';`
    );

    assert(
      '55. P1 Kejujuran Status Autosave & Rollback Saat Gagal: Menolak klaim tersimpan saat operasi database gagal dan menjaga konsistensi skor di database',
      failedAutosaveRes.success === false &&
        Boolean(failedAutosaveRes.message) &&
        Number(scoreAfterFailedAutosave.rows[0]?.final_score) === 97,
      `failedAutosaveSuccess: ${failedAutosaveRes.success}, msg: ${failedAutosaveRes.message}, dbScore: ${scoreAfterFailedAutosave.rows[0]?.final_score}`
    );

    // =========================================================================
    // 56. P0 SIGN-UP AKUN BARU, INPUT KATA SANDI ADMIN, & SINKRONISASI TABEL PROFILES MURNI
    // =========================================================================
    const selfSignUpRes = await supabaseDataService.signUpNewUser({
      name: 'Ustadz Pendaftar Mandiri',
      username: 'ustadz_mandiri',
      email: 'mandiri@jabar.mtq.id',
      password: 'SandiAmanMandiri2026!'
    });

    // Admin/Superadmin menambahkan akun baru langsung beserta kata sandi awal tanpa mengubah sesi aktif
    currentAuthUser = { id: bootstrapUserId, email: 'superadmin@nasional.mtq.id' };
    const directPasswordProvisionRes = await supabaseDataService.upsertUserAndMembership({
      tenantId: tenantJabarId,
      user: {
        id: 'temp-ui-id-direct-pass',
        tenantId: tenantJabarId,
        username: 'hakim_sandi_langsung',
        name: 'KH. Hakim Sandi Langsung',
        email: 'hakim.sandi@jabar.mtq.id',
        role: 'judge',
        judgeCategory: 'Hakim 4',
        judgeField: 'Bidang Lagu',
        status: 'Aktif'
      },
      initialPassword: 'SandiHakimLangsung2026!'
    });

    // Hydrate workspace menggunakan tenantId non-UUID ('platform') seperti saat Superadmin membuka Manajemen Akun Global
    const superadminWorkspaceHydration = await supabaseDataService.fetchTenantWorkspaceResult('platform');
    const hydratedGlobalUsers = superadminWorkspaceHydration.payload?.users || [];
    const hasSelfSignedUpProfile = hydratedGlobalUsers.some(
      (u) => u.email === 'mandiri@jabar.mtq.id' && u.tenantId === 'unassigned'
    );
    const hasDirectPasswordJudge = hydratedGlobalUsers.some(
      (u) => u.email === 'hakim.sandi@jabar.mtq.id' && u.provisioningStatus === 'Aktif'
    );

    assert(
      '56. P0 Sign-Up Pengguna Baru, Input Kata Sandi Saat Tambah Akun, & Hidrasi Tabel public.profiles Murni: Mendaftarkan akun baru di auth.users & profiles, mendukung pembuatan akun dengan kata sandi langsung oleh Admin/Superadmin, dan memuat seluruh akun riil dari public.profiles',
      selfSignUpRes.success === true &&
        Boolean(selfSignUpRes.userId) &&
        directPasswordProvisionRes.success === true &&
        directPasswordProvisionRes.data?.provisioningStatus === 'Aktif' &&
        superadminWorkspaceHydration.success === true &&
        hasSelfSignedUpProfile === true &&
        hasDirectPasswordJudge === true,
      `signUp: ${selfSignUpRes.success}, directPassProv: ${directPasswordProvisionRes.success} (${directPasswordProvisionRes.message}), hasSelfSignedUp: ${hasSelfSignedUpProfile}, hasDirectJudge: ${hasDirectPasswordJudge}`
    );

    // =========================================================================
    // 57. P0 PERSISTENSI 15 ATRIBUT PESERTA, RELASI LEVEL BANK SOAL, AUDIT LOG UNDIAN MAQRA, & OUTBOX SYNC QUEUE
    // =========================================================================
    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    const levelDewasaId = '66666666-6666-4666-8666-666666666603';
    const extPartUuid = generateUuid();
    const extSpUuid = generateUuid();

    const extPartRes = await supabaseDataService.upsertParticipantWithStage({
      participant: {
        id: extPartUuid,
        tenantId: tenantJabarId,
        adminSequenceNumber: 'ADM-2026-099',
        participantId: 'TLW-EXT-099',
        name: 'Muhammad Zaki Al-Hafizh',
        fatherName: 'KH. Mansyur',
        gender: 'Putra',
        originCity: 'Kota Tasikmalaya',
        originRegion: 'Jawa Barat',
        originInstitution: 'PP Cipasung',
        kafilahId: kafilahBandungId,
        kafilahName: 'Kota Bandung',
        branchId: branchTilawahPutraId,
        branchName: 'Tilawah Dewasa Putra',
        levelId: levelDewasaId,
        levelName: 'Ulya (Dewasa)',
        stageId: stagePenyisihanId,
        stageName: 'Penyisihan',
        lotteryNumber: '99',
        status: 'Menunggu',
        questionId: '',
        assignedMaqra: 'Belum Ditetapkan',
        pageNumber: 305
      },
      stageParticipation: {
        id: extSpUuid,
        tenantId: tenantJabarId,
        participantId: extPartUuid,
        stageId: stagePenyisihanId,
        stageName: 'Penyisihan',
        branchId: branchTilawahPutraId,
        branchName: 'Tilawah Dewasa Putra',
        lotteryNumber: '99',
        questionId: '',
        assignedMaqra: 'Belum Ditetapkan',
        pageNumber: 305,
        status: 'Maqra Belum Ditetapkan'
      }
    });

    const extQuestionId = generateUuid();
    const extQuestionRes = await supabaseDataService.upsertQuestion({
      id: extQuestionId,
      tenantId: tenantJabarId,
      code: 'MQ-EXT-99',
      title: 'Maqra Relasional Cabang & Jenjang',
      surahName: 'Ar-Rahman',
      surahNumber: 55,
      startAyah: 1,
      endAyah: 25,
      pageNumber: 531,
      pageStart: 531,
      pageEnd: 532,
      pageNumbers: [531, 532],
      branchId: branchTilawahPutraId,
      branchName: 'Tilawah Dewasa Putra',
      levelId: levelDewasaId,
      levelName: 'Ulya (Dewasa)',
      branchAndLevel: 'Tilawah Dewasa Putra Ulya (Dewasa)',
      stageName: 'Penyisihan',
      status: 'Aktif'
    });

    const drawLogId = generateUuid();
    const drawLogRes = await supabaseDataService.insertLotteryDrawLog({
      id: drawLogId,
      tenantId: tenantJabarId,
      stageId: stagePenyisihanId,
      stageName: 'Penyisihan',
      branchId: branchTilawahPutraId,
      branchName: 'Tilawah Dewasa Putra',
      levelId: levelDewasaId,
      levelName: 'Ulya (Dewasa)',
      actorId: adminUserId,
      actorName: 'H. Ridwan Hakim',
      questionsPerParticipant: 1,
      questionPoolIds: [questionPenyisihanId, extQuestionId],
      participantIds: [extPartUuid],
      drawResults: [
        {
          participantId: extPartUuid,
          participantCode: 'TLW-EXT-099',
          participantName: 'Muhammad Zaki Al-Hafizh',
          lotteryNumber: '99',
          assignedQuestionIds: [extQuestionId],
          assignedQuestionCodes: ['MQ-EXT-99 - Maqra Relasional Cabang & Jenjang']
        }
      ],
      drawVersion: 1,
      createdAt: new Date().toISOString()
    });

    const rehydratedAfterExt = await supabaseDataService.fetchTenantWorkspaceResult(tenantJabarId);
    const hydratedExtPart = rehydratedAfterExt.payload?.participants.find((p) => p.id === extPartUuid);
    const hydratedExtQ = rehydratedAfterExt.payload?.questions.find((q) => q.id === extQuestionId);
    const hydratedDrawLog = rehydratedAfterExt.payload?.lotteryDrawLogs?.find((l) => l.id === drawLogId);

    // Outbox Sync Service verification: idempotency + blocking of critical finalization
    await outboxSyncService.clearAll();
    let blockedCriticalCheck = false;
    try {
      await outboxSyncService.enqueueOperation({
        idempotencyKey: 'forbidden-finalize',
        tenantId: tenantJabarId,
        operationType: 'FINALIZE_ASSESSMENT',
        entityLabel: 'Finalize Assessment',
        payload: {}
      });
    } catch {
      blockedCriticalCheck = true;
    }

    const enq1 = await outboxSyncService.enqueueOperation({
      idempotencyKey: `question:${extQuestionId}`,
      tenantId: tenantJabarId,
      operationType: 'UPSERT_QUESTION',
      entityLabel: 'MQ-EXT-99',
      payload: { code: 'MQ-EXT-99-V1' }
    });
    const enq2 = await outboxSyncService.enqueueOperation({
      idempotencyKey: `question:${extQuestionId}`,
      tenantId: tenantJabarId,
      operationType: 'UPSERT_QUESTION',
      entityLabel: 'MQ-EXT-99',
      payload: { code: 'MQ-EXT-99-V2' }
    });
    const pendingBeforeFlush = outboxSyncService.getSummary(tenantJabarId);
    outboxSyncService.registerProcessor(async () => ({ success: true }));
    const flushRes = await outboxSyncService.flushPendingQueue();
    const pendingAfterFlush = outboxSyncService.getSummary(tenantJabarId);

    assert(
      '57. P0 Persistensi 15 Atribut Peserta, Bank Soal tanpa Jenjang, Audit Log Undian Maqra (`lottery_draw_logs`), & Idempotensi Outbox Sync Queue',
      extPartRes.success === true &&
        hydratedExtPart?.adminSequenceNumber === 'ADM-2026-099' &&
        hydratedExtPart?.fatherName === 'KH. Mansyur' &&
        hydratedExtPart?.originCity === 'Kota Tasikmalaya' &&
        hydratedExtPart?.originInstitution === 'PP Cipasung' &&
        extQuestionRes.success === true &&
        hydratedExtQ?.levelId === undefined &&
        drawLogRes.success === true &&
        hydratedDrawLog?.questionPoolIds.length === 2 &&
        blockedCriticalCheck === true &&
        enq1.id === enq2.id &&
        pendingBeforeFlush.pendingCount === 1 &&
        flushRes.succeeded === 1 &&
        pendingAfterFlush.pendingCount === 0,
      `extPart: ${extPartRes.success}, father: ${hydratedExtPart?.fatherName}, qLevel: ${hydratedExtQ?.levelId}, drawLog: ${drawLogRes.success}, outboxPendingBefore: ${pendingBeforeFlush.pendingCount}, after: ${pendingAfterFlush.pendingCount}`
    );

    // =========================================================================
    // 58. P1-06 OTORITAS SERVER TIE-BREAK BIDANG & VALIDASI OVERRIDE DUA ARAH PADA advance_stage_qualifiers
    // =========================================================================
    const tbStageId = generateUuid();
    const tbNextStageId = generateUuid();
    const tbPartHighTajwidId = generateUuid();
    const tbPartLowTajwidId = generateUuid();
    const tbSpHighId = generateUuid();
    const tbSpLowId = generateUuid();
    const tbMaqraHighId = generateUuid();
    const tbMaqraLowId = generateUuid();
    const tbAsmHighId = generateUuid();
    const tbAsmLowId = generateUuid();

    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, status, is_finalized)
      VALUES
        ('${tbStageId}', '${tenantJabarId}', '${branchTilawahPutraId}', 'Penyisihan TieBreak SQL', 10, 1, 'Aktif', false),
        ('${tbNextStageId}', '${tenantJabarId}', '${branchTilawahPutraId}', 'Final TieBreak SQL', 11, 1, 'Menunggu', false);

      INSERT INTO judge_assignments (id, tenant_id, stage_id, branch_id, judge_profile_id, judge_field, status)
      VALUES ('${generateUuid()}', '${tenantJabarId}', '${tbStageId}', '${branchTilawahPutraId}', '${judge1UserId}', 'Dewan Hakim Semua Bidang', 'Aktif');

      INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, level_id, participant_code, name, gender, lottery_number, status)
      VALUES
        ('${tbPartLowTajwidId}', '${tenantJabarId}', '${kafilahBandungId}', '${branchTilawahPutraId}', '${levelDewasaId}', 'TB-SQL-01', 'Peserta Tajwid Rendah (Undian Awal)', 'Putra', '91', 'Berlangsung'),
        ('${tbPartHighTajwidId}', '${tenantJabarId}', '${kafilahBandungId}', '${branchTilawahPutraId}', '${levelDewasaId}', 'TB-SQL-02', 'Peserta Tajwid Tinggi (Unggul Tie-Break)', 'Putra', '92', 'Berlangsung');

      INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
      VALUES
        ('${tbSpLowId}', '${tenantJabarId}', '${tbPartLowTajwidId}', '${tbStageId}', '91', 'Lengkap'),
        ('${tbSpHighId}', '${tenantJabarId}', '${tbPartHighTajwidId}', '${tbStageId}', '92', 'Lengkap');

      INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id, assigned_by, method)
      VALUES
        ('${tbMaqraLowId}', '${tenantJabarId}', '${tbSpLowId}', '${questionPenyisihanId}', '${adminUserId}', 'undian'),
        ('${tbMaqraHighId}', '${tenantJabarId}', '${tbSpHighId}', '${questionPenyisihanId}', '${adminUserId}', 'undian');

      -- Kedua peserta memiliki final_score identik (92.00), tetapi tbPartHighTajwidId unggul pada bidang Tajwid (29.0 vs 26.0)
      INSERT INTO judge_assessments (
        id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id,
        status, is_locked, field_scores, total_deductions, final_score
      ) VALUES
        ('${tbAsmLowId}', '${tenantJabarId}', '${tbSpLowId}', '${tbMaqraLowId}', '${judge1UserId}', '${rubricSeniBacaId}',
         'in_progress', false, '{"Tajwid": 26.0, "Lagu": 26.0, "Fashahah": 25.0, "Suara": 15.0}'::jsonb, 8.0, 92.00),
        ('${tbAsmHighId}', '${tenantJabarId}', '${tbSpHighId}', '${tbMaqraHighId}', '${judge1UserId}', '${rubricSeniBacaId}',
         'in_progress', false, '{"Tajwid": 29.0, "Lagu": 23.0, "Fashahah": 25.0, "Suara": 15.0}'::jsonb, 8.0, 92.00);
      -- Server menghitung ulang nilai dari error_counts saat finalisasi (field_scores klien diabaikan):
      -- Low: Tajwid -4 (MKH x4) = 96; High: Tajwid -1 (MKH x1) + Lagu -3 (LAG x6 @0.5) = 96 -> seri total, High unggul Tajwid
      UPDATE judge_assessments SET error_counts = '{"MKH": 4}'::jsonb WHERE id = '${tbAsmLowId}';
      UPDATE judge_assessments SET error_counts = '{"MKH": 1, "LAG": 6}'::jsonb WHERE id = '${tbAsmHighId}';
    `);

    currentAuthUser = { id: judge1UserId, email: 'hakim1@jabar.mtq.id' };
    await supabaseDataService.finalizeJudgeAssessmentRpc(tbAsmLowId);
    await supabaseDataService.finalizeJudgeAssessmentRpc(tbAsmHighId);
    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };

    // 58a. Mencoba meloloskan tbPartLowTajwidId (peringkat #2 menurut tie-break Tajwid) TANPA alasan override -> WAJIB DITOLAK oleh SQL RPC!
    const invalidTieBreakAdvance = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: tbStageId,
      nextStageId: tbNextStageId,
      qualifiedParticipantIds: [tbPartLowTajwidId],
      overrideReasons: {},
      rankingsSnapshot: []
    });

    // 58b. Meloloskan tbPartHighTajwidId (peringkat #1 resmi menurut tie-break Tajwid di SQL) TANPA perlu alasan override -> WAJIB BERHASIL!
    const validTieBreakAdvance = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: tbStageId,
      nextStageId: tbNextStageId,
      qualifiedParticipantIds: [tbPartHighTajwidId],
      overrideReasons: {},
      rankingsSnapshot: []
    });

    assert(
      '58. P1-06 Otoritas Tie-Break Server & Validasi Override Dua Arah di PostgreSQL (`advance_stage_qualifiers`): Menghitung tie-break bidang (`field_scores`) langsung di SQL dan menolak pelolosan/pengguguran yang menyimpang dari tie-break resmi tanpa alasan override valid',
      invalidTieBreakAdvance.success === false &&
        invalidTieBreakAdvance.message.includes('override') &&
        validTieBreakAdvance.success === true,
      `invalidTbRejected: ${!invalidTieBreakAdvance.success} (${invalidTieBreakAdvance.message}), validTbAccepted: ${validTieBreakAdvance.success} (${validTieBreakAdvance.message})`
    );

    // =========================================================================
    // 59. P0 MASTER DATA PURE DB: ISOLASI TENANT KOSONG, RELASI CABANG+JENJANG RUBRIK & HAKIM, SERTA PENGHAPUSAN PERMANEN BIDANG RUBRIK
    // =========================================================================
    const emptyTenantCleanId = '11111111-1111-4111-8111-111111111199';
    await pg.exec(`
      INSERT INTO tenants (id, code, name, event_name, region, edition, period, status)
      VALUES ('${emptyTenantCleanId}', 'LPTQ-EMPTY', 'LPTQ Tenant Bersih', 'MTQ Baru Kosong', 'Banten', '2026', '2026', 'Aktif')
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO tenant_memberships (tenant_id, profile_id, role, status)
      VALUES ('${emptyTenantCleanId}', '${adminUserId}', 'admin', 'Aktif')
      ON CONFLICT (tenant_id, profile_id) DO NOTHING;
    `);
    const emptyTenantHydration = await supabaseDataService.fetchTenantWorkspaceResult(emptyTenantCleanId);
    const emptyPayload = emptyTenantHydration.payload;

    // Uji pembuatan Rubrik dengan relasi branchId + levelId dan 2 bidang, lalu hapus 1 bidang via deleteRubricField
    const customRubricId = generateUuid();
    const fieldKeepId = generateUuid();
    const fieldDeleteId = generateUuid();
    const linkedErrorCatId = generateUuid();

    const saveCustomRubricRes = await supabaseDataService.upsertRubricVersionWithFields(tenantJabarId, {
      id: customRubricId,
      tenantId: tenantJabarId,
      code: 'RUBRIC-DWS-PUTRA-2026',
      name: 'Rubrik Tilawah Dewasa Putra Terkait Jenjang',
      branchId: branchTilawahPutraId,
      branchCode: 'TLW-DWS-PA',
      branchName: 'Tilawah Dewasa Putra',
      levelId: levelDewasaId,
      levelName: 'Ulya (Dewasa)',
      version: '2026.1',
      description: 'Rubrik spesifik cabang dan jenjang murni DB',
      officialSource: 'SK LPTQ 2026',
      startingScore: 100,
      status: 'Aktif',
      createdAt: '2026-11-09',
      fields: [
        {
          id: fieldKeepId,
          code: 'TJW-26',
          name: 'Tajwid Utama',
          maxScore: 60,
          minScore: 0,
          maxDeduction: 60,
          order: 1,
          status: 'Aktif',
          description: 'Bidang yang dipertahankan',
          criteria: []
        },
        {
          id: fieldDeleteId,
          code: 'FSH-26',
          name: 'Fashahah Sementara',
          maxScore: 40,
          minScore: 0,
          maxDeduction: 40,
          order: 2,
          status: 'Aktif',
          description: 'Bidang yang akan dihapus permanen',
          criteria: []
        }
      ]
    });

    // Tautkan kategori kesalahan ke fieldDeleteId untuk menguji detaching saat field dihapus
    await supabaseDataService.upsertErrorCategory({
      id: linkedErrorCatId,
      tenantId: tenantJabarId,
      fieldId: fieldDeleteId,
      code: 'ERR-FSH-DEL',
      name: 'Kesalahan Fashahah Terkait',
      scope: 'Fashahah Sementara',
      defaultDeduction: 1,
      methodType: 'Pengurangan tetap',
      status: 'Aktif',
      order: 10
    });

    // Hapus bidang fieldDeleteId menggunakan deleteRubricField (memanggil RPC delete_rubric_field_cascade)
    const cascadeDeleteFieldRes = await supabaseDataService.deleteRubricField(customRubricId, fieldDeleteId);

    // Simpan penugasan hakim dengan relasi levelId dan judgeFieldId
    const linkedJudgeAssignmentId = generateUuid();
    const saveLinkedAssignmentRes = await supabaseDataService.upsertJudgeAssignment({
      id: linkedJudgeAssignmentId,
      tenantId: tenantJabarId,
      stageId: stagePenyisihanId,
      stageName: 'Penyisihan',
      branchId: branchTilawahPutraId,
      branchName: 'Tilawah Dewasa Putra',
      levelId: levelDewasaId,
      levelName: 'Ulya (Dewasa)',
      judgeId: judge2UserId,
      judgeName: 'Dr. Hj. Maria Ulfah',
      judgeFieldId: fieldKeepId,
      judgeField: 'Tajwid Utama'
    });

    // Hidrasi ulang untuk memastikan fieldDeleteId TIDAK muncul kembali dan relasi tersimpan utuh
    const rehydratedAfterDelete = await supabaseDataService.fetchTenantWorkspaceResult(tenantJabarId);
    const hydratedCustomRubric = rehydratedAfterDelete.payload?.rubricVersions.find(
      (r) => r.id === customRubricId
    );
    const hydratedLinkedErrorCat = rehydratedAfterDelete.payload?.errorCategories.find(
      (c) => c.id === linkedErrorCatId
    );
    const hydratedLinkedAssignment = rehydratedAfterDelete.payload?.judgeAssignments.find(
      (a) => a.id === linkedJudgeAssignmentId
    );

    assert(
      '59. P0 Master Data Pure DB: Tenant baru bersih tanpa item bawaan (0 item), penyimpanan relasi branch_id (jenjang tidak dipakai) pada rubrik & penugasan hakim, serta penghapusan permanen bidang rubrik via RPC tanpa muncul kembali saat re-fetch',
      emptyTenantHydration.success === true &&
        emptyPayload?.rubricVersions.length === 0 &&
        emptyPayload?.errorCategories.length === 0 &&
        emptyPayload?.competitionRules.length === 0 &&
        emptyPayload?.stages.length === 0 &&
        emptyPayload?.jenjangList.length === 0 &&
        emptyPayload?.cabangList.length === 0 &&
        emptyPayload?.judgeAssignments.length === 0 &&
        saveCustomRubricRes.success === true &&
        cascadeDeleteFieldRes.success === true &&
        hydratedCustomRubric?.branchId === branchTilawahPutraId &&
        hydratedCustomRubric?.levelId === undefined &&
        hydratedCustomRubric?.fields.length === 1 &&
        hydratedCustomRubric?.fields[0]?.id === fieldKeepId &&
        !hydratedCustomRubric?.fields.some((f) => f.id === fieldDeleteId) &&
        !hydratedLinkedErrorCat?.fieldId &&
        saveLinkedAssignmentRes.success === true &&
        hydratedLinkedAssignment?.levelId === undefined &&
        hydratedLinkedAssignment?.judgeField === 'Tajwid Utama',
      `emptyRubrics: ${emptyPayload?.rubricVersions.length}, saveRubric: ${saveCustomRubricRes.success}, delField: ${cascadeDeleteFieldRes.success} (${cascadeDeleteFieldRes.message}), remainingFields: ${hydratedCustomRubric?.fields.length}, detachedErrCatField: ${hydratedLinkedErrorCat?.fieldId}, asgLevel: ${hydratedLinkedAssignment?.levelId}`
    );
    // 60. Proteksi Server Scoring Terhadap Kategori Tanpa Aturan Deduksi (deduction_rule_id IS NULL)
    // Memastikan kategori kesalahan custom tanpa deduction_rule_id dengan count > 0 dihitung presisi tanpa crash "Record v_rule is not assigned yet"
    const customCatId = '88888888-8888-4888-8888-888888888899';
    await pg.exec(`
      INSERT INTO error_categories (id, tenant_id, rubric_field_id, code, name, scope, default_deduction, status)
      VALUES ('${customCatId}', '${tenantJabarId}', '33333333-3333-4333-8333-333333333401', 'CUSTOM_ERR_1', 'Kesalahan Kustom Tajwid', 'Tajwid', 1.50, 'Aktif')
      ON CONFLICT (id) DO UPDATE SET deduction_rule_id = NULL, default_deduction = 1.50, status = 'Aktif';
    `);

    let scoreCalcSuccess = false;
    let scoreCalcError = '';
    let calcResult: any = null;
    try {
      const qRes = await pg.query<{ res: any }>(`
        SELECT calculate_assessment_score_sql(
          '${tenantJabarId}'::uuid,
          '${rubricSeniBacaId}'::uuid,
          '{"CUSTOM_ERR_1": 2}'::jsonb
        ) AS res;
      `);
      calcResult = typeof qRes.rows[0]?.res === 'string' ? JSON.parse(qRes.rows[0].res) : qRes.rows[0]?.res;
      scoreCalcSuccess = true;
    } catch (err: any) {
      scoreCalcError = err?.message || String(err);
    }

    assert(
      '60. Proteksi Server Scoring Terhadap Kategori Tanpa Aturan Deduksi: Kategori kesalahan dengan deduction_rule_id NULL dan jumlah kejadian > 0 berhasil dihitung di PostgreSQL tanpa error v_rule',
      scoreCalcSuccess &&
        calcResult &&
        Number(calcResult.total_deductions) === 3.00 &&
        Number(calcResult.final_score) === 97.00 &&
        Number(calcResult.field_scores?.Tajwid) === 27.00,
      scoreCalcError ||
        `totalDeductions: ${calcResult?.total_deductions}, finalScore: ${calcResult?.final_score}, tajwidScore: ${calcResult?.field_scores?.Tajwid}`
    );

    // 61. T1.1 Validasi Integritas Maqra di PostgreSQL (surah_number 1..114, batas ayat per surah, page 1..604, & audit_questions_consistency)
    let surah0Rejected = false;
    let surah115Rejected = false;
    let baqarah300Rejected = false;
    try {
      await pg.exec(`
        INSERT INTO questions (id, tenant_id, code, title, surah_name, surah_number, start_ayah, end_ayah, page_number, page_start, page_end, status)
        VALUES ('${generateUuid()}', '${tenantJabarId}', 'MQ-BAD-0', 'Surah 0', 'Fiktif', 0, 1, 5, 1, 1, 1, 'Aktif');
      `);
    } catch {
      surah0Rejected = true;
    }
    try {
      await pg.exec(`
        INSERT INTO questions (id, tenant_id, code, title, surah_name, surah_number, start_ayah, end_ayah, page_number, page_start, page_end, status)
        VALUES ('${generateUuid()}', '${tenantJabarId}', 'MQ-BAD-115', 'Surah 115', 'Fiktif', 115, 1, 5, 1, 1, 1, 'Aktif');
      `);
    } catch {
      surah115Rejected = true;
    }
    try {
      await pg.exec(`
        INSERT INTO questions (id, tenant_id, code, title, surah_name, surah_number, start_ayah, end_ayah, page_number, page_start, page_end, status)
        VALUES ('${generateUuid()}', '${tenantJabarId}', 'MQ-BAD-AYAH', 'Al-Baqarah 300', 'Al-Baqarah', 2, 1, 300, 2, 2, 49, 'Aktif');
      `);
    } catch {
      baqarah300Rejected = true;
    }

    assert(
      '61. T1.1 Proteksi Integritas Maqra di PostgreSQL: Menolak INSERT questions dengan surah_number 0, 115, atau ayat melebihi jumlah ayat surah (Al-Baqarah > 286)',
      surah0Rejected && surah115Rejected && baqarah300Rejected,
      `surah0Rejected: ${surah0Rejected}, surah115Rejected: ${surah115Rejected}, baqarah300Rejected: ${baqarah300Rejected}`
    );

    // 62. T1.2 Paritas Perhitungan Kelengkapan Babak antara TypeScript (`getStageCompletion`) dan PostgreSQL (`get_stage_completion_sql`)
    let sqlStageCompletion: any = null;
    try {
      const compRes = await pg.query<{ res: any }>(`
        SELECT get_stage_completion_sql('${tbStageId}'::uuid) AS res;
      `);
      sqlStageCompletion =
        typeof compRes.rows[0]?.res === 'string'
          ? JSON.parse(compRes.rows[0].res)
          : compRes.rows[0]?.res;
    } catch {
      sqlStageCompletion = null;
    }

    assert(
      '62. T1.2 Paritas Kelengkapan Babak (TS vs SQL `get_stage_completion_sql`): Menghasilkan total peserta, peserta lengkap, jumlah hakim wajib, dan status kelengkapan yang identik',
      Boolean(sqlStageCompletion) &&
        Number(sqlStageCompletion?.total_participants_count) === 2 &&
        Number(sqlStageCompletion?.completed_participants_count) === 2 &&
        Number(sqlStageCompletion?.incomplete_participants_count) === 0 &&
        Number(sqlStageCompletion?.required_judge_count) === 1 &&
        sqlStageCompletion?.all_complete === true,
      `sqlStageCompletion: ${JSON.stringify(sqlStageCompletion)}`
    );

    // 63. T2.1 Isolasi Profil Lintas-Tenant pada `upsert_tenant_member_profile`
    // Admin Tenant Jabar menambahkan email milik Hakim Tenant DKI ('hakim@dki.mtq.id') dengan nama & username palsu.
    // Keanggotaan di Tenant Jabar boleh terbuat, tetapi profiles.name & profiles.username global milik Hakim DKI TIDAK BOLEH tertimpa,
    // dan peran Hakim DKI di Tenant DKI tetap 'judge' (bukan admin di DKI).
    let crossTenantUpsertOk = false;
    let dkiProfileAfter: { name?: string; username?: string; email?: string; role?: string } | null = null;
    let dkiMembershipRoleAfter = '';
    let isDkiAdminAfter = true;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        SELECT upsert_tenant_member_profile(
          '${tenantJabarId}'::uuid,
          NULL::uuid,
          'username_bajakan',
          'Nama Palsu Bajakan',
          'hakim@dki.mtq.id',
          'admin',
          NULL,
          NULL,
          'Aktif'
        );
        COMMIT;
      `);
      crossTenantUpsertOk = true;

      const profQ = await pg.query<{ name: string; username: string; email: string; role: string }>(`
        SELECT name, username, email, role FROM public.profiles WHERE id = '${otherTenantJudgeId}'::uuid;
      `);
      dkiProfileAfter = profQ.rows[0] || null;

      const memQ = await pg.query<{ role: string }>(`
        SELECT role FROM public.tenant_memberships
        WHERE tenant_id = '${tenantDkiId}'::uuid AND profile_id = '${otherTenantJudgeId}'::uuid;
      `);
      dkiMembershipRoleAfter = memQ.rows[0]?.role || '';

      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${otherTenantJudgeId}', true);
      `);
      const admCheck = await pg.query<{ is_adm: boolean }>(`
        SELECT is_tenant_admin('${tenantDkiId}'::uuid) AS is_adm;
      `);
      isDkiAdminAfter = Boolean(admCheck.rows[0]?.is_adm);
      await pg.exec(`COMMIT;`);
    } catch (err: any) {
      try {
        await pg.exec(`ROLLBACK;`);
      } catch {
        // ignore
      }
    }

    assert(
      '63. T2.1 Isolasi Profil Lintas-Tenant: Admin Tenant A tidak dapat menimpa nama, username, atau peran global pengguna yang sudah terdaftar di Tenant B',
      crossTenantUpsertOk &&
        dkiProfileAfter?.name === 'KH. Hakim DKI' &&
        dkiProfileAfter?.username === 'hakim_dki' &&
        dkiMembershipRoleAfter === 'judge' &&
        isDkiAdminAfter === false,
      `crossTenantUpsertOk: ${crossTenantUpsertOk}, name: ${dkiProfileAfter?.name}, username: ${dkiProfileAfter?.username}, dkiRole: ${dkiMembershipRoleAfter}, isDkiAdmin: ${isDkiAdminAfter}`
    );

    // =========================================================================
    // 64. FASE 1.1 & 1.2: OTORISASI KETAT `audit_questions_consistency` & `get_stage_completion_sql`
    // =========================================================================
    let anonAuditQuestionsRejected = false;
    let crossTenantAuditQuestionsRejected = false;
    let nullTenantAuditQuestionsRejected = false;
    let ownTenantAuditQuestionsSuccess = false;

    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE anon;
        SELECT set_config('request.jwt.claim.sub', '', true);
        SELECT audit_questions_consistency('${tenantJabarId}'::uuid);
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      anonAuditQuestionsRejected = true;
    }

    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        SELECT audit_questions_consistency('${tenantDkiId}'::uuid);
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      crossTenantAuditQuestionsRejected = true;
    }

    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        SELECT audit_questions_consistency(NULL::uuid);
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      nullTenantAuditQuestionsRejected = true;
    }

    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        SELECT audit_questions_consistency('${tenantJabarId}'::uuid);
        COMMIT;
      `);
      ownTenantAuditQuestionsSuccess = true;
    } catch {
      await pg.exec('ROLLBACK;');
      ownTenantAuditQuestionsSuccess = false;
    }

    let crossTenantStageCompletionRejected = false;
    const dkiOnlyStageId = generateUuid();
    await pg.exec(`
      INSERT INTO stages (id, tenant_id, name, stage_order, qualification_quota, status, is_finalized)
      VALUES ('${dkiOnlyStageId}', '${tenantDkiId}', 'Penyisihan Khusus DKI', 1, 3, 'Aktif', false);
    `);
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        SELECT get_stage_completion_sql('${dkiOnlyStageId}'::uuid);
        COMMIT;
      `);
    } catch {
      await pg.exec('ROLLBACK;');
      crossTenantStageCompletionRejected = true;
    }

    assert(
      '64. Fase 1.1 & 1.2 Otorisasi `audit_questions_consistency` & `get_stage_completion_sql`: Menolak anon, menolak admin lintas-tenant/NULL, dan menolak pembacaan kelengkapan babak lintas-tenant',
      anonAuditQuestionsRejected &&
        crossTenantAuditQuestionsRejected &&
        nullTenantAuditQuestionsRejected &&
        ownTenantAuditQuestionsSuccess &&
        crossTenantStageCompletionRejected,
      `anonRej: ${anonAuditQuestionsRejected}, crossAuditRej: ${crossTenantAuditQuestionsRejected}, nullRej: ${nullTenantAuditQuestionsRejected}, ownOk: ${ownTenantAuditQuestionsSuccess}, crossCompRej: ${crossTenantStageCompletionRejected}`
    );

    // =========================================================================
    // 65. FASE 1.3: PENGERASAN SELURUH FUNGSI `SECURITY DEFINER` DI SKEMA PUBLIC
    // =========================================================================
    const secDefAuditQuery = await pg.query<{
      proname: string;
      anon_exec: boolean;
      pub_exec: boolean;
      has_search_path: boolean;
    }>(`
      SELECT
        p.proname,
        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
        has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec,
        EXISTS (
          SELECT 1
          FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) cfg
          WHERE cfg LIKE 'search_path=%'
        ) AS has_search_path
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.prosecdef = true
        AND p.prorettype <> 'pg_catalog.trigger'::regtype;
    `);
    const insecureAnonDefs = secDefAuditQuery.rows.filter((r) => r.anon_exec || r.pub_exec);
    const missingSearchPathDefs = secDefAuditQuery.rows.filter((r) => !r.has_search_path);

    assert(
      '65. Fase 1.3 Audit Fungsi SECURITY DEFINER: Seluruh fungsi non-trigger di public mencabut EXECUTE dari PUBLIC/anon dan memiliki search_path eksplisit',
      secDefAuditQuery.rows.length > 0 &&
        insecureAnonDefs.length === 0 &&
        missingSearchPathDefs.length === 0,
      `totalSecDef: ${secDefAuditQuery.rows.length}, insecureAnon: ${insecureAnonDefs.map((x) => x.proname).join(',')}, missingSearchPath: ${missingSearchPathDefs.map((x) => x.proname).join(',')}`
    );

    // =========================================================================
    // 66. FASE 1.4: INTEGRITAS RELASI LINTAS-TENANT (TRIGGER `enforce_cross_tenant_reference_integrity`)
    // =========================================================================
    const dkiKafilahId = generateUuid();
    await pg.exec(`
      INSERT INTO kafilahs (id, tenant_id, code, name, region, status)
      VALUES ('${dkiKafilahId}', '${tenantDkiId}', 'KAF-DKI-01', 'Kafilah Jakarta Pusat', 'DKI Jakarta', 'Aktif');
    `);

    let crossTenantKafilahParticipantRejected = false;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status)
        VALUES ('${generateUuid()}', '${tenantJabarId}', '${dkiKafilahId}', '${branchTilawahPutraId}', 'CROSS-01', 'Peserta Lintas Kafilah', 'Putra', '88', 'Menunggu');
        COMMIT;
      `);
    } catch (err: any) {
      await pg.exec('ROLLBACK;');
      crossTenantKafilahParticipantRejected = String(err?.message || err).includes('Pelanggaran Isolasi Lintas-Tenant');
    }

    let crossTenantStageParticipationRejected = false;
    try {
      await pg.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
        INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
        VALUES ('${generateUuid()}', '${tenantDkiId}', '${participantUuid}', '${stagePenyisihanId}', '88', 'Menunggu');
        COMMIT;
      `);
    } catch (err: any) {
      await pg.exec('ROLLBACK;');
      crossTenantStageParticipationRejected =
        String(err?.message || err).includes('Pelanggaran Isolasi Lintas-Tenant') ||
        String(err?.message || err).includes('row-level security');
    }

    assert(
      '66. Fase 1.4 Integritas FK Lintas-Tenant: Menolak pembuatan peserta di Tenant A dengan kafilah_id milik Tenant B serta menolak stage_participations lintas-tenant',
      crossTenantKafilahParticipantRejected && crossTenantStageParticipationRejected,
      `crossKafilahRej: ${crossTenantKafilahParticipantRejected}, crossSpRej: ${crossTenantStageParticipationRejected}`
    );

    // =========================================================================
    // 67. FASE 1.5: ANTI-SPOOFING PELAKU UNDIAN PADA `commit_lottery_draw`
    // =========================================================================
    const lotterySpoofStageId = generateUuid();
    const lotterySpoofPartId = generateUuid();
    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, status, is_finalized)
      VALUES ('${lotterySpoofStageId}', '${tenantJabarId}', '${branchTilawahPutraId}', 'Babak Uji Undian Anti-Spoof', 20, 3, 'Aktif', false);
      INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, level_id, participant_code, name, gender, lottery_number, status, verification_status)
      VALUES ('${lotterySpoofPartId}', '${tenantJabarId}', '${kafilahBandungId}', '${branchTilawahPutraId}', '${levelDewasaId}', 'LOT-01', 'Peserta Undian Aman', 'Putra', '07', 'Menunggu', 'Diverifikasi');
    `);

    await pg.exec(`
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
      SELECT commit_lottery_draw(
        '${tenantJabarId}'::uuid,
        '${lotterySpoofStageId}'::uuid,
        'Babak Uji Undian Anti-Spoof'::varchar,
        '${branchTilawahPutraId}'::uuid,
        'Tilawah Dewasa Putra'::varchar,
        '${levelDewasaId}'::uuid,
        'Ulya (Dewasa)'::varchar,
        '${otherTenantJudgeId}'::uuid,
        'Actor Palsu Spoofed'::varchar,
        '[{"participantId": "${lotterySpoofPartId}", "questionIds": ["${questionPenyisihanId}"]}]'::jsonb,
        1,
        'Uji anti-spoofing undian'::text
      );
      COMMIT;
    `);

    const spoofLogCheck = await pg.query<{ actor_id: string; actor_name: string }>(`
      SELECT actor_id::text, actor_name
      FROM lottery_draw_logs
      WHERE stage_id = '${lotterySpoofStageId}'::uuid
      ORDER BY created_at DESC
      LIMIT 1;
    `);

    assert(
      '67. Fase 1.5 Anti-Spoofing `commit_lottery_draw`: Mengabaikan p_actor_id/p_actor_name dari klien dan selalu mencatat auth.uid() serta nama asli dari profiles',
      spoofLogCheck.rows[0]?.actor_id === adminUserId &&
        spoofLogCheck.rows[0]?.actor_name === 'H. Ridwan Hakim',
      `recordedActorId: ${spoofLogCheck.rows[0]?.actor_id}, recordedActorName: ${spoofLogCheck.rows[0]?.actor_name}`
    );

    // =========================================================================
    // 68. FASE 1.6: ROLLBACK PENGHAPUSAN USER AUTH SAAT RPC PROVISIONING GAGAL
    // =========================================================================
    let deletedUserIds: string[] = [];
    const rollbackInvitedRes = await handleProvisionRpcFailureRollback({
      internalProvisioningState: 'invited',
      resolvedAuthUserId: 'uid-orphan-invited-01',
      rpcErrorMessage: 'Simulated RPC failure',
      deleteAuthUser: async (uid) => {
        deletedUserIds.push(uid);
        return { error: null };
      }
    });
    const rollbackExistingRes = await handleProvisionRpcFailureRollback({
      internalProvisioningState: 'linked_existing',
      resolvedAuthUserId: 'uid-existing-keep-02',
      rpcErrorMessage: 'Simulated RPC failure',
      deleteAuthUser: async (uid) => {
        deletedUserIds.push(uid);
        return { error: null };
      }
    });

    assert(
      '68. Fase 1.6 Rollback User Auth Yatim (`handleProvisionRpcFailureRollback`): Menghapus user Auth baru jika RPC gagal (status 422), dan tidak menghapus akun lama yang sudah ada',
      rollbackInvitedRes.status === 422 &&
        rollbackInvitedRes.body.rolledBackAuthUser === true &&
        deletedUserIds.length === 1 &&
        deletedUserIds[0] === 'uid-orphan-invited-01' &&
        rollbackExistingRes.body.rolledBackAuthUser === false,
      `rolledBackInvited: ${rollbackInvitedRes.body.rolledBackAuthUser}, deletedIds: ${deletedUserIds.join(',')}`
    );

    // =========================================================================
    // 69. FASE 1.7: SANITASI `handle_new_auth_user` (NAMA TERCADANG & SUFIKS ANTI-BENTURAN)
    // =========================================================================
    const reservedUserAuthId = generateUuid();
    const twinUser1AuthId = generateUuid();
    const twinUser2AuthId = generateUuid();

    await pg.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${reservedUserAuthId}', 'coba.admin@jabar.mtq.id', '{"name": "Coba Nama Terlarang", "username": "ADMIN"}'::jsonb),
        ('${twinUser1AuthId}', 'kembar1@jabar.mtq.id', '{"name": "Qari Kembar Satu", "username": "Qari_Kembar!@#"}'::jsonb),
        ('${twinUser2AuthId}', 'kembar2@jabar.mtq.id', '{"name": "Qari Kembar Dua", "username": "Qari_Kembar!@#"}'::jsonb);
    `);

    const sanitizedProfilesQ = await pg.query<{ id: string; username: string }>(`
      SELECT id::text, username
      FROM profiles
      WHERE id IN ('${reservedUserAuthId}'::uuid, '${twinUser1AuthId}'::uuid, '${twinUser2AuthId}'::uuid);
    `);
    const reservedProf = sanitizedProfilesQ.rows.find((r) => r.id === reservedUserAuthId);
    const twinProf1 = sanitizedProfilesQ.rows.find((r) => r.id === twinUser1AuthId);
    const twinProf2 = sanitizedProfilesQ.rows.find((r) => r.id === twinUser2AuthId);
    const validUsernameRegex = /^[a-z0-9_.-]{3,30}$/;

    assert(
      '69. Fase 1.7 Sanitasi Trigger `handle_new_auth_user`: Menolak username tercadang (admin/superadmin/root/support), menyanitasi ke [a-z0-9_.-] (3-30 karakter), dan menambahkan sufiks unik saat benturan',
      Boolean(reservedProf) &&
        reservedProf?.username !== 'admin' &&
        validUsernameRegex.test(reservedProf?.username || '') &&
        twinProf1?.username === 'qari_kembar' &&
        Boolean(twinProf2?.username) &&
        twinProf2?.username !== 'qari_kembar' &&
        Boolean(twinProf2?.username.startsWith('qari_kembar_')) &&
        validUsernameRegex.test(twinProf2?.username || ''),
      `reserved: ${reservedProf?.username}, twin1: ${twinProf1?.username}, twin2: ${twinProf2?.username}`
    );

    // =========================================================================
    // 70. FASE 2.1 & 2.2: `compute_stage_rankings` (REGRESI SKOR, TIE-BREAK KRITERIA KE-3, NULLS LAST)
    // =========================================================================
    const f2BranchId = generateUuid();
    const f2StageRegId = generateUuid();
    const f2StageTb3Id = generateUuid();
    const f2RubricId = rubricSeniBacaId;
    const f2RuleId = generateUuid();

    await pg.exec(`
      INSERT INTO branches (id, tenant_id, code, name, status)
      VALUES ('${f2BranchId}', '${tenantJabarId}', 'TLW-F2', 'Tilawah Uji Fase 2', 'Aktif');

      INSERT INTO competition_rule_configs (id, tenant_id, branch_id, branch_name, rubric_version_id, tie_break_order, quota_per_stage, is_verified_official, status)
      VALUES ('${f2RuleId}', '${tenantJabarId}', '${f2BranchId}', 'Tilawah Uji Fase 2', '${f2RubricId}', ARRAY['total', 'Tajwid', 'Lagu', 'Fashahah'], '{"Penyisihan": 3, "Final": 3}'::jsonb, true, 'Aktif');

      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, champion_count, status, is_finalized)
      VALUES
        ('${f2StageRegId}', '${tenantJabarId}', '${f2BranchId}', 'Penyisihan Regresi F2', 30, 3, 3, 'Aktif', false),
        ('${f2StageTb3Id}', '${tenantJabarId}', '${f2BranchId}', 'Penyisihan TieBreak3 F2', 31, 2, 3, 'Aktif', false);

      INSERT INTO judge_assignments (id, tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES
        ('${generateUuid()}', '${tenantJabarId}', '${judge1UserId}', '${f2StageRegId}', '${f2BranchId}', 'Semua Bidang', 'Aktif'),
        ('${generateUuid()}', '${tenantJabarId}', '${judge1UserId}', '${f2StageTb3Id}', '${f2BranchId}', 'Semua Bidang', 'Aktif');
    `);

    // 4 peserta untuk regresi skor: #101 = 99.00, #103 = 95.63, #102 = 94.25, #104 = 92.63
    const regSpecs = [
      { code: 'P-101', lot: '101', score: 99.0, fScores: { Tajwid: 30, Lagu: 25, Fashahah: 29, Suara: 15 } },
      { code: 'P-102', lot: '102', score: 94.25, fScores: { Tajwid: 28, Lagu: 23.25, Fashahah: 28, Suara: 15 } },
      { code: 'P-103', lot: '103', score: 95.63, fScores: { Tajwid: 29, Lagu: 24.63, Fashahah: 27, Suara: 15 } },
      { code: 'P-104', lot: '104', score: 92.63, fScores: { Tajwid: 27, Lagu: 22.63, Fashahah: 28, Suara: 15 } }
    ];
    for (const spec of regSpecs) {
      const pId = generateUuid();
      const spId = generateUuid();
      const amId = generateUuid();
      await pg.exec(`
        INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status)
        VALUES ('${pId}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', '${spec.code}', 'Peserta ${spec.lot}', 'Putra', '${spec.lot}', 'Berlangsung');
        INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
        VALUES ('${spId}', '${tenantJabarId}', '${pId}', '${f2StageRegId}', '${spec.lot}', 'Lengkap');
        INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
        VALUES ('${amId}', '${tenantJabarId}', '${spId}', '${questionPenyisihanId}');
        INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts, field_scores, total_deductions, final_score)
        VALUES ('${generateUuid()}', '${tenantJabarId}', '${spId}', '${amId}', '${judge1UserId}', '${f2RubricId}', 'in_progress', false, '{}'::jsonb, '${JSON.stringify(spec.fScores)}'::jsonb, ${100 - spec.score}, ${spec.score});
        BEGIN;
        SELECT set_config('mtq.rpc_finalize_active', 'true', true);
        UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${spId}'::uuid;
        COMMIT;
      `);
    }

    currentAuthUser = { id: adminUserId, email: 'admin@jabar.mtq.id' };
    const regRankingRes = await supabaseDataService.computeStageRankingsRpc(f2StageRegId);
    const regRankings = ((regRankingRes.data as any)?.rankings || []) as Array<any>;

    // Uji Tie-Break Kriteria ke-3 (Fashahah) & NULLS LAST pada f2StageTb3Id
    // Peserta A & B sama pada total (95.00), Tajwid (29), dan Lagu (24), namun Fashahah berbeda (28 vs 27).
    // Peserta C juga 95.00, Tajwid (29), Lagu (24), namun Fashahah NULL (tidak ada di JSONB) -> wajib di urutan paling belakang (NULLS LAST).
    const tb3Specs = [
      { code: 'TB3-B', lot: '01', score: 95.0, fScores: { Tajwid: 29, Lagu: 24, Fashahah: 27, Suara: 15 } },
      { code: 'TB3-A', lot: '02', score: 95.0, fScores: { Tajwid: 29, Lagu: 24, Fashahah: 28, Suara: 14 } },
      { code: 'TB3-NULL', lot: '00', score: 95.0, fScores: { Tajwid: 29, Lagu: 24 } }
    ];
    for (const spec of tb3Specs) {
      const pId = generateUuid();
      const spId = generateUuid();
      const amId = generateUuid();
      await pg.exec(`
        INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status)
        VALUES ('${pId}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', '${spec.code}', '${spec.code}', 'Putra', '${spec.lot}', 'Berlangsung');
        INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
        VALUES ('${spId}', '${tenantJabarId}', '${pId}', '${f2StageTb3Id}', '${spec.lot}', 'Lengkap');
        INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
        VALUES ('${amId}', '${tenantJabarId}', '${spId}', '${questionPenyisihanId}');
        INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts, field_scores, total_deductions, final_score)
        VALUES ('${generateUuid()}', '${tenantJabarId}', '${spId}', '${amId}', '${judge1UserId}', '${f2RubricId}', 'in_progress', false, '{}'::jsonb, '${JSON.stringify(spec.fScores)}'::jsonb, 5, ${spec.score});
        BEGIN;
        SELECT set_config('mtq.rpc_finalize_active', 'true', true);
        UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${spId}'::uuid;
        COMMIT;
      `);
    }

    const tb3RankingRes = await supabaseDataService.computeStageRankingsRpc(f2StageTb3Id);
    const tb3Rankings = ((tb3RankingRes.data as any)?.rankings || []) as Array<any>;

    assert(
      '70. Fase 2.1 & 2.2 `compute_stage_rankings`: Regresi skor (#101=99.00, #103=95.63, #102=94.25, #104=92.63), tie-break kriteria ke-3 (Fashahah), dan NULLS LAST saat skor bidang NULL',
      regRankingRes.success === true &&
        regRankings.length === 4 &&
        regRankings[0]?.lottery_number === '101' &&
        Number(regRankings[0]?.final_score) === 99.0 &&
        regRankings[1]?.lottery_number === '103' &&
        Number(regRankings[1]?.final_score) === 95.63 &&
        regRankings[2]?.lottery_number === '102' &&
        Number(regRankings[2]?.final_score) === 94.25 &&
        regRankings[3]?.lottery_number === '104' &&
        Number(regRankings[3]?.final_score) === 92.63 &&
        tb3Rankings.length === 3 &&
        tb3Rankings[0]?.participant_name === 'TB3-A' &&
        tb3Rankings[0]?.rank === 1 &&
        tb3Rankings[1]?.participant_name === 'TB3-B' &&
        tb3Rankings[1]?.rank === 2 &&
        tb3Rankings[2]?.participant_name === 'TB3-NULL' &&
        tb3Rankings[2]?.rank === 3,
      `regLots: ${regRankings.map((r) => `${r.lottery_number}:${r.final_score}`).join(',')}, tb3Order: ${tb3Rankings.map((r) => `${r.participant_name}:#${r.rank}`).join(',')}`
    );

    // =========================================================================
    // 71. FASE 2.2 & 2.7: SERI IDENTIK PADA BATAS KUOTA (`UNRESOLVED_CRITICAL_TIE` vs `p_tie_resolution`) & STATUS 'Gugur'
    // =========================================================================
    const f2StageTieId = generateUuid();
    const f2StageNextId = generateUuid();
    const tiePart1Id = generateUuid();
    const tiePart2Id = generateUuid();

    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, champion_count, status, is_finalized)
      VALUES
        ('${f2StageTieId}', '${tenantJabarId}', '${f2BranchId}', 'Penyisihan Seri Identik F2', 32, 1, 3, 'Aktif', false),
        ('${f2StageNextId}', '${tenantJabarId}', '${f2BranchId}', 'Semifinal F2', 33, 1, 3, 'Menunggu', false);

      INSERT INTO judge_assignments (id, tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${generateUuid()}', '${tenantJabarId}', '${judge1UserId}', '${f2StageTieId}', '${f2BranchId}', 'Semua Bidang', 'Aktif');
    `);

    for (const [pId, lot, name] of [
      [tiePart1Id, '21', 'Peserta Seri Satu'],
      [tiePart2Id, '22', 'Peserta Seri Dua']
    ]) {
      const spId = generateUuid();
      const amId = generateUuid();
      await pg.exec(`
        INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status)
        VALUES ('${pId}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', 'TIE-${lot}', '${name}', 'Putra', '${lot}', 'Berlangsung');
        INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
        VALUES ('${spId}', '${tenantJabarId}', '${pId}', '${f2StageTieId}', '${lot}', 'Lengkap');
        INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
        VALUES ('${amId}', '${tenantJabarId}', '${spId}', '${questionPenyisihanId}');
        INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts, field_scores, total_deductions, final_score)
        VALUES ('${generateUuid()}', '${tenantJabarId}', '${spId}', '${amId}', '${judge1UserId}', '${f2RubricId}', 'in_progress', false, '{}'::jsonb, '{"Tajwid": 29, "Lagu": 24, "Fashahah": 28, "Suara": 15}'::jsonb, 4, 96.0);
        BEGIN;
        SELECT set_config('mtq.rpc_finalize_active', 'true', true);
        UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${spId}'::uuid;
        COMMIT;
      `);
    }

    // Percobaan 1: Tanpa p_tie_resolution -> WAJIB DITOLAK dengan UNRESOLVED_CRITICAL_TIE
    const blockedTieAdvanceRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: f2StageTieId,
      nextStageId: f2StageNextId,
      qualifiedParticipantIds: [tiePart1Id],
      overrideReasons: {}
    });

    // Percobaan 2: Dengan p_tie_resolution + p_override_reasons (>= 5 karakter) -> BERHASIL
    const resolvedTieAdvanceRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: f2StageTieId,
      nextStageId: f2StageNextId,
      qualifiedParticipantIds: [tiePart1Id],
      overrideReasons: {
        [tiePart1Id]: 'Keputusan Sidang Pleno Dewan Hakim: Unggul Adab Tilawah',
        [tiePart2Id]: 'Keputusan Sidang Pleno Dewan Hakim: Urutan Kedua'
      },
      tieResolution: {
        [tiePart1Id]: 1,
        [tiePart2Id]: 2
      }
    });

    const eliminatedStatusQ = await pg.query<{ id: string; status: string }>(`
      SELECT id::text, status FROM participants WHERE id IN ('${tiePart1Id}'::uuid, '${tiePart2Id}'::uuid);
    `);
    const qualPartRow = eliminatedStatusQ.rows.find((r) => r.id === tiePart1Id);
    const elimPartRow = eliminatedStatusQ.rows.find((r) => r.id === tiePart2Id);

    assert(
      '71. Fase 2.2 & 2.7 Seri Identik Seluruh Kriteria & Status Gugur: Ditolak tanpa p_tie_resolution + alasan >= 5 karakter, diterima saat dilengkapi, dan peserta tak lolos babak non-final berstatus Gugur',
      blockedTieAdvanceRes.success === false &&
        Boolean(blockedTieAdvanceRes.message?.includes('UNRESOLVED_CRITICAL_TIE')) &&
        resolvedTieAdvanceRes.success === true &&
        qualPartRow?.status === 'Menunggu' &&
        elimPartRow?.status === 'Gugur',
      `blockedMsg: ${blockedTieAdvanceRes.message}, resolvedOk: ${resolvedTieAdvanceRes.success}, qualStatus: ${qualPartRow?.status}, elimStatus: ${elimPartRow?.status}`
    );

    // =========================================================================
    // 71b. SERI PENUH JUARA 2 vs JUARA 3 DI BABAK FINAL & URUTAN KEPUTUSAN PLENO
    // =========================================================================
    const finalTieStageId = generateUuid();
    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, champion_count, status, is_finalized)
      VALUES ('${finalTieStageId}', '${tenantJabarId}', '${f2BranchId}', 'Final Seri Podium F2', 34, 3, 3, 'Aktif', false);
      INSERT INTO judge_assignments (id, tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${generateUuid()}', '${tenantJabarId}', '${judge1UserId}', '${finalTieStageId}', '${f2BranchId}', 'Semua Bidang', 'Aktif');
    `);
    const podiumSpecs = [
      { lot: '31', name: 'Finalis Juara Satu', score: 98.0, fs: { Tajwid: 30, Lagu: 25, Fashahah: 28, Suara: 15 } },
      { lot: '32', name: 'Finalis Seri A', score: 95.0, fs: { Tajwid: 29, Lagu: 24, Fashahah: 27, Suara: 15 } },
      { lot: '33', name: 'Finalis Seri B', score: 95.0, fs: { Tajwid: 29, Lagu: 24, Fashahah: 27, Suara: 15 } },
      { lot: '34', name: 'Finalis Keempat', score: 90.0, fs: { Tajwid: 27, Lagu: 22, Fashahah: 26, Suara: 15 } }
    ];
    const podiumIds: string[] = [];
    for (const spec of podiumSpecs) {
      const pId = generateUuid();
      const spId = generateUuid();
      const amId = generateUuid();
      podiumIds.push(pId);
      await pg.exec(`
        INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status)
        VALUES ('${pId}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', 'POD-${spec.lot}', '${spec.name}', 'Putra', '${spec.lot}', 'Berlangsung');
        INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
        VALUES ('${spId}', '${tenantJabarId}', '${pId}', '${finalTieStageId}', '${spec.lot}', 'Lengkap');
        INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
        VALUES ('${amId}', '${tenantJabarId}', '${spId}', '${questionPenyisihanId}');
        INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts, field_scores, total_deductions, final_score)
        VALUES ('${generateUuid()}', '${tenantJabarId}', '${spId}', '${amId}', '${judge1UserId}', '${f2RubricId}', 'in_progress', false, '{}'::jsonb, '${JSON.stringify(spec.fs)}'::jsonb, ${100 - spec.score}, ${spec.score});
        BEGIN;
        SELECT set_config('mtq.rpc_finalize_active', 'true', true);
        UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${spId}'::uuid;
        COMMIT;
      `);
    }
    const [champ1Id, tieAId, tieBId] = podiumIds;
    const podiumRankRes = await supabaseDataService.computeStageRankingsRpc(finalTieStageId);
    const podiumRows = ((podiumRankRes.data as any)?.rankings || []) as Array<any>;
    const tieARow = podiumRows.find((r) => r.participant_id === tieAId);
    const tieBRow = podiumRows.find((r) => r.participant_id === tieBId);

    const podiumBlockedRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: finalTieStageId,
      nextStageId: null,
      qualifiedParticipantIds: [],
      overrideReasons: {}
    });
    // Pleno memutuskan Seri B (nomor undian lebih besar) menjadi Juara 2, membuktikan nomor undian tidak menentukan
    const podiumResolvedRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: finalTieStageId,
      nextStageId: null,
      qualifiedParticipantIds: [],
      overrideReasons: {
        [tieAId]: 'Keputusan pleno seri peringkat #2: hasil penampilan ulang',
        [tieBId]: 'Keputusan pleno seri peringkat #2: hasil penampilan ulang'
      },
      tieResolution: { [tieBId]: 1, [tieAId]: 2 }
    });
    const podiumChampQ = await pg.query<{ participant_id: string; champion_rank: number | null }>(`
      SELECT participant_id::text, champion_rank FROM stage_participations WHERE stage_id = '${finalTieStageId}'::uuid;
    `);
    const champOf = (pid: string) => podiumChampQ.rows.find((r) => r.participant_id === pid)?.champion_rank;

    assert(
      '71b. Seri Penuh Juara 2 vs 3 di Babak Final: server menandai keduanya is_tied dengan peringkat #2 yang sama, pengesahan ditolak tanpa keputusan pleno, dan setelah keputusan pleno Juara 2/3 mengikuti urutan pleno (bukan nomor undian)',
      podiumRankRes.success === true &&
        tieARow?.is_tied === true &&
        tieBRow?.is_tied === true &&
        tieARow?.rank === 2 &&
        tieBRow?.rank === 2 &&
        podiumBlockedRes.success === false &&
        Boolean(podiumBlockedRes.message?.includes('UNRESOLVED_CRITICAL_TIE')) &&
        podiumResolvedRes.success === true &&
        Number(champOf(champ1Id)) === 1 &&
        Number(champOf(tieBId)) === 2 &&
        Number(champOf(tieAId)) === 3,
      `ranks: ${podiumRows.map((r) => `${r.lottery_number}:#${r.rank}:${r.is_tied}`).join(',')}, blocked: ${podiumBlockedRes.message}, resolved: ${podiumResolvedRes.success} ${podiumResolvedRes.message || ''}, champ: ${JSON.stringify(podiumChampQ.rows)}`
    );

    // 71c. Nilai bidang non-angka di field_scores tidak menyebabkan error (dianggap NULL)
    const fieldScoreQ = await pg.query<{ bad: string | null; good: string | null; alias: string | null; missing: string | null }>(`
      SELECT
        get_field_score('{"Tajwid": "abc"}'::jsonb, 'Tajwid')::text AS bad,
        get_field_score('{"Tajwid": 29.5}'::jsonb, 'Tajwid')::text AS good,
        get_field_score('{"TJW": 28}'::jsonb, 'Tajwid')::text AS alias,
        get_field_score('{}'::jsonb, 'Lagu')::text AS missing;
    `);
    const fsRow = fieldScoreQ.rows[0];
    assert(
      '71c. get_field_score Tahan Data Kotor: nilai non-angka dan bidang hilang menghasilkan NULL tanpa error, alias kode bidang (TJW) terbaca',
      fsRow?.bad === null && Number(fsRow?.good) === 29.5 && Number(fsRow?.alias) === 28 && fsRow?.missing === null,
      `row: ${JSON.stringify(fsRow)}`
    );

    // =========================================================================
    // 72. FASE 2.3 & 2.5: BABAK FINAL (`champion_rank`, `champion_title = 'Juara N'`, `is_qualified = FALSE`, SNAPSHOT `branch_id IS NULL`)
    // =========================================================================
    const f2FinalNullBranchStageId = generateUuid();
    const finPartIds: string[] = [];

    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, champion_count, status, is_finalized)
      VALUES ('${f2FinalNullBranchStageId}', '${tenantJabarId}', NULL, 'Final Umum Lintas Cabang F2', 40, 3, 3, 'Aktif', false);

      INSERT INTO judge_assignments (id, tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${generateUuid()}', '${tenantJabarId}', '${judge1UserId}', '${f2FinalNullBranchStageId}', NULL, 'Semua Bidang', 'Aktif');
    `);

    const finScores = [98.5, 97.0, 95.5, 93.0];
    for (let i = 0; i < finScores.length; i++) {
      const pId = generateUuid();
      finPartIds.push(pId);
      const spId = generateUuid();
      const amId = generateUuid();
      const sc = finScores[i];
      await pg.exec(`
        INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status)
        VALUES ('${pId}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', 'FIN-0${i + 1}', 'Finalis ${i + 1}', 'Putra', 'F0${i + 1}', 'Berlangsung');
        INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
        VALUES ('${spId}', '${tenantJabarId}', '${pId}', '${f2FinalNullBranchStageId}', 'F0${i + 1}', 'Lengkap');
        INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
        VALUES ('${amId}', '${tenantJabarId}', '${spId}', '${questionPenyisihanId}');
        INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts, field_scores, total_deductions, final_score)
        VALUES ('${generateUuid()}', '${tenantJabarId}', '${spId}', '${amId}', '${judge1UserId}', '${f2RubricId}', 'in_progress', false, '{}'::jsonb, '{"Tajwid": ${30 - (100 - sc)}, "Lagu": 25, "Fashahah": 30, "Suara": 15}'::jsonb, ${100 - sc}, ${sc});
        BEGIN;
        SELECT set_config('mtq.rpc_finalize_active', 'true', true);
        UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${spId}'::uuid;
        COMMIT;
      `);
    }

    const finAdvanceRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: f2FinalNullBranchStageId,
      nextStageId: null,
      qualifiedParticipantIds: [],
      overrideReasons: {}
    });

    const finSpCheck = await pg.query<{
      participant_id: string;
      rank: number;
      champion_rank: number | null;
      champion_title: string | null;
      is_qualified: boolean;
      qualification_reason: string;
    }>(`
      SELECT participant_id::text, rank, champion_rank, champion_title, is_qualified, qualification_reason
      FROM stage_participations
      WHERE stage_id = '${f2FinalNullBranchStageId}'::uuid
      ORDER BY rank ASC;
    `);

    const finSnapCheck = await pg.query<{ id: string; branch_id: string | null; cnt: number }>(`
      SELECT id::text, branch_id::text, jsonb_array_length(rankings_snapshot) AS cnt
      FROM stage_result_snapshots
      WHERE stage_id = '${f2FinalNullBranchStageId}'::uuid;
    `);

    assert(
      '72. Fase 2.3 & 2.5 Babak Final & Snapshot `branch_id IS NULL`: Mengisi champion_rank 1..3 & champion_title Juara 1..3 (tanpa Juara Harapan), is_qualified = FALSE, dan selalu menyimpan stage_result_snapshots meski branch_id NULL',
      finAdvanceRes.success === true &&
        finSpCheck.rows.length === 4 &&
        finSpCheck.rows[0]?.champion_rank === 1 &&
        finSpCheck.rows[0]?.champion_title === 'Juara 1' &&
        finSpCheck.rows[0]?.is_qualified === false &&
        finSpCheck.rows[1]?.champion_rank === 2 &&
        finSpCheck.rows[1]?.champion_title === 'Juara 2' &&
        finSpCheck.rows[2]?.champion_rank === 3 &&
        finSpCheck.rows[2]?.champion_title === 'Juara 3' &&
        finSpCheck.rows[3]?.champion_rank === null &&
        finSpCheck.rows[3]?.champion_title === null &&
        finSpCheck.rows[3]?.qualification_reason === 'Finalis Peringkat 4' &&
        finSnapCheck.rows.length === 1 &&
        finSnapCheck.rows[0]?.branch_id === null &&
        Number(finSnapCheck.rows[0]?.cnt) === 4,
      `finAdvance: ${finAdvanceRes.success} (${finAdvanceRes.message}), rows: ${JSON.stringify(finSpCheck.rows)}, snapCnt: ${finSnapCheck.rows.length}`
    );

    // =========================================================================
    // 73. FASE 2.4 & 2.6: HAKIM NONAKTIF DIABAIKAN & BOBOT BIDANG (`rubric_fields.weight`)
    // =========================================================================
    const inactiveJudgeStageId = generateUuid();
    const inactiveJudgePartId = generateUuid();
    const inactiveJudgeSpId = generateUuid();
    const inactiveJudgeAmId = generateUuid();

    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, status, is_finalized)
      VALUES ('${inactiveJudgeStageId}', '${tenantJabarId}', '${f2BranchId}', 'Babak Uji Hakim Nonaktif', 41, 1, 'Aktif', false);

      -- Hakim 1 Aktif, Hakim 2 Nonaktif pada judge_assignments
      INSERT INTO judge_assignments (id, tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES
        ('${generateUuid()}', '${tenantJabarId}', '${judge1UserId}', '${inactiveJudgeStageId}', '${f2BranchId}', 'Semua Bidang', 'Aktif'),
        ('${generateUuid()}', '${tenantJabarId}', '${judge2UserId}', '${inactiveJudgeStageId}', '${f2BranchId}', 'Lagu', 'Nonaktif');

      INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status)
      VALUES ('${inactiveJudgePartId}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', 'INJ-01', 'Peserta Uji Hakim Nonaktif', 'Putra', '51', 'Berlangsung');
      INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
      VALUES ('${inactiveJudgeSpId}', '${tenantJabarId}', '${inactiveJudgePartId}', '${inactiveJudgeStageId}', '51', 'Lengkap');
      INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
      VALUES ('${inactiveJudgeAmId}', '${tenantJabarId}', '${inactiveJudgeSpId}', '${questionPenyisihanId}');

      -- Hanya Hakim 1 (Aktif) yang menilai; Hakim 2 (Nonaktif) tidak menilai
      INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts, field_scores, total_deductions, final_score)
      VALUES ('${generateUuid()}', '${tenantJabarId}', '${inactiveJudgeSpId}', '${inactiveJudgeAmId}', '${judge1UserId}', '${f2RubricId}', 'in_progress', false, '{}'::jsonb, '{"Tajwid": 29, "Lagu": 24, "Fashahah": 28, "Suara": 15}'::jsonb, 4, 96.0);
      BEGIN;
      SELECT set_config('mtq.rpc_finalize_active', 'true', true);
      UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${inactiveJudgeSpId}'::uuid;
      COMMIT;
    `);

    await pg.exec(`
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
    `);
    const inactiveCompRes = await pg.query<{ res: any }>(`
      SELECT get_stage_completion_sql('${inactiveJudgeStageId}'::uuid) AS res;
    `);
    await pg.exec(`COMMIT;`);

    const inactiveRankRes = await supabaseDataService.computeStageRankingsRpc(inactiveJudgeStageId);
    const compData = inactiveCompRes.rows[0]?.res;
    const rankData = inactiveRankRes.data as any;

    assert(
      '73. Fase 2.4 Hakim Nonaktif Diabaikan: Penugasan hakim berstatus Nonaktif tidak menghalangi kelengkapan babak pada `get_stage_completion_sql` maupun `compute_stage_rankings`',
      Boolean(compData?.all_complete) === true &&
        Number(compData?.required_judge_count) === 1 &&
        Boolean(rankData?.all_finalized) === true &&
        Boolean(rankData?.can_finalize) === true,
      `compAllComplete: ${compData?.all_complete}, reqJudges: ${compData?.required_judge_count}, rankCanFinalize: ${rankData?.can_finalize}`
    );

    // =========================================================================
    // 74. FASE 3.1: VERIFIKASI BERKAS PESERTA (`verify_participant`)
    // =========================================================================
    const vPartId = generateUuid();
    const vStageId = generateUuid();
    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, status, is_finalized)
      VALUES ('${vStageId}', '${tenantJabarId}', '${f2BranchId}', 'Babak Uji Verifikasi Berkas', 50, 1, 'Aktif', false);

      INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status, verification_status)
      VALUES ('${vPartId}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', 'VRF-01', 'Peserta Uji Verifikasi', 'Putra', '99', 'Menunggu', 'Diajukan');
    `);

    // Coba undian saat status masih 'Diajukan' -> harus ditolak
    const unverifiedDrawRes = await supabaseDataService.drawLotteryServerRpc({
      tenantId: tenantJabarId,
      stageId: vStageId,
      branchId: f2BranchId,
      drawMode: 'both',
      participantIds: [vPartId],
      questionPoolIds: [questionPenyisihanId]
    });

    // Penolakan tanpa catatan (note < 5 karakter) -> harus ditolak
    const rejectWithoutNoteRes = await supabaseDataService.verifyParticipantRpc({
      tenantId: tenantJabarId,
      participantId: vPartId,
      status: 'Ditolak',
      note: 'kur'
    });

    // Verifikasi berkas disetujui ('Diverifikasi') oleh Admin
    const verifySuccessRes = await supabaseDataService.verifyParticipantRpc({
      tenantId: tenantJabarId,
      participantId: vPartId,
      status: 'Diverifikasi'
    });

    const checkVerifiedRow = await pg.query<{ verification_status: string; verified_by: string }>(`
      SELECT verification_status, verified_by::text FROM participants WHERE id = '${vPartId}'::uuid;
    `);

    assert(
      '74. Fase 3.1 Verifikasi Berkas: Undian menolak peserta belum diverifikasi, penolakan mewajibkan alasan (>= 5 karakter), dan verifikasi berhasil memperbarui status menjadi Diverifikasi',
      unverifiedDrawRes.success === false &&
        (unverifiedDrawRes.message?.includes('PARTICIPANT_NOT_VERIFIED') || false) &&
        rejectWithoutNoteRes.success === false &&
        verifySuccessRes.success === true &&
        checkVerifiedRow.rows[0]?.verification_status === 'Diverifikasi' &&
        Boolean(checkVerifiedRow.rows[0]?.verified_by),
      `unverifiedMsg: ${unverifiedDrawRes.message}, rejectNoteMsg: ${rejectWithoutNoteRes.message}, status: ${checkVerifiedRow.rows[0]?.verification_status}`
    );

    // =========================================================================
    // 75. FASE 3.2: UNDIAN NOMOR TAMPIL & MAQRA DI SERVER (`draw_lottery_server`)
    // =========================================================================
    const drawPart1Id = generateUuid();
    const drawPart2Id = generateUuid();
    const drawStageId = generateUuid();
    const drawQ1Id = generateUuid();
    const drawQ2Id = generateUuid();

    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, status, is_finalized)
      VALUES ('${drawStageId}', '${tenantJabarId}', '${f2BranchId}', 'Babak Uji Undian Server', 51, 1, 'Aktif', false);

      INSERT INTO questions (id, tenant_id, branch_id, code, title, surah_name, surah_number, start_ayah, end_ayah, page_number, page_start, page_end, status)
      VALUES
        ('${drawQ1Id}', '${tenantJabarId}', '${f2BranchId}', 'MQ-SRV-01', 'Soal Server 1', 'Al-Baqarah', 2, 1, 10, 2, 2, 3, 'Aktif'),
        ('${drawQ2Id}', '${tenantJabarId}', '${f2BranchId}', 'MQ-SRV-02', 'Soal Server 2', 'Al-Baqarah', 2, 11, 20, 3, 3, 4, 'Aktif');

      INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status, verification_status)
      VALUES
        ('${drawPart1Id}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', 'SRV-01', 'Peserta Undian 1', 'Putra', 'SRV-01', 'Menunggu', 'Diverifikasi'),
        ('${drawPart2Id}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', 'SRV-02', 'Peserta Undian 2', 'Putra', 'SRV-02', 'Menunggu', 'Diverifikasi');
    `);

    // Eksekusi drawLotteryServerRpc
    const serverDrawRes = await supabaseDataService.drawLotteryServerRpc({
      tenantId: tenantJabarId,
      stageId: drawStageId,
      branchId: f2BranchId,
      drawMode: 'both',
      questionsPerParticipant: 1,
      participantIds: [drawPart1Id, drawPart2Id],
      questionPoolIds: [drawQ1Id, drawQ2Id]
    });

    const drawLogCheck = await pg.query<{
      seed_hex: string;
      seed_sha256: string;
      draw_mode: string;
      results_count: number;
    }>(`
      SELECT seed_hex, seed_sha256, draw_mode, jsonb_array_length(draw_results) AS results_count
      FROM lottery_draw_logs
      WHERE stage_id = '${drawStageId}'::uuid
      ORDER BY created_at DESC LIMIT 1;
    `);

    const spMaqraCheck = await pg.query<{ cnt: string }>(`
      SELECT COUNT(*)::text AS cnt FROM assigned_maqras
      WHERE stage_participation_id IN (
        SELECT id FROM stage_participations WHERE stage_id = '${drawStageId}'::uuid
      );
    `);

    // Coba undian ulang tanpa alasan jika baris sudah ada -> harus ditolak jika reason < 5 chars
    const manualOverrideBlockedRes = await supabaseDataService.commitLotteryDrawRpc({
      tenantId: tenantJabarId,
      stageId: drawStageId,
      stageName: 'Babak Uji Undian Server',
      branchId: f2BranchId,
      notes: 'ok', // < 5 karakter
      results: [{ participantId: drawPart1Id, questionIds: [drawQ1Id] }]
    });

    assert(
      '75. Fase 3.2 Undian Server CSPRNG: draw_lottery_server mencatat seed_hex, seed_sha256, draw_mode, menetapkan assigned_maqras unik, dan commit_lottery_draw mewajibkan alasan override >= 5 karakter',
      serverDrawRes.success === true &&
        Boolean(drawLogCheck.rows[0]?.seed_hex) &&
        Boolean(drawLogCheck.rows[0]?.seed_sha256) &&
        drawLogCheck.rows[0]?.draw_mode === 'both' &&
        Number(drawLogCheck.rows[0]?.results_count) === 2 &&
        Number(spMaqraCheck.rows[0]?.cnt) === 2 &&
        manualOverrideBlockedRes.success === false &&
        (manualOverrideBlockedRes.message?.includes('LOTTERY_OVERRIDE_REASON_REQUIRED') || false),
      `drawSuccess: ${serverDrawRes.success}, seedSha: ${drawLogCheck.rows[0]?.seed_sha256}, overrideMsg: ${manualOverrideBlockedRes.message}`
    );

    // =========================================================================
    // 75b. UNDIAN DAPAT DIREPRODUKSI DARI SEED (`verify_lottery_draw`)
    // =========================================================================
    const reproPartIds = [generateUuid(), generateUuid(), generateUuid(), generateUuid(), generateUuid()];
    const reproStageId = generateUuid();
    await pg.exec(`
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, status, is_finalized)
      VALUES ('${reproStageId}', '${tenantJabarId}', '${f2BranchId}', 'Babak Uji Reproduksi Undian', 52, 1, 'Aktif', false);
      INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status, verification_status)
      VALUES
        ${reproPartIds
          .map(
            (pid, i) =>
              `('${pid}', '${tenantJabarId}', '${kafilahBandungId}', '${f2BranchId}', 'RPR-0${i + 1}', 'Peserta Reproduksi ${i + 1}', 'Putra', 'RPR-0${i + 1}', 'Menunggu', 'Diverifikasi')`
          )
          .join(',\n        ')};
    `);
    const reproDrawRes = await supabaseDataService.drawLotteryServerRpc({
      tenantId: tenantJabarId,
      stageId: reproStageId,
      branchId: f2BranchId,
      drawMode: 'lottery_number',
      questionsPerParticipant: 1,
      participantIds: reproPartIds
    });
    const reproLog = await pg.query<{ id: string; seed_hex: string; seed_sha256: string; participant_ids: string[] }>(`
      SELECT id, seed_hex, seed_sha256, participant_ids FROM lottery_draw_logs
      WHERE stage_id = '${reproStageId}'::uuid ORDER BY created_at DESC LIMIT 1;
    `);
    const reproRow = reproLog.rows[0];
    // Hitung ulang urutan secara independen dari seed (tanpa memanggil fungsi undian)
    const independentOrder = await pg.query<{ pid: string }>(`
      SELECT pid FROM unnest(ARRAY[${reproPartIds.map((p) => `'${p}'`).join(',')}]::text[]) AS pid
      ORDER BY encode(sha256(convert_to('${reproRow?.seed_hex}' || ':' || pid || ':', 'UTF8')), 'hex'), pid::uuid;
    `);
    const independentSha = await pg.query<{ sha: string }>(
      `SELECT encode(sha256(convert_to('${reproRow?.seed_hex}', 'UTF8')), 'hex') AS sha;`
    );
    await pg.exec(`SELECT set_config('request.jwt.claim.sub', '${adminUserId}', false);`);
    const verifyRes = await pg.query<{ res: any }>(`SELECT verify_lottery_draw('${reproRow?.id}'::uuid) AS res;`);
    await pg.exec(`SELECT set_config('request.jwt.claim.sub', '', false);`);
    const verifyObj = verifyRes.rows[0]?.res || {};
    const migrationHasNoRandom = !/random\(\)|md5\(/.test(
      lottery20261115Sql.slice(lottery20261115Sql.indexOf('CREATE OR REPLACE FUNCTION public.draw_lottery_server'))
    );

    assert(
      '75b. Undian Server Dapat Direproduksi: urutan peserta dihitung ulang secara independen dari seed_hex identik dengan hasil tercatat, seed_sha256 adalah SHA-256 asli, verify_lottery_draw memvalidasi, dan tidak ada random()/md5 di draw_lottery_server',
      reproDrawRes.success === true &&
        independentOrder.rows.map((r) => r.pid).join(',') === (reproRow?.participant_ids || []).join(',') &&
        independentSha.rows[0]?.sha === reproRow?.seed_sha256 &&
        reproRow?.seed_sha256?.length === 64 &&
        verifyObj.participant_order_valid === true &&
        verifyObj.seed_sha256_valid === true &&
        migrationHasNoRandom,
      `drawOk: ${reproDrawRes.success} ${reproDrawRes.message || ''}, recorded: ${(reproRow?.participant_ids || []).join(',')}, independent: ${independentOrder.rows
        .map((r) => r.pid)
        .join(',')}, verify: ${JSON.stringify(verifyObj)}`
    );


    // =========================================================================
    // 80–90. AUDIT LANJUTAN KELOMPOK 1–2: INTEGRITAS HASIL (dijalankan sebagai ROLE authenticated)
    // =========================================================================
    const savedAuthUserBeforeIntegrity = currentAuthUser;
    await pg.exec(`SELECT set_config('mtq.rpc_participation_setup', 'false', false);`);

    const runAs = async (userId: string, sql: string) => {
      try {
        await pg.exec(`BEGIN; SELECT set_config('request.jwt.claim.sub', '${userId}', true); SET LOCAL ROLE authenticated;`);
        const r = await pg.query<any>(sql);
        await pg.exec('COMMIT;');
        return { ok: true, rows: r.rows, error: '' };
      } catch (e: any) {
        await pg.exec('ROLLBACK;');
        return { ok: false, rows: [] as any[], error: String(e?.message || e) };
      }
    };
    const asSuper = async (sql: string) => {
      await pg.exec(`SELECT set_config('mtq.rpc_participation_setup', 'true', false);`);
      try {
        await pg.exec(sql);
      } finally {
        await pg.exec(`SELECT set_config('mtq.rpc_participation_setup', 'false', false);`);
      }
    };
    const finalizeAsSuper = (spId: string) =>
      asSuper(`BEGIN; SELECT set_config('mtq.rpc_finalize_active','true',true);
        UPDATE judge_assessments SET status='finalized', is_locked=true WHERE stage_participation_id='${spId}'::uuid; COMMIT;`);

    const igBranchId = generateUuid();
    const igAdminId = generateUuid();
    const igJudgeTajwidId = generateUuid();
    const igJudgeAllId = generateUuid();
    const tjwFieldId = '33333333-3333-4333-8333-333333333401';
    await asSuper(`
      INSERT INTO auth.users (id, email) VALUES
        ('${igAdminId}', 'ig-admin@jabar.mtq.id'), ('${igJudgeTajwidId}', 'ig-tajwid@jabar.mtq.id'), ('${igJudgeAllId}', 'ig-all@jabar.mtq.id');
      INSERT INTO tenant_memberships (tenant_id, profile_id, role, status) VALUES
        ('${tenantJabarId}', '${igAdminId}', 'admin', 'Aktif'),
        ('${tenantJabarId}', '${igJudgeTajwidId}', 'judge', 'Aktif'),
        ('${tenantJabarId}', '${igJudgeAllId}', 'judge', 'Aktif');
      INSERT INTO branches (id, tenant_id, code, name, status) VALUES ('${igBranchId}', '${tenantJabarId}', 'IG-TLW', 'Cabang Uji Integritas', 'Aktif');
    `);

    // Pembuat babak + peserta lengkap dengan maqra (tanpa penilaian)
    const makeStage = async (name: string, order: number, quota: number, champ = 3) => {
      const id = generateUuid();
      await asSuper(`INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, champion_count, status, is_finalized)
        VALUES ('${id}', '${tenantJabarId}', '${igBranchId}', '${name}', ${order}, ${quota}, ${champ}, 'Aktif', false);`);
      return id;
    };
    const makeEntrant = async (stageId: string, lot: string, name: string, verification = 'Diverifikasi') => {
      const pId = generateUuid();
      const spId = generateUuid();
      const amId = generateUuid();
      await asSuper(`
        INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status, verification_status)
        VALUES ('${pId}', '${tenantJabarId}', '${kafilahBandungId}', '${igBranchId}', 'IG-${lot}', '${name}', 'Putra', '${lot}', 'Berlangsung', '${verification}');
        INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
        VALUES ('${spId}', '${tenantJabarId}', '${pId}', '${stageId}', '${lot}', 'Belum Dimulai');
        INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
        VALUES ('${amId}', '${tenantJabarId}', '${spId}', '${questionPenyisihanId}');
      `);
      return { pId, spId, amId };
    };
    const addSheet = async (judgeId: string, e: { spId: string; amId: string }, errorCounts: Record<string, number> = {}) => {
      const id = generateUuid();
      await asSuper(`INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts)
        VALUES ('${id}', '${tenantJabarId}', '${e.spId}', '${e.amId}', '${judgeId}', '${rubricSeniBacaId}', 'in_progress', false, '${JSON.stringify(errorCounts)}'::jsonb);`);
      return id;
    };

    // ---------- 80. K1: hasil babak yang sudah disahkan terkunci ----------
    const k1Stage = await makeStage('IG Penyisihan K1', 1, 1);
    const k1Next = await makeStage('IG Final K1', 2, 1);
    await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${k1Stage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
    const k1a = await makeEntrant(k1Stage, '801', 'K1 Juara');
    const k1b = await makeEntrant(k1Stage, '802', 'K1 Gugur');
    const k1SheetA = await addSheet(igJudgeAllId, k1a);
    const k1SheetB = await addSheet(igJudgeAllId, k1b, { MKH: 3 });
    await runAs(igJudgeAllId, `SELECT finalize_judge_assessment('${k1SheetA}'::uuid)`);
    await runAs(igJudgeAllId, `SELECT finalize_judge_assessment('${k1SheetB}'::uuid)`);
    const k1EarlyResultEdit = await runAs(igAdminId, `UPDATE stage_participations SET final_score = 100, rank = 1 WHERE id = '${k1b.spId}'`);
    const k1Advance = await runAs(igAdminId, `SELECT advance_stage_qualifiers('${k1Stage}'::uuid, '${k1Next}'::uuid, ARRAY['${k1a.pId}']::uuid[], '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`);
    const k1EditAfter = await runAs(igAdminId, `UPDATE stage_participations SET is_qualified = true, qualification_reason = 'ubah' WHERE id = '${k1b.spId}'`);
    const k1DeleteAfter = await runAs(igAdminId, `DELETE FROM stage_participations WHERE id = '${k1a.spId}'`);
    const k1SneakIntoNext = await runAs(
      igAdminId,
      `INSERT INTO stage_participations (tenant_id, participant_id, stage_id, lottery_number, status) VALUES ('${tenantJabarId}', '${k1b.pId}', '${k1Next}', '802', 'Belum Dimulai')`
    );
    const k1NextRows = await pg.query<{ participant_id: string }>(`SELECT participant_id::text FROM stage_participations WHERE stage_id = '${k1Next}'`);

    assert(
      '80. K1 Hasil Babak Terkunci: admin tidak dapat mengubah nilai/peringkat secara langsung, tidak dapat mengubah atau menghapus data babak yang sudah disahkan, dan tidak dapat menyisipkan peserta gugur ke babak lanjutan',
      k1EarlyResultEdit.ok === false &&
        k1EarlyResultEdit.error.includes('STAGE_RESULT_RPC_ONLY') &&
        k1Advance.ok === true &&
        k1EditAfter.ok === false &&
        k1EditAfter.error.includes('STAGE_RESULT_LOCKED') &&
        k1DeleteAfter.ok === false &&
        k1SneakIntoNext.ok === false &&
        k1SneakIntoNext.error.includes('STAGE_ENTRY_VIA_QUALIFICATION_ONLY') &&
        k1NextRows.rows.length === 1 &&
        k1NextRows.rows[0].participant_id === k1a.pId,
      `early: ${k1EarlyResultEdit.error}, advance: ${k1Advance.ok} ${k1Advance.error}, editAfter: ${k1EditAfter.error}, delete: ${k1DeleteAfter.error}, sneak: ${k1SneakIntoNext.error}, nextRows: ${k1NextRows.rows.length}`
    );

    // ---------- 81. K2: lembar nilai dengan maqra pinjaman ditolak ----------
    const k2Stage = await makeStage('IG Penyisihan K2', 1, 2);
    await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${k2Stage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
    const k2a = await makeEntrant(k2Stage, '811', 'K2 A');
    const k2b = await makeEntrant(k2Stage, '812', 'K2 B');
    const k2Borrowed = await runAs(
      igJudgeAllId,
      `INSERT INTO judge_assessments (tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts)
       VALUES ('${tenantJabarId}', '${k2a.spId}', '${k2b.amId}', '${igJudgeAllId}', '${rubricSeniBacaId}', 'in_progress', false, '{}'::jsonb)`
    );
    const k2Own = await runAs(
      igJudgeAllId,
      `INSERT INTO judge_assessments (tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts)
       VALUES ('${tenantJabarId}', '${k2a.spId}', '${k2a.amId}', '${igJudgeAllId}', '${rubricSeniBacaId}', 'in_progress', false, '{}'::jsonb)`
    );
    assert(
      '81. K2 Maqra Pinjaman Ditolak: hakim tidak dapat membuat lembar nilai peserta memakai maqra milik peserta lain, sedangkan maqra milik sendiri diterima',
      k2Borrowed.ok === false && k2Borrowed.error.includes('ASSESSMENT_MAQRA_MISMATCH') && k2Own.ok === true,
      `borrowed: ${k2Borrowed.error}, own: ${k2Own.ok} ${k2Own.error}`
    );

    // ---------- 82. K3: hakim hanya memotong bidang tugasnya ----------
    const k3Stage = await makeStage('IG Penyisihan K3', 1, 2);
    await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, rubric_field_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${igJudgeTajwidId}', '${k3Stage}', '${igBranchId}', '${tjwFieldId}', 'Tajwid', 'Aktif');`);
    const k3a = await makeEntrant(k3Stage, '821', 'K3 A');
    const k3b = await makeEntrant(k3Stage, '822', 'K3 B');
    const k3ForeignSheet = await addSheet(igJudgeTajwidId, k3a, { MKH: 1, LAG: 10 });
    const k3OwnSheet = await addSheet(igJudgeTajwidId, k3b, { MKH: 2 });
    const k3Foreign = await runAs(igJudgeTajwidId, `SELECT finalize_judge_assessment('${k3ForeignSheet}'::uuid) AS r`);
    const k3Own = await runAs(igJudgeTajwidId, `SELECT finalize_judge_assessment('${k3OwnSheet}'::uuid) AS r`);
    const k3OwnScore = await pg.query<{ final_score: string }>(`SELECT final_score::text FROM judge_assessments WHERE id = '${k3OwnSheet}'`);
    assert(
      '82. K3 Batas Bidang Hakim: hakim Tajwid ditolak saat memotong bidang Lagu (JUDGE_FIELD_VIOLATION), dan berhasil memfinalisasi potongan Tajwid sendiri (nilai 98.00)',
      k3Foreign.ok === false &&
        k3Foreign.error.includes('JUDGE_FIELD_VIOLATION') &&
        k3Own.ok === true &&
        Number(k3OwnScore.rows[0]?.final_score) === 98,
      `foreign: ${k3Foreign.error}, own: ${k3Own.ok} ${k3Own.error}, score: ${k3OwnScore.rows[0]?.final_score}`
    );

    // ---------- 82b. Admin hanya memantau: tidak dapat mengisi, mengubah, atau mengunci nilai hakim ----------
    const adminSheet = await pg.query<{ id: string }>(
      `SELECT id::text FROM judge_assessments WHERE stage_participation_id = '${k2a.spId}' AND judge_profile_id = '${igJudgeAllId}' LIMIT 1`
    );
    const adminSheetId = adminSheet.rows[0]?.id;
    const adminInsertOwn = await runAs(
      igAdminId,
      `INSERT INTO judge_assessments (tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts)
       VALUES ('${tenantJabarId}', '${k2b.spId}', '${k2b.amId}', '${igAdminId}', '${rubricSeniBacaId}', 'in_progress', false, '{}'::jsonb)`
    );
    const adminInsertAsJudge = await runAs(
      igAdminId,
      `INSERT INTO judge_assessments (tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts)
       VALUES ('${tenantJabarId}', '${k2b.spId}', '${k2b.amId}', '${igJudgeAllId}', '${rubricSeniBacaId}', 'in_progress', false, '{}'::jsonb)`
    );
    const adminUpdate = await runAs(
      igAdminId,
      `UPDATE judge_assessments SET error_counts = '{"MKH": 9}'::jsonb WHERE id = '${adminSheetId}' RETURNING id`
    );
    const adminFinalize = await runAs(igAdminId, `SELECT finalize_judge_assessment('${adminSheetId}'::uuid) AS r`);
    const adminView = await runAs(igAdminId, `SELECT id FROM judge_assessments WHERE id = '${adminSheetId}'`);
    const sheetAfter = await pg.query<{ error_counts: unknown }>(`SELECT error_counts FROM judge_assessments WHERE id = '${adminSheetId}'`);
    assert(
      '82b. Admin Hanya Memantau: admin dapat melihat lembar hakim, tetapi tidak dapat membuat lembar (atas nama sendiri maupun hakim), mengubah, atau mengunci nilai',
      !!adminSheetId &&
        adminInsertOwn.ok === false &&
        adminInsertAsJudge.ok === false &&
        (adminUpdate.ok === false || (adminUpdate.rows?.length ?? 0) === 0) &&
        adminFinalize.ok === false &&
        adminView.ok === true &&
        (adminView.rows?.length ?? 0) === 1 &&
        JSON.stringify(sheetAfter.rows[0]?.error_counts || {}).indexOf('9') === -1,
      `sheet: ${adminSheetId}, insOwn: ${adminInsertOwn.ok} ${adminInsertOwn.error}, insJudge: ${adminInsertAsJudge.ok} ${adminInsertAsJudge.error}, upd: ${adminUpdate.ok} ${adminUpdate.rows?.length}, fin: ${adminFinalize.ok} ${adminFinalize.error}, view: ${adminView.rows?.length}`
    );

    // ---------- 83. K4: log undian append-only ----------
    const k4LogId = generateUuid();
    await asSuper(`INSERT INTO lottery_draw_logs (id, tenant_id, stage_name, branch_name, level_name, actor_id, actor_name, questions_per_participant, draw_results)
      VALUES ('${k4LogId}', '${tenantJabarId}', 'IG Undian', 'Cabang Uji Integritas', 'Semua', '${igAdminId}', 'Admin IG', 1, '[]'::jsonb);`);
    const k4Update = await runAs(igAdminId, `UPDATE lottery_draw_logs SET seed_hex = 'deadbeef' WHERE id = '${k4LogId}'`);
    const k4Delete = await runAs(igAdminId, `DELETE FROM lottery_draw_logs WHERE id = '${k4LogId}'`);
    const k4Still = await pg.query(`SELECT 1 FROM lottery_draw_logs WHERE id = '${k4LogId}'`);
    assert(
      '83. K4 Log Undian Append-Only: admin tidak dapat mengubah maupun menghapus log undian',
      k4Update.ok === false && k4Delete.ok === false && k4Still.rows.length === 1,
      `update: ${k4Update.error}, delete: ${k4Delete.error}`
    );

    // ---------- 83b. HAKIM MULTI-BIDANG: satu hakim memegang satu atau beberapa bidang ----------
    // Hakim A = Tajwid + Fashahah, Hakim B = Lagu (lalu ditambah Suara), Hakim C = Tajwid.
    const mfJudgeA = generateUuid();
    const mfJudgeB = generateUuid();
    const mfJudgeC = generateUuid();
    const fsaFieldId = '33333333-3333-4333-8333-333333333402';
    const lagFieldId = '33333333-3333-4333-8333-333333333403';
    const suaFieldId = '33333333-3333-4333-8333-333333333404';
    await asSuper(`
      INSERT INTO auth.users (id, email) VALUES
        ('${mfJudgeA}', 'mf-a@jabar.mtq.id'), ('${mfJudgeB}', 'mf-b@jabar.mtq.id'), ('${mfJudgeC}', 'mf-c@jabar.mtq.id');
      INSERT INTO tenant_memberships (tenant_id, profile_id, role, status) VALUES
        ('${tenantJabarId}', '${mfJudgeA}', 'judge', 'Aktif'),
        ('${tenantJabarId}', '${mfJudgeB}', 'judge', 'Aktif'),
        ('${tenantJabarId}', '${mfJudgeC}', 'judge', 'Aktif');
    `);
    const mfStage = await makeStage('IG Penyisihan Multi Bidang', 1, 2);
    const mfNext = await makeStage('IG Final Multi Bidang', 2, 2);
    const mfAssign = (judgeId: string, fieldId: string, label: string) =>
      runAs(
        igAdminId,
        `INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, rubric_field_id, judge_field, status)
         VALUES ('${tenantJabarId}', '${judgeId}', '${mfStage}', '${igBranchId}', '${fieldId}', '${label}', 'Aktif') RETURNING id`
      );
    await mfAssign(mfJudgeA, tjwFieldId, 'Tajwid');
    await mfAssign(mfJudgeA, fsaFieldId, 'Fashahah');
    await mfAssign(mfJudgeB, lagFieldId, 'Lagu');
    await mfAssign(mfJudgeC, tjwFieldId, 'Tajwid');
    const mfDuplicate = await mfAssign(mfJudgeA, tjwFieldId, 'Tajwid');
    const mfA = await makeEntrant(mfStage, '861', 'MF Peserta A');
    const mfB = await makeEntrant(mfStage, '862', 'MF Peserta B');
    const mfCompletionUncovered = await runAs(igAdminId, `SELECT get_stage_completion_sql('${mfStage}'::uuid) AS r`);
    await asSuper(`INSERT INTO competition_rule_configs (tenant_id, branch_id, rubric_version_id, tie_break_order, quota_per_stage, status)
      VALUES ('${tenantJabarId}', '${igBranchId}', '${rubricSeniBacaId}', ARRAY['total','Tajwid','Lagu','Fashahah'], '{}'::jsonb, 'Aktif');`);
    const mfCompletionUncovered2 = await runAs(igAdminId, `SELECT get_stage_completion_sql('${mfStage}'::uuid) AS r`);

    const mfFinalize = async (judgeId: string, e: { spId: string; amId: string }, counts: Record<string, number>) => {
      const id = await addSheet(judgeId, e, counts);
      return runAs(judgeId, `SELECT finalize_judge_assessment('${id}'::uuid) AS r`);
    };
    // Hakim A memotong dua bidangnya sekaligus -> sah
    const mfA_twoFields = await mfFinalize(mfJudgeA, mfA, { MKH: 2, FSH: 1 });
    // Hakim B (Lagu) memotong Tajwid -> ditolak
    const mfB_foreign = await mfFinalize(mfJudgeB, mfA, { MKH: 1 });
    await asSuper(`DELETE FROM judge_assessments WHERE judge_profile_id = '${mfJudgeB}' AND status <> 'finalized';`);
    await mfFinalize(mfJudgeB, mfA, { LAG: 2 });
    await mfFinalize(mfJudgeC, mfA, { MKH: 4 });
    await mfFinalize(mfJudgeA, mfB, {});
    await mfFinalize(mfJudgeB, mfB, {});
    await mfFinalize(mfJudgeC, mfB, {});
    const mfAdvanceBlocked = await runAs(
      igAdminId,
      `SELECT advance_stage_qualifiers('${mfStage}'::uuid, '${mfNext}'::uuid, ARRAY['${mfA.pId}','${mfB.pId}']::uuid[], '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`
    );
    // Hakim B ditambah bidang Suara (jadi dua bidang): semua bidang tercakup
    await mfAssign(mfJudgeB, suaFieldId, 'Suara');
    const mfRanking = await runAs(igAdminId, `SELECT compute_stage_rankings('${mfStage}'::uuid) AS r`);
    const mfRows = ((mfRanking.rows[0]?.r?.rankings || []) as Array<any>);
    const mfRowA = mfRows.find((r) => r.participant_id === mfA.pId);
    const mfAdvance = await runAs(
      igAdminId,
      `SELECT advance_stage_qualifiers('${mfStage}'::uuid, '${mfNext}'::uuid, ARRAY['${mfA.pId}','${mfB.pId}']::uuid[], '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`
    );
    // Peserta A: Tajwid = rata-rata hakim A (28) & C (26) = 27; Fashahah hanya hakim A = 29;
    // Lagu hanya hakim B = 24; Suara 15 -> total 95.00 (cara lama: rata-rata 97, 99, 96 = 97.33)
    assert(
      '83b. Hakim Multi-Bidang: satu hakim bisa memegang dua bidang dan memotong keduanya, potongan di luar bidangnya ditolak, penugasan kembar ditolak, babak tidak bisa disahkan selama ada bidang tanpa hakim, dan nilai bidang dirata-rata hanya dari hakim pemegang bidang itu',
      mfDuplicate.ok === false &&
        mfDuplicate.error.includes('JUDGE_ASSIGNMENT_DUPLICATE') &&
        mfCompletionUncovered.ok === true &&
        mfCompletionUncovered2.rows[0]?.r?.blocking_code === 'FIELD_WITHOUT_JUDGE' &&
        JSON.stringify(mfCompletionUncovered2.rows[0]?.r?.uncovered_fields) === '["Suara"]' &&
        mfA_twoFields.ok === true &&
        mfB_foreign.ok === false &&
        mfB_foreign.error.includes('JUDGE_FIELD_VIOLATION') &&
        mfAdvanceBlocked.ok === false &&
        mfAdvanceBlocked.error.includes('FIELD_WITHOUT_JUDGE') &&
        Number(mfRowA?.final_score) === 95 &&
        Number(mfRowA?.field_scores?.Tajwid) === 27 &&
        Number(mfRowA?.field_scores?.Fashahah) === 29 &&
        Number(mfRowA?.field_scores?.Lagu) === 24 &&
        mfRanking.rows[0]?.r?.can_finalize === true &&
        mfAdvance.ok === true,
      `dup: ${mfDuplicate.error}, uncovered: ${JSON.stringify(mfCompletionUncovered2.rows[0]?.r)}, twoFields: ${mfA_twoFields.ok} ${mfA_twoFields.error}, foreign: ${mfB_foreign.error}, blocked: ${mfAdvanceBlocked.error}, rowA: ${JSON.stringify(mfRowA)}, advance: ${mfAdvance.ok} ${mfAdvance.error}`
    );
    // Kembalikan cabang uji ke kondisi tanpa aturan aktif agar tes berikutnya tidak terpengaruh
    await asSuper(`DELETE FROM competition_rule_configs WHERE tenant_id = '${tenantJabarId}' AND branch_id = '${igBranchId}';`);

    // ---------- 84. T1: keputusan pleno wajib lengkap & valid ----------
    const t1Stage = await makeStage('IG Final T1', 1, 3, 3);
    await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${t1Stage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
    const t1a = await makeEntrant(t1Stage, '843', 'T1 Finalis A');
    const t1b = await makeEntrant(t1Stage, '841', 'T1 Finalis B');
    const t1c = await makeEntrant(t1Stage, '842', 'T1 Finalis C');
    for (const e of [t1a, t1b, t1c]) {
      await addSheet(igJudgeAllId, e, { MKH: 2 });
      await finalizeAsSuper(e.spId);
    }
    const reasonAll = (txt: string) =>
      JSON.stringify({ [t1a.pId]: txt, [t1b.pId]: txt, [t1c.pId]: txt }).replace(/'/g, "''");
    const callT1 = (reasons: string, resolution: Record<string, number>) =>
      runAs(
        igAdminId,
        `SELECT advance_stage_qualifiers('${t1Stage}'::uuid, NULL, ARRAY[]::uuid[], '${reasons}'::jsonb, '[]'::jsonb, '${JSON.stringify(resolution)}'::jsonb) AS r`
      );
    const t1Partial = await callT1(JSON.stringify({ [t1a.pId]: 'keputusan pleno hanya A' }), { [t1a.pId]: 1 });
    const t1Duplicate = await callT1(reasonAll('hasil penampilan ulang'), { [t1a.pId]: 1, [t1b.pId]: 1, [t1c.pId]: 2 });
    const t1OutOfRange = await callT1(reasonAll('hasil penampilan ulang'), { [t1a.pId]: 1, [t1b.pId]: 2, [t1c.pId]: 5 });
    const t1Full = await callT1(reasonAll('hasil penampilan ulang'), { [t1c.pId]: 1, [t1a.pId]: 2, [t1b.pId]: 3 });
    const t1Champs = await pg.query<{ participant_id: string; champion_rank: number }>(
      `SELECT participant_id::text, champion_rank FROM stage_participations WHERE stage_id = '${t1Stage}'`
    );
    const champOfT1 = (pid: string) => t1Champs.rows.find((r) => r.participant_id === pid)?.champion_rank;
    assert(
      '84. T1 Keputusan Pleno Lengkap: keputusan untuk sebagian peserta seri, urutan ganda, atau urutan di luar 1..n ditolak; keputusan lengkap diterima dan Juara 1–3 mengikuti urutan pleno',
      t1Partial.ok === false &&
        t1Duplicate.ok === false &&
        t1OutOfRange.ok === false &&
        t1Full.ok === true &&
        Number(champOfT1(t1c.pId)) === 1 &&
        Number(champOfT1(t1a.pId)) === 2 &&
        Number(champOfT1(t1b.pId)) === 3,
      `partial: ${t1Partial.ok}, duplicate: ${t1Duplicate.ok}, range: ${t1OutOfRange.ok}, full: ${t1Full.ok} ${t1Full.error}, champs: ${JSON.stringify(t1Champs.rows)}`
    );

    // ---------- 85. T2: hakim yang sudah memfinalisasi tidak bisa dinonaktifkan diam-diam ----------
    const t2Stage = await makeStage('IG Penyisihan T2', 1, 1);
    const t2AsgId = generateUuid();
    await asSuper(`INSERT INTO judge_assignments (id, tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${t2AsgId}', '${tenantJabarId}', '${igJudgeTajwidId}', '${t2Stage}', '${igBranchId}', 'Tajwid', 'Aktif');`);
    const t2e = await makeEntrant(t2Stage, '851', 'T2 Peserta');
    await addSheet(igJudgeTajwidId, t2e, { MKH: 1 });
    await finalizeAsSuper(t2e.spId);
    const t2DeactivateAsg = await runAs(igAdminId, `UPDATE judge_assignments SET status = 'Nonaktif' WHERE id = '${t2AsgId}'`);
    const t2DeleteAsg = await runAs(igAdminId, `DELETE FROM judge_assignments WHERE id = '${t2AsgId}'`);
    const t2DeactivateMember = await runAs(
      igAdminId,
      `UPDATE tenant_memberships SET status = 'Nonaktif' WHERE tenant_id = '${tenantJabarId}' AND profile_id = '${igJudgeTajwidId}'`
    );
    const t2ShortReason = await runAs(igAdminId, `SELECT release_judge_with_reason('${tenantJabarId}'::uuid, '${igJudgeTajwidId}'::uuid, 'sakit', '${t2Stage}'::uuid) AS r`);
    const t2Release = await runAs(
      igAdminId,
      `SELECT release_judge_with_reason('${tenantJabarId}'::uuid, '${igJudgeTajwidId}'::uuid, 'Hakim berhalangan tetap, diganti sesuai keputusan pleno', '${t2Stage}'::uuid) AS r`
    );
    const t2Audit = await pg.query(`SELECT 1 FROM audit_logs WHERE action = 'JUDGE_RELEASED' AND tenant_id = '${tenantJabarId}'`);
    assert(
      '85. T2 Stabilitas Dewan Hakim: penugasan/keanggotaan hakim yang sudah memfinalisasi nilai pada babak berjalan tidak dapat dinonaktifkan atau dihapus langsung; pelepasan hanya lewat release_judge_with_reason (alasan >= 10 karakter) dan tercatat di audit',
      t2DeactivateAsg.ok === false &&
        t2DeactivateAsg.error.includes('JUDGE_HAS_FINALIZED_SHEETS') &&
        t2DeleteAsg.ok === false &&
        t2DeactivateMember.ok === false &&
        t2ShortReason.ok === false &&
        t2Release.ok === true &&
        t2Audit.rows.length >= 1,
      `deact: ${t2DeactivateAsg.error}, delete: ${t2DeleteAsg.ok}, member: ${t2DeactivateMember.ok}, short: ${t2ShortReason.ok}, release: ${t2Release.ok} ${t2Release.error}`
    );

    // ---------- 86. T3: kategori kesalahan & aturan potongan terkunci setelah dipakai ----------
    const t3CatEdit = await runAs(igAdminId, `UPDATE error_categories SET default_deduction = 0 WHERE tenant_id = '${tenantJabarId}' AND code = 'MKH'`);
    const t3CatRename = await runAs(igAdminId, `UPDATE error_categories SET name = 'Makharijul Huruf (Makhraj)' WHERE tenant_id = '${tenantJabarId}' AND code = 'MKH'`);
    const t3CatDelete = await runAs(igAdminId, `DELETE FROM error_categories WHERE tenant_id = '${tenantJabarId}' AND code = 'MKH'`);
    const t3RuleEdit = await runAs(igAdminId, `UPDATE deduction_rules SET deduction_points = 0 WHERE id = '33333333-3333-4333-8333-333333333601'`);
    assert(
      '86. T3 Kategori & Aturan Potongan Terkunci: bobot/pemetaan kategori yang sudah dipakai lembar final tidak dapat diubah atau dihapus, aturan potongannya juga terkunci, sedangkan perubahan nama tetap diizinkan',
      t3CatEdit.ok === false &&
        t3CatEdit.error.includes('ERROR_CATEGORY_LOCKED') &&
        t3CatRename.ok === true &&
        t3CatDelete.ok === false &&
        t3RuleEdit.ok === false &&
        t3RuleEdit.error.includes('DEDUCTION_RULE_LOCKED'),
      `edit: ${t3CatEdit.error}, rename: ${t3CatRename.ok} ${t3CatRename.error}, delete: ${t3CatDelete.ok}, rule: ${t3RuleEdit.error}`
    );

    // ---------- 87. T4: peserta Ditolak tidak memblokir undian ----------
    const t4Stage = await makeStage('IG Penyisihan T4', 1, 1);
    const t4Ok = await makeEntrant(t4Stage, '871', 'T4 Terverifikasi');
    const t4Rejected = await makeEntrant(t4Stage, '872', 'T4 Ditolak', 'Ditolak');
    currentAuthUser = { id: igAdminId, email: 'ig-admin@jabar.mtq.id' };
    const t4DrawWithRejected = await supabaseDataService.drawLotteryServerRpc({
      tenantId: tenantJabarId,
      stageId: t4Stage,
      branchId: igBranchId,
      drawMode: 'lottery_number',
      questionsPerParticipant: 1,
      participantIds: []
    });
    const t4Pending = await makeEntrant(t4Stage, '873', 'T4 Menunggu', 'Diajukan');
    const t4DrawWithPending = await supabaseDataService.drawLotteryServerRpc({
      tenantId: tenantJabarId,
      stageId: t4Stage,
      branchId: igBranchId,
      drawMode: 'lottery_number',
      questionsPerParticipant: 1,
      participantIds: []
    });
    const t4Log = await pg.query<{ participant_ids: string[] }>(
      `SELECT participant_ids FROM lottery_draw_logs WHERE stage_id = '${t4Stage}' ORDER BY created_at ASC LIMIT 1`
    );
    assert(
      '87. T4 Undian & Peserta Ditolak: peserta Ditolak dikeluarkan dari undian tanpa memblokir babak, sedangkan peserta yang masih Diajukan tetap memblokir dengan pesan jelas',
      t4DrawWithRejected.success === true &&
        (t4Log.rows[0]?.participant_ids || []).includes(t4Ok.pId) &&
        !(t4Log.rows[0]?.participant_ids || []).includes(t4Rejected.pId) &&
        t4DrawWithPending.success === false &&
        (t4DrawWithPending.message || '').includes('PARTICIPANT_NOT_VERIFIED') &&
        Boolean(t4Pending.pId),
      `rejectedDraw: ${t4DrawWithRejected.success} ${t4DrawWithRejected.message || ''}, log: ${JSON.stringify(t4Log.rows[0])}, pendingDraw: ${t4DrawWithPending.message}`
    );

    // ---------- 88. T5: status verifikasi hanya lewat RPC & tidak dicabut di tengah penilaian ----------
    const t5Direct = await runAs(igAdminId, `UPDATE participants SET verification_status = 'Diverifikasi' WHERE id = '${t4Pending.pId}'`);
    const t5Revoke = await runAs(
      igAdminId,
      `SELECT verify_participant('${tenantJabarId}'::uuid, '${t2e.pId}'::uuid, 'Ditolak', 'berkas tidak lengkap') AS r`
    );
    const t5ViaRpc = await runAs(igAdminId, `SELECT verify_participant('${tenantJabarId}'::uuid, '${t4Pending.pId}'::uuid, 'Diverifikasi', NULL) AS r`);
    assert(
      '88. T5 Verifikasi Lewat RPC: perubahan status verifikasi langsung lewat Data API ditolak, status Diverifikasi tidak dapat dicabut setelah penilaian dimulai, dan verifikasi lewat verify_participant berhasil',
      t5Direct.ok === false &&
        t5Direct.error.includes('VERIFICATION_RPC_ONLY') &&
        t5Revoke.ok === false &&
        t5Revoke.error.includes('VERIFICATION_LOCKED_DURING_JUDGING') &&
        t5ViaRpc.ok === true,
      `direct: ${t5Direct.error}, revoke: ${t5Revoke.error}, rpc: ${t5ViaRpc.ok} ${t5ViaRpc.error}`
    );

    // ---------- 89. T7: menjalankan ulang migrasi 20261114 tidak memverifikasi otomatis ----------
    const t7Pending = await makeEntrant(t4Stage, '891', 'T7 Masih Diajukan', 'Diajukan');
    let t7RerunOk = true;
    let t7RerunError = '';
    try {
      await asSuper(auditFixes20261114Sql);
      await asSuper(lottery20261115Sql);
      await asSuper(integrity20261116Sql);
      await asSuper(flow20261117Sql);
      // Lanjutkan sampai migrasi terbaru, seperti urutan pemasangan nyata. Tanpa ini fungsi server
      // kembali ke versi 20261117 dan tes-tes sesudahnya berjalan pada versi lama.
      await asSuper(siteSettings20261118Sql);
      await asSuper(realtimeCms20261119Sql);
      await asSuper(multiBranch20261120Sql);
      await asSuper(removeLevels20261121Sql);
      await asSuper(moveMember20261122Sql);
      await asSuper(questionStage20261123Sql);
      await asSuper(completionPerField20261124Sql);
      await asSuper(annotationCount20261125Sql);
      await asSuper(combinedScore20261126Sql);
      await asSuper(liveScoring20261127Sql);
      await asSuper(optionalLottery20261128Sql);
      await asSuper(tenantLogo20261129Sql);
      await asSuper(birthDate20261130Sql);
      await asSuper(stageLottery20261201Sql);
      await asSuper(liveBranding20261202Sql);
      await asSuper(lotterySafeupdate20261216Sql);
      await asSuper(revisions20261222Sql);
      await asSuper(v152Sql);
      await asSuper(v160Sql);
      await asSuper(v161Sql);
    } catch (e: any) {
      t7RerunOk = false;
      t7RerunError = String(e?.message || e);
    }
    const t7Status = await pg.query<{ verification_status: string }>(`SELECT verification_status FROM participants WHERE id = '${t7Pending.pId}'`);
    assert(
      '89. T7 Migrasi Aman Dijalankan Ulang: menjalankan ulang 20261114–20261124 berhasil dan tidak mengubah peserta Diajukan menjadi Diverifikasi',
      t7RerunOk === true && t7Status.rows[0]?.verification_status === 'Diajukan',
      `rerun: ${t7RerunOk} ${t7RerunError}, status: ${t7Status.rows[0]?.verification_status}`
    );

    // ---------- 90. T8: peringkat sementara hanya untuk admin ----------
    const t8Judge = await runAs(igJudgeAllId, `SELECT compute_stage_rankings('${k2Stage}'::uuid) AS r`);
    const t8Admin = await runAs(igAdminId, `SELECT compute_stage_rankings('${k2Stage}'::uuid) AS r`);
    assert(
      '90. T8 Independensi Dewan Hakim: hakim tidak dapat memanggil compute_stage_rankings (peringkat sementara), admin dapat',
      t8Judge.ok === false && t8Admin.ok === true,
      `judge: ${t8Judge.ok} ${t8Judge.error}, admin: ${t8Admin.ok} ${t8Admin.error}`
    );



    // =========================================================================
    // 91–99. AUDIT LANJUTAN KELOMPOK 3–4: KONSISTENSI ALUR
    // =========================================================================

    // ---------- 91. S1: seri di luar podium berbagi peringkat ----------
    const s1Stage = await makeStage('IG Final S1', 1, 3, 3);
    await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${s1Stage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
    const s1Specs: Array<[string, string, Record<string, number>]> = [
      ['911', 'S1 A', {}],
      ['912', 'S1 B', { MKH: 1 }],
      ['913', 'S1 C', { MKH: 2 }],
      ['915', 'S1 D (undian besar)', { MKH: 4 }],
      ['914', 'S1 E (undian kecil)', { MKH: 4 }]
    ];
    const s1Entrants: Array<{ pId: string; spId: string; amId: string }> = [];
    for (const [lot, name, errs] of s1Specs) {
      const e = await makeEntrant(s1Stage, lot, name);
      s1Entrants.push(e);
      const sheet = await addSheet(igJudgeAllId, e, errs);
      await runAs(igJudgeAllId, `SELECT finalize_judge_assessment('${sheet}'::uuid)`);
    }
    const s1Advance = await runAs(igAdminId, `SELECT advance_stage_qualifiers('${s1Stage}'::uuid, NULL, ARRAY[]::uuid[], '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`);
    const s1Rows = await pg.query<{ participant_id: string; rank: number; champion_rank: number | null }>(
      `SELECT participant_id::text, rank, champion_rank FROM stage_participations WHERE stage_id = '${s1Stage}'`
    );
    const s1Of = (i: number) => s1Rows.rows.find((r) => r.participant_id === s1Entrants[i].pId);
    assert(
      '91. S1 Peringkat Seri Bersama: dua finalis seri di luar podium sama-sama berperingkat #4 (bukan #4/#5 menurut nomor undian), Juara 1–3 tetap terisi',
      s1Advance.ok === true &&
        s1Of(3)?.rank === 4 &&
        s1Of(4)?.rank === 4 &&
        Number(s1Of(0)?.champion_rank) === 1 &&
        Number(s1Of(1)?.champion_rank) === 2 &&
        Number(s1Of(2)?.champion_rank) === 3 &&
        s1Of(3)?.champion_rank === null,
      `advance: ${s1Advance.ok} ${s1Advance.error}, rows: ${JSON.stringify(s1Rows.rows)}`
    );

    // ---------- 92. S2: rubrik lembar ditetapkan dari aturan babak ----------
    const s2DraftRubric = generateUuid();
    await asSuper(`
      INSERT INTO competition_rule_configs (tenant_id, branch_id, branch_name, rubric_version_id, status)
      VALUES ('${tenantJabarId}', '${igBranchId}', 'Cabang Uji Integritas', '${rubricSeniBacaId}', 'Aktif');
      INSERT INTO rubric_versions (id, tenant_id, code, name, version, status) VALUES ('${s2DraftRubric}', '${tenantJabarId}', 'IG-DRAFT', 'Rubrik Draft IG', '0.1', 'Draft');
    `);
    const s2Stage = await makeStage('IG Penyisihan S2', 1, 1);
    await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${s2Stage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
    const s2e = await makeEntrant(s2Stage, '921', 'S2 Peserta');
    const s2SheetId = generateUuid();
    const s2Insert = await runAs(
      igJudgeAllId,
      `INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts)
       VALUES ('${s2SheetId}', '${tenantJabarId}', '${s2e.spId}', '${s2e.amId}', '${igJudgeAllId}', '${s2DraftRubric}', 'in_progress', false, '{}'::jsonb)`
    );
    const s2Stored = await pg.query<{ rubric_version_id: string }>(`SELECT rubric_version_id::text FROM judge_assessments WHERE id = '${s2SheetId}'`);
    const s2Swap = await runAs(igJudgeAllId, `UPDATE judge_assessments SET rubric_version_id = '${s2DraftRubric}' WHERE id = '${s2SheetId}'`);
    assert(
      '92. S2 Rubrik dari Aturan Babak: rubrik yang dikirim hakim diganti server dengan rubrik aturan kompetisi cabang, dan rubrik lembar tidak dapat diganti setelah dibuat',
      s2Insert.ok === true && s2Stored.rows[0]?.rubric_version_id === rubricSeniBacaId && s2Swap.ok === false,
      `insert: ${s2Insert.ok} ${s2Insert.error}, stored: ${s2Stored.rows[0]?.rubric_version_id}, swap: ${s2Swap.error}`
    );

    // ---------- 93. S3: hakim dengan keanggotaan nonaktif tidak dapat menilai ----------
    const s3JudgeId = generateUuid();
    const s3Stage = await makeStage('IG Penyisihan S3', 1, 1);
    await asSuper(`
      INSERT INTO auth.users (id, email) VALUES ('${s3JudgeId}', 'ig-nonaktif@jabar.mtq.id');
      INSERT INTO tenant_memberships (tenant_id, profile_id, role, status) VALUES ('${tenantJabarId}', '${s3JudgeId}', 'judge', 'Nonaktif');
      INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${s3JudgeId}', '${s3Stage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');
    `);
    const s3e = await makeEntrant(s3Stage, '931', 'S3 Peserta');
    const s3Insert = await runAs(
      s3JudgeId,
      `INSERT INTO judge_assessments (tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts)
       VALUES ('${tenantJabarId}', '${s3e.spId}', '${s3e.amId}', '${s3JudgeId}', '${rubricSeniBacaId}', 'in_progress', false, '{}'::jsonb)`
    );
    assert(
      '93. S3 Keanggotaan Hakim Aktif: hakim dengan penugasan aktif tetapi keanggotaan tenant Nonaktif tidak dapat membuat lembar nilai',
      s3Insert.ok === false,
      `insert: ${s3Insert.ok} ${s3Insert.error}`
    );

    // ---------- 94. S5: undian server mengunci baris babak ----------
    assert(
      '94. S5 Kunci Undian: draw_lottery_server mengunci baris babak (SELECT ... FOR UPDATE) sehingga dua undian bersamaan tidak saling menimpa',
      /FROM public\.stages WHERE id = p_stage_id AND tenant_id = p_tenant_id FOR UPDATE/.test(flow20261117Sql),
      'FOR UPDATE tidak ditemukan pada draw_lottery_server'
    );

    // ---------- 95. S6: penghapusan transaksional ----------
    const s6Stage = await makeStage('IG Penyisihan S6', 1, 1);
    await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${s6Stage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
    const s6WithDraft = await makeEntrant(s6Stage, '951', 'S6 Punya Draf');
    await addSheet(igJudgeAllId, s6WithDraft);
    const s6Clean = await makeEntrant(s6Stage, '952', 'S6 Bersih');
    currentAuthUser = { id: igAdminId, email: 'ig-admin@jabar.mtq.id' };
    const s6DeleteDraft = await supabaseDataService.deleteParticipant(tenantJabarId, s6WithDraft.pId);
    const s6DeleteClean = await supabaseDataService.deleteParticipant(tenantJabarId, s6Clean.pId);
    const s6Left = await pg.query<{ c: string }>(
      `SELECT (SELECT COUNT(*) FROM participants WHERE id = '${s6Clean.pId}') + (SELECT COUNT(*) FROM stage_participations WHERE id = '${s6Clean.spId}') + (SELECT COUNT(*) FROM assigned_maqras WHERE id = '${s6Clean.amId}') AS c`
    );
    const s6DraftStill = await pg.query(`SELECT 1 FROM participants WHERE id = '${s6WithDraft.pId}'`);
    const s6TenantByAdmin = await runAs(igAdminId, `SELECT delete_tenant_safe('${tenantJabarId}'::uuid) AS r`);
    const s6TenantWithHistory = await runAs(bootstrapUserId, `SELECT delete_tenant_safe('${tenantJabarId}'::uuid) AS r`);
    assert(
      '95. S6 Hapus Transaksional: peserta yang sudah punya draf nilai ditolak dihapus (data utuh), peserta bersih terhapus tuntas (peserta, babak, maqra), dan hapus tenant hanya oleh superadmin serta ditolak bila sudah ada riwayat',
      s6DeleteDraft.success === false &&
        (s6DeleteDraft.message || '').includes('PARTICIPANT_HAS_ASSESSMENTS') &&
        s6DraftStill.rows.length === 1 &&
        s6DeleteClean.success === true &&
        Number(s6Left.rows[0]?.c) === 0 &&
        s6TenantByAdmin.ok === false &&
        s6TenantWithHistory.ok === false &&
        s6TenantWithHistory.error.includes('TENANT_HAS_HISTORY'),
      `draft: ${s6DeleteDraft.message}, clean: ${s6DeleteClean.success} ${s6DeleteClean.message}, left: ${s6Left.rows[0]?.c}, tenantAdmin: ${s6TenantByAdmin.error}, tenantHistory: ${s6TenantWithHistory.error}`
    );

    // ---------- 96. S7: nilai akhir tidak melebihi nilai maksimal rubrik ----------
    const s7Rubric = generateUuid();
    await asSuper(`
      INSERT INTO rubric_versions (id, tenant_id, code, name, version, starting_score, status) VALUES ('${s7Rubric}', '${tenantJabarId}', 'IG-WGT', 'Rubrik Bobot Salah', '1.0', 100, 'Draft');
      INSERT INTO rubric_fields (rubric_version_id, code, name, max_score, min_score, field_order, status, weight) VALUES
        ('${s7Rubric}', 'TJW', 'Tajwid', 60, 0, 1, 'Aktif', 1), ('${s7Rubric}', 'LAG', 'Lagu', 60, 0, 2, 'Aktif', 1);
    `);
    const s7Calc = await pg.query<{ r: any }>(`SELECT calculate_assessment_score_sql('${tenantJabarId}'::uuid, '${s7Rubric}'::uuid, '{}'::jsonb) AS r`);
    assert(
      '96. S7 Batas Nilai Maksimal: rubrik dengan total bobot bidang 120 tetap menghasilkan nilai akhir maksimal 100 (sama seperti scoringEngine klien)',
      Number(s7Calc.rows[0]?.r?.final_score) === 100,
      `final: ${JSON.stringify(s7Calc.rows[0]?.r)}`
    );

    // ---------- 97. S8: audit konfigurasi babak & kunci soal yang sudah dinilai ----------
    const s8QuotaEdit = await runAs(igAdminId, `UPDATE stages SET qualification_quota = 2, champion_count = 2 WHERE id = '${s6Stage}'`);
    const s8Audit = await pg.query(`SELECT 1 FROM audit_logs WHERE action = 'STAGE_CONFIG_CHANGED' AND target = 'Babak: IG Penyisihan S6'`);
    const s8QuestionEdit = await runAs(igAdminId, `UPDATE questions SET end_ayah = end_ayah + 1 WHERE id = '${questionPenyisihanId}'`);
    const s8QuestionRename = await runAs(igAdminId, `UPDATE questions SET title = title WHERE id = '${questionPenyisihanId}'`);
    assert(
      '97. S8 Audit & Kunci Soal: perubahan kuota/jumlah juara tercatat di audit_logs, rentang ayat soal yang sudah dinilai tidak dapat diubah, perubahan non-substantif tetap boleh',
      s8QuotaEdit.ok === true &&
        s8Audit.rows.length === 1 &&
        s8QuestionEdit.ok === false &&
        s8QuestionEdit.error.includes('QUESTION_LOCKED') &&
        s8QuestionRename.ok === true,
      `quota: ${s8QuotaEdit.ok} ${s8QuotaEdit.error}, audit: ${s8Audit.rows.length}, qEdit: ${s8QuestionEdit.error}, qRename: ${s8QuestionRename.ok} ${s8QuestionRename.error}`
    );

    // ---------- 97b. Struktur babak terkunci setelah ada lembar penilaian ----------
    const s8RenameStage = await runAs(igAdminId, `UPDATE stages SET name = 'IG Penyisihan S6 Baru' WHERE id = '${s6Stage}'`);
    const s8ReorderStage = await runAs(igAdminId, `UPDATE stages SET stage_order = stage_order + 10 WHERE id = '${s6Stage}'`);
    const s8StatusStage = await runAs(igAdminId, `UPDATE stages SET status = status WHERE id = '${s6Stage}'`);
    assert(
      '97b. Kunci Struktur Babak: setelah ada lembar penilaian, nama dan urutan babak ditolak server (STAGE_STRUCTURE_LOCKED), perubahan lain tetap boleh',
      s8RenameStage.ok === false &&
        s8RenameStage.error.includes('STAGE_STRUCTURE_LOCKED') &&
        s8ReorderStage.ok === false &&
        s8StatusStage.ok === true,
      `rename: ${s8RenameStage.ok} ${s8RenameStage.error}, reorder: ${s8ReorderStage.ok}, status: ${s8StatusStage.ok} ${s8StatusStage.error}`
    );

    // ---------- 97c. Pindah pengguna antar-penyelenggara & catatan Mode Supervisi ----------
    const mvSuperId = bootstrapUserId; // Superadmin hasil bootstrap (tes 52)
    const mvJudgeId = generateUuid();
    await asSuper(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${mvJudgeId}', 'hakim-mv@jabar.mtq.id', '{"name": "Hakim Pindah", "username": "hakim_mv"}'::jsonb)
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO tenant_memberships (tenant_id, profile_id, role, judge_category, judge_field, status)
      VALUES ('${tenantJabarId}', '${mvJudgeId}', 'judge', 'Hakim Tajwid', 'Bidang Tajwid', 'Aktif')
      ON CONFLICT (tenant_id, profile_id) DO NOTHING;
    `);
    const mvByAdmin = await runAs(
      igAdminId,
      `SELECT public.move_member_to_tenant('${mvJudgeId}', '${tenantJabarId}', '${tenantDkiId}', 'uji') AS r`
    );
    const mvBySuper = await runAs(
      mvSuperId,
      `SELECT public.move_member_to_tenant('${mvJudgeId}', '${tenantJabarId}', '${tenantDkiId}', 'rotasi hakim') AS r`
    );
    const mvMemberships = await pg.query<{ tenant_id: string; status: string }>(
      `SELECT tenant_id::text, status FROM tenant_memberships WHERE profile_id = '${mvJudgeId}'`
    );
    const mvAudit = await pg.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE action IN ('USER_MOVED_OUT', 'USER_MOVED_IN') AND reason = 'rotasi hakim'`
    );
    const mvOld = mvMemberships.rows.find((r) => r.tenant_id === tenantJabarId)?.status;
    const mvNew = mvMemberships.rows.find((r) => r.tenant_id === tenantDkiId)?.status;
    assert(
      '97c. Pindah Pengguna: hanya Superadmin; keanggotaan lama Nonaktif, keanggotaan baru Aktif, tercatat di audit log kedua penyelenggara',
      mvByAdmin.ok === false &&
        mvByAdmin.error.includes('MOVE_DENIED') &&
        mvBySuper.ok === true &&
        mvOld === 'Nonaktif' &&
        mvNew === 'Aktif' &&
        mvAudit.rows.length === 2,
      `admin: ${mvByAdmin.error}, super: ${mvBySuper.ok} ${mvBySuper.error}, old: ${mvOld}, new: ${mvNew}, audit: ${mvAudit.rows.length}`
    );

    const supShort = await runAs(mvSuperId, `SELECT public.record_supervision_event('${tenantDkiId}', 'STARTED', 'abc') AS r`);
    const supStart = await runAs(
      mvSuperId,
      `SELECT public.record_supervision_event('${tenantDkiId}', 'STARTED', 'Audit operasional pengujian') AS r`
    );
    const supEnd = await runAs(mvSuperId, `SELECT public.record_supervision_event('${tenantDkiId}', 'ENDED', NULL) AS r`);
    const supByAdmin = await runAs(
      igAdminId,
      `SELECT public.record_supervision_event('${tenantJabarId}', 'STARTED', 'Audit operasional') AS r`
    );
    const supRows = await pg.query<{ action: string; reason: string | null }>(
      `SELECT action, reason FROM audit_logs WHERE tenant_id = '${tenantDkiId}' AND action LIKE 'SUPERVISION_%' ORDER BY created_at`
    );
    assert(
      '97d. Mode Supervisi tercatat: masuk (dengan alasan) dan keluar tercatat di audit log penyelenggara; alasan pendek dan non-Superadmin ditolak',
      supShort.ok === false &&
        supStart.ok === true &&
        supEnd.ok === true &&
        supByAdmin.ok === false &&
        supByAdmin.error.includes('SUPERVISION_DENIED') &&
        supRows.rows.some((r) => r.action === 'SUPERVISION_STARTED' && r.reason === 'Audit operasional pengujian') &&
        supRows.rows.some((r) => r.action === 'SUPERVISION_ENDED'),
      `short: ${supShort.ok}, start: ${supStart.ok} ${supStart.error}, end: ${supEnd.ok}, admin: ${supByAdmin.error}, rows: ${JSON.stringify(supRows.rows)}`
    );

    // ---------- 97e. Soal tidak boleh tertaut ke babak milik cabang lain ----------
    const qbA = generateUuid();
    const qbB = generateUuid();
    const qsA = generateUuid();
    const qsB = generateUuid();
    const qsOnlyA = generateUuid();
    const qWrong = generateUuid();
    await asSuper(`
      INSERT INTO branches (id, tenant_id, code, name) VALUES
        ('${qbA}', '${tenantJabarId}', 'QB-A', 'Marhalah Uji A'),
        ('${qbB}', '${tenantJabarId}', 'QB-B', 'Marhalah Uji B');
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order) VALUES
        ('${qsA}', '${tenantJabarId}', '${qbA}', 'Final', 2),
        ('${qsB}', '${tenantJabarId}', '${qbB}', 'Final', 2),
        ('${qsOnlyA}', '${tenantJabarId}', '${qbA}', 'Babak Khusus', 3);
      INSERT INTO questions (id, tenant_id, code, title, surah_name, surah_number, start_ayah, end_ayah,
                             page_number, page_start, page_end, branch_id, stage_id, status)
      VALUES ('${qWrong}', '${tenantJabarId}', 'QSB-01', 'Uji Babak Cabang', 'Al-Mulk', 67, 1, 5,
              562, 562, 562, '${qbB}', '${qsA}', 'Aktif');
    `);
    const qRemapped = await pg.query<{ stage_id: string }>(`SELECT stage_id::text FROM questions WHERE id = '${qWrong}'`);
    let qMismatchError = '';
    try {
      await asSuper(`UPDATE questions SET stage_id = '${qsOnlyA}' WHERE id = '${qWrong}'`);
    } catch (e: any) {
      qMismatchError = String(e?.message || e);
    }
    assert(
      '97e. Soal & Babak per Cabang: tautan ke babak cabang lain diluruskan ke babak bernama sama di cabang soal; bila tidak ada, ditolak (QUESTION_STAGE_BRANCH_MISMATCH)',
      qRemapped.rows[0]?.stage_id === qsB && qMismatchError.includes('QUESTION_STAGE_BRANCH_MISMATCH'),
      `stage: ${qRemapped.rows[0]?.stage_id} (harus ${qsB}), error: ${qMismatchError}`
    );

    // ---------- 97f. Dua tim juri dalam satu babak: kelengkapan per bidang, bukan per hakim ----------
    // Tim A: TA1 (Tajwid+Fashahah), TA2 (Lagu+Suara). Tim B: TB1 (Tajwid+Fashahah), TB2 (Lagu+Suara).
    // Tim A menilai P1 & P2, Tim B menilai P3 & P4. Tidak ada peserta yang dinilai keempat hakim.
    const tmJudges = { TA1: generateUuid(), TA2: generateUuid(), TB1: generateUuid(), TB2: generateUuid() };
    await asSuper(`
      INSERT INTO auth.users (id, email) VALUES
        ${Object.entries(tmJudges).map(([k, id]) => `('${id}', 'tm-${k.toLowerCase()}@jabar.mtq.id')`).join(', ')};
      INSERT INTO tenant_memberships (tenant_id, profile_id, role, status) VALUES
        ${Object.values(tmJudges).map((id) => `('${tenantJabarId}', '${id}', 'judge', 'Aktif')`).join(', ')};
    `);
    const tmStage = await makeStage('IG Penyisihan Dua Tim', 1, 2);
    const tmFinal = await makeStage('IG Final Dua Tim', 2, 2);
    for (const [judgeId, fields] of [
      [tmJudges.TA1, [[tjwFieldId, 'Tajwid'], [fsaFieldId, 'Fashahah']]],
      [tmJudges.TA2, [[lagFieldId, 'Lagu'], [suaFieldId, 'Suara']]],
      [tmJudges.TB1, [[tjwFieldId, 'Tajwid'], [fsaFieldId, 'Fashahah']]],
      [tmJudges.TB2, [[lagFieldId, 'Lagu'], [suaFieldId, 'Suara']]]
    ] as Array<[string, string[][]]>) {
      for (const [fieldId, label] of fields) {
        await runAs(
          igAdminId,
          `INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, rubric_field_id, judge_field, status)
           VALUES ('${tenantJabarId}', '${judgeId}', '${tmStage}', '${igBranchId}', '${fieldId}', '${label}', 'Aktif')`
        );
      }
    }
    const tmP1 = await makeEntrant(tmStage, '971', 'Tim A Peserta 1');
    const tmP2 = await makeEntrant(tmStage, '972', 'Tim A Peserta 2');
    const tmP3 = await makeEntrant(tmStage, '973', 'Tim B Peserta 3');
    const tmP4 = await makeEntrant(tmStage, '974', 'Tim B Peserta 4');
    const tmFinalize = async (judgeId: string, e: { spId: string; amId: string }, counts: Record<string, number>) => {
      const id = await addSheet(judgeId, e, counts);
      return runAs(judgeId, `SELECT finalize_judge_assessment('${id}'::uuid) AS r`);
    };
    await tmFinalize(tmJudges.TA1, tmP1, { MKH: 1 });
    await tmFinalize(tmJudges.TA2, tmP1, { LAG: 1 });
    await tmFinalize(tmJudges.TA1, tmP2, { MKH: 3 });
    await tmFinalize(tmJudges.TA2, tmP2, {});
    await tmFinalize(tmJudges.TB1, tmP3, {});
    await tmFinalize(tmJudges.TB2, tmP3, { LAG: 2 });
    // P4 baru dinilai bidang Tajwid+Fashahah; Lagu+Suara belum
    await tmFinalize(tmJudges.TB1, tmP4, { MKH: 2 });
    const tmQualified = `ARRAY['${tmP1.pId}','${tmP3.pId}']::uuid[]`;
    const tmCompletion1 = await runAs(igAdminId, `SELECT get_stage_completion_sql('${tmStage}'::uuid) AS r`);
    const tmBlocked = await runAs(
      igAdminId,
      `SELECT advance_stage_qualifiers('${tmStage}'::uuid, '${tmFinal}'::uuid, ${tmQualified}, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`
    );
    await tmFinalize(tmJudges.TB2, tmP4, {});
    const tmCompletion2 = await runAs(igAdminId, `SELECT get_stage_completion_sql('${tmStage}'::uuid) AS r`);
    const tmRanking = await runAs(igAdminId, `SELECT compute_stage_rankings('${tmStage}'::uuid) AS r`);
    const tmRows = (tmRanking.rows[0]?.r?.rankings || []) as Array<any>;
    const tmRowP1 = tmRows.find((r) => r.participant_id === tmP1.pId);
    const tmAdvance = await runAs(
      igAdminId,
      `SELECT advance_stage_qualifiers('${tmStage}'::uuid, '${tmFinal}'::uuid, ${tmQualified}, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`
    );
    const tmC1 = tmCompletion1.rows[0]?.r;
    const tmC2 = tmCompletion2.rows[0]?.r;
    assert(
      '97f. Dua Tim Juri dalam Satu Babak: peserta lengkap bila tiap bidang dinilai minimal satu hakim pemegangnya (tidak harus keempat hakim); peserta yang bidangnya belum dinilai menahan pengesahan; nilai bidang tetap dari hakim pemegang bidang',
      tmC1?.completed_participants_count === 3 &&
        tmC1?.blocking_code === 'INCOMPLETE_ASSESSMENTS' &&
        tmBlocked.ok === false &&
        tmBlocked.error.includes('1 peserta') &&
        tmC2?.all_complete === true &&
        tmRanking.rows[0]?.r?.can_finalize === true &&
        tmRowP1?.is_complete === true &&
        Number(tmRowP1?.field_scores?.Tajwid) === 29 &&
        Number(tmRowP1?.field_scores?.Lagu) === 24.5 &&
        tmAdvance.ok === true,
      `c1: ${JSON.stringify(tmC1)}, blocked: ${tmBlocked.error}, c2: ${JSON.stringify(tmC2)}, p1: ${JSON.stringify(tmRowP1)}, advance: ${tmAdvance.ok} ${tmAdvance.error}`
    );

    // ---------- 97g. Nilai juara gabungan: Penyisihan x1 + Final x2 ----------
    // tmStage (Penyisihan) sudah disahkan di 97f; P1 & P3 lolos ke tmFinal.
    const cgUnratified = await makeStage('IG Babak Belum Sah', 1, 2);
    const cgOtherBranch = generateUuid();
    const cgOtherStage = generateUuid();
    await asSuper(`
      INSERT INTO branches (id, tenant_id, code, name) VALUES ('${cgOtherBranch}', '${tenantJabarId}', 'CG-X', 'Cabang Lain Gabungan');
      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order) VALUES ('${cgOtherStage}', '${tenantJabarId}', '${cgOtherBranch}', 'Penyisihan', 1);
    `);
    const cgSet = (cfg: unknown) =>
      runAs(igAdminId, `UPDATE stages SET combined_scoring = '${JSON.stringify(cfg)}'::jsonb WHERE id = '${tmFinal}'`);
    const cgSelf = await cgSet({ self_weight: 2, sources: [{ stage_id: tmFinal, weight: 1 }] });
    const cgOther = await cgSet({ self_weight: 2, sources: [{ stage_id: cgOtherStage, weight: 1 }] });
    const cgZero = await cgSet({ self_weight: 2, sources: [{ stage_id: tmStage, weight: 0 }] });
    const cgPendingSet = await cgSet({
      self_weight: 2,
      sources: [{ stage_id: tmStage, weight: 1 }, { stage_id: cgUnratified, weight: 1 }]
    });

    // Babak Final dinilai: hakim semua bidang, maqra untuk P1 & P3
    await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${tmFinal}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
    const cgSpRows = await pg.query<{ id: string; participant_id: string }>(
      `SELECT id::text, participant_id::text FROM stage_participations WHERE stage_id = '${tmFinal}'`
    );
    const cgEntry = async (pId: string) => {
      const spId = cgSpRows.rows.find((r) => r.participant_id === pId)!.id;
      const amId = generateUuid();
      await asSuper(`INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
        VALUES ('${amId}', '${tenantJabarId}', '${spId}', '${questionPenyisihanId}');`);
      return { spId, amId };
    };
    const cgP1 = await cgEntry(tmP1.pId);
    const cgP3 = await cgEntry(tmP3.pId);
    // P1 lebih baik di Final, P3 lebih baik di Penyisihan
    await tmFinalize(igJudgeAllId, cgP1, {});
    await tmFinalize(igJudgeAllId, cgP3, { MKH: 4 });

    const cgPendingRank = await runAs(igAdminId, `SELECT compute_stage_rankings('${tmFinal}'::uuid) AS r`);
    const cgPendingAdvance = await runAs(
      igAdminId,
      `SELECT advance_stage_qualifiers('${tmFinal}'::uuid, NULL, ARRAY[]::uuid[], '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`
    );
    const cgOkSet = await cgSet({ self_weight: 2, sources: [{ stage_id: tmStage, weight: 1 }] });
    const cgRank = await runAs(igAdminId, `SELECT compute_stage_rankings('${tmFinal}'::uuid) AS r`);
    const cgData = cgRank.rows[0]?.r;
    const cgRows = (cgData?.rankings || []) as Array<any>;
    const cgPenSnap = await pg.query<{ s: any }>(
      `SELECT rankings_snapshot AS s FROM stage_result_snapshots WHERE stage_id = '${tmStage}'`
    );
    const cgPenScore = (pid: string) =>
      Number((cgPenSnap.rows[0]?.s || []).find((e: any) => e.participant_id === pid)?.final_score);
    const cgExpect = (pid: string) => {
      const row = cgRows.find((r) => r.participant_id === pid);
      return Math.round(((cgPenScore(pid) * 1 + Number(row?.stage_score) * 2) / 3) * 100) / 100;
    };
    const cgRowsOk = cgRows.every(
      (r) =>
        Number(r.combined_score) === cgExpect(r.participant_id) &&
        Number(r.computed_score) === Number(r.combined_score) &&
        Array.isArray(r.combined_components) &&
        r.combined_components.length === 2 &&
        r.combined_components[1].is_current === true
    );
    const cgSorted = cgRows.slice().sort((a, b) => Number(b.combined_score) - Number(a.combined_score));
    const cgAdvance = await runAs(
      igAdminId,
      `SELECT advance_stage_qualifiers('${tmFinal}'::uuid, NULL, ARRAY[]::uuid[], '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`
    );
    const cgFinalSp = await pg.query<{ participant_id: string; final_score: string; champion_rank: number }>(
      `SELECT participant_id::text, final_score::text, champion_rank FROM stage_participations WHERE stage_id = '${tmFinal}'`
    );
    const cgSnap = await pg.query<{ s: any }>(
      `SELECT rankings_snapshot AS s FROM stage_result_snapshots WHERE stage_id = '${tmFinal}'`
    );
    const cgSnapRows = (cgSnap.rows[0]?.s || []) as Array<any>;
    const cgChampion = cgFinalSp.rows.find((r) => r.champion_rank === 1);
    const cgAudit = await pg.query<{ summary: string }>(
      `SELECT summary FROM audit_logs WHERE action = 'STAGE_FINALIZED' AND target LIKE '%${tmFinal}%'`
    );
    // Setelah disahkan: admin tidak bisa mengubah (RLS/trigger), superuser pun ditolak trigger
    const cgLockedByAdmin = await cgSet({ self_weight: 1, sources: [{ stage_id: tmStage, weight: 1 }] });
    let cgLockedError = '';
    try {
      await asSuper(`UPDATE stages SET combined_scoring = '{"self_weight":1,"sources":[{"stage_id":"${tmStage}","weight":1}]}'::jsonb WHERE id = '${tmFinal}'`);
    } catch (e: any) {
      cgLockedError = String(e?.message || e);
    }
    const cgAfterLock = await pg.query<{ c: any }>(`SELECT combined_scoring AS c FROM stages WHERE id = '${tmFinal}'`);
    const cgLockedEdit = {
      ok: !(cgLockedError.includes('STAGE_STRUCTURE_LOCKED') && Number(cgAfterLock.rows[0]?.c?.self_weight) === 2),
      error: cgLockedError.includes('STAGE_STRUCTURE_LOCKED') && Number(cgAfterLock.rows[0]?.c?.self_weight) === 2
        ? 'STAGE_STRUCTURE_LOCKED'
        : `admin: ${cgLockedByAdmin.ok} ${cgLockedByAdmin.error}; super: ${cgLockedError}; now: ${JSON.stringify(cgAfterLock.rows[0]?.c)}`
    };
    assert(
      '97g. Nilai Juara Gabungan: (Penyisihan×1 + Final×2) ÷ 3 dari snapshot resmi; peringkat, juara, final_score, snapshot, dan audit memakai nilai gabungan; babak sumber belum disahkan memblokir; konfigurasi divalidasi dan terkunci setelah disahkan',
      !cgSelf.ok && cgSelf.error.includes('COMBINED_SCORING_INVALID') &&
        !cgOther.ok && cgOther.error.includes('COMBINED_SCORING_INVALID') &&
        !cgZero.ok && cgZero.error.includes('COMBINED_SCORING_INVALID') &&
        cgPendingSet.ok &&
        cgPendingRank.rows[0]?.r?.can_finalize === false &&
        (cgPendingRank.rows[0]?.r?.combined_scoring?.pending_sources || []).includes('IG Babak Belum Sah') &&
        !cgPendingAdvance.ok && cgPendingAdvance.error.includes('COMBINED_SOURCE_NOT_RATIFIED') &&
        cgOkSet.ok &&
        cgData?.combined_scoring?.formula === '(IG Penyisihan Dua Tim×1 + IG Final Dua Tim×2) ÷ 3' &&
        cgData?.can_finalize === true &&
        cgRows.length === 2 && cgRowsOk &&
        cgSorted[0].rank === 1 && cgSorted[1].rank === 2 &&
        cgAdvance.ok &&
        cgChampion?.participant_id === cgSorted[0].participant_id &&
        Number(cgChampion?.final_score) === Number(cgSorted[0].combined_score) &&
        cgSnapRows.length === 2 &&
        cgSnapRows.every((e) => e.stage_score !== null && e.combined_score !== null && Array.isArray(e.combined_components)) &&
        (cgAudit.rows[0]?.summary || '').includes('Nilai juara gabungan: (IG Penyisihan Dua Tim×1') &&
        !cgLockedEdit.ok && cgLockedEdit.error.includes('STAGE_STRUCTURE_LOCKED'),
      `self: ${cgSelf.error}; other: ${cgOther.error}; zero: ${cgZero.error}; pendingSet: ${cgPendingSet.error}; pending: ${JSON.stringify(cgPendingRank.rows[0]?.r?.combined_scoring)} adv: ${cgPendingAdvance.error}; ok: ${cgOkSet.error}; data: ${JSON.stringify(cgData?.combined_scoring)} rows: ${JSON.stringify(cgRows.map((r) => [r.participant_name, r.stage_score, r.combined_score, r.rank]))} pen: ${JSON.stringify(cgPenSnap.rows[0]?.s?.map((e: any) => [e.participant_id, e.final_score]))}; advance: ${cgAdvance.error}; sp: ${JSON.stringify(cgFinalSp.rows)}; audit: ${cgAudit.rows[0]?.summary}; locked: ${cgLockedEdit.error}`
    );

    // ---------- 97h. Live scoring: layar publik peserta yang sedang tampil (tanpa nilai) ----------
    const lvAnon = async (sql: string) => {
      try {
        await pg.exec(`BEGIN; SELECT set_config('request.jwt.claim.sub', '', true); SET LOCAL ROLE anon;`);
        const r = await pg.query<any>(sql);
        await pg.exec('COMMIT;');
        return { ok: true, rows: r.rows, error: '' };
      } catch (e: any) {
        await pg.exec('ROLLBACK;');
        return { ok: false, rows: [] as any[], error: String(e?.message || e) };
      }
    };
    const lvCode = (await pg.query<{ code: string }>(`SELECT code FROM tenants WHERE id = '${tenantJabarId}'`)).rows[0]?.code;
    const lvStage = await makeStage('IG Live Penyisihan', 1, 2);
    const lvA = await makeEntrant(lvStage, '03', 'Live Peserta A');
    const lvB = await makeEntrant(lvStage, '1', 'Live Peserta B');
    const lvC = await makeEntrant(lvStage, '2', 'Live Peserta C');
    await makeEntrant(lvStage, '0', 'Live Peserta Ditolak', 'Ditolak');
    await asSuper(`UPDATE participants SET father_name = 'Ayah Peserta B' WHERE id = '${lvB.pId}'`);
    const lvCtl = (action: string, sp: string | null = null, hide: boolean | null = null, who = igAdminId, maqra: number | null = null) =>
      runAs(who, `SELECT live_session_control('${lvStage}'::uuid, '${action}', ${sp ? `'${sp}'::uuid` : 'NULL'}, ${hide === null ? 'NULL' : hide}, ${maqra === null ? 'NULL' : maqra}) AS r`);
    const lvSurah = (await pg.query<{ s: string }>(`SELECT surah_name AS s FROM questions WHERE id = '${questionPenyisihanId}'`)).rows[0]?.s || '';
    const lvGet = () => lvAnon(`SELECT get_live_sessions('${lvCode?.toLowerCase()}') AS r`);
    const lvBefore = await lvGet();
    const lvNextBeforeStart = await lvCtl('next');
    const lvStart = await lvCtl('start');
    const lvD = (res: any) => res.rows[0]?.r?.display;
    const lvNext = await lvCtl('next');
    const lvPrev = await lvCtl('prev');
    const lvSetA = await lvCtl('set', lvA.spId);
    const lvNextAtEnd = await lvCtl('next');
    const lvHide = await lvCtl('options', null, true);
    const lvPublic = await lvGet();
    const lvPublicJson = JSON.stringify(lvPublic.rows[0]?.r || {});
    // Maqra: tersembunyi bawaan, tampil satu per satu, tersembunyi lagi saat pindah peserta
    const lvShow1 = await lvCtl('show_maqra', null, null, igAdminId, 1);
    const lvPublicShown = JSON.stringify((await lvGet()).rows[0]?.r || {});
    const lvShow2 = await lvCtl('show_maqra', null, null, igAdminId, 2);
    const lvPrevReset = await lvCtl('prev');
    const lvShowAgain = await lvCtl('show_maqra', null, null, igAdminId, 1);
    const lvHideMaqra = await lvCtl('hide_maqra');
    const lvOtherStage = await lvCtl('set', tmP1.spId);
    const lvJudge = await lvCtl('next', null, null, igJudgeAllId);
    const lvAnonCtl = await lvAnon(`SELECT live_session_control('${lvStage}'::uuid, 'next') AS r`);
    const lvAnonUpdate = await lvAnon(`UPDATE live_sessions SET hide_names = false`);
    const lvAnonSelect = await lvAnon(`SELECT count(*)::int AS c FROM live_sessions`);
    const lvStop = await lvCtl('stop');
    const lvAfterStop = await lvGet();
    const lvNextAfterStop = await lvCtl('next');
    const lvAudit = await pg.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE action LIKE 'LIVE_SESSION_%' AND target LIKE 'Live: IG Live Penyisihan%' ORDER BY created_at`
    );
    const lvBaseDisplay = lvD(lvStart);
    assert(
      '97h. Live Scoring: admin memulai sesi, berpindah peserta menurut nomor undian (Ditolak tidak ikut), menyembunyikan nama, dan menghentikan sesi; publik membaca tanpa login tanpa nilai; anon/hakim tidak bisa mengendalikan; mulai/berhenti tercatat di audit',
      lvBefore.ok && (lvBefore.rows[0]?.r?.sessions || []).length === 0 &&
        lvPublic.rows[0]?.r?.found === true && lvPublic.rows[0]?.r?.tenant_id === tenantJabarId &&
        !lvNextBeforeStart.ok && lvNextBeforeStart.error.includes('LIVE_NOT_ACTIVE') &&
        lvStart.ok && lvBaseDisplay?.participant?.lottery_number === '1' && lvBaseDisplay?.participant?.name === 'Live Peserta B' &&
        lvBaseDisplay?.position === 1 && lvBaseDisplay?.total === 3 &&
        lvBaseDisplay?.participant?.maqra === null && lvBaseDisplay?.participant?.maqra_count === 1 &&
        lvBaseDisplay?.participant?.father_name === 'Ayah Peserta B' && !lvPublicJson.includes('Ayah Peserta') &&
        Boolean(lvSurah) && !lvPublicJson.includes(lvSurah) && !lvPublicJson.includes('page_start') &&
        lvShow1.ok && lvD(lvShow1)?.participant?.maqra?.index === 1 && lvD(lvShow1)?.participant?.maqra?.surah_name === lvSurah &&
        lvShow1.rows[0]?.r?.shown_maqra_index === 1 && lvPublicShown.includes(lvSurah) &&
        !lvShow2.ok && lvShow2.error.includes('LIVE_INVALID_MAQRA') &&
        lvD(lvPrevReset)?.participant?.name_hidden === false && lvD(lvPrevReset)?.participant?.maqra === null &&
        lvPrevReset.rows[0]?.r?.shown_maqra_index === null &&
        lvD(lvShowAgain)?.participant?.maqra?.index === 1 &&
        lvD(lvHideMaqra)?.participant?.maqra === null &&
        lvD(lvNext)?.participant?.name === 'Live Peserta C' &&
        lvD(lvPrev)?.participant?.name === 'Live Peserta B' &&
        lvD(lvSetA)?.participant?.name === 'Live Peserta A' && lvD(lvSetA)?.position === 3 &&
        lvD(lvNextAtEnd)?.participant?.name === 'Live Peserta A' &&
        lvD(lvHide)?.participant?.name === null && lvD(lvHide)?.participant?.name_hidden === true &&
        lvPublic.ok && (lvPublic.rows[0]?.r?.sessions || []).length === 1 &&
        !lvPublicJson.includes('Live Peserta A') && !/score|nilai/i.test(lvPublicJson) &&
        !lvOtherStage.ok && lvOtherStage.error.includes('LIVE_INVALID_PARTICIPANT') &&
        !lvJudge.ok && lvJudge.error.includes('Otorisasi ditolak') &&
        !lvAnonCtl.ok && lvAnonCtl.error.includes('permission denied') &&
        !lvAnonUpdate.ok &&
        lvAnonSelect.ok &&
        lvStop.ok && JSON.stringify(lvD(lvStop)) === '{}' && lvStop.rows[0]?.r?.is_active === false &&
        (lvAfterStop.rows[0]?.r?.sessions || []).length === 0 &&
        !lvNextAfterStop.ok && lvNextAfterStop.error.includes('LIVE_NOT_ACTIVE') &&
        lvAudit.rows.map((r) => r.action).join(',') === 'LIVE_SESSION_STARTED,LIVE_SESSION_STOPPED' &&
        lvB.spId !== lvC.spId,
      `maqra: show1 ${lvShow1.error} ${JSON.stringify(lvD(lvShow1)?.participant)}; shownPublic ${lvPublicShown.includes(lvSurah)}; show2 ${lvShow2.error}; prev ${JSON.stringify(lvD(lvPrevReset)?.participant)}; again ${JSON.stringify(lvD(lvShowAgain)?.participant?.maqra)}; hide ${JSON.stringify(lvD(lvHideMaqra)?.participant?.maqra)} | ` +
      `before: ${JSON.stringify(lvBefore.rows[0]?.r)} ${lvBefore.error}; nbs: ${lvNextBeforeStart.error}; start: ${lvStart.error} ${JSON.stringify(lvBaseDisplay)}; next: ${JSON.stringify(lvD(lvNext)?.participant?.name)}; prev: ${lvD(lvPrev)?.participant?.name}; setA: ${lvD(lvSetA)?.participant?.name}; end: ${lvD(lvNextAtEnd)?.participant?.name}; hide: ${JSON.stringify(lvD(lvHide)?.participant)}; public: ${lvPublicJson}; other: ${lvOtherStage.error}; judge: ${lvJudge.error}; anonCtl: ${lvAnonCtl.error}; anonUpd: ${lvAnonUpdate.ok} ${lvAnonUpdate.error}; anonSel: ${lvAnonSelect.error}; stop: ${lvStop.error} ${JSON.stringify(lvStop.rows[0]?.r)}; after: ${JSON.stringify(lvAfterStop.rows[0]?.r)}; nas: ${lvNextAfterStop.error}; audit: ${JSON.stringify(lvAudit.rows)}`
    );

    // ---------- 97h2. v1.5.2: Aturan Cabang opsional (tanpa urutan penentu bawaan) ----------
    {
      const v2Branch = generateUuid();
      const v2RuleBranch = generateUuid();
      await asSuper(`INSERT INTO branches (id, tenant_id, code, name, status) VALUES
        ('${v2Branch}', '${tenantJabarId}', 'V152-A', 'Cabang Tanpa Aturan', 'Aktif'),
        ('${v2RuleBranch}', '${tenantJabarId}', 'V152-B', 'Cabang Dengan Aturan', 'Aktif');`);
      const v2Stage = async (branchId: string, name: string) => {
        const id = generateUuid();
        await asSuper(`INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, champion_count, status, is_finalized)
          VALUES ('${id}', '${tenantJabarId}', '${branchId}', '${name}', 1, 1, 3, 'Aktif', false);
          INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
          VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${id}', '${branchId}', 'Dewan Hakim', 'Aktif');`);
        return id;
      };
      const v2Entrant = async (branchId: string, stageId: string, code: string, tajwid: number) => {
        const pId = generateUuid();
        const spId = generateUuid();
        const amId = generateUuid();
        await asSuper(`
          INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status, verification_status)
          VALUES ('${pId}', '${tenantJabarId}', '${kafilahBandungId}', '${branchId}', '${code}', '${code}', 'Putra', '${code.slice(-2)}', 'Berlangsung', 'Diverifikasi');
          INSERT INTO stage_participations (id, tenant_id, participant_id, stage_id, lottery_number, status)
          VALUES ('${spId}', '${tenantJabarId}', '${pId}', '${stageId}', '${code.slice(-2)}', 'Lengkap');
          INSERT INTO assigned_maqras (id, tenant_id, stage_participation_id, question_id)
          VALUES ('${amId}', '${tenantJabarId}', '${spId}', '${questionPenyisihanId}');
          INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts, field_scores, total_deductions, final_score)
          VALUES ('${generateUuid()}', '${tenantJabarId}', '${spId}', '${amId}', '${igJudgeAllId}', '${rubricSeniBacaId}', 'in_progress', false, '{}'::jsonb,
            '${JSON.stringify({ Tajwid: tajwid, Lagu: 24, Fashahah: 57 - tajwid, Suara: 14 })}'::jsonb, 5, 95);
          BEGIN;
          SELECT set_config('mtq.rpc_finalize_active', 'true', true);
          UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${spId}'::uuid;
          COMMIT;`);
        return pId;
      };
      const noRuleStage = await v2Stage(v2Branch, 'V152 Penyisihan Tanpa Aturan');
      await v2Entrant(v2Branch, noRuleStage, 'V2A-01', 29);
      await v2Entrant(v2Branch, noRuleStage, 'V2A-02', 28);
      const ruleStage = await v2Stage(v2RuleBranch, 'V152 Penyisihan Dengan Aturan');
      await v2Entrant(v2RuleBranch, ruleStage, 'V2B-01', 28);
      await v2Entrant(v2RuleBranch, ruleStage, 'V2B-02', 29);
      await asSuper(`INSERT INTO competition_rule_configs (tenant_id, branch_id, branch_name, rubric_version_id, tie_break_order, quota_per_stage, status)
        VALUES ('${tenantJabarId}', '${v2RuleBranch}', 'Cabang Dengan Aturan', '${rubricSeniBacaId}', ARRAY['total', 'Tajwid'], '{}'::jsonb, 'Aktif');`);
      const defaultBefore = await pg.query<{ c: number }>(
        `SELECT count(*)::int AS c FROM competition_rule_configs WHERE tenant_id = '${tenantJabarId}' AND branch_id IS NULL AND status = 'Aktif'`
      );
      const rk = async (stageId: string) => (await runAs(igAdminId, `SELECT compute_stage_rankings('${stageId}'::uuid) AS r`)).rows[0]?.r;
      const noRule = await rk(noRuleStage);
      // Rubrik bawaan: aturan tanpa cabang dengan urutan hanya nilai total
      const defaultRuleId = generateUuid();
      const defaultInsert = await runAs(
        igAdminId,
        `INSERT INTO competition_rule_configs (id, tenant_id, branch_id, branch_name, rubric_version_id, tie_break_order, quota_per_stage, status)
         VALUES ('${defaultRuleId}', '${tenantJabarId}', NULL, NULL, '${rubricSeniBacaId}', ARRAY['total'], '{}'::jsonb, 'Aktif')`
      );
      const withDefault = await rk(noRuleStage);
      const withRule = await rk(ruleStage);
      await asSuper(`DELETE FROM competition_rule_configs WHERE id = '${defaultRuleId}'`);
      const tiedAll = (r: any) => (r?.rankings || []).length === 2 && (r.rankings as any[]).every((x) => x.is_tied === true && x.rank === 1);
      const order = (r: any) => (r?.rankings || []).map((x: any) => `${x.participant_name}#${x.rank}${x.is_tied ? 'T' : ''}`).join(',');
      assert(
        '97h2. v1.5.2 Aturan Cabang opsional: tanpa aturan cabang (dan dengan rubrik bawaan) nilai sama menjadi seri untuk sidang pleno, tanpa urutan Tajwid tersembunyi; cabang dengan aturan tetap memakai urutannya',
        defaultBefore.rows[0]?.c === 0 &&
          tiedAll(noRule) && JSON.stringify(noRule?.tie_break_order) === '["total"]' &&
          defaultInsert.ok && tiedAll(withDefault) && JSON.stringify(withDefault?.tie_break_order) === '["total"]' &&
          withRule?.rankings?.[0]?.participant_name === 'V2B-02' && withRule?.rankings?.[0]?.rank === 1 &&
          withRule?.rankings?.[1]?.rank === 2 && withRule?.rankings?.[0]?.is_tied === false,
        `defaults=${defaultBefore.rows[0]?.c}; noRule=${order(noRule)} ${JSON.stringify(noRule?.tie_break_order)}; ins=${defaultInsert.error}; default=${order(withDefault)} ${JSON.stringify(withDefault?.tie_break_order)}; rule=${order(withRule)}`
      );
    }

    // ---------- 97h3. v1.5.2: layar pembuka Live ----------
    {
      await asSuper(`UPDATE tenants SET region = 'Kabupaten Uji', edition = 'Ke-5', period = '5-7 Januari 2027' WHERE id = '${tenantJabarId}'`);
      const cvStage = await makeStage('IG Live Pembuka', 1, 2);
      await makeEntrant(cvStage, '11', 'Pembuka Peserta A');
      await makeEntrant(cvStage, '12', 'Pembuka Peserta B');
      const cv = (action: string, msg: string | null = null, hide: boolean | null = null) =>
        runAs(
          igAdminId,
          `SELECT live_session_control('${cvStage}'::uuid, '${action}', NULL, ${hide === null ? 'NULL' : hide}, NULL, ${msg === null ? 'NULL' : `'${msg.replace(/'/g, "''")}'`}) AS r`
        );
      const cvD = (res: any) => res.rows[0]?.r?.display;
      const cvStart = await cv('start');
      const cvMsg = await cv('cover', '  Istirahat    sebentar  ');
      const cvPublic = (await lvAnon(`SELECT get_live_sessions('${lvCode}') AS r`)).rows[0]?.r;
      const cvPubSession = (cvPublic?.sessions || []).find((x: any) => x.stage_id === cvStage);
      const cvKeep = await cv('cover');
      const cvNext = await cv('next');
      const cvLong = await cv('cover', 'x'.repeat(200));
      const cvParticipant = await cv('participant');
      const cvHide = await cv('options', null, true);
      const cvAfterHide = await cv('prev');
      const cvStop = await cv('stop');
      assert(
        '97h3. v1.5.2 Layar pembuka Live: tampil saat sesi dimulai, pesan dirapikan dan dibatasi 120 huruf, berpindah peserta kembali ke layar peserta, publik menerima wilayah/edisi/periode; nama tersembunyi tidak lagi menempel',
        cvStart.ok && cvStart.rows[0]?.r?.show_cover === true && cvD(cvStart)?.cover === true && cvD(cvStart)?.cover_message === null &&
          cvMsg.ok && cvD(cvMsg)?.cover_message === 'Istirahat sebentar' &&
          cvPublic?.tenant_region === 'Kabupaten Uji' && cvPublic?.event_edition === 'Ke-5' && cvPublic?.event_period === '5-7 Januari 2027' &&
          cvPubSession?.display?.cover === true && cvPubSession?.display?.cover_message === 'Istirahat sebentar' &&
          cvKeep.ok && cvD(cvKeep)?.cover_message === 'Istirahat sebentar' &&
          cvNext.ok && cvNext.rows[0]?.r?.show_cover === false && cvD(cvNext)?.cover === false &&
          cvLong.ok && (cvD(cvLong)?.cover_message || '').length === 120 &&
          cvParticipant.ok && cvD(cvParticipant)?.cover === false &&
          cvHide.ok && cvD(cvHide)?.participant?.name === null &&
          cvAfterHide.ok && cvD(cvAfterHide)?.participant?.name_hidden === false &&
          cvStop.ok && cvStop.rows[0]?.r?.show_cover === false && cvStop.rows[0]?.r?.cover_message === null,
        `start=${cvStart.error} ${JSON.stringify(cvD(cvStart))}; msg=${cvMsg.error} ${cvD(cvMsg)?.cover_message}; public=${JSON.stringify(cvPublic)?.slice(0, 300)}; next=${cvNext.error}; long=${cvLong.error}; hide=${cvHide.error}; after=${JSON.stringify(cvD(cvAfterHide)?.participant)}; stop=${cvStop.error}`
      );
    }

    // ---------- 97h4. v1.6.0: pengumuman juara di layar Live ----------
    {
      const anStage = await makeStage('IG Live Final Juara', 9, 3);
      const anSp: string[] = [];
      for (const [no, nm] of [['21', 'Juara Satu'], ['22', 'Juara Dua'], ['23', 'Juara Tiga'], ['24', 'Finalis Empat']] as const) {
        anSp.push((await makeEntrant(anStage, no, nm)).spId);
      }
      const an = (action: string, score: boolean | null = null, origin: boolean | null = null, rank: number | null = null) =>
        runAs(igAdminId, `SELECT live_session_announce('${anStage}'::uuid, '${action}', ${score === null ? 'NULL' : score}, ${origin === null ? 'NULL' : origin}, ${rank === null ? 'NULL' : rank}) AS r`);
      await runAs(igAdminId, `SELECT live_session_control('${anStage}'::uuid, 'start') AS r`);
      const anBefore = await an('show');
      // Simulasi pengesahan babak final: peringkat & juara 1–3
      await asSuper(`
        UPDATE stage_participations SET rank = 1, champion_rank = 1, champion_title = 'Juara 1', final_score = 96.4 WHERE id = '${anSp[0]}';
        UPDATE stage_participations SET rank = 2, champion_rank = 2, champion_title = 'Juara 2', final_score = 95.85 WHERE id = '${anSp[1]}';
        UPDATE stage_participations SET rank = 3, champion_rank = 3, champion_title = 'Juara 3', final_score = 94.1 WHERE id = '${anSp[2]}';
        UPDATE stage_participations SET rank = 4, final_score = 90 WHERE id = '${anSp[3]}';
        BEGIN;
        SELECT set_config('mtq.rpc_stage_finalize_active', 'true', true);
        UPDATE stages SET is_finalized = true, status = 'Selesai' WHERE id = '${anStage}';
        COMMIT;`);
      const anShow = await an('show');
      const anReveal3 = await an('reveal', null, null, 3);
      const anPublic = (await lvAnon(`SELECT get_live_sessions('${lvCode}') AS r`)).rows[0]?.r;
      const anPub = (anPublic?.sessions || []).find((x: any) => x.stage_id === anStage)?.display?.announcement;
      const anScore = await an('options', true, false);
      const anReveal1 = await an('reveal', null, null, 1);
      const anHide3 = await an('hide', null, null, 3);
      const anBadRank = await an('reveal', null, null, 4);
      const anHide = await runAs(igAdminId, `SELECT live_session_control('${anStage}'::uuid, 'hide_maqra') AS r`);
      const anBack = await runAs(igAdminId, `SELECT live_session_control('${anStage}'::uuid, 'participant') AS r`);
      const anReenter = await an('show');
      const anCompatNext = await an('next');
      const anCompatAll = await an('all');
      const anAnon = await lvAnon(`SELECT live_session_announce('${anStage}'::uuid, 'all') AS r`);
      await runAs(igAdminId, `SELECT live_session_control('${anStage}'::uuid, 'stop') AS r`);
      const ann = (res: any) => res.rows?.[0]?.r?.display?.announcement;
      const shown = (res: any) => (ann(res)?.winners || []).filter((w: any) => w.revealed).map((w: any) => w.rank).join(',');
      const pubJson = JSON.stringify(anPub || {});
      assert(
        '97h4. v1.6.1 Pengumuman juara: hanya babak final yang disahkan; juara tampil/sembunyi per peringkat dalam urutan bebas; nama yang belum tampil tidak dikirim ke publik; masuk ulang selalu tertutup; nilai/asal bisa diatur',
        !anBefore.ok && /LIVE_NO_CHAMPIONS/.test(anBefore.error || '') &&
          anShow.ok && ann(anShow)?.total === 3 && ann(anShow)?.revealed === 0 && ann(anShow)?.winners?.every((w: any) => w.revealed === false && !('name' in w)) &&
          anReveal3.ok && shown(anReveal3) === '3' && ann(anReveal3)?.winners?.[2]?.name === 'Juara Tiga' && ann(anReveal3)?.winners?.[2]?.score === null &&
          anPub?.revealed === 1 && !pubJson.includes('Juara Satu') && !pubJson.includes('Juara Dua') && pubJson.includes('Juara Tiga') &&
          anScore.ok && ann(anScore)?.show_score === true && ann(anScore)?.winners?.[2]?.score === 94.1 && ann(anScore)?.winners?.[2]?.origin === null &&
          anReveal1.ok && shown(anReveal1) === '1,3' && Number(ann(anReveal1)?.winners?.[0]?.score) === 96.4 && !JSON.stringify(ann(anReveal1)).includes('Juara Dua') &&
          anHide3.ok && shown(anHide3) === '1' && !JSON.stringify(ann(anHide3)).includes('Juara Tiga') &&
          !anBadRank.ok && /LIVE_INVALID_RANK/.test(anBadRank.error || '') &&
          anHide.ok && shown(anHide) === '1' &&
          anBack.ok && ann(anBack) === null && anBack.rows[0]?.r?.announce === false &&
          anReenter.ok && shown(anReenter) === '' &&
          anCompatNext.ok && shown(anCompatNext) === '3' && anCompatAll.ok && shown(anCompatAll) === '1,2,3' &&
          !anAnon.ok,
        `before=${anBefore.error}; show=${anShow.error} ${JSON.stringify(ann(anShow))}; r3=${anReveal3.error} ${shown(anReveal3)}; pub=${pubJson.slice(0, 200)}; score=${anScore.error}; r1=${anReveal1.error} ${shown(anReveal1)}; h3=${anHide3.error} ${shown(anHide3)}; bad=${anBadRank.error}; hide=${anHide.error} ${shown(anHide)}; back=${anBack.error}; re=${shown(anReenter)}; next=${anCompatNext.error} ${shown(anCompatNext)}; all=${shown(anCompatAll)}; anon=${anAnon.error}`
      );
    }

    // ---------- 97h5. v1.6.0: pengaturan cetak per penyelenggara ----------
    {
      const psSave = await runAs(
        igAdminId,
        `INSERT INTO tenant_print_settings (tenant_id, settings) VALUES ('${tenantJabarId}', '{"place":"Purwokerto","signers":[{"title":"Ketua Dewan Hakim","name":"KH. Uji"}]}'::jsonb)
         ON CONFLICT (tenant_id) DO UPDATE SET settings = EXCLUDED.settings`
      );
      const psRead = await runAs(igAdminId, `SELECT settings FROM tenant_print_settings WHERE tenant_id = '${tenantJabarId}'`);
      const psJudge = await runAs(igJudgeAllId, `SELECT settings FROM tenant_print_settings WHERE tenant_id = '${tenantJabarId}'`);
      const psAnon = await lvAnon(`SELECT settings FROM tenant_print_settings`);
      assert(
        '97h5. v1.6.0 Pengaturan cetak: admin menyimpan dan membaca penanda tangan; hakim dan publik tidak bisa membacanya',
        psSave.ok && psRead.rows[0]?.settings?.place === 'Purwokerto' && (psJudge.rows || []).length === 0 && (!psAnon.ok || (psAnon.rows || []).length === 0),
        `save=${psSave.error}; read=${JSON.stringify(psRead.rows)}; judge=${JSON.stringify(psJudge.rows)}; anon=${psAnon.error}`
      );
    }

    // ---------- 97h6. v1.6.1: maqra peserta ditambah/diubah/dihapus saat lomba ----------
    {
      const q1 = async (sql: string) => (await pg.query<any>(sql)).rows?.[0] as any;
      const mqStage = await makeStage('IG Maqra Saat Lomba', 9, 3);
      await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
        VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${mqStage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
      const m1 = await makeEntrant(mqStage, '31', 'Maqra Satu');
      const m2 = await makeEntrant(mqStage, '32', 'Maqra Dua');
      const m3 = await makeEntrant(mqStage, '33', 'Maqra Tiga');
      await asSuper(`DELETE FROM assigned_maqras WHERE id = '${m3.amId}'; UPDATE stage_participations SET status = 'Maqra Belum Ditetapkan' WHERE id = '${m3.spId}';`);
      // Soal yang juga dipakai babak yang sudah disahkan
      const finStage = await makeStage('IG Maqra Sudah Sah', 8, 3);
      const qX = generateUuid();
      await asSuper(`INSERT INTO questions (id, tenant_id, code, title, surah_name, surah_number, start_ayah, end_ayah, page_number, page_start, page_end, branch_id, stage_id, status)
        VALUES ('${qX}', '${tenantJabarId}', 'IG-QX', 'Soal X', 'Al-Mulk', 67, 1, 12, 562, 562, 562, '${igBranchId}', '${mqStage}', 'Aktif');`);
      const f1 = await makeEntrant(finStage, '41', 'Sah Satu');
      const m4 = await makeEntrant(mqStage, '34', 'Maqra Empat');
      await asSuper(`UPDATE assigned_maqras SET question_id = '${qX}' WHERE id IN ('${f1.amId}', '${m4.amId}');
        BEGIN; SELECT set_config('mtq.rpc_stage_finalize_active', 'true', true);
        UPDATE stages SET is_finalized = true, status = 'Selesai' WHERE id = '${finStage}'; COMMIT;`);

      type Rng = [number, string, number, number, number, number];
      const call = (who: string, sp: string, action: string, am: string | null, r: Rng | null, scope = 'one', reason: string | null = null) =>
        runAs(
          who,
          `SELECT participant_maqra_update('${sp}'::uuid, '${action}', ${am ? `'${am}'::uuid` : 'NULL'}, ${
            r ? `${r[0]}, '${r[1].replace(/'/g, "''")}', ${r[2]}, ${r[3]}, ${r[4]}, ${r[5]}` : 'NULL, NULL, NULL, NULL, NULL, NULL'
          }, '${scope}', ${reason ? `'${reason}'` : 'NULL'}) AS r`
        );
      const mulk: Rng = [67, 'Al-Mulk', 1, 12, 562, 562];
      const naba: Rng = [78, "An-Naba'", 1, 16, 582, 582];

      const mqAnon = await lvAnon(`SELECT participant_maqra_update('${m3.spId}'::uuid, 'add', NULL, 67, 'Al-Mulk', 1, 12, 562, 562, 'one', NULL) AS r`);
      const mqOtherJudge = await call(igJudgeTajwidId, m3.spId, 'add', null, mulk);
      await runAs(igAdminId, `SELECT live_session_control('${mqStage}'::uuid, 'start') AS r`);
      await runAs(igAdminId, `SELECT live_session_control('${mqStage}'::uuid, 'set', '${m3.spId}'::uuid) AS r`);
      const mqAdd = await call(igJudgeAllId, m3.spId, 'add', null, mulk);
      const mqLive = await q1(`SELECT shown_maqra_index AS i, display AS d FROM live_sessions WHERE stage_id = '${mqStage}'`);
      const m3Status = await q1(`SELECT status, maqra_revision FROM stage_participations WHERE id = '${m3.spId}'`);
      const m3Am = mqAdd.rows?.[0]?.r?.assigned_maqra_id;
      const mqNoReason = await call(igAdminId, m3.spId, 'change', m3Am, naba);
      const mqUnchanged = await call(igAdminId, m3.spId, 'change', m3Am, mulk, 'one', 'Tidak berubah');
      // Hakim hanya boleh menambah: ubah & hapus ditolak walau dengan alasan
      const mqJudgeChange = await call(igJudgeAllId, m3.spId, 'change', m3Am, naba, 'one', 'Hakim mencoba ubah');
      const mqJudgeRemove = await call(igJudgeAllId, m3.spId, 'remove', m3Am, null, 'one', 'Hakim mencoba hapus');
      const mqJudgeAddMore = await call(igJudgeAllId, m3.spId, 'add', null, naba);
      // m1 sudah dinilai: tidak bisa dihapus, bisa diubah untuk peserta ini saja
      const m1Sheet = await addSheet(igJudgeAllId, m1);
      const mqRemoveScored = await call(igAdminId, m1.spId, 'remove', m1.amId, null, 'one', 'Maqra tertukar');
      const mqChangeOne = await call(igAdminId, m1.spId, 'change', m1.amId, naba, 'one', 'Salah ketik ayat');
      const m1Q = await q1(`SELECT q.id, q.surah_number FROM assigned_maqras am JOIN questions q ON q.id = am.question_id WHERE am.id = '${m1.amId}'`);
      const m2Q = await q1(`SELECT question_id FROM assigned_maqras WHERE id = '${m2.amId}'`);
      const sheetStill = await q1(`SELECT assigned_maqra_id FROM judge_assessments WHERE id = '${m1Sheet}'`);
      // m2 belum dinilai: admin menghapus dengan alasan
      const mqRemove = await call(igAdminId, m2.spId, 'remove', m2.amId, null, 'one', 'Maqra tertukar');
      const m2After = await q1(`SELECT status, (SELECT COUNT(*) FROM assigned_maqras WHERE stage_participation_id = '${m2.spId}')::int AS n FROM stage_participations WHERE id = '${m2.spId}'`);
      // Soal yang dipakai babak yang sudah sah: "perbaiki untuk semua" ditolak, "peserta ini saja" boleh
      const mqAllFinal = await call(igAdminId, m4.spId, 'change', m4.amId, naba, 'all', 'Perbaiki soal');
      const mqOneFinal = await call(igAdminId, m4.spId, 'change', m4.amId, naba, 'one', 'Ganti untuk satu peserta');
      const qXAfter = await q1(`SELECT surah_number FROM questions WHERE id = '${qX}'`);
      // Koreksi rentang soal oleh admin (soal sudah dinilai)
      const corrSql = `SELECT question_correct_range('${m1Q?.id}'::uuid, 78, 'An-Naba''', 1, 15, 582, 582, 'Koreksi soal') AS r`;
      const mqCorrectJudge = await runAs(igJudgeAllId, corrSql);
      const mqCorrect = await runAs(igAdminId, corrSql);
      const mqDirect = await runAs(igAdminId, `UPDATE questions SET end_ayah = 14 WHERE id = '${m1Q?.id}'`);
      const audits = (await pg.query<any>(`SELECT action, metadata, reason FROM audit_logs
        WHERE metadata->>'stage_id' = '${mqStage}' OR (action = 'QUESTION_RANGE_CORRECTED' AND metadata->>'question_id' = '${m1Q?.id}') ORDER BY created_at`)).rows as any[];
      const addAudit = audits.find((a) => a.action === 'MAQRA_ADDED');
      const chAudit = audits.find((a) => a.action === 'MAQRA_CHANGED' && a.metadata?.after_scoring === true);
      const corrAudit = audits.find((a) => a.action === 'QUESTION_RANGE_CORRECTED');
      await asSuper(`BEGIN; SELECT set_config('mtq.rpc_stage_finalize_active', 'true', true);
        UPDATE stages SET is_finalized = true, status = 'Selesai' WHERE id = '${mqStage}'; COMMIT;`);
      const mqAfterFinal = await call(igAdminId, m2.spId, 'add', null, mulk);
      const err = (r: any) => r.error || '';
      assert(
        '97h6. v1.6.1 Maqra saat lomba: hakim bertugas hanya bisa menambah, admin bisa tambah-ubah-hapus; hakim lain & publik ditolak; alasan wajib; maqra yang sudah dinilai tidak bisa dihapus; "peserta ini saja" tidak mengusik peserta lain; soal di babak sah tidak bisa diubah untuk semua; koreksi rentang lewat fungsi khusus; Live langsung menampilkan; terkunci setelah disahkan; tercatat di audit',
        !mqAnon.ok && !mqOtherJudge.ok && /MAQRA_FORBIDDEN/.test(err(mqOtherJudge)) &&
          mqAdd.ok && m3Status?.status === 'Belum Dimulai' && Number(m3Status?.maqra_revision) >= 1 &&
          Number(mqLive?.i) === 1 && JSON.stringify(mqLive?.d || {}).includes('Al-Mulk') &&
          !mqNoReason.ok && /MAQRA_REASON_REQUIRED/.test(err(mqNoReason)) &&
          !mqUnchanged.ok && /MAQRA_UNCHANGED/.test(err(mqUnchanged)) &&
          !mqJudgeChange.ok && /MAQRA_FORBIDDEN/.test(err(mqJudgeChange)) && !mqJudgeRemove.ok && /MAQRA_FORBIDDEN/.test(err(mqJudgeRemove)) && mqJudgeAddMore.ok &&
          !mqRemoveScored.ok && /MAQRA_ALREADY_SCORED/.test(err(mqRemoveScored)) &&
          mqChangeOne.ok && Number(m1Q?.surah_number) === 78 && m1Q?.id !== questionPenyisihanId && m2Q?.question_id === questionPenyisihanId && sheetStill?.assigned_maqra_id === m1.amId &&
          mqRemove.ok && Number(m2After?.n) === 0 && m2After?.status === 'Maqra Belum Ditetapkan' &&
          !mqAllFinal.ok && /MAQRA_STAGE_FINALIZED/.test(err(mqAllFinal)) && mqOneFinal.ok && Number(qXAfter?.surah_number) === 67 &&
          !mqCorrectJudge.ok && mqCorrect.ok && !mqDirect.ok && /QUESTION_LOCKED/.test(err(mqDirect)) &&
          addAudit?.metadata?.by_judge === true && chAudit?.reason === 'Salah ketik ayat' && corrAudit?.metadata?.after_scoring === true &&
          !mqAfterFinal.ok && /MAQRA_STAGE_FINALIZED/.test(err(mqAfterFinal)),
        `anon=${err(mqAnon)}; other=${err(mqOtherJudge)}; add=${err(mqAdd)} st=${JSON.stringify(m3Status)} live=${mqLive?.i}; noReason=${err(mqNoReason)}; unch=${err(mqUnchanged)}; jCh=${err(mqJudgeChange)}; jRm=${err(mqJudgeRemove)}; jAdd=${err(mqJudgeAddMore)}; rmScored=${err(mqRemoveScored)}; one=${err(mqChangeOne)} q=${JSON.stringify(m1Q)} m2=${JSON.stringify(m2Q)} sheet=${JSON.stringify(sheetStill)}; rm=${err(mqRemove)} ${JSON.stringify(m2After)}; allFin=${err(mqAllFinal)}; oneFin=${err(mqOneFinal)} qx=${JSON.stringify(qXAfter)}; corrJ=${err(mqCorrectJudge)}; corr=${err(mqCorrect)}; direct=${err(mqDirect)}; audits=${JSON.stringify(audits.map((a) => [a.action, a.metadata?.after_scoring, a.metadata?.by_judge]))}; final=${err(mqAfterFinal)}`
      );
    }

    // ---------- 97i. Nomor undian boleh kosong saat pendaftaran/impor ----------
    const olIns = async (code: string, lot: string) => {
      try {
        await asSuper(`INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status)
          VALUES ('${generateUuid()}', '${tenantJabarId}', '${kafilahBandungId}', '${igBranchId}', '${code}', 'Peserta ${code}', 'Putra', '${lot}', 'Menunggu')`);
        return '';
      } catch (e: any) {
        return String(e?.message || e);
      }
    };
    const olEmpty1 = await olIns('OL-001', '');
    const olEmpty2 = await olIns('OL-002', '');
    const olFilled = await olIns('OL-003', '97');
    const olDup = await olIns('OL-004', '97');
    assert(
      '97i. Nomor Undian Opsional: beberapa peserta di cabang yang sama boleh tanpa nomor undian; nomor yang terisi tetap unik per cabang',
      olEmpty1 === '' && olEmpty2 === '' && olFilled === '' && /unique|duplicate|uq_participants_branch_lottery_filled/i.test(olDup),
      `empty1: ${olEmpty1}; empty2: ${olEmpty2}; filled: ${olFilled}; dup: ${olDup}`
    );

    // ---------- 97j. Logo penyelenggara untuk layar Live ----------
    const lgPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
    const lgSet = (who: string, value: string | null) =>
      runAs(who, `UPDATE tenants SET logo_url = ${value === null ? 'NULL' : `'${value}'`} WHERE id = '${tenantJabarId}' RETURNING logo_url`);
    const lgLink = await lgSet(mvSuperId, 'https://contoh.id/logo.png');
    const lgSessLink = await pg.query<{ u: string }>(`SELECT tenant_logo_url AS u FROM live_sessions WHERE stage_id = '${lvStage}'`);
    const lvBrand = () => lvAnon(`SELECT get_live_branding('${lvCode?.toLowerCase()}') AS r`);
    const lgPublicLink = await lvBrand();
    const lgData = await lgSet(mvSuperId, lgPng);
    const lgPublicData = await lvBrand();
    const lgBadJs = await lgSet(mvSuperId, 'javascript:alert(1)');
    const lgBadHttp = await lgSet(mvSuperId, 'http://contoh.id/logo.png');
    const lgBadSvg = await lgSet(mvSuperId, 'data:image/svg+xml;base64,PHN2Zz4=');
    const lgBadBig = await lgSet(mvSuperId, 'data:image/png;base64,' + 'A'.repeat(200001));
    const lgAfterBad = await pg.query<{ u: string }>(`SELECT logo_url AS u FROM tenants WHERE id = '${tenantJabarId}'`);
    const lgAnonUpdate = await lvAnon(`UPDATE tenants SET logo_url = NULL WHERE id = '${tenantJabarId}'`);
    const lgAfterAnon = await pg.query<{ u: string }>(`SELECT logo_url AS u FROM tenants WHERE id = '${tenantJabarId}'`);
    // Sesi baru (insert) langsung membawa logo penyelenggara
    const lgStage2 = await makeStage('IG Live Logo', 1, 2);
    await makeEntrant(lgStage2, '5', 'Live Logo Peserta');
    await runAs(igAdminId, `SELECT live_session_control('${lgStage2}'::uuid, 'start', NULL, NULL, NULL) AS r`);
    const lgSessNew = await pg.query<{ u: string }>(`SELECT tenant_logo_url AS u FROM live_sessions WHERE stage_id = '${lgStage2}'`);
    await runAs(igAdminId, `SELECT live_session_control('${lgStage2}'::uuid, 'stop', NULL, NULL, NULL) AS r`);
    const lgClear = await lgSet(mvSuperId, null);
    const lgPublicCleared = await lvBrand();
    const lgSessionsJson = JSON.stringify((await lvGet()).rows[0]?.r || {});
    assert(
      '97j. Logo Penyelenggara: superadmin menyimpan tautan https:// atau data URI gambar; logo terbaca publik lewat get_live_branding (dibaca sekali) tetapi tidak ada di get_live_sessions maupun di data sesi Live (realtime); javascript:, http://, SVG, dan logo terlalu besar ditolak; anon tidak bisa mengubah',
      lgLink.ok && lgLink.rows[0]?.logo_url === 'https://contoh.id/logo.png' &&
        // Sejak 20261202 logo tidak lagi disimpan di data sesi Live (tidak ikut realtime)
        (lgSessLink.rows[0]?.u ?? null) === null &&
        lgPublicLink.rows[0]?.r?.tenant_logo_url === 'https://contoh.id/logo.png' &&
        lgData.ok && lgPublicData.rows[0]?.r?.tenant_logo_url === lgPng &&
        !lgBadJs.ok && /tenants_logo_url_check/.test(lgBadJs.error) &&
        !lgBadHttp.ok && !lgBadSvg.ok && !lgBadBig.ok &&
        lgAfterBad.rows[0]?.u === lgPng &&
        lgAfterAnon.rows[0]?.u === lgPng &&
        (lgSessNew.rows[0]?.u ?? null) === null &&
        lgClear.ok && lgPublicCleared.rows[0]?.r?.tenant_logo_url === null &&
        !lgSessionsJson.includes('tenant_logo_url'),
      `link: ${lgLink.error} ${JSON.stringify(lgLink.rows)}; sess: ${JSON.stringify(lgSessLink.rows)}; pub: ${JSON.stringify(lgPublicLink.rows[0]?.r?.tenant_logo_url)} ${lgPublicLink.error}; data: ${lgData.error}; js: ${lgBadJs.error}; http: ${lgBadHttp.ok}; svg: ${lgBadSvg.ok}; big: ${lgBadBig.ok}; after: ${lgAfterBad.rows[0]?.u?.slice(0, 30)}; anon: ${lgAnonUpdate.ok} ${lgAnonUpdate.error} ${lgAfterAnon.rows[0]?.u?.slice(0, 30)}; new: ${JSON.stringify(lgSessNew.rows)}; clear: ${lgClear.error} ${JSON.stringify(lgPublicCleared.rows[0]?.r?.tenant_logo_url)}`
    );

    // ---------- 97k. Tanggal lahir, usia di Live, dan perlindungan nomor undian babak ----------
    const bdStage = await makeStage('IG Live Usia', 1, 2);
    const bdA = await makeEntrant(bdStage, '1931', 'Usia Peserta A');
    const bdBirth = new Date();
    bdBirth.setFullYear(bdBirth.getFullYear() - 15);
    bdBirth.setDate(bdBirth.getDate() - 3);
    const bdBirthIso = `${bdBirth.getFullYear()}-${String(bdBirth.getMonth() + 1).padStart(2, '0')}-${String(bdBirth.getDate()).padStart(2, '0')}`;
    const bdSetBirth = await runAs(igAdminId, `UPDATE participants SET birth_date = '${bdBirthIso}' WHERE id = '${bdA.pId}' RETURNING birth_date`);
    let bdOldError = '';
    try {
      await asSuper(`UPDATE participants SET birth_date = '1899-12-31' WHERE id = '${bdA.pId}'`);
    } catch (e: any) {
      bdOldError = String(e?.message || e);
    }
    const bdStart = await runAs(igAdminId, `SELECT live_session_control('${bdStage}'::uuid, 'start', NULL, NULL, NULL) AS r`);
    const bdPublic = JSON.stringify((await lvGet()).rows[0]?.r || {});
    const bdHide = await runAs(igAdminId, `SELECT live_session_control('${bdStage}'::uuid, 'options', NULL, true, NULL) AS r`);
    await runAs(igAdminId, `SELECT live_session_control('${bdStage}'::uuid, 'stop', NULL, NULL, NULL) AS r`);
    const bdAge = bdStart.rows[0]?.r?.display?.participant?.age;
    // Nomor undian babak tidak bisa dikosongkan oleh penyimpanan biasa, tetapi bisa diganti nomor lain
    await asSuper(`UPDATE stage_participations SET lottery_number = '' WHERE id = '${bdA.spId}'`);
    const bdAfterEmpty = (await pg.query<{ l: string }>(`SELECT lottery_number AS l FROM stage_participations WHERE id = '${bdA.spId}'`)).rows[0]?.l;
    await asSuper(`UPDATE stage_participations SET lottery_number = '07' WHERE id = '${bdA.spId}'`);
    const bdAfterChange = (await pg.query<{ l: string }>(`SELECT lottery_number AS l FROM stage_participations WHERE id = '${bdA.spId}'`)).rows[0]?.l;
    // Pemulihan dari riwayat undian: nomor yang tertimpa nomor pendaftaran dikembalikan ke hasil undian terakhir
    const bdB = await makeEntrant(bdStage, '1932', 'Usia Peserta B');
    await asSuper(`INSERT INTO lottery_draw_logs (tenant_id, stage_id, stage_name, branch_name, actor_name, draw_results, draw_version, draw_mode)
      VALUES ('${tenantJabarId}', '${bdStage}', 'IG Live Usia', 'Cabang', 'Uji', '[{"participantId":"${bdB.pId}","lotteryNumber":"04"}]'::jsonb, 1, 'both')`);
    await asSuper(birthDate20261130Sql);
    const bdRestored = (await pg.query<{ l: string }>(`SELECT lottery_number AS l FROM stage_participations WHERE id = '${bdB.spId}'`)).rows[0]?.l;
    const bdKeptA = (await pg.query<{ l: string }>(`SELECT lottery_number AS l FROM stage_participations WHERE id = '${bdA.spId}'`)).rows[0]?.l;
    assert(
      '97k. Tanggal Lahir & Nomor Undian: admin menyimpan tanggal lahir; layar Live menampilkan usia (bukan tanggal lahir); tanggal < 1900 ditolak; nomor undian babak tidak bisa dikosongkan tetapi bisa diganti; nomor yang tertimpa nomor pendaftaran dipulihkan dari riwayat undian',
      bdSetBirth.ok && String(bdSetBirth.rows[0]?.birth_date || '').length > 0 &&
        /participants_birth_date_check/.test(bdOldError) &&
        bdStart.ok && bdAge === 15 &&
        bdPublic.includes('"age":15') && !bdPublic.includes(bdBirthIso) &&
        bdHide.ok && bdHide.rows[0]?.r?.display?.participant?.age === 15 &&
        bdAfterEmpty === '1931' && bdAfterChange === '07' &&
        bdRestored === '04' && bdKeptA === '07',
      `birth: ${bdSetBirth.error} ${JSON.stringify(bdSetBirth.rows)}; old: ${bdOldError}; start: ${bdStart.error} age=${bdAge}; public: ${bdPublic.slice(0, 300)}; hide: ${JSON.stringify(bdHide.rows[0]?.r?.display?.participant)}; empty: ${bdAfterEmpty}; change: ${bdAfterChange}; restored: ${bdRestored}; keptA: ${bdKeptA}`
    );

    // ---------- 97l. Nomor undian melekat pada babak + atur manual ----------
    const slNextRows = await pg.query<{ id: string; participant_id: string; l: string }>(
      `SELECT id, participant_id, COALESCE(lottery_number, '') AS l FROM stage_participations WHERE stage_id = '${mfNext}' ORDER BY participant_id`
    );
    const slA = slNextRows.rows.find((r) => r.participant_id === mfA.pId);
    const slB = slNextRows.rows.find((r) => r.participant_id === mfB.pId);
    const slSet = (who: string, stageId: string, entries: Array<{ id?: string; n: string }>) =>
      runAs(
        who,
        `SELECT set_stage_lottery_numbers('${stageId}'::uuid, '${JSON.stringify(entries.map((e) => ({ stage_participation_id: e.id, lottery_number: e.n })))}'::jsonb) AS r`
      );
    const slOk = await slSet(igAdminId, mfNext, [{ id: slA?.id, n: '02' }, { id: slB?.id, n: '01' }]);
    const slAfterOk = await pg.query<{ id: string; l: string }>(`SELECT id, lottery_number AS l FROM stage_participations WHERE stage_id = '${mfNext}'`);
    const slDup = await slSet(igAdminId, mfNext, [{ id: slA?.id, n: '01' }]);
    const slBad = await slSet(igAdminId, mfNext, [{ id: slA?.id, n: '1;DROP' }]);
    const slOther = await slSet(igAdminId, mfNext, [{ id: mfA.spId, n: '09' }]);
    const slJudge = await slSet(igJudgeAllId, mfNext, [{ id: slA?.id, n: '07' }]);
    const slAnon = await lvAnon(`SELECT set_stage_lottery_numbers('${mfNext}'::uuid, '[]'::jsonb) AS r`);
    const slLocked = await slSet(igAdminId, mfStage, [{ id: mfA.spId, n: '99' }]);
    const slClear = await slSet(igAdminId, mfNext, [{ id: slA?.id, n: '' }]);
    const slAfterClear = (await pg.query<{ l: string }>(`SELECT lottery_number AS l FROM stage_participations WHERE id = '${slA?.id}'`)).rows[0]?.l;
    const slAudit = await pg.query<{ summary: string }>(
      `SELECT summary FROM audit_logs WHERE action = 'LOTTERY_MANUAL_SET' AND target LIKE 'IG Final Multi Bidang%' ORDER BY created_at`
    );
    assert(
      '97l. Nomor Undian per Babak: peserta yang lolos masuk babak berikutnya tanpa nomor undian; admin mengatur nomor manual; nomor kembar, format salah, peserta babak lain, hakim, anon, dan babak yang sudah disahkan ditolak; nomor bisa dikosongkan lewat RPC; perubahan tercatat di audit',
      slNextRows.rows.length === 2 && slA?.l === '' && slB?.l === '' &&
        slOk.ok && slOk.rows[0]?.r?.changed === 2 &&
        slAfterOk.rows.find((r) => r.id === slA?.id)?.l === '02' && slAfterOk.rows.find((r) => r.id === slB?.id)?.l === '01' &&
        !slDup.ok && slDup.error.includes('LOTTERY_DUPLICATE') &&
        !slBad.ok && slBad.error.includes('LOTTERY_INVALID') &&
        !slOther.ok && slOther.error.includes('LOTTERY_INVALID_PARTICIPANT') &&
        !slJudge.ok && slJudge.error.includes('Otorisasi ditolak') &&
        !slAnon.ok && slAnon.error.includes('permission denied') &&
        !slLocked.ok && slLocked.error.includes('STAGE_RESULT_LOCKED') &&
        slClear.ok && slAfterClear === '' &&
        slAudit.rows.length === 2 && slAudit.rows[0].summary.includes('MF Peserta A: - → 02'),
      `next: ${JSON.stringify(slNextRows.rows)}; ok: ${slOk.error} ${JSON.stringify(slOk.rows[0]?.r?.changed)}; dup: ${slDup.error}; bad: ${slBad.error}; other: ${slOther.error}; judge: ${slJudge.error}; anon: ${slAnon.error}; locked: ${slLocked.error}; clear: ${slClear.error} ${slAfterClear}; audit: ${JSON.stringify(slAudit.rows)}`
    );

    // 97l2. Tukar nomor antar peserta dalam satu panggilan (dipakai Import Nomor Undian): A '' → 01, B 01 → 02
    const slSwap = await slSet(igAdminId, mfNext, [{ id: slA?.id, n: '01' }, { id: slB?.id, n: '02' }]);
    const slAfterSwap = await pg.query<{ id: string; l: string }>(`SELECT id, lottery_number AS l FROM stage_participations WHERE stage_id = '${mfNext}'`);
    assert(
      '97l2. Nomor Undian per Babak: nomor bisa dipindah/ditukar antar peserta dalam satu penyimpanan (impor Excel) tanpa dianggap kembar',
      slSwap.ok && slSwap.rows[0]?.r?.changed === 2 &&
        slAfterSwap.rows.find((r) => r.id === slA?.id)?.l === '01' && slAfterSwap.rows.find((r) => r.id === slB?.id)?.l === '02',
      `swap: ${slSwap.error} ${JSON.stringify(slAfterSwap.rows)}`
    );

    // ---------- 97m. Logo pendukung & pengaturan layar Live (Konten Situs) ----------
    const spLogos = JSON.stringify([
      { url: 'https://contoh.id/mahad.png', name: "Ma'had" },
      { url: 'data:image/png;base64,iVBORw0KGgo=', name: 'Tim' }
    ]).replace(/'/g, "''");
    const spSet = (who: string, value: string) =>
      runAs(who, `UPDATE tenants SET live_sponsor_logos = '${value}'::jsonb WHERE id = '${tenantJabarId}' RETURNING live_sponsor_logos`);
    const spOk = await spSet(mvSuperId, spLogos);
    const spPublic = await lvAnon(`SELECT get_live_branding('${lvCode?.toLowerCase()}') AS r`);
    const spTooMany = await spSet(mvSuperId, JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ url: `https://contoh.id/${i}.png` }))));
    const spBadUrl = await spSet(mvSuperId, JSON.stringify([{ url: 'javascript:alert(1)' }]));
    const spBigData = await spSet(mvSuperId, JSON.stringify([{ url: 'data:image/png;base64,' + 'A'.repeat(80001) }]));
    const spAnonWrite = await lvAnon(`UPDATE tenant_live_branding SET sponsor_logos = '[]'::jsonb`);
    const spAnonRead = await lvAnon(`SELECT jsonb_array_length(sponsor_logos) AS n FROM tenant_live_branding WHERE tenant_id = '${tenantJabarId}'`);
    const spSessCol = await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM live_sessions WHERE tenant_logo_url IS NOT NULL`);
    const scLiveSuper = await runAs(mvSuperId, `INSERT INTO site_content (key, content) VALUES ('live', '{"scale":"besar"}'::jsonb) ON CONFLICT (key) DO UPDATE SET content = EXCLUDED.content RETURNING key`);
    const scLiveAdmin = await runAs(igAdminId, `UPDATE site_content SET content = '{"scale":"kecil"}'::jsonb WHERE key = 'live' RETURNING key`);
    const scLiveAnon = await lvAnon(`SELECT content ->> 'scale' AS s FROM site_content WHERE key = 'live'`);
    let scBadKey = '';
    try {
      await asSuper(`INSERT INTO site_content (key, content) VALUES ('lain', '{}'::jsonb)`);
    } catch (e: any) {
      scBadKey = String(e?.message || e);
    }
    const spPublicLogos = spPublic.rows[0]?.r?.sponsor_logos || [];
    assert(
      '97m. Layar Live: superadmin menyimpan maks. 6 logo pendukung (https/data URI) yang terbaca publik lewat get_live_branding; >6 logo, javascript:, dan data URI terlalu besar ditolak; anon hanya bisa membaca; logo tidak tersimpan di sesi Live; pengaturan Konten Situs key "live" hanya bisa diubah superadmin dan terbaca publik',
      spOk.ok && Array.isArray(spPublicLogos) && spPublicLogos.length === 2 && spPublicLogos[0]?.name === "Ma'had" &&
        !spTooMany.ok && /tenants_live_sponsor_logos_check/.test(spTooMany.error) &&
        !spBadUrl.ok && !spBigData.ok &&
        !spAnonWrite.ok &&
        spAnonRead.ok && Number(spAnonRead.rows[0]?.n) === 2 &&
        Number(spSessCol.rows[0]?.n) === 0 &&
        scLiveSuper.ok && scLiveSuper.rows[0]?.key === 'live' &&
        (scLiveAdmin.ok ? scLiveAdmin.rows.length === 0 : true) &&
        scLiveAnon.ok && scLiveAnon.rows[0]?.s === 'besar' &&
        /site_content_key_check/.test(scBadKey),
      `ok: ${spOk.error}; public: ${JSON.stringify(spPublicLogos).slice(0, 200)}; many: ${spTooMany.error}; bad: ${spBadUrl.ok}; big: ${spBigData.ok}; anonW: ${spAnonWrite.ok} ${spAnonWrite.error}; anonR: ${spAnonRead.error} ${JSON.stringify(spAnonRead.rows)}; sessCol: ${JSON.stringify(spSessCol.rows)}; scSuper: ${scLiveSuper.error}; scAdmin: ${scLiveAdmin.ok} ${JSON.stringify(scLiveAdmin.rows)} ${scLiveAdmin.error}; scAnon: ${JSON.stringify(scLiveAnon.rows)} ${scLiveAnon.error}; badKey: ${scBadKey}`
    );

    // ---------- 98. J6: tidak ada lagi tebakan bidang berdasarkan nama ----------
    await asSuper(`INSERT INTO error_categories (tenant_id, code, name, scope, default_deduction, status)
      VALUES ('${tenantJabarId}', 'IGX', 'Kesalahan Tajwid Tambahan', 'Lain-lain', 1.0, 'Aktif');`);
    let j6Error = '';
    try {
      await pg.query(`SELECT calculate_assessment_score_sql('${tenantJabarId}'::uuid, '${rubricSeniBacaId}'::uuid, '{"IGX": 1}'::jsonb)`);
    } catch (e: any) {
      j6Error = String(e?.message || e);
    }
    assert(
      '98. J6 Pemetaan Kategori Eksplisit: kategori yang namanya mengandung "Tajwid" tetapi tidak dipetakan ke bidang ditolak, bukan ditebak ke bidang Tajwid',
      j6Error.includes('belum terpetakan'),
      `error: ${j6Error}`
    );

    // ---------- 99. J4: rantai migrasi lengkap sesuai README ----------
    const chainPg = new PGlite();
    let chainError = '';
    let chainOverloads = -1;
    try {
      await chainPg.exec(`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        END $$;
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY, email TEXT UNIQUE, raw_user_meta_data JSONB DEFAULT '{}'::jsonb);
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $f$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid; $f$ LANGUAGE sql STABLE;
        GRANT USAGE ON SCHEMA public TO anon, authenticated;
        GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      `);
      await chainPg.exec(schemaSql);
      const migrationDir = path.resolve(process.cwd(), 'supabase/migrations');
      for (const file of fs.readdirSync(migrationDir).filter((f) => f.endsWith('.sql')).sort()) {
        await chainPg.exec(fs.readFileSync(path.join(migrationDir, file), 'utf-8'));
      }
      await chainPg.exec(seedSql);
      const ov = await chainPg.query<{ c: string }>(`
        SELECT COUNT(*)::text AS c FROM (
          SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' GROUP BY p.proname HAVING COUNT(*) > 1
        ) x`);
      chainOverloads = Number(ov.rows[0]?.c);
    } catch (e: any) {
      chainError = String(e?.message || e);
    } finally {
      await chainPg.close();
    }
    assert(
      '99. J4 Rantai Migrasi Lengkap: schema.sql + seluruh migrasi berurutan (sesuai README) + seed.sql berhasil di database kosong tanpa fungsi ganda (overload)',
      chainError === '' && chainOverloads === 0,
      `error: ${chainError}, overloads: ${chainOverloads}`
    );

    // ---------- 100. Fase 4: Pengaturan SEO (site_settings) RLS, Validasi, & Audit ----------
    const runAsAnon = async (sql: string) => {
      try {
        await pg.exec(`BEGIN; SELECT set_config('request.jwt.claim.sub', '', true); SET LOCAL ROLE anon;`);
        const r = await pg.query<any>(sql);
        await pg.exec('COMMIT;');
        return { ok: true, rows: r.rows, error: '' };
      } catch (e: any) {
        await pg.exec('ROLLBACK;');
        return { ok: false, rows: [] as any[], error: String(e?.message || e) };
      }
    };

    const anonReadSettings = await runAsAnon(`SELECT id, site_name, robots FROM public.site_settings WHERE id = 'global';`);
    const anonUpdateSettings = await runAsAnon(
      `UPDATE public.site_settings SET site_name = 'Diretas Anon' WHERE id = 'global' RETURNING id;`
    );
    const adminUpdateSettings = await runAs(
      igAdminId,
      `UPDATE public.site_settings SET site_name = 'Diubah Admin Tenant' WHERE id = 'global' RETURNING id;`
    );
    const judgeUpdateSettings = await runAs(
      igJudgeTajwidId,
      `UPDATE public.site_settings SET site_name = 'Diubah Hakim' WHERE id = 'global' RETURNING id;`
    );
    const superUpdateSettings = await runAs(
      bootstrapUserId,
      `UPDATE public.site_settings
       SET default_title = 'MTQ Nasional XXX — Penilaian Digital LPTQ',
           og_title = 'MTQ Nasional XXX Resmi',
           robots = 'index,follow'
       WHERE id = 'global'
       RETURNING id, default_title, og_title, updated_by::text;`
    );
    const siteSettingsAuditCheck = await runAs(
      bootstrapUserId,
      `SELECT action, summary, metadata FROM public.audit_logs WHERE action = 'SITE_SETTINGS_UPDATED' ORDER BY created_at DESC LIMIT 1;`
    );
    const tooLongTitleUpdate = await runAs(
      bootstrapUserId,
      `UPDATE public.site_settings SET default_title = '${'A'.repeat(75)}' WHERE id = 'global';`
    );
    const tooLongDescUpdate = await runAs(
      bootstrapUserId,
      `UPDATE public.site_settings SET meta_description = '${'B'.repeat(205)}' WHERE id = 'global';`
    );
    const nonHttpsCanonicalUpdate = await runAs(
      bootstrapUserId,
      `UPDATE public.site_settings SET canonical_url = 'http://tidak-aman.mtq.id' WHERE id = 'global';`
    );
    const nonHttpsOgImageUpdate = await runAs(
      bootstrapUserId,
      `UPDATE public.site_settings SET og_image_url = 'http://tidak-aman.mtq.id/og.png' WHERE id = 'global';`
    );

    assert(
      '100. Fase 4 Pengaturan SEO (site_settings): anon dapat membaca, admin tenant & hakim ditolak mengubah, superadmin berhasil memperbarui & tercatat di audit_logs (SITE_SETTINGS_UPDATED), serta validasi panjang & protokol https://',
      anonReadSettings.ok === true &&
        anonReadSettings.rows.length === 1 &&
        (anonUpdateSettings.ok === false || anonUpdateSettings.rows.length === 0) &&
        adminUpdateSettings.rows.length === 0 &&
        judgeUpdateSettings.rows.length === 0 &&
        superUpdateSettings.ok === true &&
        superUpdateSettings.rows.length === 1 &&
        superUpdateSettings.rows[0]?.updated_by === bootstrapUserId &&
        siteSettingsAuditCheck.ok === true &&
        siteSettingsAuditCheck.rows.length === 1 &&
        String(siteSettingsAuditCheck.rows[0]?.summary || '').includes('default_title') &&
        String(siteSettingsAuditCheck.rows[0]?.summary || '').includes('og_title') &&
        tooLongTitleUpdate.ok === false &&
        tooLongDescUpdate.ok === false &&
        nonHttpsCanonicalUpdate.ok === false &&
        nonHttpsOgImageUpdate.ok === false,
      `anonRead: ${anonReadSettings.rows.length}, adminRows: ${adminUpdateSettings.rows.length}, judgeRows: ${judgeUpdateSettings.rows.length}, superOk: ${superUpdateSettings.ok} (${superUpdateSettings.error}), auditSummary: ${siteSettingsAuditCheck.rows[0]?.summary}, titleConstraintOk: ${!tooLongTitleUpdate.ok}, descConstraintOk: ${!tooLongDescUpdate.ok}, httpsCanonicalOk: ${!nonHttpsCanonicalUpdate.ok}, httpsOgOk: ${!nonHttpsOgImageUpdate.ok}`
    );

    // ---------- 101. Fase 5: Health Dashboard RPC (get_platform_health) & app_schema_versions ----------
    const anonHealthCall = await runAsAnon(`SELECT public.get_platform_health() AS h;`);
    const adminHealthCall = await runAs(igAdminId, `SELECT public.get_platform_health() AS h;`);
    const judgeHealthCall = await runAs(igJudgeTajwidId, `SELECT public.get_platform_health() AS h;`);

    const healthTestTenantId = generateUuid();
    const healthTestCatId = generateUuid();
    const healthTestStageId = generateUuid();
    const healthTestPartId = generateUuid();
    const healthTestSpId = generateUuid();

    await asSuper(`
      INSERT INTO public.tenants (id, code, name, event_name, region, edition, period, status)
      VALUES ('${healthTestTenantId}', 'MTQ-HEALTH-TEST', 'LPTQ Uji Health Tanpa Admin', 'MTQ Uji Health 2026', 'Nasional', 'Pedoman 2025', '2026', 'Aktif');

      INSERT INTO public.error_categories (id, tenant_id, code, name, default_deduction, status, rubric_field_id, criterion_id, deduction_rule_id)
      VALUES ('${healthTestCatId}', '${healthTestTenantId}', 'ERR-UNMAP-99', 'Kategori Uji Tanpa Pemetaan', 1.00, 'Aktif', NULL, NULL, NULL);

      INSERT INTO public.stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, status, is_finalized)
      VALUES ('${healthTestStageId}', '${tenantJabarId}', '${igBranchId}', 'Babak Uji Tanpa Hakim Fase 5', 99, 3, 'Aktif', false);

      INSERT INTO public.participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status, verification_status)
      VALUES ('${healthTestPartId}', '${tenantJabarId}', '${kafilahBandungId}', '${igBranchId}', 'HLT-01', 'Peserta Uji Health Diajukan', 'Putra', 'HLT-01', 'Menunggu', 'Diajukan');

      INSERT INTO public.stage_participations (id, tenant_id, stage_id, participant_id, lottery_number, status)
      VALUES ('${healthTestSpId}', '${tenantJabarId}', '${healthTestStageId}', '${healthTestPartId}', 'HLT-01', 'Belum Dimulai');
    `);

    const superHealthCall = await runAs(bootstrapUserId, `SELECT public.get_platform_health() AS h;`);
    const healthItems: Array<{
      key: string;
      label: string;
      status: 'ok' | 'warning' | 'critical';
      count: number;
      detail: any[];
      how_to_fix: string;
    }> = Array.isArray(superHealthCall.rows[0]?.h) ? superHealthCall.rows[0].h : [];

    const expectedHealthKeys = [
      'schema_version',
      'unmapped_error_categories',
      'borrowed_maqra_sheets',
      'rubrics_without_official_source',
      'tenants_without_active_admin',
      'stages_without_judges',
      'pending_verifications',
      'stalled_assessments',
      'site_settings_missing'
    ];
    const returnedKeySet = new Set(healthItems.map((i) => i.key));
    const hasAllHealthKeys = expectedHealthKeys.every((k) => returnedKeySet.has(k));
    const findHealthItem = (k: string) => healthItems.find((i) => i.key === k);

    // Bersihkan data uji sementara agar tidak mengganggu tes berikutnya
    await asSuper(`
      DELETE FROM public.stage_participations WHERE id = '${healthTestSpId}';
      DELETE FROM public.participants WHERE id = '${healthTestPartId}';
      DELETE FROM public.stages WHERE id = '${healthTestStageId}';
      DELETE FROM public.error_categories WHERE id = '${healthTestCatId}';
      DELETE FROM public.tenants WHERE id = '${healthTestTenantId}';
    `);

    assert(
      '101. Fase 5 Health Dashboard RPC (get_platform_health): ditolak untuk anon, admin tenant, & hakim; mengembalikan seluruh 9 key pemeriksaan bagi superadmin; dan mendeteksi akurat status critical/warning pada data uji',
      anonHealthCall.ok === false &&
        adminHealthCall.ok === false &&
        judgeHealthCall.ok === false &&
        superHealthCall.ok === true &&
        hasAllHealthKeys === true &&
        findHealthItem('schema_version')?.status === 'ok' &&
        findHealthItem('unmapped_error_categories')?.status === 'critical' &&
        (findHealthItem('unmapped_error_categories')?.count || 0) >= 1 &&
        findHealthItem('tenants_without_active_admin')?.status === 'warning' &&
        (findHealthItem('tenants_without_active_admin')?.count || 0) >= 1 &&
        findHealthItem('stages_without_judges')?.status === 'warning' &&
        (findHealthItem('stages_without_judges')?.count || 0) >= 1 &&
        findHealthItem('pending_verifications')?.status === 'warning' &&
        (findHealthItem('pending_verifications')?.count || 0) >= 1,
      `anonOk: ${anonHealthCall.ok}, adminOk: ${adminHealthCall.ok}, judgeOk: ${judgeHealthCall.ok}, superOk: ${superHealthCall.ok} (${superHealthCall.error}), hasAllKeys: ${hasAllHealthKeys}, items: ${JSON.stringify(
        healthItems.map((i) => ({ key: i.key, status: i.status, count: i.count }))
      )}`
    );

    // ---------- 95. v1.4.0 Revisi kategori kesalahan (pratinjau, alasan wajib, hitung ulang, log) ----------
    {
      const rvStage = await makeStage('RV Penyisihan Kategori', 1, 1);
      await makeStage('RV Final Kategori', 2, 1);
      await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
        VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${rvStage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
      const rvCatId = generateUuid();
      await asSuper(`INSERT INTO error_categories (id, tenant_id, rubric_field_id, code, name, scope, default_deduction, status)
        VALUES ('${rvCatId}', '${tenantJabarId}', '${tjwFieldId}', 'RVK', 'Kategori Revisi Uji', 'Tajwid', 1.00, 'Aktif');`);
      const rvA = await makeEntrant(rvStage, '9951', 'RV Satu');
      const rvB = await makeEntrant(rvStage, '9952', 'RV Dua');
      const rvSheetA = await addSheet(igJudgeAllId, rvA, { [rvCatId]: 1 });
      const rvSheetB = await addSheet(igJudgeAllId, rvB, { [rvCatId]: 3 });
      await runAs(igJudgeAllId, `SELECT finalize_judge_assessment('${rvSheetA}'::uuid)`);
      await runAs(igJudgeAllId, `SELECT finalize_judge_assessment('${rvSheetB}'::uuid)`);
      const scoreOf = async (id: string) =>
        Number((await pg.query<{ s: string }>(`SELECT final_score::text AS s FROM judge_assessments WHERE id = '${id}'`)).rows[0]?.s);
      const before = { a: await scoreOf(rvSheetA), b: await scoreOf(rvSheetB) };

      const directEdit = await runAs(igAdminId, `UPDATE error_categories SET default_deduction = 0.25 WHERE id = '${rvCatId}'`);
      const judgeTry = await runAs(igJudgeAllId, `SELECT revise_error_category('${rvCatId}'::uuid, 0.25, NULL, 'alasan uji coba', false) AS r`);
      const dry = await runAs(igAdminId, `SELECT revise_error_category('${rvCatId}'::uuid, 0.25, NULL, '', false) AS r`);
      const afterDry = {
        a: await scoreOf(rvSheetA),
        ded: Number((await pg.query<{ d: string }>(`SELECT default_deduction::text AS d FROM error_categories WHERE id = '${rvCatId}'`)).rows[0]?.d)
      };
      const noReason = await runAs(igAdminId, `SELECT revise_error_category('${rvCatId}'::uuid, 0.25, NULL, 'pendek', true) AS r`);
      const applied = await runAs(igAdminId, `SELECT revise_error_category('${rvCatId}'::uuid, 0.25, NULL, 'Keputusan pleno dewan hakim', true) AS r`);
      const after = { a: await scoreOf(rvSheetA), b: await scoreOf(rvSheetB) };
      const log = await pg.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM audit_logs WHERE action = 'ERROR_CATEGORY_REVISED' AND reason = 'Keputusan pleno dewan hakim' AND metadata ? 'impact'`
      );
      const dryRes = dry.rows[0]?.r || {};
      const impact: any[] = dryRes.impact || [];
      assert(
        '97. v1.4.0 Revisi Kategori: ubah langsung ditolak; hakim ditolak; pratinjau menghitung dampak tanpa mengubah data; alasan wajib; terapkan menghitung ulang lembar terkunci dan tercatat di Log',
        directEdit.ok === false && directEdit.error.includes('ERROR_CATEGORY_LOCKED') &&
          judgeTry.ok === false &&
          dry.ok === true && dryRes.applied === false && Number(dryRes.recalculated_sheets) === 2 &&
          impact.length === 2 && impact.every((x) => Number(x.new_score) > Number(x.old_score)) &&
          afterDry.a === before.a && afterDry.ded === 1 &&
          noReason.ok === false && noReason.error.includes('REVISION_REASON_REQUIRED') &&
          applied.ok === true &&
          after.a === before.a + 0.75 && after.b === before.b + 2.25 &&
          log.rows[0]?.n === '1',
        `direct=${directEdit.error} judge=${judgeTry.ok} dry=${dry.ok} ${dry.error} ${JSON.stringify(dryRes).slice(0, 400)} afterDry=${JSON.stringify(afterDry)} noReason=${noReason.error} applied=${applied.ok} ${applied.error} before=${JSON.stringify(before)} after=${JSON.stringify(after)} log=${log.rows[0]?.n}`
      );
    }

    // ---------- 96. v1.4.0 Revisi hasil pengesahan (tukar lolos/gugur, ambil alih tempat babak berikutnya) ----------
    {
      const rsStage = await makeStage('RS Penyisihan Hasil', 1, 1);
      const rsNext = await makeStage('RS Final Hasil', 2, 1);
      await asSuper(`INSERT INTO judge_assignments (tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
        VALUES ('${tenantJabarId}', '${igJudgeAllId}', '${rsStage}', '${igBranchId}', 'Dewan Hakim', 'Aktif');`);
      const rsX = await makeEntrant(rsStage, '9961', 'RS Lolos');
      const rsY = await makeEntrant(rsStage, '9962', 'RS Gugur');
      const sx = await addSheet(igJudgeAllId, rsX, {});
      const sy = await addSheet(igJudgeAllId, rsY, { MKH: 2 });
      await runAs(igJudgeAllId, `SELECT finalize_judge_assessment('${sx}'::uuid)`);
      await runAs(igJudgeAllId, `SELECT finalize_judge_assessment('${sy}'::uuid)`);
      const adv = await runAs(igAdminId, `SELECT advance_stage_qualifiers('${rsStage}'::uuid, '${rsNext}'::uuid, ARRAY['${rsX.pId}']::uuid[], '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) AS r`);
      const nextSp = (await pg.query<{ id: string }>(`SELECT id::text FROM stage_participations WHERE stage_id = '${rsNext}' AND participant_id = '${rsX.pId}'`)).rows[0]?.id;
      await asSuper(`UPDATE stage_participations SET lottery_number = '07' WHERE id = '${nextSp}';
        INSERT INTO assigned_maqras (tenant_id, stage_participation_id, question_id) VALUES ('${tenantJabarId}', '${nextSp}', '${questionPenyisihanId}');`);

      const notQualifiedOut = await runAs(igAdminId, `SELECT revise_stage_result('${rsStage}'::uuid, '${rsY.pId}'::uuid, '${rsX.pId}'::uuid, '', false) AS r`);
      const dry = await runAs(igAdminId, `SELECT revise_stage_result('${rsStage}'::uuid, '${rsX.pId}'::uuid, '${rsY.pId}'::uuid, '', false) AS r`);
      const unchanged = (await pg.query<{ q: boolean }>(`SELECT is_qualified AS q FROM stage_participations WHERE id = '${rsX.spId}'`)).rows[0]?.q;
      const directSnapTry = await runAs(igAdminId, `UPDATE stage_result_snapshots SET quota = 9 WHERE stage_id = '${rsStage}'`);
      const directSnapSuper = await asSuper(`UPDATE stage_result_snapshots SET quota = 9 WHERE stage_id = '${rsStage}'`).then(() => true, () => false);
      const quotaNow = (await pg.query<{ q: number }>(`SELECT quota AS q FROM stage_result_snapshots WHERE stage_id = '${rsStage}'`)).rows[0]?.q;
      const directSnap = { ok: directSnapSuper || quotaNow === 9, tried: directSnapTry.ok };
      const applied = await runAs(igAdminId, `SELECT revise_stage_result('${rsStage}'::uuid, '${rsX.pId}'::uuid, '${rsY.pId}'::uuid, 'Kelalaian admin saat pengesahan', true) AS r`);
      const qx = (await pg.query<{ q: boolean }>(`SELECT is_qualified AS q FROM stage_participations WHERE id = '${rsX.spId}'`)).rows[0]?.q;
      const qy = (await pg.query<{ q: boolean }>(`SELECT is_qualified AS q FROM stage_participations WHERE id = '${rsY.spId}'`)).rows[0]?.q;
      const nextRow = (await pg.query<{ participant_id: string; lottery_number: string; m: string }>(
        `SELECT participant_id::text, lottery_number, (SELECT count(*)::text FROM assigned_maqras am WHERE am.stage_participation_id = sp.id) AS m
           FROM stage_participations sp WHERE id = '${nextSp}'`
      )).rows[0];
      const snap = (await pg.query<{ r: any }>(`SELECT rankings_snapshot AS r FROM stage_result_snapshots WHERE stage_id = '${rsStage}'`)).rows[0]?.r || [];
      const snapY = (snap as any[]).find((e) => e.participant_id === rsY.pId);
      const log = (await pg.query<{ m: any }>(`SELECT metadata AS m FROM audit_logs WHERE action = 'STAGE_RESULT_REVISED' AND target LIKE '%${rsStage}%'`)).rows;
      // Setelah Y mulai dinilai di Final, revisi balik ditolak
      await asSuper(`INSERT INTO judge_assessments (tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, error_counts)
        SELECT '${tenantJabarId}', '${nextSp}', am.id, '${igJudgeAllId}', '${rubricSeniBacaId}', 'in_progress', false, '{}'::jsonb FROM assigned_maqras am WHERE am.stage_participation_id = '${nextSp}' LIMIT 1;`);
      const startedBack = await runAs(igAdminId, `SELECT revise_stage_result('${rsStage}'::uuid, '${rsY.pId}'::uuid, '${rsX.pId}'::uuid, 'Kembalikan seperti semula', true) AS r`);
      assert(
        '98. v1.4.0 Revisi Hasil Pengesahan: pratinjau tanpa perubahan; peserta masuk mengambil alih nomor undian & maqra di babak berikutnya; arsip hasil diperbarui dan arsip lama disimpan di Log; ditolak bila babak berikutnya sudah mulai dinilai',
        adv.ok === true &&
          notQualifiedOut.ok === false &&
          dry.ok === true && dry.rows[0]?.r?.next_lottery_number === '07' && Number(dry.rows[0]?.r?.next_maqra_count) === 1 && unchanged === true &&
          directSnap.ok === false &&
          applied.ok === true && qx === false && qy === true &&
          nextRow?.participant_id === rsY.pId && nextRow?.lottery_number === '07' && nextRow?.m === '1' &&
          snapY?.is_qualified === true &&
          log.length === 1 && Array.isArray(log[0]?.m?.previous_snapshot) &&
          startedBack.ok === false && startedBack.error.includes('REVISION_NEXT_STARTED'),
        `adv=${adv.ok} ${adv.error} notQ=${notQualifiedOut.error} dry=${dry.ok} ${dry.error} ${JSON.stringify(dry.rows[0]?.r)} unchanged=${unchanged} directSnap=${directSnap.ok} applied=${applied.ok} ${applied.error} qx=${qx} qy=${qy} next=${JSON.stringify(nextRow)} snapY=${JSON.stringify(snapY)} log=${log.length} back=${startedBack.error}`
      );
    }

    await pg.exec(`SELECT set_config('mtq.rpc_participation_setup', 'true', false);`);
    currentAuthUser = savedAuthUserBeforeIntegrity;

    // =========================================================================
    // 76. FASE 5: UJI INTEGRASI END-TO-END (ALUR LENGKAP PENYISIHAN -> FINAL -> JUARA)
    // =========================================================================
    const e2eTenantId = generateUuid();
    const e2eBranchId = generateUuid();
    const e2eStagePenyisihanId = generateUuid();
    const e2eStageFinalId = generateUuid();
    const e2eKafilahId = generateUuid();

    const e2ePart1Id = generateUuid();
    const e2ePart2Id = generateUuid();
    const e2ePart3Id = generateUuid();
    const e2ePart4Id = generateUuid();

    const e2eQ1Id = generateUuid();
    const e2eQ2Id = generateUuid();
    const e2eQ3Id = generateUuid();
    const e2eQ4Id = generateUuid();
    const e2eRubricId = generateUuid();

    const e2eJudge1Id = judge1UserId;
    const e2eJudge2Id = judge2UserId;

    await pg.exec(`
      -- 1. Setup Tenant, Branch, Stages, Rubric, Judges
      INSERT INTO tenants (id, code, name, event_name, region, status, group_label)
      VALUES ('${e2eTenantId}', 'E2E-TENANT', 'Tenant Uji E2E', 'MTQ E2E 2026', 'Jawa Barat', 'Aktif', 'Kafilah Kota/Kab');

      INSERT INTO tenant_memberships (id, tenant_id, profile_id, role, status)
      VALUES
        ('${generateUuid()}', '${e2eTenantId}', '${adminUserId}', 'admin', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge1Id}', 'judge', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge2Id}', 'judge', 'Aktif');

      INSERT INTO branches (id, tenant_id, code, name, status)
      VALUES ('${e2eBranchId}', '${e2eTenantId}', 'E2E-TLW', 'Tilawah E2E', 'Aktif');

      INSERT INTO rubric_versions (id, tenant_id, code, name, branch_id, version, status)
      VALUES ('${e2eRubricId}', '${e2eTenantId}', 'RUB-E2E', 'Rubrik Tilawah E2E', '${e2eBranchId}', 1, 'Aktif');

      INSERT INTO rubric_fields (id, rubric_version_id, code, name, max_score, field_order)
      VALUES
        ('${generateUuid()}', '${e2eRubricId}', 'F1', 'Tajwid', 30, 1),
        ('${generateUuid()}', '${e2eRubricId}', 'F2', 'Lagu', 25, 2),
        ('${generateUuid()}', '${e2eRubricId}', 'F3', 'Fashahah', 30, 3),
        ('${generateUuid()}', '${e2eRubricId}', 'F4', 'Suara', 15, 4);

      INSERT INTO stages (id, tenant_id, branch_id, name, stage_order, qualification_quota, champion_count, status, is_finalized)
      VALUES
        ('${e2eStagePenyisihanId}', '${e2eTenantId}', '${e2eBranchId}', 'Penyisihan', 1, 3, 3, 'Aktif', false),
        ('${e2eStageFinalId}', '${e2eTenantId}', '${e2eBranchId}', 'Final', 2, 3, 3, 'Aktif', false);

      INSERT INTO kafilahs (id, tenant_id, code, name, region, status)
      VALUES ('${e2eKafilahId}', '${e2eTenantId}', 'KAF-E2E', 'Kafilah E2E Juara', 'Bandung', 'Aktif');

      INSERT INTO questions (id, tenant_id, branch_id, stage_id, code, title, surah_name, surah_number, start_ayah, end_ayah, page_number, page_start, page_end, status)
      VALUES
        ('${e2eQ1Id}', '${e2eTenantId}', '${e2eBranchId}', NULL, 'MQ-E2E-01', 'Soal 1', 'Al-Baqarah', 2, 1, 5, 2, 2, 3, 'Aktif'),
        ('${e2eQ2Id}', '${e2eTenantId}', '${e2eBranchId}', NULL, 'MQ-E2E-02', 'Soal 2', 'Al-Baqarah', 2, 6, 10, 2, 2, 3, 'Aktif'),
        ('${e2eQ3Id}', '${e2eTenantId}', '${e2eBranchId}', NULL, 'MQ-E2E-03', 'Soal 3', 'Al-Baqarah', 2, 11, 15, 3, 3, 4, 'Aktif'),
        ('${e2eQ4Id}', '${e2eTenantId}', '${e2eBranchId}', NULL, 'MQ-E2E-04', 'Soal 4', 'Al-Baqarah', 2, 16, 20, 3, 3, 4, 'Aktif');

      -- Kaitkan aturan kompetisi dengan rubrik
      INSERT INTO competition_rule_configs (id, tenant_id, branch_id, rubric_version_id, tie_break_order, quota_per_stage, status)
      VALUES ('${generateUuid()}', '${e2eTenantId}', '${e2eBranchId}', '${e2eRubricId}', ARRAY['total', 'Tajwid', 'Lagu', 'Fashahah'], '{"Penyisihan": 3, "Final": 3}'::jsonb, 'Aktif');

      INSERT INTO judge_assignments (id, tenant_id, judge_profile_id, stage_id, branch_id, judge_field, status)
      VALUES
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge1Id}', '${e2eStagePenyisihanId}', '${e2eBranchId}', 'Tajwid', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge1Id}', '${e2eStagePenyisihanId}', '${e2eBranchId}', 'Fashahah', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge2Id}', '${e2eStagePenyisihanId}', '${e2eBranchId}', 'Lagu', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge2Id}', '${e2eStagePenyisihanId}', '${e2eBranchId}', 'Suara', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge1Id}', '${e2eStageFinalId}', '${e2eBranchId}', 'Tajwid', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge1Id}', '${e2eStageFinalId}', '${e2eBranchId}', 'Fashahah', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge2Id}', '${e2eStageFinalId}', '${e2eBranchId}', 'Lagu', 'Aktif'),
        ('${generateUuid()}', '${e2eTenantId}', '${e2eJudge2Id}', '${e2eStageFinalId}', '${e2eBranchId}', 'Suara', 'Aktif');

      -- 2. Pendaftaran 4 Peserta
      INSERT INTO participants (id, tenant_id, kafilah_id, branch_id, participant_code, name, gender, lottery_number, status, verification_status)
      VALUES
        ('${e2ePart1Id}', '${e2eTenantId}', '${e2eKafilahId}', '${e2eBranchId}', 'E2E-P1', 'Peserta Satu', 'Putra', 'E2E-01', 'Menunggu', 'Diajukan'),
        ('${e2ePart2Id}', '${e2eTenantId}', '${e2eKafilahId}', '${e2eBranchId}', 'E2E-P2', 'Peserta Dua', 'Putra', 'E2E-02', 'Menunggu', 'Diajukan'),
        ('${e2ePart3Id}', '${e2eTenantId}', '${e2eKafilahId}', '${e2eBranchId}', 'E2E-P3', 'Peserta Tiga', 'Putra', 'E2E-03', 'Menunggu', 'Diajukan'),
        ('${e2ePart4Id}', '${e2eTenantId}', '${e2eKafilahId}', '${e2eBranchId}', 'E2E-P4', 'Peserta Empat', 'Putra', 'E2E-04', 'Menunggu', 'Diajukan');
    `);

    // 3. Verifikasi Berkas 4 Peserta
    for (const pid of [e2ePart1Id, e2ePart2Id, e2ePart3Id, e2ePart4Id]) {
      await supabaseDataService.verifyParticipantRpc({
        tenantId: e2eTenantId,
        participantId: pid,
        status: 'Diverifikasi'
      });
    }

    // 4. Undian Babak Penyisihan di Server
    const e2eDrawPenRes = await supabaseDataService.drawLotteryServerRpc({
      tenantId: e2eTenantId,
      stageId: e2eStagePenyisihanId,
      branchId: e2eBranchId,
      drawMode: 'both',
      questionsPerParticipant: 1,
      participantIds: [e2ePart1Id, e2ePart2Id, e2ePart3Id, e2ePart4Id],
      questionPoolIds: [e2eQ1Id, e2eQ2Id, e2eQ3Id, e2eQ4Id]
    });

    // 5. Penilaian Penyisihan oleh 2 Hakim (Skor P1 > P2 > P3 > P4)
    const e2eSpPenRows = await pg.query<{ id: string; participant_id: string }>(`
      SELECT id::text, participant_id::text FROM stage_participations WHERE stage_id = '${e2eStagePenyisihanId}'::uuid;
    `);
    const e2eAmPenRows = await pg.query<{ id: string; stage_participation_id: string }>(`
      SELECT id::text, stage_participation_id::text FROM assigned_maqras
      WHERE stage_participation_id IN (SELECT id FROM stage_participations WHERE stage_id = '${e2eStagePenyisihanId}'::uuid);
    `);

    const spPenMap = new Map(e2eSpPenRows.rows.map((r) => [r.participant_id, r.id]));
    const amPenMap = new Map(e2eAmPenRows.rows.map((r) => [r.stage_participation_id, r.id]));

    const scoreMap: Record<string, { tajwid: number; lagu: number; total: number }> = {
      [e2ePart1Id]: { tajwid: 30, lagu: 25, total: 98 },
      [e2ePart2Id]: { tajwid: 28, lagu: 24, total: 92 },
      [e2ePart3Id]: { tajwid: 26, lagu: 22, total: 86 },
      [e2ePart4Id]: { tajwid: 20, lagu: 20, total: 75 }
    };

    for (const pid of [e2ePart1Id, e2ePart2Id, e2ePart3Id, e2ePart4Id]) {
      const spId = spPenMap.get(pid)!;
      const amId = amPenMap.get(spId)!;
      const sc = scoreMap[pid];

      await pg.exec(`
        INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, field_scores, total_deductions, final_score)
        VALUES
          ('${generateUuid()}', '${e2eTenantId}', '${spId}', '${amId}', '${e2eJudge1Id}', '${e2eRubricId}', 'in_progress', false, '{"Tajwid": ${sc.tajwid}, "Lagu": ${sc.lagu}, "Fashahah": 28, "Suara": 15}'::jsonb, 2, ${sc.total}),
          ('${generateUuid()}', '${e2eTenantId}', '${spId}', '${amId}', '${e2eJudge2Id}', '${e2eRubricId}', 'in_progress', false, '{"Tajwid": ${sc.tajwid}, "Lagu": ${sc.lagu}, "Fashahah": 28, "Suara": 15}'::jsonb, 2, ${sc.total});
        BEGIN;
        SELECT set_config('mtq.rpc_finalize_active', 'true', true);
        UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${spId}'::uuid;
        COMMIT;
      `);
    }

    // 6. Hitung Peringkat & Loloskan 3 Teratas dari Penyisihan ke Final
    const e2eRankPenRes = await supabaseDataService.computeStageRankingsRpc(e2eStagePenyisihanId);
    const e2eAdvPenRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: e2eStagePenyisihanId,
      nextStageId: e2eStageFinalId,
      qualifiedParticipantIds: [e2ePart1Id, e2ePart2Id, e2ePart3Id],
      overrideReasons: {},
      rankingsSnapshot: (e2eRankPenRes.data as any)?.rankings || []
    });

    // 7. Undian Babak Final di Server
    const e2eDrawFinRes = await supabaseDataService.drawLotteryServerRpc({
      tenantId: e2eTenantId,
      stageId: e2eStageFinalId,
      branchId: e2eBranchId,
      drawMode: 'both',
      questionsPerParticipant: 1,
      participantIds: [e2ePart1Id, e2ePart2Id, e2ePart3Id],
      questionPoolIds: [e2eQ1Id, e2eQ2Id, e2eQ3Id]
    });

    // 8. Penilaian Babak Final oleh 2 Hakim (Hasil Final: P2 Juara 1 (99), P1 Juara 2 (95), P3 Juara 3 (88))
    const e2eSpFinRows = await pg.query<{ id: string; participant_id: string }>(`
      SELECT id::text, participant_id::text FROM stage_participations WHERE stage_id = '${e2eStageFinalId}'::uuid;
    `);
    const e2eAmFinRows = await pg.query<{ id: string; stage_participation_id: string }>(`
      SELECT id::text, stage_participation_id::text FROM assigned_maqras
      WHERE stage_participation_id IN (SELECT id FROM stage_participations WHERE stage_id = '${e2eStageFinalId}'::uuid);
    `);

    const spFinMap = new Map(e2eSpFinRows.rows.map((r) => [r.participant_id, r.id]));
    const amFinMap = new Map(e2eAmFinRows.rows.map((r) => [r.stage_participation_id, r.id]));

    const finalScoreMap: Record<string, number> = {
      [e2ePart2Id]: 99.0, // Juara 1
      [e2ePart1Id]: 95.0, // Juara 2
      [e2ePart3Id]: 88.0  // Juara 3
    };
    // Nilai bidang harus sesuai total (server menjumlah nilai bidang): 99 = 30+25+29+15, dst.
    const finalFieldMap: Record<string, string> = {
      [e2ePart2Id]: '{"Tajwid": 30, "Lagu": 25, "Fashahah": 29, "Suara": 15}',
      [e2ePart1Id]: '{"Tajwid": 29, "Lagu": 23, "Fashahah": 28, "Suara": 15}',
      [e2ePart3Id]: '{"Tajwid": 26, "Lagu": 20, "Fashahah": 27, "Suara": 15}'
    };

    for (const pid of [e2ePart1Id, e2ePart2Id, e2ePart3Id]) {
      const spId = spFinMap.get(pid)!;
      const amId = amFinMap.get(spId)!;
      const sc = finalScoreMap[pid];

      await pg.exec(`
        INSERT INTO judge_assessments (id, tenant_id, stage_participation_id, assigned_maqra_id, judge_profile_id, rubric_version_id, status, is_locked, field_scores, total_deductions, final_score)
        VALUES
          ('${generateUuid()}', '${e2eTenantId}', '${spId}', '${amId}', '${e2eJudge1Id}', '${e2eRubricId}', 'in_progress', false, '${finalFieldMap[pid]}'::jsonb, 1, ${sc}),
          ('${generateUuid()}', '${e2eTenantId}', '${spId}', '${amId}', '${e2eJudge2Id}', '${e2eRubricId}', 'in_progress', false, '${finalFieldMap[pid]}'::jsonb, 1, ${sc});
        BEGIN;
        SELECT set_config('mtq.rpc_finalize_active', 'true', true);
        UPDATE judge_assessments SET status = 'finalized', is_locked = true WHERE stage_participation_id = '${spId}'::uuid;
        COMMIT;
      `);
    }

    // 9. Finalisasi Babak Final (p_next_stage_id = NULL) & Penentuan Juara 1, 2, 3
    const e2eRankFinRes = await supabaseDataService.computeStageRankingsRpc(e2eStageFinalId);
    const e2eAdvFinRes = await supabaseDataService.advanceStageQualifiersRpc({
      stageId: e2eStageFinalId,
      nextStageId: null,
      qualifiedParticipantIds: [],
      overrideReasons: {},
      rankingsSnapshot: (e2eRankFinRes.data as any)?.rankings || []
    });

    // 10. Verifikasi Snapshot Hasil Kejuaraan di Server
    const e2eSnapCheck = await pg.query<{ rankings_snapshot: any }>(`
      SELECT rankings_snapshot FROM stage_result_snapshots
      WHERE stage_id = '${e2eStageFinalId}'::uuid;
    `);

    const snapList = Array.isArray(e2eSnapCheck.rows[0]?.rankings_snapshot)
      ? e2eSnapCheck.rows[0]?.rankings_snapshot
      : [];

    const juara1 = snapList.find((r: any) => r.champion_rank === 1);
    const juara2 = snapList.find((r: any) => r.champion_rank === 2);
    const juara3 = snapList.find((r: any) => r.champion_rank === 3);

    assert(
      '76. Fase 5 Integrasi End-to-End: Alur lengkap registrasi -> verifikasi -> undian server -> penilaian -> pelolosan penyisihan -> final -> pengesahan juara (Juara 1, 2, 3) 100% server-authoritative',
      e2eDrawPenRes.success === true &&
        e2eAdvPenRes.success === true &&
        e2eDrawFinRes.success === true &&
        e2eAdvFinRes.success === true &&
        juara1?.participant_id === e2ePart2Id &&
        juara1?.champion_title === 'Juara 1' &&
        juara2?.participant_id === e2ePart1Id &&
        juara2?.champion_title === 'Juara 2' &&
        juara3?.participant_id === e2ePart3Id &&
        juara3?.champion_title === 'Juara 3',
      `penAdv: ${e2eAdvPenRes.success}, finAdv: ${e2eAdvFinRes.success}, J1: ${juara1?.participant_name} (${juara1?.champion_title}), J2: ${juara2?.participant_name} (${juara2?.champion_title}), J3: ${juara3?.participant_name} (${juara3?.champion_title})`
    );
  } finally {
    supabaseDataService.setTestDatabaseClient(null);
    await pg.close();
  }

  return { passed, failed, results };
}


