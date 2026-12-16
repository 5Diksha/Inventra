import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Bell, BrainCircuit, CheckCircle2, GitMerge, Package, ShieldCheck, XCircle } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { Modal } from '@/components/ui/Modal'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface AlertRow {
  id: number
  store_id: number
  product_id: number
  product_name: string
  sku: string
  source_type: 'rule_reorder' | 'ml_dqn_integrated'
  alert_type: string
  severity: string
  title: string
  message: string
  current_stock_snapshot: number
  current_live_stock: number
  reorder_level_snapshot: number
  suggested_quantity: number
  status: string
  linked_po_id: number | null
  mode_label: string | null
  confirmed_at: string | null
  created_at: string
}

interface SupplierOpt {
  id: number
  name: string
}

interface ProductMonitorRow {
  id: number
  sku: string
  name: string
  category: string
  current_stock: number
  reorder_level: number
  safety_stock: number
  stock_status: string
}

export function AlertsPage() {
  const { activeStore } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  const [alerts, setAlerts] = useState<AlertRow[]>([])
  const [products, setProducts] = useState<ProductMonitorRow[]>([])
  const [suppliers, setSuppliers] = useState<SupplierOpt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [sourceFilter, setSourceFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')

  const [confirmItem, setConfirmItem] = useState<AlertRow | null>(null)
  const [overrideQty, setOverrideQty] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [createPO, setCreatePO] = useState(true)
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const loadAlerts = useCallback(async () => {
    if (!activeStore) return
    setLoading(true)
    setError(null)
    try {
      const p = new URLSearchParams({ store_id: String(activeStore.id) })
      if (sourceFilter !== 'all') p.set('source_type', sourceFilter)
      if (statusFilter !== 'all') p.set('status_filter', statusFilter)

      const [rows, sups, prodRes] = await Promise.all([
        apiFetch<AlertRow[]>(`/api/alerts?${p.toString()}`),
        apiFetch<SupplierOpt[]>(`/api/suppliers?store_id=${activeStore.id}`),
        apiFetch<{ items: ProductMonitorRow[] }>(`/api/products?store_id=${activeStore.id}&page_size=200`),
      ])
      setAlerts(rows)
      setSuppliers(sups)
      setProducts(prodRes.items)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load alerts')
    } finally {
      setLoading(false)
    }
  }, [activeStore, sourceFilter, statusFilter])

  useEffect(() => {
    loadAlerts()
  }, [loadAlerts])

  const ruleAlerts = useMemo(() => alerts.filter((a) => a.source_type === 'rule_reorder'), [alerts])
  const mlRecommendations = useMemo(() => alerts.filter((a) => a.source_type === 'ml_dqn_integrated'), [alerts])

  const openConfirmModal = (a: AlertRow) => {
    setConfirmItem(a)
    setOverrideQty(String(a.suggested_quantity || 20))
    setSupplierId(suppliers[0]?.id ? String(suppliers[0].id) : '')
    setCreatePO(true)
    setNotes('')
  }

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!confirmItem) return
    setSubmitting(true)
    try {
      const res = await apiFetch<{ message: string }>(`/api/alerts/${confirmItem.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          create_purchase_order: createPO,
          override_quantity: Number(overrideQty),
          supplier_id: supplierId ? Number(supplierId) : null,
          notes: notes || undefined,
        }),
      })
      toast.success('Replenishment confirmed', res.message)
      setConfirmItem(null)
      await loadAlerts()
    } catch (err: unknown) {
      toast.error('Confirmation failed', err instanceof Error ? err.message : undefined)
    } finally {
      setSubmitting(false)
    }
  }

  const handleDismiss = async (a: AlertRow) => {
    try {
      await apiFetch(`/api/alerts/${a.id}/dismiss`, { method: 'POST' })
      toast.info('Alert dismissed', a.title)
      await loadAlerts()
    } catch (err: unknown) {
      toast.error('Failed to dismiss alert', err instanceof Error ? err.message : undefined)
    }
  }

  if (!activeStore) return <EmptyState title="No active store" description="Select a store to view alerts." />

  const renderCard = (a: AlertRow) => (
    <div key={a.id} className="glass-card-hover p-5 flex flex-col justify-between gap-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            {a.source_type === 'ml_dqn_integrated' ? (
              <StatusBadge status={a.mode_label || 'DEMO_MODE'} label={`ML Recommendation (${a.mode_label || 'DEMO_MODE'})`} />
            ) : (
              <StatusBadge status={a.alert_type} label={`Rule Alert: ${a.alert_type.replace('_', ' ')}`} />
            )}
            <StatusBadge status={a.status} />
          </div>
          <span className="text-[11px] text-ink-muted">{formatDateTime(a.created_at)}</span>
        </div>

        <h4 className="text-sm font-display font-bold text-ink">{a.title}</h4>
        <p className="text-xs text-ink-secondary mt-1 leading-relaxed">{a.message}</p>

        <div className="grid grid-cols-3 gap-2 mt-4">
          <div className="p-2.5 glass-subpanel">
            <div className="text-[10px] text-ink-muted">Live Stock</div>
            <div className="text-sm font-mono font-bold tabular-nums text-ink">{a.current_live_stock}</div>
          </div>
          <div className="p-2.5 glass-subpanel">
            <div className="text-[10px] text-ink-muted">Reorder Level</div>
            <div className="text-sm font-mono font-bold tabular-nums text-ink">{a.reorder_level_snapshot}</div>
          </div>
          <div className="p-2.5 glass-subpanel border-[var(--accent-primary)]/35">
            <div className="text-[10px] text-earthy-accent">Suggested Order</div>
            <div className="text-sm font-mono font-bold tabular-nums text-earthy-accent">+{a.suggested_quantity}</div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-3 border-t border-glass">
        {a.status === 'open' ? (
          <>
            <InteractiveButton variant="primary" onClick={() => openConfirmModal(a)} className="py-1.5 px-3 text-xs">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Review &amp; Confirm
            </InteractiveButton>
            <InteractiveButton variant="glass" onClick={() => handleDismiss(a)} className="py-1.5 px-3 text-xs">
              <XCircle className="h-3.5 w-3.5" />
              Dismiss
            </InteractiveButton>
          </>
        ) : (
          <div className="text-[11px] text-ink-muted flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-earthy-sage" />
            {a.linked_po_id
              ? `Confirmed & linked to Draft PO #${a.linked_po_id}`
              : `Status: ${a.status}${a.confirmed_at ? ` (${formatDateTime(a.confirmed_at)})` : ''}`}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Low-Stock Alerts & Replenishment"
        description={`Threshold-based stock alerts are clearly separated from ML-based replenishment recommendations for ${activeStore.name}. Operational stock or purchase orders are never modified without your explicit confirmation.`}
        actions={
          <InteractiveButton variant="glass" onClick={() => navigate('/optimization/integrated')}>
            <GitMerge className="h-4 w-4 text-warm-gold" />
            Generate ML Recommendations
          </InteractiveButton>
        }
      />

      {/* Filter Bar */}
      <div className="glass-card p-4 flex flex-wrap items-center gap-3">
        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="glass-input py-2 text-xs w-56">
          <option value="all">All Sources (Rule + ML)</option>
          <option value="rule_reorder">Rule-Based Reorder Alerts Only</option>
          <option value="ml_dqn_integrated">ML Replenishment Recommendations Only</option>
        </select>

        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="glass-input py-2 text-xs w-44">
          <option value="all">All Statuses</option>
          <option value="open">Open / Action Needed</option>
          <option value="confirmed">Confirmed</option>
          <option value="resolved">Auto-Resolved</option>
          <option value="dismissed">Dismissed</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAlerts} />
      ) : alerts.length === 0 ? (
        <EmptyState
          title="No alerts or recommendations match"
          description="All products in this store are above reorder levels, or change your status filters to view history."
          icon={<Bell className="h-6 w-6" />}
        />
      ) : (
        <div className="space-y-8">
          {(sourceFilter === 'all' || sourceFilter === 'rule_reorder') && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-warm-gold" />
                <h2 className="text-base font-display font-bold text-ink">
                  Basic Reorder-Level &amp; Out-of-Stock Alerts ({ruleAlerts.length})
                </h2>
              </div>
              {ruleAlerts.length === 0 ? (
                <p className="text-xs text-ink-muted glass-card p-4">No rule-based reorder alerts in this view.</p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{ruleAlerts.map(renderCard)}</div>
              )}
            </section>
          )}

          {(sourceFilter === 'all' || sourceFilter === 'ml_dqn_integrated') && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <BrainCircuit className="h-4 w-4 text-earthy-accent" />
                <h2 className="text-base font-display font-bold text-ink">
                  Machine-Learning Replenishment Recommendations ({mlRecommendations.length})
                </h2>
              </div>
              {mlRecommendations.length === 0 ? (
                <p className="text-xs text-ink-muted glass-card p-4">
                  No ML recommendations generated yet. Run the Integrated Optimization pipeline to generate new recommendations.
                </p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{mlRecommendations.map(renderCard)}</div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Product-Level Stock Status Monitoring */}
      {!loading && !error && products.length > 0 && (
        <div className="glass-card p-6">
          <div className="flex items-center gap-2 mb-4">
            <Package className="h-4 w-4 text-warm-gold" />
            <h2 className="text-base font-display font-bold text-ink">
              Product-Level Stock Monitoring ({products.length} SKUs)
            </h2>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="glass-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Product</th>
                  <th>Stock</th>
                  <th>Reorder Level</th>
                  <th>Safety Stock</th>
                  <th>Stock Status</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono font-semibold text-earthy-accent">{p.sku}</td>
                    <td className="font-medium text-ink">{p.name}</td>
                    <td className="font-mono font-bold tabular-nums">{p.current_stock}</td>
                    <td className="font-mono tabular-nums">{p.reorder_level}</td>
                    <td className="font-mono tabular-nums">{p.safety_stock}</td>
                    <td><StatusBadge status={p.stock_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      <Modal
        open={Boolean(confirmItem)}
        onClose={() => setConfirmItem(null)}
        title="Confirm Replenishment Recommendation"
        subtitle={confirmItem ? `${confirmItem.product_name} (${confirmItem.sku}) — Requires explicit approval` : ''}
      >
        {confirmItem && (
          <form onSubmit={handleConfirm} className="space-y-4">
            <div className="p-3 glass-subpanel border-[var(--accent-primary)]/30 text-xs text-ink-secondary">
              Confirming creates a <strong>Draft Purchase Order</strong> for review without silently altering operational stock.
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Replenishment Quantity</label>
              <input
                type="number"
                min="1"
                required
                value={overrideQty}
                onChange={(e) => setOverrideQty(e.target.value)}
                className="glass-input font-mono"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer text-ink-secondary">
              <input
                type="checkbox"
                checked={createPO}
                onChange={(e) => setCreatePO(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--accent-primary)]"
              />
              Create Draft Purchase Order automatically upon confirmation
            </label>

            {createPO && (
              <div>
                <label className="block text-xs font-semibold mb-1">Supplier</label>
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="glass-input">
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">Confirmation Notes</label>
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Approved after manual stock verification" className="glass-input" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <InteractiveButton type="button" variant="glass" onClick={() => setConfirmItem(null)}>Cancel</InteractiveButton>
              <InteractiveButton type="submit" loading={submitting}>Confirm Replenishment</InteractiveButton>
            </div>
          </form>
        )}
      </Modal>
    </PageTransition>
  )
}
