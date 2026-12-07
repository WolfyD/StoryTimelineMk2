/**
 * Follows a press on `e.currentTarget` until it is let go: `move` on every step, `done` once at the
 * end. Pointer capture rather than listeners on `window`, so the drag survives the cursor crossing a
 * canvas or leaving the window. It ends on the release or on the capture being lost, whichever comes
 * first — a cancelled pointer or a grip taken out of the page sends no `pointerup`, and a drag left
 * listening would stack a second `move` onto the next one.
 */
export function followPointer(e: PointerEvent, move: (m: PointerEvent) => void, done?: () => void) {
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const end = () => {
        el.removeEventListener('pointermove', move)
        el.removeEventListener('pointerup', end)
        el.removeEventListener('lostpointercapture', end)
        done?.()
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('lostpointercapture', end)
}
