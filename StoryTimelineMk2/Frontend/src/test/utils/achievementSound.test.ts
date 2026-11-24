import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/bridge/api', () => ({ logError: vi.fn(async () => 'logged') }))

import { playAchievementChime, playMilestoneChime } from '@/utils/achievementSound'
import { logError } from '@/bridge/api'

type Osc = { frequency: { value: number }; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: (() => void) | null }
let contexts: { oscs: Osc[]; close: ReturnType<typeof vi.fn> }[]

class FakeContext {
  currentTime = 10
  destination = {}
  oscs: Osc[] = []
  close = vi.fn(async () => {})
  constructor() { contexts.push(this) }
  createOscillator() {
    const o: Osc & { connect: () => void; type: string } = { frequency: { value: 0 }, start: vi.fn(), stop: vi.fn(), onended: null, connect: () => {}, type: '' }
    this.oscs.push(o)
    return o
  }
  createGain() {
    return { connect: () => {}, gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() } }
  }
}

beforeEach(() => {
  contexts = []
  vi.clearAllMocks()
  vi.stubGlobal('AudioContext', FakeContext)
})
afterEach(() => vi.unstubAllGlobals())

describe('achievementSound', () => {
  it('an achievement is a rising triad, a milestone four notes, each a step after the last', () => {
    playAchievementChime()
    playMilestoneChime()
    expect(contexts.map(c => c.oscs.map(o => o.frequency.value))).toEqual([[523.25, 659.25, 783.99], [523.25, 659.25, 783.99, 1046.5]])
    expect(contexts[0]!.oscs.map(o => o.start.mock.calls[0]![0])).toEqual([10, 10.15, 10.3])
  })

  it('lets the sound device go once the last note has rung', () => {
    playAchievementChime()
    const ctx = contexts[0]!
    expect(ctx.close).not.toHaveBeenCalled()
    ctx.oscs.at(-1)!.onended!()
    expect(ctx.close).toHaveBeenCalledOnce()
  })

  it('no sound to be had is logged, and nothing else happens', () => {
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('blocked') } })
    expect(() => playMilestoneChime()).not.toThrow()
    expect(logError).toHaveBeenCalledWith('achievementSound: the chime could not play', expect.any(Error))
  })
})
