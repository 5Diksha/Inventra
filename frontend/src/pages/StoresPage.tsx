import React, { useState } from 'react'
import { motion } from 'framer-motion'
import { CheckCircle2, Edit3, Eye, MapPin, Phone, Plus, Store as StoreIcon, Trash2 } from 'lucide-react'
import { Store, useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatCurrency } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition, staggerContainer, staggerItem } from '@/components/ui/MotionPrimitives'
import { Modal } from '@/components/ui/Modal'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { StatusBadge } from '@/components/ui/StatusBadge'

interface StoreSummary {
  store: Store
  metrics: {
    total_cost_valuation: number
    low_stock_count: number
    out_of_stock_count: number
    sales_count: number
    sales_revenue: number
    purchase_order_count: number
    pending_po_count: number
  }
}

export function StoresPage() {
  const { stores, activeStore, switchActiveStore, refreshStores } = useAuth()
  const toast = useToast()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Store | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Store | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [summaryDetail, setSummaryDetail] = useState<StoreSummary | null>(null)
  const [form, setForm] = useState({
    name: '',
    code: '',
    city: '',
    state: '',
    pincode: '',
    gstin: '',
    address: '',
    phone: '',
    currency: 'INR',
    allow_negative_stock: false,
  })

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', code: '', city: '', state: '', pincode: '', gstin: '', address: '', phone: '', currency: 'INR', allow_negative_stock: false })
    setModalOpen(true)
  }

  const openEdit = (st: Store) => {
    setEditing(st)
    setForm({
      name: st.name,
      code: st.code,
      city: st.city || '',
      state: st.state || '',
      pincode: st.pincode || '',
      gstin: st.gstin || '',
      address: st.address || '',
      phone: st.phone || '',
      currency: st.currency || 'INR',
      allow_negative_stock: st.allow_negative_stock,
    })
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (editing) {
        await apiFetch(`/api/stores/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        })
        toast.success('Store updated', `${form.name} details saved.`)
      } else {
        await apiFetch('/api/stores', {
          method: 'POST',
          body: JSON.stringify(form),
        })
        toast.success('Store created', `${form.name} is now available in your store switcher.`)
      }
      setModalOpen(false)
      await refreshStores()
    } catch (err: unknown) {
      toast.error('Operation failed', err instanceof Error ? err.message : undefined)
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await apiFetch(`/api/stores/${deleteTarget.id}`, { method: 'DELETE' })
      toast.success('Store deleted', `${deleteTarget.name} removed.`)
      setDeleteTarget(null)
      await refreshStores()
    } catch (err: unknown) {
      toast.error('Cannot delete store', err instanceof Error ? err.message : undefined)
    } finally {
      setDeleting(false)
    }
  }

  const openDetails = async (st: Store) => {
    try {
      const s = await apiFetch<StoreSummary>(`/api/stores/${st.id}/summary`)
      setSummaryDetail(s)
    } catch (err: unknown) {
      toast.error('Could not load store summary', err instanceof Error ? err.message : undefined)
    }
  }

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Multi-Store Management"
        description="Create, configure, and switch between isolated retail locations. Changing the active store dynamically updates all operational data."
        actions={
          <InteractiveButton onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add Store
          </InteractiveButton>
        }
      />

      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="show"
        className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5"
      >
        {stores.map((st) => {
          const isCurrent = activeStore?.id === st.id
          return (
            <motion.div
              key={st.id}
              variants={staggerItem}
              className={`glass-card-hover p-6 flex flex-col justify-between ${
                isCurrent ? 'ring-2 ring-[var(--accent-primary)]/60' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="h-11 w-11 rounded-2xl flex items-center justify-center text-[#FFFBF5] shadow-md"
                      style={{ backgroundImage: 'linear-gradient(135deg, var(--btn-primary-from), var(--btn-primary-to))' }}
                    >
                      <StoreIcon className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-display font-bold text-ink">{st.name}</h3>
                      <span className="text-xs font-mono text-earthy-accent">{st.code} · {st.currency}</span>
                    </div>
                  </div>
                  {isCurrent && <StatusBadge status="active" label="Active" />}
                </div>

                <div className="mt-4 space-y-1.5 text-xs text-ink-secondary">
                  <div className="flex items-start gap-2">
                    <MapPin className="h-3.5 w-3.5 text-ink-muted shrink-0 mt-0.5" />
                    <span>
                      {[st.address, st.city, st.state, st.pincode].filter(Boolean).join(', ') || 'No address added'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5 text-ink-muted" />
                    <span>{st.phone || 'No phone recorded'}</span>
                  </div>
                  {st.gstin && (
                    <div className="text-[11px] font-mono text-ink-muted">
                      Sample GSTIN: {st.gstin} (Fictional)
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 mt-5">
                  <div className="p-3 glass-subpanel">
                    <div className="text-[11px] text-ink-muted">Catalog SKUs</div>
                    <div className="text-lg font-display font-bold tabular-nums text-ink">{st.product_count}</div>
                  </div>
                  <div className="p-3 glass-subpanel">
                    <div className="text-[11px] text-ink-muted">Units On Hand</div>
                    <div className="text-lg font-display font-bold tabular-nums text-ink">{st.total_stock_units}</div>
                  </div>
                </div>

                <div className="mt-3 text-[11px] text-ink-muted">
                  Overselling Rule:{' '}
                  <span className="font-semibold text-ink-secondary">
                    {st.allow_negative_stock ? 'Negative stock allowed' : 'Strict stock check enforced'}
                  </span>
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-glass flex flex-wrap items-center justify-between gap-2">
                {isCurrent ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-earthy-sage">
                    <CheckCircle2 className="h-4 w-4" />
                    Current Active Store
                  </span>
                ) : (
                  <InteractiveButton
                    variant="primary"
                    onClick={async () => {
                      await switchActiveStore(st.id)
                      toast.success('Switched store', `Active context set to ${st.name}.`)
                    }}
                    className="py-1.5 px-3 text-xs"
                  >
                    Switch Active
                  </InteractiveButton>
                )}

                <div className="flex items-center gap-1.5">
                  <InteractiveButton variant="glass" onClick={() => openDetails(st)} className="py-1.5 px-2.5 text-xs">
                    <Eye className="h-3.5 w-3.5" />
                    Details
                  </InteractiveButton>
                  <InteractiveButton variant="glass" onClick={() => openEdit(st)} className="py-1.5 px-2.5 text-xs">
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </InteractiveButton>
                  <InteractiveButton variant="danger" onClick={() => setDeleteTarget(st)} className="py-1.5 px-2.5 text-xs">
                    <Trash2 className="h-3.5 w-3.5" />
                  </InteractiveButton>
                </div>
              </div>
            </motion.div>
          )
        })}
      </motion.div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Store — ${editing.name}` : 'Create New Store'}
        subtitle="Stores isolate inventory, suppliers, purchase orders, and sales transactions."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Store Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Sharma General Stores"
                className="glass-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Store Code</label>
              <input
                type="text"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="STR-SGS-03"
                className="glass-input uppercase"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">City</label>
              <input type="text" placeholder="Pune" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">State</label>
              <input type="text" placeholder="Maharashtra" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">PIN Code</label>
              <input type="text" maxLength={10} placeholder="411030" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} className="glass-input font-mono" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Phone (+91)</label>
              <input type="text" placeholder="+91 98220 51204" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Sample GSTIN (Fictional Demo Tax ID)</label>
              <input type="text" maxLength={20} placeholder="27AABCS1429B1Z5" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className="glass-input font-mono uppercase" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Shop / Street Address</label>
            <input type="text" placeholder="412 Sadashiv Peth, Near Tilak Road" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="glass-input" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-xs font-semibold mb-1">Currency (INR Standard)</label>
              <input
                type="text"
                readOnly
                value="INR (₹)"
                className="glass-input uppercase opacity-80 cursor-not-allowed"
              />
            </div>
            <label className="flex items-center gap-2.5 text-xs font-medium pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allow_negative_stock}
                onChange={(e) => setForm({ ...form, allow_negative_stock: e.target.checked })}
                className="h-4 w-4 rounded border-glass accent-[var(--accent-primary)]"
              />
              Allow negative stock on sales
            </label>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <InteractiveButton type="button" variant="glass" onClick={() => setModalOpen(false)}>
              Cancel
            </InteractiveButton>
            <InteractiveButton type="submit" loading={saving}>
              {editing ? 'Save Changes' : 'Create Store'}
            </InteractiveButton>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(summaryDetail)}
        onClose={() => setSummaryDetail(null)}
        title={summaryDetail ? `Store Details — ${summaryDetail.store.name}` : 'Store Details'}
        subtitle={summaryDetail ? `${summaryDetail.store.code} · Currency: ${summaryDetail.store.currency}` : ''}
        maxWidth="lg"
      >
        {summaryDetail && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 glass-subpanel">
                <div className="text-ink-muted">Inventory Valuation</div>
                <div className="font-mono font-bold tabular-nums text-base text-ink mt-0.5">{formatCurrency(summaryDetail.metrics.total_cost_valuation, summaryDetail.store.currency)}</div>
              </div>
              <div className="p-3 glass-subpanel">
                <div className="text-ink-muted">Sales Revenue</div>
                <div className="font-mono font-bold tabular-nums text-base mt-0.5 text-earthy-sage">{formatCurrency(summaryDetail.metrics.sales_revenue, summaryDetail.store.currency)}</div>
              </div>
              <div className="p-3 glass-subpanel">
                <div className="text-ink-muted">Low / Out-of-Stock</div>
                <div className="font-mono font-bold tabular-nums text-base mt-0.5 text-warm-gold">{summaryDetail.metrics.low_stock_count} / {summaryDetail.metrics.out_of_stock_count}</div>
              </div>
              <div className="p-3 glass-subpanel">
                <div className="text-ink-muted">Purchase Orders</div>
                <div className="font-mono font-bold tabular-nums text-base text-ink mt-0.5">{summaryDetail.metrics.purchase_order_count} ({summaryDetail.metrics.pending_po_count} open)</div>
              </div>
            </div>
            <div className="p-4 glass-subpanel text-xs space-y-1.5">
              <div><strong>Address:</strong> {[summaryDetail.store.address, summaryDetail.store.city, summaryDetail.store.state, summaryDetail.store.pincode].filter(Boolean).join(', ') || 'Not specified'}</div>
              <div><strong>Phone:</strong> {summaryDetail.store.phone || 'Not specified'}</div>
              <div><strong>Sample GSTIN (Fictional):</strong> <span className="font-mono">{summaryDetail.store.gstin || 'Not registered (Composition/Demo)'}</span></div>
              <div><strong>Overselling Policy:</strong> {summaryDetail.store.allow_negative_stock ? 'Negative stock allowed' : 'Strict available-stock enforcement'}</div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Delete Store"
        description={`Delete store "${deleteTarget?.name || ''}" (${deleteTarget?.code || ''})? Only empty stores with no sales or purchase history can be deleted.`}
      />
    </PageTransition>
  )
}
