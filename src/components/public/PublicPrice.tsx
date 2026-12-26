import { buyerCopy, formatPrice } from '@/lib/copy/buyer'
import { shownPreviousPrice } from '@/lib/price-drop'
import styles from './PublicPrice.module.css'

type Props = {
  price: number | null
  previousPrice: number | null
  currency: string
  className?: string | undefined
}

/**
 * A listing's price, with the earlier price struck through beside it after a
 * drop ("$40  Was $50"). The word "Was" is visible, so the drop does not rest
 * on the strike-through alone.
 */
export function PublicPrice({ price, previousPrice, currency, className }: Props) {
  const was = shownPreviousPrice(price, previousPrice)
  return (
    <span className={className}>
      {formatPrice(price, currency)}
      {was !== null ? (
        <span className={styles.was}>
          {buyerCopy.wasPrice} <s>{formatPrice(was, currency)}</s>
        </span>
      ) : null}
    </span>
  )
}
