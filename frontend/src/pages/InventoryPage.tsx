import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, Boxes, History, IndianRupee, PackageX, PlusCircle, Search } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, KpiCard, PageTransition } from '@/components/ui/MotionPrimitives'
import { Modal } from '@/components/ui/Modal'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface InventoryItem {
  id: number
  sku: string
  name: string
  category: string
  current_stock: number
  reorder_level: number
  safety_stock: number
  cost_price: number
  unit_price: number
  cost_valuation: number
  retail_valuation: number
  stock_status: string
  supplier_name: string | null
  updated_at: string
}

interface MovementRow {
  id: number
  product_id: number
  product_name: string
  sku: string
  movement_type: string
  quantity_change: number
  stock_before: number
  stock_after: number
  reference_type: string | null
  notes: string | null
  created_at: string
}

export function InventoryPage() {
  const { activeStore } = useAuth()
  const toast = useToast()

  const [items, setItems] = useState<InventoryItem[]>([])
  const [summary, setSummary] = useState({
    total_skus: 0,
    total_units: 0,
    total_cost_valuation: 0,
    total_retail_valuation: 0,
    low_stock_count: 0,
    out_of_stock_count: 0,
  })
  const [movements, setMovements] = useState<MovementRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [movTypeFilter, setMovTypeFilter] = useState('all')
  const [movProductFilter, setMovProductFilter] = useState('')

  // Adjust Modal
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [selectedProd, setSelectedProd] = useState<InventoryItem | null>(null)
  const [adjustProdId, setAdjustProdId] = useState('')
  const [adjustType, setAdjustType] = useState<'opening_stock' | 'adjustment_add' | 'adjustment_reduce'>('adjustment_add')
  const [adjustQty, setAdjustQty] = useState('10')
  const [adjustNotes, setAdjustNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Product History Modal
  const [historyProd, setHistoryProd] = useState<InventoryItem | null>(null)
  const [prodHistory, setProdHistory] = useState<MovementRow[]>([])

  const loadData = useCallback(async () => {
    if (!activeStore) return
    setLoading(true)
    setError(null)
    try {
      const p = new URLSearchParams({ store_id: String(activeStore.id) })
      if (search.trim()) p.set('search', search.trim())
      if (statusFilter !== 'all') p.set('stock_status', statusFilter)

      const movParams = new URLSearchParams({ store_id: String(activeStore.id), limit: '150' })
      if (movTypeFilter !== 'all') movParams.set('movement_type', movTypeFilter)
      if (movProductFilter) movParams.set('product_id', movProductFilter)

      const [ov, mov] = await Promise.all([
        apiFetch<{ summary: typeof summary; items: InventoryItem[] }>(`/api/inventory/overview?${p.toString()}`),
        apiFetch<MovementRow[]>(`/api/inventory/movements?${movParams.toString()}`),
      ])
      setSummary(ov.summary)
      setItems(ov.items)
      setMovements(mov)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load inventory')
    } finally {
      setLoading(false)
    }
  }, [activeStore, search, statusFilter, movTypeFilter, movProductFilter])

  useEffect(() => {
    loadData()
  }, [loadData])

  const openAdjust = (item: InventoryItem | null, type: 'opening_stock' | 'adjustment_add' | 'adjustment_reduce') => {
    const target = item || items[0] || null
    setSelectedProd(target)
    setAdjustProdId(target ? String(target.id) : '')
    setAdjustType(target?.current_stock === 0 && type === 'opening_stock' ? 'opening_stock' : type)
    setAdjustQty('10')
    setAdjustNotes('')
    setAdjustOpen(true)
  }

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault()
    const targetId = selectedProd?.id || Number(adjustProdId)
    if (!activeStore || !targetId) return
    setSubmitting(true)
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          store_id: activeStore.id,
          product_id: targetId,
          adjustment_type: adjustType,
          quantity: Number(adjustQty),
          notes: adjustNotes || undefined,
        }),
      })
      toast.success('Stock adjusted', res.message)
      setAdjustOpen(false)
      await loadData()
    } catch (err: unknown) {
      toast.error('Adjustment rejected', err instanceof Error ? err.message : undefined)
    } finally {
      setSubmitting(false)
    }
  }

  const openHistory = async (item: InventoryItem) => {
    if (!activeStore) return
    setHistoryProd(item)
    try {
      const rows = await apiFetch<MovementRow[]>(
        `/api/inventory/movements?store_id=${activeStore.id}&product_id=${item.id}&limit=100`,
      )
      setProdHistory(rows)
    } catch {
      setProdHistory([])
    }
  }

  if (!activeStore) return <EmptyState title="No active store" description="Select a store to view inventory." />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Inventory Control & Ledger"
        description={`Real-time stock balances, valuation, low/out-of-stock monitoring, and auditable movement history for ${activeStore.name}.`}
        actions={
          <InteractiveButton onClick={() => openAdjust(null, 'adjustment_add')} disabled={items.length === 0}>
            <PlusCircle className="h-4 w-4" />
            Record Stock Adjustment
          </InteractiveButton>
        }
      />

      {/* Valuation & Stock Health Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Stock Units"
          value={summary.total_units}
          subtitle={`Across ${summary.total_skus} SKUs`}
          icon={Boxes}
          accent="camel"
        />
        <KpiCard
          label="Cost Valuation"
          value={summary.total_cost_valuation}
          prefix="₹"
          decimals={2}
          subtitle={`Retail: ${formatCurrency(summary.total_retail_valuation)}`}
          icon={IndianRupee}
          accent="gold"
        />
        <KpiCard
          label="Low-Stock Monitored"
          value={summary.low_stock_count}
          subtitle="At or below reorder level"
          icon={AlertTriangle}
          accent="amber"
        />
        <KpiCard
          label="Out-of-Stock SKUs"
          value={summary.out_of_stock_count}
          subtitle="Zero available inventory"
          icon={PackageX}
          accent="terracotta"
        />
      </div>

      {/* Filters */}
      <div className="glass-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter inventory by product or SKU..."
            className="glass-input pl-9 py-2 text-xs"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="glass-input py-2 text-xs w-48">
          <option value="all">All Stock Health</option>
          <option value="healthy">Healthy</option>
          <option value="low_stock">Low Stock</option>
          <option value="out_of_stock">Out of Stock</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="glass-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Current Stock</th>
                  <th>Reorder / Safety</th>
                  <th>Cost Valuation</th>
                  <th>Status</th>
                  <th className="text-right">Stock Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td>
                      <div className="font-semibold text-ink">{it.name}</div>
                      <div className="text-[11px] font-mono text-earthy-accent">{it.sku}</div>
                    </td>
                    <td className="text-ink-secondary">{it.category}</td>
                    <td className="font-mono tabular-nums font-bold text-sm text-ink">{it.current_stock}</td>
                    <td className="font-mono tabular-nums text-ink-muted">
                      RL {it.reorder_level} · SS {it.safety_stock}
                    </td>
                    <td className="font-mono tabular-nums text-ink">{formatCurrency(it.cost_valuation, activeStore.currency)}</td>
                    <td>
                      <StatusBadge status={it.stock_status} />
                    </td>
                    <td className="text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {it.current_stock === 0 && (
                          <InteractiveButton variant="primary" onClick={() => openAdjust(it, 'opening_stock')} className="py-1 px-2.5 text-[11px]">
                            Opening Stock
                          </InteractiveButton>
                        )}
                        <InteractiveButton variant="glass" onClick={() => openAdjust(it, 'adjustment_add')} className="py-1 px-2.5 text-[11px]">
                          <ArrowUpCircle className="h-3.5 w-3.5 text-earthy-sage" />
                          Add
                        </InteractiveButton>
                        <InteractiveButton variant="glass" onClick={() => openAdjust(it, 'adjustment_reduce')} className="py-1 px-2.5 text-[11px]">
                          <ArrowDownCircle className="h-3.5 w-3.5 text-warm-gold" />
                          Reduce
                        </InteractiveButton>
                        <InteractiveButton variant="glass" onClick={() => openHistory(it)} className="py-1 px-2.5 text-[11px]">
                          <History className="h-3.5 w-3.5 text-earthy-accent" />
                          History
                        </InteractiveButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Global Stock Movement Ledger */}
      <div className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Boxes className="h-4 w-4 text-earthy-accent" />
            <h3 className="text-base font-display font-bold text-ink">
              Auditable Stock Movement History
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            <select value={movProductFilter} onChange={(e) => setMovProductFilter(e.target.value)} className="glass-input py-1.5 text-xs w-48">
              <option value="">All Products</option>
              {items.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
              ))}
            </select>
            <select value={movTypeFilter} onChange={(e) => setMovTypeFilter(e.target.value)} className="glass-input py-1.5 text-xs w-44">
              <option value="all">All Movement Types</option>
              <option value="opening_stock">Opening Stock</option>
              <option value="adjustment_add">Manual Addition</option>
              <option value="adjustment_reduce">Manual Reduction</option>
              <option value="purchase_receive">Purchase Receive</option>
              <option value="sale_deduction">Sale Deduction</option>
              <option value="sale_return">Sale Return</option>
              <option value="csv_import">CSV Import</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="glass-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>SKU</th>
                <th>Product</th>
                <th>Movement Type</th>
                <th>Before</th>
                <th>Delta</th>
                <th>After</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="text-ink-muted whitespace-nowrap">{formatDateTime(m.created_at)}</td>
                  <td className="font-mono font-semibold text-earthy-accent">{m.sku}</td>
                  <td className="font-medium text-ink">{m.product_name}</td>
                  <td className="capitalize text-ink-secondary">{m.movement_type.replace(/_/g, ' ')}</td>
                  <td className="font-mono tabular-nums text-ink-muted">{m.stock_before}</td>
                  <td className="font-mono tabular-nums font-bold">
                    <span className={m.quantity_change >= 0 ? 'text-earthy-sage' : 'text-terracotta'}>
                      {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                    </span>
                  </td>
                  <td className="font-mono tabular-nums font-semibold text-ink">{m.stock_after}</td>
                  <td className="text-ink-muted">{m.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjust Stock Modal */}
      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title={`Adjust Stock${selectedProd ? ` — ${selectedProd.name}` : ''}`}
        subtitle={`Current stock: ${selectedProd?.current_stock ?? 0} units (${selectedProd?.sku || ''})`}
      >
        <form onSubmit={handleAdjust} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Target Product</label>
            <select
              value={adjustProdId}
              onChange={(e) => {
                setAdjustProdId(e.target.value)
                const found = items.find((i) => String(i.id) === e.target.value) || null
                setSelectedProd(found)
              }}
              className="glass-input text-xs"
            >
              {items.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku}) — Stock: {p.current_stock}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Adjustment Operation</label>
            <select
              value={adjustType}
              onChange={(e) => setAdjustType(e.target.value as 'opening_stock' | 'adjustment_add' | 'adjustment_reduce')}
              className="glass-input"
            >
              <option value="adjustment_add">Stock Addition (+)</option>
              <option value="adjustment_reduce">Stock Reduction (-)</option>
              {selectedProd?.current_stock === 0 && <option value="opening_stock">Set Opening Stock</option>}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Quantity</label>
            <input type="number" min="1" required value={adjustQty} onChange={(e) => setAdjustQty(e.target.value)} className="glass-input" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Audit Reason / Notes</label>
            <input
              type="text"
              required
              value={adjustNotes}
              onChange={(e) => setAdjustNotes(e.target.value)}
              placeholder="Cycle count adjustment, damaged goods write-off, etc."
              className="glass-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <InteractiveButton type="button" variant="glass" onClick={() => setAdjustOpen(false)}>Cancel</InteractiveButton>
            <InteractiveButton type="submit" loading={submitting}>Confirm Adjustment</InteractiveButton>
          </div>
        </form>
      </Modal>

      {/* Product Movement History Modal */}
      <Modal
        open={Boolean(historyProd)}
        onClose={() => setHistoryProd(null)}
        title={`Stock History — ${historyProd?.name || ''}`}
        subtitle={`SKU: ${historyProd?.sku || ''} | Current Balance: ${historyProd?.current_stock ?? 0}`}
        maxWidth="lg"
      >
        <div className="space-y-2 max-h-[60vh] overflow-y-auto">
          {prodHistory.length === 0 ? (
            <p className="text-xs text-ink-muted py-6 text-center">No inventory movements recorded yet for this product.</p>
          ) : (
            prodHistory.map((m) => (
              <div key={m.id} className="p-3 glass-subpanel flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold capitalize text-ink">{m.movement_type.replace(/_/g, ' ')}</div>
                  <div className="text-[11px] text-ink-muted">{m.notes || '—'} · {formatDateTime(m.created_at)}</div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className={m.quantity_change >= 0 ? 'text-earthy-sage font-bold' : 'text-terracotta font-bold'}>
                    {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    {m.stock_before} → {m.stock_after}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>
    </PageTransition>
  )
}
