import { describe, it, expect, afterEach } from 'vitest'
import { effectScope, nextTick, type EffectScope } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import CalendarSection from '@/components/CalendarSection.vue'
import CalendarLodSection from '@/components/CalendarLodSection.vue'
import { useYearDefinition } from '@/composables/useYearDefinition'
import { useLodProfile, yearAndWider } from '@/composables/useLodProfile'

/**
 * The calendar editor's section frame and its LOD section on their own. The page test (CalendarApp.test.ts)
 * covers them inside the editor, with the one-help-at-a-time rule across every section.
 */

const wrappers: VueWrapper[] = []
const scopes: EffectScope[] = []
afterEach(() => {
    wrappers.splice(0).forEach(w => w.unmount())
    scopes.splice(0).forEach(s => s.stop())
})

function section(props: Record<string, unknown> = {}) {
    const w = mount(CalendarSection, {
        props: { id: 'months', title: 'Months', help: 'How months work', openHelp: null, 'onUpdate:openHelp': (v: string | null) => w.setProps({ openHelp: v }), ...props },
        slots: { default: '<p class="body">the body</p>', actions: '<button class="act">Act</button>' },
        attachTo: document.body,   // isVisible reads the computed display
    })
    wrappers.push(w)
    return w
}

describe('CalendarSection', () => {
    it('shows its title, its actions and its body', () => {
        const w = section()
        expect(w.find('.section-title').text()).toBe('Months')
        expect(w.find('.header-right .act').exists()).toBe(true)
        expect(w.find('.body').isVisible()).toBe(true)
        expect(w.find('.collapse-chevron').classes()).toContain('expanded')
    })

    it('folds and unfolds from its header, the count showing only while folded', async () => {
        const w = section({ count: 3 })
        expect(w.find('.section-count').exists()).toBe(false)
        await w.find('.section-title-group').trigger('click')
        expect(w.find('.body').isVisible()).toBe(false)
        expect(w.find('.collapse-chevron').classes()).not.toContain('expanded')
        expect(w.find('.section-count').text()).toBe('3')
        await w.find('.section-title-group').trigger('click')
        expect(w.find('.body').isVisible()).toBe(true)
    })

    it('no count, no badge, even folded; a count of 0 still shows', async () => {
        const w = section()
        await w.find('.section-title-group').trigger('click')
        expect(w.find('.section-count').exists()).toBe(false)
        await w.setProps({ count: 0 })
        expect(w.find('.section-count').text()).toBe('0')
    })

    it('the info button opens and closes its help through openHelp', async () => {
        const w = section()
        await w.find('.info-btn').trigger('click')
        expect(w.emitted('update:openHelp')![0]).toEqual(['months'])
        expect(w.find('.help-bubble').text()).toBe('How months work')
        expect(w.find('.info-btn').classes()).toContain('active')
        await w.find('.info-btn').trigger('click')
        expect(w.emitted('update:openHelp')![1]).toEqual([null])
        expect(w.find('.help-bubble').exists()).toBe(false)
    })

    it('another section\'s help open means none here; no help, no button', async () => {
        const w = section({ openHelp: 'weeks' })
        expect(w.find('.help-bubble').exists()).toBe(false)
        await w.find('.info-btn').trigger('click')
        expect(w.emitted('update:openHelp')![0]).toEqual(['months'])
        const bare = section({ help: undefined, openHelp: 'months' })
        expect(bare.find('.info-btn').exists()).toBe(false)
        expect(bare.find('.help-bubble').exists()).toBe(false)
    })

    it('a click on an action does not fold the section', async () => {
        const w = section()
        await w.find('.act').trigger('click')
        expect(w.find('.body').isVisible()).toBe(true)
    })
})

function lodSection(openHelp: string | null = null) {
    const scope = effectScope()
    scopes.push(scope)
    const { year, lod } = scope.run(() => {
        const year = useYearDefinition()
        return { year, lod: useLodProfile(year) }
    })!
    lod.lodLevels.value = yearAndWider()
    const w = mount(CalendarLodSection, {
        props: { lod, helpLod: 'LOD help', helpTickDist: 'Tick help', openHelp, 'onUpdate:openHelp': (v: string | null) => w.setProps({ openHelp: v }) },
    })
    wrappers.push(w)
    return { w, lod, year }
}

describe('CalendarLodSection', () => {
    it('lists the levels, YEARS locked, with a tick-distance row each', () => {
        const { w } = lodSection()
        expect(w.find('.section-title').text()).toBe('LOD Profile')
        expect(w.findAll('tbody tr')).toHaveLength(4)
        expect(w.findAll('tbody tr')[3]!.find('.years-lock').exists()).toBe(true)
        expect(w.findAll('tbody tr')[0]!.find('.btn-icon').exists()).toBe(true)
        expect(w.findAll('.tickdist-row').map(r => r.find('.tickdist-key').text())).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS'])
    })

    it('the profile name edits the page\'s profile', async () => {
        const { w, lod } = lodSection()
        await w.find('.field input').setValue('Fine')
        expect(lod.lodProfileName.value).toBe('Fine')
    })

    it('Sort and Auto LOD act without folding the section', async () => {
        const { w, lod } = lodSection()
        lod.lodLevels.value = [...yearAndWider()].reverse()
        await nextTick()
        const [sort, auto] = w.findAll('.header-right .btn')
        await sort!.trigger('click')
        expect(lod.lodLevels.value[0]!.formatKey).toBe('MILLENNIA')
        expect(lod.lodManuallyEdited.value).toBe(true)
        await auto!.trigger('click')
        expect(lod.lodManuallyEdited.value).toBe(false)
        expect(lod.lodLevels.value.at(-1)!.formatKey).toBe('DAYS')
        expect(w.find('.data-table').isVisible()).toBe(true)
    })

    it('editing a key or a step marks the profile edited by hand', async () => {
        const { w, lod } = lodSection()
        const row = w.findAll('tbody tr')[0]!
        await row.find('input.tbl-input').setValue('EONS')
        expect(lod.lodLevels.value[0]!.formatKey).toBe('EONS')
        expect(lod.lodManuallyEdited.value).toBe(true)
        lod.lodManuallyEdited.value = false
        await row.find('input.step-input').setValue('500')
        expect(lod.lodLevels.value[0]!.stepFraction).toBe(500)
        expect(lod.lodManuallyEdited.value).toBe(true)
    })

    it('the ½ button switches the steps to fractions, and a fraction typed there lands', async () => {
        const { w, lod } = lodSection()
        await w.find('.frac-btn').trigger('click')
        expect(w.find('.frac-btn').classes()).toContain('active')
        const frac = w.findAll('tbody tr')[3]!.find('.frac-input')
        await frac.setValue('1/2')
        await frac.trigger('change')
        expect(lod.lodLevels.value[3]!.stepFraction).toBe(0.5)
        expect(lod.lodManuallyEdited.value).toBe(true)
    })

    it('removes a level from its × button', async () => {
        const { w, lod } = lodSection()
        await w.findAll('tbody tr')[0]!.find('.btn-icon').trigger('click')
        expect(lod.lodLevels.value.map(l => l.formatKey)).toEqual(['CENTURIES', 'DECADES', 'YEARS'])
    })

    it('the add form opens, warns on YEARS, cancels, and adds', async () => {
        const { w, lod } = lodSection()
        await w.find('.btn-add').trigger('click')
        const row = w.find('.add-lod-row')
        await row.find('input[type="text"]').setValue('YEARS')
        expect(w.find('.add-lod-warn').exists()).toBe(true)
        expect(row.find('.btn-primary').attributes('disabled')).toBeDefined()
        await row.find('.btn-secondary').trigger('click')
        expect(w.find('.add-lod-row').exists()).toBe(false)
        await w.find('.btn-add').trigger('click')
        await w.find('.add-lod-row input[type="text"]').setValue('DAYS')
        await w.find('.add-lod-row input[type="number"]').setValue('0.01')
        await w.find('.add-lod-row .btn-primary').trigger('click')
        expect(lod.lodLevels.value.at(-1)).toMatchObject({ formatKey: 'DAYS', stepFraction: 0.01 })
        expect(w.find('.add-lod-row').exists()).toBe(false)
    })

    it('a row dragged onto another moves there', async () => {
        const { w, lod } = lodSection()
        const rows = w.findAll('tbody tr')
        await rows[0]!.trigger('dragstart', { dataTransfer: { effectAllowed: '' } })
        expect(w.findAll('tbody tr')[0]!.classes()).toContain('lod-dragging')
        await rows[2]!.trigger('dragover')
        expect(w.findAll('tbody tr')[2]!.classes()).toContain('lod-drag-over')
        await rows[2]!.trigger('drop')
        expect(lod.lodLevels.value.map(l => l.formatKey)).toEqual(['CENTURIES', 'DECADES', 'MILLENNIA', 'YEARS'])
    })

    it('tick distances: typed, cleared, and Auto', async () => {
        const { w, lod } = lodSection()
        const td = w.findAll('.tickdist-input')
        await td[3]!.setValue('90')
        expect(lod.lodLevels.value[3]!.tickDistance).toBe(90)
        await td[3]!.setValue('')
        expect(lod.lodLevels.value[3]!.tickDistance).toBeUndefined()
        await w.find('.sub-section .btn').trigger('click')
        expect(lod.lodLevels.value.map(l => l.tickDistance)).toEqual([300, 200, 130, undefined])
    })

    it('two helps: the section\'s and the tick distance\'s, one at a time', async () => {
        const { w } = lodSection()
        await w.find('.section-header-row .info-btn').trigger('click')
        expect(w.find('.help-bubble').text()).toBe('LOD help')
        await w.find('.sub-section .info-btn').trigger('click')
        expect(w.findAll('.help-bubble').map(b => b.text())).toEqual(['Tick help'])
        expect(w.emitted('update:openHelp')!.at(-1)).toEqual(['tickdist'])
        await w.find('.sub-section .info-btn').trigger('click')
        expect(w.find('.help-bubble').exists()).toBe(false)
    })
})
