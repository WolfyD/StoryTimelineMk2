/**
 * What every cast chart does with a person or place on it (`useChartPeople`). CastCharts.test.ts and the
 * chart components' tests prove the charts wire it to their names, lines, rows and cells.
 */
import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { PLACE_TIP, WHO_TIP, useChartPeople } from '@/composables/useChartPeople'
import type { CastCommand, CastState } from '@/utils/mapCast'

function people(over: Partial<CastState> = {}, withReadout = true) {
    const state = ref({ spotlight: null, hover: null, ...over } as CastState)
    const sent: CastCommand[] = []
    const go = vi.fn()
    const menu = vi.fn()
    const readout = ref('before')
    const p = useChartPeople({ state: () => state.value, send: c => sent.push(c), go, menu, readout: withReadout ? readout : undefined })
    return { ...p, state, sent, go, menu, readout }
}
const ANN = { id: 'ann', name: 'Ann' }

describe('useChartPeople — picking out', () => {
    it('a click picks someone out; on the one picked out, lets them go; on another, picks them instead', () => {
        const p = people()
        p.spot('ann')
        p.state.value = { ...p.state.value, spotlight: 'ann' }
        p.spot('ann')
        p.spot('ben')
        expect(p.sent).toEqual([{ kind: 'spot', id: 'ann' }, { kind: 'spot', id: null }, { kind: 'spot', id: 'ben' }])
    })

    it('with someone picked out, the rest step back, but not the one pointed at', () => {
        const p = people({ spotlight: 'ann', hover: 'ben' })
        expect([p.dim('ann'), p.dim('ben'), p.dim('cy')]).toEqual([false, false, true])
        expect([p.lit('ann'), p.lit('ben'), p.lit('cy')]).toEqual([true, true, false])
        expect(people({ hover: 'ben' }).dim('cy')).toBe(false)
        expect(people().lit('ann')).toBe(false)
    })

    it('the one picked out is drawn last, over everyone; with nobody picked out the order stands', () => {
        const list = [{ id: 'ann' }, { id: 'ben' }, { id: 'cy' }]
        expect(people({ spotlight: 'ann' }).spotLast(list).map(x => x.id)).toEqual(['ben', 'cy', 'ann'])
        expect(people().spotLast(list)).toBe(list)
    })
})

describe('useChartPeople — pointing, going and the menu', () => {
    it('pointing says who and what a click does, and swells their dot; leaving clears both', () => {
        const p = people()
        p.point(ANN)
        expect(p.readout.value).toBe(`Ann${WHO_TIP}`)
        expect(WHO_TIP).toContain('double-click to go to them')
        p.point(ANN, 'Ann: 3 events')
        expect(p.readout.value).toBe('Ann: 3 events')
        p.point(null)
        expect(p.readout.value).toBe('')
        expect(p.sent).toEqual([{ kind: 'hover', id: 'ann' }, { kind: 'hover', id: 'ann' }, { kind: 'hover', id: null }])
    })

    it('a chart without a line above it still swells the dot', () => {
        const p = people({}, false)
        p.point(ANN)
        expect(p.readout.value).toBe('before')
        expect(p.sent).toEqual([{ kind: 'hover', id: 'ann' }])
        p.hover(null)
        expect(p.sent.at(-1)).toEqual({ kind: 'hover', id: null })
    })

    it('a double-click goes to them on the map', () => {
        const p = people()
        p.fly('ann')
        expect(p.sent).toEqual([{ kind: 'fly', id: 'ann' }])
    })

    it("a right-click has the window's menu instead of the browser's", () => {
        const p = people()
        const e = new MouseEvent('contextmenu', { cancelable: true })
        p.menuOf(e, 'ann')
        expect(e.defaultPrevented).toBe(true)
        expect(p.menu).toHaveBeenCalledWith(e, 'ann')
    })

    it("a place opens its own chart, and the click is not the chart's too", () => {
        const p = people()
        const e = new MouseEvent('click', { bubbles: true })
        const stop = vi.spyOn(e, 'stopPropagation')
        p.toPlace('mill', e)
        expect(stop).toHaveBeenCalled()
        p.toPlace('keep')
        expect(p.go.mock.calls).toEqual([['crowd', { place: 'mill' }], ['crowd', { place: 'keep' }]])
        expect(PLACE_TIP).toContain('who was there')
    })
})
