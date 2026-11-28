import type Konva from 'konva';
import type { HiddenRange } from '@/types/models';
import { useTimelineStore } from '@/stores/timelineStore';
import { absoluteToVisual, visualToAbsolute, nextTick, skipHiddenRange, midPanDelta } from '@/utils/timelineLayout';

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

// Custom SVG arrow cursors — Windows renders e-resize/w-resize identically to ew-resize (all ↔)
const MID_CURSOR_LEFT   = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><polygon points='0,10 14,2 14,8 20,8 20,12 14,12 14,18' fill='white' stroke='%23444' stroke-width='1.5' stroke-linejoin='round'/></svg>") 0 10, w-resize`;
const MID_CURSOR_RIGHT  = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><polygon points='20,10 6,2 6,8 0,8 0,12 6,12 6,18' fill='white' stroke='%23444' stroke-width='1.5' stroke-linejoin='round'/></svg>") 20 10, e-resize`;
const MID_CURSOR_CENTER = 'ew-resize';
const DRAG_THRESHOLD = 5;

export interface NavigationDeps {
    viewport: { width: number; centerTime: number; lodStepFraction: number; tickDistance: number };
    activeRanges: () => HiddenRange[];
    /** Keeps a centre between the timeline's flags. */
    clamp: (t: number) => number;
    /** False once the stage is gone: an animation frame scheduled before unmount must not draw. */
    alive: () => boolean;
    /** The grid and the items, drawn again for the new centre. */
    redraw: () => void;
    /** A pan moved the centre by `deltaX` px: draw (or slide the grid) and drop the hover. */
    panned: (deltaX: number) => void;
}

/**
 * Moving the timeline canvas's view: jumps, animated jumps, tick steps, pans, and the pointer
 * gestures that drive them (left drag, middle-button speed pan, the wheel). It owns where the view
 * is and tells the store; drawing stays with the canvas through `redraw` and `panned`.
 */
export function useTimelineNavigation(d: NavigationDeps) {
    const store = useTimelineStore();
    const { viewport } = d;

    let nowYear = store.currentNowYear;
    let lastSyncMs = 0;
    let jumpRaf: number | null = null;

    /** The centre goes to the store at most ten times a second unless forced; the year whenever it changes. */
    function syncStore(force = false) {
        const now = performance.now();
        if (force || now - lastSyncMs > 100) {
            store.setCenterAbsoluteTime(viewport.centerTime);
            lastSyncMs = now;
        }
        const year = Math.floor(viewport.centerTime);
        if (force || year !== nowYear) {
            nowYear = year;
            store.setNowYear(year);
        }
    }

    function jumpToYear(target: number) {
        viewport.centerTime = d.clamp(target);
        if (d.alive()) d.redraw();
        syncStore(true);
    }

    function animateJumpToYear(target: number, durationMs = 600) {
        if (store.lowResourceMode) return jumpToYear(target);   // every full redraw, skipped
        const from = viewport.centerTime;
        const to = d.clamp(target);
        const t0 = performance.now();
        const frame = (now: number) => {
            if (!d.alive()) { jumpRaf = null; return; }
            const progress = durationMs > 0 ? Math.min((now - t0) / durationMs, 1) : 1;
            viewport.centerTime = progress < 1 ? from + (to - from) * easeOutCubic(progress) : to;
            d.redraw();
            // Keeps the minimap and the data panels following the view; forced on the last frame.
            syncStore(progress >= 1);
            jumpRaf = progress < 1 ? requestAnimationFrame(frame) : null;
        };
        if (jumpRaf !== null) cancelAnimationFrame(jumpRaf);
        jumpRaf = requestAnimationFrame(frame);
    }

    /** One tick forward / back (wheel, ↑ / ↓); `byYear` = whole years below the Years rung (Shift). */
    function stepTick(forward: boolean, byYear = false) {
        const step = viewport.lodStepFraction;
        jumpToYear(skipHiddenRange(nextTick(viewport.centerTime, step, forward, byYear), forward, step, d.activeRanges()));
    }

    /** Shared by left-drag, the middle-button pan, the ← / → keys and the on-screen buttons. */
    function applyPan(deltaX: number) {
        const ranges = d.activeRanges();
        const step = viewport.lodStepFraction;
        const visual = absoluteToVisual(viewport.centerTime, ranges, step);
        viewport.centerTime = d.clamp(visualToAbsolute(visual - (deltaX / viewport.tickDistance) * step, ranges, step));
        d.panned(deltaX);
        syncStore();
    }

    // --- Pointer gestures ---
    let dragging = false;
    let dragged = false;
    let lastX = 0;
    let startX = 0;
    let midActive = false;
    let midX = 0;
    let midRaf: number | null = null;
    let detach: (() => void) | null = null;

    const stopMid = () => {
        midActive = false;
        if (midRaf !== null) { cancelAnimationFrame(midRaf); midRaf = null; }
    };

    function attachPointer(stage: Konva.Stage) {
        stage.on('mousedown', (e) => {
            if (e.evt.button === 0) {
                dragging = true;
                dragged = false;
                lastX = startX = e.evt.clientX;
                return;
            }
            if (e.evt.button !== 1) return;
            e.evt.preventDefault();   // no autoscroll cursor
            midActive = true;
            midX = e.evt.clientX;
            const loop = () => {
                if (!midActive || !d.alive() || !store.layoutSettings) return;
                const offset = midX - stage.container().getBoundingClientRect().left - viewport.width / 2;
                const deadzone = store.settings?.PanDeadzone ?? 100;
                const dx = midPanDelta(offset, viewport.width / 2, deadzone, store.settings?.PanSpeedMultiplier ?? 5.0, viewport.tickDistance);
                if (dx) applyPan(dx);
                document.body.style.cursor = offset > deadzone / 2 ? MID_CURSOR_RIGHT : offset < -deadzone / 2 ? MID_CURSOR_LEFT : MID_CURSOR_CENTER;
                midRaf = requestAnimationFrame(loop);
            };
            midRaf = requestAnimationFrame(loop);
        });

        stage.on('wheel', (event) => {
            const e = event.evt as WheelEvent;
            // Ctrl/⌘+wheel is the host's zoom gesture (and a Mac trackpad pinch arrives as one
            // too). Stepping ticks on it as well made a single gesture do two things at once.
            if (!e || e.ctrlKey || e.metaKey) return;
            if (e.deltaY) stepTick(e.deltaY < 0, e.shiftKey);
            else if (e.deltaX) stepTick(e.deltaX > 0);
        });

        // On the window, so a drag carries on when the pointer leaves the canvas.
        const move = (e: MouseEvent) => {
            if (midActive) { midX = e.clientX; return; }
            if (!dragging) return;
            if (!dragged && Math.abs(e.clientX - startX) < DRAG_THRESHOLD) { lastX = e.clientX; return; }
            dragged = true;
            const dx = e.clientX - lastX;
            if (dx === 0) return;
            document.body.style.cursor = 'grabbing';
            applyPan(dx);
            lastX = e.clientX;
        };
        const up = (e: MouseEvent) => {
            if (e.button === 0) dragging = false;
            else if (e.button === 1) stopMid();
            else return;
            document.body.style.cursor = 'default';
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        detach = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
        };
    }

    /** True once after a drag, so the click that ends it does not also open the item. */
    function takeDrag() {
        const was = dragged;
        dragged = false;
        return was;
    }

    /** Teardown: the animation frames and the window listeners. */
    function stop() {
        if (jumpRaf !== null) { cancelAnimationFrame(jumpRaf); jumpRaf = null; }
        stopMid();
        detach?.();
        detach = null;
    }

    return {
        jumpToYear, animateJumpToYear, stepTick, applyPan, syncStore,
        attachPointer, takeDrag, stop,
        isPanning: () => dragging || midActive,
    };
}
