import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AlertTriangle,
  Boxes,
  Filter,
  IndianRupee,
  Package,
  PackageX,
  RotateCcw,
  ShoppingCart,
  TrendingUp,
  Truck,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { apiFetch } from '@/lib/api'
import { formatChartDateLabel, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, KpiCard, PageTransition, staggerContainer } from '@/components/ui/MotionPrimitives'
import { ChartCard, useChartTheme } from '@/components/ui/ChartCard'
import { ErrorState, LoadingSkeleton } from '@/components/ui/States'
import { StatusBadge } from '@/components/ui/StatusBadge'

interface DashboardResponse {
  store: { id: number; name: string; code: string; currency: string }
  filter_options: {
    categories: string[]
    products: Array<{ id: number; name: string; sku: string }>
    suppliers: Array<{ id: number; name: string }>
  }
  kpis: {
    total_products: number
    total_inventory_value: number
    total_sales: number
    total_sales_count: number
    total_units_sold: number
    low_stock_products: number
    out_of_stock_products: number
    pending_purchase_orders: number
    recent_activity_count: number
  }
  recent_activity: Array<{
    id: number
    product_name: string
    sku: string
    movement_type: string
    quantity_change: number
    stock_after: number
    notes: string | null
    created_at: string
  }>
  charts: {
    daily_sales_trends: Array<{ date: string; revenue: number; units: number }>
    monthly_sales_trends: Array<{ month: string; revenue: number; units: number }>
    revenue_trends: Array<{ date: string; daily_revenue: number; cumulative_revenue: number }>
    stock_by_product: Array<{
      name: string
      sku: string
      current_stock: number
      reorder_level: number
      safety_stock: number
      cost_valuation: number
      retail_valuation: number
    }>
    category_distribution: Array<{ category: string; sku_count: number; total_units: number; valuation: number }>
    top_selling_products: Array<{ product_id: number; name: string; sku: string; units_sold: number; revenue: number }>
    purchase_order_status: Array<{ status: string; count: number; total_amount: number }>
    supplier_analysis: Array<{ supplier_id: number; name: string; product_count: number; po_count: number; total_spend: number; lead_time_days: number }>
  }
}

export function ShopkeeperDashboardPage() {
  const { stores, activeStore, switchActiveStore } = useAuth()
  const chartTheme = useChartTheme()

  const [selectedStoreId, setSelectedStoreId] = useState<number | undefined>(activeStore?.id)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [category, setCategory] = useState('all')
  const [productId, setProductId] = useState('')
  const [supplierId, setSupplierId] = useState('')

  const [data, setData] = useState<DashboardResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (activeStore?.id) setSelectedStoreId(activeStore.id)
  }, [activeStore?.id])

  const fetchDashboard = useCallback(async () => {
    if (!selectedStoreId && !activeStore?.id) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      const sid = selectedStoreId || activeStore?.id
      if (sid) params.set('store_id', String(sid))
      if (dateFrom) params.set('date_from', dateFrom)
      if (dateTo) params.set('date_to', dateTo)
      if (category && category !== 'all') params.set('category', category)
      if (productId) params.set('product_id', productId)
      if (supplierId) params.set('supplier_id', supplierId)

      const res = await apiFetch<DashboardResponse>(`/api/analytics/dashboard?${params.toString()}`)
      setData(res)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load store analytics')
    } finally {
      setLoading(false)
    }
  }, [selectedStoreId, activeStore?.id, dateFrom, dateTo, category, productId, supplierId])

  useEffect(() => {
    fetchDashboard()
  }, [fetchDashboard])

  const handleStoreSelect = async (newId: number) => {
    setSelectedStoreId(newId)
    setProductId('')
    setCategory('all')
    setSupplierId('')
    await switchActiveStore(newId)
  }

  const resetFilters = () => {
    setDateFrom('')
    setDateTo('')
    setCategory('all')
    setProductId('')
    setSupplierId('')
  }

  if (loading && !data) return <LoadingSkeleton />
  if (error || !data) return <ErrorState message={error || 'Dashboard unavailable'} onRetry={fetchDashboard} />

  const kpiCards = [
    { label: 'Total Products', value: data.kpis.total_products, decimals: 0, prefix: '', icon: Package, accent: 'violet' as const },
    { label: 'Inventory Valuation', value: data.kpis.total_inventory_value, decimals: 2, prefix: '₹', icon: IndianRupee, accent: 'cyan' as const },
    { label: 'Total Sales Revenue', value: data.kpis.total_sales, decimals: 2, prefix: '₹', icon: TrendingUp, accent: 'emerald' as const },
    { label: 'Total Units Sold', value: data.kpis.total_units_sold, decimals: 0, prefix: '', icon: ShoppingCart, accent: 'indigo' as const },
    { label: 'Low-Stock Products', value: data.kpis.low_stock_products, decimals: 0, prefix: '', icon: AlertTriangle, accent: 'amber' as const },
    { label: 'Out-of-Stock SKUs', value: data.kpis.out_of_stock_products, decimals: 0, prefix: '', icon: PackageX, accent: 'rose' as const },
    { label: 'Pending Purchase Orders', value: data.kpis.pending_purchase_orders, decimals: 0, prefix: '', icon: Truck, accent: 'blue' as const },
    { label: 'Recent Ledger Events', value: data.kpis.recent_activity_count, decimals: 0, prefix: '', icon: Boxes, accent: 'violet' as const },
  ]

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title={`Store Intelligence — ${data.store.name}`}
        description="Real-time operational analytics, stock health, sales velocity, valuation, and supplier spend filtered for your active store."
        badge={<StatusBadge status="active" label={data.store.code} />}
      />

      {/* Interactive Filter Toolbar */}
      <div className="glass-card p-4">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-earthy-accent mb-3">
          <Filter className="h-3.5 w-3.5" />
          Interactive Analytics Filters
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Store</label>
            <select
              value={selectedStoreId || data.store.id}
              onChange={(e) => handleStoreSelect(Number(e.target.value))}
              className="glass-input py-2 text-xs"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Category</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="glass-input py-2 text-xs">
              <option value="all">All Categories</option>
              {data.filter_options.categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Product</label>
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className="glass-input py-2 text-xs">
              <option value="">All Products</option>
              {data.filter_options.products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Supplier</label>
            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="glass-input py-2 text-xs">
              <option value="">All Suppliers</option>
              {data.filter_options.suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">Date From</label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="glass-input py-2 text-xs" />
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold text-ink-muted mb-1">Date To</label>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="glass-input py-2 text-xs" />
            </div>
            <InteractiveButton variant="glass" onClick={resetFilters} title="Reset filters" className="py-2 px-2.5">
              <RotateCcw className="h-3.5 w-3.5" />
            </InteractiveButton>
          </div>
        </div>
      </div>

      {/* 8 KPI Cards */}
      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="show"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        {kpiCards.map((k) => (
          <KpiCard
            key={k.label}
            label={k.label}
            value={k.value}
            prefix={k.prefix}
            decimals={k.decimals}
            icon={k.icon}
            accent={k.accent}
          />
        ))}
      </motion.div>

      {/* Row 1: Daily Sales + Monthly Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard title="Daily Sales Trends" subtitle="Daily transaction revenue & units sold">
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={data.charts.daily_sales_trends}>
              <defs>
                <linearGradient id="dailyRevGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={chartTheme.secondaryStroke} stopOpacity={0.42} />
                  <stop offset="95%" stopColor={chartTheme.secondaryStroke} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="date" tickFormatter={formatChartDateLabel} tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip
                contentStyle={chartTheme.tooltipStyle}
                cursor={chartTheme.barCursor}
                labelFormatter={(l) => formatChartDateLabel(String(l))}
                formatter={(v: number) => [formatCurrency(v), 'Revenue (₹)']}
              />
              <Area type="monotone" dataKey="revenue" name="Revenue (₹)" stroke={chartTheme.secondaryStroke} strokeWidth={2.5} fill="url(#dailyRevGrad)" />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Monthly Sales Trends" subtitle="Aggregated monthly sales revenue & units">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.charts.monthly_sales_trends}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="month" tickFormatter={formatChartDateLabel} tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip
                contentStyle={chartTheme.tooltipStyle}
                cursor={chartTheme.barCursor}
                labelFormatter={(l) => formatChartDateLabel(String(l))}
                formatter={(v: number, name: string) => [name.includes('Revenue') ? formatCurrency(v) : formatNumber(v), name]}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="revenue" name="Revenue (₹)" fill={chartTheme.primaryStroke} radius={[6, 6, 0, 0]} />
              <Bar dataKey="units" name="Units Sold" fill={chartTheme.tertiaryStroke} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Row 2: Revenue Trends + Current Stock vs Reorder Level */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard title="Cumulative Revenue Growth" subtitle="Daily and cumulative store revenue progression (₹)">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data.charts.revenue_trends}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="date" tickFormatter={formatChartDateLabel} tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip
                contentStyle={chartTheme.tooltipStyle}
                cursor={chartTheme.barCursor}
                labelFormatter={(l) => formatChartDateLabel(String(l))}
                formatter={(v: number, name: string) => [formatCurrency(v), name]}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="cumulative_revenue" name="Cumulative Revenue (₹)" stroke={chartTheme.primaryStroke} strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="daily_revenue" name="Daily Revenue (₹)" stroke={chartTheme.goldStroke} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Current Stock vs Reorder Level" subtitle="Monitors threshold coverage per product">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.charts.stock_by_product}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: chartTheme.tickColor }} interval={0} angle={-18} textAnchor="end" height={58} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="current_stock" name="Current Stock" fill={chartTheme.sageStroke} radius={[5, 5, 0, 0]} />
              <Bar dataKey="reorder_level" name="Reorder Level" fill={chartTheme.goldStroke} radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Row 3: Stock Quantity by Product + Inventory Valuation by Product */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard title="Stock Quantity by Product" subtitle="Current on-hand unit counts across catalog SKUs">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.charts.stock_by_product}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="sku" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Bar dataKey="current_stock" name="On-Hand Stock Units" fill={chartTheme.primaryStroke} radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Inventory Valuation by Product" subtitle="Cost valuation vs retail valuation (₹)">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.charts.stock_by_product}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="sku" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} formatter={(v: number, name: string) => [formatCurrency(v), name]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="cost_valuation" name="Cost Valuation (₹)" fill={chartTheme.tertiaryStroke} radius={[5, 5, 0, 0]} />
              <Bar dataKey="retail_valuation" name="Retail Valuation (₹)" fill={chartTheme.sageStroke} radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Row 4: Category-Wise Distribution + Top Selling Products */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <ChartCard title="Category-Wise Inventory Distribution" subtitle="Inventory valuation across product categories" className="lg:col-span-5">
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie
                data={data.charts.category_distribution}
                dataKey="valuation"
                nameKey="category"
                cx="50%"
                cy="50%"
                innerRadius={52}
                outerRadius={90}
                paddingAngle={4}
              >
                {data.charts.category_distribution.map((_, idx) => (
                  <Cell key={idx} fill={chartTheme.paletteColors[idx % chartTheme.paletteColors.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={chartTheme.tooltipStyle} formatter={(v: number) => formatCurrency(v)} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Top-Selling Products" subtitle="Net units sold across selected window" className="lg:col-span-7">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.charts.top_selling_products} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis type="number" tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <YAxis type="category" dataKey="name" width={125} tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Bar dataKey="units_sold" name="Units Sold" fill={chartTheme.secondaryStroke} radius={[0, 5, 5, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Row 5: Purchase Order Status & Supplier Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard title="Purchase Order Status" subtitle="Order count by workflow state">
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={data.charts.purchase_order_status}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="status" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} allowDecimals={false} />
              <Tooltip contentStyle={chartTheme.tooltipStyle} cursor={chartTheme.barCursor} />
              <Bar dataKey="count" name="Orders" fill={chartTheme.tertiaryStroke} radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Supplier Spend & Order Analysis" subtitle="Total purchasing volume and linked SKUs per vendor">
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={data.charts.supplier_analysis}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip
                contentStyle={chartTheme.tooltipStyle}
                cursor={chartTheme.barCursor}
                formatter={(v: number, name: string) => [name.includes('Spend') ? formatCurrency(v) : formatNumber(v), name]}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="total_spend" name="Spend (₹)" fill={chartTheme.primaryStroke} radius={[5, 5, 0, 0]} />
              <Bar dataKey="po_count" name="PO Count" fill={chartTheme.goldStroke} radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Recent Inventory Activity */}
      <div className="glass-card p-6">
        <h3 className="text-base font-display font-bold text-ink mb-4">
          Recent Inventory Activity Ledger
        </h3>
        <div className="overflow-x-auto rounded-xl border border-glass">
          <table className="glass-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Movement Type</th>
                <th>Change</th>
                <th>Stock After</th>
                <th>Notes</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {data.recent_activity.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="font-semibold text-ink">{m.product_name}</div>
                    <div className="text-[11px] font-mono text-ink-muted">{m.sku}</div>
                  </td>
                  <td className="capitalize">{m.movement_type.replace(/_/g, ' ')}</td>
                  <td className="font-mono font-bold tabular-nums">
                    <span className={m.quantity_change >= 0 ? 'text-earthy-sage' : 'text-terracotta'}>
                      {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                    </span>
                  </td>
                  <td className="font-mono tabular-nums">{m.stock_after}</td>
                  <td className="text-ink-muted">{m.notes || '—'}</td>
                  <td className="text-ink-muted">{formatDateTime(m.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PageTransition>
  )
}
