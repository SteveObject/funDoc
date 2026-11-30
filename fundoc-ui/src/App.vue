<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { parse } from 'yaml'
import EnvironmentDialog from './EnvironmentDialog.vue'
import MenuTree from './MenuTree.vue'
import ModelDetail from './ModelDetail.vue'
import OperationDetail from './OperationDetail.vue'
import { asObject, asText, findBreadcrumb, readOpenApi, searchFolders, searchModelTree } from './openapi'
import type { ApiDocument } from './openapi'
import { environmentStorageKey, readEnvironmentSettings } from './environments'
import type { EnvironmentSettings } from './environments'

interface Source {
  name: string
  url: string
}

type Section = 'interfaces' | 'models'

const sources = ref<Source[]>([])
const sourceIndex = ref(0)
const activeSourceIndex = ref<number>()
const activeSpecUrl = ref('')
const debugEnabled = ref(false)
const api = ref<ApiDocument>()
const section = ref<Section>('interfaces')
const selectedId = ref('')
const selectedModelName = ref('')
const interfaceSearch = ref('')
const modelSearch = ref('')
const loading = ref(true)
const error = ref('')
const applicationUrl = new URL('../', window.location.href).href
const settingsKey = environmentStorageKey(applicationUrl)
const environmentSettings = ref(readEnvironmentSettings(null))
const environmentOpen = ref(false)
const environmentError = ref('')
let activeRequest: AbortController | undefined

const search = computed({
  get: () => section.value === 'interfaces' ? interfaceSearch.value : modelSearch.value,
  set: (value: string) => {
    if (section.value === 'interfaces') interfaceSearch.value = value
    else modelSearch.value = value
  },
})
const interfaceQuery = computed(() => interfaceSearch.value.trim().toLocaleLowerCase())
const modelQuery = computed(() => modelSearch.value.trim().toLocaleLowerCase())
const folders = computed(() => searchFolders(api.value?.folders ?? [], interfaceQuery.value))
const operation = computed(() => api.value?.operations.find((item) => item.id === selectedId.value))
const breadcrumb = computed(() => findBreadcrumb(api.value?.folders ?? [], selectedId.value))
const models = computed(() => api.value?.models ?? [])
const model = computed(() => models.value.find((item) => item.name === selectedModelName.value))
const visibleModelTree = computed(() => api.value && searchModelTree(api.value.modelTree, modelQuery.value))

function modelLink(name: string) {
  return `#model/${encodeURIComponent(name)}`
}

function showSection(next: Section) {
  if (section.value === next) return
  if (next === 'models') {
    window.location.hash = selectedModelName.value ? modelLink(selectedModelName.value) : '#models'
  } else {
    window.location.hash = selectedId.value ? encodeURIComponent(selectedId.value) : 'interfaces'
  }
}

function selectFromHash() {
  let id = ''
  try {
    id = decodeURIComponent(window.location.hash.slice(1))
  } catch {
    // A malformed deep link falls back to the first operation.
  }
  const operations = api.value?.operations ?? []
  const modelName = id.startsWith('model/') ? id.slice('model/'.length) : undefined
  section.value = id === 'models' || modelName !== undefined || (!id && !operations.length && models.value.length > 0)
    ? 'models'
    : 'interfaces'
  selectedId.value = operations.find((item) => item.id === id)?.id
    ?? operations.find((item) => item.id === selectedId.value)?.id ?? operations[0]?.id ?? ''
  selectedModelName.value = models.value.find((item) => item.name === modelName)?.name
    ?? model.value?.name ?? models.value[0]?.name ?? ''
}

function specUrl(path: string): URL {
  const relativePath = path.startsWith('/') && !path.startsWith('//') ? `.${path}` : path
  const url = new URL(relativePath, applicationUrl)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('文档地址必须使用 HTTP 或 HTTPS。')
  }
  return url
}

async function loadSource(index: number) {
  const source = sources.value[index]
  if (!source) return

  activeRequest?.abort()
  const request = new AbortController()
  activeRequest = request
  loading.value = true
  error.value = ''

  try {
    const requestedUrl = specUrl(source.url)
    const response = await fetch(requestedUrl, { signal: request.signal })
    if (!response.ok) throw new Error(`读取规范失败（HTTP ${response.status}）。`)
    const text = await response.text()
    const nextApi = readOpenApi(parse(text))
    if (request.signal.aborted) return
    activeSpecUrl.value = response.url || requestedUrl.href
    api.value = nextApi
    activeSourceIndex.value = index
    selectFromHash()
  } catch (reason) {
    if (request.signal.aborted) return
    sourceIndex.value = activeSourceIndex.value ?? index
    error.value = reason instanceof Error ? reason.message : '读取接口规范失败。'
  } finally {
    if (activeRequest === request) loading.value = false
  }
}

async function initialize() {
  error.value = ''
  loading.value = true
  try {
    const response = await fetch('./config')
    if (!response.ok) throw new Error(`工作台配置加载失败（HTTP ${response.status}）。`)
    const config = asObject(await response.json())
    debugEnabled.value = config?.debugEnabled === true
    if (Array.isArray(config?.sources)) {
      sources.value = config.sources.flatMap((entry) => {
        const source = asObject(entry)
        const url = asText(source?.url)
        return url ? [{ name: asText(source?.name) || url, url }] : []
      })
    }
    if (!sources.value.length) throw new Error('工作台没有可用的文档源。')
    await loadSource(sourceIndex.value)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '工作台配置加载失败。'
    loading.value = false
  }
}

function refresh() {
  if (sources.value.length) void loadSource(sourceIndex.value)
  else void initialize()
}

function writeEnvironmentSettings(settings: EnvironmentSettings): boolean {
  try {
    window.localStorage.setItem(settingsKey, JSON.stringify(settings))
    environmentSettings.value = settings
    environmentError.value = ''
    return true
  } catch {
    environmentError.value = '无法保存到当前浏览器。请检查浏览器的站点存储设置。'
    return false
  }
}

function selectEnvironment(event: Event) {
  const select = event.target as HTMLSelectElement
  if (!writeEnvironmentSettings({ ...environmentSettings.value, activeId: select.value })) {
    select.value = environmentSettings.value.activeId
  }
}

function saveEnvironments(settings: EnvironmentSettings) {
  if (writeEnvironmentSettings(settings)) environmentOpen.value = false
}

function syncEnvironmentSettings(event: StorageEvent) {
  if (event.key === settingsKey || event.key === null) {
    environmentSettings.value = readEnvironmentSettings(event.newValue)
  }
}

onMounted(() => {
  try {
    environmentSettings.value = readEnvironmentSettings(window.localStorage.getItem(settingsKey))
  } catch {
    environmentError.value = '无法读取当前浏览器的环境配置。'
  }
  window.addEventListener('storage', syncEnvironmentSettings)
  window.addEventListener('hashchange', selectFromHash)
  void initialize()
})

onUnmounted(() => {
  window.removeEventListener('storage', syncEnvironmentSettings)
  window.removeEventListener('hashchange', selectFromHash)
  activeRequest?.abort()
})
</script>

<template>
  <header class="topbar">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true">F</span>
      <span class="brand-name">FunDoc</span>
      <span class="brand-divider" aria-hidden="true"></span>
      <span class="product-area">API 文档</span>
    </div>
    <div class="toolbar">
      <label v-if="sources.length" class="source-control">
        <span>文档源</span>
        <select v-model="sourceIndex" @change="loadSource(sourceIndex)">
          <option v-for="(source, index) in sources" :key="source.url" :value="index">{{ source.name }}</option>
        </select>
      </label>
      <div v-if="debugEnabled" class="environment-controls">
        <label class="source-control">
          <span>环境</span>
          <select aria-label="当前环境" :value="environmentSettings.activeId" @change="selectEnvironment">
            <option value="">默认环境</option>
            <option v-for="environment in environmentSettings.environments" :key="environment.id" :value="environment.id">
              {{ environment.name }}
            </option>
          </select>
        </label>
        <button type="button" class="refresh-button" @click="environmentOpen = true">环境配置</button>
      </div>
      <button type="button" class="refresh-button" :disabled="loading" @click="refresh">
        <span aria-hidden="true">↻</span> 刷新
      </button>
    </div>
  </header>
  <EnvironmentDialog v-if="environmentOpen" :settings="environmentSettings" :application-url="applicationUrl"
    :storage-error="environmentError" @save="saveEnvironments" @close="environmentOpen = false" />

  <div class="workspace" :aria-busy="loading">
    <aside class="sidebar" aria-label="文档目录">
      <div class="sidebar-switch" role="group" aria-label="目录类型">
        <button type="button" :aria-pressed="section === 'interfaces'" @click="showSection('interfaces')">接口</button>
        <button type="button" :aria-pressed="section === 'models'" @click="showSection('models')">数据模型</button>
      </div>
      <div class="sidebar-header">
        <h2>{{ section === 'interfaces' ? '接口目录' : '模型列表' }}</h2>
        <span v-if="api" class="sidebar-count">
          {{ section === 'interfaces' ? `${api.operations.length} 个接口` : `${models.length} 个模型` }}
        </span>
      </div>
      <label class="search">
        <span class="search-icon" aria-hidden="true"></span>
        <input v-model="search" type="search"
          :aria-label="section === 'interfaces' ? '搜索接口' : '搜索数据模型'"
          :placeholder="section === 'interfaces' ? '搜索接口或路径' : '搜索模型名称'">
      </label>
      <nav v-show="section === 'interfaces'" class="sidebar-menu" aria-label="接口导航">
        <MenuTree v-if="folders.length" :key="interfaceQuery" :folders="folders" :item-key="(item) => item.id" v-slot="{ item }">
          <a :href="`#${encodeURIComponent(item.id)}`" class="operation-row endpoint-row"
            :class="{ active: selectedId === item.id }" :aria-current="selectedId === item.id ? 'page' : undefined"
            :title="item.id">
            <svg class="tree-icon operation-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Z" />
              <path d="M13 3v7h7M8 14h8m-8 3h5" />
            </svg>
            <span class="method" :data-method="item.method">{{ item.method }}</span>
            <span class="operation-label">{{ item.summary }}</span>
          </a>
        </MenuTree>
        <p v-else-if="api" class="sidebar-empty">{{ interfaceQuery ? '未找到匹配的接口' : '当前文档没有接口' }}</p>
      </nav>
      <nav v-show="section === 'models'" class="sidebar-menu" aria-label="数据模型导航">
        <MenuTree v-if="visibleModelTree && (visibleModelTree.children.length || visibleModelTree.items.length)"
          :key="modelQuery" :folders="visibleModelTree.children" :items="visibleModelTree.items"
          :item-key="(item) => item.name" v-slot="{ item }">
          <a class="operation-row model-row" :class="{ active: selectedModelName === item.name }"
            :aria-current="selectedModelName === item.name ? 'page' : undefined" :href="modelLink(item.name)">
            <span class="model-icon" aria-hidden="true">{ }</span>
            <span class="operation-label">{{ item.name }}</span>
          </a>
        </MenuTree>
        <p v-else-if="api" class="sidebar-empty">{{ modelQuery ? '未找到匹配的数据模型' : '当前文档没有数据模型' }}</p>
      </nav>
    </aside>

    <main class="main-area">
      <div v-if="api" class="document-header">
        <div class="document-name">
          <span>{{ api.title }}</span>
          <span v-if="api.version" class="api-version">v{{ api.version }}</span>
        </div>
        <span class="spec-version">OpenAPI {{ api.specificationVersion }}</span>
      </div>
      <div class="document-content" :class="{ 'operation-workspace': debugEnabled && section === 'interfaces' }">
        <p v-if="loading && !api" class="notice" role="status">正在加载接口文档…</p>
        <p v-if="error" class="notice error" role="alert">{{ error }}</p>
        <p v-if="environmentError && !environmentOpen" class="notice error" role="alert">{{ environmentError }}</p>
        <details v-if="api?.warnings.length" class="notice warning">
          <summary>{{ api.warnings.length }} 条目录提示</summary>
          <ul><li v-for="(warning, index) in api.warnings" :key="index">{{ warning }}</li></ul>
        </details>
        <template v-if="api">
          <template v-if="section === 'interfaces'">
            <OperationDetail v-if="operation" :key="`${activeSourceIndex}:${operation.id}:${activeSpecUrl}`"
              :operation="operation" :root="api.root" :breadcrumb="breadcrumb" :debug-enabled="debugEnabled"
              :spec-url="activeSpecUrl" :application-url="applicationUrl" :environment-settings="environmentSettings" />
            <p v-else class="muted">当前 OpenAPI 文档未声明接口。</p>
          </template>
          <template v-else>
            <ModelDetail v-if="model" :model="model" :root="api.root" />
            <p v-else class="muted">当前 OpenAPI 文档未声明数据模型。</p>
          </template>
        </template>
      </div>
    </main>
  </div>
</template>
