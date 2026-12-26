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

  it('leaves model codes alone', () => {
    expect(enUs('RENPHO Smart Scale (ES-30M)')).toBe('RENPHO Smart Scale (ES-30M)')
    expect(enUs('M18 XC8.0 battery, 52V 17.5Ah')).toBe('M18 XC8.0 battery, 52V 17.5Ah')
    expect(enUs('Max capacity 180 kg')).toBe('Max capacity 396.9 lb')
    expect(enUs('2 Metres long')).toBe('6.6 ft long')
  })

  it('leaves small amounts and existing imperial values alone', () => {
    expect(enUs('10 g of feed')).toBe('10 g of feed')
    expect(enUs('4 ft tall, 18.5″ wide')).toBe('4 ft tall, 18.5″ wide')
  })
})
