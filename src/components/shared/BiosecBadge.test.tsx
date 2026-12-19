import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { BiosecBadge } from './BiosecBadge'
import { BiosecurityFlag } from '@/lib/constants'

describe('BiosecBadge', () => {
  it.each([null, undefined, BiosecurityFlag.NONE])('renders nothing for %s', (flag) => {
    const { container } = render(<BiosecBadge flag={flag} />)
    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    [BiosecurityFlag.DECLARE, 'Declare'],
    [BiosecurityFlag.HIGH_RISK, 'High risk'],
    [BiosecurityFlag.PROHIBITED, 'Prohibited'],
  ])('shows %s as text, not colour alone', (flag, label) => {
    render(<BiosecBadge flag={flag} />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })
})
