<script setup lang="ts">
/**
 * One of the calendar editor's sections: a header that folds it, an info button that opens its help,
 * and room on the right for the section's own switches and buttons. One help is open at a time across
 * the editor, so which one is the page's, by `v-model:open-help`.
 */
import { ref } from 'vue'

const props = defineProps<{
    /** The section's key for `openHelp`. */
    id: string
    title: string
    /** Its help text; no info button without one. */
    help?: string
    /** Shown beside the title while the section is folded. */
    count?: number
}>()
const openHelp = defineModel<string | null>('openHelp', { default: null })

const collapsed = ref(false)
const toggleHelp = () => { openHelp.value = openHelp.value === props.id ? null : props.id }
</script>

<template>
  <div class="section">
    <div class="section-header-row">
      <div class="section-title-group" @click="collapsed = !collapsed">
        <span class="collapse-chevron" :class="{ expanded: !collapsed }">›</span>
        <h3 class="section-title">{{ title }}</h3>
        <span v-if="collapsed && count !== undefined" class="section-count">{{ count }}</span>
      </div>
      <div class="header-right">
        <slot name="actions" />
        <button v-if="help" class="info-btn" :class="{ active: openHelp === id }" @click.stop="toggleHelp" data-tip="Help">i</button>
      </div>
    </div>
    <div v-show="!collapsed">
      <div v-if="help && openHelp === id" class="help-bubble">{{ help }}</div>
      <slot />
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/calendarEditor';

.section-title {
  margin: 0;
  font-size: 0.87rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: #7aa8e8;
  user-select: none;
}

// Entry count shown next to a collapsed section title
.section-count {
  font-size: 0.75rem;
  font-weight: 700;
  color: #7aa8e8;
  background: rgba(122, 168, 232, 0.15);
  border-radius: 10px;
  padding: 1px 8px;
  user-select: none;
}

.section-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 10px;
  margin-bottom: 12px;
  border-bottom: 1px solid #1a2744;
}

.section-title-group {
  display: flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  user-select: none;
  flex: 1;
  min-width: 0;
}

.collapse-chevron {
  display: inline-block;
  font-size: 1rem;
  color: var(--app-text-dim, #4a6080);
  line-height: 1;
  transition: transform 0.18s ease, color 0.15s;
  flex-shrink: 0;

  &.expanded { transform: rotate(90deg); }
}

.section-title-group:hover .collapse-chevron { color: #7aa8e8; }
</style>
