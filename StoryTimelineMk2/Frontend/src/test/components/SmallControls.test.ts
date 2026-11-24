import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/utils/achievementSound', () => ({ playAchievementChime: vi.fn(), playMilestoneChime: vi.fn() }))

import LodMaskToggles from '@/components/LodMaskToggles.vue'
import LodMaskModal from '@/components/LodMaskModal.vue'
import ConfirmDeleteModal from '@/components/ConfirmDeleteModal.vue'
import ArchiveMultiSwitch from '@/components/ArchiveMultiSwitch.vue'
import SettingHint from '@/components/SettingHint.vue'
import HoverTip from '@/components/HoverTip.vue'
import NotificationContainer from '@/components/NotificationContainer.vue'
import HelpModal from '@/components/HelpModal.vue'
import { MOD } from '@/utils/shortcuts'
import AchievementToast from '@/components/AchievementToast.vue'
import MilestoneToast from '@/components/MilestoneToast.vue'
import { useNotificationsStore } from '@/stores/notificationsStore'
import type { LodLevel } from '@/types/models'

const PROFILE = [{ index: 1, formatKey: 'CENTURIES' }, { index: 3, formatKey: 'YEARS' }, { index: 5, formatKey: 'MONTHS' }] as LodLevel[]
const btn = (w: { findAll: (s: string) => { text: () => string }[] }, text: string) => w.findAll('button').find(b => b.text() === text) as never as { trigger: (e: string) => Promise<void>; attributes: (a: string) => string | undefined }

describe('LodMaskToggles', () => {
  it('one button per level, lit where its bit is set; a click flips only that bit', async () => {
    const onUpdate = vi.fn()
    const w = mount(LodMaskToggles, { props: { modelValue: 1 << 3, lodProfile: PROFILE, 'onUpdate:modelValue': onUpdate } })
    expect(w.findAll('button').map(b => [b.text(), b.classes('active')])).toEqual([['CEN', false], ['YEA', true], ['MON', false]])
    await w.findAll('button')[0]!.trigger('click')
    await w.findAll('button')[1]!.trigger('click')
    expect(onUpdate.mock.calls).toEqual([[(1 << 3) | (1 << 1)], [0]])
  })
})

describe('LodMaskModal', () => {
  const make = (props: Record<string, unknown> = {}) => {
    const on = { update: vi.fn(), apply: vi.fn(), close: vi.fn() }
    const w = mount(LodMaskModal, { props: { modelValue: 1 << 3, lodProfile: PROFILE, 'onUpdate:modelValue': on.update, onApply: on.apply, onClose: on.close, ...props } })
    return { w, on }
  }
  const ticks = (w: ReturnType<typeof make>['w']) => w.findAll<HTMLInputElement>('.lod-check').map(c => c.element.checked)

  it('edits a copy: nothing is handed back until Apply, which closes it', async () => {
    const { w, on } = make()
    expect(w.findAll('.lod-name').map(n => n.text())).toEqual(['Centuries', 'Years', 'Months'])
    expect(ticks(w)).toEqual([false, true, false])
    await w.findAll('.lod-check')[2]!.trigger('change')
    expect(on.update).not.toHaveBeenCalled()
    await w.find('.lod-apply').trigger('click')
    const mask = (1 << 3) | (1 << 5)
    expect([on.update.mock.calls, on.apply.mock.calls, on.close.mock.calls.length]).toEqual([[[mask]], [[mask]], 1])
  })

  it('All and None set every level or none; Cancel hands nothing back', async () => {
    const { w, on } = make()
    await w.find('.lod-all').trigger('click')
    expect(ticks(w)).toEqual([true, true, true])
    await w.find('.lod-none').trigger('click')
    expect(ticks(w)).toEqual([false, false, false])
    await btn(w, 'Cancel').trigger('click')
    expect([on.update.mock.calls.length, on.close.mock.calls.length]).toEqual([0, 1])
  })

  it('left open for the parent: busy locks the buttons, an error is shown', async () => {
    const { w, on } = make({ closeOnApply: false, applyLabel: 'Set all', danger: true })
    await btn(w, 'Set all').trigger('click')
    expect([on.apply.mock.calls.length, on.close.mock.calls.length]).toEqual([1, 0])
    expect(w.find('.lod-apply').classes()).toContain('btn--danger')
    await w.setProps({ busy: true, error: 'Could not save' })
    expect(w.find('.lod-apply').text()).toBe('…')
    expect(w.find('.lod-apply').attributes('disabled')).toBeDefined()
    expect(btn(w, 'Cancel').attributes('disabled')).toBeDefined()
    expect(w.find('.lod-error').text()).toBe('Could not save')
  })
})

describe('ConfirmDeleteModal', () => {
  it('names what goes, says what goes with it, and only Delete confirms', async () => {
    const onConfirm = vi.fn(), onClose = vi.fn()
    const w = mount(ConfirmDeleteModal, { props: { title: 'My Saga', onConfirm, onClose } })
    expect(w.text()).toContain('Delete My Saga?')
    expect(w.find('.sub').text()).toMatch(/permanently removed/)
    await btn(w, 'Cancel').trigger('click')
    expect([onConfirm.mock.calls.length, onClose.mock.calls.length]).toEqual([0, 1])
    await btn(w, 'Delete').trigger('click')
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('takes its own heading and warning', () => {
    const w = mount(ConfirmDeleteModal, { props: { title: 'Ann', heading: 'Delete character', sub: 'Her relations go too.' } })
    expect(w.text()).toContain('Delete character')
    expect(w.find('.sub').text()).toBe('Her relations go too.')
  })
})

describe('ArchiveMultiSwitch', () => {
  const make = (props: Record<string, unknown>) => mount(ArchiveMultiSwitch, { props: { modelValue: false, all: false, some: false, empty: false, ...props } })

  it('the select-all tick shows only while the switch is on, and the switch is the model', async () => {
    const onUpdate = vi.fn()
    const w = make({ 'onUpdate:modelValue': onUpdate })
    expect(w.find('.ar-select-all').exists()).toBe(false)
    await w.find('input[role="switch"]').setValue(true)
    expect(onUpdate).toHaveBeenCalledWith(true)
    await w.setProps({ modelValue: true })
    expect(w.find('.ar-select-all').exists()).toBe(true)
  })

  it('it reads all, some or none of the rows ticked, and asks for all on a click', async () => {
    const onAll = vi.fn()
    const w = make({ modelValue: true, some: true, onAll })
    const pick = () => w.find<HTMLInputElement>('.ar-pick').element
    expect([pick().checked, pick().indeterminate]).toEqual([false, true])
    await w.setProps({ all: true })
    expect([pick().checked, pick().indeterminate]).toEqual([true, false])
    await w.find('.ar-pick').trigger('change')
    expect(onAll).toHaveBeenCalledOnce()
  })

  it('with nothing to tick it is greyed out', () => {
    const w = make({ modelValue: true, empty: true })
    expect(w.find('.ar-pick').attributes('disabled')).toBeDefined()
    expect(w.find('.ar-select-all').classes()).toContain('ar-btn--disabled')
  })
})

describe('SettingHint', () => {
  it('carries its tip text beside the ? mark', () => {
    const w = mount(SettingHint, { props: { tip: 'What this does' } })
    expect(w.find('.s-hint-tip').text()).toBe('What this does')
    expect(w.find('svg').attributes('aria-hidden')).toBe('true')
  })
})

describe('HoverTip', () => {
  let w: ReturnType<typeof mount> | null = null
  let target: HTMLElement
  const tip = () => document.querySelector('.hover-tip')
  const move = (el: Element, x = 50, y = 50) => el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }))

  beforeEach(() => {
    vi.useFakeTimers()
    target = document.createElement('button')
    target.dataset.tip = 'Save the item'
    target.innerHTML = '<span class="inner">icon</span>'
    document.body.appendChild(target)
    w = mount(HoverTip, { attachTo: document.body })
  })
  afterEach(() => { w?.unmount(); target.remove(); vi.useRealTimers() })

  it('shows the data-tip of what the pointer rests on, after a short wait', async () => {
    move(target.querySelector('.inner')!)
    vi.advanceTimersByTime(400)
    await nextTick()
    expect(tip()).toBeNull()
    vi.advanceTimersByTime(60)
    await nextTick()
    expect(tip()!.textContent).toBe('Save the item')
    expect(tip()!.getAttribute('role')).toBe('tooltip')
  })

  it('a press, or moving off it, takes it away', async () => {
    move(target); vi.advanceTimersByTime(500); await nextTick()
    document.dispatchEvent(new MouseEvent('mousedown'))
    await nextTick()
    expect(tip()).toBeNull()
    move(target); vi.advanceTimersByTime(500); await nextTick()
    expect(tip()).not.toBeNull()
    move(document.body); await nextTick()
    expect(tip()).toBeNull()
  })

  it('passing over a tip on the way somewhere else shows nothing', async () => {
    move(target); vi.advanceTimersByTime(200)
    move(document.body); vi.advanceTimersByTime(500); await nextTick()
    expect(tip()).toBeNull()
  })

  it('once gone it stops listening', async () => {
    w!.unmount(); w = null
    move(target); vi.advanceTimersByTime(500); await nextTick()
    expect(tip()).toBeNull()
  })
})

describe('NotificationContainer', () => {
  const note = (title: string, tier: 'achievement' | 'milestone') =>
    ({ achievementKey: title, title, flavorText: '', tier, icon: null, imageBase64: null, characterKey: null, characterName: null })

  beforeEach(() => setActivePinia(createPinia()))

  it('every achievement stacks; milestones come one at a time; dismissing takes the one it names', async () => {
    const store = useNotificationsStore()
    store.push(note('A1', 'achievement')); store.push(note('A2', 'achievement'))
    store.push(note('M1', 'milestone')); store.push(note('M2', 'milestone'))
    const w = mount(NotificationContainer, { global: { stubs: { teleport: true, AchievementToast: true, MilestoneToast: true } } })
    const toasts = () => w.findAllComponents(AchievementToast)
    expect(toasts().map(t => t.props('notification').title)).toEqual(['A1', 'A2'])
    expect(w.findAllComponents(MilestoneToast).map(t => t.props('notification').title)).toEqual(['M1'])

    toasts()[0]!.vm.$emit('dismiss', store.achievementQueue[0]!.id)
    w.findComponent(MilestoneToast).vm.$emit('dismiss', store.milestoneQueue[0]!.id)
    await nextTick()
    expect(toasts().map(t => t.props('notification').title)).toEqual(['A2'])
    expect(w.findComponent(MilestoneToast).props('notification').title).toBe('M2')
  })
})

describe('HelpModal', () => {
  it('has its sections, names the modifier key of this platform, and closes', async () => {
    const onClose = vi.fn()
    const w = mount(HelpModal, { props: { onClose } })
    expect(w.findAll('h2').map(h => h.text())).toEqual(expect.arrayContaining(['Navigation', 'Around the window', 'Adding items', 'Editing items']))
    expect(w.text()).toContain(`${MOD} + F`)
    expect(w.text()).not.toContain('{{')
    await w.find('.bm-close, [aria-label="Close"]').trigger('click')
    expect(onClose).toHaveBeenCalledOnce()
  })
})
