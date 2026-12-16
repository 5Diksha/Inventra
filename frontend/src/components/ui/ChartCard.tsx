import React from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import { cn } from '@/lib/utils'

export function ChartCard({
  title,
  subtitle,
  rightSlot,
  children,
  className,
}: {
  title: string
  subtitle?: string
  rightSlot?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('glass-card-hover p-5 sm:p-6 flex flex-col', className)}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm sm:text-[15px] font-display font-bold tracking-tight" style={{ color: 'var(--ink-primary)' }}>
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
              {subtitle}
            </p>
          )}
        </div>
        {rightSlot}
      </div>
      <div className="flex-1 min-h-[245px] w-full">{children}</div>
    </div>
  )
}

export function useChartTheme() {
  const { palette, theme } = useTheme()
  const isDark = theme === 'dark' || palette === 'coffee-chocolate'

  const seriesByPalette = {
    'beige-cream': ['#B38253', '#B66448', '#7C5234', '#C29648', '#647B57', '#9D836A', '#4A3121'],
    'camel-mocha': ['#A97748', '#AC5A40', '#6D4428', '#B68737', '#546B48', '#8F6F54', '#4A2C18'],
    'coffee-chocolate': ['#CFA06C', '#DC8465', '#DDB363', '#A87B54', '#92AC7E', '#C3B09A', '#8F5B3C'],
    'ivory-taupe': ['#8C735B', '#B5684F', '#6D5B4D', '#BE9449', '#5A7056', '#A78E75', '#4D4138'],
  }[palette]

  return {
    gridColor: 'var(--chart-grid)',
    tickColor: isDark ? '#BBA58E' : '#6D5847',
    paletteColors: seriesByPalette,
    primaryStroke: seriesByPalette[0],
    secondaryStroke: seriesByPalette[1],
    tertiaryStroke: seriesByPalette[2],
    goldStroke: seriesByPalette[3],
    sageStroke: seriesByPalette[4],
    tooltipStyle: {
      backgroundColor: isDark ? 'rgba(38, 28, 21, 0.97)' : 'rgba(253, 249, 242, 0.97)',
      borderColor: isDark ? 'rgba(217, 174, 95, 0.42)' : 'rgba(179, 130, 83, 0.38)',
      borderRadius: '14px',
      color: isDark ? '#F6EFE6' : '#2D2016',
      fontSize: '12px',
      boxShadow: isDark ? '0 14px 32px rgba(8, 4, 2, 0.58)' : '0 12px 28px rgba(74, 52, 34, 0.14)',
    },
    barCursor: {
      fill: isDark ? 'rgba(207, 160, 108, 0.14)' : 'rgba(179, 130, 83, 0.12)',
      radius: 6,
    },
  }
}

export const glassTooltipStyle = {
  backgroundColor: 'rgba(253, 249, 242, 0.96)',
  borderColor: 'rgba(179, 130, 83, 0.35)',
  borderRadius: '14px',
  color: '#2D2016',
  fontSize: '12px',
  boxShadow: '0 12px 28px rgba(74, 52, 34, 0.14)',
}

export const glassBarCursor = {
  fill: 'rgba(179, 130, 83, 0.12)',
  radius: 6,
}
