import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import type { CastState } from '@/utils/mapCast'

/**
 * Who is on the map, in the cast window. The page's own tests (MapCastApp.test.ts) prove what it asks
 * reaches the map, and that the search and folds are kept per timeline; here it is what the list shows
 * and what it asks for. `reveal` is watched rather than run: jsdom lays nothing out.
 */

const r = vi.hoisted(() => ({ reveal: vi.fn() }))
vi.mock('@/utils/modal', async importOriginal => ({ ...(await importOriginal<object>()), reveal: r.reveal }))

import CastPeopleList from '@/components/CastPeopleList.vue'

const person = (id: string, name: string, colour = '#112233') => ({ id, name, colour, next: true, prev: false })
const flat = { key: 'all', label: '', ids: ['ada', 'bo', 'cy'], colour: null, own: false }
const families = {
    grouping: 'family' as const,
    sections: [
        { key: 'f:mill', label: 'Mill family', ids: ['ada', 'bo'], colour: '#336699', own: true },
        { key: 'f:alone', label: 'Alone', ids: ['cy'], colour: '#993333', own: false },
    ],
}
const state = (over: Partial<CastState> = {}): CastState => ({
    kind: 'state', timeOn: true,
    cast: [person('ada', 'Ada'), person('bo', 'Bo', '#445566'), person('cy', 'Cy')],
    sections: [flat], following: null, grouping: 'none', focus: null, facts: null,
    prefs: { movement: 'glide', trail: 20, flight: 'full', fade: true, roads: 0, places: 'time' },
    clock: { at: 100, from: null, text: 'Spring 1203' },
    timing: null, spotlight: null, hover: null, detail: null,
    ...over,
})

/** Mounted as the page mounts it: the search and folds go out and come back in. */
function list(over: Partial<CastState> = {}, query = '', closed: string[] = []) {
    const w: VueWrapper = mount(CastPeopleList, {
        props: {
            state: state(over), query, closed: new Set(closed),
            'onUpdate:query': (v: string) => w.setProps({ query: v }),
            'onUpdate:closed': (v: Set<string>) => w.setProps({ closed: v }),
        },
    })
    return w
}
const names = (w: VueWrapper) => w.findAll('.cast-row .who').map(b => b.text())
const rowOf = (w: VueWrapper, id: string) => w.find(`[data-who="${id}"]`)
const box = (w: VueWrapper, id: string) => rowOf(w, id).find('input').element as HTMLInputElement
const button = (w: VueWrapper, text: string) => w.findAll('button').find(b => b.text().includes(text))
const sent = (w: VueWrapper) => (w.emitted('send') ?? []).map(e => e[0])
const heads = (w: VueWrapper) => w.findAll('.cast-group-head')
const groupBox = (w: VueWrapper, i: number) => heads(w)[i]!.find('input[type="checkbox"]').element as HTMLInputElement
const closedNow = (w: VueWrapper) => [...(w.props() as { closed: Set<string> }).closed].sort()

const realContext = HTMLCanvasElement.prototype.getContext
beforeEach(() => r.reveal.mockClear())
afterEach(() => { HTMLCanvasElement.prototype.getContext = realContext })

describe('CastPeopleList — who is on the map', () => {
    it('with nobody anywhere yet says so, and offers nothing to search or tick', () => {
        const w = list({ cast: [], sections: [] })
        expect(w.find('.side-head').text()).toBe('Who is on the map')
        expect(w.text()).toContain('Nobody in this timeline has been anywhere yet.')
        expect(w.find('.search-row').exists()).toBe(false)
        expect(w.find('.cast-list').exists()).toBe(false)
    })

    it('lists each in their colour, ticked if on the map, and how many of them are', () => {
        const w = list({ following: ['ada', 'bo'] })
        expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
        expect(rowOf(w, 'bo').find('.place-dot').attributes('style')).toContain('background: #445566')
        expect([box(w, 'ada').checked, box(w, 'bo').checked, box(w, 'cy').checked]).toEqual([true, true, false])
        expect(rowOf(w, 'ada').find('input').attributes('aria-label')).toBe('Take them off the map')
        expect(rowOf(w, 'cy').find('input').attributes('aria-label')).toBe('Show them on the map')
        expect(w.find('.list-head .side-note').text()).toBe('2 of 3 on the map')
        expect(list().find('.list-head .side-note').text()).toBe('3 of 3 on the map')
        expect(list({ following: [] }).find('.list-head .side-note').text()).toBe('0 of 3 on the map')
    })

    it('a box takes one off the map, leaving everyone else, or puts one back', async () => {
        const w = list()
        await rowOf(w, 'bo').find('input').trigger('change')
        const hidden = list({ following: ['ada'] })
        await rowOf(hidden, 'cy').find('input').trigger('change')
        expect(sent(w)).toEqual([{ kind: 'follow', ids: ['ada', 'cy'] }])
        expect(sent(hidden)).toEqual([{ kind: 'follow', ids: ['ada', 'cy'] }])
    })

    it('All and None ask for everyone and nobody', async () => {
        const w = list()
        await button(w, 'All')!.trigger('click')
        await button(w, 'None')!.trigger('click')
        expect(sent(w)).toEqual([{ kind: 'follow', ids: null }, { kind: 'follow', ids: [] }])
    })

    it('a click on a name picks them out, the second of a double does not, and the double flies there', async () => {
        const w = list()
        const who = rowOf(w, 'ada').find('.who')
        expect(who.attributes('data-tip')).toBe('Pick them out on the map — double-click to go to them')
        await who.trigger('click', { detail: 1 })
        await who.trigger('click', { detail: 2 })
        await who.trigger('dblclick')
        expect(w.emitted('spot')).toEqual([['ada']])
        expect(sent(w)).toEqual([{ kind: 'fly', id: 'ada' }])
    })

    it('marks who is picked out and who is pointed at', () => {
        const w = list({ spotlight: 'ada', hover: 'bo' })
        expect(rowOf(w, 'ada').classes()).toContain('on')
        expect(rowOf(w, 'ada').find('.who').attributes('data-tip')).toBe('Put them back among everyone — double-click to go to them')
        expect(rowOf(w, 'bo').classes()).toContain('hot')
        expect(rowOf(w, 'bo').classes()).not.toContain('on')
        expect(rowOf(w, 'cy').classes()).not.toContain('hot')
        expect(rowOf(w, 'ada').classes()).not.toContain('nested')
    })

    it('pointing at a row and away says so, and a right-click asks for their menu', async () => {
        const w = list()
        await rowOf(w, 'bo').trigger('mouseenter')
        await rowOf(w, 'bo').trigger('mouseleave')
        await rowOf(w, 'cy').trigger('contextmenu')
        expect(w.emitted('hover')).toEqual([['bo'], [null]])
        const [e, id] = w.emitted('menu')![0]!
        expect(e).toBeInstanceOf(MouseEvent)
        expect((e as MouseEvent).defaultPrevented).toBe(true)
        expect(id).toBe('cy')
    })

    it('opened around one character, says whom, or "that character" unnamed, and can show everyone', async () => {
        expect(list().find('.cast-focus').exists()).toBe(false)
        expect(list({ focus: { id: 'ada', name: 'Ada' } }).find('.focus-name').text()).toBe('Around Ada')
        const w = list({ focus: { id: 'ada', name: '' } })
        expect(w.find('.focus-name').text()).toBe('Around that character')
        await w.find('.cast-focus button').trigger('click')
        expect(sent(w)).toEqual([{ kind: 'unfocus' }])
    })

    it('keeps the one the map picks out in view, but not on a tick that leaves them picked', async () => {
        const w = list()
        await w.setProps({ state: state({ spotlight: 'cy' }) })
        await flushPromises()
        expect(r.reveal).toHaveBeenCalledTimes(1)
        const [el, row] = r.reveal.mock.calls[0]!
        expect(el).toBe(w.find('.cast-list').element)
        expect(row).toBe(rowOf(w, 'cy').element)
        await w.setProps({ state: state({ spotlight: 'cy', hover: 'ada' }) })
        await w.setProps({ state: state() })
        await flushPromises()
        expect(r.reveal).toHaveBeenCalledTimes(1)
    })
})

describe('CastPeopleList — the search', () => {
    it('narrows the list as typed, says when it finds nobody, and clears', async () => {
        const w = list()
        expect(w.find('.search-row button').exists()).toBe(false)
        await w.find('.search-row input').setValue('  BO ')
        expect(w.emitted('update:query')!.at(-1)).toEqual(['  BO '])
        expect(names(w)).toEqual(['Bo'])
        await w.find('.search-row input').setValue('zed')
        expect(names(w)).toEqual([])
        expect(w.find('.cast-list .side-note').text()).toBe('Nobody by that name.')
        await w.find('.search-row button').trigger('click')
        expect((w.props() as { query: string }).query).toBe('')
        expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
        expect(w.find('.cast-list .side-note').exists()).toBe(false)
    })

    it('opens on the search it is given', () => {
        const w = list({}, 'cy')
        expect((w.find('.search-row input').element as HTMLInputElement).value).toBe('cy')
        expect(names(w)).toEqual(['Cy'])
    })
})

describe('CastPeopleList — groups', () => {
    it('asks the map for another grouping', async () => {
        const w = list()
        await w.find('select.cast-pick').setValue('faction')
        expect(sent(w)).toEqual([{ kind: 'group', grouping: 'faction' }])
        expect((list(families).find('select.cast-pick').element as HTMLSelectElement).value).toBe('family')
    })

    it('a flat list has no group heads, no Fold all, and is never folded away', () => {
        const w = list({}, '', ['all'])
        expect(heads(w)).toHaveLength(0)
        expect(button(w, 'Fold all')).toBeUndefined()
        expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
    })

    it('heads each group with its colour, its name and how many are in it; members sit under it', () => {
        const w = list(families)
        expect(heads(w).map(h => h.find('.group-name').text())).toEqual(['Mill family', 'Alone'])
        expect(heads(w).map(h => h.find('.pin-count').text())).toEqual(['2', '1'])
        expect(heads(w)[1]!.find('.place-dot').attributes('style')).toContain('background: #993333')
        expect(rowOf(w, 'ada').classes()).toContain('nested')
        expect(w.findAll('.cast-list > li').map(li => li.classes().includes('cast-group-head') ? 'head' : li.attributes('data-who')))
            .toEqual(['head', 'ada', 'bo', 'head', 'cy'])
    })

    it('a group with no colour of its own has no dot and no picker', () => {
        const w = list({ grouping: 'moving', sections: [{ key: 'm:still', label: 'Staying put', ids: ['ada'], colour: null, own: false }] })
        expect(heads(w)[0]!.find('.place-dot').exists()).toBe(false)
        expect(heads(w)[0]!.find('input[type="color"]').exists()).toBe(false)
    })

    it('a caret folds its group away and back', async () => {
        const w = list(families)
        const twisty = () => heads(w)[0]!.find('.twisty')
        expect(twisty().attributes('aria-label')).toBe('Hide them')
        expect(twisty().find('svg').classes()).toContain('open')
        await twisty().trigger('click')
        expect(closedNow(w)).toEqual(['f:mill'])
        expect(names(w)).toEqual(['Cy'])
        expect(heads(w)).toHaveLength(2)
        expect(twisty().attributes('aria-label')).toBe('Show them')
        expect(twisty().find('svg').classes()).not.toContain('open')
        await twisty().trigger('click')
        expect(closedNow(w)).toEqual([])
        expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
    })

    it('Fold all folds every group, and Open all opens them, leaving the folds of another grouping be', async () => {
        const w = list(families, '', ['g:old', 'f:alone'])
        expect(button(w, 'Fold all')!.attributes('data-tip')).toBe('Fold every group')
        await button(w, 'Fold all')!.trigger('click')
        expect(closedNow(w)).toEqual(['f:alone', 'f:mill', 'g:old'])
        expect(names(w)).toEqual([])
        expect(button(w, 'Open all')!.attributes('data-tip')).toBe('Open every group')
        await button(w, 'Open all')!.trigger('click')
        expect(closedNow(w)).toEqual(['g:old'])
        expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
    })

    it('a group the search has emptied is not counted: the rest all folded reads as all folded', () => {
        expect(button(list(families, 'cy', ['f:alone']), 'Open all')).toBeDefined()
        expect(button(list(families, '', ['f:alone']), 'Fold all')).toBeDefined()
        // With every group emptied there is nothing folded: it still offers to fold.
        expect(button(list(families, 'zed'), 'Fold all')).toBeDefined()
    })

    it('Fold all leaves alone a section with no heading, which has no caret to open it again', async () => {
        const w = list({ ...families, sections: [families.sections[0]!, { key: 'rest', label: '', ids: ['cy'], colour: null, own: false }] })
        await button(w, 'Fold all')!.trigger('click')
        expect(closedNow(w)).toEqual(['f:mill'])
        expect(names(w)).toEqual(['Cy'])
        expect(button(w, 'Open all')).toBeDefined()
    })

    it("a group's box is ticked, part-ticked or clear, and ticks the rest on or the whole group off", async () => {
        const some = list({ ...families, following: ['ada', 'cy'] })
        expect([groupBox(some, 0).checked, groupBox(some, 0).indeterminate]).toEqual([false, true])
        expect([groupBox(some, 1).checked, groupBox(some, 1).indeterminate]).toEqual([true, false])
        await heads(some)[0]!.find('input[type="checkbox"]').trigger('change')
        await heads(some)[1]!.find('input[type="checkbox"]').trigger('change')
        expect(sent(some)).toEqual([{ kind: 'follow', ids: ['ada', 'cy', 'bo'] }, { kind: 'follow', ids: ['ada'] }])
        const none = list({ ...families, following: ['cy'] })
        expect([groupBox(none, 0).checked, groupBox(none, 0).indeterminate]).toEqual([false, false])
        expect(heads(none)[0]!.find('input[type="checkbox"]').attributes('aria-label')).toBe('Show all of Mill family')
    })

    it("sets a group's colour, and only a hand-set one has a way back to its own", async () => {
        const w = list(families)
        const picker = heads(w)[0]!.find('input[type="color"]')
        expect((picker.element as HTMLInputElement).value).toBe('#336699')
        ;(picker.element as HTMLInputElement).value = '#ff0000'
        await picker.trigger('change')
        const back = w.findAll('button[aria-label^="Give"]')
        expect(back.map(b => b.attributes('aria-label'))).toEqual(['Give Mill family back its own colour'])
        await back[0]!.trigger('click')
        expect(sent(w)).toEqual([
            { kind: 'colour', group: 'Mill family', colour: '#ff0000' },
            { kind: 'colour', group: 'Mill family', colour: null },
        ])
    })

    it('opens the picker on a colour it can take: any CSS colour as #rrggbb, one it cannot read as grey', () => {
        // A canvas reads a colour back as #rrggbb, and keeps what it had for one it cannot read.
        let fill = ''
        const paint = {
            get fillStyle() { return fill },
            set fillStyle(v: string) { if (v.startsWith('#')) fill = v; else if (v === 'hsl(0 100% 50%)') fill = '#ff0000' },
        }
        HTMLCanvasElement.prototype.getContext = (() => paint) as never
        const groups = (colour: string) => list({ ...families, sections: [{ ...families.sections[0]!, colour }] })
        const value = (w: VueWrapper) => (w.find('input[type="color"]').element as HTMLInputElement).value
        expect(value(groups('hsl(0 100% 50%)'))).toBe('#ff0000')
        expect(value(groups('nonsense'))).toBe('#94a3b8')
    })

    it('with no canvas to read colours, takes a #rrggbb as it is and anything else as grey', () => {
        HTMLCanvasElement.prototype.getContext = (() => null) as never
        const groups = (colour: string) => list({ ...families, sections: [{ ...families.sections[0]!, colour }] })
        const value = (w: VueWrapper) => (w.find('input[type="color"]').element as HTMLInputElement).value
        expect(value(groups('#123abc'))).toBe('#123abc')
        expect(value(groups('hsl(0 100% 50%)'))).toBe('#94a3b8')
    })
})
