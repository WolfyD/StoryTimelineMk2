import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: { GetSystemFonts: vi.fn() },
}))

import MarkerStylePanel from '@/components/MarkerStylePanel.vue'
import FontPicker from '@/components/FontPicker.vue'
import { BackendAPI } from '@/bridge/api'
import { MARKER_DEFAULTS, type MarkerStyle } from '@/utils/markerStyle'

const fonts = BackendAPI.GetSystemFonts as ReturnType<typeof vi.fn>

async function make(over: Partial<MarkerStyle> = {}, props: Record<string, unknown> = {}) {
  const draft: MarkerStyle = { ...MARKER_DEFAULTS, ...over }
  const w = mount(MarkerStylePanel, {
    props: { modelValue: draft, inherited: MARKER_DEFAULTS, scope: 'pin', ...props },
    attachTo: document.body,
  })
  await flushPromises()
  return { w, draft }
}
type W = Awaited<ReturnType<typeof make>>['w']
const [markerSec, labelSec] = [0, 1]
const section = (w: W, i: number) => w.findAll('details.marker')[i]!
const field = (w: W, i: number, label: string) => section(w, i).findAll('.field').find(f => f.find('label').text() === label)!
const button = (w: W, i: number, text: string) => section(w, i).findAll('button').find(b => b.text() === text)

beforeEach(() => {
  vi.clearAllMocks()
  document.body.innerHTML = ''
  fonts.mockResolvedValue(['Arial', 'Georgia'])
})

describe('MarkerStylePanel: the marker', () => {
  it('sums up the marker, and says nothing changed while it matches what it inherits', async () => {
    const { w } = await make()
    expect(section(w, markerSec).find('summary').text()).toContain('Dot, 14px')
    expect(section(w, markerSec).find('.badge').exists()).toBe(false)
    expect(button(w, markerSec, 'Back to this map\'s look')).toBeUndefined()
  })

  it('a shape pick edits the draft in place, is flagged as changed, and can be put back', async () => {
    const { w, draft } = await make()
    await field(w, markerSec, 'Shape').findAll('.pill')[1]!.trigger('click')
    expect(draft.shape).toBe('ring')
    expect(section(w, markerSec).find('.badge').text()).toBe('changed')
    await button(w, markerSec, 'Back to this map\'s look')!.trigger('click')
    expect(draft.shape).toBe('dot')
    expect(section(w, markerSec).find('.badge').exists()).toBe(false)
  })

  it('only the shapes with room for one offer an icon; "no icon" clears it', async () => {
    const { w } = await make()
    expect(field(w, markerSec, 'Icon')).toBeUndefined()
    const b = await make({ shape: 'badge', icon: 'PhCastleTurret' })
    const icons = field(b.w, markerSec, 'Icon')
    expect(icons.findAll('.pill.on')).toHaveLength(1)
    await icons.find('[aria-label="No icon"]').trigger('click')
    expect(b.draft.icon).toBeNull()
  })

  it("the place's own colour is a tick: off it takes the place's colour as a start, on it stores none", async () => {
    const { w, draft } = await make({}, { ownColour: '#123456' })
    const colour = field(w, markerSec, 'Colour')
    expect(colour.find('input[type="color"]').attributes('disabled')).toBeDefined()
    await colour.find('input[type="checkbox"]').setValue(false)
    expect(draft.fill).toBe('#123456')
    await colour.find('input[type="color"]').setValue('#abcdef')
    expect(draft.fill).toBe('#abcdef')
    await colour.find('input[type="checkbox"]').setValue(true)
    expect(draft.fill).toBeNull()
  })

  it('on a map it speaks of each place, and goes back to the built-in look', async () => {
    const { w } = await make({ shape: 'flag' }, { scope: 'map' })
    expect(field(w, markerSec, 'Colour').text()).toContain("each place's own")
    expect(button(w, markerSec, 'Back to the built-in look')).toBeDefined()
  })
})

describe('MarkerStylePanel: the label', () => {
  it('sums up where the name sits; a hidden name has no size or font to set', async () => {
    const { w } = await make()
    expect(section(w, labelSec).find('summary').text()).toContain('right, 12px')
    const h = await make({ labelSide: 'none' })
    expect(section(h.w, labelSec).find('summary').text()).toContain('hidden')
    expect(field(h.w, labelSec, 'Font')).toBeUndefined()
  })

  it('a side pick edits the draft; resetting the label leaves the marker alone', async () => {
    const { w, draft } = await make({ shape: 'ring' })
    await button(w, labelSec, 'Above')!.trigger('click')
    expect(draft.labelSide).toBe('above')
    await button(w, labelSec, 'Back to this map\'s look')!.trigger('click')
    expect(draft).toMatchObject({ labelSide: 'right', shape: 'ring' })
  })

  it('the text outline is a tick that turns a colour on and off', async () => {
    const { w, draft } = await make()
    const outline = field(w, labelSec, 'Text outline')
    await outline.find('input[type="checkbox"]').setValue(true)
    expect(draft.labelOutline).toBe('#0f172a')
    await outline.find('input[type="checkbox"]').setValue(false)
    expect(draft.labelOutline).toBeNull()
  })

  it('a name drawn on the map hides the size and angle, and can be hung off the marker again', async () => {
    const { w, draft } = await make({ labelW: 80, labelDx: 10, labelDy: -4 })
    expect(section(w, labelSec).find('summary').text()).toContain('placed on the map')
    expect(field(w, labelSec, 'Angle')).toBeUndefined()
    await button(w, labelSec, 'Hang it off the marker again')!.trigger('click')
    expect(draft).toMatchObject({ labelW: 0, labelDx: 0, labelDy: 0 })
  })

  it('the font list is the system fonts, shown in the place name', async () => {
    const { w } = await make({}, { sampleName: '  Ashvale ' })
    const picker = w.findComponent(FontPicker)
    expect(picker.props()).toMatchObject({ fonts: ['Arial', 'Georgia'], sample: 'Ashvale' })
    const unnamed = await make({}, { sampleName: ' ' })
    expect(unnamed.w.findComponent(FontPicker).props('sample')).toBe('Your place name')
  })
})
