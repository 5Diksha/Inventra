import React, { useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, UploadCloud, XCircle } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiDownload, apiFetch } from '@/lib/api'
import { formatCurrency, formatNumber } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { EmptyState } from '@/components/ui/States'

interface PreviewResponse {
  import_type: 'products' | 'opening_inventory'
  filename: string
  total_rows: number
  valid_count: number
  rejected_count: number
  missing_columns: string[]
  columns_detected: string[]
  valid_rows: Array<Record<string, unknown>>
  rejected_rows: Array<{ row_number: number; raw: Record<string, string>; reason: string }>
}

interface CommitResponse {
  import_type: string
  imported_count: number
  skipped_count: number
  errors: string[]
  message: string
}

export function CsvImportPage() {
  const { activeStore, refreshStores } = useAuth()
  const toast = useToast()

  const [importType, setImportType] = useState<'products' | 'opening_inventory'>('products')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [preview, setPreview] = useState<PreviewResponse | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [commitResult, setCommitResult] = useState<CommitResponse | null>(null)

  const exportRejectedCsv = () => {
    if (!preview || preview.rejected_rows.length === 0) return
    const headers = ['row_number', 'sku', 'rejection_reason', 'raw_data']
    const lines = [headers.join(',')]
    for (const r of preview.rejected_rows) {
      const rawJson = JSON.stringify(r.raw).replace(/"/g, '""')
      const reasonEsc = r.reason.replace(/"/g, '""')
      const skuEsc = String(r.raw.sku || '').replace(/"/g, '""')
      lines.push(`${r.row_number},"${skuEsc}","${reasonEsc}","${rawJson}"`)
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `inventra_rejected_${preview.import_type}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeStore || !selectedFile) return
    setPreviewing(true)
    setPreviewError(null)
    setCommitResult(null)
    try {
      const formData = new FormData()
      formData.append('store_id', String(activeStore.id))
      formData.append('import_type', importType)
      formData.append('file', selectedFile)

      const res = await apiFetch<PreviewResponse>('/api/csv-import/preview', {
        method: 'POST',
        body: formData,
      })
      setPreview(res)
      if (res.rejected_count > 0) {
        toast.warning('Validation completed with warnings', `${res.valid_count} valid, ${res.rejected_count} rejected row(s).`)
      } else {
        toast.success('CSV validated cleanly', `${res.valid_count} row(s) ready to commit.`)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Preview failed'
      setPreviewError(msg)
      toast.error('Preview failed', msg)
    } finally {
      setPreviewing(false)
    }
  }

  const handleCommit = async () => {
    if (!activeStore || !preview || preview.valid_count === 0) return
    setCommitting(true)
    try {
      const res = await apiFetch<CommitResponse>('/api/csv-import/commit', {
        method: 'POST',
        body: JSON.stringify({
          store_id: activeStore.id,
          import_type: preview.import_type,
          valid_rows: preview.valid_rows,
        }),
      })
      setCommitResult(res)
      setPreview(null)
      setSelectedFile(null)
      toast.success('Import committed', res.message)
      await refreshStores()
    } catch (err: unknown) {
      toast.error('Commit failed and rolled back', err instanceof Error ? err.message : undefined)
    } finally {
      setCommitting(false)
    }
  }

  if (!activeStore) return <EmptyState title="No active store" description="Select a store before importing CSV data." />

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Transactional CSV Import"
        description={`Validate, preview, and safely import product catalogs or opening stock balances into ${activeStore.name}. Existing SKUs and active stock are protected against unintentional overwrites.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <InteractiveButton
              variant="glass"
              onClick={() => apiDownload('/api/csv-import/sample?import_type=products', 'inventra_sample_products.csv')}
            >
              <Download className="h-4 w-4" />
              Products Template
            </InteractiveButton>
            <InteractiveButton
              variant="glass"
              onClick={() => apiDownload('/api/csv-import/sample?import_type=opening_inventory', 'inventra_sample_opening_inventory.csv')}
            >
              <Download className="h-4 w-4" />
              Opening Stock Template
            </InteractiveButton>
          </div>
        }
      />

      {/* Import Form */}
      <form onSubmit={handlePreview} className="glass-card p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => {
              setImportType('products')
              setPreview(null)
              setCommitResult(null)
            }}
            className={`p-4 rounded-2xl border text-left transition-all ${
              importType === 'products'
                ? 'border-[var(--accent-primary)] bg-[var(--glass-bg-elevated)] shadow-glass-sm'
                : 'border-glass hover:border-glass-hover'
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-display font-bold text-ink">
              <FileSpreadsheet className="h-4 w-4 text-earthy-accent" />
              1. Product Catalog CSV Import
            </div>
            <p className="text-xs text-ink-muted mt-1">
              Required columns: <code className="font-mono">sku, name, category, unit_price, cost_price</code> (+ optional reorder_level, safety_stock, opening_stock, supplier_name, hsn_code, gst_rate_pct).
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportType('opening_inventory')
              setPreview(null)
              setCommitResult(null)
            }}
            className={`p-4 rounded-2xl border text-left transition-all ${
              importType === 'opening_inventory'
                ? 'border-[var(--warm-gold)] bg-[var(--glass-bg-elevated)] shadow-glass-sm'
                : 'border-glass hover:border-glass-hover'
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-display font-bold text-ink">
              <FileSpreadsheet className="h-4 w-4 text-warm-gold" />
              2. Opening Inventory CSV Import
            </div>
            <p className="text-xs text-ink-muted mt-1">
              Required columns: <code className="font-mono">sku, opening_stock</code> (+ optional notes). Only applies to existing SKUs with zero prior stock.
            </p>
          </button>
        </div>

        <div className="border-2 border-dashed border-glass rounded-2xl p-8 text-center">
          <UploadCloud className="h-10 w-10 text-earthy-accent mx-auto mb-3" />
          <p className="text-sm font-semibold text-ink">
            {selectedFile ? `Selected: ${selectedFile.name}` : 'Select a .csv file to validate and preview'}
          </p>
          <p className="text-xs text-ink-muted mt-1 mb-4">UTF-8 CSV files up to 5MB. Preview runs before any database write.</p>
          <input
            type="file"
            accept=".csv"
            onChange={(e) => {
              setSelectedFile(e.target.files?.[0] || null)
              setPreview(null)
              setCommitResult(null)
            }}
            className="text-xs text-ink-secondary file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-primary)] file:text-[#FFFBF5] hover:file:opacity-90 cursor-pointer"
          />
        </div>

        <div className="flex justify-end">
          <InteractiveButton type="submit" disabled={!selectedFile} loading={previewing}>
            Validate &amp; Preview CSV
          </InteractiveButton>
        </div>
      </form>

      {previewError && (
        <div
          className="glass-card p-4 border-l-4 text-xs flex items-center gap-2"
          style={{
            borderLeftColor: 'var(--badge-danger-text)',
            backgroundColor: 'var(--badge-danger-bg)',
            color: 'var(--badge-danger-text)',
          }}
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{previewError}</span>
        </div>
      )}

      {/* Preview Output */}
      {preview && (
        <div className="glass-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-display font-bold text-ink">
                Import Validation Summary — {preview.filename}
              </h3>
              <p className="text-xs text-ink-muted">
                Total Rows: {preview.total_rows} · Valid Rows: <span className="text-earthy-sage font-bold">{preview.valid_count}</span> · Rejected Rows:{' '}
                <span className="text-terracotta font-bold">{preview.rejected_count}</span>
              </p>
            </div>
            <InteractiveButton disabled={preview.valid_count === 0} loading={committing} onClick={handleCommit}>
              <CheckCircle2 className="h-4 w-4" />
              Confirm &amp; Commit {preview.valid_count} Valid Row(s)
            </InteractiveButton>
          </div>

          {preview.missing_columns.length > 0 && (
            <div
              className="p-4 rounded-xl border text-xs flex items-center gap-2"
              style={{
                backgroundColor: 'var(--badge-danger-bg)',
                borderColor: 'var(--badge-danger-border)',
                color: 'var(--badge-danger-text)',
              }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Missing required columns: <span className="font-mono font-bold">{preview.missing_columns.join(', ')}</span>
            </div>
          )}

          {preview.rejected_rows.length > 0 && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-terracotta flex items-center gap-1.5">
                  <XCircle className="h-4 w-4" />
                  Rejected Rows ({preview.rejected_count})
                </h4>
                <InteractiveButton type="button" variant="glass" onClick={exportRejectedCsv} className="py-1 px-2.5 text-[11px]">
                  <Download className="h-3.5 w-3.5" />
                  Download Error Report CSV
                </InteractiveButton>
              </div>
              <div
                className="overflow-x-auto max-h-64 overflow-y-auto rounded-xl border"
                style={{ borderColor: 'var(--badge-danger-border)' }}
              >
                <table className="glass-table">
                  <thead
                    style={{
                      backgroundColor: 'var(--badge-danger-bg)',
                      color: 'var(--badge-danger-text)',
                    }}
                  >
                    <tr>
                      <th>Row #</th>
                      <th>SKU</th>
                      <th>Row Values</th>
                      <th>Rejection Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rejected_rows.map((r, i) => (
                      <tr key={i}>
                        <td className="font-mono tabular-nums">{r.row_number}</td>
                        <td className="font-mono">{r.raw.sku || '—'}</td>
                        <td className="font-mono text-[11px] text-ink-muted max-w-xs truncate">
                          {Object.entries(r.raw).map(([k, v]) => `${k}=${v || '""'}`).join(' · ')}
                        </td>
                        <td className="text-terracotta">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {preview.valid_rows.length > 0 && (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-earthy-sage mb-2 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                Valid Rows Ready to Import ({preview.valid_count})
              </h4>
              <div
                className="overflow-x-auto max-h-64 overflow-y-auto rounded-xl border"
                style={{ borderColor: 'var(--badge-success-border)' }}
              >
                <table className="glass-table">
                  <thead
                    style={{
                      backgroundColor: 'var(--badge-success-bg)',
                      color: 'var(--badge-success-text)',
                    }}
                  >
                    <tr>
                      <th>Row #</th>
                      <th>SKU</th>
                      <th>Name</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.valid_rows.map((r, i) => (
                      <tr key={i}>
                        <td className="font-mono tabular-nums">{String(r.row_number)}</td>
                        <td className="font-mono font-bold text-ink">{String(r.sku)}</td>
                        <td className="text-ink">{String(r.name || r.product_name || '')}</td>
                        <td className="font-mono tabular-nums text-ink-muted">
                          {preview.import_type === 'products'
                            ? `Cat: ${r.category} | Cost: ${formatCurrency(Number(r.cost_price))} | Retail: ${formatCurrency(Number(r.unit_price))} | Opening: ${formatNumber(Number(r.opening_stock))}`
                            : `Opening Stock: ${formatNumber(Number(r.opening_stock))}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Commit Result */}
      {commitResult && (
        <div
          className="glass-card p-6 border space-y-2"
          style={{
            borderColor: 'var(--badge-success-border)',
            backgroundColor: 'var(--badge-success-bg)',
          }}
        >
          <div className="flex items-center gap-2 text-earthy-sage font-display font-bold text-base">
            <CheckCircle2 className="h-5 w-5" />
            Import Completed Successfully
          </div>
          <p className="text-xs text-ink-secondary">{commitResult.message}</p>
          <p className="text-xs font-mono text-ink-muted">
            Imported: {commitResult.imported_count} · Skipped: {commitResult.skipped_count}
          </p>
        </div>
      )}
    </PageTransition>
  )
}
