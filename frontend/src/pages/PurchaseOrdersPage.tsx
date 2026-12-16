import React, { useCallback, useEffect, useState } from 'react'
import { Ban, CheckCircle2, Edit3, Eye, PackageCheck, Plus, Search, Send, Trash2, Truck, XCircle } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { Modal } from '@/components/ui/Modal'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface POItem {
  id: number
  product_id: number
  product_name: string
  sku: string
  quantity_ordered: number
  quantity_received: number
  unit_cost: number
  line_total: number
}

interface PurchaseOrderRow {
  id: number
  store_id: number
  supplier_id: number | null
  supplier_name: string | null
  po_number: string
  status: string
  total_amount: number
  notes: string | null
  expected_date: string | null
  created_at: string
  items: POItem[]
}

interface ProductOpt {
  id: number
  sku: string
  name: string
  cost_price: number
}

interface SupplierOpt {
  id: number
  name: string
}

export function PurchaseOrdersPage() {
  const { activeStore } = useAuth()
  const toast = useToast()

  const [orders, setOrders] = useState<PurchaseOrderRow[]>([])
  const [products, setProducts] = useState<ProductOpt[]>([])
  const [suppliers, setSuppliers] = useState<SupplierOpt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [statusFilter, setStatusFilter] = useState('all')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [search, setSearch] = useState('')

  // Create / Edit Modal
  const [createOpen, setCreateOpen] = useState(false)
  const [editingPO, setEditingPO] = useState<PurchaseOrderRow | null>(null)
  const [supplierId, setSupplierId] = useState('')
  const [initialStatus, setInitialStatus] = useState<'Draft' | 'Pending'>('Pending')
  const [expectedDate, setExpectedDate] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Array<{ product_id: string; quantity_ordered: string; unit_cost: string }>>([])
  const [creating, setCreating] = useState(false)

  // Detail & Receive Modal
  const [activePO, setActivePO] = useState<PurchaseOrderRow | null>(null)
  const [receiveOpen, setReceiveOpen] = useState(false)
  const [receiveMap, setReceiveMap] = useState<Record<number, string>>({})
  const [acting, setActing] = useState(false)

  const loadAll = useCallback(async () => {
    if (!activeStore) return
    setLoading(true)
    setError(null)
    try {
      const p = new URLSearchParams({ store_id: String(activeStore.id) })
      if (statusFilter !== 'all') p.set('status_filter', statusFilter)
      if (supplierFilter) p.set('supplier_id', supplierFilter)
      if (dateFrom) p.set('date_from', dateFrom)
      if (dateTo) p.set('date_to', dateTo)
      if (search.trim()) p.set('search', search.trim())

      const [poList, prodRes, supList] = await Promise.all([
        apiFetch<PurchaseOrderRow[]>(`/api/purchase-orders?${p.toString()}`),
        apiFetch<{ items: ProductOpt[] }>(`/api/products?store_id=${activeStore.id}&page_size=200`),
        apiFetch<SupplierOpt[]>(`/api/suppliers?store_id=${activeStore.id}`),
      ])
      setOrders(poList)
      setProducts(prodRes.items)
      setSuppliers(supList)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load purchase orders')
    } finally {
      setLoading(false)
    }
  }, [activeStore, statusFilter, supplierFilter, dateFrom, dateTo, search])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const openCreateModal = () => {
    const firstProd = products[0]
    setEditingPO(null)
    setSupplierId(suppliers[0]?.id ? String(suppliers[0].id) : '')
    setInitialStatus('Pending')
    setExpectedDate('')
    setNotes('')
    setLines(
      firstProd
        ? [{ product_id: String(firstProd.id), quantity_ordered: '25', unit_cost: String(firstProd.cost_price) }]
        : [],
    )
    setCreateOpen(true)
  }

  const openEditPO = (po: PurchaseOrderRow) => {
    setEditingPO(po)
    setSupplierId(po.supplier_id ? String(po.supplier_id) : (suppliers[0]?.id ? String(suppliers[0].id) : ''))
    setInitialStatus(po.status === 'Draft' ? 'Draft' : 'Pending')
    setExpectedDate(po.expected_date ? po.expected_date.slice(0, 10) : '')
    setNotes(po.notes || '')
    setLines(
      po.items.map((it) => ({
        product_id: String(it.product_id),
        quantity_ordered: String(it.quantity_ordered),
        unit_cost: String(it.unit_cost),
      })),
    )
    setCreateOpen(true)
  }

  const addLine = () => {
    const usedIds = new Set(lines.map((l) => l.product_id))
    const nextProd = products.find((p) => !usedIds.has(String(p.id))) || products[0]
    if (!nextProd) return
    setLines((prev) => [
      ...prev,
      { product_id: String(nextProd.id), quantity_ordered: '10', unit_cost: String(nextProd.cost_price) },
    ])
  }

  const updateLine = (idx: number, key: 'product_id' | 'quantity_ordered' | 'unit_cost', val: string) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l
        if (key === 'product_id') {
          const prod = products.find((p) => String(p.id) === val)
          return { ...l, product_id: val, unit_cost: prod ? String(prod.cost_price) : l.unit_cost }
        }
        return { ...l, [key]: val }
      }),
    )
  }

  const createTotal = lines.reduce(
    (acc, l) => acc + Number(l.quantity_ordered || 0) * Number(l.unit_cost || 0),
    0,
  )

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeStore || !supplierId || lines.length === 0) return
    setCreating(true)
    try {
      const payloadItems = lines.map((l) => ({
        product_id: Number(l.product_id),
        quantity_ordered: Number(l.quantity_ordered),
        unit_cost: Number(l.unit_cost),
      }))
      if (editingPO) {
        await apiFetch(`/api/purchase-orders/${editingPO.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            supplier_id: Number(supplierId),
            notes: notes || null,
            expected_date: expectedDate ? new Date(expectedDate).toISOString() : null,
            items: payloadItems,
          }),
        })
        toast.success('Purchase Order Updated', `${editingPO.po_number} saved.`)
      } else {
        await apiFetch('/api/purchase-orders', {
          method: 'POST',
          body: JSON.stringify({
            store_id: activeStore.id,
            supplier_id: Number(supplierId),
            status: initialStatus,
            expected_date: expectedDate ? new Date(expectedDate).toISOString() : undefined,
            notes: notes || undefined,
            items: payloadItems,
          }),
        })
        toast.success('Purchase Order Created', `Saved as ${initialStatus}.`)
      }
      setCreateOpen(false)
      await loadAll()
    } catch (err: unknown) {
      toast.error('Failed to save PO', err instanceof Error ? err.message : undefined)
    } finally {
      setCreating(false)
    }
  }

  const runAction = async (poId: number, action: 'submit' | 'approve' | 'reject' | 'cancel') => {
    setActing(true)
    try {
      const updated = await apiFetch<PurchaseOrderRow>(`/api/purchase-orders/${poId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      toast.success(`PO ${updated.po_number} updated`, `Status is now ${updated.status}.`)
      setActivePO(updated)
      await loadAll()
    } catch (err: unknown) {
      toast.error('Workflow action rejected', err instanceof Error ? err.message : undefined)
    } finally {
      setActing(false)
    }
  }

  const openReceiveModal = (po: PurchaseOrderRow) => {
    setActivePO(po)
    const defaults: Record<number, string> = {}
    for (const it of po.items) {
      const rem = it.quantity_ordered - it.quantity_received
      if (rem > 0) defaults[it.id] = String(rem)
    }
    setReceiveMap(defaults)
    setReceiveOpen(true)
  }

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activePO) return
    const itemsToReceive = Object.entries(receiveMap)
      .map(([id, qty]) => ({ item_id: Number(id), receive_quantity: Number(qty) }))
      .filter((x) => x.receive_quantity > 0)
    if (itemsToReceive.length === 0) {
      toast.warning('Enter receive quantity', 'Specify at least 1 unit to receive.')
      return
    }
    setActing(true)
    try {
      const updated = await apiFetch<PurchaseOrderRow>(`/api/purchase-orders/${activePO.id}/receive`, {
        method: 'POST',
        body: JSON.stringify({ items: itemsToReceive }),
      })
      toast.success('Inventory updated!', `${updated.po_number} is now ${updated.status}. Stock added without duplication.`)
      setReceiveOpen(false)
      setActivePO(updated)
      await loadAll()
    } catch (err: unknown) {
      toast.error('Receiving failed', err instanceof Error ? err.message : undefined)
    } finally {
      setActing(false)
    }
  }

  if (!activeStore) return <EmptyState title="No active store" description="Select a store to manage purchase orders." />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Purchase Order Workflow"
        description={`Create multi-item purchase orders, approve/reject orders, and receive partial or full shipments into ${activeStore.name} inventory without duplicate additions.`}
        actions={
          <InteractiveButton onClick={openCreateModal} disabled={suppliers.length === 0 || products.length === 0}>
            <Plus className="h-4 w-4" />
            New Purchase Order
          </InteractiveButton>
        }
      />

      <div className="glass-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by PO number..."
            className="glass-input pl-9 py-2 text-xs"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="glass-input py-2 text-xs">
          <option value="all">All Statuses</option>
          <option value="Draft">Draft</option>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved</option>
          <option value="Partially received">Partially received</option>
          <option value="Received">Received</option>
          <option value="Rejected">Rejected</option>
          <option value="Cancelled">Cancelled</option>
        </select>
        <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} className="glass-input py-2 text-xs">
          <option value="">All Suppliers</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} title="Date from" className="glass-input py-2 text-xs" />
        <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} title="Date to" className="glass-input py-2 text-xs" />
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No purchase orders found"
          description="Create a new purchase order to restock inventory from your suppliers."
          icon={<Truck className="h-6 w-6" />}
          action={<InteractiveButton onClick={openCreateModal}>Create Purchase Order</InteractiveButton>}
        />
      ) : (
        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="glass-table">
              <thead>
                <tr>
                  <th>PO Number</th>
                  <th>Supplier</th>
                  <th>Items / Qty</th>
                  <th>Total Amount</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th className="text-right">Workflow Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((po) => {
                  const ordQty = po.items.reduce((s, i) => s + i.quantity_ordered, 0)
                  const recQty = po.items.reduce((s, i) => s + i.quantity_received, 0)
                  return (
                    <tr key={po.id}>
                      <td className="font-mono font-bold text-earthy-accent">{po.po_number}</td>
                      <td className="font-medium text-ink">{po.supplier_name || 'N/A'}</td>
                      <td className="font-mono tabular-nums text-ink-secondary">
                        {po.items.length} line(s) · {recQty}/{ordQty} rec
                      </td>
                      <td className="font-mono tabular-nums font-semibold text-ink">{formatCurrency(po.total_amount, activeStore.currency)}</td>
                      <td>
                        <StatusBadge status={po.status} />
                      </td>
                      <td className="text-ink-muted">{formatDateTime(po.created_at)}</td>
                      <td className="text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <InteractiveButton variant="glass" onClick={() => setActivePO(po)} className="py-1 px-2.5 text-[11px]">
                            <Eye className="h-3.5 w-3.5" />
                            Details
                          </InteractiveButton>
                          {po.status === 'Draft' && (
                            <InteractiveButton variant="glass" disabled={acting} onClick={() => runAction(po.id, 'submit')} className="py-1 px-2.5 text-[11px]">
                              <Send className="h-3.5 w-3.5 text-earthy-accent" />
                              Submit
                            </InteractiveButton>
                          )}
                          {(po.status === 'Draft' || po.status === 'Pending') && (
                            <>
                              <InteractiveButton variant="glass" disabled={acting} onClick={() => openEditPO(po)} className="py-1 px-2.5 text-[11px]" title="Edit PO">
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit
                              </InteractiveButton>
                              <InteractiveButton variant="primary" disabled={acting} onClick={() => runAction(po.id, 'approve')} className="py-1 px-2.5 text-[11px]">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Approve
                              </InteractiveButton>
                              <InteractiveButton variant="danger" disabled={acting} onClick={() => runAction(po.id, 'reject')} className="py-1 px-2.5 text-[11px]">
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </InteractiveButton>
                              <InteractiveButton variant="danger" disabled={acting} onClick={() => runAction(po.id, 'cancel')} className="py-1 px-2.5 text-[11px]">
                                <Ban className="h-3.5 w-3.5" />
                              </InteractiveButton>
                            </>
                          )}
                          {(po.status === 'Approved' || po.status === 'Partially received') && (
                            <InteractiveButton variant="primary" disabled={acting} onClick={() => openReceiveModal(po)} className="py-1 px-2.5 text-[11px]">
                              <PackageCheck className="h-3.5 w-3.5" />
                              Receive
                            </InteractiveButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit PO Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={editingPO ? `Edit Purchase Order — ${editingPO.po_number}` : 'Create Purchase Order'}
        maxWidth="xl"
      >
        <form onSubmit={handleCreatePO} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Supplier</label>
              <select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="glass-input">
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            {!editingPO && (
              <div>
                <label className="block text-xs font-semibold mb-1">Initial Status</label>
                <select value={initialStatus} onChange={(e) => setInitialStatus(e.target.value as 'Draft' | 'Pending')} className="glass-input">
                  <option value="Pending">Pending Approval</option>
                  <option value="Draft">Save as Draft</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold mb-1">Expected Delivery Date</label>
              <input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className="glass-input" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-ink-muted">Order Line Items</label>
              <InteractiveButton type="button" variant="glass" onClick={addLine} className="py-1 px-2.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add Product Line
              </InteractiveButton>
            </div>

            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center p-2.5 glass-subpanel">
                <div className="col-span-6">
                  <select
                    value={line.product_id}
                    onChange={(e) => updateLine(idx, 'product_id', e.target.value)}
                    className="glass-input py-1.5 text-xs"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sku})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    min="1"
                    required
                    value={line.quantity_ordered}
                    onChange={(e) => updateLine(idx, 'quantity_ordered', e.target.value)}
                    placeholder="Qty"
                    className="glass-input py-1.5 text-xs"
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={line.unit_cost}
                    onChange={(e) => updateLine(idx, 'unit_cost', e.target.value)}
                    placeholder="Unit cost"
                    className="glass-input py-1.5 text-xs"
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-terracotta hover:bg-[#B85D3B]/15 rounded-lg"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">Notes</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery window or reference notes..." className="glass-input" />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-glass">
            <div className="text-sm font-bold text-ink">
              Order Total: <span className="font-mono text-earthy-accent">{formatCurrency(createTotal, activeStore.currency)}</span>
            </div>
            <div className="flex gap-2">
              <InteractiveButton type="button" variant="glass" onClick={() => setCreateOpen(false)}>Cancel</InteractiveButton>
              <InteractiveButton type="submit" loading={creating}>{editingPO ? 'Save Purchase Order' : 'Create Purchase Order'}</InteractiveButton>
            </div>
          </div>
        </form>
      </Modal>

      {/* PO Detail Modal */}
      <Modal
        open={Boolean(activePO) && !receiveOpen}
        onClose={() => setActivePO(null)}
        title={activePO ? `Purchase Order ${activePO.po_number}` : 'Purchase Order'}
        subtitle={activePO ? `Supplier: ${activePO.supplier_name || 'N/A'} · Created ${formatDateTime(activePO.created_at)}` : ''}
        maxWidth="lg"
      >
        {activePO && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <StatusBadge status={activePO.status} />
                {activePO.expected_date && (
                  <span className="text-[11px] text-ink-muted">Expected: {formatDate(activePO.expected_date)}</span>
                )}
              </div>
              <div className="font-mono text-base font-bold text-ink">
                Total: {formatCurrency(activePO.total_amount, activeStore.currency)}
              </div>
            </div>

            {activePO.notes && (
              <p className="text-xs text-ink-secondary p-3 glass-subpanel">
                {activePO.notes}
              </p>
            )}

            <div className="overflow-x-auto">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Ordered</th>
                    <th>Received</th>
                    <th>Unit Cost</th>
                    <th className="text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {activePO.items.map((it) => (
                    <tr key={it.id}>
                      <td>
                        <div className="font-semibold text-ink">{it.product_name}</div>
                        <div className="text-[11px] font-mono text-ink-muted">{it.sku}</div>
                      </td>
                      <td className="font-mono tabular-nums">{it.quantity_ordered}</td>
                      <td className="font-mono tabular-nums font-semibold text-earthy-sage">{it.quantity_received}</td>
                      <td className="font-mono tabular-nums">{formatCurrency(it.unit_cost, activeStore.currency)}</td>
                      <td className="font-mono tabular-nums text-right">{formatCurrency(it.line_total, activeStore.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-glass">
              {(activePO.status === 'Draft' || activePO.status === 'Pending') && (
                <>
                  <InteractiveButton variant="danger" disabled={acting} onClick={() => runAction(activePO.id, 'cancel')}>
                    <Ban className="h-3.5 w-3.5" />
                    Cancel PO
                  </InteractiveButton>
                  <InteractiveButton variant="danger" disabled={acting} onClick={() => runAction(activePO.id, 'reject')}>
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </InteractiveButton>
                  <InteractiveButton variant="primary" disabled={acting} onClick={() => runAction(activePO.id, 'approve')}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve PO
                  </InteractiveButton>
                </>
              )}
              {(activePO.status === 'Approved' || activePO.status === 'Partially received') && (
                <InteractiveButton variant="primary" onClick={() => openReceiveModal(activePO)}>
                  <PackageCheck className="h-3.5 w-3.5" />
                  Receive Inventory
                </InteractiveButton>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Receive Shipment Modal */}
      <Modal
        open={receiveOpen && Boolean(activePO)}
        onClose={() => setReceiveOpen(false)}
        title={`Receive Stock — ${activePO?.po_number || ''}`}
        subtitle="Enter received quantities per line item. Already-received quantities are excluded automatically."
        maxWidth="lg"
      >
        {activePO && (
          <form onSubmit={handleReceive} className="space-y-4">
            <div className="space-y-2.5">
              {activePO.items.map((it) => {
                const rem = it.quantity_ordered - it.quantity_received
                return (
                  <div key={it.id} className="p-3 glass-subpanel flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-ink">{it.product_name}</div>
                      <div className="text-[11px] font-mono text-ink-muted">
                        {it.sku} · Ordered: {it.quantity_ordered} · Already Received: {it.quantity_received} · Remaining: {rem}
                      </div>
                    </div>
                    {rem > 0 ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-ink-muted">Receive now:</span>
                        <input
                          type="number"
                          min="0"
                          max={rem}
                          value={receiveMap[it.id] ?? '0'}
                          onChange={(e) => setReceiveMap((m) => ({ ...m, [it.id]: e.target.value }))}
                          className="glass-input w-24 py-1.5 text-xs font-mono"
                        />
                      </div>
                    ) : (
                      <StatusBadge status="Received" label="Fully Received" />
                    )}
                  </div>
                )
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <InteractiveButton type="button" variant="glass" onClick={() => setReceiveOpen(false)}>Cancel</InteractiveButton>
              <InteractiveButton type="submit" loading={acting}>Confirm Receipt &amp; Add Stock</InteractiveButton>
            </div>
          </form>
        )}
      </Modal>
    </PageTransition>
  )
}
