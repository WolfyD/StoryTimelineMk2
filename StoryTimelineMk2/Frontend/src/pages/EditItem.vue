<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { mediaUrl } from '@/utils/mediaUrl';
import { parseCalendarDef, parseCalendarConfig } from '@/utils/calendarDef'
import { holdDate, placeDate, findBestSubYearLod, type HeldDate } from '@/utils/lodDates'
import { DEFAULT_CALENDAR_CONFIG, type CalendarFormatConfig } from '@/utils/timelineLayout'
import { appearanceOf, characterEntity } from '@/utils/characterItems'
import HighlightedTextarea from '@/components/HighlightedTextarea.vue'
import { findPlaces, type PlaceHit } from '@/utils/placeMatcher'
import { BackendAPI, IS_BROWSER_HOST, logError } from '@/bridge/api'
import { useShortcuts, keyHint } from '@/utils/shortcuts'
import HelpModal from '@/components/HelpModal.vue'
import ShortcutsModal from '@/components/ShortcutsModal.vue'
import NotificationContainer from '@/components/NotificationContainer.vue'
import { useAppTheme } from '@/utils/useAppTheme'
import { DEFAULT_SWATCHES, loadSwatches, loadDefaultMentionedOnly } from '@/utils/timelinePrefs'
import LodMaskToggles from '@/components/LodMaskToggles.vue'
import { useLightbox } from '@/composables/useLightbox'
import LightboxOverlay from '@/components/LightboxOverlay.vue'
import WindowTitleBar from '@/components/WindowTitleBar.vue'
import LodDateInput from '@/components/LodDateInput.vue'
import ImagePickerModal from '@/components/ImagePickerModal.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import ItemTagsField from '@/components/ItemTagsField.vue'
import ItemPlaceSection from '@/components/ItemPlaceSection.vue'
import ItemCharactersSection from '@/components/ItemCharactersSection.vue'
import ItemReferencesSection from '@/components/ItemReferencesSection.vue'
import HoverTip from '@/components/HoverTip.vue'
import type {
  TimelineItem,
  MediaItem,
  Tag,
  CharacterItem,
  Story,
  ItemCharacterAppearance,
  ItemStoryRef,
  ItemChapterRef,
  LodLevel,
  MapItem,
} from '@/types/models'
import { SIDELESS_TYPE_IDS } from '@/types/models'

useAppTheme()

// ---------------------------------------------------------------------------
// URL params
// ---------------------------------------------------------------------------
const params            = new URLSearchParams(window.location.search)
const timelineId        = parseInt(params.get('timelineId') ?? '0')
const itemId            = params.get('itemId')           // null for new items
const defaultType       = parseInt(params.get('typeId') ?? '1')
const defaultAbsoluteTime = parseFloat(params.get('year') ?? '0') || 0
const defaultGranularity  = parseInt(params.get('granularity') ?? '3')

const isNew = ref(!itemId)

const ITEM_TYPES = [
  { id: 1, name: 'Event' },
  { id: 2, name: 'Period' },
  { id: 3, name: 'Age' },
  { id: 4, name: 'Picture' },
  { id: 5, name: 'Note' },
  { id: 6, name: 'Bookmark' },
  // The character window generates these; the option is here so an open one shows its own type.
  { id: 7, name: 'Character' },
]

// ---------------------------------------------------------------------------
// Core item state
// ---------------------------------------------------------------------------
/** A new item of this type, as the form opens it and as loadData resets it. */
const blankItem = (TypeId: number, TimelineId: number): TimelineItem => ({
  Id: crypto.randomUUID(),
  Title: '',
  Description: '',
  Content: '',
  StoryId: null,
  TypeId,
  Year: 0,
  EndYear: 0,
  AbsoluteStart: 0,
  AbsoluteEnd: 0,
  BookTitle: '',
  Chapter: '',
  Page: '',
  Color: '#4a90d9',
  CreationGranularity: 3,
  TimelineId,
  ItemIndex: 0,
  Placement: 0,
  Centered: false,
  ShowTitle: false,
  OpenStart: false,
  OpenEnd: false,
  OpenFade: false,
  ItemNotes: '',
  ShowInNotes: true,
  Importance: 5,
  MinLodLevel: 3,
  LodVisibilityMask: 255,
  LocationId: null,
})
const item = ref<TimelineItem>(blankItem(defaultType, timelineId))

// Separate start/end year+subYear refs (written back to item on save)
const startYear    = ref(0)
const startSubYear = ref(0)
const endYear      = ref(0)
const endSubYear   = ref(0)

// ---------------------------------------------------------------------------
// Associated data
// ---------------------------------------------------------------------------
const tags               = ref<Tag[]>([])
const characterAppearances = ref<ItemCharacterAppearance[]>([])
const storyRefs          = ref<ItemStoryRef[]>([])
const chapterRefs        = ref<ItemChapterRef[]>([])
const images             = ref<MediaItem[]>([])
const showImagePicker    = ref(false)

// Lookup data
const allCharacters   = ref<CharacterItem[]>([])
const allStories      = ref<Story[]>([])
// BL-16: every map with its pins, for the place picker. Grouped by map rather than flattened, so
// two towns of the same name on different maps are still tellable apart.
const maps            = ref<MapItem[]>([])
const lodProfile      = ref<LodLevel[]>([])
const monthNames      = ref<string[]>([])
const monthLengths    = ref<number[]>([])
const seasonNames     = ref<string[]>([])
const weekCount       = ref<number>(52)
// The calendar's real month and season boundaries, which is where a sub-year date has to land.
const calendarConfig  = ref<CalendarFormatConfig>(DEFAULT_CALENDAR_CONFIG)
// The sub-year positions as loaded, so saving an untouched date leaves it exactly where it was.
const heldStart = ref<HeldDate | null>(null)
const heldEnd   = ref<HeldDate | null>(null)

// ---------------------------------------------------------------------------
// UI state
// ---------------------------------------------------------------------------
const isLoading         = ref(true)
const isSaving          = ref(false)
const isCharExpanded    = ref(true)
const isPlaceExpanded   = ref(true)
const isStoryExpanded   = ref(true)
const isNotesExpanded   = ref(false)
const saveError         = ref('')
/** The load did not land, so `item` is still the blank default — saving it would write garbage. */
const loadFailed        = ref(false)

const topTags           = ref<Tag[]>([])   // most-used tags of the timeline, offered as click-to-add chips

// Lightbox
const { lightboxSrc, lightboxCollection, lightboxIndex, openLightbox, closeLightbox, lightboxPrev, lightboxNext, onLbBeforeEnter, onLbEnter, onLbBeforeLeave, onLbLeave } = useLightbox()

// Characters
// Characters the user took off this item. The matcher skips them, so a deleted link stays deleted.
const dismissedChars     = ref(new Set<string>())
/** BL-16: what a newly attached character starts as, set per timeline in Timeline Settings. */
const defaultMentionedOnly = ref(false)

const charEntities = computed(() => allCharacters.value.map(characterEntity))


// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------
const isRangeType = computed(() => item.value.TypeId === 2 || item.value.TypeId === 3)
const hasSide     = computed(() => !SIDELESS_TYPE_IDS.includes(item.value.TypeId))
// Types drawn as a box on a stem — the only ones "Centered" changes (events, notes)
const hasStemBox  = computed(() => item.value.TypeId === 1 || item.value.TypeId === 5)
// BL-72: only a span can run off the edge. Period and Age are the two drawn as a bar.
const hasOpenEnds = isRangeType


// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------

async function loadData(tId: number, iId: string | null, dtype: number, absTime: number, gran: number) {
  // Immediately reset to loading state — old content disappears in one frame,
  // no waiting for navigation or V8 re-init.
  isLoading.value = true
  isNew.value = !iId
  item.value = blankItem(dtype, tId)
  startYear.value    = 0
  startSubYear.value = 0
  endYear.value      = 0
  endSubYear.value   = 0
  tags.value               = []
  characterAppearances.value = []
  maps.value               = []
  storyRefs.value          = []
  chapterRefs.value        = []
  images.value             = []
  lodProfile.value         = []
  monthNames.value         = []
  monthLengths.value       = []
  seasonNames.value        = []
  weekCount.value          = 52
  heldStart.value          = null
  heldEnd.value            = null
  showImagePicker.value    = false
  topTags.value            = []
  saveError.value          = ''
  loadFailed.value         = false
  isSaving.value           = false

  try {
    const [data, characters, stories, timelineMaps, mentionedDefault] = await Promise.all([
      BackendAPI.GetItemForEdit(tId, iId, dtype),
      BackendAPI.GetTimelineCharacters(tId),
      BackendAPI.GetAllStories(),
      // Cheap: `GetMaps` skips building the drawable copies, so this is two queries and no decoding.
      BackendAPI.GetMaps(tId),
      loadDefaultMentionedOnly(tId),
    ])
    maps.value = timelineMaps ?? []
    defaultMentionedOnly.value = mentionedDefault

    if (data) {
      if (!isNew.value) {
        item.value = data.Item
      } else {
        item.value.TimelineId = tId
        item.value.TypeId = dtype
        item.value.CreationGranularity = gran
        if (data.Item?.Color) item.value.Color = data.Item.Color
        if (data.Item?.LodVisibilityMask != null) item.value.LodVisibilityMask = data.Item.LodVisibilityMask   // timeline's default for new items
        if (absTime) {
          item.value.Year          = Math.floor(absTime)
          item.value.EndYear       = item.value.Year
          item.value.AbsoluteStart = absTime
          item.value.AbsoluteEnd   = absTime
        }
      }

      tags.value               = data.Tags ?? []
      characterAppearances.value = data.Characters ?? []
      dismissedChars.value = new Set(data.Dismissals ?? [])
      storyRefs.value          = data.StoryRefs ?? []
      chapterRefs.value        = data.ChapterRefs ?? []
      images.value             = data.Pictures ?? []

      if (data.Calendar) {
        // Extract LOD profile (it comes as a raw JSON string in LodProfile.Profile)
        const rawProfile = data.Calendar.LodProfile?.Profile
        if (rawProfile) {
          lodProfile.value = typeof rawProfile === 'string'
            ? JSON.parse(rawProfile)
            : rawProfile as unknown as LodLevel[]
        }
        const yearDef = data.Calendar.YearDefinition ?? ''
        const calDef = parseCalendarDef(yearDef)
        monthNames.value   = calDef.monthNames
        monthLengths.value = calDef.monthLengths
        seasonNames.value  = calDef.seasonNames
        weekCount.value    = calDef.weekCount
        calendarConfig.value = parseCalendarConfig(yearDef)
      }

      // For new items: choose the best granularity to represent the canvas position.
      // If the canvas LOD is year-level or coarser (step >= 1), pick the right sub-year LOD
      // based on how close the fraction is to a recognisable tick (season → month → days).
      if (isNew.value && absTime) {
        const frac = absTime - Math.floor(absTime)
        if (frac > 0.001) {
          const curLod = lodProfile.value.find(l => l.index === item.value.CreationGranularity)
          if (!curLod || curLod.stepFraction >= 1) {
            item.value.CreationGranularity = findBestSubYearLod(frac, lodProfile.value)
          }
        }
      }

      // Derive sub-year UI position from AbsoluteStart/AbsoluteEnd, then sync date fields. Hold on
      // to both, so a save that does not touch them cannot move the item.
      {
        const g = item.value.CreationGranularity
        const cal = calendarConfig.value
        heldStart.value = holdDate(item.value.AbsoluteStart, item.value.Year, g, lodProfile.value, cal)
        heldEnd.value   = holdDate(item.value.AbsoluteEnd, item.value.EndYear, g, lodProfile.value, cal)
        startSubYear.value = heldStart.value.subtick
        endSubYear.value   = heldEnd.value.subtick
      }
      startYear.value = item.value.Year
      endYear.value   = item.value.EndYear
    }

    allCharacters.value = characters ?? []
    allStories.value    = stories ?? []

    BackendAPI.GetTopTags(tId, 8).then(results => { topTags.value = results ?? [] }, err => {
      saveError.value = `Could not load the most-used tags: ${err}`
      void logError('EditItem: GetTopTags error', err)
    })
    loadSwatches(tId).then(s => { swatches.value = s })
  } catch (err) {
    // A bare console.error here meant the form came up blank and looked like an empty item:
    // `item.value` is still the default from the top of this function, carrying a fresh UUID,
    // so saving it wrote a new untitled item at year 0 instead of editing the real one.
    // Say so, and refuse to save until the load has actually succeeded.
    void logError('EditItem: loadData error', err)
    loadFailed.value = true
    saveError.value = `Could not load this item: ${err instanceof Error ? err.message : String(err)}`
  } finally {
    cleanSnapshot = snapshot()
    isLoading.value = false
    await nextTick()
    titleRef.value?.focus()
  }
}

// ---------------------------------------------------------------------------
// Dirty tracking / close confirmation
// ---------------------------------------------------------------------------
let cleanSnapshot = ''
const showDiscard = ref(false)

function snapshot() {
  return JSON.stringify([
    item.value, startYear.value, startSubYear.value, endYear.value, endSubYear.value,
    tags.value.map(t => t.Name), characterAppearances.value, storyRefs.value, chapterRefs.value,
  ])
}

const isDirty = () => snapshot() !== cleanSnapshot

// BL-87: the host reuses this one window for whatever item is opened next, so a second open takes
// the editor over. Set, it means the confirmation below is about that takeover and not about closing.
const pendingLoad = ref<Record<string, unknown> | null>(null)

// Cancel, the window's X and Escape all land here; C# only closes once we send WindowClose.
function requestClose() {
  if (isDirty()) showDiscard.value = true
  else BackendAPI.WindowClose()
}

// The form is hidden, not destroyed, so leave no stale modal behind for the next LoadItem.
function discard() {
  showDiscard.value = false
  const p = pendingLoad.value
  pendingLoad.value = null
  if (p) { applyLoad(p); return }
  // The window only hides, so the abandoned edits are still sitting in the form: mark them gone,
  // or the next item opened here asks to discard changes that were already discarded.
  cleanSnapshot = snapshot()
  BackendAPI.WindowClose()
}

function keepEditing() {
  showDiscard.value = false
  pendingLoad.value = null
}

const discardTitle   = computed(() => pendingLoad.value ? 'Open the other item?' : 'Discard changes?')
const discardMessage = computed(() => pendingLoad.value
  ? 'The editor shows one item at a time, and this one has unsaved changes.'
  : 'This item has unsaved changes.')
const discardConfirm = computed(() => pendingLoad.value ? 'Discard and open' : 'Discard')

// In a browser the tab's own close, Cmd/Ctrl+W and Back never reach requestClose(), so an
// unsaved item went with them silently. The desktop host routes its X through requestClose
// already and would only stack a second prompt on top, so this is the browser's guard alone.
function warnIfDirty(e: BeforeUnloadEvent) {
  if (!isDirty()) return
  e.preventDefault()
  e.returnValue = ''   // Safari and older Chromium still read this rather than preventDefault
}
if (IS_BROWSER_HOST) {
  onMounted(() => window.addEventListener('beforeunload', warnIfDirty))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', warnIfDirty))
}

// ---------------------------------------------------------------------------
// Keyboard (BL-39) — the registry in utils/shortcuts.ts is the source of truth
// ---------------------------------------------------------------------------
const showHelp      = ref(false)
const showShortcuts = ref(false)
const titleRef      = ref<HTMLInputElement | null>(null)
const descRef       = ref<InstanceType<typeof HighlightedTextarea> | null>(null)
const endDateRef    = ref<InstanceType<typeof LodDateInput> | null>(null)
const tagsRef       = ref<InstanceType<typeof ItemTagsField> | null>(null)
const placeRef      = ref<InstanceType<typeof ItemPlaceSection> | null>(null)
const charsRef      = ref<InstanceType<typeof ItemCharactersSection> | null>(null)
const refsRef       = ref<InstanceType<typeof ItemReferencesSection> | null>(null)

// Tab walks the writer's path; anywhere else Tab keeps its native order.
function tabPath(e: KeyboardEvent) {
  const endYear = (endDateRef.value?.$el as HTMLElement | undefined)?.querySelector<HTMLInputElement>('input')
  const path = [titleRef.value, descRef.value?.el, endYear, tagsRef.value?.input].filter((el): el is HTMLInputElement | HTMLTextAreaElement => !!el)
  const i = path.indexOf(document.activeElement as HTMLInputElement)
  const next = i < 0 ? undefined : path[i + (e.shiftKey ? -1 : 1)]
  if (!next) return false
  next.focus()
  if (next.type !== 'number') next.select()
}

function saveShortcut() { if (!isSaving.value) save() }
useShortcuts('edit', {
  save: saveShortcut,
  saveEnter: saveShortcut,
  cancel: () => {
    // Every section is asked, so no picker is left open behind another.
    const sectionClosed = [placeRef.value, charsRef.value, refsRef.value]
      .map(s => s?.closePicker() ?? false).includes(true)
    if (showImagePicker.value || sectionClosed) showImagePicker.value = false
    else requestClose()
  },
  tabPath,
  help: () => { showHelp.value = true },
  shortcuts: () => { showShortcuts.value = true },
})

// Receives push messages from C# when the window is reused without page reload.
function handlePushMessage(event: MessageEvent) {
  let data: any
  try { data = JSON.parse(event.data) } catch { return }
  if (data.action === 'CloseRequested') { requestClose(); return }
  if (data.action !== 'LoadItem') return
  const p = data.payload ?? {}
  // Taking the window over drops whatever is half-typed here — the same question the X asks.
  if (isDirty()) { pendingLoad.value = p; showDiscard.value = true; return }
  showDiscard.value = false
  applyLoad(p)
}

function applyLoad(p: Record<string, any>) {
  loadData(
    p.timelineId ?? timelineId,
    p.itemId ?? null,
    p.typeId  ?? defaultType,
    p.year    ?? 0,
    p.granularity ?? defaultGranularity,
  )
}

// ---- Color helpers ----
const swatches = ref<string[]>([...DEFAULT_SWATCHES])   // per-timeline quick-pick colors, see Timeline Settings
const paletteOpen = ref(false)
function randomColor() {
  item.value.Color = '#' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0')
}
function closePaletteOutside(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest('.color-palette-wrap')) paletteOpen.value = false
}

// BL-88: a story made, renamed or deleted in the Archive reaches the picker and the linked chips.
const stopStoryListen = BackendAPI.onHostMessage(m => {
  if (m?.action !== 'StoriesChanged') return
  BackendAPI.GetAllStories().then(stories => {
    allStories.value = stories ?? []
    for (const r of storyRefs.value) r.StoryTitle = allStories.value.find(s => s.Id === r.StoryId)?.Title ?? r.StoryTitle
  }, err => {
    saveError.value = `Could not reload the stories: ${err}`
    void logError('EditItem: StoriesChanged reload error', err)
  })
})

onMounted(() => {
  loadData(timelineId, itemId, defaultType, defaultAbsoluteTime, defaultGranularity)
  window.chrome?.webview?.addEventListener('message', handlePushMessage)
  document.addEventListener('mousedown', closePaletteOutside)
})

onBeforeUnmount(() => {
  stopStoryListen()
  window.chrome?.webview?.removeEventListener('message', handlePushMessage)
  document.removeEventListener('mousedown', closePaletteOutside)
})

// ---------------------------------------------------------------------------
// Place (BL-16)
// ---------------------------------------------------------------------------
/** One colour for every place: there is only ever one, so a hue per place would say nothing. */
const PLACE_TINT = '#10b981'

const descPlaces    = computed(() => findPlaces(item.value.Description ?? '', maps.value))
const contentPlaces = computed(() => findPlaces(item.value.Content ?? '', maps.value))

const placeMarks = (hits: PlaceHit[]) => hits.map(h => ({ ...h.match, color: PLACE_TINT }))

/** What the text names, best first: offered by the Place section, never set for the writer. */
const mentionedPlaces = computed(() => [...descPlaces.value, ...contentPlaces.value])

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------
/**
 * Names found in the text attach themselves when the field loses focus — on blur rather than per
 * keystroke, so the list does not reshuffle mid-sentence.
 */
function attachDetectedCharacters(ids: string[]) {
  for (const id of ids) {
    if (dismissedChars.value.has(id)) continue
    if (characterAppearances.value.some(a => a.CharacterId === id)) continue
    const char = allCharacters.value.find(c => c.Id === id)
    if (!char) continue
    characterAppearances.value.push({ ...appearanceOf(char, null, defaultMentionedOnly.value), AutoDetected: true })
  }
}


// ---------------------------------------------------------------------------
// Save
// ---------------------------------------------------------------------------
async function save(closeOnSuccess = true) {
  // One guard for every way in — the button, Ctrl+S, and the discard prompt's "Save".
  if (loadFailed.value) return
  saveError.value = ''
  isSaving.value = true

  // Write split date fields back to item and compute absolute positions
  item.value.Year    = startYear.value
  item.value.EndYear = isRangeType.value ? endYear.value : startYear.value

  const g = item.value.CreationGranularity
  const cal = calendarConfig.value
  const endSub = isRangeType.value ? endSubYear.value : startSubYear.value
  item.value.AbsoluteStart =
      placeDate(item.value.Year, startSubYear.value, g, heldStart.value, lodProfile.value, cal) ?? 0
  item.value.AbsoluteEnd =
      placeDate(item.value.EndYear, endSub, g, isRangeType.value ? heldEnd.value : heldStart.value,
                lodProfile.value, cal) ?? 0

  try {
    const result = await BackendAPI.SaveItem(
      item.value,
      tags.value.map(t => t.Name),
      characterAppearances.value.map(a => ({
        CharacterId: a.CharacterId, Role: a.Role, AutoDetected: !!a.AutoDetected,
        // BL-16: the save deletes and reinserts every appearance, so this has to come along or the
        // Present/Mentioned switch is cleared on every save.
        MentionedOnly: !!a.MentionedOnly,
      })),
      storyRefs.value.map(r => r.StoryId),
      chapterRefs.value.map(r => r.ChapterId),
    )

    if (result?.status === 'ok') {
      isNew.value = false
      item.value.Id = result.itemId
      cleanSnapshot = snapshot()
      if (closeOnSuccess) window.close()
    } else {
      saveError.value = (result as { message?: string })?.message ?? 'Save failed'
    }
  } catch (err) {
    saveError.value = String(err)
    void logError('EditItem: SaveItem error', err)
  } finally {
    isSaving.value = false
  }
}

function cancel() {
  requestClose()
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------
async function addImage() {
  if (isNew.value) {
    await save(false)
    if (saveError.value) return
  }
  showImagePicker.value = true
}

function onImageLinked(pictures: MediaItem[]) {
  for (const picture of pictures) {
    if (!images.value.some(i => i.Id === picture.Id)) {
      images.value.push(picture)
    }
  }
  showImagePicker.value = false
}

async function removeImage(pictureId: string) {
  try {
    const result = await BackendAPI.RemoveImageFromItem(pictureId, item.value.Id)
    // Dropped only once it is really unlinked, or it comes back on the next open.
    if (result?.status !== 'ok') throw new Error(result?.message ?? 'The image was not removed.')
    images.value = images.value.filter(img => img.Id !== pictureId)
  } catch (err) {
    saveError.value = `Could not remove the image: ${err instanceof Error ? err.message : err}`
    void logError('EditItem: RemoveImageFromItem error', err)
  }
}
</script>

<template>
  <div class="edit-item-root" v-if="!isLoading">

    <WindowTitleBar
        :title="item.Title || (ITEM_TYPES.find(t => t.id === item.TypeId)?.name ?? 'Edit Item')"
        :show-maximize="false"
        :close-handler="requestClose"
    />

    <div class="edit-item-content">

    <!-- ===== HEADER ===== -->
    <div class="section header-section">
      <div class="header-row">
        <span class="type-pill">
          {{ ITEM_TYPES.find(t => t.id === item.TypeId)?.name ?? 'Item' }}
        </span>
        <div class="header-actions">
          <button class="btn btn-primary" :disabled="isSaving || loadFailed" @click="save()">
            {{ isSaving ? 'Saving…' : 'Save' }}
            <small class="btn-hint">{{ keyHint('edit', 'save') }}</small>
          </button>
          <button class="btn btn-secondary" @click="cancel">
            Cancel
            <small class="btn-hint">{{ keyHint('edit', 'cancel') }}</small>
          </button>
        </div>
        <span class="item-id-label">{{ isNew ? '' : item.Id.slice(0, 8) }}</span>
      </div>
      <p v-if="saveError" class="save-error">{{ saveError }}</p>

      <div class="field">
        <label>Title</label>
        <input ref="titleRef" type="text" v-model="item.Title" placeholder="Item title" />
      </div>

      <div class="row">
        <div class="field flex-1">
          <label>Description</label>
          <HighlightedTextarea
            ref="descRef"
            v-model="item.Description"
            :entities="charEntities"
            :extraMatches="placeMarks(descPlaces)"
            :rows="7"
            placeholder="Short description"
            @matched="attachDetectedCharacters"
          />
        </div>
        <div class="field color-field">
          <label>Color</label>
          <div class="color-row">
            <input type="color" v-model="item.Color" />
            <button type="button" class="color-tool" aria-label="Random" data-tip="Random" @click="randomColor"><i class="ri-shuffle-line" /></button>
            <div class="color-palette-wrap">
              <button type="button" class="color-tool" :class="{ open: paletteOpen }" aria-label="Palette" data-tip="Palette" @click="paletteOpen = !paletteOpen"><i class="ri-arrow-down-s-line" /></button>
              <div v-if="paletteOpen" class="color-palette">
                <button
                  v-for="c in swatches" :key="c" type="button" class="color-swatch"
                  :class="{ active: item.Color?.toLowerCase() === c }" :style="{ background: c }" :aria-label="c" :data-tip="c"
                  @click="item.Color = c; paletteOpen = false" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ===== BODY ===== -->
    <div class="body-grid">

      <!-- Left: date range -->
      <div class="section range-section">
        <h3 class="section-title">Date &amp; Range</h3>

        <!-- Row 1: Type + Granularity -->
        <div class="row">
          <div class="field flex-1">
            <label>Type</label>
            <select v-model="item.TypeId">
              <option
                v-for="t in ITEM_TYPES"
                :key="t.id"
                :value="t.id"
                :disabled="t.id === 7 && item.TypeId !== 7"
              >{{ t.name }}</option>
            </select>
          </div>

          <div class="field flex-1">
            <label>Date granularity</label>
            <select v-model="item.CreationGranularity">
              <option v-for="lod in lodProfile" :key="lod.index" :value="lod.index">
                {{ lod.formatKey }}
              </option>
            </select>
          </div>
        </div>

        <!-- Row 2: LOD visibility -->
        <div class="row">
          <div class="field" style="flex: 1;">
            <label>Visible at LOD levels</label>
            <LodMaskToggles v-model="item.LodVisibilityMask" :lodProfile="lodProfile" />
          </div>
        </div>

        <!-- Start date -->
        <div class="date-row">
          <LodDateInput
            label="Start"
            :lodIndex="item.CreationGranularity"
            :lodProfile="lodProfile"
            :monthNames="monthNames"
            :monthLengths="monthLengths"
            :seasonNames="seasonNames"
            :weekCount="weekCount"
            :year="startYear"
            :subtick="startSubYear"
            @update:year="startYear = $event"
            @update:subtick="startSubYear = $event"
          />
        </div>

        <!-- End date (only for Period / Age) -->
        <div v-if="isRangeType" class="date-row">
          <LodDateInput
            ref="endDateRef"
            label="End"
            :lodIndex="item.CreationGranularity"
            :lodProfile="lodProfile"
            :monthNames="monthNames"
            :monthLengths="monthLengths"
            :seasonNames="seasonNames"
            :weekCount="weekCount"
            :year="endYear"
            :subtick="endSubYear"
            @update:year="endYear = $event"
            @update:subtick="endSubYear = $event"
          />
        </div>
      </div>

      <!-- Right: specifics -->
      <div class="section specifics-section">
        <h3 class="section-title">Details</h3>

        <div class="field">
          <label>Content</label>
          <HighlightedTextarea
            v-model="item.Content"
            :entities="charEntities"
            :extraMatches="placeMarks(contentPlaces)"
            :rows="5"
            placeholder="Full content / notes…"
            @matched="attachDetectedCharacters"
          />
        </div>

        <div class="row">
          <div class="field flex-1">
            <label>Importance ({{ item.Importance }})</label>
            <input type="range" v-model.number="item.Importance" min="1" max="10" step="1" />
          </div>
          <div class="field checkbox-field">
            <label>
              <input type="checkbox" v-model="item.ShowInNotes" />
              Show in notes
            </label>
          </div>
        </div>

        <div class="row" v-if="hasSide || hasStemBox || hasOpenEnds || item.TypeId === 4">
          <!-- Side of the axis. Auto sends 0 and the backend picks the emptier side again on save -->
          <div class="field" v-if="hasSide">
            <label>Side</label>
            <div class="seg-btns">
              <button
                v-for="(name, v) in ['Auto', 'Above', 'Below']"
                :key="name"
                type="button"
                class="seg-btn"
                :class="{ active: (item.Placement ?? 0) === v }"
                @click="item.Placement = v"
              >{{ name }}</button>
            </div>
          </div>
          <div class="field checkbox-field" v-if="hasStemBox" data-tip="Center the box on its stem instead of offsetting it to one side">
            <label>
              <input type="checkbox" v-model="item.Centered" />
              Centered
            </label>
          </div>
          <div class="field checkbox-field" v-if="item.TypeId === 4" data-tip="Draw the title as a caption strip along the bottom of the picture">
            <label>
              <input type="checkbox" v-model="item.ShowTitle" />
              Show title
            </label>
          </div>
          <div class="field checkbox-field" v-if="hasOpenEnds" data-tip="It began before this — draw an arrow off the left instead of a hard edge, so the timeline needn't stretch back to say so">
            <label>
              <input type="checkbox" v-model="item.OpenStart" />
              Open start
            </label>
          </div>
          <div class="field checkbox-field" v-if="hasOpenEnds" data-tip="It carries on after this — draw an arrow off the right instead of a hard edge">
            <label>
              <input type="checkbox" v-model="item.OpenEnd" />
              Open end
            </label>
          </div>
          <div class="field checkbox-field" v-if="hasOpenEnds && (item.OpenStart || item.OpenEnd)" data-tip="Trail the open side off instead of ending it flat: half-transparent at the arrow's point, full color a year in">
            <label>
              <input type="checkbox" v-model="item.OpenFade" />
              Fade out
            </label>
          </div>
        </div>

        <ItemTagsField ref="tagsRef" v-model="tags" :top-tags="topTags" @error="saveError = $event" />

      </div>
    </div>

    <!-- ===== FOOTER ===== -->
    <div class="footer-sections">

      <!-- Images -->
      <div class="section">
        <h3 class="section-title">Images</h3>

        <div class="image-grid" v-if="images.length">
          <div class="image-thumb" v-for="img in images" :key="img.Id">
            <img
              :src="mediaUrl(img.ThumbPath)"
              :alt="img.Title || img.FileName"
              @error="($event.target as HTMLImageElement).src = ''"
              class="image-thumb-img"
              @click="openLightbox($event, mediaUrl(img.FilePath), images.map(i => mediaUrl(i.FilePath)))"
            />
            <div class="image-thumb-footer">
              <span class="image-label" :data-tip="img.Title || img.FileName">
                {{ img.Title || img.FileName }}
              </span>
              <button class="btn-icon btn-icon--danger" @click="removeImage(img.Id)" aria-label="Remove" data-tip="Remove">×</button>
            </div>
          </div>
        </div>
        <p v-else class="placeholder-note">No images attached.</p>
        <button class="btn btn-secondary btn-sm mt-6" @click="addImage">+ Add Image</button>

        <ImagePickerModal
          v-if="showImagePicker"
          :item-id="item.Id"
          :already-linked="images.map(i => i.Id)"
          @close="showImagePicker = false"
          @linked="onImageLinked"
        />
      </div>

      <!-- Item notes (BL-51): private bookkeeping — saved and exported, never drawn anywhere -->
      <div class="section collapsible-section item-notes">
        <div class="collapsible-header" @click="isNotesExpanded = !isNotesExpanded">
          <h3 class="section-title">Item Notes</h3>
          <span class="collapse-toggle">{{ isNotesExpanded ? '▲' : '▼' }}</span>
        </div>
        <div v-if="isNotesExpanded" class="collapsible-body field">
          <textarea v-model="item.ItemNotes" rows="5" placeholder="Item notes are not displayed on the timeline or in the data panel." />
        </div>
      </div>

      <!-- Place (BL-16): where this happened, and the way down to it from the world map -->
      <ItemPlaceSection
        ref="placeRef"
        v-model:location-id="item.LocationId"
        v-model:expanded="isPlaceExpanded"
        :maps="maps"
        :timeline-id="item.TimelineId"
        :mentioned="mentionedPlaces"
        @error="saveError = $event"
      />

      <ItemCharactersSection
        ref="charsRef"
        v-model:appearances="characterAppearances"
        v-model:characters="allCharacters"
        v-model:dismissed="dismissedChars"
        v-model:expanded="isCharExpanded"
        :item-id="item.Id"
        :timeline-id="item.TimelineId"
        :mentioned-only="defaultMentionedOnly"
        @error="saveError = $event"
      />

      <ItemReferencesSection
        ref="refsRef"
        v-model:story-refs="storyRefs"
        v-model:chapter-refs="chapterRefs"
        v-model:stories="allStories"
        v-model:expanded="isStoryExpanded"
        @error="saveError = $event"
      />

    </div>

    </div> <!-- /edit-item-content -->

    <Teleport to="body">
      <Transition :css="false"
        @before-enter="onLbBeforeEnter" @enter="onLbEnter"
        @before-leave="onLbBeforeLeave" @leave="onLbLeave"
      >
        <LightboxOverlay
          v-if="lightboxSrc"
          :src="lightboxSrc"
          :has-prev="lightboxIndex > 0"
          :has-next="lightboxIndex < lightboxCollection.length - 1"
          @close="closeLightbox()"
          @prev="lightboxPrev()"
          @next="lightboxNext()"
        />
      </Transition>
    </Teleport>
  </div>

  <div v-else class="loading-screen">Loading…</div>
  <ConfirmModal
    v-if="showDiscard"
    :title="discardTitle" :message="discardMessage"
    :confirm-label="discardConfirm" cancel-label="Keep editing" danger
    @confirm="discard" @cancel="keepEditing"
  />
  <HelpModal v-if="showHelp" @close="showHelp = false" />
  <ShortcutsModal v-if="showShortcuts" context="edit" @close="showShortcuts = false" />
  <NotificationContainer />
  <HoverTip />
</template>

<style scoped lang="scss">
@use '@/styles/editItem';

.edit-item-root {
  display: flex;
  flex-direction: column;
  font-family: Arial, sans-serif;
  font-size: 14px;
  color: var(--app-text, #e2e8f0);
  background: var(--app-bg, #0f172a);
  height: 100vh;
  overflow: hidden;
}

// Padding lives here (not on the root) so the title bar stays flush with the
// window edges. This wrapper is also the scroll container.
.edit-item-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
}

.loading-screen {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  font-size: 1.2rem;
  color: var(--app-text-dim, #64748b);
}

// ---- Header ----
.header-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.type-pill {
  display: inline-block;
  padding: 3px 10px;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 700;
  color: #ffffff;
  background: #db0000;
  border: 1px solid #460000;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  user-select: none;
}

.item-id-label {
  font-size: 0.75rem;
  color: var(--app-text-dim, #64748b);
  font-family: monospace;
  min-width: 64px;
  text-align: right;
}

.header-actions {
  display: flex;
  gap: 8px;

  .btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px 16px;
    line-height: 1.2;
  }
}

.btn-hint {
  font-size: 0.62rem;
  font-weight: 400;
  opacity: 0.7;
}


.save-error {
  margin: 0;
  color: #f87171;
  font-size: 0.85rem;
}

// ---- Body grid ----
.body-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

@media (max-width: 700px) {
  .body-grid { grid-template-columns: 1fr; }
}

.date-row { margin-top: 16px; }

.color-field { flex-shrink: 0; }

.color-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.color-tool {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--app-border, #334155);
  background: var(--app-bg, #0f172a);
  color: var(--app-text-muted, #94a3b8);
  font-size: 1.1rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
  &:hover, &.open { border-color: var(--app-accent, #4a90d9); color: var(--app-text, #e2e8f0); }
  &.open { background: var(--app-accent, #4a90d9); color: #fff; }
}

.color-palette-wrap { position: relative; }

.color-palette {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 20;
  display: grid;
  grid-template-columns: repeat(6, 22px);
  gap: 6px;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--app-border, #334155);
  background: var(--app-surface-raised, #1e293b);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  transform-origin: top right;
  animation: palette-pop 0.12s ease-out;
}

@keyframes palette-pop {
  from { opacity: 0; transform: scale(0.9); }
  to   { opacity: 1; transform: scale(1); }
}

.color-swatch {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
  transition: transform 0.1s, border-color 0.1s;
  &:hover { transform: scale(1.15); }
  &.active { border-color: #fff; }
}

.checkbox-field {
  label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.85rem;
    text-transform: none;
    letter-spacing: 0;
    font-weight: normal;
    cursor: pointer;
  }
}

// ---- Side toggle (same look as RelativeRuleEditor's segmented buttons) ----
.seg-btns {
  display: flex;
  border: 1px solid var(--app-border, #2d3a56);
  border-radius: 4px;
  overflow: hidden;
}

.seg-btn {
  padding: 5px 10px;
  font-size: 0.78rem;
  font-weight: 500;
  background: var(--app-surface, #0c1524);
  color: var(--app-text-muted, #94a3b8);
  border: none;
  border-right: 1px solid var(--app-border, #2d3a56);
  cursor: pointer;
  user-select: none;

  &:last-child { border-right: none; }
  &:hover:not(.active) { background: var(--app-surface-high, #1e2b44); color: var(--app-text, #e2e8f0); }
  &.active { background: #2c5f8a; color: #e8f0ff; font-weight: 600; }
}

// ---- Footer ----
.footer-sections {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

// ---- Image grid ----
.image-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 8px;
}

.image-thumb {
  width: 110px;
  border: 1px solid var(--app-border, #334155);
  border-radius: 5px;
  overflow: hidden;
  background: var(--app-surface-raised, #1e293b);

  img {
    width: 100%;
    height: 84px;
    object-fit: cover;
    display: block;
    background: color-mix(in srgb, var(--app-border, #334155) 60%, var(--app-surface-raised, #1e293b));
    cursor: zoom-in;
  }
}

.image-thumb-footer {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 3px 5px;
}

.image-label {
  flex: 1;
  font-size: 10px;
  color: var(--app-text-muted, #94a3b8);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.btn-icon--danger:hover {
  color: #f87171;
}

.mt-6 { margin-top: 6px; }

</style>
