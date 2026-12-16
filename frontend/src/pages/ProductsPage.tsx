import React, { useCallback, useEffect, useState } from 'react'
import { ArrowUpDown, Edit3, Eye, Package, Plus, Search, Trash2 } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatCurrency } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { Modal } from '@/components/ui/Modal'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface ProductRow {
  id: number
  store_id: number
  supplier_id: number | null
  supplier_name: string | null
  sku: string
  name: string
  category: string
  description: string | null
  hsn_code?: string | null
  gst_rate_pct?: number
  unit_price: number
  cost_price: number
  current_stock: number
  reorder_level: number
  safety_stock: number
  stock_status: string
  inventory_value: number
  is_active: boolean
}

interface SupplierOpt {
  id: number
  name: string
}

export function ProductsPage() {
  const { activeStore } = useAuth()
  const toast = useToast()

  const [items, setItems] = useState<ProductRow[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [suppliers, setSuppliers] = useState<SupplierOpt[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [stockStatus, setStockStatus] = useState('all')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [sortBy, setSortBy] = useState('name')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [page, setPage] = useState(1)
  const pageSize = 10

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<ProductRow | null>(null)
  const [detailProd, setDetailProd] = useState<ProductRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ProductRow | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    sku: '',
    name: '',
    category: '',
    description: '',
    hsn_code: '',
    gst_rate_pct: '5',
    supplier_id: '',
    unit_price: '0',
    cost_price: '0',
    opening_stock: '0',
    reorder_level: '20',
    safety_stock: '10',
  })

  const fetchProducts = useCallback(async () => {
    if (!activeStore) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({
        store_id: String(activeStore.id),
        sort_by: sortBy,
        sort_dir: sortDir,
        page: String(page),
        page_size: String(pageSize),
      })
      if (search.trim()) params.set('search', search.trim())
      if (category !== 'all') params.set('category', category)
      if (stockStatus !== 'all') params.set('stock_status', stockStatus)
      if (supplierFilter) params.set('supplier_id', supplierFilter)

      const [res, sups] = await Promise.all([
        apiFetch<{ items: ProductRow[]; total: number; categories: string[] }>(`/api/products?${params.toString()}`),
        apiFetch<SupplierOpt[]>(`/api/suppliers?store_id=${activeStore.id}`),
      ])
      setItems(res.items)
      setTotal(res.total)
      setCategories(res.categories)
      setSuppliers(sups)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load products')
    } finally {
      setLoading(false)
    }
  }, [activeStore, search, category, stockStatus, supplierFilter, sortBy, sortDir, page])

  useEffect(() => {
    fetchProducts()
  }, [fetchProducts])

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(col)
      setSortDir('asc')
    }
    setPage(1)
  }

  const openCreate = () => {
    setEditing(null)
    setForm({
      sku: '',
      name: '',
      category: '',
      description: '',
      hsn_code: '',
      gst_rate_pct: '5',
      supplier_id: suppliers[0]?.id ? String(suppliers[0].id) : '',
      unit_price: '295.00',
      cost_price: '240.00',
      opening_stock: '25',
      reorder_level: '20',
      safety_stock: '10',
    })
    setModalOpen(true)
  }

  const openEdit = (p: ProductRow) => {
    setEditing(p)
    setForm({
      sku: p.sku,
      name: p.name,
      category: p.category,
      description: p.description || '',
      hsn_code: p.hsn_code || '',
      gst_rate_pct: String(p.gst_rate_pct ?? 5),
      supplier_id: p.supplier_id ? String(p.supplier_id) : '',
      unit_price: String(p.unit_price),
      cost_price: String(p.cost_price),
      opening_stock: String(p.current_stock),
      reorder_level: String(p.reorder_level),
      safety_stock: String(p.safety_stock),
    })
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeStore) return
    setSaving(true)
    try {
      if (editing) {
        await apiFetch(`/api/products/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            sku: form.sku,
            name: form.name,
            category: form.category,
            description: form.description || null,
            hsn_code: form.hsn_code || null,
            gst_rate_pct: Number(form.gst_rate_pct),
            supplier_id: form.supplier_id ? Number(form.supplier_id) : 0,
            unit_price: Number(form.unit_price),
            cost_price: Number(form.cost_price),
            reorder_level: Number(form.reorder_level),
            safety_stock: Number(form.safety_stock),
          }),
        })
        toast.success('Product updated', `${form.name} (${form.sku}) saved.`)
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify({
            store_id: activeStore.id,
            sku: form.sku,
            name: form.name,
            category: form.category,
            description: form.description || null,
            hsn_code: form.hsn_code || null,
            gst_rate_pct: Number(form.gst_rate_pct),
            supplier_id: form.supplier_id ? Number(form.supplier_id) : null,
            unit_price: Number(form.unit_price),
            cost_price: Number(form.cost_price),
            opening_stock: Number(form.opening_stock),
            reorder_level: Number(form.reorder_level),
            safety_stock: Number(form.safety_stock),
          }),
        })
        toast.success('Product added', `${form.name} (${form.sku}) added to ${activeStore.name}.`)
      }
      setModalOpen(false)
      await fetchProducts()
    } catch (err: unknown) {
      toast.error('Validation error', err instanceof Error ? err.message : undefined)
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await apiFetch(`/api/products/${deleteTarget.id}`, { method: 'DELETE' })
      toast.success('Product deleted', `${deleteTarget.sku} removed from catalog.`)
      setDeleteTarget(null)
      await fetchProducts()
    } catch (err: unknown) {
      toast.error('Cannot delete product', err instanceof Error ? err.message : undefined)
    } finally {
      setDeleting(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  if (!activeStore) return <EmptyState title="No active store" description="Create or select a store to manage products." />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Product Catalog"
        description={`Manage SKUs, pricing, supplier mappings, and reorder thresholds for ${activeStore.name}. Duplicate SKUs within the same store are prevented automatically.`}
        actions={
          <InteractiveButton onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add Product
          </InteractiveButton>
        }
      />

      {/* Search & Filters */}
      <div className="glass-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            placeholder="Search by SKU, product name, or category..."
            className="glass-input pl-9 py-2 text-xs"
          />
        </div>

        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value)
            setPage(1)
          }}
          className="glass-input py-2 text-xs w-44"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          value={stockStatus}
          onChange={(e) => {
            setStockStatus(e.target.value)
            setPage(1)
          }}
          className="glass-input py-2 text-xs w-44"
        >
          <option value="all">All Stock Statuses</option>
          <option value="healthy">Healthy Stock</option>
          <option value="low_stock">Low Stock</option>
          <option value="out_of_stock">Out of Stock</option>
        </select>

        <select
          value={supplierFilter}
          onChange={(e) => {
            setSupplierFilter(e.target.value)
            setPage(1)
          }}
          className="glass-input py-2 text-xs w-48"
        >
          <option value="">All Suppliers</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={fetchProducts} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No matching products"
          description="Try clearing filters or add a new SKU to your product catalog."
          icon={<Package className="h-6 w-6" />}
          action={<InteractiveButton onClick={openCreate}>Add First Product</InteractiveButton>}
        />
      ) : (
        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="glass-table [&_th]:px-1.5 [&_td]:px-1.5 [&_th]:py-2.5 [&_td]:py-2.5">
              <thead>
                <tr>
                  <th>
                    <button type="button" onClick={() => handleSort('sku')} className="inline-flex items-center gap-0.5 hover:text-earthy-accent transition-colors">
                      SKU <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th>
                    <button type="button" onClick={() => handleSort('name')} className="inline-flex items-center gap-0.5 hover:text-earthy-accent transition-colors">
                      Product <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th>
                    <button type="button" onClick={() => handleSort('category')} className="inline-flex items-center gap-0.5 hover:text-earthy-accent transition-colors">
                      Category <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th>Supplier</th>
                  <th>
                    <button type="button" onClick={() => handleSort('cost_price')} className="inline-flex items-center gap-0.5 hover:text-earthy-accent transition-colors">
                      Cost / Retail <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th>
                    <button type="button" onClick={() => handleSort('current_stock')} className="inline-flex items-center gap-0.5 hover:text-earthy-accent transition-colors">
                      Stock / RL <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono font-semibold text-earthy-accent whitespace-nowrap text-[11px]">{p.sku}</td>
                    <td>
                      <div className="font-semibold text-ink max-w-[106px] truncate">{p.name}</div>
                      {p.description && <div className="text-[11px] text-ink-muted truncate max-w-[106px]">{p.description}</div>}
                    </td>
                    <td>
                      <div className="text-ink-secondary max-w-[80px] truncate">{p.category}</div>
                      <div className="text-[10px] font-mono text-ink-muted">
                        {p.hsn_code ? `HSN ${p.hsn_code}` : 'HSN —'} · {p.gst_rate_pct ?? 5}% GST
                      </div>
                    </td>
                    <td className="text-ink-secondary max-w-[78px] truncate">{p.supplier_name || 'Unassigned'}</td>
                    <td className="font-mono tabular-nums text-ink whitespace-nowrap text-[11px]">
                      <div>{formatCurrency(p.cost_price, activeStore.currency)}</div>
                      <div className="text-[10px] text-ink-muted">MRP: {formatCurrency(p.unit_price, activeStore.currency)}</div>
                    </td>
                    <td className="font-mono tabular-nums whitespace-nowrap text-[11px]">
                      <span className="font-bold text-ink">{p.current_stock}</span>
                      <span className="text-ink-muted"> / {p.reorder_level}</span>
                    </td>
                    <td>
                      <StatusBadge status={p.stock_status} />
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <InteractiveButton variant="glass" onClick={() => setDetailProd(p)} className="py-1 px-1.5 text-[11px]" title="View product details" aria-label={`View ${p.name}`}>
                          <Eye className="h-3.5 w-3.5" />
                        </InteractiveButton>
                        <InteractiveButton variant="glass" onClick={() => openEdit(p)} className="py-1 px-1.5 text-[11px]" title="Edit product" aria-label={`Edit ${p.name}`}>
                          <Edit3 className="h-3.5 w-3.5" />
                        </InteractiveButton>
                        <InteractiveButton variant="danger" onClick={() => setDeleteTarget(p)} className="py-1 px-1.5 text-[11px]" title="Delete product" aria-label={`Delete ${p.name}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </InteractiveButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="px-4 py-3 border-t border-glass flex items-center justify-between text-xs text-ink-muted">
            <span>
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total} products
            </span>
            <div className="flex items-center gap-2">
              <InteractiveButton variant="glass" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="py-1 px-3 text-xs">
                Previous
              </InteractiveButton>
              <span className="font-mono">
                Page {page} / {totalPages}
              </span>
              <InteractiveButton variant="glass" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="py-1 px-3 text-xs">
                Next
              </InteractiveButton>
            </div>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Product — ${editing.sku}` : 'Add Product to Catalog'}
        subtitle="All prices and stock thresholds are validated before saving."
        maxWidth="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">SKU / Code</label>
              <input
                type="text"
                required
                minLength={2}
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                placeholder="SKU-GRC-109"
                className="glass-input uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Product Name</label>
              <input
                type="text"
                required
                minLength={2}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Aashirvaad Atta 5kg"
                className="glass-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <input
                type="text"
                required
                minLength={2}
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                placeholder="Staples & Grains"
                className="glass-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Primary Supplier</label>
              <select value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })} className="glass-input">
                <option value="">No supplier assigned</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">HSN Code (Sample GST)</label>
              <input type="text" maxLength={16} placeholder="1101" value={form.hsn_code} onChange={(e) => setForm({ ...form, hsn_code: e.target.value })} className="glass-input font-mono" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">GST Tax Slab (Fictional Demo)</label>
              <select value={form.gst_rate_pct} onChange={(e) => setForm({ ...form, gst_rate_pct: e.target.value })} className="glass-input">
                <option value="0">0% GST (Exempt / Staples)</option>
                <option value="5">5% GST (Essential FMCG)</option>
                <option value="12">12% GST (Processed Foods)</option>
                <option value="18">18% GST (Standard / Care)</option>
                <option value="28">28% GST</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Cost Price (₹)</label>
              <input type="number" step="0.01" min="0" required value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Selling MRP (₹)</label>
              <input type="number" step="0.01" min="0" required value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Reorder Level</label>
              <input type="number" min="0" required value={form.reorder_level} onChange={(e) => setForm({ ...form, reorder_level: e.target.value })} className="glass-input" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Safety Stock</label>
              <input type="number" min="0" required value={form.safety_stock} onChange={(e) => setForm({ ...form, safety_stock: e.target.value })} className="glass-input" />
            </div>
          </div>

          {!editing && (
            <div>
              <label className="block text-xs font-semibold mb-1">Opening Stock Quantity</label>
              <input type="number" min="0" required value={form.opening_stock} onChange={(e) => setForm({ ...form, opening_stock: e.target.value })} className="glass-input" />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Description (optional)</label>
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="glass-input" />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <InteractiveButton type="button" variant="glass" onClick={() => setModalOpen(false)}>Cancel</InteractiveButton>
            <InteractiveButton type="submit" loading={saving}>{editing ? 'Save Product' : 'Create Product'}</InteractiveButton>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailProd)}
        onClose={() => setDetailProd(null)}
        title={detailProd ? `${detailProd.name} (${detailProd.sku})` : 'Product Details'}
        subtitle={detailProd ? `Category: ${detailProd.category} · Supplier: ${detailProd.supplier_name || 'Unassigned'}` : ''}
        maxWidth="md"
      >
        {detailProd && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <StatusBadge status={detailProd.stock_status} />
              <span className="font-mono font-semibold text-earthy-accent">
                Valuation: {formatCurrency(detailProd.inventory_value, activeStore.currency)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3 glass-subpanel">
                <div className="text-ink-muted">Current Stock</div>
                <div className="text-lg font-mono font-bold tabular-nums text-ink mt-0.5">{detailProd.current_stock}</div>
              </div>
              <div className="p-3 glass-subpanel">
                <div className="text-ink-muted">Reorder / Safety</div>
                <div className="text-base font-mono font-bold tabular-nums text-ink mt-0.5">{detailProd.reorder_level} / {detailProd.safety_stock}</div>
              </div>
              <div className="p-3 glass-subpanel">
                <div className="text-ink-muted">Gross Margin</div>
                <div className="text-lg font-mono font-bold tabular-nums text-earthy-sage mt-0.5">
                  {detailProd.unit_price > 0 ? `${(((detailProd.unit_price - detailProd.cost_price) / detailProd.unit_price) * 100).toFixed(1)}%` : '0%'}
                </div>
              </div>
            </div>
            <div className="p-3 glass-subpanel space-y-1">
              <div className="flex justify-between text-ink">
                <span className="font-semibold">GST / HSN (Sample Demo)</span>
                <span className="font-mono">{detailProd.hsn_code ? `HSN ${detailProd.hsn_code}` : 'HSN N/A'} · GST {detailProd.gst_rate_pct ?? 5}%</span>
              </div>
              <div className="font-semibold text-ink pt-1">Description</div>
              <p className="text-ink-secondary">{detailProd.description || 'No description provided.'}</p>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Delete Product"
        description={`Delete product "${deleteTarget?.name || ''}" (${deleteTarget?.sku || ''})? Products with historical sales or purchase orders cannot be deleted.`}
      />
    </PageTransition>
  )
}
