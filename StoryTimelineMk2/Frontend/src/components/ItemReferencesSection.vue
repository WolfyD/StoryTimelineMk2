<script setup lang="ts">
// The item editor's stories, books and chapters: what the item is linked to, and BL-88's making a
// story, book or chapter on the spot. The page owns the lists (it saves them, and keeps the story list
// fresh when the Archive changes it); this section edits them in place.
import { ref, computed, onBeforeUnmount } from 'vue'
import { BackendAPI, logError } from '@/bridge/api'
import type { Book, Chapter, ItemChapterRef, ItemStoryRef, Story } from '@/types/models'

const storyRefs   = defineModel<ItemStoryRef[]>('storyRefs', { required: true })
const chapterRefs = defineModel<ItemChapterRef[]>('chapterRefs', { required: true })
const stories     = defineModel<Story[]>('stories', { required: true })
const expanded    = defineModel<boolean>('expanded', { required: true })
const emit = defineEmits<{ error: [message: string] }>()

const showStoryPicker = ref(false)
const storyFilter     = ref('')
// BL-88: a story, book or chapter being made, so its button cannot be pressed twice.
const creating        = ref(false)

const bookSearch      = ref('')
const bookSuggestions = ref<Book[]>([])
const selectedBook    = ref<Book | null>(null)
const bookChapters    = ref<Chapter[]>([])
const chapterId       = ref('')
let bookDebounce: ReturnType<typeof setTimeout>

// ---- Stories ----
function toggleStory(story: Story) {
  const idx = storyRefs.value.findIndex(r => r.StoryId === story.Id)
  if (idx >= 0) storyRefs.value.splice(idx, 1)
  else storyRefs.value.push({ StoryId: story.Id, StoryTitle: story.Title })
}

const isLinked = (storyId: string) => storyRefs.value.some(r => r.StoryId === storyId)

const filteredStories = computed(() => {
  const needle = storyFilter.value.trim().toLowerCase()
  return needle ? stories.value.filter(s => s.Title.toLowerCase().includes(needle)) : stories.value
})
/** What the filter holds, if no story has that title yet — offered as a new one. */
const newStoryTitle = computed(() => {
  const title = storyFilter.value.trim()
  return title && !stories.value.some(s => s.Title.toLowerCase() === title.toLowerCase()) ? title : ''
})

/** BL-88: the story row only; its details are the Archive's. Linked to this item straight away. */
async function createStory() {
  if (!newStoryTitle.value || creating.value) return
  creating.value = true
  try {
    const result = await BackendAPI.SaveStory({ Id: '', Title: newStoryTitle.value, Description: null })
    if (result?.status !== 'ok') throw new Error('The story was not saved.')
    stories.value.push(result.story)
    toggleStory(result.story)
    storyFilter.value = ''
  } catch (err) {
    emit('error', `Could not create the story: ${err}`)
    void logError('EditItem: createStory error', err)
  } finally {
    creating.value = false
  }
}

// ---- Books and chapters ----
function onBookInput(e: Event) {
  bookSearch.value = (e.target as HTMLInputElement).value
  clearTimeout(bookDebounce)
  selectedBook.value = null
  bookChapters.value = []
  chapterId.value = ''
  if (bookSearch.value.length < 1) { bookSuggestions.value = []; return }
  bookDebounce = setTimeout(async () => {
    const query = bookSearch.value
    try {
      const results = (await BackendAPI.SearchBooks(query)) ?? []
      // A book picked while the search was out has closed the list; leave it closed.
      if (bookSearch.value === query && !selectedBook.value) bookSuggestions.value = results
    } catch (err) {
      emit('error', `Could not search the books: ${err}`)
      void logError('EditItem: SearchBooks error', err)
    }
  }, 250)
}

async function selectBook(book: Book) {
  clearTimeout(bookDebounce)
  selectedBook.value    = book
  bookSearch.value      = book.Title
  bookSuggestions.value = []
  chapterId.value       = ''
  try {
    bookChapters.value = (await BackendAPI.GetBookChapters(book.Id)) ?? []
  } catch (err) {
    emit('error', `Could not load the chapters: ${err}`)
    void logError('EditItem: GetBookChapters error', err)
  }
}

function addChapterRef() {
  if (!selectedBook.value || !chapterId.value) return
  if (chapterRefs.value.some(r => r.ChapterId === chapterId.value)) return
  const chapter = bookChapters.value.find(c => c.Id === chapterId.value)
  if (!chapter) return
  chapterRefs.value.push({
    ChapterId: chapter.Id,
    ChapterNumber: chapter.Number,
    ChapterTitle: chapter.Title,
    BookId: selectedBook.value.Id,
    BookTitle: selectedBook.value.Title,
  })
  chapterId.value = ''
}

/** What was typed, if the search found no book of that title — offered as a new one. */
const newBookTitle = computed(() => {
  const title = bookSearch.value.trim()
  return title && !selectedBook.value && !bookSuggestions.value.some(b => b.Title.toLowerCase() === title.toLowerCase()) ? title : ''
})
const nextChapterNumber = computed(() => Math.max(0, ...bookChapters.value.map(c => c.Number)) + 1)

/** BL-88: a book from the search box, then selected as if it had been found. */
async function createBook() {
  if (!newBookTitle.value || creating.value) return
  creating.value = true
  try {
    clearTimeout(bookDebounce)
    const result = await BackendAPI.SaveBook({ Id: '', Title: newBookTitle.value, Author: null })
    if (result?.status !== 'ok') throw new Error('The book was not saved.')
    await selectBook(result.book)
  } catch (err) {
    emit('error', `Could not create the book: ${err}`)
    void logError('EditItem: createBook error', err)
  } finally {
    creating.value = false
  }
}

/** BL-88: the next chapter of the selected book, untitled — the Archive names it — and picked. */
async function createChapter() {
  if (!selectedBook.value || creating.value) return
  creating.value = true
  try {
    const result = await BackendAPI.SaveChapter({ Id: '', BookId: selectedBook.value.Id, Number: nextChapterNumber.value, Title: null })
    if (result?.status !== 'ok') throw new Error('The chapter was not saved.')
    bookChapters.value.push(result.chapter)
    chapterId.value = result.chapter.Id
  } catch (err) {
    emit('error', `Could not create the chapter: ${err}`)
    void logError('EditItem: createChapter error', err)
  } finally {
    creating.value = false
  }
}

// A search still waiting would otherwise fire after the form has gone.
onBeforeUnmount(() => clearTimeout(bookDebounce))

/** Esc: closes the story list if it was open, and says whether it was. */
function closePicker() {
  const was = showStoryPicker.value
  showStoryPicker.value = false
  return was
}

defineExpose({ closePicker })
</script>

<template>
  <div class="section collapsible-section">
    <div class="collapsible-header" @click="expanded = !expanded">
      <h3 class="section-title">Stories &amp; Books</h3>
      <span class="collapse-toggle">{{ expanded ? '▲' : '▼' }}</span>
    </div>
    <div v-if="expanded" class="collapsible-body">

      <div class="subsection">
        <h4 class="subsection-title">Story references</h4>
        <div class="ref-chips">
          <span class="chip" v-for="(ref, i) in storyRefs" :key="ref.StoryId">
            {{ ref.StoryTitle }}
            <button class="chip-remove" @click="storyRefs.splice(i, 1)">×</button>
          </span>
        </div>
        <button class="btn btn-secondary btn-sm" @click="showStoryPicker = !showStoryPicker">
          {{ showStoryPicker ? 'Close' : '+ Link story' }}
        </button>
        <div class="story-picker" v-if="showStoryPicker">
          <input
            type="text"
            class="story-filter"
            v-model="storyFilter"
            placeholder="Filter, or type a new title…"
            @keydown.enter.prevent="createStory"
          />
          <label
            class="story-option"
            v-for="story in filteredStories"
            :key="story.Id"
          >
            <input
              type="checkbox"
              :checked="isLinked(story.Id)"
              @change="toggleStory(story)"
            />
            {{ story.Title }}
          </label>
          <button
            v-if="newStoryTitle"
            class="btn btn-secondary btn-sm picker-new"
            :disabled="creating"
            @click="createStory"
          >+ New story &ldquo;{{ newStoryTitle }}&rdquo;</button>
          <p v-else-if="!filteredStories.length" class="placeholder-note">No stories yet — type a title to add one.</p>
        </div>
      </div>

      <div class="subsection spaced-subsection">
        <h4 class="subsection-title">Book &amp; chapter references</h4>
        <div class="chapter-ref-list">
          <div class="chapter-ref" v-for="(ref, i) in chapterRefs" :key="ref.ChapterId">
            <span class="book-title">{{ ref.BookTitle }}</span>
            <span class="chapter-num">Ch. {{ ref.ChapterNumber }}<template v-if="ref.ChapterTitle"> — {{ ref.ChapterTitle }}</template></span>
            <button class="btn-icon" @click="chapterRefs.splice(i, 1)">×</button>
          </div>
        </div>

        <div class="book-search-row">
          <div class="field flex-1" style="position:relative">
            <label>Search book</label>
            <input
              type="text"
              :value="bookSearch"
              placeholder="Book title…"
              @input="onBookInput"
            />
            <div class="suggestions" v-if="bookSuggestions.length || newBookTitle">
              <div
                class="suggestion-item"
                v-for="b in bookSuggestions"
                :key="b.Id"
                @mousedown.prevent="selectBook(b)"
              >{{ b.Title }}</div>
              <div
                v-if="newBookTitle"
                class="suggestion-item suggestion-new"
                @mousedown.prevent="createBook"
              >+ New book &ldquo;{{ newBookTitle }}&rdquo;</div>
            </div>
          </div>
          <div class="field flex-1" v-if="selectedBook && bookChapters.length">
            <label>Chapter</label>
            <select v-model="chapterId">
              <option value="">Select chapter…</option>
              <option v-for="c in bookChapters" :key="c.Id" :value="c.Id">
                {{ c.Number }}<template v-if="c.Title"> — {{ c.Title }}</template>
              </option>
            </select>
          </div>
          <div class="field" v-if="chapterId">
            <label>&nbsp;</label>
            <button class="btn btn-secondary btn-sm" @click="addChapterRef">+ Add</button>
          </div>
          <div class="field" v-else-if="selectedBook">
            <label>&nbsp;</label>
            <button class="btn btn-secondary btn-sm" :disabled="creating" @click="createChapter">+ New chapter {{ nextChapterNumber }}</button>
          </div>
        </div>
      </div>

    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/editItem';

.story-picker {
  margin-top: 8px;
  border: 1px solid var(--app-border, #334155);
  border-radius: 5px;
  padding: 8px 10px;
  max-height: 180px;
  overflow-y: auto;
  background: var(--app-surface, #162032);
}

.story-filter {
  width: 100%;
  margin-bottom: 4px;
  padding: 5px 8px;
  border: 1px solid var(--app-border, #334155);
  border-radius: 4px;
  font-size: 0.85rem;
  background: var(--app-bg, #0f172a);
  color: var(--app-text, #e2e8f0);
  &:focus { outline: 2px solid var(--app-accent, #4a90d9); }
  &::placeholder { color: var(--app-text-dim, #64748b); }
}

.suggestion-new { color: var(--app-accent-hover, #818cf8); }

.story-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
  cursor: pointer;
  font-size: 0.9rem;
  color: var(--app-text, #e2e8f0);
}

.ref-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 8px;
}

.chapter-ref-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 10px;
}

.chapter-ref {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 8px;
  background: var(--app-surface, #162032);
  border: 1px solid var(--app-border, #334155);
  border-radius: 5px;
  font-size: 0.88rem;
  color: var(--app-text, #e2e8f0);
}

.book-title { font-weight: 600; }

.chapter-num { color: var(--app-text-muted, #94a3b8); flex: 1; }

.book-search-row {
  display: flex;
  gap: 10px;
  align-items: flex-end;
  flex-wrap: wrap;
}
</style>
