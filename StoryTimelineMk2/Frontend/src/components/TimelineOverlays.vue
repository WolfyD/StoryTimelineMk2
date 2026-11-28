<script setup lang="ts">
import { computed } from 'vue';
import { useTimelineStore } from '@/stores/timelineStore';
import type { HiddenRange, LayoutSettings } from '@/types/models';
import { getXFromTime } from '@/utils/timelineLayout';

export interface CursorState { visible: boolean; x: number; lineY0: number; lineY1: number; labelRight: boolean; labelY: number; labelText: string; fracText: string }
export interface TooltipState { visible: boolean; text: string; x: number; y: number }

/**
 * What the timeline canvas draws in HTML over its Konva layers: the blur past the flags, the hover
 * line with its date, the item tooltip and the distance bracket. Nothing here takes a pointer event.
 */
const props = defineProps<{
    layoutSettings: LayoutSettings | null;
    viewport: { width: number; height: number; centerTime: number; lodStepFraction: number; tickDistance: number };
    /** The folded hidden ranges, as the items are drawn — an opened one is not in it. */
    ranges: HiddenRange[];
    boundaryStartPx: number | null;
    boundaryEndPx: number | null;
    cursor: CursorState;
    tooltip: TooltipState;
}>();

const store = useTimelineStore();
const ls = computed(() => props.layoutSettings);

const xOf = (t: number | null) => t === null || !ls.value ? null
    : getXFromTime(t, props.viewport.centerTime, props.viewport.lodStepFraction, props.viewport.width, props.viewport.tickDistance, props.ranges);
const measureFromX = computed(() => xOf(store.distanceFrom));
const measureToX = computed(() => xOf(store.distanceTo));
const measureColor = computed(() => ls.value?.MeasureLineColor || '#0077aa');
const showMeasure = computed(() => store.showMeasureInTimeline && (measureFromX.value !== null || measureToX.value !== null));
</script>

<template>
    <!-- Out-of-bounds blur either side of the flags -->
    <div v-if="boundaryStartPx !== null && boundaryStartPx > 0"
         class="boundary-blur"
         :style="{ width: boundaryStartPx + 'px' }">
    </div>
    <div v-if="boundaryEndPx !== null"
         class="boundary-blur"
         :style="{ left: boundaryEndPx + 'px', right: '0' }">
    </div>

    <template v-if="cursor.visible && ls?.TimelineShowHoverLine !== false">
        <div class="cursor-line"
             :style="{ left: cursor.x + 'px', top: cursor.lineY0 + 'px', height: (cursor.lineY1 - cursor.lineY0) + 'px', borderLeft: `${ls?.TimelineHoverLineWidth ?? 1}px ${ls?.TimelineHoverLineStyle ?? 'solid'} ${ls?.TimelineHoverLineColor ?? 'rgba(255,80,80,0.8)'}` }">
        </div>
        <div class="cursor-label"
             :style="{ left: cursor.x + 'px', top: cursor.labelY + 'px', transform: cursor.labelRight ? 'translateX(8px)' : 'translateX(calc(-100% - 8px))' }">
            {{ cursor.labelText }}<span v-if="cursor.fracText" class="cursor-frac">{{ cursor.fracText }}</span>
        </div>
    </template>

    <div v-if="tooltip.visible"
         class="canvas-tooltip"
         :style="{ left: tooltip.x + 'px', top: tooltip.y + 'px' }">
        {{ tooltip.text }}
    </div>

    <!-- The distance bracket: a dotted line up from each point, joined along the top -->
    <svg v-if="showMeasure"
         class="measure"
         :width="viewport.width" :height="viewport.height">
        <line v-if="measureFromX !== null"
              :x1="measureFromX" :y1="viewport.height / 2"
              :x2="measureFromX" y2="8"
              :stroke="measureColor" stroke-dasharray="6 4" stroke-width="2" stroke-linecap="round" />
        <line v-if="measureToX !== null"
              :x1="measureToX" :y1="viewport.height / 2"
              :x2="measureToX" y2="8"
              :stroke="measureColor" stroke-dasharray="6 4" stroke-width="2" stroke-linecap="round" />
        <line v-if="measureFromX !== null && measureToX !== null"
              :x1="measureFromX" y1="8"
              :x2="measureToX" y2="8"
              :stroke="measureColor" stroke-dasharray="6 4" stroke-width="2" stroke-linecap="round" />
    </svg>
</template>

<style scoped lang="scss">
.boundary-blur {
    position: absolute;
    top: 0;
    height: 100%;
    backdrop-filter: blur(6px);
    background: rgba(255, 255, 255, 0.08);
    pointer-events: none;
    z-index: 5;
}

.cursor-line {
    position: absolute;
    width: 0;
    pointer-events: none;
    z-index: 10;
}

.cursor-label {
    position: absolute;
    color: #ff5050;
    font-size: 14px;
    font-family: sans-serif;
    pointer-events: none;
    z-index: 10;
    white-space: nowrap;
}

.cursor-frac {
    font-style: italic;
}

.canvas-tooltip {
    position: absolute;
    background: #1e293b;
    color: #f1f5f9;
    font-family: sans-serif;
    font-size: 12px;
    padding: 5px;
    border-radius: 3px;
    box-shadow: 0 3px 6px rgba(0, 0, 0, 0.35);
    pointer-events: none;
    z-index: 10;
    white-space: nowrap;
}

.measure {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
}
</style>
