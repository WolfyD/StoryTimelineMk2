import { describe, it, expect } from 'vitest'
import { toFraction, parseFraction } from '@/utils/lodFractions'

describe('LOD step fractions, as the calendar editor shows and reads them', () => {
  it('shows whole numbers whole, and a step as its fraction', () => {
    expect(toFraction(10)).toBe('10')
    expect(toFraction(1 / 12)).toBe('1/12')
    expect(toFraction(7 / 365)).toBe('7/365')
    expect(toFraction(-0.25)).toBe('-1/4')
    expect(toFraction(0)).toBe('0')
    expect(toFraction(NaN)).toBe('0')
  })
  it('reads a fraction or a decimal, and refuses the rest', () => {
    expect(parseFraction(' 1/12 ')).toBeCloseTo(1 / 12)
    expect(parseFraction('0.25')).toBe(0.25)
    expect(parseFraction('1/0')).toBeNaN()
    expect(parseFraction('a/2')).toBeNaN()
    expect(parseFraction('')).toBeNaN()
  })
  it('a shown step reads back as itself', () => {
    for (const v of [1000, 1 / 4, 1 / 12, 7 / 360, 1 / 365]) expect(parseFraction(toFraction(v))).toBeCloseTo(v, 12)
  })
})
