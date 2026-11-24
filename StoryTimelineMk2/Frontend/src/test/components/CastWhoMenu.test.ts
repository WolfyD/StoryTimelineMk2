import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import CastWhoMenu from '@/components/CastWhoMenu.vue'

const props = { name: 'Ana', colour: '#ff0000', followed: true, following: false, canPrev: true, canNext: false }
const labels = (w: ReturnType<typeof mount>) => w.findAll('button').map(b => b.text())

describe('CastWhoMenu', () => {
    it('names the character, offers every entry, and greys a step with nowhere to go', () => {
        const w = mount(CastWhoMenu, { props })
        expect(w.find('.menu-title').text()).toBe('Ana')
        expect(labels(w)).toEqual([
            'Open their character sheet', 'Show only Ana', 'Hide from the map',
            'Show only their whole journey', 'Their previous appearance', 'Their next appearance',
        ])
        const buttons = w.findAll('button')
        expect(buttons[4]!.attributes('disabled')).toBeUndefined()
        expect(buttons[5]!.attributes('disabled')).toBeDefined()
    })

    it('offers to show someone hidden, and everyone again only while some are hidden', () => {
        const w = mount(CastWhoMenu, { props: { ...props, followed: false, following: true } })
        expect(labels(w)).toContain('Show on the map')
        expect(labels(w)).toContain('Show everyone again')
    })

    it('each entry says which it was', async () => {
        const w = mount(CastWhoMenu, { props: { ...props, following: true, canNext: true } })
        for (const b of w.findAll('button')) await b.trigger('click')
        expect(w.emitted('pick')!.map(e => e[0])).toEqual(['sheet', 'only', 'toggle', 'everyone', 'journey', 'prev', 'next'])
    })
})
