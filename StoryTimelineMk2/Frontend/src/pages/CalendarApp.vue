<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { BackendAPI, logError } from '@/bridge/api'
import { useAppTheme } from '@/utils/useAppTheme'
import { useShortcuts } from '@/utils/shortcuts'
import { backdropClose } from '@/utils/modal'
import { useYearDefinition } from '@/composables/useYearDefinition'
import { useLodProfile, yearAndWider } from '@/composables/useLodProfile'
import HelpModal from '@/components/HelpModal.vue'
import ShortcutsModal from '@/components/ShortcutsModal.vue'
import WindowTitleBar from '@/components/WindowTitleBar.vue'
import type { LodLevel } from '@/types/models'
import MemorableDaysModal from '@/components/MemorableDaysModal.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import HoverTip from '@/components/HoverTip.vue'
import CalendarSection from '@/components/CalendarSection.vue'
import CalendarLodSection from '@/components/CalendarLodSection.vue'

useAppTheme()

/** Set when the stored year definition would not parse; see the load below. */
const loadError = ref<string | null>(null)
let openFailed = false   // the calendar never arrived: acknowledging closes the window
function acknowledgeLoadError() {
    loadError.value = null
    if (openFailed) BackendAPI.WindowClose()
}

// F1 / F2 (BL-39)
const showHelp      = ref(false)
const showShortcuts = ref(false)
useShortcuts('calendar', { help: () => { showHelp.value = true }, shortcuts: () => { showShortcuts.value = true } })

const params = new URLSearchParams(window.location.search)
const calendarIdParam = params.get('calendarId')
const isNew = !calendarIdParam

const isLoading = ref(true)
const isSaving = ref(false)
const saveError = ref('')

// ---- Calendar metadata ----
const calId = ref<string>(calendarIdParam ?? crypto.randomUUID())
const lodProfileId = ref<string>(crypto.randomUUID())
const calName = ref('New Calendar')
const shortName = ref('')
const alternateName = ref('')
const nameBefore0 = ref('')
const nameAfter0 = ref('')

// The year first: the LOD profile's step fractions follow it, and its watchers must run before the profile's.
const year = useYearDefinition()
const {
    yearLength, monthsHaveShortName, months, onYearLengthInput,
    hasWeekDef, weekLength, daysHaveNames, dayNames, daysHaveShortNames, dayShortNames, weekendDays,
    hasSeasons, seasonsHaveShortName, seasons, seasonSegments,
    hasMemorableDays, memorableDays, removeMemorableDay, removeMemorableDayById, dayLabelsForPicker,
    build: buildYearDefinition, addMonth, removeMonth, addSeason, removeSeason, isWeekend, toggleWeekend,
} = year
const lod = useLodProfile(year)
const { lodProfileName, lodLevels, lodManuallyEdited, autoSetLod } = lod

// ---- Help: one open at a time, across every section ----
const openHelp = ref<string | null>(null)

const helpTexts: Record<string, string> = {
    info: 'The basic details of your calendar. Short Name appears in compact displays. Alternate Name is an unofficial or historical alias. Era Before/After Year 0 are the labels used for dates on either side of year zero (e.g. BCE / CE, or BK / AK for a custom calendar).',
    lod: 'Level of Detail (LOD) controls how the timeline zooms. Each level has a Format Key — the type of unit shown at that zoom — and a Step Fraction: how many years one tick represents. Lower index = broader view (millennia), higher index = finer detail (days). Built-in Format Keys: MILLENNIA, CENTURIES, DECADES, YEARS, SEASONS, MONTHS, WEEKS, DAYS. Use the ½ toggle to enter step fractions as N/D (e.g. 1/365 for a day).',
    tickdist: 'How far apart two ticks are drawn, in pixels, at one zoom level. Leave a level blank and it uses the timeline\'s own Tick Distance setting — which is what every level did before this existed. Fill one in and that level alone gets its own spacing: room to breathe at millennia and centuries, tighter at weeks and days. Auto fills in the standard spread.',
    months: 'Define every month of your calendar year. Year Length is the total number of days in the year. Each month has a name, optional short name, and a day count. If Seasons are enabled, each month can be assigned a season index (0-based) to link it to one of your defined seasons.',
    weeks: 'Define how weeks work in your calendar. Set the number of days per week, optionally give each day a full and short name, and mark which days count as weekend. If day names are disabled, only the weekend day pattern is stored.',
    seasons: 'Define the seasons of your calendar. Each season has a name, optional short name, a start and end day-of-year (0-indexed), and an optional significance tag like "hottest" or "coldest". Months reference seasons by their index number (0-based) shown in the # column.',
}

// ---- Season DOY modal ----
const showSeasonDoyModal = ref(false)
const doyBackdrop = backdropClose(() => { showSeasonDoyModal.value = false })
const seasonStartInput = ref(1)

function openSeasonDoyModal() {
    seasonStartInput.value = seasons.value.length > 0 ? seasons.value[0]!.start + 1 : 1
    showSeasonDoyModal.value = true
}

function applySeasonDOY() {
    showSeasonDoyModal.value = false
    year.applySeasonDOY(seasonStartInput.value)
}

// ---- Memorable Days ----
const showMemDays = ref(false)                    // the list + editor modal
const memDayId = ref<string | null>(null)         // day selected in the modal

function openMemDays(id: string | null = null) {
    memDayId.value = id
    showMemDays.value = true
}

function addMemorableDay() { memDayId.value = year.addMemorableDay() }

// ---- Load ----
onMounted(async () => {
    if (!isNew && calendarIdParam) {
        let cal
        try {
            cal = await BackendAPI.GetCalendarById(calendarIdParam)
        } catch (e) {
            // The form is never shown: it would be blank, and a Save would write the blanks over it.
            void logError('CalendarApp: loading the calendar failed', e)
            openFailed = true
            loadError.value = `This calendar could not be opened: ${e instanceof Error ? e.message : String(e)}

` +
                'The editor will close, so nothing is saved over it.'
            return
        }
        if (cal) {
            calId.value = cal.Id
            lodProfileId.value = cal.LodProfileId
            calName.value = cal.Name
            shortName.value = cal.ShortName ?? ''
            alternateName.value = cal.AlternateName ?? ''
            nameBefore0.value = cal.NameBefore0 ?? ''
            nameAfter0.value = cal.NameAfter0 ?? ''
            if (cal.LodProfile) {
                lodProfileName.value = cal.LodProfile.Name ?? 'LOD Profile'
                try {
                    const raw = cal.LodProfile.Profile
                    lodLevels.value = typeof raw === 'string' ? JSON.parse(raw) : (raw as unknown as LodLevel[])
                } catch (e) {
                    // Same danger as the year definition below: a save from here writes no zoom levels.
                    void logError('CalendarApp: Failed to parse the LOD profile', e)
                    lodLevels.value = []
                    loadError.value =
                        'This calendar\'s zoom levels could not be read, so none are showing.\n\nSaving now ' +
                        'would save it without them. Close this window without saving unless you mean to rebuild them.'
                }
            }
            try {
                year.parse(cal.YearDefinition)
            } catch (e) {
                // This one has to speak. A year definition that will not parse leaves the form showing
                // defaults that look like a real calendar — and saving from there writes those defaults
                // over the calendar the user actually had.
                void logError('CalendarApp: Failed to parse YearDefinition', e)
                loadError.value =
                    'This calendar\'s year definition could not be read, so the fields below are showing ' +
                    'defaults rather than your settings.\n\nSaving now would overwrite the calendar with ' +
                    'those defaults. Close this window without saving unless you mean to rebuild it.'
            }
            lod.rememberAbsent()
        }
    } else {
        year.startFresh()
        lodLevels.value = yearAndWider()
    }
    isLoading.value = false
})

function validate(): string {
    if (!calName.value.trim()) return 'Name is required'
    if (lodLevels.value.length === 0) return 'LOD Profile must have at least one level.'
    if (!lodLevels.value.some(l => l.formatKey === 'YEARS')) return 'LOD Profile must include a YEARS level.'
    return ''
}

// Same shape SaveCalendar deserializes into CalendarItem; ExportCalendar takes it as `calendar`.
function buildPayload() {
    return {
        Id: calId.value,
        Name: calName.value.trim(),
        ShortName: shortName.value,
        AlternateName: alternateName.value,
        NameBefore0: nameBefore0.value,
        NameAfter0: nameAfter0.value,
        LodProfileId: lodProfileId.value,
        YearDefinition: buildYearDefinition(),
        LodProfile: {
            Id: lodProfileId.value,
            Name: lodProfileName.value,
            Profile: lod.profileJson(),
        },
    }
}

async function save() {
    saveError.value = validate()
    if (saveError.value) return
    isSaving.value = true
    try {
        const result = await BackendAPI.SaveCalendar(buildPayload())
        if (result?.status === 'ok') window.close()
        else saveError.value = result?.message ?? 'Save failed'
    } catch (e) {
        void logError('CalendarApp: save failed', e)
        saveError.value = `Save failed: ${e instanceof Error ? e.message : String(e)}`
    } finally {
        isSaving.value = false
    }
}

// Exports what is on screen, saved or not — the file is the deliverable, the DB row is optional.
async function exportCalendar() {
    saveError.value = validate()
    if (saveError.value) return
    try {
        await BackendAPI.ExportCalendar({ calendar: buildPayload() })
    } catch (e) {
        void logError('CalendarApp: export failed', e)
        saveError.value = `Export failed: ${e instanceof Error ? e.message : String(e)}`
    }
}
</script>

<template>
  <div class="cal-root" v-if="!isLoading">

    <WindowTitleBar :title="calName || 'Calendar Editor'" :show-maximize="false" />

    <!-- Header -->
    <div class="cal-header section">
      <div class="header-row">
        <span class="id-label">{{ isNew ? 'New Calendar' : calId.slice(0, 8) }}</span>
        <input class="name-input" type="text" v-model="calName" placeholder="Calendar name…" />
        <div class="header-actions">
          <button class="btn btn-secondary btn-export" data-tip="Export this calendar to a file" @click="exportCalendar">Export</button>
          <button class="btn btn-secondary" @click="BackendAPI.WindowClose()">Cancel</button>
          <button class="btn btn-primary" :disabled="isSaving" @click="save">
            {{ isSaving ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>
      <p v-if="saveError" class="save-error">{{ saveError }}</p>
    </div>

    <div class="cal-body">

      <!-- ===== LEFT COLUMN ===== -->
      <div class="cal-col">

        <!-- Calendar Info -->
        <CalendarSection id="info" v-model:open-help="openHelp" title="Calendar Info" :help="helpTexts.info">
          <div class="field-grid">
            <div class="field">
              <label>Short Name</label>
              <input type="text" v-model="shortName" placeholder="Greg." />
            </div>
            <div class="field">
              <label>Alternate Name</label>
              <input type="text" v-model="alternateName" placeholder="Western Calendar" />
            </div>
            <div class="field">
              <label>Era Before Year 0</label>
              <input type="text" v-model="nameBefore0" placeholder="BCE" />
            </div>
            <div class="field">
              <label>Era After Year 0</label>
              <input type="text" v-model="nameAfter0" placeholder="CE" />
            </div>
          </div>
        </CalendarSection>

        <CalendarLodSection v-model:open-help="openHelp" :lod="lod" :help-lod="helpTexts.lod!" :help-tick-dist="helpTexts.tickdist!" />

        <!-- Months -->
        <CalendarSection id="months" v-model:open-help="openHelp" title="Months" :help="helpTexts.months">
          <div class="inline-row mt-8">
            <div class="field flex-1">
              <label>Year Length (days)</label>
              <input type="number" :value="yearLength" min="1" style="width:100px"
                @change="onYearLengthInput($event.target as HTMLInputElement)" />
              <span v-if="months.length > 0" class="year-hint">auto-computed · edit to scale months</span>
            </div>
            <label class="toggle-label">
              <input type="checkbox" v-model="monthsHaveShortName" />
              Short names
            </label>
          </div>
          <table class="data-table mt-8">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th v-if="monthsHaveShortName">Short</th>
                <th>Days</th>
                <th v-if="hasSeasons">Season</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(m, i) in months" :key="i">
                <td class="num-cell">{{ i + 1 }}</td>
                <td><input type="text" class="tbl-input" v-model="m.name" /></td>
                <td v-if="monthsHaveShortName"><input type="text" class="tbl-input short-input" v-model="m.shortName" /></td>
                <td><input type="number" class="tbl-input narrow-input" v-model.number="m.length" min="1" /></td>
                <td v-if="hasSeasons">
                  <input type="number" class="tbl-input narrow-input" v-model.number="m.season" min="0" :max="seasons.length - 1" />
                </td>
                <td><button class="btn-icon" @click="removeMonth(i)">×</button></td>
              </tr>
            </tbody>
          </table>
          <button class="btn-add mt-8" @click="addMonth">+ Add Month</button>
        </CalendarSection>

      </div>

      <!-- ===== RIGHT COLUMN ===== -->
      <div class="cal-col">

        <!-- Week Structure -->
        <CalendarSection id="weeks" v-model:open-help="openHelp" title="Week Structure" :help="helpTexts.weeks">
          <template #actions>
            <label class="toggle-label" @click.stop>
              <input type="checkbox" v-model="hasWeekDef" />
              {{ hasWeekDef ? 'Enabled' : 'Disabled' }}
            </label>
          </template>
          <template v-if="hasWeekDef">
            <div class="inline-row mt-8">
              <div class="field">
                <label>Days per Week</label>
                <input type="number" v-model.number="weekLength" min="1" max="30" style="width:70px" />
              </div>
              <label class="toggle-label">
                <input type="checkbox" v-model="daysHaveNames" />
                Day names
              </label>
              <label class="toggle-label" v-if="daysHaveNames">
                <input type="checkbox" v-model="daysHaveShortNames" />
                Short names
              </label>
            </div>
            <table class="data-table mt-8" v-if="daysHaveNames">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Name</th>
                  <th v-if="daysHaveShortNames">Short</th>
                  <th>Weekend</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="i in weekLength" :key="i">
                  <td class="num-cell">{{ i }}</td>
                  <td><input type="text" class="tbl-input" v-model="dayNames[i - 1]" /></td>
                  <td v-if="daysHaveShortNames"><input type="text" class="tbl-input short-input" v-model="dayShortNames[i - 1]" /></td>
                  <td class="center-cell"><input type="checkbox" :checked="isWeekend(i - 1)" @change="toggleWeekend(i - 1)" /></td>
                </tr>
              </tbody>
            </table>
            <div v-else class="weekend-row mt-8">
              <span class="field-label">Weekend days:</span>
              <label v-for="d in weekLength" :key="d" class="toggle-label">
                <input type="checkbox" :checked="isWeekend(d - 1)" @change="toggleWeekend(d - 1)" />
                {{ d }}
              </label>
            </div>
          </template>
          <p v-else class="empty-note mt-8">Enable to define a week structure.</p>
        </CalendarSection>

        <!-- Seasons -->
        <CalendarSection id="seasons" v-model:open-help="openHelp" title="Seasons" :help="helpTexts.seasons">
          <template #actions>
            <label class="toggle-label" @click.stop>
              <input type="checkbox" v-model="hasSeasons" />
              {{ hasSeasons ? 'Enabled' : 'Disabled' }}
            </label>
          </template>
          <template v-if="hasSeasons">
            <!-- Season track -->
            <div v-if="seasonSegments.length > 0" class="season-track">
              <div
                v-for="(seg, i) in seasonSegments"
                :key="i"
                class="season-seg"
                :style="{ flex: seg.length, background: seg.color }"
                :data-tip="seg.name + ' · ' + seg.length + ' days'"
              >
                <span class="season-seg-label">{{ seg.name }}</span>
              </div>
            </div>
            <div class="header-right mt-8" style="justify-content:flex-start;gap:8px">
              <label class="toggle-label">
                <input type="checkbox" v-model="seasonsHaveShortName" />
                Short names
              </label>
              <button class="btn btn-secondary btn-sm" @click="openSeasonDoyModal" :disabled="seasons.length === 0 || yearLength < 1" data-tip="Auto-calculate season start/end days">Auto DOY</button>
            </div>
            <table class="data-table mt-8">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Name</th>
                  <th v-if="seasonsHaveShortName">Short</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Significance</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(s, i) in seasons" :key="i">
                  <td class="num-cell">{{ i }}</td>
                  <td><input type="text" class="tbl-input" v-model="s.name" /></td>
                  <td v-if="seasonsHaveShortName"><input type="text" class="tbl-input short-input" v-model="s.shortName" /></td>
                  <td><input type="number" class="tbl-input narrow-input" v-model.number="s.start" /></td>
                  <td><input type="number" class="tbl-input narrow-input" v-model.number="s.end" /></td>
                  <td><input type="text" class="tbl-input" v-model="s.significance" placeholder="hottest…" /></td>
                  <td><button class="btn-icon" @click="removeSeason(i)">×</button></td>
                </tr>
              </tbody>
            </table>
            <button class="btn-add mt-8" @click="addSeason">+ Add Season</button>
          </template>
          <p v-else class="empty-note mt-8">Enable to define seasons.</p>
        </CalendarSection>

        <!-- Memorable Days -->
        <CalendarSection id="memdays" v-model:open-help="openHelp" title="Memorable Days" :count="hasMemorableDays ? memorableDays.length : undefined">
          <template #actions>
            <label class="toggle-label" @click.stop>
              <input type="checkbox" v-model="hasMemorableDays" />
              {{ hasMemorableDays ? 'Enabled' : 'Disabled' }}
            </label>
          </template>
          <template v-if="hasMemorableDays">
            <div v-if="memorableDays.length" class="mem-day-list">
              <button v-for="md in memorableDays" :key="md.id" type="button" class="mem-day-chip" data-tip="Edit" @click="openMemDays(md.id)">
                <span class="mem-day-dot" :style="{ background: md.color }" />{{ md.name || 'Unnamed' }}
              </button>
            </div>
            <p v-else class="empty-note mt-8">No memorable days yet.</p>
            <button class="btn-add mt-8 mem-days-manage" @click="openMemDays()">Manage days…</button>
          </template>
          <p v-else class="empty-note mt-8">Enable to define memorable days.</p>
        </CalendarSection>

      </div>
    </div>

    <MemorableDaysModal
      v-if="showMemDays"
      :days="memorableDays"
      v-model:selectedId="memDayId"
      :months="months"
      :seasons="seasons"
      :hasSeasons="hasSeasons"
      :hasWeekDef="hasWeekDef"
      :weekLength="weekLength"
      :dayLabels="dayLabelsForPicker"
      :weekendDays="weekendDays"
      @add="addMemorableDay"
      @remove="removeMemorableDayById"
      @close="showMemDays = false"
    />

    <!-- Season DOY modal -->
    <div v-if="showSeasonDoyModal" class="doy-backdrop" @mousedown="doyBackdrop.onMousedown" @click="doyBackdrop.onClick">
      <div class="doy-panel">
        <h4 class="doy-title">Auto-calculate Season Days</h4>
        <p class="doy-desc">
          Divides the {{ yearLength }}-day year evenly across {{ seasons.length }} seasons.
          Enter the first day of <strong>{{ seasons[0]?.name || 'Season 1' }}</strong> (1 = first day of year).
        </p>
        <div class="doy-row">
          <label>First day of {{ seasons[0]?.name || 'Season 1' }}</label>
          <input type="number" v-model.number="seasonStartInput" min="1" :max="yearLength" style="width:80px" />
        </div>
        <div class="doy-actions">
          <button class="btn btn-secondary btn-sm" @click="showSeasonDoyModal = false">Cancel</button>
          <button class="btn btn-primary btn-sm" @click="applySeasonDOY">Apply</button>
        </div>
      </div>
    </div>

  </div>

  <div v-else class="loading-screen">Loading…</div>
  <HelpModal v-if="showHelp" @close="showHelp = false" />
  <ShortcutsModal v-if="showShortcuts" context="calendar" @close="showShortcuts = false" />
  <ConfirmModal
    v-if="loadError"
    title="This calendar could not be read"
    :message="loadError"
    confirm-label="I understand"
    hide-cancel
    @confirm="acknowledgeLoadError"
    @cancel="acknowledgeLoadError"
  />
  <HoverTip />
</template>

<style scoped lang="scss">
@use '@/styles/calendarEditor';

.cal-root {
  display: flex;
  flex-direction: column;
  height: 100vh;
  font-family: Arial, sans-serif;
  font-size: 14px;
  color: var(--app-text, #e2e8f0);
  background: #0d1521;
  overflow: hidden;
}

.loading-screen {
  display: flex; align-items: center; justify-content: center;
  height: 100vh; font-size: 1.2rem; color: var(--app-text-dim, #4a6080);
}

// ---- Header ----
.cal-header {
  flex-shrink: 0;
  border-radius: 0 !important;
  border-left: none; border-right: none; border-top: none;
  background: var(--app-surface-high, #1e2b44) !important;
  border-bottom: 1px solid var(--app-border, #2d3a56) !important;
}

.header-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.id-label {
  font-size: 0.72rem;
  color: var(--app-text-dim, #4a6080);
  font-family: monospace;
  white-space: nowrap;
  user-select: none;
}

.name-input {
  flex: 1;
  padding: 5px 10px;
  border: 1px solid var(--app-border, #2d3a56);
  border-radius: 4px;
  font-size: 1rem; font-weight: 600;
  background: var(--app-surface, #0c1524); color: var(--app-text, #e2e8f0);
  &:focus { outline: 2px solid var(--app-accent, #3b6ec4); border-color: transparent; }
  &::placeholder { color: var(--app-text-dim, #4a6080); }
}

.header-actions { display: flex; gap: 8px; flex-shrink: 0; }
.save-error { margin: 6px 0 0; color: #e05555; font-size: 0.85rem; }

// ---- Body ----
.cal-body {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  padding: 16px;
  flex: 1;
  overflow-y: auto;
  align-content: start;
}

.cal-col {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.field-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 12px;
}

.field-label {
  font-size: 0.73rem; font-weight: 600; color: var(--app-text-dim, #4a6080);
  text-transform: uppercase; letter-spacing: 0.04em; user-select: none;
}

.inline-row {
  display: flex;
  align-items: flex-end;
  gap: 14px;
  flex-wrap: wrap;
}

.flex-1 { flex: 1; }

.center-cell { text-align: center; }

select.tbl-input option { background: var(--app-surface, #0c1524); color: var(--app-text, #e2e8f0); }

.short-input  { width: 70px; }
.narrow-input { width: 60px; }

// ---- Weekend row ----
.weekend-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

// ---- Season track ----
.season-track {
  display: flex;
  height: 28px;
  border-radius: 5px;
  overflow: hidden;
  margin: 8px 0 10px;
  border: 1px solid var(--app-border, #2d3a56);
}
.season-seg {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  min-width: 2px;
  cursor: default;
  transition: flex 0.3s ease;
}
.season-seg-label {
  font-size: 0.72rem; font-weight: 600;
  color: rgba(255,255,255,0.9);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  padding: 0 6px;
  text-shadow: 0 1px 2px rgba(0,0,0,0.5);
  pointer-events: none;
}

// ---- Season DOY modal ----
.doy-backdrop {
  position: fixed; inset: 0; background: #00000070; z-index: 100;
  display: flex; align-items: center; justify-content: center;
}
.doy-panel {
  background: var(--app-surface-raised, #141e33); border: 1px solid var(--app-border, #2d3a56); border-radius: 8px;
  padding: 20px 24px; max-width: 400px; width: 90%;
  box-shadow: 0 8px 24px #00000066;
}
.doy-title { margin: 0 0 8px; font-size: 0.95rem; font-weight: 700; color: var(--app-text, #e2e8f0); }
.doy-desc { font-size: 0.82rem; color: var(--app-text-muted, #94a3b8); margin: 0 0 14px; line-height: 1.5; }
.doy-row {
  display: flex; align-items: center; gap: 10px; margin-bottom: 16px;
  label { font-size: 0.8rem; font-weight: 600; color: var(--app-text-dim, #4a6080); text-transform: uppercase; letter-spacing: 0.04em; }
  input {
    padding: 4px 8px; border: 1px solid var(--app-border, #2d3a56); border-radius: 4px;
    font-size: 0.9rem; background: var(--app-surface, #0c1524); color: var(--app-text, #e2e8f0);
    &:focus { outline: 2px solid var(--app-accent, #3b6ec4); }
  }
}
.doy-actions { display: flex; justify-content: flex-end; gap: 8px; }

// ---- Memorable Days ----
.empty-note { color: var(--app-text-dim, #4a6080); font-size: 0.82rem; font-style: italic; margin: 0; }

.mem-day-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.mem-day-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px 4px 8px;
  border: 1px solid #253048;
  border-radius: 999px;
  background: #0d1929;
  color: var(--app-text, #e2e8f0);
  font-size: 0.82rem;
  cursor: pointer;
  transition: border-color 0.12s, background 0.12s;

  &:hover { border-color: var(--app-accent, #3b6ec4); background: #12203a; }
}

.mem-day-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.4);
}

// ---- Year length hint ----
.year-hint {
  font-size: 0.72rem;
  color: var(--app-text-dim, #4a6080);
  font-style: italic;
  margin-top: 3px;
}
</style>
