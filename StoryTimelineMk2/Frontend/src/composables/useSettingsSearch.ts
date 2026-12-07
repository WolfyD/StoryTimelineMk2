import { ref, computed, watch, type Ref } from 'vue'

/**
 * The settings dialog's search: while there is a query every tab shows, and each section title and label
 * holding it (hints included) is marked, the first scrolled to. It reads the rendered DOM under `body`,
 * so it finds whatever the tabs hold without a list of its own; the price is the class names
 * `.section-title` and `.s-label`, which every tab and row has to keep.
 */
export function useSettingsSearch(body: Ref<HTMLElement | null>) {
    const searchQuery = ref('')
    const showAll = computed(() => searchQuery.value.trim() !== '')

    watch(searchQuery, (q) => {
        const el = body.value
        if (!el) return
        el.querySelectorAll('.search-hl').forEach(m => m.classList.remove('search-hl'))
        const lower = q.trim().toLowerCase()
        if (!lower) return
        // Titles ahead of labels, so a section is scrolled to before a row inside it.
        const matches = [...el.querySelectorAll<HTMLElement>('.section-title'), ...el.querySelectorAll<HTMLElement>('.s-label')]
            .filter(m => m.textContent?.toLowerCase().includes(lower))
        matches.forEach(m => m.classList.add('search-hl'))
        matches[0]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })

    return { searchQuery, showAll }
}
