import React, { useCallback, useEffect, useState } from 'react'
import { Edit3, Eye, Link2, Mail, Phone, Plus, Search, Trash2, Users } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { Modal } from '@/components/ui/Modal'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface SupplierRow {
  id: number
  store_id: number
  name: string
  contact_person: string | null
  phone: string | null
  email: string | null
  address: string | null
  state?: string | null
  pincode?: string | null
  gstin?: string | null
  lead_time_days: number
  is_active: boolean
  product_count: number
  purchase_order_count: number
  total_purchased_amount: number
}

interface SupplierDetails {
  supplier: SupplierRow
  products: Array<{ id: number; sku: string; name: string; current_stock: number; cost_price: number }>
  purchase_history: Array<{ id: number; po_number: string; status: string; total_amount: number; created_at: string }>
}

export function SuppliersPage() {
  const { activeStore } = useAuth()
  const toast = useToast()

  const [suppliers, setSuppliers] = useState<SupplierRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<SupplierRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    name: '',
    contact_person: '',
    phone: '',
    email: '',
    address: '',
    state: '',
    pincode: '',
    gstin: '',
    lead_time_days: '3',
  })

  const [details, setDetails] = useState<SupplierDetails | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SupplierRow | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Product-Supplier Mapping Modal
  const [mapSupplier, setMapSupplier] = useState<SupplierRow | null>(null)
  const [storeProducts, setStoreProducts] = useState<Array<{ id: number; sku: string; name: string; supplier_id: number | null }>>([])
  const [selectedProdIds, setSelectedProdIds] = useState<number[]>([])
  const [savingMap, setSavingMap] = useState(false)

  const fetchSuppliers = useCallback(async () => {
    if (!activeStore) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ store_id: String(activeStore.id) })
      if (search.trim()) params.set('search', search.trim())
      if (statusFilter !== 'all') params.set('status_filter', statusFilter)
      const list = await apiFetch<SupplierRow[]>(`/api/suppliers?${params.toString()}`)
      setSuppliers(list)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load suppliers')
    } finally {
      setLoading(false)
    }
  }, [activeStore, search, statusFilter])

  useEffect(() => {
    fetchSuppliers()
  }, [fetchSuppliers])

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', contact_person: '', phone: '', email: '', address: '', state: '', pincode: '', gstin: '', lead_time_days: '3' })
    setModalOpen(true)
  }

  const openEdit = (s: SupplierRow) => {
    setEditing(s)
    setForm({
      name: s.name,
      contact_person: s.contact_person || '',
      phone: s.phone || '',
      email: s.email || '',
      address: s.address || '',
      state: s.state || '',
      pincode: s.pincode || '',
      gstin: s.gstin || '',
      lead_time_days: String(s.lead_time_days),
    })
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeStore) return
    setSaving(true)
    try {
      const payload = {
        store_id: activeStore.id,
        name: form.name,
        contact_person: form.contact_person || null,
        phone: form.phone || null,
        email: form.email || null,
        address: form.address || null,
        state: form.state || null,
        pincode: form.pincode || null,
        gstin: form.gstin || null,
        lead_time_days: Number(form.lead_time_days),
      }
      if (editing) {
        await apiFetch(`/api/suppliers/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) })
        toast.success('Supplier updated', `${form.name} saved.`)
      } else {
        await apiFetch('/api/suppliers', { method: 'POST', body: JSON.stringify(payload) })
        toast.success('Supplier added', `${form.name} added to ${activeStore.name}.`)
      }
      setModalOpen(false)
      await fetchSuppliers()
    } catch (err: unknown) {
      toast.error('Could not save supplier', err instanceof Error ? err.message : undefined)
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await apiFetch(`/api/suppliers/${deleteTarget.id}`, { method: 'DELETE' })
      toast.success('Supplier deleted', `${deleteTarget.name} removed.`)
      setDeleteTarget(null)
      await fetchSuppliers()
    } catch (err: unknown) {
      toast.error('Cannot delete supplier', err instanceof Error ? err.message : undefined)
    } finally {
      setDeleting(false)
    }
  }

  const openMappingModal = async (s: SupplierRow) => {
    if (!activeStore) return
    setMapSupplier(s)
    try {
      const res = await apiFetch<{ items: Array<{ id: number; sku: string; name: string; supplier_id: number | null }> }>(
        `/api/products?store_id=${activeStore.id}&page_size=200`,
      )
      setStoreProducts(res.items)
      setSelectedProdIds(res.items.filter((p) => p.supplier_id === s.id).map((p) => p.id))
    } catch {
      setStoreProducts([])
    }
  }

  const saveProductMapping = async () => {
    if (!mapSupplier) return
    setSavingMap(true)
    try {
      const res = await apiFetch<{ message: string }>(`/api/suppliers/${mapSupplier.id}/products`, {
        method: 'PUT',
        body: JSON.stringify({ product_ids: selectedProdIds }),
      })
      toast.success('Product mapping updated', res.message)
      setMapSupplier(null)
      await fetchSuppliers()
    } catch (err: unknown) {
      toast.error('Mapping failed', err instanceof Error ? err.message : undefined)
    } finally {
      setSavingMap(false)
    }
  }

  const viewDetails = async (s: SupplierRow) => {
    try {
      const d = await apiFetch<SupplierDetails>(`/api/suppliers/${s.id}/details`)
      setDetails(d)
    } catch (err: unknown) {
      toast.error('Failed to load supplier profile', err instanceof Error ? err.message : undefined)
    }
  }

  if (!activeStore) return <EmptyState title="No active store" description="Select a store to manage suppliers." />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Supplier Directory"
        description={`Manage vendor contacts, replenishment lead times, mapped products, and purchasing history for ${activeStore.name}.`}
        actions={
          <InteractiveButton onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add Supplier
          </InteractiveButton>
        }
      />

      <div className="glass-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search supplier name, contact, or email..."
            className="glass-input pl-9 py-2 text-xs"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="glass-input py-2 text-xs w-40">
          <option value="all">All Suppliers</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={fetchSuppliers} />
      ) : suppliers.length === 0 ? (
        <EmptyState
          title="No suppliers found"
          description="Add your first vendor to map products and create purchase orders."
          icon={<Users className="h-6 w-6" />}
          action={<InteractiveButton onClick={openCreate}>Add Supplier</InteractiveButton>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {suppliers.map((s) => (
            <div key={s.id} className="glass-card-hover p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-display font-bold text-ink">{s.name}</h3>
                    <p className="text-xs text-ink-muted">{s.contact_person || 'No primary contact'}</p>
                  </div>
                  <StatusBadge status={s.is_active ? 'active' : 'inactive'} />
                </div>

                <div className="mt-4 space-y-1.5 text-xs text-ink-secondary">
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 text-ink-muted" />
                    <span className="truncate">{s.email || '—'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5 text-ink-muted" />
                    <span>{s.phone || '—'}</span>
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    Lead time: {s.lead_time_days} day(s)
                    {s.state ? ` · ${s.state}` : ''}
                    {s.pincode ? ` (${s.pincode})` : ''}
                  </div>
                  {s.gstin && (
                    <div className="text-[11px] font-mono text-ink-muted">
                      Sample GSTIN: {s.gstin} (Fictional)
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 mt-4">
                  <div className="p-2.5 glass-subpanel">
                    <div className="text-[10px] text-ink-muted">SKUs</div>
                    <div className="text-sm font-bold tabular-nums text-ink">{s.product_count}</div>
                  </div>
                  <div className="p-2.5 glass-subpanel">
                    <div className="text-[10px] text-ink-muted">POs</div>
                    <div className="text-sm font-bold tabular-nums text-ink">{s.purchase_order_count}</div>
                  </div>
                  <div className="p-2.5 glass-subpanel">
                    <div className="text-[10px] text-ink-muted">Spend</div>
                    <div className="text-xs font-bold tabular-nums text-earthy-accent truncate">
                      {formatCurrency(s.total_purchased_amount, activeStore.currency)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-glass flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <InteractiveButton variant="glass" onClick={() => viewDetails(s)} className="py-1.5 px-2.5 text-xs">
                    <Eye className="h-3.5 w-3.5" />
                    History
                  </InteractiveButton>
                  <InteractiveButton variant="glass" onClick={() => openMappingModal(s)} className="py-1.5 px-2.5 text-xs">
                    <Link2 className="h-3.5 w-3.5 text-warm-gold" />
                    Map SKUs
                  </InteractiveButton>
                </div>
                <div className="flex items-center gap-1.5">
                  <InteractiveButton variant="glass" onClick={() => openEdit(s)} className="py-1.5 px-2.5 text-xs">
                    <Edit3 className="h-3.5 w-3.5" />
                  </InteractiveButton>
                  <InteractiveButton variant="danger" onClick={() => setDeleteTarget(s)} className="py-1.5 px-2.5 text-xs">
                    <Trash2 className="h-3.5 w-3.5" />
                  </InteractiveButton>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Supplier — ${editing.name}` : 'Add Supplier'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Supplier Name</label>
              <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Contact Person</label>
              <input type="text" value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} className="glass-input" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Email</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Phone</label>
              <input type="text" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="glass-input" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Address</label>
              <input type="text" placeholder="Plot 18, Market Yard, Pune" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Lead Time (Days)</label>
              <input type="number" min="1" max="90" required value={form.lead_time_days} onChange={(e) => setForm({ ...form, lead_time_days: e.target.value })} className="glass-input" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">State</label>
              <input type="text" placeholder="Maharashtra" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">PIN Code</label>
              <input type="text" maxLength={10} placeholder="411037" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} className="glass-input font-mono" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Sample GSTIN (Fictional)</label>
              <input type="text" maxLength={20} placeholder="27AABCM2210R1Z2" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className="glass-input font-mono uppercase" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <InteractiveButton type="button" variant="glass" onClick={() => setModalOpen(false)}>Cancel</InteractiveButton>
            <InteractiveButton type="submit" loading={saving}>{editing ? 'Save Changes' : 'Create Supplier'}</InteractiveButton>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(details)}
        onClose={() => setDetails(null)}
        title={details ? `Supplier Details — ${details.supplier.name}` : 'Supplier Details'}
        maxWidth="lg"
      >
        {details && (
          <div className="space-y-5">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                Mapped Products ({details.products.length})
              </h4>
              {details.products.length === 0 ? (
                <p className="text-xs text-ink-muted">No products mapped to this supplier yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {details.products.map((p) => (
                    <div key={p.id} className="p-2.5 glass-subpanel text-xs flex justify-between text-ink">
                      <div>
                        <div className="font-semibold">{p.name}</div>
                        <div className="text-[11px] font-mono text-ink-muted">{p.sku}</div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div>Stock: {p.current_stock}</div>
                        <div className="text-[11px] text-ink-muted">{formatCurrency(p.cost_price)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                Purchase Order History ({details.purchase_history.length})
              </h4>
              {details.purchase_history.length === 0 ? (
                <p className="text-xs text-ink-muted">No purchase orders recorded for this supplier.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {details.purchase_history.map((po) => (
                    <div key={po.id} className="p-3 glass-subpanel flex items-center justify-between text-xs">
                      <div>
                        <div className="font-mono font-bold text-earthy-accent">{po.po_number}</div>
                        <div className="text-[11px] text-ink-muted">{formatDateTime(po.created_at)}</div>
                      </div>
                      <div className="flex items-center gap-3 text-ink">
                        <StatusBadge status={po.status} />
                        <span className="font-mono font-bold tabular-nums">{formatCurrency(po.total_amount)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
      <Modal
        open={Boolean(mapSupplier)}
        onClose={() => setMapSupplier(null)}
        title={mapSupplier ? `Map Products — ${mapSupplier.name}` : 'Map Products'}
        subtitle="Select which catalog SKUs are supplied by this vendor."
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {storeProducts.map((p) => {
              const checked = selectedProdIds.includes(p.id)
              return (
                <label
                  key={p.id}
                  className="flex items-center justify-between p-3 glass-subpanel cursor-pointer hover:border-glass-hover text-xs transition-all"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedProdIds((prev) =>
                          prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                        )
                      }
                      className="h-4 w-4 rounded accent-[var(--accent-primary)]"
                    />
                    <div>
                      <div className="font-semibold text-ink">{p.name}</div>
                      <div className="text-[11px] font-mono text-ink-muted">{p.sku}</div>
                    </div>
                  </div>
                  {p.supplier_id && p.supplier_id !== mapSupplier?.id && (
                    <span className="text-[10px] text-warm-gold">Currently linked to another supplier</span>
                  )}
                </label>
              )
            })}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <InteractiveButton type="button" variant="glass" onClick={() => setMapSupplier(null)}>Cancel</InteractiveButton>
            <InteractiveButton onClick={saveProductMapping} loading={savingMap}>
              Save Mapping ({selectedProdIds.length})
            </InteractiveButton>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Delete Supplier"
        description={`Delete supplier "${deleteTarget?.name || ''}"? Suppliers with existing purchase orders cannot be deleted.`}
      />
    </PageTransition>
  )
}
