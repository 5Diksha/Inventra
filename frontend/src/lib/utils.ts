import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Centralized INVENTRA India-Localized Formatting Utilities
 * - Currency: Indian Rupees (₹ / INR) with Indian numbering system (lakhs/crores via en-IN)
 * - Dates: Strict DD-MM-YYYY formatting
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatCurrency(value: number | string | null | undefined, _currency = 'INR'): string {
  const num = Number(value ?? 0)
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0)
}

export function formatNumber(value: number | string | null | undefined, decimals = 0): string {
  const num = Number(value ?? 0)
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(num) ? num : 0)
}

function parseDateSafe(value: string | Date | null | undefined): Date | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const raw = String(value).trim()
  const ddmmyyyy = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/)
  if (ddmmyyyy) {
    const dt = new Date(Number(ddmmyyyy[3]), Number(ddmmyyyy[2]) - 1, Number(ddmmyyyy[1]))
    return Number.isNaN(dt.getTime()) ? null : dt
  }
  const yyyymmdd = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (yyyymmdd) {
    const dt = new Date(Number(yyyymmdd[1]), Number(yyyymmdd[2]) - 1, Number(yyyymmdd[3]))
    return Number.isNaN(dt.getTime()) ? null : dt
  }
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const d = parseDateSafe(value)
  if (!d) return String(value)
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}-${mm}-${yyyy}`
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const d = parseDateSafe(value)
  if (!d) return String(value)
  const timePart = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
  return `${formatDate(d)}, ${timePart}`
}

export function formatChartDateLabel(value: string | null | undefined): string {
  if (!value) return ''
  const raw = String(value).trim()
  if (/^\d{4}-\d{2}$/.test(raw)) {
    const [yr, mo] = raw.split('-')
    return `${mo}-${yr}`
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw) || /^\d{2}-\d{2}-\d{4}$/.test(raw)) {
    return formatDate(raw)
  }
  return raw
}
