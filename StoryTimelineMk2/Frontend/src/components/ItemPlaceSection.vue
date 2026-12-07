<script setup lang="ts">
// BL-16: where an item happened, and the way down to it from the world map. The page owns the
// item's LocationId and finds the places its text names; this section shows, picks and suggests.
import { ref, computed } from 'vue'
import { PhMapPin, PhMapTrifold } from '@phosphor-icons/vue'
import { BackendAPI, logError } from '@/bridge/api'
import { mediaUrl } from '@/utils/mediaUrl'
import { filterMapTree, flattenMapTree, trailToPlace } from '@/utils/mapTree'
import type { PlaceHit } from '@/utils/placeMatcher'
import type { MapItem } from '@/types/models'

const locationId = defineModel<string | null | undefined>('locationId', { required: true })
const expanded = defineModel<boolean>('expanded', { required: true })
const props = defineProps<{
  /** Every map with its pins. Grouped by map, so two towns of one name on two maps stay apart. */
  maps: MapItem[]
  timelineId: number
  /** The places the item's text names, best first. */
  mentioned: PlaceHit[]
}>()
const emit = defineEmits<{ error: [message: string] }>()

const showPicker = ref(false)
const filter     = ref('')

/** The picker's rows: the whole tree, or only the branches leading to what was typed. */
const rows = computed(() =>
  filter.value.trim() ? filterMapTree(props.maps, filter.value) : flattenMapTree(props.maps))

/** The chosen place and the map it is pinned on, or null for nowhere in particular. */
const selected = computed(() => {
  const id = locationId.value
  if (!id) return null
  for (const m of props.maps) {
    const loc = m.Locations.find(l => l.Id === id)
    if (loc) return { map: m, loc }
  }
  return null
})

/** Root map → place, in names: `Faerun › Helim › Market`. */
const trail = computed(() => locationId.value ? trailToPlace(props.maps, locationId.value) : [])

/**
 * How far the preview is zoomed in: 4 means a quarter of the map's width is shown around the pin.
 *
 * The box is given the map's own aspect, so `400% auto` is exactly 4× the box on both axes and
 * percentage positioning lines the image's pin up with the dot laid over it — no clamping maths, and
 * no gutter, since the image is larger than the box whichever corner the pin sits in.
 *
 * ponytail: the still overview image, not the canvas. A live Konva preview would cost the map
 * window's whole draw path here; add it if anyone wants the neighbouring pins visible too.
 */
const CROP_ZOOM = 4

const crop = computed(() => {
  const p = selected.value
  const path = p?.map.OverviewPath ?? p?.map.PicturePath
  if (!p || !path) return null
  return {
    backgroundImage: `url("${mediaUrl(path)}")`,
    backgroundSize: `${CROP_ZOOM * 100}% auto`,
    backgroundPosition: `${p.loc.X * 100}% ${p.loc.Y * 100}%`,
    aspectRatio: p.map.PictureWidth && p.map.PictureHeight
      ? `${p.map.PictureWidth} / ${p.map.PictureHeight}`
      : '3 / 2',
  }
})

/**
 * What the text seems to point at, minus whatever is already chosen. Only ever offered: `LocationId`
 * is one column, so a wrong guess would overwrite the writer's answer rather than pile up next to it
 * the way a detected character does.
 */
const suggestions = computed(() => {
  const out: PlaceHit[] = []
  for (const hit of props.mentioned)
    if (hit.id !== locationId.value && !out.some(h => h.id === hit.id)) out.push(hit)
  return out
})

function openPicker() {
  filter.value = ''
  showPicker.value = true
}

function pick(id: string) {
  locationId.value = id
  showPicker.value = false
}

/** Open the map window on the pin — the whole journey down to it, flown by the map itself. */
function showOnMap() {
  const p = selected.value
  if (!p) return
  BackendAPI.OpenMapWindow(props.timelineId, p.map.Id, p.loc.Id).catch(err => {
    emit('error', `Could not open the map: ${err}`)
    void logError('EditItem: OpenMapWindow error', err)
  })
}

/** Esc: closes the picker if it was open, and says whether it was. */
function closePicker() {
  const was = showPicker.value
  showPicker.value = false
  return was
}

defineExpose({ closePicker })
</script>

<template>
  <div class="section collapsible-section">
    <div class="collapsible-header" @click="expanded = !expanded">
      <h3 class="section-title">Place</h3>
      <span class="collapse-toggle">{{ expanded ? '▲' : '▼' }}</span>
    </div>
    <div v-if="expanded" class="collapsible-body">
      <div v-if="selected" class="place-card">
        <div v-if="crop" class="place-crop" :style="crop">
          <span
            class="place-dot"
            :style="{
              left:  selected.loc.X * 100 + '%',
              top:   selected.loc.Y * 100 + '%',
              background: selected.loc.Color || 'var(--app-accent, #4a90d9)',
            }"
          />
        </div>
        <div class="place-body">
          <div class="place-trail">
            <template v-for="(name, i) in trail" :key="i">
              <span v-if="i" class="place-sep">›</span>
              <span class="place-step" :class="{ here: i === trail.length - 1 }">{{ name }}</span>
            </template>
          </div>
          <div class="place-actions">
            <button class="btn btn-secondary btn-sm" @click="showOnMap">
              <PhMapTrifold :size="14" /> Show on map
            </button>
            <button class="btn btn-secondary btn-sm" @click="openPicker">Change</button>
            <button class="btn btn-secondary btn-sm" @click="locationId = null">Clear</button>
          </div>
        </div>
      </div>
      <template v-else>
        <p class="placeholder-note">Nowhere in particular.</p>
        <button class="btn btn-secondary btn-sm" @click="openPicker">+ Set place</button>
      </template>

      <!-- What the text seems to name. Click to take it; nothing is set on the writer's behalf. -->
      <div v-if="suggestions.length" class="place-suggest">
        <span class="field-hint">Mentioned in the text:</span>
        <button
          type="button"
          class="chip chip-suggest"
          v-for="s in suggestions"
          :key="s.id"
          :data-tip="`Set the place to ${s.trail.join(' › ')}`"
          @click="locationId = s.id"
        >+ {{ s.trail.join(' › ') }}</button>
      </div>

      <div class="picker-overlay" v-if="showPicker">
        <div class="picker-panel">
          <div class="picker-header">
            <span>Select place</span>
            <button class="btn-icon" @click="showPicker = false">×</button>
          </div>
          <input type="text" class="picker-search" v-model="filter" placeholder="Search places…" />
          <div class="picker-list">
            <div
              class="picker-item"
              v-for="row in rows"
              :key="row.key"
              :class="{ 'is-map': !row.loc, selected: row.loc?.Id === locationId }"
              :style="{ paddingLeft: 6 + row.depth * 14 + 'px' }"
              @click="row.loc && pick(row.loc.Id)"
            >
              <PhMapTrifold v-if="!row.loc" :size="14" />
              <PhMapPin v-else :size="14" :style="{ color: row.loc.Color || undefined }" />
              {{ row.loc?.Name ?? row.map.Name }}
            </div>
            <p v-if="!rows.length" class="picker-empty">
              {{ filter.trim()
                ? 'No place by that name.'
                : 'No places pinned yet — open the Map window and pin some.' }}
            </p>
          </div>
          <div class="picker-footer">
            <button class="btn btn-secondary btn-sm" @click="showPicker = false">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/editItem';

.place-card {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

// The crop carries the map's own aspect, so `400% auto` is 4× the box on both axes and the
// background percentages land the pin exactly under .place-dot.
.place-crop {
  position: relative;
  flex: none;
  width: 150px;
  border: 1px solid var(--app-border, #334155);
  border-radius: 5px;
  background-repeat: no-repeat;
  background-color: var(--app-bg, #0f172a);
  overflow: hidden;
}

.place-dot {
  position: absolute;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 0 2px rgba(0,0,0,.55);
}

.place-body { flex: 1; min-width: 0; }

.place-trail {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px;
  font-size: 0.85rem;
  color: var(--app-text-dim, #64748b);
}

.place-step.here { color: var(--app-text, #e2e8f0); font-weight: 600; }
.place-sep { color: var(--app-text-dim, #64748b); }

.place-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.place-suggest {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 10px;
}

// A map row is a heading: it names the branch, it is not somewhere anything happened.
.picker-item.is-map {
  cursor: default;
  color: var(--app-text-dim, #64748b);
  font-weight: 600;
  &:hover { background: none; }
}
</style>
