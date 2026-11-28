import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import RelationsSidebar, { type Mode } from '@/components/RelationsSidebar.vue'
import { categoryColor } from '@/utils/relationsGraph'
import type { CharacterItem } from '@/types/models'

// The sidebar holds nothing of its own, so every case is: these props in, this on screen, this
// emitted. The page's own test drives it through the page.

const who = (Id: string, Name: string, extra: Partial<CharacterItem> = {}) =>
  ({ Id, Name, Color: null, BirthYear: null, DeathYear: null, ...extra }) as unknown as CharacterItem

const ann = who('a', 'Ann', { BirthYear: 1180, Color: '#ff0000' })
const bo = who('b', 'Bo')

const models = {
  mode: 'clusters' as Mode, search: '', chordBy: 'faction' as const, arcSpread: 50, arcRows: false,
  knotRoom: 50, haloOn: true, chainWrap: false, crossFade: 100, yearOn: false, year: 1200,
  pathFrom: '', pathTo: '', showPath: false,
}

const make = (over: Record<string, unknown> = {}) => mount(RelationsSidebar, {
  props: {
    ...models,
    matches: [], hasFactions: true, chordPickLabel: '', chordRows: [], range: null,
    categories: [], treeShown: [], hiddenCategories: [], sorted: [ann, bo], pathText: '',
    selected: null, selectedTies: [], loners: [],
    ...over,
  },
})

const block = (w: ReturnType<typeof make>, text: string) => w.findAll('.rel-block').find(b => b.text().includes(text))

describe('RelationsSidebar', () => {
  it('seven view buttons; a click asks for that view, the lit one is the current, the hint is its own', async () => {
    const w = make({ mode: 'arc' })
    const buttons = w.findAll('.rel-modes button')
    expect(buttons.map(b => b.text())).toEqual(['Knots', 'Matrix', 'Genogram', 'Arc', 'Sociogram', 'Chord', 'Chain'])
    expect(buttons.filter(b => b.classes('is-on')).map(b => b.text())).toEqual(['Arc'])
    expect(w.find('.rel-modehint').text()).toContain('birth year')
    await buttons[5]!.trigger('click')
    expect(w.emitted('update:mode')).toEqual([['chord']])
  })

  it('search: typing is the page\'s, a hit is a name with its lifespan, a click focuses them', async () => {
    const w = make({ matches: [ann] })
    await w.find('.rel-search input').setValue('an')
    expect(w.emitted('update:search')).toEqual([['an']])
    const hit = w.find('.rel-hits li')
    expect(hit.text()).toContain('Ann')
    expect(hit.find('em').text().replace(/\s/g, '')).toBe('1180–')
    expect(hit.find('.rel-dot').attributes('style')).toContain('background: #ff0000')
    await hit.trigger('click')
    expect(w.emitted('focus')).toEqual([['a']])
    expect(make().find('.rel-hits').exists()).toBe(false)
  })

  it('each view\'s own knob shows in that view alone', () => {
    const knobs: Record<Mode, string[]> = {
      clusters: ['Knot distance'], matrix: [], tree: [], arc: ['Spread', 'Rows by generation'],
      sociogram: ['Crossing ties'], chord: ['Round the circle'], chain: ['Side circles'],
    }
    const all = Object.values(knobs).flat()
    for (const [mode, own] of Object.entries(knobs)) {
      const text = make({ mode }).text()
      for (const k of all) expect(text.includes(k), `${mode}: ${k}`).toBe(own.includes(k))
    }
  })

  it('the sliders and boxes write back to the page', async () => {
    let w = make({ mode: 'clusters' })
    await w.find('input[type="range"]').setValue('70')
    expect(w.emitted('update:knotRoom')).toEqual([[70]])

    w = make({ mode: 'arc' })
    await w.find('input[type="range"]').setValue('20')
    await w.find('input[type="checkbox"]').setValue(true)
    expect(w.emitted('update:arcSpread')).toEqual([[20]])
    expect(w.emitted('update:arcRows')).toEqual([[true]])

    w = make({ mode: 'sociogram' })
    await w.find('input[type="range"]').setValue('10')
    expect(w.emitted('update:crossFade')).toEqual([[10]])

    w = make({ mode: 'chain' })
    await w.find('input[type="checkbox"]').setValue(false)
    expect(w.emitted('update:haloOn')).toEqual([[false]])
    const wrap = block(w, 'Side circles')!.find('button')
    expect(wrap.text()).toBe('Fit the chain on screen')
    await wrap.trigger('click')
    expect(w.emitted('update:chainWrap')).toEqual([[true]])
    const wrapped = make({ mode: 'chain', chainWrap: true })
    const back = block(wrapped, 'Side circles')!.find('button')
    expect(back.text()).toBe('Straighten the chain out')
    await back.trigger('click')
    expect(wrapped.emitted('update:chainWrap')).toEqual([[false]])
  })

  it('chord: factions or kinds, a different word for each, and a nudge when nobody has a faction', async () => {
    const w = make({ mode: 'chord' })
    const [factions, kinds] = block(w, 'Round the circle')!.findAll('button')
    expect(factions!.classes('is-on')).toBe(true)
    expect(w.text()).toContain('One arc per faction')
    await kinds!.trigger('click')
    expect(w.emitted('update:chordBy')).toEqual([['kind']])
    expect(make({ mode: 'chord', chordBy: 'kind' }).text()).toContain('One arc per kind')
    expect(make({ mode: 'chord', hasFactions: false }).text()).toContain('one arc and nothing to cross between')
    expect(make({ mode: 'chord', chordBy: 'kind', hasFactions: false }).text()).not.toContain('one arc and nothing')
    expect(make({ mode: 'sociogram', hasFactions: false }).text()).toContain('one ring and no boxes')
    expect(make({ mode: 'sociogram' }).text()).not.toContain('one ring and no boxes')
  })

  it('chord: what was clicked is listed under its heading, the first 120, and a click focuses', async () => {
    expect(make({ mode: 'chord' }).find('.rel-block--chord').exists()).toBe(false)
    expect(make({ mode: 'chord', chordPickLabel: 'F1 — 0 ties' }).find('.rel-block--chord').text()).toContain('Nothing in it.')

    const rows = Array.from({ length: 125 }, (_, i) => ({ key: `k${i}`, id: `p${i}`, text: `T${i}`, sub: 'friend', color: '#00ff00' }))
    const w = make({ mode: 'chord', chordPickLabel: 'F1 — 125 ties', chordRows: rows })
    const list = w.find('.rel-block--chord')
    expect(list.find('h3').text()).toBe('F1 — 125 ties')
    expect(list.findAll('li')).toHaveLength(120)
    expect(list.text()).toContain('…and 5 more.')
    await list.findAll('li')[3]!.trigger('click')
    expect(w.emitted('focus')).toEqual([['p3']])
    // Only on the chord: a pick left behind is not shown in another view.
    expect(make({ mode: 'matrix', chordPickLabel: 'F1 — 125 ties', chordRows: rows }).find('.rel-block--chord').exists()).toBe(false)
  })

  it('the year: only when somebody is dated, the slider dead until it is ticked, the tree\'s own words', async () => {
    expect(block(make(), 'As of year')).toBeUndefined()
    const w = make({ range: { min: 1100, max: 1300 } })
    const year = block(w, 'As of year')!
    const slider = year.find('input[type="range"]')
    expect(slider.attributes('min')).toBe('1100')
    expect(slider.attributes('max')).toBe('1300')
    expect((slider.element as HTMLInputElement).disabled).toBe(true)
    expect(year.find('b').exists()).toBe(false)
    await year.find('input[type="checkbox"]').setValue(true)
    expect(w.emitted('update:yearOn')).toEqual([[true]])

    const on = block(make({ range: { min: 1100, max: 1300 }, yearOn: true, year: 1250 }), 'As of year')!
    expect((on.find('input[type="range"]').element as HTMLInputElement).disabled).toBe(false)
    expect(on.find('b').text()).toBe('1250')
    const live = make({ range: { min: 1100, max: 1300 }, yearOn: true, year: 1250 })
    await block(live, 'As of year')!.find('input[type="range"]').setValue('1260')
    expect(live.emitted('update:year')).toEqual([[1260]])
    expect(block(make({ range: { min: 1, max: 2 }, mode: 'tree' }), 'As of year')!.text()).toContain('a cross on whoever had died')
  })

  it('the legend: ticked is what is drawn — shown on the genogram, not hidden elsewhere — and a change toggles', async () => {
    const cats = { categories: ['family', 'hostile'], treeShown: ['hostile'], hiddenCategories: ['hostile'] }
    const ticks = (w: ReturnType<typeof make>) => block(w, 'Kinds')!.findAll('input').map(i => (i.element as HTMLInputElement).checked)
    expect(ticks(make({ ...cats, mode: 'clusters' }))).toEqual([true, false])
    expect(ticks(make({ ...cats, mode: 'tree' }))).toEqual([false, true])
    expect(block(make({ ...cats, mode: 'tree' }), 'Kinds')!.text()).toContain('Off by default here')

    const w = make(cats)
    expect(block(w, 'Kinds')!.find('.rel-dot').attributes('style')).toContain(`background: ${categoryColor('family')}`)
    await block(w, 'Kinds')!.findAll('input')[1]!.trigger('change')
    expect(w.emitted('toggleCategory')).toEqual([['hostile']])
    expect(block(make(), 'Kinds')).toBeUndefined()
  })

  it('the path finder: everyone in both lists, the answer under them, and the route box in matrix and tree only', async () => {
    const w = make({ pathText: 'Ann is Bo\'s mother.' })
    const [from, to] = w.findAll('.rel-select')
    expect(from!.findAll('option').map(o => o.text())).toEqual(['Someone…', 'Ann', 'Bo'])
    expect(to!.findAll('option').map(o => o.text())).toEqual(['…and someone else', 'Ann', 'Bo'])
    await from!.setValue('a')
    await to!.setValue('b')
    expect(w.emitted('update:pathFrom')).toEqual([['a']])
    expect(w.emitted('update:pathTo')).toEqual([['b']])
    expect(w.find('.rel-path').text()).toBe('Ann is Bo\'s mother.')
    expect(make().find('.rel-path').exists()).toBe(false)

    const route = (mode: Mode) => block(make({ mode }), 'How are they related?')!.find('input[type="checkbox"]')
    for (const m of ['clusters', 'arc', 'sociogram', 'chord', 'chain'] as Mode[]) expect(route(m).exists(), m).toBe(false)
    expect(block(make({ mode: 'tree' }), 'How are they related?')!.text()).toContain('Show the route on the chart')
    const box = make({ mode: 'matrix' })
    expect(block(box, 'How are they related?')!.text()).toContain('Show the route on the grid')
    await block(box, 'How are they related?')!.find('input[type="checkbox"]').setValue(true)
    expect(box.emitted('update:showPath')).toEqual([[true]])
  })

  it('the selected character\'s ties, worded from their end, and who is related to nobody; a click on either focuses', async () => {
    expect(make({ selected: ann }).text()).toContain('No relations recorded.')
    const w = make({
      selected: ann,
      selectedTies: [{ id: 1, otherId: 'b', other: 'Bo', label: 'mother of', color: '#123456' }],
      loners: [bo],
    })
    // The path finder's lists name Ann too, so the block is found by its heading.
    const ties = w.findAll('.rel-block').find(b => b.find('h3').exists() && b.find('h3').text() === 'Ann')!
    expect(ties.find('.rel-hint').exists()).toBe(false)
    expect(ties.find('.rel-tie-text').text()).toBe('mother of Bo')
    await ties.find('li').trigger('click')
    await block(w, 'Not related to anyone')!.find('li').trigger('click')
    expect(w.emitted('focus')).toEqual([['b'], ['b']])
    expect(block(make(), 'Not related to anyone')).toBeUndefined()
  })

  it('Reset view always; Unpin all only where things get pinned', async () => {
    const w = make({ mode: 'clusters' })
    const tools = w.findAll('.rel-tools button')
    expect(tools.map(b => b.text())).toEqual(['Reset view', 'Unpin all'])
    await tools[0]!.trigger('click')
    await tools[1]!.trigger('click')
    expect(w.emitted('resetView')).toHaveLength(1)
    expect(w.emitted('unpinAll')).toHaveLength(1)
    expect(make({ mode: 'matrix' }).findAll('.rel-tools button').map(b => b.text())).toEqual(['Reset view'])
  })
})
