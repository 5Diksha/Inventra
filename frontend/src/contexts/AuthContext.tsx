import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { apiFetch, getStoredToken, setStoredToken } from '@/lib/api'
import { useTheme } from './ThemeContext'

export interface User {
  id: number
  full_name: string
  email: string
  role: 'admin' | 'shopkeeper'
  is_active: boolean
  theme_preference: 'dark' | 'light'
  active_store_id: number | null
  phone: string | null
  created_at: string
}

export interface Store {
  id: number
  owner_id: number
  name: string
  code: string
  address: string | null
  city: string | null
  state?: string | null
  pincode?: string | null
  gstin?: string | null
  phone: string | null
  currency: string
  allow_negative_stock: boolean
  is_active: boolean
  created_at: string
  product_count: number
  total_stock_units: number
}

interface AuthContextValue {
  user: User | null
  stores: Store[]
  activeStore: Store | null
  loading: boolean
  login: (email: string, password: string) => Promise<User>
  register: (payload: {
    full_name: string
    email: string
    password: string
    phone?: string
    store_name: string
    store_code?: string
    store_city?: string
    store_state?: string
    store_pincode?: string
    store_gstin?: string
  }) => Promise<User>
  logout: () => Promise<void>
  switchActiveStore: (storeId: number) => Promise<void>
  refreshStores: () => Promise<void>
  refreshUser: () => Promise<void>
  syncThemePreference: (theme: 'dark' | 'light') => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [stores, setStores] = useState<Store[]>([])
  const [loading, setLoading] = useState(true)
  const { setTheme } = useTheme()

  const refreshStores = useCallback(async () => {
    try {
      const list = await apiFetch<Store[]>('/api/stores')
      setStores(list)
    } catch {
      setStores([])
    }
  }, [])

  const refreshUser = useCallback(async () => {
    const tok = getStoredToken()
    if (!tok) {
      setUser(null)
      setStores([])
      setLoading(false)
      return
    }
    try {
      const me = await apiFetch<User>('/api/auth/me')
      setUser(me)
      if (!localStorage.getItem('inventra_theme_preference') && (me.theme_preference === 'light' || me.theme_preference === 'dark')) {
        setTheme(me.theme_preference)
      }
      const list = await apiFetch<Store[]>('/api/stores')
      setStores(list)
    } catch {
      setStoredToken(null)
      setUser(null)
      setStores([])
    } finally {
      setLoading(false)
    }
  }, [setTheme])

  useEffect(() => {
    refreshUser()
  }, [refreshUser])

  useEffect(() => {
    const onUnauthorized = () => {
      setStoredToken(null)
      setUser(null)
      setStores([])
    }
    window.addEventListener('inventra:unauthorized', onUnauthorized)
    return () => window.removeEventListener('inventra:unauthorized', onUnauthorized)
  }, [])

  const login = async (email: string, password: string): Promise<User> => {
    const res = await apiFetch<{ access_token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    setStoredToken(res.access_token)
    setUser(res.user)
    await refreshStores()
    return res.user
  }

  const register = async (payload: {
    full_name: string
    email: string
    password: string
    phone?: string
    store_name: string
    store_code?: string
    store_city?: string
  }): Promise<User> => {
    const res = await apiFetch<{ access_token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    setStoredToken(res.access_token)
    setUser(res.user)
    await refreshStores()
    return res.user
  }

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' })
    } catch {
      // ignore if already expired
    }
    setStoredToken(null)
    setUser(null)
    setStores([])
  }

  const switchActiveStore = async (storeId: number) => {
    await apiFetch(`/api/stores/${storeId}/activate`, { method: 'POST' })
    setUser((prev) => (prev ? { ...prev, active_store_id: storeId } : prev))
    await refreshStores()
  }

  const syncThemePreference = async (nextTheme: 'dark' | 'light') => {
    setTheme(nextTheme)
    if (user) {
      try {
        const updated = await apiFetch<User>('/api/auth/me', {
          method: 'PUT',
          body: JSON.stringify({ theme_preference: nextTheme }),
        })
        setUser(updated)
      } catch {
        // non-blocking
      }
    }
  }

  const activeStore =
    stores.find((s) => s.id === user?.active_store_id) ||
    stores[0] ||
    null

  return (
    <AuthContext.Provider
      value={{
        user,
        stores,
        activeStore,
        loading,
        login,
        register,
        logout,
        switchActiveStore,
        refreshStores,
        refreshUser,
        syncThemePreference,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
