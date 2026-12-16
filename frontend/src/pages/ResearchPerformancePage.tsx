import { useEffect, useState } from 'react'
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
import { Award, BarChart3, CheckCircle2, FlaskConical, Info } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { formatCurrency, formatNumber } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { AnimatedNumber, AnimatedProgressBar, PageTransition } from '@/components/ui/MotionPrimitives'
import { ChartCard, useChartTheme } from '@/components/ui/ChartCard'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface ResearchPerformanceData {
  summary: {
    experimental_period_days: number
    disclaimer: string
    dqn: {
      label: string
      total_cost: number
      stockouts: number
      fulfilment_pct: number
      total_ordered: number
      quantity_received: number
      ending_inventory: number
      pending_quantity: number
      average_inventory: number
    }
    forecast_baseline: {
      label: string
      total_cost: number
      stockouts: number
      fulfilment_pct: number
    }
    no_replenishment_baseline: {
      label: string
      total_cost: number
      stockouts: number
      fulfilment_pct: number
    }
  }
  xgboost_metrics: { mae: number; rmse: number; wape_pct: number }
  dqn_config: {
    training_episodes: number
    state_dim: number
    action_dim: number
    available_actions: number[]
    lead_time: number
    safety_stock: number
    random_seed: number
    best_checkpoint_episode: number
  }
  trajectories_37_day: Array<{
    day: string
    day_num: number
    dqn_inventory: number
    forecast_inventory: number
    no_replenishment_inventory: number
    dqn_order_qty: number
    forecast_order_qty: number
    dqn_stockouts: number
    forecast_stockouts: number
    no_replenishment_stockouts: number
    dqn_cumulative_cost: number
    forecast_cumulative_cost: number
    no_replenishment_cumulative_cost: number
  }>
  comparison_cards: Array<{
    policy: string
    total_cost: number
    stockouts: number
    fulfilment_pct: number
  }>
}

export function ResearchPerformancePage() {
  const [data, setData] = useState<ResearchPerformanceData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const chartTheme = useChartTheme()

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<ResearchPerformanceData>('/api/ml/research/performance')
      setData(res)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load research benchmarks')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  if (loading) return <LoadingSkeleton />
  if (error || !data) return <ErrorState message={error || 'Research metrics unavailable'} onRetry={load} />

  const { dqn, forecast_baseline: fc, no_replenishment_baseline: nr } = data.summary

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Research Evaluation & 37-Day Benchmark"
        description="Recorded simulation performance comparing the trained DQN replenishment policy (Episode 120 checkpoint) against Forecast-Only and No-Replenishment baselines."
        badge={<StatusBadge status="ARTIFACT_MODEL" label={`${data.summary.experimental_period_days}-Day Recorded Simulation`} />}
      />

      {/* Simulation Setup Disclaimer */}
      <div className="glass-card p-4 border-l-4 flex items-start gap-3" style={{ borderLeftColor: 'var(--accent-gold)' }}>
        <FlaskConical className="h-5 w-5 text-warm-gold shrink-0 mt-0.5" />
        <div className="text-xs text-ink-secondary leading-relaxed">
          <strong>Experimental Scope Disclosure:</strong> {data.summary.disclaimer}
        </div>
      </div>

      {/* Policy Comparison Hero Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="glass-card-hover p-6" style={{ borderColor: 'rgba(194, 150, 72, 0.45)', background: 'var(--glass-elevated)' }}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-warm-gold">Proposed RL Policy</span>
            <Award className="h-5 w-5 text-warm-gold" />
          </div>
          <h3 className="text-lg font-display font-bold text-ink mt-1">{dqn.label}</h3>
          <div className="mt-4 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Inventory Cost</span>
              <span className="font-mono font-bold text-ink">{formatCurrency(dqn.total_cost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Stockouts</span>
              <span className="font-mono font-bold text-earthy-sage">{formatNumber(dqn.stockouts)} units</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Demand Fulfilment</span>
              <span className="font-mono font-bold text-warm-gold">{dqn.fulfilment_pct}%</span>
            </div>
            <AnimatedProgressBar value={dqn.fulfilment_pct} colorClass="from-[#647B57] to-[#C29648]" />
          </div>
        </div>

        <div className="glass-card-hover p-6">
          <span className="text-xs font-bold uppercase tracking-wider text-earthy-accent">Baseline 1</span>
          <h3 className="text-lg font-display font-bold text-ink mt-1">{fc.label}</h3>
          <div className="mt-4 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Inventory Cost</span>
              <span className="font-mono font-bold text-ink">{formatCurrency(fc.total_cost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Stockouts</span>
              <span className="font-mono font-bold text-warm-gold">{formatNumber(fc.stockouts)} units</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Demand Fulfilment</span>
              <span className="font-mono font-bold text-ink">{fc.fulfilment_pct}%</span>
            </div>
            <AnimatedProgressBar value={fc.fulfilment_pct} colorClass="from-[#C39A6B] to-[#7C5234]" />
          </div>
        </div>

        <div className="glass-card-hover p-6">
          <span className="text-xs font-bold uppercase tracking-wider text-terracotta">Baseline 2</span>
          <h3 className="text-lg font-display font-bold text-ink mt-1">{nr.label}</h3>
          <div className="mt-4 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Inventory Cost</span>
              <span className="font-mono font-bold text-terracotta">{formatCurrency(nr.total_cost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Stockouts</span>
              <span className="font-mono font-bold text-terracotta">{formatNumber(nr.stockouts)} units</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Demand Fulfilment</span>
              <span className="font-mono font-bold text-terracotta">{nr.fulfilment_pct}%</span>
            </div>
            <AnimatedProgressBar value={nr.fulfilment_pct} colorClass="from-[#B66448] to-[#8D4630]" />
          </div>
        </div>
      </div>

      {/* Detailed DQN 37-Day Operational Breakdown */}
      <div className="glass-card p-5">
        <div className="flex items-center gap-2 text-sm font-display font-bold text-ink mb-4">
          <CheckCircle2 className="h-4 w-4 text-earthy-sage" />
          Recorded 37-Day DQN Operational Telemetry
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3.5 glass-subpanel">
            <div className="text-[11px] text-ink-muted">Total Ordered</div>
            <div className="text-xl font-display font-bold font-mono tabular-nums mt-0.5 text-ink"><AnimatedNumber value={dqn.total_ordered} /></div>
          </div>
          <div className="p-3.5 glass-subpanel">
            <div className="text-[11px] text-ink-muted">Quantity Received</div>
            <div className="text-xl font-display font-bold font-mono tabular-nums mt-0.5 text-ink"><AnimatedNumber value={dqn.quantity_received} /></div>
          </div>
          <div className="p-3.5 glass-subpanel">
            <div className="text-[11px] text-ink-muted">Ending Inventory</div>
            <div className="text-xl font-display font-bold font-mono tabular-nums mt-0.5 text-ink"><AnimatedNumber value={dqn.ending_inventory} /></div>
          </div>
          <div className="p-3.5 glass-subpanel">
            <div className="text-[11px] text-ink-muted">Pending Transit</div>
            <div className="text-xl font-display font-bold font-mono tabular-nums text-warm-gold mt-0.5"><AnimatedNumber value={dqn.pending_quantity} /></div>
          </div>
          <div className="p-3.5 glass-subpanel">
            <div className="text-[11px] text-ink-muted">Average Inventory</div>
            <div className="text-xl font-display font-bold font-mono tabular-nums mt-0.5 text-ink"><AnimatedNumber value={dqn.average_inventory} decimals={2} /></div>
          </div>
          <div className="p-3.5 glass-subpanel">
            <div className="text-[11px] text-ink-muted">Total Stockouts</div>
            <div className="text-xl font-display font-bold font-mono tabular-nums text-earthy-sage mt-0.5"><AnimatedNumber value={dqn.stockouts} /></div>
          </div>
        </div>
      </div>

      {/* 3 Comparison Bar Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <ChartCard title="Total Inventory Cost Comparison" subtitle="Lower is better (37-day simulation)">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.comparison_cards}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="policy" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} formatter={(v: number) => formatCurrency(v)} />
              <Bar dataKey="total_cost" name="Total Cost" radius={[6, 6, 0, 0]}>
                <Cell fill={chartTheme.sageStroke} />
                <Cell fill={chartTheme.primaryStroke} />
                <Cell fill={chartTheme.secondaryStroke} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Stockout Units Comparison" subtitle="Unmet demand units over 37 days">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.comparison_cards}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="policy" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Bar dataKey="stockouts" name="Stockout Units" radius={[6, 6, 0, 0]}>
                <Cell fill={chartTheme.sageStroke} />
                <Cell fill={chartTheme.goldStroke} />
                <Cell fill={chartTheme.secondaryStroke} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Demand Fulfilment (%)" subtitle="Higher is better (target >= 95%)">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.comparison_cards}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="policy" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Bar dataKey="fulfilment_pct" name="Fulfilment %" radius={[6, 6, 0, 0]}>
                <Cell fill={chartTheme.sageStroke} />
                <Cell fill={chartTheme.primaryStroke} />
                <Cell fill={chartTheme.secondaryStroke} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* 37-Day Daily Inventory Levels + Replenishment Quantities */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard title="37-Day Inventory Level Trajectory" subtitle="DQN vs Forecast Baseline vs No-Replenishment">
          <ResponsiveContainer width="100%" height={270}>
            <LineChart data={data.trajectories_37_day}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: chartTheme.tickColor }} interval={5} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="dqn_inventory" name="DQN Inventory" stroke={chartTheme.sageStroke} strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="forecast_inventory" name="Forecast Baseline" stroke={chartTheme.primaryStroke} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="no_replenishment_inventory" name="No-Replenishment" stroke={chartTheme.secondaryStroke} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="37-Day Replenishment Order Quantities" subtitle="Discrete order batches triggered across the experimental horizon">
          <ResponsiveContainer width="100%" height={270}>
            <BarChart data={data.trajectories_37_day}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: chartTheme.tickColor }} interval={5} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="dqn_order_qty" name="DQN Order Qty" fill={chartTheme.primaryStroke} radius={[4, 4, 0, 0]} />
              <Bar dataKey="forecast_order_qty" name="Forecast Baseline Qty" fill={chartTheme.tertiaryStroke} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Cumulative Cost & Daily Stockout Trajectories */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard title="37-Day Cumulative Inventory Cost Progression" subtitle="Recorded cost trajectory across all three benchmark policies">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data.trajectories_37_day}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: chartTheme.tickColor }} interval={5} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} formatter={(v: number) => formatCurrency(v)} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="dqn_cumulative_cost" name="DQN Cumulative (₹)" stroke={chartTheme.sageStroke} strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="forecast_cumulative_cost" name="Forecast Baseline (₹)" stroke={chartTheme.primaryStroke} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="no_replenishment_cumulative_cost" name="No-Replenishment (₹)" stroke={chartTheme.secondaryStroke} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="37-Day Daily Stockout Events" subtitle="Daily unmet units across the 37-day evaluation window">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.trajectories_37_day}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: chartTheme.tickColor }} interval={5} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="dqn_stockouts" name="DQN Stockouts" fill={chartTheme.sageStroke} />
              <Bar dataKey="forecast_stockouts" name="Forecast Stockouts" fill={chartTheme.goldStroke} />
              <Bar dataKey="no_replenishment_stockouts" name="No-Replenishment" fill={chartTheme.secondaryStroke} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Methodology Note */}
      <div className="glass-card p-5 flex items-start gap-3 text-xs text-ink-muted">
        <Info className="h-4 w-4 text-warm-gold shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-ink">Simulation Configuration:</span>{' '}
          Period = {data.summary.experimental_period_days} days · DQN Episodes = {data.dqn_config.training_episodes} · Best Checkpoint = Episode {data.dqn_config.best_checkpoint_episode} · Lead Time = {data.dqn_config.lead_time} days · Safety Stock = {data.dqn_config.safety_stock} · Random Seed = {data.dqn_config.random_seed}.
          <BarChart3 className="inline h-3.5 w-3.5 ml-2 mr-1 text-earthy-accent" />
          Evaluated strictly within the recorded simulation environment.
        </div>
      </div>
    </PageTransition>
  )
}
