import { describe, it, expect } from 'vitest'
import { initLayout, expandShortHex, parseHexAlpha, buildHexAlpha } from '@/utils/layoutDefaults'
import type { LayoutSettings } from '@/types/models'

describe('initLayout', () => {
    it('fills every field from the defaults when there is no row', () => {
        const ls = initLayout(null)
        expect(ls.MeasureLineColor).toBe('#0077aa')
        expect(Object.values(ls).every(v => v !== undefined)).toBe(true)
    })
    it('keeps what the row holds', () => {
        expect(initLayout({ MeasureLineColor: '#123456' } as LayoutSettings).MeasureLineColor).toBe('#123456')
    })
    it('an empty measure-line colour (rows from before 1.2.0) takes the default', () => {
        expect(initLayout({ MeasureLineColor: '' } as LayoutSettings).MeasureLineColor).toBe('#0077aa')
    })
})

describe('expandShortHex', () => {
    it('expands 3- and 4-digit hex, leaves the rest alone', () => {
        const ls = expandShortHex({ a: '#f00', b: '#44A8', c: '#112233', d: 'red', e: 5 })
        expect(ls).toEqual({ a: '#ff0000', b: '#4444AA88', c: '#112233', d: 'red', e: 5 })
    })
})

describe('parseHexAlpha / buildHexAlpha', () => {
    it('reads the alpha byte from 8-digit hex', () => {
        expect(parseHexAlpha('#ffffff10')).toEqual({ rgb: '#ffffff', alpha: 16 })
    })
    it('6-digit hex is opaque', () => {
        expect(parseHexAlpha('#abcdef')).toEqual({ rgb: '#abcdef', alpha: 255 })
    })
    it('anything else falls back to the default band colour', () => {
        expect(parseHexAlpha('nope')).toEqual({ rgb: '#3b6ec4', alpha: 77 })
    })
    it('round-trips every alpha byte without loss', () => {
        for (let a = 0; a <= 255; a++) expect(parseHexAlpha(buildHexAlpha('#102030', a)).alpha).toBe(a)
    })
    it('clamps and rounds alpha', () => {
        expect(buildHexAlpha('#000000', -4)).toBe('#00000000')
        expect(buildHexAlpha('#000000', 300)).toBe('#000000ff')
        expect(buildHexAlpha('#000000', 15.6)).toBe('#00000010')
    })
})
