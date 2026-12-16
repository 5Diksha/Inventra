import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, BrainCircuit, Lock, Mail, MapPin, Moon, Palette, Phone, Store, Sun, User } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { COLOR_PALETTES, useTheme } from '@/contexts/ThemeContext'
import { useToast } from '@/contexts/ToastContext'
import { AnimatedBackground, InteractiveButton } from '@/components/ui/MotionPrimitives'

export function RegisterPage() {
  const { register } = useAuth()
  const { palette, setPalette, theme, toggleTheme } = useTheme()
  const toast = useToast()
  const navigate = useNavigate()

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    phone: '',
    store_name: '',
    store_code: '',
    store_city: '',
    store_state: '',
    store_pincode: '',
    store_gstin: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setSubmitting(true)
    try {
      const user = await register({
        full_name: form.full_name,
        email: form.email,
        password: form.password,
        phone: form.phone || undefined,
        store_name: form.store_name,
        store_code: form.store_code || undefined,
        store_city: form.store_city || undefined,
        store_state: form.store_state || undefined,
        store_pincode: form.store_pincode || undefined,
        store_gstin: form.store_gstin || undefined,
      })
      toast.success('Account created!', `Store '${form.store_name}' is ready for ${user.full_name}.`)
      navigate('/dashboard')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed'
      setErrorMsg(msg)
      toast.error('Could not register', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center items-center p-4 relative">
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

      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="w-full max-w-2xl glass-card p-8 my-8"
      >
        <div className="flex items-center gap-3 mb-2">
          <div className="h-10 w-10 rounded-xl flex items-center justify-center shadow-sm" style={{ background: 'var(--cta-gradient)', color: 'var(--cta-text)' }}>
            <BrainCircuit className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-display font-extrabold text-ink">
              Create Shopkeeper Account
            </h1>
            <p className="text-xs text-ink-muted">
              Your workspace is strictly isolated from all other shopkeepers.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 p-3 rounded-xl border text-xs text-terracotta" style={{ background: 'rgba(182, 100, 72, 0.14)', borderColor: 'rgba(182, 100, 72, 0.35)' }}>
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Full Name</label>
              <div className="relative">
                <User className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  placeholder="Rajesh Sharma"
                  className="glass-input pl-10"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Email Address</label>
              <div className="relative">
                <Mail className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="rajesh@sharmastores.in"
                  className="glass-input pl-10"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Password <span className="text-[10px] font-normal text-ink-muted">(8+ chars, letter + number)</span>
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="Create strong password"
                  className="glass-input pl-10"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Phone (+91, optional)</label>
              <div className="relative">
                <Phone className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91 98220 51204"
                  className="glass-input pl-10"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-glass">
            <p className="text-xs font-bold uppercase tracking-wider text-earthy-accent mb-3">
              Initial Store Setup (₹ INR)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Store Name</label>
                <div className="relative">
                  <Store className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={form.store_name}
                    onChange={(e) => setForm({ ...form, store_name: e.target.value })}
                    placeholder="Sharma General Stores"
                    className="glass-input pl-10"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Store Code</label>
                <input
                  type="text"
                  value={form.store_code}
                  onChange={(e) => setForm({ ...form, store_code: e.target.value })}
                  placeholder="STR-SGS-01"
                  className="glass-input uppercase"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">City</label>
                <div className="relative">
                  <MapPin className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={form.store_city}
                    onChange={(e) => setForm({ ...form, store_city: e.target.value })}
                    placeholder="Pune"
                    className="glass-input pl-10"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">State</label>
                <input
                  type="text"
                  value={form.store_state}
                  onChange={(e) => setForm({ ...form, store_state: e.target.value })}
                  placeholder="Maharashtra"
                  className="glass-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1.5">PIN Code</label>
                <input
                  type="text"
                  maxLength={10}
                  value={form.store_pincode}
                  onChange={(e) => setForm({ ...form, store_pincode: e.target.value })}
                  placeholder="411030"
                  className="glass-input font-mono"
                />
              </div>
            </div>
            <div className="mt-3">
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Sample GSTIN <span className="text-[10px] font-normal text-ink-muted">(optional, fictional demo format)</span>
              </label>
              <input
                type="text"
                maxLength={20}
                value={form.store_gstin}
                onChange={(e) => setForm({ ...form, store_gstin: e.target.value.toUpperCase() })}
                placeholder="27AABCS1429B1Z5"
                className="glass-input font-mono uppercase"
              />
            </div>
          </div>

          <InteractiveButton type="submit" loading={submitting} className="w-full py-3 mt-2">
            Create Store &amp; Sign In
            <ArrowRight className="h-4 w-4" />
          </InteractiveButton>
        </form>

        <div className="mt-5 text-center text-xs text-ink-muted">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-earthy-accent hover:underline">
            Sign in here
          </Link>
        </div>
      </motion.div>
    </div>
  )
}
