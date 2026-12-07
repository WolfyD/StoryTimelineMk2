import { reactive, ref, computed, onMounted, watch } from 'vue'
import type { TimelineSettings, LayoutSettings } from '@/types/models'
import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import { initLayout, expandShortHex } from '@/utils/layoutDefaults'
import { DEFAULT_SWATCHES, ALL_LODS_MASK, loadSwatches, saveSwatches, loadDefaultLodMask, saveDefaultLodMask, lodMaskSummary, loadDefaultMentionedOnly, saveDefaultMentionedOnly } from '@/utils/timelinePrefs'

const message = (e: unknown) => e instanceof Error ? e.message : String(e)

/**
 * The timeline settings dialog's draft: the timeline's own settings, its layout preset's fields, and the
 * three per-timeline preferences. Every control edits this and only `save` writes it (BL-86), so
 * `isDirty` is what stands between a close and a panel's worth of lost changes.
 *
 * The props are read once: the dialog is opened afresh each time.
 */
export function useSettingsDraft(props: { settings?: TimelineSettings; layoutSettings?: LayoutSettings }) {
    const store = useTimelineStore()

    const local = reactive({
        PixelsPerSubtick: props.settings?.PixelsPerSubtick ?? 20,
        ShowGuides: props.settings?.ShowGuides ?? true,
        DisplayRadius: props.settings?.DisplayRadius ?? 10,
        IsFullscreen: props.settings?.IsFullscreen ?? false,
        UseCustomScaling: props.settings?.UseCustomScaling ?? false,
        CustomScale: props.settings?.CustomScale ?? 1.0,
        PanSpeedMultiplier: props.settings?.PanSpeedMultiplier ?? 5.0,
        PanDeadzone: props.settings?.PanDeadzone ?? 100,
        KeyboardPanSpeed: props.settings?.KeyboardPanSpeed ?? 400,
        DefaultItemColor: props.settings?.DefaultItemColor ?? '#000000',
        HeaderMode: props.settings?.HeaderMode ?? 0,
        selectedLayoutId: props.layoutSettings?.Id ?? 'ls_default',
    })
    const localLayout = reactive<LayoutSettings>(expandShortHex(initLayout(props.layoutSettings)))
    /** What the preset dropdown shows until the list arrives. */
    const presetName = props.layoutSettings?.Name ?? 'Loading…'

    const layoutPresets = ref<{ Id: string; Name: string; IsBuiltin?: boolean }[]>([])
    const systemFonts = ref<string[]>([])
    const isSaving = ref(false)
    const saveError = ref('')
    const showNewPreset = ref(false)
    const newPresetName = ref('')
    const isResetting = ref(false)

    const swatches = ref<string[]>([...DEFAULT_SWATCHES])   // quick-pick colors of the edit item window
    const defaultLodMask = ref(ALL_LODS_MASK)                // LOD visibility new items start with
    const defaultMentionedOnly = ref(false)                  // BL-16: present or mentioned for a newly attached character
    const lodSummary = computed(() => lodMaskSummary(defaultLodMask.value, store.lodProfile))

    /**
     * Take a whole preset. Switching the dropdown, creating a preset and resetting a built-in all replace
     * every field at once. The colour rows read their swatch and opacity off the field itself, so they
     * follow without being told.
     */
    function adoptLayout(ls: LayoutSettings) {
        Object.assign(localLayout, expandShortHex({ ...ls }))
    }

    // Which presets ship with the app is the backend's to say (BuiltinLayoutPresets); it marks them in the list.
    const isBuiltinPreset = computed(() =>
        layoutPresets.value.some(p => p.Id === local.selectedLayoutId && p.IsBuiltin)
    )

    async function resetPreset() {
        if (!isBuiltinPreset.value) return
        isResetting.value = true
        try {
            const result = await BackendAPI.ResetLayoutPreset(local.selectedLayoutId)
            if (result?.layoutSettings) adoptLayout(result.layoutSettings)
        } catch (e) {
            void logError('TimelineSettingsModal: resetPreset failed', e)
            store.loadNotice = { title: 'Reset failed', message: message(e) }
        } finally {
            isResetting.value = false
        }
    }

    async function createPreset() {
        const name = newPresetName.value.trim()
        if (!name) return
        saveError.value = ''
        try {
            const result = await BackendAPI.CreateLayoutPreset(name, local.selectedLayoutId)
            if (result?.status !== 'ok' || !result.preset) { saveError.value = 'Could not create the preset.'; return }
            layoutPresets.value.push(result.preset)
            local.selectedLayoutId = result.preset.Id
            if (result.layoutSettings) adoptLayout(result.layoutSettings)
            showNewPreset.value = false
            newPresetName.value = ''
        } catch (e) {
            void logError('TimelineSettingsModal: createPreset failed', e)
            saveError.value = `Could not create the preset: ${message(e)}`
        }
    }

    let revertingPreset = false
    watch(() => local.selectedLayoutId, async (newId, oldId) => {
        if (revertingPreset) { revertingPreset = false; return }
        try {
            const ls = await BackendAPI.GetLayoutSettingsById(newId)
            // Arrowing down the list: a preset passed on the way must not land over the one picked.
            if (ls && newId === local.selectedLayoutId) adoptLayout(ls)
        } catch (e) {
            void logError('TimelineSettingsModal: loading a preset failed', e)
            saveError.value = `Could not load that preset: ${message(e)}`
            // The fields are still the old preset's: left on the new one, Save would write them over it.
            if (newId === local.selectedLayoutId) { revertingPreset = true; local.selectedLayoutId = oldId }
        }
    })

    let cleanSnapshot = ''
    const snapshot = () => JSON.stringify([local, localLayout, swatches.value, defaultLodMask.value, defaultMentionedOnly.value])
    const isDirty = () => snapshot() !== cleanSnapshot

    onMounted(async () => {
        const id = store.currentProject!.Id
        // These catch their own failures. They used to share one Promise.all with the two lists below,
        // so a failed font list left the defaults in place and Save wrote them over the real values.
        const prefs = Promise.all([loadSwatches(id), loadDefaultLodMask(id), loadDefaultMentionedOnly(id)])
        try {
            const [presets, fonts] = await Promise.all([BackendAPI.GetLayoutSettingsList(), BackendAPI.GetSystemFonts()])
            if (presets) layoutPresets.value = presets
            if (fonts) systemFonts.value = fonts
        } catch (e) {
            void logError('TimelineSettingsModal: loading failed', e)
            saveError.value = `Could not load the preset list or the fonts: ${message(e)}`
        }
        ;[swatches.value, defaultLodMask.value, defaultMentionedOnly.value] = await prefs
        // After the loaded values land, or the dialog is dirty the moment it opens.
        cleanSnapshot = snapshot()
    })

    /** Writes everything; true once every store took it, when the dialog may close. */
    async function save(): Promise<boolean> {
        isSaving.value = true
        saveError.value = ''
        localLayout.Id = local.selectedLayoutId
        const id = store.currentProject!.Id

        // A failed write rejects (the bridge turns an error reply into one), and without this the button
        // stayed on "Saving…" for good.
        try {
            const [settingsResult, lsResult, swResult, maskResult, mentionedResult] = await Promise.all([
                BackendAPI.SaveSettings({
                    timelineId: id,
                    pixelsPerSubtick: local.PixelsPerSubtick,
                    showGuides: local.ShowGuides,
                    displayRadius: local.DisplayRadius,
                    isFullscreen: local.IsFullscreen,
                    useCustomScaling: local.UseCustomScaling,
                    customScale: local.CustomScale,
                    layoutPresetId: local.selectedLayoutId,
                    panSpeedMultiplier: local.PanSpeedMultiplier,
                    panDeadzone: local.PanDeadzone,
                    keyboardPanSpeed: local.KeyboardPanSpeed,
                    defaultItemColor: local.DefaultItemColor,
                    headerMode: local.HeaderMode,
                }),
                BackendAPI.SaveLayoutSettings(localLayout),
                saveSwatches(id, swatches.value),
                saveDefaultLodMask(id, defaultLodMask.value),
                saveDefaultMentionedOnly(id, defaultMentionedOnly.value),
            ])

            if (settingsResult?.status === 'ok' && lsResult?.status === 'ok' && swResult?.status === 'ok' && maskResult?.status === 'ok' && mentionedResult?.status === 'ok') {
                if (store.settings) {
                    // ponytail: every field of `local` but the preset id, which lives on the layout.
                    const { selectedLayoutId: _, ...fields } = local
                    Object.assign(store.settings, fields)
                }
                if (lsResult.layoutSettings) store.setLayoutSettings(lsResult.layoutSettings)
                return true
            }
            void logError('TimelineSettingsModal: save failed', new Error(
                `replies: settings ${settingsResult?.status}, layout ${lsResult?.status}, swatches ${swResult?.status}, ` +
                `LOD mask ${maskResult?.status}, mentioned-only ${mentionedResult?.status}`))
            saveError.value = 'Save failed. Please try again.'
        } catch (e) {
            void logError('TimelineSettingsModal: save failed', e)
            saveError.value = `Save failed: ${message(e)}`
        } finally {
            isSaving.value = false
        }
        return false
    }

    return {
        local, localLayout, presetName, layoutPresets, systemFonts, isSaving, saveError,
        showNewPreset, newPresetName, isResetting, isBuiltinPreset, resetPreset, createPreset,
        swatches, defaultLodMask, defaultMentionedOnly, lodSummary, isDirty, save,
    }
}

export type SettingsDraft = ReturnType<typeof useSettingsDraft>
