import { useCallback, useEffect, useState } from 'react'
import { Download, FileSpreadsheet, FileText, Filter } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiDownload, apiFetch } from '@/lib/api'
import { formatCurrency, formatNumber } from '@/lib/utils'

const MONETARY_REPORT_KEYS = new Set([
  'total_cost_valuation',
  'total_retail_valuation',
  'potential_gross_margin',
  'total_revenue',
  'total_spend',
  'total_supplier_spend',
  'Cost Price',
  'Unit Price',
  'Retail Price',
  'Cost Valuation',
  'Retail Valuation',
  'Potential Margin',
  'Total Amount',
  'Gross Revenue',
  'Est. Profit',
  'Total Spend',
])
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/States'

const REPORT_TYPES = [
  { id: 'inventory', label: 'Inventory Report' },
  { id: 'sales', label: 'Sales Report' },
  { id: 'purchases', label: 'Purchase Order Report' },
  { id: 'low_stock', label: 'Low-Stock Report' },
  { id: 'product_performance', label: 'Product Performance' },
  { id: 'supplier', label: 'Supplier Report' },
  { id: 'valuation', label: 'Inventory Valuation' },
]

interface ReportData {
  report_type: string
  store_name: string
  store_code: string
  currency: string
  generated_at: string
  columns: string[]
  rows: Array<Record<string, string | number>>
  summary: Record<string, string | number>
}

interface FilterMeta {
  categories: string[]
  products: Array<{ id: number; name: string; sku: string }>
}

export function ReportsPage() {
  const { stores, activeStore } = useAuth()
  const toast = useToast()

  const [reportStoreId, setReportStoreId] = useState<number | undefined>(activeStore?.id)
  const [reportType, setReportType] = useState('inventory')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [category, setCategory] = useState('all')
  const [productId, setProductId] = useState('')

  const [meta, setMeta] = useState<FilterMeta>({ categories: [], products: [] })
  const [report, setReport] = useState<ReportData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)

  useEffect(() => {
    if (activeStore?.id) setReportStoreId(activeStore.id)
  }, [activeStore?.id])

  const effectiveStoreId = reportStoreId || activeStore?.id
  const effectiveStoreObj = stores.find((s) => s.id === effectiveStoreId) || activeStore

  const buildParams = useCallback(() => {
    const p = new URLSearchParams({ report_type: reportType })
    if (effectiveStoreId) p.set('store_id', String(effectiveStoreId))
    if (dateFrom) p.set('date_from', dateFrom)
    if (dateTo) p.set('date_to', dateTo)
    if (category !== 'all') p.set('category', category)
    if (productId) p.set('product_id', productId)
    return p
  }, [reportType, effectiveStoreId, dateFrom, dateTo, category, productId])

  useEffect(() => {
    if (!effectiveStoreId) return
    apiFetch<{ items: Array<{ id: number; name: string; sku: string }>; categories: string[] }>(
      `/api/products?store_id=${effectiveStoreId}&page_size=200`,
    )
      .then((res) => setMeta({ categories: res.categories, products: res.items }))
      .catch(() => {})
  }, [effectiveStoreId])

  const loadReport = useCallback(async () => {
    if (!effectiveStoreId) return
    setLoading(true)
    setError(null)
    try {
      const data = await apiFetch<ReportData>(`/api/reports?${buildParams().toString()}`)
      setReport(data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to generate report')
    } finally {
      setLoading(false)
    }
  }, [effectiveStoreId, buildParams])

  useEffect(() => {
    loadReport()
  }, [loadReport])

  const handleExport = async (fmt: 'csv' | 'pdf') => {
    if (!effectiveStoreObj) return
    setExporting(fmt)
    try {
      await apiDownload(
        `/api/reports/export/${fmt}?${buildParams().toString()}`,
        `inventra_${reportType}_${effectiveStoreObj.code}.${fmt}`,
      )
      toast.success(`Exported ${fmt.toUpperCase()}`, `${reportType.replace('_', ' ')} report downloaded.`)
    } catch (err: unknown) {
      toast.error('Export failed', err instanceof Error ? err.message : undefined)
    } finally {
      setExporting(null)
    }
  }

  if (!activeStore) return <EmptyState title="No active store" description="Select a store to view and export reports." />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Reports & Business Exports"
        description={`Generate verifiable database reports for ${activeStore.name} and export cleanly to CSV or formatted PDF.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <InteractiveButton variant="glass" loading={exporting === 'csv'} onClick={() => handleExport('csv')}>
              <FileSpreadsheet className="h-4 w-4 text-earthy-sage" />
              Export CSV
            </InteractiveButton>
            <InteractiveButton variant="primary" loading={exporting === 'pdf'} onClick={() => handleExport('pdf')}>
              <Download className="h-4 w-4" />
              Export PDF
            </InteractiveButton>
          </div>
        }
      />

      {/* Report Type Selector Pills */}
      <div className="flex flex-wrap gap-2">
        {REPORT_TYPES.map((rt) => (
          <button
            key={rt.id}
            type="button"
            onClick={() => setReportType(rt.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all border ${
              reportType === rt.id
                ? 'border-[var(--btn-primary-border)] shadow-glass-sm'
                : 'glass-panel text-ink-secondary hover:border-glass-hover'
            }`}
            style={
              reportType === rt.id
                ? {
                    backgroundImage: 'linear-gradient(135deg, var(--btn-primary-from), var(--btn-primary-to))',
                    color: '#FFFBF5',
                  }
                : undefined
            }
          >
            {rt.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="glass-card p-4">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-earthy-accent mb-3">
          <Filter className="h-3.5 w-3.5" />
          Report Filters
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Store</label>
            <select
              value={effectiveStoreId || ''}
              onChange={(e) => {
                setReportStoreId(Number(e.target.value))
                setProductId('')
                setCategory('all')
              }}
              className="glass-input py-2 text-xs"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Category</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="glass-input py-2 text-xs">
              <option value="all">All Categories</option>
              {meta.categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Product</label>
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className="glass-input py-2 text-xs">
              <option value="">All Products</option>
              {meta.products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Date From</label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="glass-input py-2 text-xs" />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Date To</label>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="glass-input py-2 text-xs" />
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error || !report ? (
        <ErrorState message={error || 'Report unavailable'} onRetry={loadReport} />
      ) : (
        <div className="space-y-4">
          {/* Summary KPI strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {Object.entries(report.summary).map(([key, val]) => (
              <div key={key} className="glass-card-hover p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  {key.replace(/_/g, ' ')}
                </div>
                <div className="text-xl font-display font-extrabold text-ink mt-1 font-mono tabular-nums">
                  {typeof val === 'number'
                    ? MONETARY_REPORT_KEYS.has(key)
                      ? formatCurrency(val)
                      : formatNumber(val)
                    : String(val)}
                </div>
              </div>
            ))}
          </div>

          {report.rows.length === 0 ? (
            <EmptyState
              title="No matching records"
              description="Adjust your date or product filters to generate report rows."
              icon={<FileText className="h-6 w-6" />}
            />
          ) : (
            <div className="glass-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="glass-table">
                  <thead>
                    <tr>
                      {report.columns.map((col) => (
                        <th key={col} className="whitespace-nowrap">{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row, idx) => (
                      <tr key={idx}>
                        {report.columns.map((col) => {
                          const cellVal = row[col]
                          const formattedCell =
                            typeof cellVal === 'number' && MONETARY_REPORT_KEYS.has(col)
                              ? formatCurrency(cellVal)
                              : typeof cellVal === 'number'
                                ? formatNumber(cellVal)
                                : String(cellVal ?? '—')
                          return (
                            <td key={col} className="whitespace-nowrap font-mono tabular-nums text-[11px]">
                              {formattedCell}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </PageTransition>
  )
}
