'use client'

import { ShieldAlert } from 'lucide-react'

import { BiosecurityFlag } from '@/lib/constants'
import { BIOSEC_FLAG_LABELS } from '@/lib/copy/owner'
import { cn } from '@/lib/utils'

import styles from './BiosecBadge.module.css'

/** Same palette as the itinerary's biosecurity pills — one vocabulary app-wide. */
const FLAG_COLOURS: Partial<Record<BiosecurityFlag, { bg: string; fg: string }>> = {
  [BiosecurityFlag.DECLARE]: {
    bg: 'var(--color-warning-light, #fef3c7)',
    fg: 'var(--color-warning-dark, #92400e)',
  },
  [BiosecurityFlag.HIGH_RISK]: {
    bg: 'var(--color-warning, #f59e0b)',
    fg: '#3d2c00',
  },
  [BiosecurityFlag.PROHIBITED]: {
    bg: 'var(--color-danger, #b91c1c)',
    fg: '#fff',
  },
}

interface BiosecBadgeProps {
  flag: BiosecurityFlag | null | undefined
  size?: 'sm' | 'md' | undefined
  className?: string | undefined
}

/**
 * Read-only biosecurity badge for item rows, tiles and panels. Renders
 * nothing for `none`/unset — it only appears on items that must be declared
 * (declare / high risk / prohibited). Icon + text, never colour alone.
 */
export function BiosecBadge({ flag, size = 'sm', className }: BiosecBadgeProps) {
  if (!flag || flag === BiosecurityFlag.NONE) return null
  const colours = FLAG_COLOURS[flag]
  if (!colours) return null

  return (
    <span
      className={cn(styles.badge, size === 'md' && styles.md, className)}
      style={{ background: colours.bg, color: colours.fg }}
    >
      <ShieldAlert size={size === 'md' ? 14 : 12} aria-hidden="true" className={styles.icon} />
      {BIOSEC_FLAG_LABELS[flag] ?? flag}
    </span>
  )
}
