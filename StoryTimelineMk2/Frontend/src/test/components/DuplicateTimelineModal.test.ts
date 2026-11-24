import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import DuplicateTimelineModal from '@/components/DuplicateTimelineModal.vue'

const make = (taken: string[] = ['Saga']) => mount(DuplicateTimelineModal, { props: { originalTitle: 'Saga', taken } })
const input = (w: ReturnType<typeof make>) => w.find('input').element as HTMLInputElement
const primary = (w: ReturnType<typeof make>) => w.find('[data-primary]')

describe('DuplicateTimelineModal', () => {
  it('suggests the first "(copy)" name nobody has', () => {
    expect(input(make()).value).toBe('Saga (copy)')
    expect(input(make(['Saga', 'Saga (copy)', 'Saga (copy 2)'])).value).toBe('Saga (copy 3)')
  })

  it('sends the trimmed name', async () => {
    const w = make()
    await w.find('input').setValue('  Saga II  ')
    await primary(w).trigger('click')
    expect(w.emitted('confirm')).toEqual([['Saga II']])
  })

  it('a name that is taken is said while typing and cannot be sent', async () => {
    const w = make(['Saga', 'Other'])
    await w.find('input').setValue('Other ')
    expect(w.find('[role="alert"]').text()).toContain('already exists')
    expect(primary(w).attributes('disabled')).toBeDefined()
    await primary(w).trigger('click')
    expect(w.emitted('confirm')).toBeUndefined()
  })

  it('an empty name cannot be sent', async () => {
    const w = make()
    await w.find('input').setValue('   ')
    expect(primary(w).attributes('disabled')).toBeDefined()
    expect(w.find('[role="alert"]').exists()).toBe(false)
  })

  it('Cancel closes without sending', async () => {
    const w = make()
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    expect(w.emitted('confirm')).toBeUndefined()
  })
})
