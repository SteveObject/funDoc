<script setup lang="ts" generic="T">
import type { Folder } from './openapi'

defineProps<{ folders: Folder<T>[]; items?: T[]; itemKey: (item: T) => string }>()
defineSlots<{ default(props: { item: T }): unknown }>()
</script>

<template>
  <ul class="menu-tree">
    <li v-for="folder in folders" :key="folder.key">
      <details open class="tree-folder">
        <summary class="folder-row">
          <span class="tree-chevron" aria-hidden="true"></span>
          <svg class="tree-icon folder-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path class="folder-closed" d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
            <g class="folder-open">
              <path d="M3 17V7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v2H7Z" />
              <path d="M3.3 17.5 6 11.6a2 2 0 0 1 1.8-1.1H21a1 1 0 0 1 .9 1.4l-3 6a2 2 0 0 1-1.8 1.1H4.4a1.2 1.2 0 0 1-1.1-1.5Z" />
            </g>
          </svg>
          <span>{{ folder.label }}</span>
        </summary>
        <div class="folder-children">
          <MenuTree :folders="folder.children" :items="folder.items" :item-key="itemKey" v-slot="{ item }">
            <slot :item="item" />
          </MenuTree>
        </div>
      </details>
    </li>
    <li v-for="item in items" :key="itemKey(item)">
      <slot :item="item" />
    </li>
  </ul>
</template>
