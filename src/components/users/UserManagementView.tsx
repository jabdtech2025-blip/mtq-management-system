import React, { useState } from 'react';
import { TableScroll } from '../ui/TableScroll';
import {
  Users,
  UserPlus,
  Search,
  Gavel,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Pencil,
  Power,
  Trash2,
  AlertCircle,
  ArrowRight
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { User, UserRole } from '../../types/mtq';
import { buildJudgeAssignmentLabels } from '../../utils/judgeAssignmentLabels';
import { Badge, ConfirmDialog, Modal, PageHeader } from '../ui';
import { ui } from '../ui/formStyles';

const MAX_ASSIGNMENT_ROWS = 3;

export const UserManagementView: React.FC = () => {
  const {
    users,
    currentUser,
    authenticatedProfile,
    addUser,
    updateUser,
    toggleUserStatus,
    deleteUser,
    retryUserProvisioning,
    requestPasswordReset,
    currentTenant,
    isLiveSupabaseMode,
    rubricVersions,
    judgeAssignments,
    stages,
    setCurrentView
  } = useMtq();

  // Penugasan hakim yang sebenarnya (Master Data & Rubrik > Penugasan Hakim), per hakim
  const assignmentsByJudge = React.useMemo(() => {
    const stageOrder = new Map<string, number>();
    (stages || []).forEach((s) => {
      if (s.id) stageOrder.set(s.id, s.order ?? 999);
    });
    return buildJudgeAssignmentLabels(judgeAssignments || [], currentTenant.id, stageOrder);
  }, [judgeAssignments, stages, currentTenant.id]);

  const openJudgeAssignmentPage = () => {
    try {
      sessionStorage.setItem('mtq_master_tab', 'hakim');
    } catch {
      /* penyimpanan tidak tersedia: tetap buka Master Data */
    }
    setIsModalOpen(false);
    setCurrentView('master_data');
  };

  // Active rubric fields from Master Data
  const activeRubricFields = React.useMemo(() => {
    const fieldNames = new Set<string>();
    rubricVersions
      .filter((rv) => rv.status === 'Aktif')
      .forEach((rv) => {
        rv.fields.forEach((f) => {
          if (f.name) fieldNames.add(f.name);
        });
      });
    if (fieldNames.size === 0) {
      rubricVersions.forEach((rv) => {
        rv.fields.forEach((f) => {
          if (f.name) fieldNames.add(f.name);
        });
      });
    }
    const list = Array.from(fieldNames);
    return list.length > 0
      ? list
      : ['Bidang Tajwid', 'Bidang Fashohah', 'Bidang Suara', 'Bidang Lagu'];
  }, [rubricVersions]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState('Semua Peran');
  const [operationBanner, setOperationBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [deletingUser, setDeletingUser] = useState<User | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);

  // Form State
  const [formName, setFormName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('judge');
  const [formField, setFormField] = useState('');

  // Filter users by current tenant (or platform for superadmin viewing)
  const tenantUsers = users.filter(
    (u) => u.tenantId === currentTenant.id || u.tenantId === 'platform'
  );

  const filteredUsers = tenantUsers.filter((u) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      u.name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      (u.email && u.email.toLowerCase().includes(q)) ||
      (u.judgeField && u.judgeField.toLowerCase().includes(q)) ||
      (assignmentsByJudge.get(u.id) || []).some(
        (a) =>
          a.field.toLowerCase().includes(q) ||
          a.branch.toLowerCase().includes(q) ||
          a.stage.toLowerCase().includes(q)
      );
    const matchesRole =
      selectedRoleFilter === 'Semua Peran' ||
      (selectedRoleFilter === 'Admin' && u.role === 'admin') ||
      (selectedRoleFilter === 'Hakim' && u.role === 'judge') ||
      (selectedRoleFilter === 'Superadmin' && u.role === 'superadmin');

    return matchesSearch && matchesRole;
  });

  const handleOpenAdd = () => {
    setEditingUser(null);
    setFormName('');
    setFormUsername('');
    setFormEmail('');
    setFormPassword('');
    setFormRole('judge');
    setFormField(activeRubricFields[0] || 'Bidang Tajwid');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (u: User) => {
    setEditingUser(u);
    setFormName(u.name);
    setFormUsername(u.username);
    setFormEmail(u.email || '');
    setFormPassword('');
    setFormRole(u.role);
    setFormField(u.judgeField || activeRubricFields[0] || '');
    setIsModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName || !formUsername) return;
    if (!editingUser && formPassword && formPassword.length < 8) {
      setOperationBanner({
        type: 'warning',
        message: 'Kata sandi awal wajib minimal 8 karakter.'
      });
      return;
    }
    setIsSubmitting(true);
    setOperationBanner(null);

    try {
      if (editingUser) {
        const res = await updateUser(editingUser.id, {
          name: formName,
          username: formUsername,
          email: formEmail,
          role: formRole,
          judgeField: formRole === 'judge' ? formField : undefined
        });
        setOperationBanner({
          type: res.success ? 'success' : 'warning',
          message: res.message
        });
      } else {
        const res = await addUser({
          tenantId: currentTenant.id,
          name: formName,
          username: formUsername,
          email: formEmail,
          role: formRole,
          status: 'Aktif',
          judgeCategory: formRole === 'judge' ? 'Dewan Hakim' : undefined,
          judgeField: formRole === 'judge' ? formField : undefined,
          initialPassword: formPassword.trim() || undefined
        });
        setOperationBanner({
          type: res.success ? 'success' : 'warning',
          message: res.message
        });
      }
      setIsModalOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryProvisioning = async (userId: string) => {
    setOperationBanner(null);
    const res = await retryUserProvisioning(userId);
    setOperationBanner({
      type: res.success ? 'success' : 'error',
      message: res.message
    });
  };

  const handleSendPasswordReset = async (email?: string) => {
    if (!email) return;
    setOperationBanner(null);
    const res = await requestPasswordReset(email);
    setOperationBanner({
      type: res.success ? 'success' : 'error',
      message: res.message
    });
  };


  const userProvStatus = (u: (typeof filteredUsers)[number]) =>
    u.provisioningStatus || (u.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif');
  const renderUserRole = (u: (typeof filteredUsers)[number]) => (<>
                        <Badge
                          variant={
                            u.role === 'superadmin'
                              ? 'neutral'
                              : u.role === 'admin'
                              ? 'success'
                              : 'info'
                          }
                        >
                          {u.role === 'superadmin'
                            ? 'Superadmin'
                            : u.role === 'admin'
                            ? 'Admin MTQ'
                            : u.judgeCategory || 'Dewan Hakim'}
                        </Badge>
                      </>);
  const renderUserAssignments = (u: (typeof filteredUsers)[number]) => (<>
                        {u.role === 'judge' ? (
                          (() => {
                            const labels = assignmentsByJudge.get(u.id) || [];
                            if (labels.length === 0) {
                              return (
                                <div>
                                  <Badge variant="warning">Belum ditugaskan</Badge>
                                  {u.judgeField && (
                                    <p className="text-xs text-slate-500 mt-1">Bidang akun: {u.judgeField}</p>
                                  )}
                                </div>
                              );
                            }
                            const shown = labels.slice(0, MAX_ASSIGNMENT_ROWS);
                            const hidden = labels.slice(MAX_ASSIGNMENT_ROWS);
                            return (
                              <div className="space-y-1.5">
                                {shown.map((a) => (
                                  <div key={a.key}>
                                    <p className="font-medium text-slate-800">{a.field}</p>
                                    <p className="text-xs text-slate-500">
                                      {a.branch} ({a.stage})
                                    </p>
                                  </div>
                                ))}
                                {hidden.length > 0 && (
                                  <p
                                    className="text-xs font-semibold text-emerald-800"
                                    title={hidden.map((a) => `${a.field} · ${a.branch} (${a.stage})`).join('\n')}
                                  >
                                    +{hidden.length} penugasan lainnya
                                  </p>
                                )}
                              </div>
                            );
                          })()
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </>);
  const renderUserStatus = (u: (typeof filteredUsers)[number], provStatus: string) => (<>
                        <div className="space-y-1">
                          <Badge
                            variant={
                              provStatus === 'Aktif'
                                ? 'success'
                                : provStatus === 'Menunggu Verifikasi' || provStatus === 'Mengundang...'
                                ? 'warning'
                                : provStatus === 'Gagal / Perlu Tindakan Admin'
                                ? 'danger'
                                : 'neutral'
                            }
                            icon={provStatus === 'Aktif' ? <CheckCircle2 /> : <XCircle />}
                          >
                            {provStatus}
                          </Badge>
                          {u.provisioningMessage && (
                            <p className="text-xs text-slate-500 max-w-xs leading-snug">
                              {u.provisioningMessage}
                            </p>
                          )}
                        </div>
                      </>);
  const renderUserActions = (u: (typeof filteredUsers)[number], provStatus: string) => (<>
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {provStatus === 'Gagal / Perlu Tindakan Admin' && (
                            <button
                              type="button"
                              onClick={() => handleRetryProvisioning(u.id)}
                              className="px-2 py-1 text-xs font-bold bg-amber-100 text-amber-900 hover:bg-amber-200 rounded-md cursor-pointer transition-colors"
                              title="Coba buat ulang akun login"
                            >
                              Coba Ulang
                            </button>
                          )}
                          {u.email && isLiveSupabaseMode && (
                            <button
                              type="button"
                              onClick={() => handleSendPasswordReset(u.email)}
                              className={ui.btnSmall}
                              title="Kirim Email Reset Kata Sandi"
                            >
                              Reset Sandi
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(u)}
                            className={ui.iconBtn}
                            title="Edit Profil" aria-label="Edit Profil">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await toggleUserStatus(u.id);
                              setOperationBanner({
                                type: res.success ? 'success' : 'error',
                                message: res.message
                              });
                            }}
                            disabled={
                              u.id === currentUser.id ||
                              Boolean(authenticatedProfile && u.id === authenticatedProfile.authUserId)
                            }
                            className={ui.iconBtn}
                            title={
                              u.id === currentUser.id ||
                              Boolean(authenticatedProfile && u.id === authenticatedProfile.authUserId)
                                ? 'Tidak dapat menonaktifkan akun yang sedang Anda gunakan sendiri'
                                : u.status !== 'Nonaktif'
                                ? 'Nonaktifkan Akun'
                                : 'Aktifkan Akun'
                            } aria-label={
                              u.id === currentUser.id ||
                              Boolean(authenticatedProfile && u.id === authenticatedProfile.authUserId)
                                ? 'Tidak dapat menonaktifkan akun yang sedang Anda gunakan sendiri'
                                : u.status !== 'Nonaktif'
                                ? 'Nonaktifkan Akun'
                                : 'Aktifkan Akun'
                            }>
                            <Power className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingUser(u)}
                            disabled={
                              u.id === currentUser.id ||
                              Boolean(authenticatedProfile && u.id === authenticatedProfile.authUserId)
                            }
                            className={ui.iconBtnDanger}
                            title={
                              u.id === currentUser.id ||
                              Boolean(authenticatedProfile && u.id === authenticatedProfile.authUserId)
                                ? 'Tidak dapat menghapus akun yang sedang Anda gunakan sendiri'
                                : 'Hapus Akun'
                            } aria-label={
                              u.id === currentUser.id ||
                              Boolean(authenticatedProfile && u.id === authenticatedProfile.authUserId)
                                ? 'Tidak dapat menghapus akun yang sedang Anda gunakan sendiri'
                                : 'Hapus Akun'
                            }>
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </>);

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Pengguna & Hakim"
        description={`${tenantUsers.length} akun · ${currentTenant.name}`}
        actions={
          <button
            type="button"
            onClick={handleOpenAdd}
            className={ui.btnPrimary}
          >
            <UserPlus className="w-4 h-4" />
            <span>Tambah Pengguna</span>
          </button>
        }
      />

      {operationBanner && (
        <div
          className={`rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-[13px] border ${
            operationBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : operationBanner.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{operationBanner.message}</span>
          <button
            type="button"
            onClick={() => setOperationBanner(null)}
            className="text-slate-500 hover:text-slate-800 font-bold px-2 py-0.5 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-[2] min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Cari nama, username, email, atau bidang"
            placeholder="Cari nama, username, email, atau bidang"
            className={`${ui.input} pl-9 pr-4`}
          />
        </div>

        <select aria-label="Filter peran"
          value={selectedRoleFilter}
          onChange={(e) => setSelectedRoleFilter(e.target.value)}
          className={`${ui.control} flex-1 sm:max-w-xs min-w-[180px] cursor-pointer`}
        >
          <option value="Semua Peran">Semua Peran</option>
          <option value="Admin">Admin MTQ</option>
          <option value="Hakim">Dewan Hakim</option>
        </select>

        {(searchQuery.trim() || selectedRoleFilter !== 'Semua Peran') && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedRoleFilter('Semua Peran');
            }}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 h-10 cursor-pointer transition-colors"
          >
            Reset
          </button>
        )}
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        {/* Ponsel: kartu per akun */}
        <div className="md:hidden divide-y divide-slate-100" data-testid="users-mobile-cards">
          {filteredUsers.length === 0 ? (
            <p className="p-8 text-center text-slate-500 text-[13px]">Tidak ada akun yang sesuai.</p>
          ) : (
            filteredUsers.map((u, idx) => {
              const provStatus = userProvStatus(u);
              return (
                <div key={`m-${u.id}-${idx}`} className="p-4 space-y-3 text-[13px]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900">{u.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5 break-all">{[u.username, u.email].filter(Boolean).join(' · ')}</p>
                      {u.mimbarLocation && <p className="text-xs text-slate-500">{u.mimbarLocation}</p>}
                    </div>
                    <div className="shrink-0">{renderUserRole(u)}</div>
                  </div>
                  {u.role === 'judge' && <div>{renderUserAssignments(u)}</div>}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>{renderUserStatus(u, provStatus)}</div>
                    <div className="[&_button]:min-h-10 [&_button]:min-w-10">{renderUserActions(u, provStatus)}</div>
                  </div>
                </div>
              );
            })
          )}
        </div>
        <TableScroll className="hidden md:block">
          <table className="w-full text-left border-collapse min-w-[780px] text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5">Nama</th>
                <th className="px-4 py-2.5">Username</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Peran</th>
                <th className="px-4 py-2.5">Penugasan</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                <th className="relative px-5 py-2.5"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Tidak ada akun yang sesuai.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u, idx) => {
                  const provStatus =
                    u.provisioningStatus || (u.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif');
                  return (
                    <tr key={`${u.id}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">{u.name}</p>
                        {u.mimbarLocation && (
                          <p className="text-xs text-slate-500 mt-0.5">{u.mimbarLocation}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <p>{u.username}</p>
                        {u.email && <p className="text-xs text-slate-500">{u.email}</p>}
                      </td>
                      <td className="px-4 py-3">{renderUserRole(u)}</td>
                      <td className="px-4 py-3">{renderUserAssignments(u)}</td>
                      <td className="px-4 py-3">{renderUserStatus(u, provStatus)}</td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">{renderUserActions(u, provStatus)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TableScroll>
      </div>

      {/* Add / Edit User Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingUser ? 'Edit Pengguna / Hakim' : 'Tambah Pengguna Baru'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="submit"
              form="user-management-form"
              className={ui.btnPrimary}
            >
              {editingUser ? 'Simpan Perubahan' : 'Tambah Pengguna'}
            </button>
          </>
        }
      >
        <form id="user-management-form" onSubmit={handleSaveUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Nama Lengkap & Gelar</label>
              <input
                type="text"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                required
                placeholder="KH. Ahmad Dahlan, M.Ag"
                className={ui.input}
              />
            </div>
            <div>
              <label className={ui.label}>Peran Akun</label>
              <select aria-label="Peran akun"
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as UserRole)}
                className={ui.input}
              >
                <option value="judge">Dewan Hakim</option>
                <option value="admin">Admin MTQ</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Username</label>
              <input
                type="text"
                value={formUsername}
                onChange={(e) => setFormUsername(e.target.value)}
                required
                placeholder="hakim_dahlan"
                className={`${ui.input} tabular-nums`}
              />
            </div>
            <div>
              <label className={ui.label}>
                Email {!editingUser && formPassword ? '(Wajib)' : '(Opsional)'}
              </label>
              <input
                type="email"
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                required={!editingUser && Boolean(formPassword)}
                placeholder="hakim@mtq.id"
                className={`${ui.input} tabular-nums`}
              />
            </div>
          </div>

          {!editingUser && (
            <div>
              <label className={ui.label}>
                Kata Sandi Awal (Minimal 8 Karakter)
              </label>
              <input
                type="password"
                minLength={8}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                placeholder="Isi kata sandi untuk langsung membuat akun login"
                className={ui.input}
              />
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Jika diisi, sistem akan langsung membuat akun login dengan kata sandi ini tanpa mengeluarkan sesi aktif Anda.
              </p>
            </div>
          )}

          {formRole === 'judge' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
              <p className="font-bold text-xs uppercase tracking-wider text-emerald-800">
                Bidang & Penugasan Hakim
              </p>
              <div>
                <label className={ui.label}>Bidang Penilaian Utama</label>
                <select aria-label="Bidang penilaian utama"
                  value={formField}
                  onChange={(e) => setFormField(e.target.value)}
                  className={ui.input}
                >
                  {activeRubricFields.map((fieldName) => (
                    <option key={fieldName} value={fieldName}>
                      {fieldName}
                    </option>
                  ))}
                  {formField && !activeRubricFields.includes(formField) && (
                    <option value={formField}>{formField}</option>
                  )}
                </select>
              </div>

              {editingUser && (assignmentsByJudge.get(editingUser.id) || []).length > 0 && (
                <div>
                  <p className="font-bold text-slate-600 mb-1">Penugasan saat ini</p>
                  <ul className="space-y-0.5 text-slate-700">
                    {(assignmentsByJudge.get(editingUser.id) || []).map((a) => (
                      <li key={a.key}>
                        <span className="font-semibold">{a.field}</span>
                        <span className="text-slate-500">
                          {' '}· {a.branch} ({a.stage})
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-start gap-2 rounded-lg bg-white border border-slate-200 p-2.5 text-slate-600 leading-relaxed">
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-700" />
                <div className="space-y-1.5">
                  <p>
                    {editingUser
                      ? 'Cabang, babak, dan bidang yang dinilai hakim diatur di menu Penugasan Hakim, bukan di formulir ini.'
                      : 'Setelah akun dibuat, tugaskan hakim pada cabang, babak, dan bidang di menu Penugasan Hakim.'}
                  </p>
                  <button
                    type="button"
                    onClick={openJudgeAssignmentPage}
                    className="inline-flex items-center gap-1 font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
                  >
                    <span>Buka Master Data &amp; Rubrik › Penugasan Hakim</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deletingUser)}
        onClose={() => !isDeletingUser && setDeletingUser(null)}
        onConfirm={async () => {
          if (!deletingUser) return;
          setIsDeletingUser(true);
          try {
            const res = await deleteUser(deletingUser.id);
            setOperationBanner({
              type: res.success ? 'success' : 'error',
              message: res.message
            });
            setDeletingUser(null);
          } finally {
            setIsDeletingUser(false);
          }
        }}
        title="Hapus Akun Pengguna?"
        description={
          deletingUser ? (
            <>
              Akun <strong>{deletingUser.name}</strong>{' '}
              <span className="text-xs text-slate-500">({deletingUser.username})</span> akan dihapus
              dari penyelenggara ini. Tindakan ini tidak dapat dibatalkan.
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus Akun"
        variant="danger"
        isLoading={isDeletingUser}
      />
    </div>
  );
};
