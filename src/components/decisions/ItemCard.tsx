'use client'

import { memo } from 'react'
import { RecommendationCard } from '@thefairies/design-system/components'
import type { ItemAssessment } from '@/types'
import { proxyImageUrl } from '@/lib/storage-url'
import styles from './ItemCard.module.css'

interface ItemCardProps {
  item: ItemAssessment
  onConfirm: (id: string) => void
  onRetry: (id: string) => void
  onClick: (id: string) => void
  onVerdictChange?: ((id: string) => void) | undefined
  onDelete?: ((id: string) => void) | undefined
  /** When true, flashes the verdict-coloured left edge for ~2.6s as a
   *  delight beat after a confirm / verdict change. */
  justDecided?: boolean
}

// Verdict colours matching the CostSummary palette
const VERDICT_COLORS: Record<string, { bg: string; fg: string }> = {
  SHIP:    { bg: 'var(--verdict-ship-bg, #d1fae5)',           fg: 'var(--verdict-ship-fg, #065f46)' },
  CARRY:   { bg: 'var(--verdict-carry-bg, #d1fae5)',          fg: 'var(--verdict-carry-fg, #065f46)' },
  SELL:    { bg: 'var(--verdict-sell-bg, #fef3c7)',           fg: 'var(--verdict-sell-fg, #92400e)' },
  DONATE:  { bg: 'var(--verdict-donate-bg, #f3f4f6)',         fg: 'var(--verdict-donate-fg, #374151)' },
  DISCARD: { bg: 'var(--verdict-discard-bg, #f3f4f6)',        fg: 'var(--verdict-discard-fg, #374151)' },
  REVISIT: { bg: 'var(--verdict-decide-later-bg, #dbeafe)',   fg: 'var(--verdict-decide-later-fg, #1e40af)' },
}

const VERDICT_LABELS: Record<string, string> = {
  SHIP:    'Ship',
  CARRY:   'Carry',
  SELL:    'Sell',
  DONATE:  'Donate',
  DISCARD: 'Discard',
  REVISIT: 'Decide later',
}

function formatCost(amount: number, currency: string | null): string {
  const cur = currency ?? 'EUR'
  return new Intl.NumberFormat('en-IE', {
    style: 'currency',
    currency: cur,
    maximumFractionDigits: 0,
  }).format(amount)
}

// Verdict accent colours for the left-edge stripe (same scale as ItemTile).
const VERDICT_ACCENT: Record<string, string> = {
  SHIP:    'var(--verdict-ship, #16a34a)',
  CARRY:   'var(--verdict-carry, #2563eb)',
  SELL:    'var(--verdict-sell, #d97706)',
  DONATE:  'var(--verdict-donate, #6b7280)',
  DISCARD: 'var(--verdict-discard, #6b7280)',
  REVISIT: 'var(--verdict-decide-later, #3b82f6)',
}

// Memoised: realtime updates replace only the changed item's row object, so
// sibling cards skip re-rendering — callers pass stable (useCallback) handlers.
export const ItemCard = memo(function ItemCard({ item, onConfirm, onRetry, onClick, onVerdictChange, onDelete, justDecided }: ItemCardProps) {
  const verdictColors = item.verdict ? VERDICT_COLORS[item.verdict] : undefined
  const verdictLabel = item.verdict ? VERDICT_LABELS[item.verdict] : undefined
  const verdictAccent = item.verdict ? VERDICT_ACCENT[item.verdict] : undefined

  const badge = verdictColors && verdictLabel
    ? { label: verdictLabel, color: verdictColors.bg, fgColor: verdictColors.fg }
    : undefined

  const metadata: { label: string; value: string }[] = []
  if (item.estimated_ship_cost != null) {
    metadata.push({ label: 'Ship cost', value: formatCost(item.estimated_ship_cost, item.currency) })
  }
  if (item.estimated_replace_cost != null) {
    metadata.push({ label: 'Replace cost', value: formatCost(item.estimated_replace_cost, item.replace_currency) })
  }

  const thumbnail = item.image_url ? proxyImageUrl(item.image_url) : undefined

  // Determine the recommendation status based on user_confirmed
  const status = item.user_confirmed ? 'confirmed' : 'idle'

  const cardProps: Record<string, unknown> = {
    title: item.item_name || 'New item',
    rationale: item.advice_text ?? '',
    status,
    onConfirm: () => onConfirm(item.id),
    onSkip: () => onClick(item.id),
    confirmLabel: 'Accept',
    skipLabel: 'Details',
    pendingMessage: 'Waiting for Aisling...',
    processingMessage: 'Aisling is looking at this one...',
    processingErrorMessage: "Aisling couldn't assess this item. Tap to retry.",
    ariaLabel: `Assessment for ${item.item_name || 'new item'}`,
  }

  if (badge !== undefined) cardProps.badge = badge
  if (item.confidence != null) cardProps.confidence = item.confidence
  if (metadata.length > 0) cardProps.metadata = metadata
  // Declare-or-higher biosecurity surfaces in the card's warning slot —
  // icon + text, designed into the DS card, never colour alone.
  if (item.biosecurity_flag && item.biosecurity_flag !== 'none') {
    cardProps.warning =
      item.biosecurity_flag === 'prohibited'
        ? 'Biosecurity: prohibited — cannot be shipped'
        : item.biosecurity_flag === 'high_risk'
          ? 'Biosecurity: high risk — declare at customs'
          : 'Biosecurity: declare at customs'
  }
  if (verdictColors?.bg !== undefined) cardProps.accentColor = verdictColors.bg
  if (item.processing_status !== 'completed') cardProps.processingStatus = item.processing_status
  if (thumbnail !== undefined) cardProps.thumbnail = thumbnail
  if (item.processing_status === 'failed') cardProps.onRetry = () => onRetry(item.id)

  const showVerdictTrigger = onVerdictChange && item.processing_status === 'completed' && item.verdict
  const showDeleteTrigger = onDelete && item.processing_status !== 'completed'

  return (
    <div
      className={styles.cardWrap}
      data-just-decided={justDecided ? 'true' : undefined}
      style={verdictAccent ? ({ '--card-accent': verdictAccent } as React.CSSProperties) : undefined}
    >
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic prop construction */}
      <RecommendationCard {...(cardProps as any)} />
      {showVerdictTrigger && (
        <button
          type="button"
          className={styles.verdictTrigger}
          onClick={(e) => { e.stopPropagation(); onVerdictChange(item.id) }}
          aria-label={`Change verdict for ${item.item_name || 'this item'}`}
        >
          Change verdict
        </button>
      )}
      {showDeleteTrigger && (
        <button
          type="button"
          className={styles.deleteTrigger}
          onClick={(e) => { e.stopPropagation(); onDelete(item.id) }}
          aria-label={`Delete ${item.item_name || 'this item'}`}
        >
          Delete
        </button>
      )}
    </div>
  )
})
