import { describe, it, expect, vi } from 'vitest'
import { followPointer } from '@/utils/pointerDrag'

/** The one drag every grip and title bar goes through: useSideWidth, BaseModal, MapInfoPanel, the map's dock, the cast card. */

function press() {
    const el = document.createElement('div')
    el.setPointerCapture = vi.fn()
    const move = vi.fn()
    const done = vi.fn()
    followPointer({ currentTarget: el, pointerId: 5 } as unknown as PointerEvent, move, done)
    const step = () => el.dispatchEvent(new Event('pointermove'))
    return { el, move, done, step }
}

describe('followPointer', () => {
    it('captures the pointer, follows each step and is done once on the release', () => {
        const { el, move, done, step } = press()
        expect(el.setPointerCapture).toHaveBeenCalledWith(5)
        step(); step()
        expect(move).toHaveBeenCalledTimes(2)
        el.dispatchEvent(new Event('pointerup'))
        el.dispatchEvent(new Event('lostpointercapture'))   // a browser sends this after the release too
        step()
        expect(move).toHaveBeenCalledTimes(2)
        expect(done).toHaveBeenCalledTimes(1)
    })

    it('a lost capture with no release (a cancelled pointer) ends it as well', () => {
        const { el, move, done, step } = press()
        el.dispatchEvent(new Event('lostpointercapture'))
        step()
        el.dispatchEvent(new Event('pointerup'))
        expect([move.mock.calls.length, done.mock.calls.length]).toEqual([0, 1])
    })

    it('done is optional', () => {
        const el = document.createElement('div')
        el.setPointerCapture = vi.fn()
        followPointer({ currentTarget: el, pointerId: 1 } as unknown as PointerEvent, () => {})
        expect(() => el.dispatchEvent(new Event('pointerup'))).not.toThrow()
    })
})
