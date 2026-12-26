import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { PurchaseOrder, Shop, Supplier, UserRole } from '../../types/domain';
import { formatINR, formatShortDate, uid } from '../../lib/utils';
import {
  Button,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  PageIntro,
  StatusText,
  Surface,
} from '../ui/Primitives';

export function SuppliersView({
  shop,
  role,
  suppliers,
  purchaseOrders,
  onSaveSupplier,
  onToggleSupplierActive,
}: {
  shop: Shop;
  role: UserRole;
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  onSaveSupplier: (supplier: Supplier, isNew: boolean) => void;
  onToggleSupplierActive: (supplierId: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);

  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [locality, setLocality] = useState('');
  const [leadDays, setLeadDays] = useState('3');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    setSelectedId('');
    setModalOpen(false);
    setEditing(null);
    setFormError('');
  }, [shop.id]);

  const canEdit = role !== 'cashier';

  const shopSuppliers = useMemo(
    () => suppliers.filter((s) => s.shopId === shop.id),
    [suppliers, shop.id]
  );
  const activeSupplier =
    shopSuppliers.find((s) => s.id === selectedId) || shopSuppliers[0] || null;

  const linkedPOs = useMemo(
    () =>
      activeSupplier
        ? purchaseOrders
            .filter((po) => po.shopId === shop.id && po.supplierId === activeSupplier.id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [],
    [purchaseOrders, shop.id, activeSupplier]
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setContact('');
    setPhone('');
    setEmail('');
    setLocality('');
    setLeadDays('3');
    setNote('');
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setName(s.name);
    setContact(s.contactPerson);
    setPhone(s.phone);
    setEmail(s.email);
    setLocality(s.locality);
    setLeadDays(String(s.leadTimeDays));
    setNote(s.reliabilityNote);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Supplier name is required.');
      return;
    }
    setFormError('');
    const record: Supplier = editing
      ? {
          ...editing,
          name: name.trim(),
          contactPerson: contact.trim(),
          phone: phone.trim(),
          email: email.trim(),
          locality: locality.trim(),
          leadTimeDays: Math.max(1, Math.floor(Number(leadDays) || 1)),
          reliabilityNote: note.trim(),
        }
      : {
          id: uid('sup'),
          shopId: shop.id,
          name: name.trim(),
          contactPerson: contact.trim(),
          phone: phone.trim(),
          email: email.trim(),
          locality: locality.trim() || shop.locality,
          city: shop.city,
          leadTimeDays: Math.max(1, Math.floor(Number(leadDays) || 1)),
          active: true,
          reliabilityNote: note.trim() || 'Added manually.',
          categories: ['Grains & Staples'],
          skuQuotes: {},
        };
    onSaveSupplier(record, !editing);
    setSelectedId(record.id);
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`${shop.name} · ${shopSuppliers.filter((s) => s.active).length} active / ${shopSuppliers.length} total`}
        title="Suppliers & Purchase History"
        subtitle="Manage supplier CRUD, lead times, and active/inactive status. Deactivated suppliers remain auditable for past POs and are automatically excluded from CAPI recommendations."
        actions={
          canEdit ? (
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="w-3.5 h-3.5" /> Add Supplier
            </Button>
          ) : undefined
        }
      />

      {shopSuppliers.length === 0 ? (
        <Surface>
          <EmptyState
            title="No suppliers configured"
            description="Add a supplier for this shop to create purchase orders and enable CAPI routing."
          />
        </Surface>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Surface className="lg:col-span-5 divide-y divide-slate-100 overflow-hidden">
            {shopSuppliers.map((s) => {
              const selected = activeSupplier?.id === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                    selected ? 'bg-[#eaf3f1]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          selected ? 'text-[#0f5c52]' : 'text-slate-900'
                        }`}
                      >
                        {s.name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {s.locality}, {s.city} · Lead {s.leadTimeDays}d
                      </p>
                    </div>
                    <StatusText tone={s.active ? 'positive' : 'neutral'}>
                      {s.active ? 'Active' : 'Inactive'}
                    </StatusText>
                  </div>
                </button>
              );
            })}
          </Surface>

          {activeSupplier && (
            <div className="lg:col-span-7 space-y-5">
              <Surface className="p-5">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <p className="text-xs text-slate-500">
                      {activeSupplier.locality}, {activeSupplier.city} · Lead time {activeSupplier.leadTimeDays} day(s)
                    </p>
                    <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                      {activeSupplier.name}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      {activeSupplier.contactPerson} · {activeSupplier.phone} · {activeSupplier.email}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => openEdit(activeSupplier)}>
                        Edit
                      </Button>
                      <Button
                        variant={activeSupplier.active ? 'danger' : 'secondary'}
                        size="sm"
                        onClick={() => onToggleSupplierActive(activeSupplier.id)}
                      >
                        {activeSupplier.active ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    </div>
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-3 leading-relaxed">
                  {activeSupplier.reliabilityNote}
                </p>
              </Surface>

              <Surface className="overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Purchase Order History ({linkedPOs.length})
                  </h3>
                </div>
                {linkedPOs.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">
                    No purchase orders placed with this supplier yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-5 py-2">PO Number</th>
                          <th className="text-left font-medium px-3 py-2">Date</th>
                          <th className="text-right font-medium px-3 py-2">Amount</th>
                          <th className="text-right font-medium px-5 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {linkedPOs.map((po) => (
                          <tr key={po.id}>
                            <td className="px-5 py-2.5 font-mono text-xs text-slate-900">
                              {po.poNumber}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-slate-600">
                              {formatShortDate(po.createdAt)}
                            </td>
                            <td className="text-right px-3 py-2.5 font-mono tabular-nums text-slate-900">
                              {formatINR(po.totalAmount)}
                            </td>
                            <td className="text-right px-5 py-2.5">
                              <StatusText
                                tone={
                                  po.status === 'received'
                                    ? 'positive'
                                    : po.status === 'partially_received'
                                      ? 'warning'
                                      : 'brand'
                                }
                              >
                                {po.status.replace('_', ' ')}
                              </StatusText>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Surface>
            </div>
          )}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Supplier' : 'Add Supplier'}
        subtitle={`Shop: ${shop.name}`}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {formError}
            </p>
          )}
          <div>
            <FieldLabel htmlFor="sup-name">Supplier Name</FieldLabel>
            <Input id="sup-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="sup-contact">Contact Person</FieldLabel>
              <Input id="sup-contact" value={contact} onChange={(e) => setContact(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="sup-phone">Phone</FieldLabel>
              <Input id="sup-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="sup-email">Email</FieldLabel>
              <Input id="sup-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="sup-lead">Lead Time (days)</FieldLabel>
              <Input id="sup-lead" type="number" min={1} max={60} value={leadDays} onChange={(e) => setLeadDays(e.target.value)} />
            </div>
          </div>
          <div>
            <FieldLabel htmlFor="sup-loc">Locality</FieldLabel>
            <Input id="sup-loc" value={locality} onChange={(e) => setLocality(e.target.value)} />
          </div>
          <div>
            <FieldLabel htmlFor="sup-note">Reliability Notes</FieldLabel>
            <Input id="sup-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Supplier
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
