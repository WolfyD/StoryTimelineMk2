/**
 * The map's settings at the foot of the cast window (`MapCastSettings`): each one shows what the map
 * said and sends back just what changed. MapCastApp.test.ts proves the page shows them and passes them on.
 */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import MapCastSettings from '@/components/MapCastSettings.vue'
import type { CastCommand, CastPrefs, CastTiming } from '@/utils/mapCast'

const PREFS: CastPrefs = { movement: 'glide', trail: 20, flight: 'full', fade: true, roads: 0, places: 'time' }

function settings(prefs: Partial<CastPrefs> = {}, timing: CastTiming | null = null) {
    return mount(MapCastSettings, { props: { prefs: { ...PREFS, ...prefs }, timing } })
}
const sent = (w: ReturnType<typeof settings>) => (w.emitted('send') ?? []).map(e => e[0] as CastCommand)
const row = (w: ReturnType<typeof settings>, name: string) => w.findAll('.set-row').find(r => r.find('span').text() === name)!
const options = (w: ReturnType<typeof settings>, name: string) =>
    row(w, name).findAll('option').map(o => [o.attributes('value'), o.text()])

describe('MapCastSettings — what the map has', () => {
    it('a fold headed Map settings, closed until opened', () => {
        const w = settings()
        expect(w.element.tagName).toBe('DETAILS')
        expect((w.element as HTMLDetailsElement).open).toBe(false)
        expect(w.find('summary').text()).toBe('Map settings')
        expect(w.findAll('.set-row span').map(s => s.text())).toEqual(['Movement', 'Flight', 'Descent fade', 'Roads shown', 'Places show'])
    })

    it('every setting shows what the map said', () => {
        const w = settings({ movement: 'comet', trail: 35, flight: 'ends', fade: false, roads: 25, places: 'flow' })
        const value = (name: string) => (row(w, name).find('select, input').element as HTMLInputElement).value
        expect(value('Movement')).toBe('comet')
        expect(value('Trail length (%)')).toBe('35')
        expect(value('Flight')).toBe('ends')
        expect((row(w, 'Descent fade').find('input').element as HTMLInputElement).checked).toBe(false)
        expect(value('Roads shown')).toBe('25')
        expect(value('Places show')).toBe('flow')
        expect((settings().find('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true)
    })

    it('offers every movement, flight and place measure, and all the roads or the busiest few', () => {
        const w = settings()
        expect(options(w, 'Movement')).toEqual([['glide', 'Glide'], ['trail', 'Dashed trail'], ['flow', 'Flowing trail'], ['comet', 'Comet']])
        expect(options(w, 'Flight')).toEqual([['full', 'Every level'], ['ends', 'Ends only'], ['cut', 'Arrive']])
        expect(options(w, 'Roads shown')).toEqual([['0', 'All'], ['10', 'Busiest 10'], ['25', 'Busiest 25'], ['50', 'Busiest 50']])
        expect(options(w, 'Places show')).toEqual([['time', 'Time spent'], ['flow', 'Arrivals vs departures']])
    })

    it('a trail length only for a movement that leaves a trail, from none to all of the story', () => {
        expect(settings().text()).not.toContain('Trail length')
        for (const movement of ['trail', 'flow', 'comet'] as const) {
            const input = row(settings({ movement }), 'Trail length (%)').find('input')
            expect(input.attributes()).toMatchObject({ type: 'number', min: '0', max: '100', step: '5' })
        }
    })

    it("what a drag cost, in a Debug build only, to a tenth of a millisecond", () => {
        expect(settings().find('.timing').exists()).toBe(false)
        const t = settings({}, { frame: 1.26, sum: 2, draw: 0.04, paint: 12.345 }).find('.timing').text().replace(/\s+/g, ' ')
        expect(t).toBe('frame 1.3 ms · summary 2.0 ms · build 0.0 ms · paint 12.3 ms')
    })
})

describe('MapCastSettings — changing one', () => {
    it('sends just the one that changed, as the map keeps it', async () => {
        const w = settings({ movement: 'trail' })
        await row(w, 'Movement').find('select').setValue('comet')
        await row(w, 'Trail length (%)').find('input').setValue('35')
        await row(w, 'Flight').find('select').setValue('cut')
        await row(w, 'Descent fade').find('input').setValue(false)
        await row(w, 'Roads shown').find('select').setValue('50')
        await row(w, 'Places show').find('select').setValue('flow')
        expect(sent(w)).toEqual([
            { kind: 'prefs', prefs: { movement: 'comet' } },
            { kind: 'prefs', prefs: { trail: 35 } },
            { kind: 'prefs', prefs: { flight: 'cut' } },
            { kind: 'prefs', prefs: { fade: false } },
            { kind: 'prefs', prefs: { roads: 50 } },
            { kind: 'prefs', prefs: { places: 'flow' } },
        ])
    })

    it('the fade turned back on, and every road again, are sent too', async () => {
        const w = settings({ fade: false, roads: 25 })
        await row(w, 'Descent fade').find('input').setValue(true)
        await row(w, 'Roads shown').find('select').setValue('0')
        expect(sent(w)).toEqual([{ kind: 'prefs', prefs: { fade: true } }, { kind: 'prefs', prefs: { roads: 0 } }])
    })

    it('holds nothing of its own: what shows is what the map says next', async () => {
        const w = settings()
        await row(w, 'Movement').find('select').setValue('trail')
        expect(w.text()).not.toContain('Trail length')
        await w.setProps({ prefs: { ...PREFS, movement: 'trail' } })
        expect(w.text()).toContain('Trail length')
    })
})
