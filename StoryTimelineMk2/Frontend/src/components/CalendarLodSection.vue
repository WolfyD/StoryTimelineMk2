<script setup lang="ts">
/**
 * The calendar editor's LOD Profile section: the zoom levels, dragged into order, with their step
 * fractions and (BL-80) tick distances. The page owns the profile — it saves it and the year's structure
 * keeps it in step — and hands it here whole; every edit by hand marks it `lodManuallyEdited`.
 */
import { toFraction } from '@/utils/lodFractions'
import { ADD_LOD_KEYS, KNOWN_FORMAT_KEYS, type LodProfile } from '@/composables/useLodProfile'
import CalendarSection from '@/components/CalendarSection.vue'

const props = defineProps<{ lod: LodProfile; helpLod: string; helpTickDist: string }>()
const openHelp = defineModel<string | null>('openHelp', { default: null })

// ponytail: the profile is the page's for the window's life, so its refs are read once, here, and the
// template unwraps them like its own.
const {
    lodProfileName, lodLevels, useFractions, lodManuallyEdited,
    showAddLodForm, addLodKey, addLodStep, openAddLodForm, confirmAddLod, sortLodByStep,
    lodDragIndex, lodDragOver, onLodDragStart, onLodDragOver, onLodDrop, onLodDragEnd,
    removeLodLevelManual, autoSetLod, updateStepFraction, updateTickDistance, autoSetTickDistances,
} = props.lod

const toggleTickHelp = () => { openHelp.value = openHelp.value === 'tickdist' ? null : 'tickdist' }
</script>

<template>
  <CalendarSection id="lod" v-model:open-help="openHelp" title="LOD Profile" :help="helpLod">
    <template #actions>
      <button class="btn btn-secondary btn-sm" @click.stop="sortLodByStep" data-tip="Sort levels by step fraction (broadest first)">Sort</button>
      <button class="btn btn-secondary btn-sm" @click.stop="autoSetLod" data-tip="Reset LOD to defaults">Auto LOD</button>
    </template>

    <div class="field" style="margin-bottom:10px">
      <label>Profile Name</label>
      <input type="text" v-model="lodProfileName" />
    </div>
    <table class="data-table">
      <thead>
        <tr>
          <th class="drag-th"></th>
          <th>#</th>
          <th>Format Key</th>
          <th>
            Step Fraction
            <button
              class="frac-btn"
              :class="{ active: useFractions }"
              @click="useFractions = !useFractions"
              :data-tip="useFractions ? 'Switch to decimal' : 'Switch to fraction (N/D)'"
            >{{ useFractions ? '1.0' : '½' }}</button>
          </th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(level, i) in lodLevels" :key="i"
          draggable="true"
          :class="{ 'lod-dragging': lodDragIndex === i, 'lod-drag-over': lodDragOver === i && lodDragIndex !== i }"
          @dragstart="onLodDragStart(i, $event)"
          @dragover.prevent="onLodDragOver(i)"
          @drop.prevent="onLodDrop(i)"
          @dragend="onLodDragEnd"
        >
          <td class="drag-handle" data-tip="Drag to reorder">⠿</td>
          <td class="num-cell">{{ i }}</td>
          <td>
            <input type="text" class="tbl-input" v-model="level.formatKey" list="format-keys"
              @input="lodManuallyEdited = true" @change="lodManuallyEdited = true" />
            <datalist id="format-keys">
              <option v-for="k in KNOWN_FORMAT_KEYS" :key="k" :value="k" />
            </datalist>
          </td>
          <td>
            <input
              v-if="useFractions"
              type="text"
              class="tbl-input step-input frac-input"
              :value="toFraction(level.stepFraction)"
              @change="updateStepFraction(level, $event.target as HTMLInputElement); lodManuallyEdited = true"
            />
            <input
              v-else
              type="number"
              class="tbl-input step-input"
              v-model.number="level.stepFraction"
              step="any"
              min="0"
              @input="lodManuallyEdited = true"
              @change="lodManuallyEdited = true"
            />
          </td>
          <td>
            <button v-if="level.formatKey !== 'YEARS'" class="btn-icon" @click="removeLodLevelManual(i)">×</button>
            <span v-else class="years-lock" data-tip="YEARS level cannot be removed">🔒</span>
          </td>
        </tr>
      </tbody>
    </table>
    <template v-if="showAddLodForm">
      <div class="add-lod-row mt-8">
        <input type="text" v-model="addLodKey" list="add-lod-keys" class="tbl-input" style="width:140px" placeholder="Format key…" />
        <datalist id="add-lod-keys">
          <option v-for="k in ADD_LOD_KEYS" :key="k" :value="k" />
        </datalist>
        <input type="number" v-model.number="addLodStep" step="any" min="0" class="tbl-input step-input" />
        <button class="btn btn-primary btn-sm" @click="confirmAddLod"
          :disabled="!addLodKey.trim() || addLodKey.trim() === 'YEARS'">Add</button>
        <button class="btn btn-secondary btn-sm" @click="showAddLodForm = false">Cancel</button>
      </div>
      <p v-if="addLodKey.trim() === 'YEARS'" class="add-lod-warn">YEARS level already exists and cannot be duplicated.</p>
    </template>
    <button v-else class="btn-add mt-8" @click="openAddLodForm">+ Add Level</button>

    <!-- BL-80: per-level tick distance, opt-in -->
    <div class="sub-section">
      <div class="sub-section-header">
        <h4 class="sub-section-title">Tick Distance</h4>
        <div class="header-right">
          <button class="btn btn-secondary btn-sm" @click="autoSetTickDistances"
            data-tip="Fill in the standard spread and clear the rest">Auto</button>
          <button class="info-btn" :class="{ active: openHelp === 'tickdist' }"
            @click.stop="toggleTickHelp" data-tip="Help">i</button>
        </div>
      </div>
      <div v-if="openHelp === 'tickdist'" class="help-bubble">{{ helpTickDist }}</div>
      <div class="tickdist-grid">
        <div v-for="(level, i) in lodLevels" :key="'td' + i" class="tickdist-row">
          <span class="tickdist-key">{{ level.formatKey || 'Level ' + i }}</span>
          <input
            type="number"
            class="tbl-input tickdist-input"
            :value="level.tickDistance ?? ''"
            min="10"
            step="5"
            placeholder="inherit"
            @input="updateTickDistance(level, ($event.target as HTMLInputElement).value)"
          />
          <span class="tickdist-unit">px</span>
        </div>
      </div>
    </div>
  </CalendarSection>
</template>

<style scoped lang="scss">
@use '@/styles/calendarEditor';

.data-table {
  tbody tr.lod-dragging td { opacity: 0.35; background: transparent !important; }
  tbody tr.lod-drag-over td { background: rgba(59, 110, 196, 0.22) !important; box-shadow: inset 0 2px 0 var(--app-accent, #3b6ec4); }
}

// ---- LOD fraction toggle ----
.frac-btn {
  font-size: 11px; font-weight: 600;
  border: 1px solid var(--app-border, #2d3a56);
  background: var(--app-surface, #0c1524);
  border-radius: 3px; cursor: pointer;
  padding: 1px 6px; margin-left: 6px;
  vertical-align: middle; line-height: 1.4;
  color: var(--app-text-muted, #94a3b8);
  transition: background 0.15s, border-color 0.15s, color 0.15s;

  &:hover { background: var(--app-surface-high, #1e2b44); color: var(--app-text, #e2e8f0); }
  &.active { background: var(--app-accent, #3b6ec4); border-color: var(--app-accent-hover, #4a7fd4); color: #fff; }
}

.frac-input { font-family: monospace; }
.years-lock { font-size: 0.8rem; opacity: 0.5; cursor: default; }
.add-lod-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

.drag-th { width: 20px; padding: 0 !important; }

.drag-handle {
  cursor: grab;
  color: var(--app-border, #2d3a56);
  font-size: 1rem;
  user-select: none;
  text-align: center;
  width: 20px;

  &:hover { color: #7aa8e8; }
  &:active { cursor: grabbing; }
}

// ---- Sub-section inside a section (BL-80 tick distances) ----
.sub-section {
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px solid var(--app-border, #2a3a52);
}

.sub-section-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.sub-section-title {
  margin: 0;
  flex: 1;
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--app-text-dim, #4a6080);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.tickdist-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 6px 12px;
}

.tickdist-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.tickdist-key {
  flex: 1;
  min-width: 0;
  font-size: 0.8rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tickdist-input { width: 74px; flex-shrink: 0; }

.tickdist-unit {
  font-size: 0.75rem;
  color: var(--app-text-dim, #4a6080);
  flex-shrink: 0;
}

// ---- LOD add warning ----
.add-lod-warn {
  margin: 4px 0 0;
  font-size: 0.78rem;
  color: #e05555;
  font-style: italic;
}
</style>
