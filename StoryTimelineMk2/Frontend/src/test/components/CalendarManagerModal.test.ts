import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
    logError: vi.fn(),
    BackendAPI: {
        GetCalendarList: vi.fn(),
        ExportCalendar: vi.fn(),
        ImportCalendar: vi.fn(),
        DeleteCalendar: vi.fn(),
        GetCalendarById: vi.fn(),
        request: vi.fn(),
        send: vi.fn(),
    },
}))

// Proxy stub: every Phosphor icon becomes an empty span.
vi.mock('@phosphor-icons/vue', () => {
    const cache = new Map<string, object>()
    const isIconKey = (prop: string | symbol): prop is string =>
        typeof prop === 'string' && prop !== 'then' && prop !== 'default' && prop !== '__esModule'
    return new Proxy({}, {
        get(_t, prop) {
            if (!isIconKey(prop)) return undefined
            if (!cache.has(prop)) cache.set(prop, { template: '<span />', name: prop })
            return cache.get(prop)
        },
        has: (_t, prop) => isIconKey(prop),
    })
})

import CalendarManagerModal from '@/components/CalendarManagerModal.vue'
import { BackendAPI, logError } from '@/bridge/api'

const list = () => BackendAPI.GetCalendarList as ReturnType<typeof vi.fn>
const exp = () => BackendAPI.ExportCalendar as ReturnType<typeof vi.fn>
const imp = () => BackendAPI.ImportCalendar as ReturnType<typeof vi.fn>

function mountModal() {
    return mount(CalendarManagerModal, { global: { stubs: { teleport: true } } })
}

describe('CalendarManagerModal — export / import', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
        list().mockResolvedValue([
            { Id: 'cal_default_gregorian', Name: 'Gregorian', UsageCount: 2 },
            { Id: 'c2', Name: 'Elven', UsageCount: 0 },
        ])
    })

    it('Export sends the row id and reports the written path; cancel says nothing', async () => {
        exp().mockResolvedValueOnce({ status: 'ok', path: 'C:\\out\\Elven.json' })
        const wrapper = mountModal()
        await flushPromises()

        const rows = wrapper.findAll('.cal-row')
        expect(rows.length).toBe(2)
        await rows[1]!.find('.action-btn.export').trigger('click')
        await flushPromises()
        expect(exp()).toHaveBeenCalledWith({ id: 'c2' })
        expect(wrapper.find('.notice').text()).toBe('Exported "Elven" to C:\\out\\Elven.json.')

        exp().mockResolvedValueOnce({ status: 'cancelled' })
        await rows[0]!.find('.action-btn.export').trigger('click')
        await flushPromises()
        expect(wrapper.find('.notice').exists()).toBe(false)
        wrapper.unmount()
    })

    it('Import reloads the list, announces the name and warns about a name collision', async () => {
        imp().mockResolvedValueOnce({ status: 'ok', calendarId: 'c3', name: 'Elven', nameCollision: true })
        const wrapper = mountModal()
        await flushPromises()
        expect(list()).toHaveBeenCalledTimes(1)

        await wrapper.find('.import-btn').trigger('click')
        await flushPromises()
        expect(list()).toHaveBeenCalledTimes(2)
        const notice = wrapper.find('.notice')
        expect(notice.classes()).toContain('ok')
        expect(notice.text()).toContain('Imported "Elven".')
        expect(notice.text()).toContain('already existed')
        wrapper.unmount()
    })

    it('a failed import is logged and shown without hiding the list', async () => {
        imp().mockResolvedValueOnce({ status: 'error', message: 'not a calendar file' })
        const wrapper = mountModal()
        await flushPromises()

        await wrapper.find('.import-btn').trigger('click')
        await flushPromises()
        expect(logError).toHaveBeenCalledWith('CalendarManagerModal: import failed', expect.any(Error))
        expect(wrapper.find('.notice.error').text()).toContain('not a calendar file')
        expect(wrapper.findAll('.cal-row').length).toBe(2)
        wrapper.unmount()
    })
})

describe('CalendarManagerModal — the list and its rows', () => {
    const del = () => BackendAPI.DeleteCalendar as ReturnType<typeof vi.fn>
    const send = () => BackendAPI.send as ReturnType<typeof vi.fn>
    const ViewStub = { name: 'CalendarViewModal', props: ['calendarId'], emits: ['close', 'edit'], template: '<div class="view-stub" />' }
    const mountIt = () => mount(CalendarManagerModal, { global: { stubs: { teleport: true, CalendarViewModal: ViewStub } } })

    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
        list().mockResolvedValue([
            { Id: 'cal_default_gregorian', Name: 'Gregorian', UsageCount: 1 },
            { Id: 'c2', Name: 'Elven', UsageCount: 3 },
            { Id: 'c3', Name: 'Dwarven', UsageCount: 0 },
        ])
    })

    it('says Loading, then lists the calendars with how often each is used', async () => {
        let done!: (v: unknown) => void
        list().mockReturnValueOnce(new Promise(r => { done = r }))
        const w = mountIt()
        await flushPromises()
        expect(w.find('.state-msg').text()).toBe('Loading…')
        expect(w.find('[aria-label="Refresh"]').attributes('disabled')).toBeDefined()
        done([{ Id: 'c2', Name: 'Elven', UsageCount: 3 }, { Id: 'c3', Name: 'Dwarven', UsageCount: 0 }, { Id: 'c4', Name: 'Orcish', UsageCount: 1 }])
        await flushPromises()
        const rows = w.findAll('.cal-row')
        expect(rows.map(r => r.find('.cal-name').text())).toEqual(['Elven', 'Dwarven', 'Orcish'])
        expect(rows[0]!.classes()).toContain('in-use')
        expect(rows[0]!.find('.usage-badge').attributes('data-tip')).toBe('Used in 3 timelines')
        expect(rows[1]!.find('.usage-badge').exists()).toBe(false)
        expect(rows[2]!.find('.usage-badge').attributes('data-tip')).toBe('Used in 1 timeline')
        w.unmount()
    })

    it('an empty list invites a first calendar; a failed load is logged and said', async () => {
        list().mockResolvedValueOnce(null)
        const w = mountIt()
        await flushPromises()
        expect(w.find('.state-msg.empty').exists()).toBe(true)

        list().mockRejectedValueOnce(new Error('db locked'))
        await w.find('[aria-label="Refresh"]').trigger('click')
        await flushPromises()
        expect(logError).toHaveBeenCalledWith('CalendarManagerModal: GetCalendarList failed', expect.any(Error))
        expect(w.find('.state-msg.error').text()).toBe('Failed to load calendars: db locked')
        expect(w.findAll('.cal-row')).toHaveLength(0)
        w.unmount()
    })

    it('Edit and New open the editor; View opens the viewer, whose Edit swaps to the editor', async () => {
        const w = mountIt()
        await flushPromises()
        await w.findAll('.cal-row')[1]!.find('.action-btn.edit').trigger('click')
        expect(send()).toHaveBeenLastCalledWith('OpenCalendarEditorWindow', { calendarId: 'c2' })
        await w.find('.new-btn').trigger('click')
        expect(send()).toHaveBeenLastCalledWith('OpenCalendarEditorWindow', { calendarId: null })

        await w.findAll('.cal-row')[2]!.findAll('.action-btn')[0]!.trigger('click')
        const view = w.findComponent(ViewStub)
        expect(view.props('calendarId')).toBe('c3')
        view.vm.$emit('edit', 'c3')
        await flushPromises()
        expect(w.findComponent(ViewStub).exists()).toBe(false)
        expect(send()).toHaveBeenLastCalledWith('OpenCalendarEditorWindow', { calendarId: 'c3' })

        await w.findAll('.cal-row')[0]!.findAll('.action-btn')[0]!.trigger('click')
        w.findComponent(ViewStub).vm.$emit('close')
        await flushPromises()
        expect(w.findComponent(ViewStub).exists()).toBe(false)
        w.unmount()
    })

    it('the default calendar has no Delete; a used one warns its timelines will switch, an unused one cannot be undone', async () => {
        const w = mountIt()
        await flushPromises()
        const rows = w.findAll('.cal-row')
        expect(rows[0]!.find('.action-btn.delete').exists()).toBe(false)

        await rows[1]!.find('.action-btn.delete').trigger('click')
        expect(w.find('.sub').text()).toBe('Used in 3 timelines — those timelines will switch to the default Gregorian calendar.')
        await w.find('[data-cancel]').trigger('click')
        expect(w.find('.sub').exists()).toBe(false)
        expect(del()).not.toHaveBeenCalled()

        await rows[2]!.find('.action-btn.delete').trigger('click')
        expect(w.find('.sub').text()).toBe('This cannot be undone.')
        w.unmount()
    })

    it('a confirmed delete reloads the list, and the landing page only when timelines were moved', async () => {
        const { useTimelineStore } = await import('@/stores/timelineStore')
        const reload = vi.spyOn(useTimelineStore(), 'loadTimelines').mockResolvedValue(undefined as never)
        const w = mountIt()
        await flushPromises()

        del().mockResolvedValueOnce({ status: 'ok', reassigned: 0 })
        await w.findAll('.cal-row')[2]!.find('.action-btn.delete').trigger('click')
        await w.find('[data-primary]').trigger('click')
        await flushPromises()
        expect(del()).toHaveBeenCalledWith('c3')
        expect(reload).not.toHaveBeenCalled()
        expect(list()).toHaveBeenCalledTimes(2)

        del().mockResolvedValueOnce({ status: 'ok', reassigned: 3 })
        await w.findAll('.cal-row')[1]!.find('.action-btn.delete').trigger('click')
        await w.find('[data-primary]').trigger('click')
        await flushPromises()
        expect(reload).toHaveBeenCalledOnce()
        w.unmount()
    })

    it('a refused delete is logged and said, with the backend reason or a plain one', async () => {
        const w = mountIt()
        await flushPromises()
        del().mockResolvedValueOnce({ status: 'error', message: 'in use by a reference' })
        await w.findAll('.cal-row')[2]!.find('.action-btn.delete').trigger('click')
        await w.find('[data-primary]').trigger('click')
        await flushPromises()
        expect(logError).toHaveBeenCalledWith('CalendarManagerModal: delete failed', expect.any(Error))
        expect(w.find('.state-msg.error').text()).toBe('Failed to delete calendar: in use by a reference')

        await w.find('[aria-label="Refresh"]').trigger('click')
        await flushPromises()
        del().mockResolvedValueOnce(null)
        await w.findAll('.cal-row')[2]!.find('.action-btn.delete').trigger('click')
        await w.find('[data-primary]').trigger('click')
        await flushPromises()
        expect(w.find('.state-msg.error').text()).toBe('Failed to delete calendar: Delete failed')
        w.unmount()
    })

    it('a failed export is logged and said under the list; a thrown one too', async () => {
        const w = mountIt()
        await flushPromises()
        exp().mockResolvedValueOnce({ status: 'error' })
        await w.findAll('.cal-row')[1]!.find('.action-btn.export').trigger('click')
        await flushPromises()
        expect(w.find('.notice.error').text()).toBe('Failed to export calendar: Export failed')
        expect(w.findAll('.cal-row')).toHaveLength(3)
        exp().mockRejectedValueOnce('disk full')
        await w.findAll('.cal-row')[1]!.find('.action-btn.export').trigger('click')
        await flushPromises()
        expect(w.find('.notice.error').text()).toBe('Failed to export calendar: disk full')
        expect(logError).toHaveBeenCalledTimes(2)
        w.unmount()
    })

    it('an import without a collision says only the name; a cancelled one says nothing', async () => {
        const w = mountIt()
        await flushPromises()
        imp().mockResolvedValueOnce({ status: 'ok', name: 'Orcish', nameCollision: false })
        await w.find('.import-btn').trigger('click')
        await flushPromises()
        expect(w.find('.notice').text()).toBe('Imported "Orcish".')
        imp().mockResolvedValueOnce({ status: 'cancelled' })
        await w.find('.import-btn').trigger('click')
        await flushPromises()
        expect(w.find('.notice').exists()).toBe(false)
        w.unmount()
    })

    it('a calendar changed elsewhere reloads the list until the window closes; Close closes', async () => {
        const w = mountIt()
        await flushPromises()
        window.dispatchEvent(new Event('calendars-changed'))
        await flushPromises()
        expect(list()).toHaveBeenCalledTimes(2)

        await w.find('[aria-label="Close"]').trigger('click')
        expect(w.emitted('close')).toHaveLength(1)
        w.unmount()
        window.dispatchEvent(new Event('calendars-changed'))
        await flushPromises()
        expect(list()).toHaveBeenCalledTimes(2)
    })
})
