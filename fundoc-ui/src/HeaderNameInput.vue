<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'

defineProps<{ label: string }>()
const name = defineModel<string>({ required: true })

const headerNames = [
  'Accept',
  'Accept-Language',
  'Authorization',
  'Cache-Control',
  'Content-Type',
  'If-Match',
  'If-Modified-Since',
  'If-None-Match',
  'If-Unmodified-Since',
  'Pragma',
  'Range',
  'X-API-Key',
  'X-Request-ID',
  'X-Trace-ID',
]
const listId = `debug-header-options-${useId()}`
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const opened = ref(false)
const filter = ref('')
const activeIndex = ref(-1)
const options = computed(() => headerNames.filter((header) => header.toLowerCase().includes(filter.value)))
const expanded = computed(() => opened.value && options.value.length > 0)

function showOptions(query = '') {
  filter.value = query.trim().toLowerCase()
  activeIndex.value = -1
  opened.value = true
}

function toggleOptions() {
  if (expanded.value) {
    opened.value = false
  } else {
    input.value?.focus()
    showOptions()
  }
}

function select(header: string) {
  name.value = header
  opened.value = false
}

async function moveSelection(step: number) {
  if (!expanded.value) showOptions()
  const count = options.value.length
  const index = activeIndex.value
  activeIndex.value = index === -1 ? (step > 0 ? 0 : count - 1) : (index + step + count) % count
  await nextTick()
  list.value?.children.item(activeIndex.value)?.scrollIntoView({ block: 'nearest' })
}

function selectActive(event: KeyboardEvent) {
  if (event.isComposing || !expanded.value) return
  const header = options.value[activeIndex.value]
  if (header) {
    event.preventDefault()
    select(header)
  } else {
    opened.value = false
  }
}
</script>

<template>
  <div class="debug-header-name">
    <input ref="input" v-model="name" :aria-label="label" placeholder="名称" autocomplete="off" spellcheck="false"
      role="combobox" aria-autocomplete="list" :aria-expanded="expanded" :aria-controls="expanded ? listId : undefined"
      :aria-activedescendant="expanded && activeIndex !== -1 ? `${listId}-${activeIndex}` : undefined"
      @focus="showOptions()" @blur="opened = false" @input="showOptions(($event.target as HTMLInputElement).value)"
      @keydown.down.prevent="moveSelection(1)" @keydown.up.prevent="moveSelection(-1)"
      @keydown.enter="selectActive" @keydown.esc="opened = false">
    <button type="button" class="debug-header-trigger" aria-label="常用请求头" tabindex="-1"
      :aria-expanded="expanded" :aria-controls="expanded ? listId : undefined"
      @mousedown.prevent @click="toggleOptions"></button>
    <ul v-if="expanded" :id="listId" ref="list" class="debug-header-options" role="listbox" aria-label="常用请求头">
      <li v-for="(option, index) in options" :id="`${listId}-${index}`" :key="option" role="option"
        :aria-selected="index === activeIndex" @mousedown.prevent @click="select(option)">{{ option }}</li>
    </ul>
  </div>
</template>
