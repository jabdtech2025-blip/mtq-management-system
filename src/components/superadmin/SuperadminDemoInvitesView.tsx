import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Link2, Plus } from 'lucide-react';
import { useMtq } from '../../context/MtqContext';
import { DemoInviteRow, supabaseDataService } from '../../services/supabaseDataService';
import { Badge, Button, Card, ConfirmDialog, Input, Modal, PageHeader, Table, ui } from '../ui';
import type { TableColumn } from '../ui/Table';

/**
 * Superadmin → Tautan Demo.
 * Mode Demo tidak lagi ditawarkan di halaman masuk. Superadmin membuat tautan undangan untuk calon
 * pelanggan tertentu; tautan berlaku sampai tanggal tertentu dan bisa dicabut kapan saja.
 */

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // tanpa huruf/angka yang mirip (I, L, O, 0, 1)
const DEFAULT_DAYS = 7;

export function generateDemoCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(8);
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

export const demoInviteUrl = (code: string) => `${window.location.origin}/demo/${code}`;

type InviteState = 'Aktif' | 'Kedaluwarsa' | 'Dicabut';
const inviteState = (row: DemoInviteRow): InviteState =>
  row.revoked_at ? 'Dicabut' : new Date(row.expires_at).getTime() <= Date.now() ? 'Kedaluwarsa' : 'Aktif';

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });

export const SuperadminDemoInvitesView: React.FC = () => {
  const { addNotification } = useMtq();
  const [rows, setRows] = useState<DemoInviteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [days, setDays] = useState(String(DEFAULT_DAYS));
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [revoking, setRevoking] = useState<DemoInviteRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await supabaseDataService.fetchDemoInvites();
    if (res.success) {
      setRows(res.data || []);
      setLoadError(null);
    } else {
      setLoadError(res.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async (code: string) => {
    const url = demoInviteUrl(code);
    try {
      await navigator.clipboard.writeText(url);
      addNotification({ title: 'Tautan disalin', message: url, type: 'success', module: 'Tautan Demo' });
    } catch {
      addNotification({ title: 'Salin manual', message: url, type: 'info', module: 'Tautan Demo' });
    }
  };

  const create = async () => {
    const name = recipient.trim();
    const n = Number(days);
    if (!name) {
      setFormError('Isi nama penerima, misalnya nama panitia atau lembaga.');
      return;
    }
    if (!Number.isInteger(n) || n < 1 || n > 90) {
      setFormError('Masa berlaku 1–90 hari.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const expires = new Date(Date.now() + n * 24 * 60 * 60 * 1000);
    let res = await supabaseDataService.createDemoInvite({ code: generateDemoCode(), recipient: name, expiresAt: expires.toISOString() });
    // Kode kembar sangat jarang; coba sekali lagi dengan kode baru
    if (!res.success && /duplicate|unique/i.test(res.message)) {
      res = await supabaseDataService.createDemoInvite({ code: generateDemoCode(), recipient: name, expiresAt: expires.toISOString() });
    }
    setSaving(false);
    if (!res.success || !res.data) {
      setFormError(res.message);
      return;
    }
    setRows((prev) => [res.data as DemoInviteRow, ...prev]);
    setCreating(false);
    setRecipient('');
    setDays(String(DEFAULT_DAYS));
    void copy(res.data.code);
  };

  const revoke = async () => {
    if (!revoking) return;
    const target = revoking;
    const res = await supabaseDataService.revokeDemoInvite(target.id);
    setRevoking(null);
    if (res.success) {
      setRows((prev) => prev.map((r) => (r.id === target.id ? { ...r, revoked_at: new Date().toISOString() } : r)));
      addNotification({ title: 'Tautan dicabut', message: `Tautan untuk ${target.recipient} tidak bisa dipakai lagi.`, type: 'success', module: 'Tautan Demo' });
    } else {
      addNotification({ title: 'Gagal mencabut tautan', message: res.message, type: 'error', module: 'Tautan Demo' });
    }
  };

  const columns: TableColumn<DemoInviteRow>[] = [
    { key: 'recipient', header: 'Untuk', render: (r) => <span className="font-semibold text-slate-900">{r.recipient}</span> },
    {
      key: 'code',
      header: 'Tautan',
      render: (r) => <span className="font-mono text-xs text-emerald-800">{`${window.location.host}/demo/${r.code}`}</span>
    },
    { key: 'expires', header: 'Berlaku sampai', render: (r) => formatDate(r.expires_at) },
    { key: 'opened', header: 'Dibuka', numeric: true, render: (r) => `${r.open_count} kali` },
    {
      key: 'status',
      header: 'Status',
      render: (r) => {
        const st = inviteState(r);
        return <Badge variant={st === 'Aktif' ? 'success' : 'neutral'}>{st}</Badge>;
      }
    },
    {
      key: 'actions',
      header: <span className="sr-only">Aksi</span>,
      align: 'right',
      mobileLabel: 'Aksi',
      render: (r) =>
        inviteState(r) === 'Aktif' ? (
          <div className="flex justify-end gap-2">
            <button type="button" className={ui.btnSmall} onClick={() => void copy(r.code)}>
              <Copy className="h-3.5 w-3.5" /> Salin
            </button>
            <button type="button" className={ui.btnSmallDanger} onClick={() => setRevoking(r)}>
              Cabut
            </button>
          </div>
        ) : null
    }
  ];

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-6" data-testid="superadmin-demo-invites">
      <PageHeader
        title="Tautan Demo"
        description="Buat tautan undangan Mode Demo untuk calon pelanggan."
        actions={
          <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)} disabled={!!loadError}>
            Buat Tautan
          </Button>
        }
      />

      <Card noPadding className="overflow-hidden">
        {loading ? (
          <p className="m-0 p-6 text-sm text-slate-500" role="status">
            Memuat tautan…
          </p>
        ) : loadError ? (
          <p className="m-0 p-6 text-sm text-slate-600">{loadError}</p>
        ) : (
          <Table
            columns={columns}
            data={rows}
            rowKey={(r) => r.id}
            emptyState={<p className="m-0 p-6 text-sm text-slate-500">Belum ada tautan. Tekan Buat Tautan untuk mengundang calon pelanggan.</p>}
          />
        )}
      </Card>
      <p className="m-0 text-xs text-slate-500">
        Masa berlaku bawaan {DEFAULT_DAYS} hari. Tautan yang dicabut atau kedaluwarsa tidak bisa dipakai lagi.
      </p>

      <Modal
        isOpen={creating}
        onClose={() => !saving && setCreating(false)}
        title="Buat Tautan Demo"
        size="sm"
        icon={<Link2 className="h-5 w-5" />}
        isBusy={saving}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)} disabled={saving}>
              Batal
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void create()} data-testid="demo-invite-create">
              Buat & Salin Tautan
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Untuk"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="mis. Panitia Musabaqah Al-Hikmah"
            maxLength={120}
            autoFocus
          />
          <Input
            label="Berlaku (hari)"
            type="number"
            min={1}
            max={90}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            helperText="Setelah tanggal itu, tautan tidak bisa dibuka lagi."
          />
          {formError && <p className="m-0 text-sm font-semibold text-rose-700">{formError}</p>}
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={!!revoking}
        onClose={() => setRevoking(null)}
        onConfirm={() => void revoke()}
        title="Cabut tautan demo?"
        description={revoking ? `Tautan untuk ${revoking.recipient} tidak bisa dipakai lagi.` : ''}
        confirmLabel="Cabut"
        variant="danger"
      />
    </div>
  );
};
