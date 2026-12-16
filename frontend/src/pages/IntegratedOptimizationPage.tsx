import React, { useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CheckCircle2, GitMerge, Play, ShieldAlert, Sparkles } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatChartDateLabel, formatCurrency, formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { ChartCard, useChartTheme } from '@/components/ui/ChartCard'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { EmptyState } from '@/components/ui/States'

interface IntegratedResponse {
  optimization_run_id: number
  mode: string
  research_vs_operational_notice: string
  product: {
    id: number
    sku: string
    name: string
    category: string
    current_stock: number
    pending_orders: number
    reorder_level: number
    safety_stock: number
    supplier_id: number | null
    supplier_name: string | null
    lead_time_days: number
  }
  workflow_steps: Array<{ step: number; title: string; status: string; detail: string }>
  forecast: {
    mode: string
    summary: { mean_predicted_demand: number; total_predicted_demand: number }
    series: Array<{ date: string; actual_demand: number; predicted_demand: number }>
  }
  dqn: {
    mode: string
    recommended_action_qty: number
    estimated_total_cost: number
    expected_fulfilment_pct: number
    state_vector: number[]
    baseline_comparison: Array<{ policy: string; order_qty: number; estimated_cost: number; fulfilment_pct: number }>
  }
  diagnostics: {
    inventory_position: number
    lead_time_demand: number
    coverage_days: number
    stockout_risk: string
    explanation: string
  }
}

export function IntegratedOptimizationPage() {
  const { activeStore } = useAuth()
  const toast = useToast()
  const chartTheme = useChartTheme()

  const [products, setProducts] = useState<Array<{ id: number; name: string; sku: string; current_stock: number }>>([])
  const [suppliers, setSuppliers] = useState<Array<{ id: number; name: string }>>([])

  const [productId, setProductId] = useState('')
  const [horizonDays, setHorizonDays] = useState('14')
  const [useResearchDataset, setUseResearchDataset] = useState(true)

  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<IntegratedResponse | null>(null)

  const [orderQty, setOrderQty] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [createDraftPO, setCreateDraftPO] = useState(true)
  const [confirmNotes, setConfirmNotes] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [confirmedMsg, setConfirmedMsg] = useState<string | null>(null)
  const [history, setHistory] = useState<
    Array<{
      id: number
      product_label: string
      mode_label: string
      recommended_action_qty: number
      estimated_total_cost: number
      expected_fulfilment_pct: number
      confirmed: boolean
      linked_po_id: number | null
      created_at: string
    }>
  >([])

  const loadHistory = () => {
    apiFetch<typeof history>('/api/ml/dqn/history?run_kind=integrated')
      .then(setHistory)
      .catch(() => {})
  }

  useEffect(() => {
    loadHistory()
  }, [])

  useEffect(() => {
    if (!activeStore) return
    Promise.all([
      apiFetch<{ items: Array<{ id: number; name: string; sku: string; current_stock: number }> }>(
        `/api/products?store_id=${activeStore.id}&page_size=200`,
      ),
      apiFetch<Array<{ id: number; name: string }>>(`/api/suppliers?store_id=${activeStore.id}`),
    ])
      .then(([pRes, sRes]) => {
        setProducts(pRes.items)
        setSuppliers(sRes)
        if (pRes.items[0]) setProductId(String(pRes.items[0].id))
        if (sRes[0]) setSupplierId(String(sRes[0].id))
      })
      .catch(() => {})
  }, [activeStore])

  const handleRunPipeline = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeStore) return
    setRunning(true)
    setConfirmedMsg(null)
    try {
      const res = await apiFetch<IntegratedResponse>('/api/ml/integrated/run', {
        method: 'POST',
        body: JSON.stringify({
          store_id: activeStore.id,
          product_id: productId ? Number(productId) : null,
          horizon_days: Number(horizonDays),
          use_research_dataset: useResearchDataset,
        }),
      })
      setResult(res)
      setOrderQty(String(res.dqn.recommended_action_qty))
      if (res.product.supplier_id) setSupplierId(String(res.product.supplier_id))
      toast.success('9-Step Pipeline Executed', `Review recommendation (${res.dqn.recommended_action_qty} units) before confirming.`)
      loadHistory()
    } catch (err: unknown) {
      toast.error('Pipeline failed', err instanceof Error ? err.message : undefined)
    } finally {
      setRunning(false)
    }
  }

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeStore || !result) return
    setConfirming(true)
    try {
      const conf = await apiFetch<{ message: string; linked_po_number: string | null }>('/api/ml/integrated/confirm', {
        method: 'POST',
        body: JSON.stringify({
          optimization_run_id: result.optimization_run_id,
          store_id: activeStore.id,
          product_id: result.product.id,
          order_quantity: Number(orderQty),
          create_draft_po: createDraftPO,
          supplier_id: supplierId ? Number(supplierId) : null,
          notes: confirmNotes || undefined,
        }),
      })
      setConfirmedMsg(conf.message)
      toast.success('Operational Action Recorded', conf.message)
      loadHistory()
    } catch (err: unknown) {
      toast.error('Confirmation failed', err instanceof Error ? err.message : undefined)
    } finally {
      setConfirming(false)
    }
  }

  if (!activeStore) return <EmptyState title="No active store" description="Select a store to run integrated optimization." />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Integrated Forecast + RL Optimization"
        description={`Connect XGBoost demand forecasts with live ${activeStore.name} inventory state and DQN replenishment decisions — with mandatory shopkeeper confirmation before any operational PO is created.`}
        badge={result ? <StatusBadge status={result.mode} /> : undefined}
      />

      {/* Decoupling / Non-Retraining Honest Disclosure */}
      <div className="glass-card p-4 border-l-4 flex items-start gap-3" style={{ borderLeftColor: 'var(--accent-gold)' }}>
        <ShieldAlert className="h-5 w-5 text-warm-gold shrink-0 mt-0.5" />
        <p className="text-xs text-ink-secondary leading-relaxed">
          <strong>Architecture Integrity Notice:</strong> Research datasets and operational shopkeeper databases remain cleanly decoupled.
          The XGBoost and DQN models are <strong>NOT</strong> automatically retrained on every shopkeeper transaction, and no Purchase Order or stock balance changes until you explicitly review and confirm.
        </p>
      </div>

      {/* Pipeline Trigger Form */}
      <form onSubmit={handleRunPipeline} className="glass-card p-6 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
        <div>
          <label className="block text-xs font-semibold mb-1">Operational Product</label>
          <select value={productId} onChange={(e) => setProductId(e.target.value)} className="glass-input text-xs">
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku}) — Stock: {p.current_stock}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Forecast Horizon</label>
          <select value={horizonDays} onChange={(e) => setHorizonDays(e.target.value)} className="glass-input text-xs">
            <option value="7">7 Days</option>
            <option value="14">14 Days</option>
            <option value="21">21 Days</option>
            <option value="37">37 Days</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Demand Input Context</label>
          <select
            value={useResearchDataset ? 'research' : 'operational'}
            onChange={(e) => setUseResearchDataset(e.target.value === 'research')}
            className="glass-input text-xs"
          >
            <option value="research">Validated Research Feature Input</option>
            <option value="operational">Operational SKU History Bridge</option>
          </select>
        </div>

        <InteractiveButton type="submit" loading={running} disabled={products.length === 0}>
          <Play className="h-4 w-4" />
          Execute 9-Step Pipeline
        </InteractiveButton>
      </form>

      {result && (
        <div className="space-y-6">
          {/* 9-Step Pipeline Visualizer */}
          <div className="glass-card p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 text-sm font-display font-bold text-ink">
                <GitMerge className="h-4 w-4 text-earthy-accent" />
                End-to-End Decision Pipeline Trace
              </div>
              <StatusBadge status={result.mode} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {result.workflow_steps.map((st) => {
                const isDone = st.status === 'completed' || Boolean(confirmedMsg)
                return (
                  <div
                    key={st.step}
                    className="p-3 glass-subpanel text-xs"
                    style={{
                      borderColor: isDone ? 'rgba(100, 123, 87, 0.35)' : 'rgba(194, 150, 72, 0.40)',
                    }}
                  >
                    <div className="flex items-center justify-between font-bold text-ink">
                      <span>Step {st.step}: {st.title}</span>
                      <CheckCircle2 className={`h-4 w-4 ${isDone ? 'text-earthy-sage' : 'text-warm-gold'}`} />
                    </div>
                    <p className="text-[11px] text-ink-muted mt-1">{st.detail}</p>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Diagnostics + Forecast Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 glass-card p-6 space-y-4">
              <h3 className="text-sm font-display font-bold text-ink flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-warm-gold" />
                Inventory Conditions &amp; Diagnostics
              </h3>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 glass-subpanel">
                  <div className="text-ink-muted">On-Hand / Pending</div>
                  <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">
                    {result.product.current_stock} / {result.product.pending_orders}
                  </div>
                </div>
                <div className="p-3 glass-subpanel">
                  <div className="text-ink-muted">Inventory Position</div>
                  <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">{result.diagnostics.inventory_position}</div>
                </div>
                <div className="p-3 glass-subpanel">
                  <div className="text-ink-muted">Estimated Coverage</div>
                  <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">{result.diagnostics.coverage_days} days</div>
                </div>
                <div className="p-3 glass-subpanel">
                  <div className="text-ink-muted">Stockout Risk</div>
                  <div className="font-bold text-base mt-0.5 text-terracotta">{result.diagnostics.stockout_risk}</div>
                </div>
              </div>

              <div className="p-4 glass-subpanel" style={{ borderColor: 'rgba(194, 150, 72, 0.42)' }}>
                <div className="text-[11px] uppercase tracking-wider font-bold text-warm-gold">
                  DQN Recommended Order Quantity
                </div>
                <div className="text-2xl font-display font-extrabold text-ink font-mono tabular-nums mt-1">
                  {result.dqn.recommended_action_qty} units
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  Est. Cycle Cost: {formatCurrency(result.dqn.estimated_total_cost)} · Fulfilment: {result.dqn.expected_fulfilment_pct}%
                </div>
              </div>

              <p className="text-xs text-ink-secondary leading-relaxed">{result.diagnostics.explanation}</p>
            </div>

            <ChartCard
              title="Forecasted vs Reference Demand Signal"
              subtitle={`Mean daily demand ${result.forecast.summary.mean_predicted_demand} units passed to DQN environment`}
              className="lg:col-span-7"
            >
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={result.forecast.series}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
                  <XAxis dataKey="date" tickFormatter={formatChartDateLabel} tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
                  <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
                  <Tooltip contentStyle={chartTheme.tooltipStyle} labelFormatter={(l) => formatChartDateLabel(String(l))} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="actual_demand" name="Reference Demand" stroke={chartTheme.tertiaryStroke} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="predicted_demand" name="XGBoost Forecast" stroke={chartTheme.secondaryStroke} strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Baseline Comparison Chart & Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <ChartCard
              title="Integrated Policy vs Baselines (Estimated Cost)"
              subtitle="Compares recommended replenishment against forecast-heuristic and no-replenishment"
              className="lg:col-span-6"
            >
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={result.dqn.baseline_comparison}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
                  <XAxis dataKey="policy" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
                  <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
                  <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} formatter={(v: number) => formatCurrency(v)} />
                  <Bar dataKey="estimated_cost" name="Estimated Cost (₹)" radius={[6, 6, 0, 0]}>
                    {result.dqn.baseline_comparison.map((_, i) => (
                      <Cell key={i} fill={i === 0 ? chartTheme.sageStroke : i === 1 ? chartTheme.primaryStroke : chartTheme.secondaryStroke} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <div className="lg:col-span-6 glass-card p-5 overflow-x-auto">
              <h3 className="text-sm font-display font-bold text-ink mb-3">
                Policy Comparison &amp; Fulfilment Indicators
              </h3>
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Policy</th>
                    <th>Order Qty</th>
                    <th>Est. Cost</th>
                    <th>Fulfilment</th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {result.dqn.baseline_comparison.map((b, i) => (
                    <tr key={i} style={i === 0 ? { background: 'var(--table-row-hover)', fontWeight: 700 } : undefined}>
                      <td className="font-sans">{b.policy}</td>
                      <td>{b.order_qty}</td>
                      <td>{formatCurrency(b.estimated_cost)}</td>
                      <td>{b.fulfilment_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Step 8-9: Shopkeeper Review & Confirmation */}
          <div className="glass-card p-6" style={{ borderColor: 'rgba(179, 130, 83, 0.42)' }}>
            <h3 className="text-base font-display font-bold text-ink mb-1">
              Step 8 &amp; 9: Shopkeeper Review &amp; Operational Confirmation
            </h3>
            <p className="text-xs text-ink-muted mb-4">
              Review the recommended replenishment quantity and adjust if necessary for your store scale before creating a Draft Purchase Order.
            </p>

            {confirmedMsg ? (
              <div className="p-4 glass-subpanel text-sm font-semibold text-earthy-sage flex items-center gap-2" style={{ borderColor: 'rgba(100, 123, 87, 0.40)' }}>
                <CheckCircle2 className="h-5 w-5" />
                {confirmedMsg}
              </div>
            ) : (
              <form onSubmit={handleConfirm} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                <div>
                  <label className="block text-xs font-semibold mb-1">Confirmed Order Qty</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={orderQty}
                    onChange={(e) => setOrderQty(e.target.value)}
                    className="glass-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Supplier</label>
                  <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="glass-input text-xs">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Audit Note</label>
                  <input
                    type="text"
                    value={confirmNotes}
                    onChange={(e) => setConfirmNotes(e.target.value)}
                    placeholder="Confirmed via Integrated Flow"
                    className="glass-input text-xs"
                  />
                </div>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createDraftPO}
                      onChange={(e) => setCreateDraftPO(e.target.checked)}
                      className="rounded accent-[var(--accent-primary)]"
                    />
                    Create Draft PO upon confirm
                  </label>
                  <InteractiveButton type="submit" loading={confirming} className="w-full">
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm Recommendation
                  </InteractiveButton>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Integrated Optimization Run History */}
      <div className="glass-card p-6">
        <h3 className="text-base font-display font-bold text-ink mb-3">
          Integrated Optimization History
        </h3>
        {history.length === 0 ? (
          <p className="text-xs text-ink-muted">No integrated optimization runs recorded yet.</p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {history.map((h) => (
              <div key={h.id} className="p-3 glass-subpanel flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-ink">
                    {h.product_label} · Recommended: <span className="font-mono text-earthy-accent">{h.recommended_action_qty} units</span>
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    Est. Cost: {formatCurrency(h.estimated_total_cost)} · Fulfilment: {h.expected_fulfilment_pct}% · {formatDateTime(h.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={h.confirmed ? 'confirmed' : 'open'} label={h.confirmed ? (h.linked_po_id ? `Confirmed (PO #${h.linked_po_id})` : 'Confirmed') : 'Awaiting Review'} />
                  <StatusBadge status={h.mode_label} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </PageTransition>
  )
}
