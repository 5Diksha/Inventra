import React, { useEffect, useState } from 'react'
import { KeyRound, Monitor, Moon, Palette, Shield, Store, Sun, User as UserIcon } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { COLOR_PALETTES, useTheme } from '@/contexts/ThemeContext'
import { useToast } from '@/contexts/ToastContext'
import { apiFetch } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/ui/PageHeader'
import { InteractiveButton, PageTransition } from '@/components/ui/MotionPrimitives'
import { StatusBadge } from '@/components/ui/StatusBadge'

interface SessionRow {
  id: number
  jti: string
  user_agent: string | null
  created_at: string
  expires_at: string
  revoked_at: string | null
  is_current: boolean
}

const FUTURE_EXCLUSIONS = [
  'Live external POS hardware/webhook integrations',
  'Live external third-party inventory synchronization',
  'Live supplier B2B ordering API integrations',
  'Separate native Android mobile application',
  'Dynamic product pricing optimization',
  'Perishable-product shelf-life / expiry optimization',
  'Multi-warehouse global supply-chain routing optimization',
]

export function SettingsPage() {
  const { user, activeStore, refreshUser, refreshStores, syncThemePreference } = useAuth()
  const { palette, setPalette, theme } = useTheme()
  const toast = useToast()

  const [fullName, setFullName] = useState(user?.full_name || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [savingProfile, setSavingProfile] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [changingPw, setChangingPw] = useState(false)

  const [allowNegStock, setAllowNegStock] = useState(activeStore?.allow_negative_stock ?? false)
  const [savingStoreRule, setSavingStoreRule] = useState(false)

  const [sessions, setSessions] = useState<SessionRow[]>([])

  useEffect(() => {
    setFullName(user?.full_name || '')
    setPhone(user?.phone || '')
  }, [user])

  useEffect(() => {
    setAllowNegStock(activeStore?.allow_negative_stock ?? false)
  }, [activeStore])

  const loadSessions = () => {
    apiFetch<SessionRow[]>('/api/auth/sessions')
      .then(setSessions)
      .catch(() => {})
  }

  useEffect(() => {
    loadSessions()
  }, [])

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingProfile(true)
    try {
      await apiFetch('/api/auth/me', {
        method: 'PUT',
        body: JSON.stringify({ full_name: fullName, phone: phone || null }),
      })
      await refreshUser()
      toast.success('Profile updated', 'Your personal details have been saved.')
    } catch (err: unknown) {
      toast.error('Profile update failed', err instanceof Error ? err.message : undefined)
    } finally {
      setSavingProfile(false)
    }
  }

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault()
    setChangingPw(true)
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      })
      setCurrentPassword('')
      setNewPassword('')
      toast.success('Password updated', 'Use your new password on future logins.')
    } catch (err: unknown) {
      toast.error('Password change failed', err instanceof Error ? err.message : undefined)
    } finally {
      setChangingPw(false)
    }
  }

  const handleToggleNegativeStock = async () => {
    if (!activeStore) return
    setSavingStoreRule(true)
    try {
      await apiFetch(`/api/stores/${activeStore.id}`, {
        method: 'PUT',
        body: JSON.stringify({ allow_negative_stock: !allowNegStock }),
      })
      setAllowNegStock(!allowNegStock)
      await refreshStores()
      toast.success('Business rule updated', `Store ${activeStore.name} negative-stock policy saved.`)
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : undefined)
    } finally {
      setSavingStoreRule(false)
    }
  }

  const handleRevokeOthers = async () => {
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/sessions/revoke-other', { method: 'POST' })
      toast.success('Sessions revoked', res.message)
      loadSessions()
    } catch (err: unknown) {
      toast.error('Failed to revoke sessions', err instanceof Error ? err.message : undefined)
    }
  }

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        title="Profile, Security & Preferences"
        description="Manage your INVENTRA account details, password, theme preference, active store rules, and session tokens."
        badge={<StatusBadge status={user?.role === 'admin' ? 'Approved' : 'active'} label={`Role: ${user?.role}`} />}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile Form */}
        <form onSubmit={handleSaveProfile} className="glass-card p-6 space-y-4">
          <div className="flex items-center gap-2 text-base font-display font-bold text-ink">
            <UserIcon className="h-4 w-4 text-earthy-accent" />
            Account Information
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Full Name</label>
            <input type="text" required minLength={2} value={fullName} onChange={(e) => setFullName(e.target.value)} className="glass-input" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Email (read-only)</label>
            <input type="email" disabled value={user?.email || ''} className="glass-input opacity-70" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Phone</label>
            <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="glass-input" />
          </div>
          <InteractiveButton type="submit" loading={savingProfile}>Save Profile Changes</InteractiveButton>
        </form>

        {/* Password Change */}
        <form onSubmit={handlePasswordChange} className="glass-card p-6 space-y-4">
          <div className="flex items-center gap-2 text-base font-display font-bold text-ink">
            <KeyRound className="h-4 w-4 text-warm-gold" />
            Change Password
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Current Password</label>
            <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="glass-input" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">New Password (8+ chars, letter + number)</label>
            <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="glass-input" />
          </div>
          <InteractiveButton type="submit" loading={changingPw}>Update Password</InteractiveButton>
        </form>
      </div>

      {/* Earthy Colour Palettes & Appearance Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card p-6 space-y-4">
          <div className="flex items-center gap-2 text-base font-display font-bold text-ink">
            <Palette className="h-4 w-4 text-warm-gold" />
            Earthy Matte-Glass Colour Palettes
          </div>
          <p className="text-xs text-ink-muted">
            Select from four curated matte-glass palettes. Each palette maintains warm readability and frosted surfaces across every screen.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {COLOR_PALETTES.map((p) => {
              const selected = palette === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPalette(p.id)}
                  className={`p-3 glass-subpanel text-left transition-all flex items-center gap-3 ${
                    selected ? 'ring-2 ring-[#B38253]' : 'hover:border-[#B38253]/50'
                  }`}
                >
                  <span className="flex -space-x-1.5 shrink-0">
                    <span className="h-5 w-5 rounded-full border border-black/15" style={{ background: p.surfaceHex }} />
                    <span className="h-5 w-5 rounded-full border border-black/15" style={{ background: p.accentHex }} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-ink truncate">{p.label}</div>
                    <div className="text-[10px] text-ink-muted truncate">{p.tagline}</div>
                  </div>
                </button>
              )
            })}
          </div>

          <div className="pt-2 border-t border-glass flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-ink-muted">
              Additional Appearance Mode:
            </div>
            <div className="flex gap-2">
              <InteractiveButton
                variant={theme === 'light' ? 'primary' : 'glass'}
                onClick={() => syncThemePreference('light')}
                className="py-1.5 px-3 text-xs"
              >
                <Sun className="h-3.5 w-3.5" />
                Soft Daylight
              </InteractiveButton>
              <InteractiveButton
                variant={theme === 'dark' ? 'primary' : 'glass'}
                onClick={() => syncThemePreference('dark')}
                className="py-1.5 px-3 text-xs"
              >
                <Moon className="h-3.5 w-3.5" />
                Espresso Dark
              </InteractiveButton>
            </div>
          </div>
        </div>

        {user?.role === 'shopkeeper' && activeStore && (
          <div className="glass-card p-6 space-y-3">
            <div className="flex items-center gap-2 text-base font-display font-bold text-ink">
              <Store className="h-4 w-4 text-earthy-accent" />
              Active Store Business Rules ({activeStore.name})
            </div>
            <p className="text-xs text-ink-muted">
              Control whether sales transactions are permitted when requested units exceed available stock.
            </p>
            <div className="flex items-center justify-between p-3.5 glass-subpanel">
              <div className="text-xs">
                <div className="font-semibold text-ink">Allow Negative Stock on Sales</div>
                <div className="text-ink-muted">Current: {allowNegStock ? 'Permitted' : 'Strictly Prevented (Recommended)'}</div>
              </div>
              <InteractiveButton variant="glass" loading={savingStoreRule} onClick={handleToggleNegativeStock}>
                {allowNegStock ? 'Disable' : 'Enable'}
              </InteractiveButton>
            </div>
          </div>
        )}
      </div>

      {/* Active Sessions */}
      <div className="glass-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-base font-display font-bold text-ink">
            <Monitor className="h-4 w-4 text-earthy-sage" />
            Active &amp; Recent Sessions
          </div>
          <InteractiveButton variant="danger" onClick={handleRevokeOthers}>
            Revoke Other Sessions
          </InteractiveButton>
        </div>

        <div className="space-y-2 max-h-60 overflow-y-auto">
          {sessions.map((s) => (
            <div key={s.id} className="p-3 glass-subpanel flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-semibold text-ink flex items-center gap-2">
                  <span>{s.user_agent?.slice(0, 65) || 'Web Client'}</span>
                  {s.is_current && <StatusBadge status="active" label="Current Session" />}
                  {s.revoked_at && <StatusBadge status="inactive" label="Revoked" />}
                </div>
                <div className="text-[11px] text-ink-muted mt-0.5">
                  Created: {formatDateTime(s.created_at)} · Expires: {formatDateTime(s.expires_at)}
                </div>
              </div>
              <span className="font-mono text-[11px] text-ink-muted">{s.jti.slice(0, 10)}...</span>
            </div>
          ))}
        </div>
      </div>

      {/* Project Scope & Explicit Exclusions (Section 21) */}
      <div className="glass-card p-6">
        <div className="flex items-center gap-2 text-sm font-display font-bold text-ink mb-2">
          <Shield className="h-4 w-4 text-earthy-accent" />
          Project Scope &amp; Future Enhancements (Not Implemented in Current Release)
        </div>
        <p className="text-xs text-ink-muted mb-3">
          Per academic project scope governance, the following capabilities are explicitly excluded from the current release and reserved for future work:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {FUTURE_EXCLUSIONS.map((ex) => (
            <div key={ex} className="p-2.5 glass-subpanel text-xs text-ink-secondary">
              • {ex}
            </div>
          ))}
        </div>
      </div>
    </PageTransition>
  )
}
