import React, { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export function AnimatedBackground() {
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
      {/* Palette-aware earthy backdrop */}
      <div className="absolute inset-0 transition-all duration-500" style={{ background: 'var(--canvas-bg)' }} />
      {/* Subtle warm architectural hairline grid */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, var(--grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--grid-line) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />
      {/* Diffused matte warm ambient light pools (never harsh glossy neons) */}
      <div
        className="absolute -top-32 -left-24 h-[460px] w-[460px] rounded-full blur-[120px] animate-float-slow"
        style={{ background: 'var(--orb-1)' }}
      />
      <div
        className="absolute top-1/3 -right-24 h-[420px] w-[420px] rounded-full blur-[120px] animate-float-slower"
        style={{ background: 'var(--orb-2)' }}
      />
      <div
        className="absolute -bottom-32 left-1/3 h-[440px] w-[440px] rounded-full blur-[130px] animate-float-slow"
        style={{ background: 'var(--orb-3)' }}
      />
    </div>
  )
}

export function PageTransition({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0.01, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  )
}

export const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
    },
  },
}

export const staggerItem = {
  hidden: { opacity: 0, y: 14 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
  },
}

export function AnimatedNumber({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  durationMs = 700,
}: {
  value: number
  prefix?: string
  suffix?: string
  decimals?: number
  durationMs?: number
}) {
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) {
      setDisplay(value)
      return
    }
    const startVal = display
    const diff = value - startVal
    const startTime = performance.now()
    let raf = 0

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs)
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(startVal + diff * eased)
      if (t < 1) {
        raf = requestAnimationFrame(tick)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(display) ? display : 0)

  return (
    <span className="tabular-nums">
      {prefix}
      {formatted}
      {suffix}
    </span>
  )
}

/* Warm earthy luxury icon badges (semantic aliases preserved cleanly across dashboards) */
const accentGradientMap = {
  violet: 'from-[#B38253] to-[#835838]',
  camel: 'from-[#C39A6B] to-[#986B41]',
  cyan: 'from-[#C29648] to-[#9A722B]',
  gold: 'from-[#C29648] to-[#9A722B]',
  emerald: 'from-[#647B57] to-[#4A5E3F]',
  sage: 'from-[#647B57] to-[#4A5E3F]',
  amber: 'from-[#C68B45] to-[#9E672B]',
  rose: 'from-[#B66448] to-[#8D4630]',
  terracotta: 'from-[#B66448] to-[#8D4630]',
  blue: 'from-[#8E6D51] to-[#684C35]',
  indigo: 'from-[#7C5234] to-[#563621]',
  mocha: 'from-[#7C5234] to-[#563621]',
}

export function KpiCard({
  label,
  value,
  subtitle,
  prefix = '',
  suffix = '',
  decimals = 0,
  icon: Icon,
  accent = 'camel',
  className,
}: {
  label: string
  value: number
  subtitle?: string
  prefix?: string
  suffix?: string
  decimals?: number
  icon: React.ComponentType<{ className?: string }>
  accent?: keyof typeof accentGradientMap
  className?: string
}) {
  return (
    <motion.div
      variants={staggerItem}
      className={cn('glass-card-hover p-4 xl:p-5 flex items-center justify-between gap-3 overflow-hidden', className)}
    >
      {/* Subtle warm radial corner glow */}
      <div
        className="absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl pointer-events-none"
        style={{ background: 'var(--orb-1)' }}
      />
      <div className="min-w-0 flex-1 relative">
        <p className="text-[11px] font-bold uppercase tracking-wider truncate" style={{ color: 'var(--ink-muted)' }}>
          {label}
        </p>
        <div
          className="text-lg sm:text-xl 2xl:text-2xl font-display font-extrabold mt-1.5 leading-tight tracking-tight truncate"
          style={{ color: 'var(--ink-primary)' }}
        >
          <AnimatedNumber value={value} prefix={prefix} suffix={suffix} decimals={decimals} />
        </div>
        {subtitle && (
          <p className="text-[11px] mt-1.5 truncate" style={{ color: 'var(--ink-muted)' }}>
            {subtitle}
          </p>
        )}
      </div>
      <div
        className={cn(
          'relative h-10 w-10 rounded-2xl bg-gradient-to-br flex items-center justify-center text-[#FFFBF5] shadow-md shrink-0',
          accentGradientMap[accent],
        )}
      >
        <Icon className="h-[18px] w-[18px]" />
      </div>
    </motion.div>
  )
}

export function InteractiveButton({
  children,
  variant = 'primary',
  loading = false,
  confirmed = false,
  className,
  disabled,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'glass' | 'danger'
  loading?: boolean
  confirmed?: boolean
}) {
  const baseClass =
    variant === 'primary' ? 'btn-gradient' : variant === 'danger' ? 'btn-danger-glass' : 'btn-glass'

  return (
    <motion.button
      whileHover={disabled || loading ? undefined : { y: -1.5 }}
      whileTap={disabled || loading ? undefined : { scale: 0.975 }}
      transition={{ duration: 0.14 }}
      disabled={disabled || loading}
      className={cn(baseClass, confirmed && 'ring-2 ring-[#647B57]/60', className)}
      {...(props as Record<string, unknown>)}
    >
      {loading && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {!loading && confirmed && <Check className="h-4 w-4 text-[#647B57]" />}
      {children}
    </motion.button>
  )
}

export function AnimatedProgressBar({
  value,
  max = 100,
  colorClass = 'from-[#C39A6B] via-[#B66448] to-[#C29648]',
  className,
}: {
  value: number
  max?: number
  colorClass?: string
  className?: string
}) {
  const pct = Math.min(100, Math.max(0, max > 0 ? (value / max) * 100 : 0))
  return (
    <div className={cn('h-2 w-full rounded-full overflow-hidden', className)} style={{ background: 'var(--glass-subpanel)' }}>
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        className={cn('h-full rounded-full bg-gradient-to-r', colorClass)}
      />
    </div>
  )
}
