import React, { useCallback, useEffect, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Activity, AlertTriangle, CheckCircle2, Cpu, Download, FileCheck2, Play, Sparkles, XCircle } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiDownload, apiFetch } from '@/lib/api'
import { formatChartDateLabel, formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { ChartCard, useChartTheme } from '@/components/ui/ChartCard'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface XGBoostStatus {
  mode: string
  artifacts_loaded: boolean
  model_path: string
  preprocessor_path: string
  status_message: string
  recorded_research_metrics: {
    model_name: string
    mae: number
    rmse: number
    wape_pct: number
    notes: string
  }
  expected_schema: Array<{ name: string; dtype: string; description: string }>
}

interface ForecastPoint {
  date: string
  actual_demand: number
  predicted_demand: number
  lower_bound: number
  upper_bound: number
}

interface ForecastResult {
  run_id: number
  mode: string
  artifacts_loaded: boolean
  product_label: string
  horizon_days: number
  schema_compatible: boolean
  compatibility_message: string
  summary: {
    mean_predicted_demand: number
    total_predicted_demand: number
    peak_predicted_demand: number
  }
  series: ForecastPoint[]
}

interface ForecastHistoryRow {
  id: number
  product_label: string
  horizon_days: number
  mode_label: string
  schema_compatible: boolean
  compatibility_message: string
  series: ForecastPoint[]
  created_at: string
}

interface SchemaValidationResult {
  compatible: boolean
  row_count: number
  detected_columns: string[]
  missing_columns: string[]
  type_errors: string[]
  explanation: string
}

export function DemandForecastingPage() {
  const { activeStore } = useAuth()
  const toast = useToast()
  const chartTheme = useChartTheme()

  const [status, setStatus] = useState<XGBoostStatus | null>(null)
  const [products, setProducts] = useState<Array<{ id: number; name: string; sku: string }>>([])
  const [history, setHistory] = useState<ForecastHistoryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [selectedProdId, setSelectedProdId] = useState('')
  const [horizonDays, setHorizonDays] = useState('14')
  const [useResearchSample, setUseResearchSample] = useState(true)
  const [running, setRunning] = useState(false)
  const [forecast, setForecast] = useState<ForecastResult | null>(null)

  // Schema validation upload
  const [validatingFile, setValidatingFile] = useState(false)
  const [schemaCheck, setSchemaCheck] = useState<SchemaValidationResult | null>(null)

  const loadInitial = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [st, hist] = await Promise.all([
        apiFetch<XGBoostStatus>('/api/ml/xgboost/status'),
        apiFetch<ForecastHistoryRow[]>(
          `/api/ml/xgboost/history${activeStore ? `?store_id=${activeStore.id}` : ''}`,
        ),
      ])
      setStatus(st)
      setHistory(hist)
      if (activeStore) {
        const prodRes = await apiFetch<{ items: Array<{ id: number; name: string; sku: string }> }>(
          `/api/products?store_id=${activeStore.id}&page_size=200`,
        )
        setProducts(prodRes.items)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load forecasting module')
    } finally {
      setLoading(false)
    }
  }, [activeStore])

  useEffect(() => {
    loadInitial()
  }, [loadInitial])

  const handleRunForecast = async (e: React.FormEvent) => {
    e.preventDefault()
    setRunning(true)
    try {
      const res = await apiFetch<ForecastResult>('/api/ml/xgboost/forecast', {
        method: 'POST',
        body: JSON.stringify({
          store_id: activeStore?.id || null,
          product_id: selectedProdId ? Number(selectedProdId) : null,
          product_label: selectedProdId ? undefined : 'Research Retail Benchmark SKU-R01',
          horizon_days: Number(horizonDays),
          use_research_sample: useResearchSample,
        }),
      })
      setForecast(res)
      toast.success(`Forecast generated (${res.mode})`, `${res.horizon_days}-day trajectory saved to history.`)
      const hist = await apiFetch<ForecastHistoryRow[]>(
        `/api/ml/xgboost/history${activeStore ? `?store_id=${activeStore.id}` : ''}`,
      )
      setHistory(hist)
    } catch (err: unknown) {
      toast.error('Forecast failed', err instanceof Error ? err.message : undefined)
    } finally {
      setRunning(false)
    }
  }

  const handleSchemaUpload = async (file: File | undefined) => {
    if (!file) return
    setValidatingFile(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await apiFetch<SchemaValidationResult>('/api/ml/xgboost/validate-schema', {
        method: 'POST',
        body: fd,
      })
      setSchemaCheck(res)
      if (res.compatible) {
        toast.success('Schema compatible', res.explanation)
      } else {
        toast.warning('Schema incompatible', 'See missing/invalid feature details below.')
      }
    } catch (err: unknown) {
      toast.error('Schema check failed', err instanceof Error ? err.message : undefined)
    } finally {
      setValidatingFile(false)
    }
  }

  if (loading) return <LoadingSkeleton />
  if (error || !status) return <ErrorState message={error || 'Unable to load XGBoost module'} onRetry={loadInitial} />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="XGBoost Demand Forecasting"
        description="Predict future SKU demand using historical time-series features. Recorded research metrics are displayed alongside explicit artifact/demo-mode status."
        badge={<StatusBadge status={status.mode} label={status.mode === 'DEMO_MODE' ? 'DEMO MODE (No Local Artifacts)' : 'Artifact-Backed XGBoost'} />}
      />

      {/* Honest Demo Mode / Artifact Status Banner */}
      <div
        className="glass-card p-4 border-l-4 flex items-start gap-3"
        style={{
          borderLeftColor: status.artifacts_loaded ? 'var(--badge-success-text)' : 'var(--badge-warning-text)',
          backgroundColor: status.artifacts_loaded ? 'var(--badge-success-bg)' : 'var(--badge-warning-bg)',
        }}
      >
        <AlertTriangle className={`h-5 w-5 shrink-0 mt-0.5 ${status.artifacts_loaded ? 'text-earthy-sage' : 'text-warm-gold'}`} />
        <div className="text-xs leading-relaxed">
          <p className="font-bold text-ink">{status.status_message}</p>
          <p className="text-ink-muted mt-1">
            {status.recorded_research_metrics.notes}
          </p>
        </div>
      </div>

      {/* Recorded Research Metrics (Strictly Labelled) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-card-hover p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-earthy-accent">
            Recorded Research Metric
          </div>
          <div className="text-xs text-ink-muted mt-1">Mean Absolute Error (MAE)</div>
          <div className="text-3xl font-display font-extrabold text-ink mt-1 font-mono tabular-nums">
            {status.recorded_research_metrics.mae}
          </div>
        </div>
        <div className="glass-card-hover p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-earthy-accent">
            Recorded Research Metric
          </div>
          <div className="text-xs text-ink-muted mt-1">Root Mean Squared Error (RMSE)</div>
          <div className="text-3xl font-display font-extrabold text-ink mt-1 font-mono tabular-nums">
            {status.recorded_research_metrics.rmse}
          </div>
        </div>
        <div className="glass-card-hover p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-earthy-accent">
            Recorded Research Metric
          </div>
          <div className="text-xs text-ink-muted mt-1">Weighted Absolute % Error (WAPE)</div>
          <div className="text-3xl font-display font-extrabold text-ink mt-1 font-mono tabular-nums">
            {status.recorded_research_metrics.wape_pct}%
          </div>
        </div>
      </div>

      {/* Run Forecast + Schema Validator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleRunForecast} className="lg:col-span-7 glass-card p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-display font-bold text-ink">
            <Activity className="h-4 w-4 text-earthy-accent" />
            Generate Demand Forecast
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Target Product / Benchmark</label>
              <select value={selectedProdId} onChange={(e) => setSelectedProdId(e.target.value)} className="glass-input text-xs">
                <option value="">Research Retail Benchmark SKU-R01</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Forecast Horizon (Days)</label>
              <select value={horizonDays} onChange={(e) => setHorizonDays(e.target.value)} className="glass-input text-xs">
                <option value="7">7 Days</option>
                <option value="14">14 Days</option>
                <option value="21">21 Days</option>
                <option value="30">30 Days</option>
                <option value="37">37 Days (Research Period)</option>
              </select>
            </div>
          </div>

          <div className="p-3 glass-subpanel space-y-2 text-xs text-ink-secondary">
            <label className="flex items-center gap-2 cursor-pointer font-medium">
              <input
                type="radio"
                checked={useResearchSample}
                onChange={() => setUseResearchSample(true)}
                className="accent-[var(--accent-primary)]"
              />
              Use Research Feature Schema (lag_1, lag_7, rolling_mean_7, calendar &amp; price)
            </label>
            <label className="flex items-center gap-2 cursor-pointer font-medium">
              <input
                type="radio"
                checked={!useResearchSample}
                onChange={() => setUseResearchSample(false)}
                className="accent-[var(--accent-primary)]"
              />
              Inspect Operational Store History Compatibility (keeps research model separate)
            </label>
          </div>

          <InteractiveButton type="submit" loading={running}>
            <Play className="h-4 w-4" />
            Run Demand Forecast
          </InteractiveButton>
        </form>

        {/* Feature Schema Compatibility Validator */}
        <div className="lg:col-span-5 glass-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-ink">
              <FileCheck2 className="h-4 w-4 text-warm-gold" />
              Dataset Feature Schema Validator
            </div>
            <InteractiveButton
              type="button"
              variant="glass"
              onClick={() => apiDownload('/api/ml/xgboost/sample-csv', 'inventra_xgboost_sample_schema.csv')}
              className="py-1 px-2.5 text-[11px]"
            >
              <Download className="h-3.5 w-3.5" />
              Sample CSV
            </InteractiveButton>
          </div>
          <p className="text-xs text-ink-muted">
            Upload a CSV file to verify whether it contains the required feature columns before model execution.
          </p>
          <input
            type="file"
            accept=".csv"
            disabled={validatingFile}
            onChange={(e) => handleSchemaUpload(e.target.files?.[0])}
            className="text-xs text-ink-secondary file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-[var(--accent-primary)] file:text-[#FFFBF5] hover:file:opacity-90 cursor-pointer"
          />

          {schemaCheck && (
            <div
              className="p-3.5 rounded-xl border text-xs space-y-1.5"
              style={{
                backgroundColor: schemaCheck.compatible ? 'var(--badge-success-bg)' : 'var(--badge-danger-bg)',
                borderColor: schemaCheck.compatible ? 'var(--badge-success-border)' : 'var(--badge-danger-border)',
                color: schemaCheck.compatible ? 'var(--badge-success-text)' : 'var(--badge-danger-text)',
              }}
            >
              <div className="font-bold flex items-center gap-1.5">
                {schemaCheck.compatible ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                {schemaCheck.compatible ? 'Compatible Schema' : 'Incompatible Schema Detected'}
              </div>
              <p>{schemaCheck.explanation}</p>
              {schemaCheck.missing_columns.length > 0 && (
                <div className="font-mono text-[11px]">Missing: {schemaCheck.missing_columns.join(', ')}</div>
              )}
            </div>
          )}

          <div className="text-[11px] text-ink-muted">
            Required columns:{' '}
            <span className="font-mono text-ink-secondary">
              {status.expected_schema.map((s) => s.name).join(', ')}
            </span>
          </div>
        </div>
      </div>

      {/* Model Information & Feature Schema Contract */}
      <div className="glass-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-display font-bold text-ink">
            <Cpu className="h-4 w-4 text-earthy-accent" />
            Model Information &amp; Input Schema Specification
          </div>
          <span className="text-xs font-mono text-ink-muted">
            {status.recorded_research_metrics.model_name}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 glass-subpanel">
            <div className="text-[10px] uppercase tracking-wider text-ink-muted">Model Artifact Path</div>
            <div className="font-mono text-[11px] text-ink mt-0.5 break-all">{status.model_path}</div>
          </div>
          <div className="p-3 glass-subpanel">
            <div className="text-[10px] uppercase tracking-wider text-ink-muted">Preprocessor Pipeline Path</div>
            <div className="font-mono text-[11px] text-ink mt-0.5 break-all">{status.preprocessor_path}</div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="glass-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Expected Type</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {status.expected_schema.map((f) => (
                <tr key={f.name}>
                  <td className="font-mono font-semibold text-earthy-accent">{f.name}</td>
                  <td className="font-mono text-ink-muted">{f.dtype}</td>
                  <td className="text-ink-secondary">{f.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Forecast Chart & Result Table */}
      {forecast && (
        <div className="space-y-5">
          <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-warm-gold" />
              <span className="text-xs font-semibold text-ink-secondary">{forecast.compatibility_message}</span>
            </div>
            <StatusBadge status={forecast.mode} />
          </div>

          <ChartCard
            title={`Actual vs Predicted Demand — ${forecast.product_label}`}
            subtitle={`${forecast.horizon_days}-day horizon | Mean Predicted: ${forecast.summary.mean_predicted_demand} units/day | Total: ${forecast.summary.total_predicted_demand} units`}
          >
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={forecast.series}>
                <defs>
                  <linearGradient id="xgbBand" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={chartTheme.secondaryStroke} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={chartTheme.secondaryStroke} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
                <XAxis dataKey="date" tickFormatter={formatChartDateLabel} tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
                <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
                <Tooltip contentStyle={chartTheme.tooltipStyle} labelFormatter={(l) => formatChartDateLabel(String(l))} />
                <Legend wrapperStyle={{ fontSize: 11, color: chartTheme.tickColor }} />
                <Area type="monotone" dataKey="upper_bound" name="Upper MAE Band" stroke="transparent" fill="url(#xgbBand)" />
                <Line type="monotone" dataKey="actual_demand" name="Actual / Reference Demand" stroke={chartTheme.tertiaryStroke} strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="predicted_demand" name="Predicted Demand" stroke={chartTheme.secondaryStroke} strokeWidth={2.8} />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>

          <div className="glass-card p-6">
            <h3 className="text-sm font-display font-bold text-ink mb-3">
              Forecast Output Table ({forecast.mode})
            </h3>
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Actual / Baseline</th>
                    <th>Predicted Demand</th>
                    <th>Lower Band</th>
                    <th>Upper Band</th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {forecast.series.map((pt) => (
                    <tr key={pt.date}>
                      <td>{formatChartDateLabel(pt.date)}</td>
                      <td>{pt.actual_demand}</td>
                      <td className="font-bold text-earthy-accent">{pt.predicted_demand}</td>
                      <td className="text-ink-muted">{pt.lower_bound}</td>
                      <td className="text-ink-muted">{pt.upper_bound}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Forecast History */}
      <div className="glass-card p-6">
        <h3 className="text-base font-display font-bold text-ink mb-3">
          Forecast Run History (Click a run to inspect)
        </h3>
        {history.length === 0 ? (
          <p className="text-xs text-ink-muted">No forecast runs recorded yet. Click "Run Demand Forecast" above.</p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {history.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => {
                  const preds = h.series.map((s) => s.predicted_demand)
                  const totalP = preds.reduce((a, b) => a + b, 0)
                  setForecast({
                    run_id: h.id,
                    mode: h.mode_label,
                    artifacts_loaded: h.mode_label === 'ARTIFACT_MODEL',
                    product_label: h.product_label,
                    horizon_days: h.horizon_days,
                    schema_compatible: h.schema_compatible,
                    compatibility_message: h.compatibility_message,
                    summary: {
                      mean_predicted_demand: preds.length ? Number((totalP / preds.length).toFixed(2)) : 0,
                      total_predicted_demand: Number(totalP.toFixed(2)),
                      peak_predicted_demand: preds.length ? Math.max(...preds) : 0,
                    },
                    series: h.series,
                  })
                  toast.info('Loaded historical forecast', `${h.product_label} (${h.horizon_days} days)`)
                }}
                className="w-full text-left p-3 glass-subpanel hover:border-glass-hover flex flex-wrap items-center justify-between gap-2 text-xs transition-all"
              >
                <div>
                  <div className="font-semibold text-ink">{h.product_label}</div>
                  <div className="text-[11px] text-ink-muted">
                    Horizon: {h.horizon_days}d · Schema compatible: {h.schema_compatible ? 'Yes' : 'No'} · {formatDateTime(h.created_at)}
                  </div>
                </div>
                <StatusBadge status={h.mode_label} />
              </button>
            ))}
          </div>
        )}
      </div>
    </PageTransition>
  )
}
