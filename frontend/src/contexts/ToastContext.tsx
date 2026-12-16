import React, { createContext, useCallback, useContext, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react'

type ToastType = 'success' | 'error' | 'info' | 'warning'

interface ToastItem {
  id: string
  type: ToastType
  title: string
  description?: string
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>) => void
  success: (title: string, description?: string) => void
  error: (title: string, description?: string) => void
  info: (title: string, description?: string) => void
  warning: (title: string, description?: string) => void
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const remove = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev.slice(-4), { ...toast, id }])
      setTimeout(() => remove(id), 4500)
    },
    [remove],
  )

  const success = useCallback((title: string, description?: string) => pushToast({ type: 'success', title, description }), [pushToast])
  const error = useCallback((title: string, description?: string) => pushToast({ type: 'error', title, description }), [pushToast])
  const info = useCallback((title: string, description?: string) => pushToast({ type: 'info', title, description }), [pushToast])
  const warning = useCallback((title: string, description?: string) => pushToast({ type: 'warning', title, description }), [pushToast])

  const iconMap = {
    success: <CheckCircle2 className="h-5 w-5 text-[#647B57] shrink-0" />,
    error: <AlertCircle className="h-5 w-5 text-[#B66448] shrink-0" />,
    warning: <AlertTriangle className="h-5 w-5 text-[#C29648] shrink-0" />,
    info: <Info className="h-5 w-5 text-[#B38253] shrink-0" />,
  }

  return (
    <ToastContext.Provider value={{ pushToast, success, error, info, warning }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, x: 40, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              className="pointer-events-auto glass-card p-3.5 flex items-start gap-3 border-l-4 shadow-xl"
              style={{ borderLeftColor: 'var(--accent-camel)' }}
            >
              {iconMap[t.type]}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold leading-snug" style={{ color: 'var(--ink-primary)' }}>{t.title}</p>
                {t.description && (
                  <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>{t.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => remove(t.id)}
                className="p-0.5 rounded-lg hover:bg-[#B38253]/15"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="Close notification"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
