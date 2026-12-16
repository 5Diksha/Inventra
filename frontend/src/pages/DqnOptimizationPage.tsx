import React, { useCallback, useEffect, useState } from 'react'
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
import { AlertTriangle, Cpu, Play, Sliders } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { ChartCard, useChartTheme } from '@/components/ui/ChartCard'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface DQNStatus {
  mode: string
  artifacts_loaded: boolean
  status_message: string
  config: {
    agent_name: string
    training_episodes: number
    state_dim: number
    action_dim: number
    available_actions: number[]
    lead_time: number
    safety_stock: number
    random_seed: number
    best_checkpoint_episode: number
    state_features: string[]
  }
  training_curve: Array<{
    episode: number
    episode_cost: number
    mean_reward: number
    fulfilment_pct: number
    is_best_checkpoint: boolean
  }>
}

interface DQNResult {
  run_id: number
  mode: string
  artifacts_loaded: boolean
  notice: string
  state: {
    available_stock: number
    pending_orders: number
    forecasted_demand: number
    demand_std: number
    lead_time: number
    safety_stock: number
    inventory_position: number
    lead_time_demand_estimate: number
  }
  recommended_action_qty: number
  estimated_total_cost: number
  expected_fulfilment_pct: number
  action_evaluations: Array<{
    action_qty: number
    holding_cost: number
    stockout_cost: number
    ordering_cost: number
    estimated_total_cost: number
    simulated_reward: number
    q_value: number
    expected_fulfilment_pct: number
    is_recommended: boolean
  }>
  baseline_comparison: Array<{
    policy: string
    order_qty: number
    estimated_cost: number
    fulfilment_pct: number
  }>
}

interface DQNHistoryItem {
  id: number
  product_label: string
  run_kind: string
  mode_label: string
  recommended_action_qty: number
  estimated_total_cost: number
  expected_fulfilment_pct: number
  explanation: string
  created_at: string
}

export function DqnOptimizationPage() {
  const { activeStore } = useAuth()
  const toast = useToast()
  const chartTheme = useChartTheme()

  const [status, setStatus] = useState<DQNStatus | null>(null)
  const [storeProducts, setStoreProducts] = useState<Array<{ id: number; name: string; sku: string }>>([])
  const [selectedProductId, setSelectedProductId] = useState('')
  const [history, setHistory] = useState<DQNHistoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [stateForm, setStateForm] = useState({
    available_stock: '180',
    pending_orders: '250',
    forecasted_demand: '295',
    demand_std: '48',
    lead_time: '3',
    safety_stock: '100',
  })
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<DQNResult | null>(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [st, hist] = await Promise.all([
        apiFetch<DQNStatus>('/api/ml/dqn/status'),
        apiFetch<DQNHistoryItem[]>('/api/ml/dqn/history?run_kind=dqn_only'),
      ])
      setStatus(st)
      setHistory(hist)
      if (activeStore) {
        const prodRes = await apiFetch<{ items: Array<{ id: number; name: string; sku: string }> }>(
          `/api/products?store_id=${activeStore.id}&page_size=200`,
        )
        setStoreProducts(prodRes.items)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load DQN optimizer')
    } finally {
      setLoading(false)
    }
  }, [activeStore])

  const prefillFromProduct = async (prodId: string) => {
    setSelectedProductId(prodId)
    if (!prodId) return
    try {
      const ps = await apiFetch<{
        available_stock: number
        pending_orders: number
        lead_time: number
        safety_stock: number
        name: string
      }>(`/api/ml/dqn/product-state/${prodId}`)
      setStateForm((prev) => ({
        ...prev,
        available_stock: String(ps.available_stock),
        pending_orders: String(ps.pending_orders),
        lead_time: String(ps.lead_time),
        safety_stock: String(ps.safety_stock),
      }))
      toast.info('State vector prefilled', `Loaded live stock (${ps.available_stock}) & pending PO units (${ps.pending_orders}) for ${ps.name}.`)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault()
    setRunning(true)
    try {
      const res = await apiFetch<DQNResult>('/api/ml/dqn/optimize', {
        method: 'POST',
        body: JSON.stringify({
          store_id: activeStore?.id || null,
          product_id: selectedProductId ? Number(selectedProductId) : null,
          available_stock: Number(stateForm.available_stock),
          pending_orders: Number(stateForm.pending_orders),
          forecasted_demand: Number(stateForm.forecasted_demand),
          demand_std: Number(stateForm.demand_std),
          lead_time: Number(stateForm.lead_time),
          safety_stock: Number(stateForm.safety_stock),
        }),
      })
      setResult(res)
      toast.success(`DQN Evaluation Complete (${res.mode})`, `Recommended order: ${res.recommended_action_qty} units.`)
      const hist = await apiFetch<DQNHistoryItem[]>('/api/ml/dqn/history?run_kind=dqn_only')
      setHistory(hist)
    } catch (err: unknown) {
      toast.error('Optimization failed', err instanceof Error ? err.message : undefined)
    } finally {
      setRunning(false)
    }
  }

  if (loading) return <LoadingSkeleton />
  if (error || !status) return <ErrorState message={error || 'DQN module unavailable'} onRetry={loadAll} />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="DQN Replenishment Optimization"
        description="Evaluate a 6-dimensional inventory state against the discrete 7-action replenishment space [0..1500] and compare holding, ordering, and stockout penalties."
        badge={<StatusBadge status={status.mode} label={status.mode === 'DEMO_MODE' ? 'DEMO MODE (Simulator Fallback)' : 'Artifact-Backed DQN (Ep. 120)'} />}
      />

      {/* Honest Demo / Artifact Banner */}
      <div
        className="glass-card p-4 border-l-4 flex items-start gap-3"
        style={{ borderLeftColor: status.artifacts_loaded ? 'var(--accent-sage)' : 'var(--accent-gold)' }}
      >
        <AlertTriangle className={`h-5 w-5 shrink-0 mt-0.5 ${status.artifacts_loaded ? 'text-earthy-sage' : 'text-warm-gold'}`} />
        <p className="text-xs leading-relaxed font-medium text-ink-secondary">{status.status_message}</p>
      </div>

      {/* Recorded DQN Configuration Grid */}
      <div className="glass-card p-5">
        <div className="flex items-center gap-2 text-sm font-display font-bold text-ink mb-4">
          <Cpu className="h-4 w-4 text-earthy-accent" />
          Recorded DQN Architecture &amp; Training Parameters
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
          <div className="p-3 glass-subpanel">
            <div className="text-[10px] text-ink-muted">Episodes</div>
            <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">{status.config.training_episodes}</div>
          </div>
          <div className="p-3 glass-subpanel">
            <div className="text-[10px] text-ink-muted">State Dim</div>
            <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">{status.config.state_dim}</div>
          </div>
          <div className="p-3 glass-subpanel">
            <div className="text-[10px] text-ink-muted">Action Dim</div>
            <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">{status.config.action_dim}</div>
          </div>
          <div className="p-3 glass-subpanel">
            <div className="text-[10px] text-ink-muted">Lead Time</div>
            <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">{status.config.lead_time} days</div>
          </div>
          <div className="p-3 glass-subpanel">
            <div className="text-[10px] text-ink-muted">Safety Stock</div>
            <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">{status.config.safety_stock}</div>
          </div>
          <div className="p-3 glass-subpanel">
            <div className="text-[10px] text-ink-muted">Seed</div>
            <div className="font-mono font-bold text-base tabular-nums mt-0.5 text-ink">{status.config.random_seed}</div>
          </div>
          <div className="p-3 glass-subpanel col-span-2" style={{ borderColor: 'rgba(194, 150, 72, 0.42)' }}>
            <div className="text-[10px] text-warm-gold font-semibold">Best Checkpoint</div>
            <div className="font-mono font-bold text-base text-earthy-accent mt-0.5 tabular-nums">
              Episode {status.config.best_checkpoint_episode}
            </div>
          </div>
        </div>
        <div className="mt-3 text-[11px] text-ink-muted font-mono">
          Action Space: [{status.config.available_actions.join(', ')}]
        </div>
      </div>

      {/* State Input + Policy Evaluation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleEvaluate} className="lg:col-span-5 glass-card p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-display font-bold text-ink">
            <Sliders className="h-4 w-4 text-warm-gold" />
            6-Dim Inventory State Vector
          </div>

          {storeProducts.length > 0 && (
            <div>
              <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                Prefill State from Store Product (Optional)
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => prefillFromProduct(e.target.value)}
                className="glass-input py-1.5 text-xs"
              >
                <option value="">Manual State Simulation</option>
                {storeProducts.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1">1. Available Stock</label>
              <input type="number" min="0" required value={stateForm.available_stock} onChange={(e) => setStateForm({ ...stateForm, available_stock: e.target.value })} className="glass-input font-mono text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">2. Pending Orders</label>
              <input type="number" min="0" required value={stateForm.pending_orders} onChange={(e) => setStateForm({ ...stateForm, pending_orders: e.target.value })} className="glass-input font-mono text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">3. Daily Demand Forecast</label>
              <input type="number" min="0" step="0.1" required value={stateForm.forecasted_demand} onChange={(e) => setStateForm({ ...stateForm, forecasted_demand: e.target.value })} className="glass-input font-mono text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">4. Demand Std Dev</label>
              <input type="number" min="0" step="0.1" required value={stateForm.demand_std} onChange={(e) => setStateForm({ ...stateForm, demand_std: e.target.value })} className="glass-input font-mono text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">5. Lead Time (Days)</label>
              <input type="number" min="1" max="30" required value={stateForm.lead_time} onChange={(e) => setStateForm({ ...stateForm, lead_time: e.target.value })} className="glass-input font-mono text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">6. Safety Stock</label>
              <input type="number" min="0" required value={stateForm.safety_stock} onChange={(e) => setStateForm({ ...stateForm, safety_stock: e.target.value })} className="glass-input font-mono text-xs" />
            </div>
          </div>

          <InteractiveButton type="submit" loading={running} className="w-full">
            <Play className="h-4 w-4" />
            Evaluate Replenishment Policy
          </InteractiveButton>
        </form>

        {/* Training Curve */}
        <ChartCard
          title="Recorded 200-Episode Training Convergence"
          subtitle="Episode inventory cost & fulfilment % (Best checkpoint: Episode 120)"
          className="lg:col-span-7"
        >
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={status.training_curve}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="episode" tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <YAxis yAxisId="left" tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: chartTheme.tickColor }} domain={[40, 100]} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line yAxisId="left" type="monotone" dataKey="episode_cost" name="Episode Cost" stroke={chartTheme.secondaryStroke} strokeWidth={2.5} />
              <Line yAxisId="right" type="monotone" dataKey="fulfilment_pct" name="Fulfilment %" stroke={chartTheme.sageStroke} strokeWidth={2.5} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Action Evaluation Result */}
      {result && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="glass-card p-5" style={{ borderColor: 'rgba(194, 150, 72, 0.45)', background: 'var(--glass-elevated)' }}>
              <div className="text-xs text-warm-gold font-semibold">Recommended Order Qty</div>
              <div className="text-3xl font-display font-extrabold text-ink mt-1 font-mono tabular-nums">
                {result.recommended_action_qty} units
              </div>
              <div className="mt-1"><StatusBadge status={result.mode} /></div>
            </div>
            <div className="glass-card p-5">
              <div className="text-xs text-ink-muted">Inventory Position</div>
              <div className="text-2xl font-display font-bold mt-1 font-mono tabular-nums text-ink">{result.state.inventory_position}</div>
              <div className="text-[11px] text-ink-muted">Stock + Pending Orders</div>
            </div>
            <div className="glass-card p-5">
              <div className="text-xs text-ink-muted">Estimated Cycle Cost</div>
              <div className="text-2xl font-display font-bold mt-1 font-mono tabular-nums text-ink">{formatCurrency(result.estimated_total_cost)}</div>
              <div className="text-[11px] text-ink-muted">Holding + Ordering + Shortage</div>
            </div>
            <div className="glass-card p-5">
              <div className="text-xs text-ink-muted">Expected Fulfilment</div>
              <div className="text-2xl font-display font-bold text-earthy-sage mt-1 font-mono tabular-nums">{result.expected_fulfilment_pct}%</div>
              <div className="text-[11px] text-ink-muted">Lead-time demand est: {result.state.lead_time_demand_estimate}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <ChartCard title="Cost & Penalty Across All 7 Actions" subtitle="Holding, ordering, and stockout cost per discrete order action">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={result.action_evaluations}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
                  <XAxis dataKey="action_qty" tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
                  <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
                  <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} formatter={(v: number) => formatCurrency(v)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="holding_cost" stackId="a" name="Holding (₹)" fill={chartTheme.primaryStroke} />
                  <Bar dataKey="ordering_cost" stackId="a" name="Ordering (₹)" fill={chartTheme.goldStroke} />
                  <Bar dataKey="stockout_cost" stackId="a" name="Stockout (₹)" fill={chartTheme.secondaryStroke} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Policy Baseline Comparison (Current State)" subtitle="Estimated total cost vs baselines for the evaluated state">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={result.baseline_comparison}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
                  <XAxis dataKey="policy" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
                  <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
                  <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} formatter={(v: number) => formatCurrency(v)} />
                  <Bar dataKey="estimated_cost" name="Estimated Cost (₹)" radius={[6, 6, 0, 0]}>
                    {result.baseline_comparison.map((_, idx) => (
                      <Cell key={idx} fill={idx === 0 ? chartTheme.sageStroke : idx === 1 ? chartTheme.primaryStroke : chartTheme.secondaryStroke} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <ChartCard title="Reward / Q-Value Scoring Across 7 Actions" subtitle="Higher score indicates lower expected penalty" className="lg:col-span-5">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={result.action_evaluations}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
                  <XAxis dataKey="action_qty" tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
                  <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
                  <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
                  <Bar dataKey="q_value" name="Q-Value / Reward" radius={[5, 5, 0, 0]}>
                    {result.action_evaluations.map((a, idx) => (
                      <Cell key={idx} fill={a.is_recommended ? chartTheme.goldStroke : chartTheme.tertiaryStroke} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <div className="lg:col-span-7 glass-card p-5 overflow-x-auto">
              <h3 className="text-sm font-display font-bold text-ink mb-3">
                7-Action Cost &amp; Fulfilment Breakdown
              </h3>
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Action Qty</th>
                    <th>Holding</th>
                    <th>Ordering</th>
                    <th>Stockout</th>
                    <th>Total Cost</th>
                    <th>Fulfilment</th>
                    <th>Q-Value</th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {result.action_evaluations.map((a) => (
                    <tr key={a.action_qty} style={a.is_recommended ? { background: 'var(--table-row-hover)', fontWeight: 700 } : undefined}>
                      <td>
                        {a.action_qty} {a.is_recommended ? '★' : ''}
                      </td>
                      <td>{formatCurrency(a.holding_cost)}</td>
                      <td>{formatCurrency(a.ordering_cost)}</td>
                      <td>{formatCurrency(a.stockout_cost)}</td>
                      <td>{formatCurrency(a.estimated_total_cost)}</td>
                      <td>{a.expected_fulfilment_pct}%</td>
                      <td>{a.q_value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Optimization History */}
      <div className="glass-card p-6">
        <h3 className="text-base font-display font-bold text-ink mb-3">DQN Optimization History</h3>
        {history.length === 0 ? (
          <p className="text-xs text-ink-muted">No DQN evaluations run yet.</p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {history.map((h) => (
              <div key={h.id} className="p-3 glass-subpanel flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-ink">
                    Action: <span className="font-mono text-earthy-accent">{h.recommended_action_qty} units</span> · Fulfilment {h.expected_fulfilment_pct}%
                  </div>
                  <div className="text-[11px] text-ink-muted">{h.explanation} · {formatDateTime(h.created_at)}</div>
                </div>
                <StatusBadge status={h.mode_label} />
              </div>
            ))}
          </div>
        )}
      </div>
    </PageTransition>
  )
}
