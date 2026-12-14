import React, { useState } from 'react';
import {
  UserCheck,
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  Pencil,
  Power,
  Trash2,
  Building,
  AlertCircle,
  ArrowRight,
  ArrowRightLeft
} from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { User, UserRole } from '../../types/mtq';
import { Badge, Modal, PageHeader } from '../ui';
import { ui } from '../ui/formStyles';

export const SuperadminUsersView: React.FC = () => {
  const {
    users,
    addUser,
    updateUser,
    moveUserToTenant,
    toggleUserStatus,
    deleteUser,
    retryUserProvisioning,
    requestPasswordReset,
    tenants,
    isLiveSupabaseMode,
    currentUser
  } = useMtq();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState('Semua Peran');
  const [selectedTenantFilter, setSelectedTenantFilter] = useState('Semua Tenant');
  const [operationBanner, setOperationBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [deleteModalUser, setDeleteModalUser] = useState<User | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Tenant reassignment confirmation modal
  const [reassignModalUser, setReassignModalUser] = useState<User | null>(null);
  const [targetTenantId, setTargetTenantId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [reassignError, setReassignError] = useState('');
  const [isReassigning, setIsReassigning] = useState(false);

  // Form states
  const [formName, setFormName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('admin');
  const [formTenantId, setFormTenantId] = useState('tenant-jabar');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.username.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.email && u.email.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesRole =
      selectedRoleFilter === 'Semua Peran' ||
      (selectedRoleFilter === 'Superadmin' && u.role === 'superadmin') ||
      (selectedRoleFilter === 'Admin' && u.role === 'admin') ||
      (selectedRoleFilter === 'Hakim' && u.role === 'judge');

    const matchesTenant =
      selectedTenantFilter === 'Semua Tenant' ||
      (selectedTenantFilter === 'Platform' && u.tenantId === 'platform') ||
      (selectedTenantFilter === 'unassigned' && u.tenantId === 'unassigned') ||
      u.tenantId === selectedTenantFilter;

    return matchesSearch && matchesRole && matchesTenant;
  });

  const getTenantName = (tId: string) => {
    if (tId === 'platform') return 'Platform Superadmin';
    if (tId === 'unassigned') return 'Belum Ditugaskan';
    const t = tenants.find((item) => item.id === tId);
    return t ? t.name : tId;
  };

  const handleOpenAdd = () => {
    setEditingUser(null);
    setFormName('');
    setFormUsername('');
    setFormEmail('');
    setFormPassword('');
    setFormRole('admin');
    setFormTenantId(tenants[0]?.id || 'tenant-jabar');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (u: User) => {
    setEditingUser(u);
    setFormName(u.name);
    setFormUsername(u.username);
    setFormEmail(u.email || '');
    setFormPassword('');
    setFormRole(u.role);
    setFormTenantId(u.tenantId === 'unassigned' ? tenants[0]?.id || 'tenant-jabar' : u.tenantId);
    setIsModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName || !formUsername) return;
    if (!editingUser && formPassword && formPassword.length < 8) {
      setOperationBanner({
        type: 'warning',
        message: 'Kata sandi awal untuk akun baru wajib minimal 8 karakter.'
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
          tenantId: formRole === 'superadmin' ? 'platform' : formTenantId
        });
        setOperationBanner({
          type: res.success ? 'success' : 'warning',
          message: res.message
        });
      } else {
        const res = await addUser({
          name: formName,
          username: formUsername,
          email: formEmail,
          role: formRole,
          tenantId: formRole === 'superadmin' ? 'platform' : formTenantId,
          status: 'Aktif',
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

  const handleOpenReassign = (u: User) => {
    setReassignModalUser(u);
    const otherTenant = tenants.find((t) => t.id !== u.tenantId);
    setTargetTenantId(otherTenant ? otherTenant.id : tenants[0]?.id || '');
    setReassignReason('');
    setReassignError('');
  };

  const handleConfirmReassign = async () => {
    if (!reassignModalUser || !targetTenantId || isReassigning) return;
    if (targetTenantId === reassignModalUser.tenantId) {
      setReassignError('Pilih penyelenggara tujuan yang berbeda dari penyelenggara saat ini.');
      return;
    }
    setIsReassigning(true);
    setReassignError('');
    try {
      const res = await moveUserToTenant(reassignModalUser.id, targetTenantId, reassignReason.trim() || undefined);
      if (!res.success) {
        // Modal tetap terbuka supaya alasan penolakan terbaca
        setReassignError(res.message);
        return;
      }
      setOperationBanner({ type: 'success', message: res.message });
      setReassignModalUser(null);
    } finally {
      setIsReassigning(false);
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

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Akun"
        description="Kelola semua akun dan penugasannya ke penyelenggara."
        actions={
          <button
            type="button"
            onClick={handleOpenAdd}
            className={ui.btnPrimary}
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Akun Baru</span>
          </button>
        }
      />

      {operationBanner && (
        <div
          className={`rounded-lg p-3.5 flex items-center justify-between gap-3 text-xs border ${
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
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Cari nama, username, atau email"
            placeholder="Cari nama, username, atau email..."
            className={`${ui.input} pl-9 pr-4`}
          />
        </div>

        <select
          value={selectedRoleFilter}
          onChange={(e) => setSelectedRoleFilter(e.target.value)}
          className={`${ui.control} flex-1 min-w-[160px] cursor-pointer`}
        >
          <option value="Semua Peran">Semua Peran</option>
          <option value="Superadmin">Superadmin</option>
          <option value="Admin">Admin MTQ</option>
          <option value="Hakim">Dewan Hakim</option>
        </select>

        <select
          value={selectedTenantFilter}
          onChange={(e) => setSelectedTenantFilter(e.target.value)}
          className={`${ui.control} flex-1 min-w-[200px] cursor-pointer`}
        >
          <option value="Semua Tenant">Semua Penyelenggara</option>
          <option value="Platform">Platform Inti</option>
          <option value="unassigned">Belum Ditugaskan ke Penyelenggara</option>
          {tenants.map((t, idx) => (
            <option key={`${t.id}-${idx}`} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        {(searchQuery.trim() ||
          selectedRoleFilter !== 'Semua Peran' ||
          selectedTenantFilter !== 'Semua Tenant') && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedRoleFilter('Semua Peran');
              setSelectedTenantFilter('Semua Tenant');
            }}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 h-10 cursor-pointer transition-colors"
          >
            Reset
          </button>
        )}
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px] text-[13px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase text-[11px] tracking-[0.05em]">
              <tr>
                <th className="px-5 py-2.5">Nama</th>
                <th className="px-4 py-2.5">Username</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Peran</th>
                <th className="px-4 py-2.5">Penyelenggara</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                <th className="px-5 py-2.5 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    Belum ada akun pengguna yang sesuai dengan filter saat ini. Gunakan tombol <strong>Tambah Akun Baru</strong> untuk mengundang akun. Pendaftaran mandiri dari halaman login dinonaktifkan.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u, idx) => {
                  const provStatus =
                    u.provisioningStatus || (u.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif');
                  return (
                    <tr key={`${u.id}-${u.tenantId || ''}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-bold text-slate-900">{u.name}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{u.judgeCategory || ''}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <p>{u.username}</p>
                        <p className="text-xs text-slate-400">{u.email || '-'}</p>
                      </td>
                      <td className="px-4 py-3">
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
                            : 'Dewan Hakim'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <p
                          className={`font-semibold ${
                            u.tenantId === 'unassigned' ? 'text-amber-700 italic' : 'text-slate-800'
                          }`}
                        >
                          {getTenantName(u.tenantId)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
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
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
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
                          {u.role !== 'superadmin' && (
                            <button
                              type="button"
                              onClick={() => handleOpenReassign(u)}
                              className={ui.iconBtn}
                              title={u.tenantId === 'unassigned' ? 'Tetapkan MTQ' : 'Pindah MTQ'}
                              aria-label={u.tenantId === 'unassigned' ? 'Tetapkan MTQ' : 'Pindah MTQ'}
                            >
                              <ArrowRightLeft className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(u)}
                            className={ui.iconBtn}
                            title="Edit Akun"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={u.id === currentUser.id}
                            onClick={async () => {
                              const res = await toggleUserStatus(u.id);
                              setOperationBanner({
                                type: res.success ? 'success' : 'error',
                                message: res.message
                              });
                            }}
                            className={`p-1.5 rounded-md transition-colors ${
                              u.id === currentUser.id
                                ? 'text-slate-300 cursor-not-allowed'
                                : u.status === 'Nonaktif'
                                ? 'text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 cursor-pointer'
                                : 'text-amber-600 hover:text-amber-800 hover:bg-amber-50 cursor-pointer'
                            }`}
                            title={
                              u.id === currentUser.id
                                ? 'Akun Sedang Digunakan'
                                : u.status === 'Nonaktif'
                                ? 'Aktifkan Akun'
                                : 'Nonaktifkan Akun'
                            }
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          {u.id !== currentUser.id && u.role !== 'superadmin' && (
                            <button
                              type="button"
                              onClick={() => setDeleteModalUser(u)}
                              className={ui.iconBtnDanger}
                              title="Hapus Akun Pengguna"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reassign Tenant Confirmation Modal */}
      {reassignModalUser && (
        <Modal
          isOpen={Boolean(reassignModalUser)}
          onClose={() => setReassignModalUser(null)}
          isBusy={isReassigning}
          title={
            reassignModalUser.tenantId === 'unassigned'
              ? 'Tetapkan Penyelenggara'
              : 'Pindah Penyelenggara'
          }
          size="sm"
          footer={
            <>
              <button
                type="button"
                onClick={() => setReassignModalUser(null)}
                disabled={isReassigning}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmReassign}
                disabled={isReassigning || !targetTenantId}
                className={ui.btnPrimary}
              >
                {isReassigning
                  ? 'Memproses...'
                  : reassignModalUser.tenantId === 'unassigned'
                  ? 'Simpan Penugasan MTQ'
                  : 'Pindahkan Pengguna'}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              {reassignModalUser.tenantId === 'unassigned' ? (
                <>
                  Anda akan menetapkan hak akses akun <strong>{reassignModalUser.name}</strong> ke penyelenggara MTQ
                  tujuan.
                </>
              ) : (
                <>
                  Akun <strong>{reassignModalUser.name}</strong> akan dipindahkan. Aksesnya di penyelenggara saat ini
                  dinonaktifkan dan penugasan hakimnya di sana dilepas. Riwayat dan nilai lama tetap tersimpan.
                  Pemindahan ditolak bila hakim masih punya lembar penilaian yang belum selesai.
                </>
              )}
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Status Saat Ini:</span>
                <span className="font-semibold text-slate-800 text-right">
                  {getTenantName(reassignModalUser.tenantId)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-emerald-800">
                <span className="font-bold shrink-0">Tujuan:</span>
                <select
                  value={targetTenantId}
                  onChange={(e) => setTargetTenantId(e.target.value)}
                  className={`${ui.control} max-w-[65%]`}
                >
                  {tenants
                    .filter((t) => t.id !== reassignModalUser.tenantId)
                    .map((t, idx) => (
                      <option key={`${t.id}-${idx}`} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {reassignModalUser.tenantId !== 'unassigned' && (
              <div className="space-y-1">
                <label htmlFor="reassign-reason" className="text-xs font-bold text-slate-700">
                  Alasan pemindahan (dicatat di audit log, opsional)
                </label>
                <input
                  id="reassign-reason"
                  type="text"
                  value={reassignReason}
                  maxLength={300}
                  onChange={(e) => setReassignReason(e.target.value)}
                  placeholder="Mis. rotasi dewan hakim antar-provinsi"
                  className={ui.input}
                />
              </div>
            )}

            {reassignError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {reassignError}
              </p>
            )}
          </div>
        </Modal>
      )}

      {/* Add / Edit User Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        isBusy={isSubmitting}
        title={editingUser ? 'Edit Akun Pengguna' : 'Tambah Akun Global'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              disabled={isSubmitting}
              className={ui.btnSecondary}
            >
              Batal
            </button>
            <button
              type="submit"
              form="superadmin-user-form"
              disabled={isSubmitting}
              className={ui.btnPrimary}
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Akun'}
            </button>
          </>
        }
      >
        <form id="superadmin-user-form" onSubmit={handleSaveUser} className="space-y-4">
          <div>
            <label className={ui.label}>Nama Lengkap</label>
            <input
              type="text"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              required
              className={ui.input}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Username</label>
              <input
                type="text"
                value={formUsername}
                onChange={(e) => setFormUsername(e.target.value)}
                required
                className={`${ui.input} tabular-nums`}
              />
            </div>
            <div>
              <label className={ui.label}>
                Email {!editingUser && formPassword ? '(Wajib)' : ''}
              </label>
              <input
                type="email"
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                required={!editingUser && Boolean(formPassword)}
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
                Jika diisi, sistem akan langsung membuat akun login dengan kata sandi ini tanpa mengeluarkan sesi Superadmin Anda.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={ui.label}>Peran</label>
              <select
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as UserRole)}
                className={ui.input}
              >
                <option value="admin">Admin MTQ</option>
                <option value="judge">Dewan Hakim</option>
                <option value="superadmin">Superadmin Platform</option>
              </select>
            </div>

            {formRole !== 'superadmin' && (
              <div>
                <label className={ui.label}>Penyelenggara</label>
                <select
                  value={formTenantId}
                  onChange={(e) => setFormTenantId(e.target.value)}
                  className={ui.input}
                >
                  {tenants.map((t, idx) => (
                    <option key={`${t.id}-${idx}`} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </form>
      </Modal>

      {/* Delete User Confirmation Modal */}
      {deleteModalUser && (
        <Modal
          isOpen={Boolean(deleteModalUser)}
          onClose={() => setDeleteModalUser(null)}
          isBusy={isDeleting}
          title="Hapus Akun Pengguna?"
          subtitle="Akun dan aksesnya ke penyelenggara akan dihapus."
          icon={
            <div className="w-10 h-10 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
          }
          size="sm"
          footer={
            <>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteModalUser(null)}
                className={ui.btnSecondary}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={async () => {
                  setIsDeleting(true);
                  const res = await deleteUser(deleteModalUser.id);
                  setIsDeleting(false);
                  setDeleteModalUser(null);
                  setOperationBanner({
                    type: res.success ? 'success' : 'error',
                    message: res.message
                  });
                }}
                className={ui.btnDanger}
              >
                <Trash2 className="w-4 h-4" />
                <span>{isDeleting ? 'Menghapus...' : 'Ya, Hapus Akun'}</span>
              </button>
            </>
          }
        >
          <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200 leading-relaxed">
            Apakah Anda yakin ingin menghapus akun <strong>{deleteModalUser.name}</strong> ({deleteModalUser.email || deleteModalUser.username})? Tindakan ini akan menghapus akun dari platform.
          </p>
        </Modal>
      )}
    </div>
  );
};
