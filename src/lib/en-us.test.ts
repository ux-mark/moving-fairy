import { describe, expect, it } from 'vitest'
import { enUs } from './en-us'

describe('enUs', () => {
  it('swaps Irish spellings and keeps their case', () => {
    expect(enUs('Lovely colour, grey pot')).toBe('Lovely color, gray pot')
    expect(enUs('Colourful. CENTRE.')).toBe('Colorful. CENTER.')
    expect(enUs('Kept organised')).toBe('Kept organized')
  })

  it('leaves words that only contain a spelling alone', () => {
    expect(enUs('decentred')).toBe('decentred')
  })

  it('converts metric sizes to imperial', () => {
    expect(enUs('About 1.2 m tall')).toBe('About 3.9 ft tall')
    expect(enUs('30cm pot')).toBe('11.8 in pot')
    expect(enUs('Weighs 2 kg')).toBe('Weighs 4.4 lb')
    expect(enUs('5 litres')).toBe('5.3 qt')
  })

  it('leaves small amounts and existing imperial values alone', () => {
    expect(enUs('10 g of feed')).toBe('10 g of feed')
    expect(enUs('4 ft tall, 18.5″ wide')).toBe('4 ft tall, 18.5″ wide')
  })
})
