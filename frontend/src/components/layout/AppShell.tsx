import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileSpreadsheet,
  FileText,
  GitMerge,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Palette,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store as StoreIcon,
  Sun,
  Truck,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { COLOR_PALETTES, useTheme } from '@/contexts/ThemeContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AnimatedBackground } from '@/components/ui/MotionPrimitives'
import { StatusBadge } from '@/components/ui/StatusBadge'

interface NavItem {
  label: string
  path: string
  icon: React.ComponentType<{ className?: string }>
  roles?: ('admin' | 'shopkeeper')[]
  group: string
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Admin Console', path: '/admin', icon: ShieldCheck, roles: ['admin'], group: 'Overview' },
  { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, roles: ['shopkeeper'], group: 'Overview' },
  { label: 'Store Management', path: '/stores', icon: StoreIcon, roles: ['shopkeeper'], group: 'Overview' },

  { label: 'Products', path: '/products', icon: Package, roles: ['shopkeeper'], group: 'Operations' },
  { label: 'Inventory', path: '/inventory', icon: Boxes, roles: ['shopkeeper'], group: 'Operations' },
  { label: 'Suppliers', path: '/suppliers', icon: Users, roles: ['shopkeeper'], group: 'Operations' },
  { label: 'Purchase Orders', path: '/purchase-orders', icon: Truck, roles: ['shopkeeper'], group: 'Operations' },
  { label: 'Sales & Returns', path: '/sales', icon: ShoppingBag, roles: ['shopkeeper'], group: 'Operations' },
  { label: 'Alerts & Reorder', path: '/alerts', icon: Bell, roles: ['shopkeeper'], group: 'Operations' },

  { label: 'CSV Import', path: '/import', icon: FileSpreadsheet, roles: ['shopkeeper'], group: 'Data & Reports' },
  { label: 'Reports & Export', path: '/reports', icon: FileText, roles: ['shopkeeper'], group: 'Data & Reports' },

  { label: 'Demand Forecast', path: '/forecasting', icon: Activity, roles: ['admin', 'shopkeeper'], group: 'AI & Research' },
  { label: 'DQN Optimizer', path: '/optimization/dqn', icon: Cpu, roles: ['admin', 'shopkeeper'], group: 'AI & Research' },
  { label: 'Integrated Flow', path: '/optimization/integrated', icon: GitMerge, roles: ['shopkeeper'], group: 'AI & Research' },
  { label: 'Research Metrics', path: '/research', icon: BarChart3, roles: ['admin', 'shopkeeper'], group: 'AI & Research' },

  { label: 'Profile & Settings', path: '/settings', icon: Settings, roles: ['admin', 'shopkeeper'], group: 'Account' },
]

interface AlertNotif {
  id: number
  title: string
  alert_type: string
  source_type: string
  severity: string
  status: string
  suggested_quantity: number
}

export function AppShell() {
  const { user, stores, activeStore, switchActiveStore, logout, syncThemePreference } = useAuth()
  const { palette, setPalette, theme } = useTheme()
  const toast = useToast()
  const location = useLocation()
  const navigate = useNavigate()

  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [entityMatches, setEntityMatches] = useState<Array<{ kind: string; title: string; subtitle: string; path: string }>>([])
  const [notifOpen, setNotifOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [storeMenuOpen, setStoreMenuOpen] = useState(false)
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false)
  const [notifications, setNotifications] = useState<AlertNotif[]>([])

  const notifRef = useRef<HTMLDivElement>(null)
  const profileRef = useRef<HTMLDivElement>(null)
  const storeRef = useRef<HTMLDivElement>(null)
  const paletteRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const visibleNav = useMemo(() => {
    if (!user) return []
    return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(user.role))
  }, [user])

  const groupedNav = useMemo(() => {
    const groups: Record<string, NavItem[]> = {}
    for (const item of visibleNav) {
      if (!groups[item.group]) groups[item.group] = []
      groups[item.group].push(item)
    }
    return groups
  }, [visibleNav])

  const activeNav = useMemo(
    () => visibleNav.find((n) => location.pathname === n.path || location.pathname.startsWith(n.path + '/')),
    [visibleNav, location.pathname],
  )

  const quickSearchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return visibleNav.slice(0, 6)
    return visibleNav.filter((n) => n.label.toLowerCase().includes(q) || n.group.toLowerCase().includes(q))
  }, [searchQuery, visibleNav])

  const activePaletteMeta = useMemo(
    () => COLOR_PALETTES.find((p) => p.id === palette) || COLOR_PALETTES[0],
    [palette],
  )

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false)
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false)
      if (storeRef.current && !storeRef.current.contains(e.target as Node)) setStoreMenuOpen(false)
      if (paletteRef.current && !paletteRef.current.contains(e.target as Node)) setPaletteMenuOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
      } else if (e.key === 'Escape') {
        setSearchFocused(false)
        setNotifOpen(false)
        setProfileOpen(false)
        setStoreMenuOpen(false)
        setPaletteMenuOpen(false)
        setMobileOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  useEffect(() => {
    let ignore = false
    const loadNotifications = async () => {
      if (!user || user.role !== 'shopkeeper' || !activeStore) return
      try {
        const list = await apiFetch<AlertNotif[]>(`/api/alerts?store_id=${activeStore.id}&status_filter=open`)
        if (!ignore) setNotifications(list.slice(0, 8))
      } catch {
        // non-blocking
      }
    }
    loadNotifications()
  }, [user, activeStore, location.pathname])

  useEffect(() => {
    const q = searchQuery.trim()
    if (!q || !user) {
      setEntityMatches([])
      return
    }
    const timer = setTimeout(() => {
      const storeQ = activeStore ? `&store_id=${activeStore.id}` : ''
      apiFetch<Array<{ kind: string; title: string; subtitle: string; path: string }>>(
        `/api/analytics/search?q=${encodeURIComponent(q)}${storeQ}`,
      )
        .then(setEntityMatches)
        .catch(() => setEntityMatches([]))
    }, 180)
    return () => clearTimeout(timer)
  }, [searchQuery, user, activeStore])

  const handleStoreChange = async (storeId: number) => {
    setStoreMenuOpen(false)
    try {
      await switchActiveStore(storeId)
      toast.success('Active store switched', 'All workspace metrics now reflect the selected store.')
    } catch (err: unknown) {
      toast.error('Could not switch store', err instanceof Error ? err.message : undefined)
    }
  }

  const handleLogout = async () => {
    await logout()
    toast.info('Signed out', 'Your session has been revoked safely.')
    navigate('/login')
  }

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full">
      {/* Brand header */}
      <div className="flex items-center justify-between px-4 h-16 border-b shrink-0" style={{ borderColor: 'var(--glass-border)' }}>
        <Link to={user?.role === 'admin' ? '/admin' : '/dashboard'} className="flex items-center gap-3 min-w-0">
          <div
            className="h-9 w-9 rounded-xl flex items-center justify-center shadow-sm shrink-0"
            style={{ background: 'var(--cta-gradient)', color: 'var(--cta-text)' }}
          >
            <BrainCircuit className="h-5 w-5" />
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <div className="font-display font-extrabold text-base tracking-wide" style={{ color: 'var(--ink-primary)' }}>
                INVENTRA
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-widest truncate" style={{ color: 'var(--accent-gold)' }}>
                India Retail AI
              </div>
            </div>
          )}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="p-1.5 rounded-xl hover:bg-[#B38253]/15 transition-colors"
            style={{ color: 'var(--ink-muted)' }}
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:flex p-1.5 rounded-xl hover:bg-[#B38253]/15 transition-colors"
            style={{ color: 'var(--ink-muted)' }}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* Nav links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {Object.entries(groupedNav).map(([group, items]) => (
          <div key={group}>
            {(!collapsed || isMobile) && (
              <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--ink-muted)' }}>
                {group}
              </div>
            )}
            <div className="space-y-1">
              {items.map((item) => {
                const Icon = item.icon
                const isActive = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    title={collapsed && !isMobile ? item.label : undefined}
                    className={cn(
                      'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-200',
                      !isActive && 'hover:bg-[#B38253]/10',
                      collapsed && !isMobile && 'justify-center px-2',
                    )}
                    style={{ color: isActive ? 'var(--cta-text)' : 'var(--ink-secondary)' }}
                  >
                    {isActive && (
                      <motion.span
                        layoutId={isMobile ? 'mobileActivePill' : 'sidebarActivePill'}
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-xl"
                        style={{ background: 'var(--cta-gradient)', boxShadow: 'var(--cta-shadow)' }}
                      />
                    )}
                    <Icon
                      className={cn(
                        'relative z-10 h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-105',
                      )}
                    />
                    {(!collapsed || isMobile) && <span className="relative z-10 truncate">{item.label}</span>}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  )

  return (
    <div className="min-h-screen flex relative">
      <AnimatedBackground />

      {/* Desktop Animated Collapsible Matte Sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 80 : 264 }}
        transition={{ duration: 0.24, ease: 'easeInOut' }}
        className="hidden lg:flex flex-col sticky top-0 h-screen shrink-0 z-30 glass-panel rounded-none border-y-0 border-l-0"
      >
        {renderSidebarContent(false)}
      </motion.aside>

      {/* Mobile Drawer Sidebar */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 backdrop-blur-sm"
              style={{ backgroundColor: 'var(--backdrop-dim)' }}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="relative z-10 w-72 h-full glass-panel rounded-none border-y-0 border-l-0"
            >
              {renderSidebarContent(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Floating Matte-Glass Top Navigation Bar */}
        <header className="sticky top-0 z-30 h-16 px-3 sm:px-6 glass-panel rounded-none border-x-0 border-t-0 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden shrink-0 p-1.5 sm:p-2 rounded-xl hover:bg-[#B38253]/15"
              style={{ color: 'var(--ink-secondary)' }}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Breadcrumbs */}
            <nav className="hidden lg:flex items-center gap-1.5 text-xs font-medium max-w-[180px] 2xl:max-w-[260px] truncate" style={{ color: 'var(--ink-muted)' }}>
              <span className="font-bold shrink-0" style={{ color: 'var(--accent-mocha)' }}>INVENTRA</span>
              {activeNav && (
                <>
                  <span>/</span>
                  <span className="hidden 2xl:inline truncate">{activeNav.group}</span>
                  <span className="hidden 2xl:inline">/</span>
                  <span className="font-semibold truncate" style={{ color: 'var(--ink-primary)' }}>{activeNav.label}</span>
                </>
              )}
            </nav>
          </div>

          {/* Search Interface */}
          <div className="relative flex-1 min-w-[210px] max-w-sm hidden md:block">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--ink-muted)' }} />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search SKUs & pages"
              className="glass-input pl-9 pr-16 py-1.5 text-xs"
            />
            <kbd
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 hidden xl:inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-mono text-[10px]"
              style={{ borderColor: 'var(--glass-border)', background: 'var(--glass-subpanel)', color: 'var(--ink-muted)' }}
            >
              Ctrl K
            </kbd>
            <AnimatePresence>
              {searchFocused && (quickSearchMatches.length > 0 || entityMatches.length > 0) && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="absolute left-0 right-0 mt-1.5 glass-dropdown p-1.5 z-50 max-h-80 overflow-y-auto"
                >
                  {entityMatches.length > 0 && (
                    <div className="mb-1 pb-1 border-b" style={{ borderColor: 'var(--glass-border)' }}>
                      <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-gold)' }}>
                        Live Records
                      </div>
                      {entityMatches.map((em, idx) => (
                        <button
                          key={`${em.kind}-${idx}`}
                          type="button"
                          onMouseDown={() => {
                            navigate(em.path)
                            setSearchQuery('')
                          }}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs hover:bg-[#B38253]/12 transition-colors"
                          style={{ color: 'var(--ink-primary)' }}
                        >
                          <div className="text-left min-w-0">
                            <div className="font-semibold truncate">{em.title}</div>
                            <div className="text-[10px] truncate" style={{ color: 'var(--ink-muted)' }}>{em.subtitle}</div>
                          </div>
                          <span
                            className="text-[10px] px-2 py-0.5 rounded-full ml-2 shrink-0 font-medium"
                            style={{ background: 'rgba(194, 150, 72, 0.16)', color: 'var(--accent-gold)' }}
                          >
                            {em.kind}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {quickSearchMatches.map((m) => {
                    const Icon = m.icon
                    return (
                      <button
                        key={m.path}
                        type="button"
                        onMouseDown={() => {
                          navigate(m.path)
                          setSearchQuery('')
                        }}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs hover:bg-[#B38253]/12 transition-colors"
                        style={{ color: 'var(--ink-primary)' }}
                      >
                        <span className="flex items-center gap-2 font-medium">
                          <Icon className="h-3.5 w-3.5 text-earthy-accent" />
                          {m.label}
                        </span>
                        <span className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>{m.group}</span>
                      </button>
                    )
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Right Controls: Store Switcher, Notifications, 4-Palette Selector, Appearance Toggle, Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
            {/* Active Store Switcher */}
            {user?.role === 'shopkeeper' && stores.length > 0 && (
              <div className="relative" ref={storeRef}>
                <button
                  type="button"
                  onClick={() => setStoreMenuOpen((o) => !o)}
                  className="btn-glass py-1.5 px-2 sm:px-3 text-xs max-w-[106px] sm:max-w-[175px]"
                  title="Switch active store"
                >
                  <StoreIcon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-camel)' }} />
                  <span className="truncate font-semibold">{activeStore?.name || 'Select Store'}</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-60 shrink-0" />
                </button>
                <AnimatePresence>
                  {storeMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 4 }}
                      className="absolute right-0 mt-2 w-64 glass-dropdown p-2 z-40"
                    >
                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                        Active Store Context
                      </div>
                      {stores.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => handleStoreChange(st.id)}
                          className={cn(
                            'w-full text-left px-2.5 py-2 rounded-xl text-xs transition-colors flex items-center justify-between',
                            st.id === activeStore?.id ? 'bg-[#B38253]/20 font-semibold' : 'hover:bg-[#B38253]/10',
                          )}
                          style={{ color: 'var(--ink-primary)' }}
                        >
                          <div className="min-w-0">
                            <div className="truncate">{st.name}</div>
                            <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                              {st.code} · {st.product_count} SKUs
                            </div>
                          </div>
                          {st.id === activeStore?.id && (
                            <span className="h-2 w-2 rounded-full shrink-0" style={{ background: 'var(--accent-gold)' }} />
                          )}
                        </button>
                      ))}
                      <div className="border-t mt-1.5 pt-1.5" style={{ borderColor: 'var(--glass-border)' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setStoreMenuOpen(false)
                            navigate('/stores')
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-medium hover:bg-[#B38253]/12"
                          style={{ color: 'var(--accent-mocha)' }}
                        >
                          Manage all stores →
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Notification Centre */}
            {user?.role === 'shopkeeper' && (
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  className="relative p-1.5 sm:p-2 rounded-xl btn-glass"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {notifications.length > 0 && (
                    <span
                      className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center text-[#FFFBF5]"
                      style={{ background: 'var(--accent-terracotta)' }}
                    >
                      {notifications.length}
                    </span>
                  )}
                </button>
                <AnimatePresence>
                  {notifOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.97 }}
                      className="absolute right-0 mt-2 w-80 glass-dropdown p-3 z-40"
                    >
                      <div className="flex items-center justify-between pb-2 mb-2 border-b" style={{ borderColor: 'var(--glass-border)' }}>
                        <span className="text-xs font-bold" style={{ color: 'var(--ink-primary)' }}>
                          Notification Centre ({notifications.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setNotifOpen(false)
                            navigate('/alerts')
                          }}
                          className="text-[11px] font-semibold hover:underline"
                          style={{ color: 'var(--accent-mocha)' }}
                        >
                          Open Alerts
                        </button>
                      </div>
                      {notifications.length === 0 ? (
                        <p className="text-xs py-4 text-center" style={{ color: 'var(--ink-muted)' }}>
                          All stock levels and recommendations are up to date.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-72 overflow-y-auto">
                          {notifications.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => {
                                setNotifOpen(false)
                                navigate('/alerts')
                              }}
                              className="w-full text-left p-2.5 glass-subpanel hover:bg-[#B38253]/12 transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <StatusBadge
                                  status={n.source_type === 'ml_dqn_integrated' ? 'DEMO_MODE' : n.alert_type}
                                  label={n.source_type === 'ml_dqn_integrated' ? 'ML Rec' : n.alert_type.replace('_', ' ')}
                                />
                                <span className="text-[11px] font-mono" style={{ color: 'var(--ink-muted)' }}>+{n.suggested_quantity}</span>
                              </div>
                              <p className="text-xs font-medium mt-1 line-clamp-2" style={{ color: 'var(--ink-primary)' }}>
                                {n.title}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Coordinated 4-Palette Theme Selector */}
            <div className="relative" ref={paletteRef}>
              <button
                type="button"
                onClick={() => setPaletteMenuOpen((o) => !o)}
                className="btn-glass py-1.5 px-2 sm:px-2.5 text-xs flex items-center gap-1.5"
                title="Switch earthy colour palette"
                aria-label="Colour palette selector"
              >
                <Palette className="h-3.5 w-3.5" style={{ color: 'var(--accent-gold)' }} />
                <span className="hidden xl:inline font-semibold max-w-[120px] truncate">{activePaletteMeta.label}</span>
              </button>
              <AnimatePresence>
                {paletteMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    className="absolute right-0 mt-2 w-72 glass-dropdown p-2.5 z-40 space-y-1.5"
                  >
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                      Earthy Matte Colour Palettes
                    </div>
                    {COLOR_PALETTES.map((p) => {
                      const selected = palette === p.id
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setPalette(p.id)
                            setPaletteMenuOpen(false)
                          }}
                          className={cn(
                            'w-full text-left px-2.5 py-2 rounded-xl text-xs transition-colors flex items-center justify-between gap-2.5',
                            selected ? 'bg-[#B38253]/20 font-semibold' : 'hover:bg-[#B38253]/10',
                          )}
                          style={{ color: 'var(--ink-primary)' }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="flex -space-x-1 shrink-0">
                              <span
                                className="h-4 w-4 rounded-full border border-black/20"
                                style={{ background: p.surfaceHex }}
                              />
                              <span
                                className="h-4 w-4 rounded-full border border-black/20"
                                style={{ background: p.accentHex }}
                              />
                            </span>
                            <div className="min-w-0">
                              <div className="truncate">{p.label}</div>
                              <div className="text-[10px] truncate" style={{ color: 'var(--ink-muted)' }}>{p.tagline}</div>
                            </div>
                          </div>
                          {selected && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-gold)' }} />}
                        </button>
                      )
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Additional Appearance Polarity Toggle */}
            <button
              type="button"
              onClick={() => syncThemePreference(theme === 'dark' ? 'light' : 'dark')}
              className="p-1.5 sm:p-2 rounded-xl btn-glass overflow-hidden"
              title={`Appearance mode: ${theme === 'dark' ? 'Warm Dark (switch to Daylight)' : 'Soft Daylight (switch to Espresso Dark)'}`}
              aria-label="Toggle theme"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={theme}
                  initial={{ opacity: 0, rotate: -45, scale: 0.7 }}
                  animate={{ opacity: 1, rotate: 0, scale: 1 }}
                  exit={{ opacity: 0, rotate: 45, scale: 0.7 }}
                  transition={{ duration: 0.16 }}
                  className="flex items-center justify-center"
                >
                  {theme === 'dark' ? (
                    <Sun className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
                  ) : (
                    <Moon className="h-4 w-4" style={{ color: 'var(--accent-mocha)' }} />
                  )}
                </motion.span>
              </AnimatePresence>
            </button>

            {/* User Profile Menu */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                className="flex items-center gap-2 rounded-xl btn-glass py-1.5 px-2.5"
              >
                <div
                  className="h-7 w-7 rounded-lg text-xs font-bold flex items-center justify-center"
                  style={{ background: 'var(--cta-gradient)', color: 'var(--cta-text)' }}
                >
                  {user?.full_name?.slice(0, 2).toUpperCase() || 'IN'}
                </div>
                <div className="hidden sm:block text-left leading-tight">
                  <div className="text-xs font-semibold max-w-[110px] truncate" style={{ color: 'var(--ink-primary)' }}>
                    {user?.full_name}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--accent-mocha)' }}>
                    {user?.role}
                  </div>
                </div>
                <ChevronDown className="h-3.5 w-3.5 opacity-60 hidden sm:block" />
              </button>
              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    className="absolute right-0 mt-2 w-60 glass-dropdown p-2 z-40"
                  >
                    <div className="px-3 py-2 border-b mb-1" style={{ borderColor: 'var(--glass-border)' }}>
                      <p className="text-xs font-bold truncate" style={{ color: 'var(--ink-primary)' }}>{user?.full_name}</p>
                      <p className="text-[11px] truncate" style={{ color: 'var(--ink-muted)' }}>{user?.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false)
                        navigate('/settings')
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-[#B38253]/12 transition-colors"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      <Settings className="h-3.5 w-3.5" />
                      Profile &amp; Settings
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-[#B66448]/15 mt-0.5 transition-colors"
                      style={{ color: 'var(--accent-terracotta)' }}
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
