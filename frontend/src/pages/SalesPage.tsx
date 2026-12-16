import React, { useCallback, useEffect, useState } from 'react'
import { Eye, Plus, RotateCcw, Search, ShoppingBag, Trash2 } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { Modal } from '@/components/ui/Modal'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface SaleItemRow {
  id: number
  product_id: number
  product_name: string
  sku: string
  quantity: number
  returned_quantity: number
  unit_price: number
  line_total: number
}

interface SaleRow {
  id: number
  store_id: number
  invoice_number: string
  customer_name: string | null
  transaction_date: string
  status: string
  total_amount: number
  notes: string | null
  items: SaleItemRow[]
}

interface ProductOpt {
  id: number
  sku: string
  name: string
  unit_price: number
  current_stock: number
}

export function SalesPage() {
  const { activeStore } = useAuth()
  const toast = useToast()

  const [sales, setSales] = useState<SaleRow[]>([])
  const [products, setProducts] = useState<ProductOpt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [productFilter, setProductFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  // Create sale modal
  const [createOpen, setCreateOpen] = useState(false)
  const [customerName, setCustomerName] = useState('Walk-in Grahak')
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 16))
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Array<{ product_id: string; quantity: string; unit_price: string }>>([])
  const [saving, setSaving] = useState(false)

  // Detail & Return modal
  const [activeSale, setActiveSale] = useState<SaleRow | null>(null)
  const [returnOpen, setReturnOpen] = useState(false)
  const [returnMap, setReturnMap] = useState<Record<number, string>>({})
  const [returnReason, setReturnReason] = useState('')
  const [returning, setReturning] = useState(false)

  const loadAll = useCallback(async () => {
    if (!activeStore) return
    setLoading(true)
    setError(null)
    try {
      const p = new URLSearchParams({ store_id: String(activeStore.id) })
      if (search.trim()) p.set('search', search.trim())
      if (statusFilter !== 'all') p.set('status_filter', statusFilter)
      if (productFilter) p.set('product_id', productFilter)
      if (dateFrom) p.set('date_from', dateFrom)
      if (dateTo) p.set('date_to', dateTo)

      const [saleList, prodRes] = await Promise.all([
        apiFetch<SaleRow[]>(`/api/sales?${p.toString()}`),
        apiFetch<{ items: ProductOpt[] }>(`/api/products?store_id=${activeStore.id}&page_size=200`),
      ])
      setSales(saleList)
      setProducts(prodRes.items)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load sales')
    } finally {
      setLoading(false)
    }
  }, [activeStore, search, statusFilter, productFilter, dateFrom, dateTo])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const openCreateModal = () => {
    const first = products.find((p) => p.current_stock > 0) || products[0]
    setCustomerName('Walk-in Grahak')
    setTxDate(new Date().toISOString().slice(0, 16))
    setNotes('')
    setLines(first ? [{ product_id: String(first.id), quantity: '1', unit_price: String(first.unit_price) }] : [])
    setCreateOpen(true)
  }

  const addLine = () => {
    const first = products.find((p) => p.current_stock > 0) || products[0]
    if (!first) return
    setLines((prev) => [...prev, { product_id: String(first.id), quantity: '1', unit_price: String(first.unit_price) }])
  }

  const updateLine = (idx: number, key: 'product_id' | 'quantity' | 'unit_price', val: string) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l
        if (key === 'product_id') {
          const p = products.find((x) => String(x.id) === val)
          return { ...l, product_id: val, unit_price: p ? String(p.unit_price) : l.unit_price }
        }
        return { ...l, [key]: val }
      }),
    )
  }

  const saleTotal = lines.reduce((sum, l) => sum + Number(l.quantity || 0) * Number(l.unit_price || 0), 0)

  const handleCreateSale = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeStore || lines.length === 0) return
    setSaving(true)
    try {
      const created = await apiFetch<SaleRow>('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          store_id: activeStore.id,
          customer_name: customerName || 'Walk-in Grahak',
          transaction_date: txDate ? new Date(txDate).toISOString() : undefined,
          notes: notes || undefined,
          items: lines.map((l) => ({
            product_id: Number(l.product_id),
            quantity: Number(l.quantity),
            unit_price: Number(l.unit_price),
          })),
        }),
      })
      toast.success('Sale recorded!', `Invoice ${created.invoice_number} saved and inventory deducted.`)
      setCreateOpen(false)
      await loadAll()
    } catch (err: unknown) {
      toast.error('Sale rejected', err instanceof Error ? err.message : undefined)
    } finally {
      setSaving(false)
    }
  }

  const openReturnModal = (sale: SaleRow) => {
    setActiveSale(sale)
    const map: Record<number, string> = {}
    for (const it of sale.items) {
      map[it.id] = '0'
    }
    setReturnMap(map)
    setReturnReason('')
    setReturnOpen(true)
  }

  const handleReturn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeSale) return
    const itemsToReturn = Object.entries(returnMap)
      .map(([id, qty]) => ({ sale_item_id: Number(id), return_quantity: Number(qty) }))
      .filter((x) => x.return_quantity > 0)

    if (itemsToReturn.length === 0) {
      toast.warning('No return quantities entered', 'Enter at least 1 returned unit.')
      return
    }
    setReturning(true)
    try {
      const updated = await apiFetch<SaleRow>(`/api/sales/${activeSale.id}/return`, {
        method: 'POST',
        body: JSON.stringify({ items: itemsToReturn, reason: returnReason || 'Customer return' }),
      })
      toast.success('Return processed', `Stock restored accurately for ${updated.invoice_number}.`)
      setReturnOpen(false)
      setActiveSale(updated)
      await loadAll()
    } catch (err: unknown) {
      toast.error('Return rejected', err instanceof Error ? err.message : undefined)
    } finally {
      setReturning(false)
    }
  }

  if (!activeStore) return <EmptyState title="No active store" description="Select a store to manage sales." />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Sales & Returns Management"
        description={`Record retail transactions, validate live available inventory, and process item returns with atomic stock restoration for ${activeStore.name}.`}
        actions={
          <InteractiveButton onClick={openCreateModal} disabled={products.length === 0}>
            <Plus className="h-4 w-4" />
            Record New Sale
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
            placeholder="Search invoice # or customer..."
            className="glass-input pl-9 py-2 text-xs"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="glass-input py-2 text-xs">
          <option value="all">All Statuses</option>
          <option value="Completed">Completed</option>
          <option value="Partially returned">Partially returned</option>
          <option value="Returned">Returned</option>
        </select>
        <select value={productFilter} onChange={(e) => setProductFilter(e.target.value)} className="glass-input py-2 text-xs">
          <option value="">All Products</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
          ))}
        </select>
        <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} title="Date from" className="glass-input py-2 text-xs" />
        <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} title="Date to" className="glass-input py-2 text-xs" />
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : sales.length === 0 ? (
        <EmptyState
          title="No sales recorded yet"
          description="Record a sale transaction to deduct inventory and track revenue."
          icon={<ShoppingBag className="h-6 w-6" />}
          action={<InteractiveButton onClick={openCreateModal}>Record First Sale</InteractiveButton>}
        />
      ) : (
        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="glass-table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Customer</th>
                  <th>Transaction Date</th>
                  <th>Items / Net Units</th>
                  <th>Total Amount</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => {
                  const totalUnits = s.items.reduce((acc, it) => acc + it.quantity, 0)
                  const retUnits = s.items.reduce((acc, it) => acc + it.returned_quantity, 0)
                  const netRevenue = s.items.reduce((acc, it) => acc + (it.quantity - it.returned_quantity) * it.unit_price, 0)
                  return (
                    <tr key={s.id}>
                      <td className="font-mono font-bold text-earthy-accent">{s.invoice_number}</td>
                      <td className="font-medium text-ink">{s.customer_name || 'Walk-in'}</td>
                      <td className="text-ink-muted">{formatDateTime(s.transaction_date)}</td>
                      <td className="font-mono tabular-nums text-ink-secondary">
                        {s.items.length} SKU(s) · {totalUnits - retUnits} net ({retUnits} ret)
                      </td>
                      <td className="font-mono tabular-nums">
                        <div className="font-semibold text-ink">{formatCurrency(netRevenue, activeStore.currency)}</div>
                        {retUnits > 0 && (
                          <div className="text-[10px] text-ink-muted line-through">{formatCurrency(s.total_amount, activeStore.currency)}</div>
                        )}
                      </td>
                      <td>
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <InteractiveButton variant="glass" onClick={() => setActiveSale(s)} className="py-1 px-2.5 text-[11px]">
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </InteractiveButton>
                          {s.status !== 'Returned' && (
                            <InteractiveButton variant="glass" onClick={() => openReturnModal(s)} className="py-1 px-2.5 text-[11px]">
                              <RotateCcw className="h-3.5 w-3.5 text-warm-gold" />
                              Return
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

      {/* Create Sale Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Record New Sale Transaction"
        subtitle={
          activeStore.allow_negative_stock
            ? 'Store rule allows negative stock.'
            : 'Strict stock validation active: overselling beyond available inventory is blocked.'
        }
        maxWidth="xl"
      >
        <form onSubmit={handleCreateSale} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Customer Name</label>
              <input type="text" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Transaction Date</label>
              <input type="datetime-local" value={txDate} onChange={(e) => setTxDate(e.target.value)} className="glass-input" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">Sale Items</span>
              <InteractiveButton type="button" variant="glass" onClick={addLine} className="py-1 px-2.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add Item
              </InteractiveButton>
            </div>
            {lines.map((line, idx) => {
              const selectedProd = products.find((p) => String(p.id) === line.product_id)
              return (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center p-2.5 glass-subpanel">
                  <div className="col-span-6">
                    <select value={line.product_id} onChange={(e) => updateLine(idx, 'product_id', e.target.value)} className="glass-input py-1.5 text-xs">
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.sku}) — Stock: {p.current_stock}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <input
                      type="number"
                      min="1"
                      required
                      value={line.quantity}
                      onChange={(e) => updateLine(idx, 'quantity', e.target.value)}
                      className="glass-input py-1.5 text-xs"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={line.unit_price}
                      onChange={(e) => updateLine(idx, 'unit_price', e.target.value)}
                      className="glass-input py-1.5 text-xs"
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    {lines.length > 1 && (
                      <button type="button" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))} className="p-1.5 text-terracotta">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {selectedProd && Number(line.quantity) > selectedProd.current_stock && !activeStore.allow_negative_stock && (
                    <div className="col-span-12 text-[11px] text-terracotta font-medium">
                      Requested {line.quantity} exceeds available stock ({selectedProd.current_stock}).
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">Notes (optional)</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="glass-input" />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-glass">
            <div className="text-sm font-bold text-ink">
              Sale Total: <span className="font-mono text-earthy-accent">{formatCurrency(saleTotal, activeStore.currency)}</span>
            </div>
            <div className="flex gap-2">
              <InteractiveButton type="button" variant="glass" onClick={() => setCreateOpen(false)}>Cancel</InteractiveButton>
              <InteractiveButton type="submit" loading={saving}>Complete Sale</InteractiveButton>
            </div>
          </div>
        </form>
      </Modal>

      {/* Sale Details Modal */}
      <Modal
        open={Boolean(activeSale) && !returnOpen}
        onClose={() => setActiveSale(null)}
        title={activeSale ? `Invoice ${activeSale.invoice_number}` : 'Invoice'}
        subtitle={activeSale ? `${activeSale.customer_name || 'Walk-in'} · ${formatDateTime(activeSale.transaction_date)}` : ''}
        maxWidth="lg"
      >
        {activeSale && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <StatusBadge status={activeSale.status} />
              <div className="text-right font-mono text-ink">
                <div className="text-base font-bold">
                  Net: {formatCurrency(activeSale.items.reduce((a, it) => a + (it.quantity - it.returned_quantity) * it.unit_price, 0), activeStore.currency)}
                </div>
                <div className="text-[11px] text-ink-muted">
                  Original Invoice Total: {formatCurrency(activeSale.total_amount, activeStore.currency)}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Sold</th>
                    <th>Returned</th>
                    <th>Unit Price</th>
                    <th className="text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {activeSale.items.map((it) => (
                    <tr key={it.id}>
                      <td>
                        <div className="font-semibold text-ink">{it.product_name}</div>
                        <div className="text-[11px] font-mono text-ink-muted">{it.sku}</div>
                      </td>
                      <td className="font-mono tabular-nums">{it.quantity}</td>
                      <td className="font-mono tabular-nums text-warm-gold">{it.returned_quantity}</td>
                      <td className="font-mono tabular-nums">{formatCurrency(it.unit_price, activeStore.currency)}</td>
                      <td className="font-mono tabular-nums text-right">{formatCurrency(it.line_total, activeStore.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Return Modal */}
      <Modal
        open={returnOpen && Boolean(activeSale)}
        onClose={() => setReturnOpen(false)}
        title={`Process Return — ${activeSale?.invoice_number || ''}`}
        subtitle="Returned units are immediately restored to store inventory and logged in the movement ledger."
        maxWidth="lg"
      >
        {activeSale && (
          <form onSubmit={handleReturn} className="space-y-4">
            <div className="space-y-2.5">
              {activeSale.items.map((it) => {
                const returnable = it.quantity - it.returned_quantity
                return (
                  <div key={it.id} className="p-3 glass-subpanel flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold">{it.product_name}</div>
                      <div className="text-[11px] font-mono text-ink-muted">
                        Sold: {it.quantity} · Already Returned: {it.returned_quantity} · Max Returnable: {returnable}
                      </div>
                    </div>
                    {returnable > 0 ? (
                      <input
                        type="number"
                        min="0"
                        max={returnable}
                        value={returnMap[it.id] ?? '0'}
                        onChange={(e) => setReturnMap((m) => ({ ...m, [it.id]: e.target.value }))}
                        className="glass-input w-24 py-1.5 text-xs font-mono"
                      />
                    ) : (
                      <StatusBadge status="Returned" label="Fully Returned" />
                    )}
                  </div>
                )
              })}
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Return Reason</label>
              <input
                type="text"
                required
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Damaged packaging, wrong item, customer exchange..."
                className="glass-input"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <InteractiveButton type="button" variant="glass" onClick={() => setReturnOpen(false)}>Cancel</InteractiveButton>
              <InteractiveButton type="submit" loading={returning}>Confirm Return &amp; Restore Stock</InteractiveButton>
            </div>
          </form>
        )}
      </Modal>
    </PageTransition>
  )
}
