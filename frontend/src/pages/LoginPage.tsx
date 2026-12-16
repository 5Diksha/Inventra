import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, Lock, Mail, Moon, Palette, ShieldCheck, Store, Sun } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { COLOR_PALETTES, useTheme } from '@/contexts/ThemeContext'
import { useToast } from '@/contexts/ToastContext'
import { AnimatedBackground, InteractiveButton } from '@/components/ui/MotionPrimitives'

export function LoginPage() {
  const { login } = useAuth()
  const { palette, setPalette, theme, toggleTheme } = useTheme()
  const toast = useToast()
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const submitCredentials = async (em: string, pw: string) => {
    setErrorMsg(null)
    setSubmitting(true)
    try {
      const user = await login(em, pw)
      toast.success(`Welcome back, ${user.full_name}`, `Signed in as ${user.role}.`)
      navigate(user.role === 'admin' ? '/admin' : '/dashboard')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in'
      setErrorMsg(msg)
      toast.error('Authentication failed', msg)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await submitCredentials(email, password)
  }

  return (
    <div className="min-h-screen flex flex-col justify-start items-center pt-12 pb-8 px-4 relative">
      <AnimatedBackground />

      <div className="fixed top-4 right-4 z-20 flex flex-wrap items-center justify-end gap-2">
        <div className="glass-card rounded-xl px-2 py-1.5 flex items-center gap-1.5">
          <Palette className="h-3.5 w-3.5 text-warm-gold ml-1" />
          {COLOR_PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPalette(p.id)}
              title={p.label}
              aria-label={`Select ${p.label} palette`}
              className={`h-5 w-5 rounded-full border transition-transform ${
                palette === p.id ? 'scale-110 ring-2 ring-[#C29648]' : 'opacity-80 hover:opacity-100'
              }`}
              style={{ background: `linear-gradient(135deg, ${p.surfaceHex} 50%, ${p.accentHex} 50%)`, borderColor: 'var(--glass-border)' }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          className="p-2 rounded-xl btn-glass"
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 text-warm-gold" /> : <Moon className="h-4 w-4 text-earthy-accent" />}
        </button>
      </div>

      <h1 className="text-3xl sm:text-4xl font-display font-extrabold tracking-tight text-ink text-center mb-8 z-10">
        Welcome to Inventra
      </h1>

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      >
        {/* Left Research Presentation Card */}
        <div
          className="lg:col-span-6 glass-card p-8 flex flex-col justify-between"
          style={{ background: 'linear-gradient(145deg, var(--glass-surface), var(--glass-elevated))' }}
        >
          <div>
            <h2 className="text-2xl font-display font-bold text-ink tracking-tight leading-tight">
              INVENTRA
            </h2>
          </div>

          <div className="mt-8 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
              Quick Access Fictional Demo Accounts
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setEmail('shopkeeper@inventra.ai')
                  setPassword('Shop@2026')
                }}
                className="p-3 glass-subpanel hover:border-[#B38253] text-left transition-all"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-ink">
                  <Store className="h-3.5 w-3.5 text-earthy-accent" />
                  Demo Shopkeeper
                </div>
                <div className="text-[11px] text-ink-muted mt-1 font-mono truncate">
                  shopkeeper@inventra.ai
                </div>
                <div className="text-[10px] text-ink-muted font-mono">Pass: Shop@2026</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEmail('admin@inventra.ai')
                  setPassword('Admin@2026')
                }}
                className="p-3 glass-subpanel hover:border-[#C29648] text-left transition-all"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-ink">
                  <ShieldCheck className="h-3.5 w-3.5 text-warm-gold" />
                  Demo Admin
                </div>
                <div className="text-[11px] text-ink-muted mt-1 font-mono truncate">
                  admin@inventra.ai
                </div>
                <div className="text-[10px] text-ink-muted font-mono">Pass: Admin@2026</div>
              </button>
            </div>
          </div>
        </div>

        {/* Right Sign-In Form */}
        <div className="lg:col-span-6 glass-card p-8 flex flex-col justify-center">
          <h2 className="text-2xl font-display font-bold text-ink">Sign in to workspace</h2>
          <p className="text-xs text-ink-muted mt-1">
            Role-protected access for platform administrators and shopkeepers.
          </p>

          {errorMsg && (
            <div className="mt-4 p-3 rounded-xl border text-xs text-terracotta" style={{ background: 'rgba(182, 100, 72, 0.14)', borderColor: 'rgba(182, 100, 72, 0.35)' }}>
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="rajesh@sharmastores.in"
                  className="glass-input pl-10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="glass-input pl-10"
                />
              </div>
            </div>

            <InteractiveButton type="submit" loading={submitting} className="w-full py-3 mt-2">
              Sign In
              <ArrowRight className="h-4 w-4" />
            </InteractiveButton>
          </form>

          <div className="mt-6 pt-5 border-t border-glass text-center text-xs text-ink-muted">
            New shopkeeper launching a store?{' '}
            <Link to="/register" className="font-semibold text-earthy-accent hover:underline">
              Create shopkeeper account
            </Link>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
