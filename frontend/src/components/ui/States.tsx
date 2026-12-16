import React from 'react'
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react'
import { InteractiveButton } from './MotionPrimitives'

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="glass-card p-5 space-y-3">
            <div className="h-3.5 w-24 rounded-lg skeleton-shimmer" />
            <div className="h-8 w-32 rounded-lg skeleton-shimmer" />
            <div className="h-2.5 w-20 rounded-lg skeleton-shimmer" />
          </div>
        ))}
      </div>
      <div className="glass-card p-5 space-y-3">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="h-10 w-full rounded-xl skeleton-shimmer" />
        ))}
      </div>
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string
  description: string
  action?: React.ReactNode
  icon?: React.ReactNode
}) {
  return (
    <div className="glass-card p-10 text-center flex flex-col items-center justify-center">
      <div
        className="h-12 w-12 rounded-2xl border flex items-center justify-center mb-3"
        style={{
          background: 'rgba(179, 130, 83, 0.14)',
          borderColor: 'rgba(179, 130, 83, 0.30)',
          color: 'var(--accent-mocha)',
        }}
      >
        {icon || <Inbox className="h-6 w-6" />}
      </div>
      <h3 className="text-base font-display font-bold" style={{ color: 'var(--ink-primary)' }}>
        {title}
      </h3>
      <p className="text-sm max-w-md mt-1" style={{ color: 'var(--ink-muted)' }}>
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
}) {
  return (
    <div className="glass-card p-8 flex flex-col items-center text-center" style={{ borderColor: 'rgba(182, 100, 72, 0.36)' }}>
      <div
        className="h-12 w-12 rounded-2xl border flex items-center justify-center mb-3"
        style={{
          background: 'rgba(182, 100, 72, 0.14)',
          borderColor: 'rgba(182, 100, 72, 0.34)',
          color: 'var(--accent-terracotta)',
        }}
      >
        <AlertCircle className="h-6 w-6" />
      </div>
      <h3 className="text-base font-display font-bold" style={{ color: 'var(--ink-primary)' }}>
        Something went wrong
      </h3>
      <p className="text-sm max-w-lg mt-1" style={{ color: 'var(--accent-terracotta)' }}>
        {message}
      </p>
      {onRetry && (
        <InteractiveButton variant="glass" onClick={onRetry} className="mt-4">
          <RefreshCw className="h-4 w-4" />
          Retry Request
        </InteractiveButton>
      )}
    </div>
  )
}
