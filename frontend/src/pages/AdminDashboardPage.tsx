import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Activity,
  Boxes,
  CheckCircle2,
  Package,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  Users,
} from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { useToast } from '@/contexts/ToastContext'
import { PageHeader } from '@/components/ui/PageHeader'
import { AnimatedNumber, InteractiveButton, KpiCard, PageTransition, staggerContainer, staggerItem } from '@/components/ui/MotionPrimitives'
import { ChartCard, useChartTheme } from '@/components/ui/ChartCard'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { ErrorState, LoadingSkeleton } from '@/components/ui/States'

interface AdminDashboardData {
  kpis: {
    total_shopkeepers: number
    active_shopkeepers: number
    total_stores: number
    total_products: number
    total_inventory_units: number
    total_inventory_records: number
    total_sales_transactions: number
    total_sales_revenue: number
    total_purchase_orders: number
  }
  recent_registrations: Array<{
    id: number
    full_name: string
    email: string
    is_active: boolean
    store_count: number
    created_at: string
  }>
  store_activity: Array<{
    store_id: number
    store_name: string
    store_code: string
    city: string | null
    owner_name: string
    owner_email: string
    is_active: boolean
    product_count: number
    stock_units: number
    sales_count: number
    sales_revenue: number
    po_count: number
  }>
  inventory_statistics: Array<{
    category: string
    sku_count: number
    total_stock: number
    valuation: number
  }>
  model_overview: {
    xgboost_mode: string
    dqn_mode: string
    dqn_config?: {
      training_episodes: number
      best_checkpoint_episode: number
      random_seed: number
      state_dim: number
      action_dim: number
    }
    recorded_xgboost: { mae: number; rmse: number; wape_pct: number }
    recorded_37_day: {
      dqn: { total_cost: number; stockouts: number; fulfilment_pct: number }
      forecast_baseline: { total_cost: number; stockouts: number; fulfilment_pct: number }
      no_replenishment_baseline: { total_cost: number; stockouts: number; fulfilment_pct: number }
    }
  }
  activity_history: Array<{
    id: number
    action: string
    entity_type: string
    entity_id: string | null
    details: string
    actor_email: string
    created_at: string
  }>
}

interface AdminUserRow {
  id: number
  full_name: string
  email: string
  role: 'admin' | 'shopkeeper'
  is_active: boolean
  phone: string | null
  store_count: number
  stores: Array<{ id: number; name: string; code: string; city: string | null }>
  product_count: number
  created_at: string
}

export function AdminDashboardPage() {
  const toast = useToast()
  const chartTheme = useChartTheme()
  const [data, setData] = useState<AdminDashboardData | null>(null)
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [auditSearch, setAuditSearch] = useState('')
  const [updatingId, setUpdatingId] = useState<number | null>(null)

  const loadAll = async () => {
    setLoading(true)
    setError(null)
    try {
      const [dash, userList] = await Promise.all([
        apiFetch<AdminDashboardData>('/api/admin/dashboard'),
        apiFetch<AdminUserRow[]>('/api/admin/users'),
      ])
      setData(dash)
      setUsers(userList)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load admin console')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase()
    return users.filter((u) => {
      const matchesQ =
        !q ||
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.stores.some((s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q))
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && u.is_active) ||
        (statusFilter === 'inactive' && !u.is_active)
      const matchesRole = roleFilter === 'all' || u.role === roleFilter
      return matchesQ && matchesStatus && matchesRole
    })
  }, [users, search, statusFilter, roleFilter])

  const filteredAudit = useMemo(() => {
    if (!data) return []
    const q = auditSearch.trim().toLowerCase()
    if (!q) return data.activity_history
    return data.activity_history.filter(
      (a) =>
        a.action.toLowerCase().includes(q) ||
        a.details.toLowerCase().includes(q) ||
        a.actor_email.toLowerCase().includes(q),
    )
  }, [data, auditSearch])

  const toggleUserStatus = async (u: AdminUserRow) => {
    setUpdatingId(u.id)
    try {
      await apiFetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !u.is_active }),
      })
      toast.success(
        `Account ${u.is_active ? 'deactivated' : 'activated'}`,
        `${u.full_name} (${u.email}) status updated.`,
      )
      await loadAll()
    } catch (err: unknown) {
      toast.error('Permission update failed', err instanceof Error ? err.message : undefined)
    } finally {
      setUpdatingId(null)
    }
  }

  const toggleUserRole = async (u: AdminUserRow) => {
    const nextRole = u.role === 'admin' ? 'shopkeeper' : 'admin'
    setUpdatingId(u.id)
    try {
      await apiFetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      })
      toast.success('Role updated', `${u.email} is now ${nextRole}.`)
      await loadAll()
    } catch (err: unknown) {
      toast.error('Role update failed', err instanceof Error ? err.message : undefined)
    } finally {
      setUpdatingId(null)
    }
  }

  if (loading) return <LoadingSkeleton />
  if (error || !data) return <ErrorState message={error || 'Unable to load dashboard'} onRetry={loadAll} />

  const kpis = [
    { label: 'Registered Shopkeepers', value: data.kpis.total_shopkeepers, sub: `${data.kpis.active_shopkeepers} active accounts`, icon: Users, accent: 'violet' as const },
    { label: 'Total Stores', value: data.kpis.total_stores, sub: 'Multi-tenant isolated stores', icon: Store, accent: 'cyan' as const },
    { label: 'Platform Products', value: data.kpis.total_products, sub: `${data.kpis.total_inventory_units} total units`, icon: Package, accent: 'indigo' as const },
    { label: 'Inventory Movements', value: data.kpis.total_inventory_records, sub: 'Audited ledger records', icon: Boxes, accent: 'emerald' as const },
    { label: 'Sales Transactions', value: data.kpis.total_sales_transactions, sub: formatCurrency(data.kpis.total_sales_revenue) + ' gross', icon: ShoppingBag, accent: 'blue' as const },
    { label: 'Purchase Orders', value: data.kpis.total_purchase_orders, sub: 'Across all stores', icon: Truck, accent: 'amber' as const },
  ]

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Platform Administration Console"
        description="Monitor shopkeeper onboarding, multi-store operations, platform inventory metrics, access permissions, and ML module readiness."
        badge={<StatusBadge status="active" label="Admin RBAC Protected" />}
      />

      {/* KPI Grid */}
      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="show"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4"
      >
        {kpis.map((k) => (
          <KpiCard
            key={k.label}
            label={k.label}
            value={k.value}
            subtitle={k.sub}
            icon={k.icon}
            accent={k.accent}
          />
        ))}
      </motion.div>

      {/* Platform Analytics & Model Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <ChartCard
          title="Store Activity & Revenue"
          subtitle="Sales revenue and product count per store"
          className="lg:col-span-7"
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.store_activity}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />
              <XAxis dataKey="store_name" tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: chartTheme.tickColor }} />
              <Tooltip
                contentStyle={chartTheme.tooltipStyle}
                cursor={chartTheme.barCursor}
                formatter={(v: number, name: string) => [name.includes('Revenue') ? formatCurrency(v) : v, name]}
              />
              <Bar dataKey="sales_revenue" name="Sales Revenue (₹)" fill={chartTheme.primaryStroke} radius={[6, 6, 0, 0]} />
              <Bar dataKey="stock_units" name="Stock Units" fill={chartTheme.goldStroke} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Platform Inventory by Category"
          subtitle="Valuation share across active categories"
          className="lg:col-span-5"
        >
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie
                data={data.inventory_statistics}
                dataKey="valuation"
                nameKey="category"
                cx="50%"
                cy="50%"
                innerRadius={55}
                outerRadius={92}
                paddingAngle={3}
              >
                {data.inventory_statistics.map((_, i) => (
                  <Cell key={i} fill={chartTheme.paletteColors[i % chartTheme.paletteColors.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={chartTheme.tooltipStyle} formatter={(v: number) => formatCurrency(v)} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Model Performance Overview Card */}
      <div className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-display font-bold text-ink">
              RL Agent &amp; 37-Day Evaluation Overview
            </h2>
            <p className="text-xs text-ink-muted">
              Live DQN checkpoint status paired with recorded 37-day evaluation benchmarks · Supporting demand input: {data.model_overview.xgboost_mode}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={data.model_overview.dqn_mode} label={`DQN Agent: ${data.model_overview.dqn_mode}`} />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="p-4 glass-subpanel">
            <div className="text-xs text-ink-muted">DQN Policy Checkpoint</div>
            <div className="text-xl font-display font-bold text-ink mt-1">
              Ep. {data.model_overview.dqn_config?.best_checkpoint_episode ?? 120} / {data.model_overview.dqn_config?.training_episodes ?? 200}
            </div>
            <div className="text-[11px] text-ink-muted mt-0.5">
              State {data.model_overview.dqn_config?.state_dim ?? 6}-dim · Actions {data.model_overview.dqn_config?.action_dim ?? 7} · Stockouts: {data.model_overview.recorded_37_day.dqn.stockouts}
            </div>
          </div>
          <div className="p-4 glass-subpanel" style={{ borderColor: 'rgba(194, 150, 72, 0.35)' }}>
            <div className="text-xs text-warm-gold font-semibold">DQN 37-Day Cost</div>
            <div className="text-xl font-display font-bold text-ink mt-1">
              {formatCurrency(data.model_overview.recorded_37_day.dqn.total_cost)}
            </div>
            <div className="text-[11px] text-earthy-sage mt-0.5">Fulfilment: {data.model_overview.recorded_37_day.dqn.fulfilment_pct}%</div>
          </div>
          <div className="p-4 glass-subpanel">
            <div className="text-xs text-ink-muted">Forecast Baseline Cost</div>
            <div className="text-xl font-display font-bold text-ink mt-1">
              {formatCurrency(data.model_overview.recorded_37_day.forecast_baseline.total_cost)}
            </div>
            <div className="text-[11px] text-ink-muted mt-0.5">Fulfilment: {data.model_overview.recorded_37_day.forecast_baseline.fulfilment_pct}%</div>
          </div>
          <div className="p-4 glass-subpanel">
            <div className="text-xs text-ink-muted">No-Replenishment Cost</div>
            <div className="text-xl font-display font-bold text-terracotta mt-1">
              {formatCurrency(data.model_overview.recorded_37_day.no_replenishment_baseline.total_cost)}
            </div>
            <div className="text-[11px] text-ink-muted mt-0.5">Fulfilment: {data.model_overview.recorded_37_day.no_replenishment_baseline.fulfilment_pct}%</div>
          </div>
        </div>
      </div>

      {/* Shopkeeper & Access Management Table */}
      <div className="glass-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-display font-bold text-ink">
              Shopkeeper &amp; Access Management
            </h2>
            <p className="text-xs text-ink-muted">
              Search accounts, inspect owned stores, activate/deactivate accounts, and manage role permissions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, store..."
                className="glass-input pl-9 py-2 text-xs w-56"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="glass-input py-2 text-xs w-36"
            >
              <option value="all">All Roles</option>
              <option value="shopkeeper">Shopkeeper</option>
              <option value="admin">Admin</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="glass-input py-2 text-xs w-36"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="inactive">Deactivated</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-glass">
          <table className="glass-table">
            <thead>
              <tr>
                <th>Account</th>
                <th>Role</th>
                <th>Stores Owned</th>
                <th>Products</th>
                <th>Status</th>
                <th>Registered</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="font-semibold text-ink">{u.full_name}</div>
                    <div className="text-[11px] text-ink-muted">{u.email}</div>
                  </td>
                  <td>
                    <StatusBadge status={u.role === 'admin' ? 'Approved' : 'Draft'} label={u.role} />
                  </td>
                  <td>
                    {u.stores.length === 0 ? (
                      <span className="text-ink-muted">Platform Admin</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {u.stores.map((s) => (
                          <span
                            key={s.id}
                            className="px-2 py-0.5 rounded-lg text-[11px] font-medium border border-glass"
                            style={{ background: 'var(--glass-subpanel)', color: 'var(--accent-mocha)' }}
                          >
                            {s.name} ({s.code})
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="font-mono tabular-nums">{u.product_count}</td>
                  <td>
                    <StatusBadge status={u.is_active ? 'active' : 'inactive'} />
                  </td>
                  <td className="text-ink-muted">{formatDateTime(u.created_at)}</td>
                  <td className="text-right">
                    <div className="inline-flex items-center gap-2">
                      <InteractiveButton
                        variant={u.is_active ? 'danger' : 'glass'}
                        loading={updatingId === u.id}
                        onClick={() => toggleUserStatus(u)}
                        className="py-1.5 px-2.5 text-[11px]"
                      >
                        {u.is_active ? <ShieldAlert className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {u.is_active ? 'Deactivate' : 'Activate'}
                      </InteractiveButton>
                      <InteractiveButton
                        variant="glass"
                        loading={updatingId === u.id}
                        onClick={() => toggleUserRole(u)}
                        className="py-1.5 px-2.5 text-[11px]"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Set {u.role === 'admin' ? 'Shopkeeper' : 'Admin'}
                      </InteractiveButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Store Activity Detail Table */}
      <div className="glass-card p-6">
        <div className="mb-4">
          <h2 className="text-base font-display font-bold text-ink">
            Store Activity &amp; Operational Summary
          </h2>
          <p className="text-xs text-ink-muted">
            Platform-wide view of registered stores, stock counts, sales transactions, and purchase orders.
          </p>
        </div>
        <div className="overflow-x-auto rounded-xl border border-glass">
          <table className="glass-table">
            <thead>
              <tr>
                <th>Store</th>
                <th>Owner</th>
                <th>City</th>
                <th>Products</th>
                <th>Stock Units</th>
                <th>Sales</th>
                <th>POs</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.store_activity.map((sa) => (
                <tr key={sa.store_id}>
                  <td>
                    <div className="font-semibold text-ink">{sa.store_name}</div>
                    <div className="text-[11px] font-mono text-earthy-accent">{sa.store_code}</div>
                  </td>
                  <td>
                    <div>{sa.owner_name}</div>
                    <div className="text-[11px] text-ink-muted">{sa.owner_email}</div>
                  </td>
                  <td>{sa.city || '—'}</td>
                  <td className="font-mono tabular-nums">{sa.product_count}</td>
                  <td className="font-mono tabular-nums">{sa.stock_units}</td>
                  <td className="font-mono tabular-nums">
                    {sa.sales_count} ({formatCurrency(sa.sales_revenue)})
                  </td>
                  <td className="font-mono tabular-nums">{sa.po_count}</td>
                  <td>
                    <StatusBadge status={sa.is_active ? 'active' : 'inactive'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Registrations + Platform Audit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="glass-card p-5">
          <h3 className="text-sm font-display font-bold text-ink mb-3">
            Recent Shopkeeper Registrations
          </h3>
          <div className="space-y-2.5">
            {data.recent_registrations.map((r) => (
              <div key={r.id} className="flex items-center justify-between p-3 glass-subpanel">
                <div>
                  <div className="text-xs font-semibold text-ink">{r.full_name}</div>
                  <div className="text-[11px] text-ink-muted">{r.email} · {r.store_count} store(s)</div>
                </div>
                <div className="text-right">
                  <StatusBadge status={r.is_active ? 'active' : 'inactive'} />
                  <div className="text-[10px] text-ink-muted mt-1">{formatDateTime(r.created_at)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-warm-gold" />
              <h3 className="text-sm font-display font-bold text-ink">
                Platform Activity &amp; Audit History
              </h3>
            </div>
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter logs..."
              className="glass-input py-1 px-2.5 text-[11px] w-40"
            />
          </div>
          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {filteredAudit.map((a) => (
              <div key={a.id} className="p-3 glass-subpanel text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-earthy-accent">{a.action}</span>
                  <span className="text-[10px] text-ink-muted">{formatDateTime(a.created_at)}</span>
                </div>
                <p className="text-ink-secondary mt-1">{a.details}</p>
                <div className="text-[10px] text-ink-muted mt-1">Actor: {a.actor_email}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </PageTransition>
  )
}
