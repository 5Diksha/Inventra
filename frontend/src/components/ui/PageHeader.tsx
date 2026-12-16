import React from 'react'
import { motion } from 'framer-motion'

export function PageHeader({
  title,
  description,
  badge,
  actions,
}: {
  title: string
  description: string
  badge?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <motion.div
      initial={{ opacity: 0.01, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-1"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl sm:text-3xl font-display font-extrabold tracking-tight" style={{ color: 'var(--ink-primary)' }}>
            {title}
          </h1>
          {badge}
        </div>
        <p className="text-xs sm:text-sm max-w-3xl leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
          {description}
        </p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </motion.div>
  )
}
