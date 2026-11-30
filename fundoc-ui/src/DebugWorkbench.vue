<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import DebugFields from './DebugFields.vue'
import {
  automaticContentType, canSendBody, createRequestDraft, environmentOperationUrl, formatResponseText, prepareRequest,
  previewRequestUrl, restoreRequest, snapshotRequest,
} from './debug-request'
import { exchangeStorageKey, isSuccessfulResponse, readEventStream, readResponseBody, readSavedExchange } from './debug-response'
import type { DebugResponse, SuccessfulExchange } from './debug-response'
import type { EnvironmentSettings } from './environments'
import type { JsonObject, Operation } from './openapi'

const props = defineProps<{
  operation: Operation
  root: JsonObject
  specUrl: string
  applicationUrl: string
  environmentSettings: EnvironmentSettings
}>()

type RequestTab = 'path' | 'query' | 'headers' | 'body'
type RequestState = 'idle' | 'sending' | 'streaming' | 'complete' | 'stopped' | 'error'
type ResponseTab = 'body' | 'headers'

const draft = reactive(createRequestDraft(props.root, props.operation, props.specUrl, props.applicationUrl))
const specAddress = draft.url
const defaultContentType = draft.contentType
const requestContext = computed(() => ({
  environment: props.environmentSettings.environments.find((item) => item.id === props.environmentSettings.activeId),
  globalQuery: props.environmentSettings.globalQuery,
  globalHeaders: props.environmentSettings.globalHeaders,
}))
const defaultAddress = computed(() => {
  try {
    const url = environmentOperationUrl(requestContext.value.environment, props.applicationUrl, props.operation.path)
    return { url: url ?? specAddress, error: '' }
  } catch (reason) {
    return { url: '', error: reason instanceof Error ? reason.message : '无法解析当前环境的前置 URL。' }
  }
})
watch(() => defaultAddress.value.url, (url) => { draft.url = url }, { immediate: true })
const automaticHeaders = computed(() => {
  const value = automaticContentType(draft, requestContext.value)
  return value === undefined ? [] : [{ name: 'Content-Type', value }]
})
const requestTabs = computed<{ id: RequestTab; name: string; count?: number }[]>(() => [
  { id: 'query', name: 'Query', count: draft.query.filter((field) => field.name.trim()).length },
  { id: 'path', name: 'Path', count: draft.path.length },
  { id: 'headers', name: 'Headers', count: automaticHeaders.value.length + draft.headers.filter((field) => field.name.trim()).length },
  { id: 'body', name: 'Body' },
])
const allowBody = canSendBody(draft.method)
const contentTypeLabels: Record<string, string> = {
  'application/json': 'JSON',
  'text/plain': 'Text',
  'application/x-www-form-urlencoded': 'x-www-form-urlencoded',
}
const contentTypes = computed(() => [...new Set([
  defaultContentType, ...draft.declaredContentTypes, ...Object.keys(contentTypeLabels), draft.contentType,
])])
const cacheKey = exchangeStorageKey(props.applicationUrl, props.specUrl, props.operation.id, props.environmentSettings.activeId)
const lastSuccess = ref<SuccessfulExchange>()
try {
  lastSuccess.value = readSavedExchange(window.localStorage.getItem(cacheKey))
} catch {
  // Debugging works without browser storage.
}
if (lastSuccess.value?.request) restoreRequest(draft, lastSuccess.value.request, defaultAddress.value.url)
const requestTab = ref<RequestTab>(allowBody && draft.body ? 'body' : 'query')
const responseTab = ref<ResponseTab>('body')
const state = ref<RequestState>('idle')
const error = ref('')
const response = ref<DebugResponse>()
const showLastSuccess = ref(false)
const elapsed = ref(0)
let activeRequest: AbortController | undefined
const pending = computed(() => state.value === 'sending' || state.value === 'streaming')
const showingCache = computed(() => !!lastSuccess.value && (state.value === 'idle' || showLastSuccess.value))
const displayedResponse = computed(() => showingCache.value ? lastSuccess.value?.response : response.value)
const displayedBody = computed(() => formatResponseText(displayedResponse.value?.body?.text ?? ''))
const canSwitchResponse = computed(() => !!lastSuccess.value && !pending.value && state.value !== 'idle'
  && (state.value !== 'complete' || !response.value || !isSuccessfulResponse(response.value.status)))
const statusLabel: Record<RequestState, string> = {
  idle: '', sending: '等待响应', streaming: '正在接收', complete: '已结束', stopped: '已停止', error: '请求失败',
}
const urlPreview = computed(() => {
  try {
    return previewRequestUrl(draft, props.applicationUrl, requestContext.value).href
  } catch {
    return ''
  }
})

function stop() {
  activeRequest?.abort()
}

function restoreLastSuccess() {
  const request = lastSuccess.value?.request
  if (!request || pending.value) return
  restoreRequest(draft, request, defaultAddress.value.url)
  error.value = ''
  if (canSwitchResponse.value) showLastSuccess.value = true
}

async function send() {
  if (pending.value) return
  error.value = ''
  let request: ReturnType<typeof prepareRequest>
  try {
    request = prepareRequest(draft, props.applicationUrl, requestContext.value)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '请求参数无效。'
    return
  }

  const submitted = snapshotRequest(draft, defaultAddress.value.url)
  const controller = new AbortController()
  activeRequest = controller
  state.value = 'sending'
  responseTab.value = 'body'
  showLastSuccess.value = false
  response.value = undefined
  elapsed.value = 0
  const started = performance.now()
  const sinceStart = () => Math.round(performance.now() - started)
  let timedOut = false
  const timeout = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, 30_000)

  try {
    const result = await fetch(request.url, { ...request.init, signal: controller.signal })
    const streaming = result.ok && result.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() === 'text/event-stream'
    const received = reactive<DebugResponse>({
      status: result.status,
      label: result.statusText,
      headers: [...result.headers.entries()],
      elapsed: sinceStart(),
      events: streaming ? [] : undefined,
    })
    response.value = received
    elapsed.value = sinceStart()
    const events = received.events
    if (events && result.body) {
      clearTimeout(timeout)
      state.value = 'streaming'
      let number = 0
      await readEventStream(result.body, (event) => {
        elapsed.value = sinceStart()
        if (events.length >= 100) events.shift()
        events.push({ ...event, number: ++number, elapsed: elapsed.value })
      })
    } else {
      received.body = await readResponseBody(result.body)
    }
    state.value = controller.signal.aborted ? 'stopped' : 'complete'
    if (state.value === 'complete' && result.ok) {
      received.elapsed = sinceStart()
      const exchange = { request: submitted, response: received }
      lastSuccess.value = exchange
      try {
        window.localStorage.setItem(cacheKey, JSON.stringify(exchange))
      } catch {
        // Keep the latest exchange available for this visit.
      }
    }
  } catch (reason) {
    if (controller.signal.aborted && !timedOut) {
      state.value = 'stopped'
    } else {
      state.value = 'error'
      error.value = timedOut
        ? '请求超时（30 秒）。'
        : reason instanceof TypeError ? '连接失败。请检查目标地址、网络和 CORS 设置。'
          : reason instanceof Error ? reason.message : '读取响应失败。'
    }
  } finally {
    elapsed.value = sinceStart()
    clearTimeout(timeout)
    activeRequest = undefined
  }
}

onBeforeUnmount(stop)
</script>

<template>
  <div class="debug-workbench">
    <form class="debug-address" @submit.prevent="send">
      <label for="debug-url" class="visually-hidden">请求地址</label>
      <span class="method" :data-method="draft.method">{{ draft.method }}</span>
      <input id="debug-url" v-model="draft.url" :disabled="pending" placeholder="请求地址" autocomplete="off" spellcheck="false">
      <button v-if="pending" type="button" class="debug-send stop" @click="stop">停止</button>
      <button v-else type="submit" class="debug-send">发送</button>
    </form>
    <p v-if="urlPreview && urlPreview !== draft.url" class="debug-preview" aria-label="最终请求地址">{{ urlPreview }}</p>
    <p v-if="defaultAddress.error || error" class="notice error" role="alert">{{ defaultAddress.error || error }}</p>

    <div class="debug-panels">
      <section class="debug-panel" aria-label="请求编辑">
        <div class="debug-panel-heading">
          <h2>请求</h2>
          <button v-if="lastSuccess?.request" type="button" class="debug-panel-action" :disabled="pending"
            @click="restoreLastSuccess">恢复上次成功参数</button>
        </div>
        <fieldset :disabled="pending" class="debug-editor">
          <legend class="visually-hidden">请求编辑</legend>
          <div class="debug-subtabs" role="group" aria-label="请求参数类型">
            <button v-for="tab in requestTabs" :key="tab.id" type="button" :aria-pressed="requestTab === tab.id"
              :aria-label="tab.count ? `${tab.name}，${tab.count} 个参数` : undefined"
              @click="requestTab = tab.id">
              {{ tab.name }}<span v-if="tab.count" class="debug-tab-count" aria-hidden="true">{{ tab.count }}</span>
            </button>
          </div>
          <div class="debug-pane-content">
            <DebugFields v-if="requestTab === 'path'" v-model:fields="draft.path" label="路径参数" fixed-names />
            <DebugFields v-else-if="requestTab === 'query'" v-model:fields="draft.query" label="查询参数" />
            <DebugFields v-else-if="requestTab === 'headers'" v-model:fields="draft.headers" label="请求头"
              suggest-header-names :automatic-fields="automaticHeaders" />
            <template v-else-if="allowBody">
              <div class="debug-content-type" role="group" aria-label="Content-Type">
                <span>Content-Type</span>
                <button v-for="type in contentTypes" :key="type" type="button" :title="type"
                  :aria-pressed="type === draft.contentType" @click="draft.contentType = type">
                  {{ contentTypeLabels[type] ?? type }}
                </button>
              </div>
              <textarea v-model="draft.body" aria-label="请求体" placeholder="输入请求体"
                :spellcheck="false" class="debug-body-editor"></textarea>
            </template>
            <p v-else class="muted">{{ draft.method }} 请求无需填写请求体。</p>
          </div>
        </fieldset>
      </section>

      <section class="debug-panel debug-response" aria-label="响应">
        <div class="debug-panel-heading debug-response-heading">
          <h2>响应</h2>
          <div v-if="displayedResponse || state !== 'idle'" class="debug-response-meta">
            <div class="debug-response-meta" role="status">
              <span v-if="displayedResponse" class="status-code" :data-success="displayedResponse.status < 400">
                {{ displayedResponse.status }} {{ displayedResponse.label }}
              </span>
              <span v-if="showingCache" class="debug-state">上次成功</span>
              <span v-else-if="pending || response?.events || state === 'stopped' || state === 'error'"
                class="debug-state" :data-streaming="state === 'streaming'">{{ statusLabel[state] }}</span>
              <span v-if="displayedResponse || !pending" class="debug-time">{{ showingCache ? displayedResponse?.elapsed : elapsed }} ms</span>
              <span v-if="displayedResponse?.body" class="debug-time">{{ displayedResponse.body.bytes }} B</span>
            </div>
            <button v-if="canSwitchResponse" type="button" class="debug-panel-action"
              @click="showLastSuccess = !showLastSuccess">{{ showingCache ? '查看本次响应' : '查看上次成功' }}</button>
          </div>
        </div>
        <div v-if="displayedResponse" class="debug-subtabs" role="group" aria-label="响应视图">
          <button type="button" :aria-pressed="responseTab === 'body'" @click="responseTab = 'body'">
            {{ displayedResponse.events ? '事件流' : '响应体' }}
          </button>
          <button type="button" :aria-pressed="responseTab === 'headers'" @click="responseTab = 'headers'">响应头</button>
        </div>
        <div class="debug-pane-content">
          <p v-if="!displayedResponse && state === 'idle'" class="muted">发送请求后查看响应。</p>
          <p v-else-if="!displayedResponse && state === 'sending'" class="muted">正在等待服务器响应…</p>
          <template v-else-if="displayedResponse && responseTab === 'headers'">
            <div v-if="displayedResponse.headers.length" class="table-wrap">
              <table>
                <thead><tr><th scope="col">名称</th><th scope="col">值</th></tr></thead>
                <tbody>
                  <tr v-for="[name, value] in displayedResponse.headers" :key="name"><td><code>{{ name }}</code></td><td>{{ value }}</td></tr>
                </tbody>
              </table>
            </div>
            <p v-else class="muted">没有可读取的响应头。</p>
          </template>
          <template v-else-if="displayedResponse?.events">
            <ol v-if="displayedResponse.events.length" class="debug-events" aria-label="已接收的事件">
              <li v-for="event in displayedResponse.events" :key="event.number" class="debug-event">
                <div class="debug-event-meta"><code>{{ event.type }}</code><span v-if="event.id">ID {{ event.id }}</span><span>{{ event.elapsed }} ms</span></div>
                <pre>{{ formatResponseText(event.data) }}</pre>
              </li>
            </ol>
            <p v-else class="muted">{{ pending ? '正在等待第一条事件…' : '没有收到事件。' }}</p>
          </template>
          <template v-else-if="displayedResponse">
            <p v-if="displayedResponse.body?.truncated" class="notice warning">响应较大，显示前 1 MiB。</p>
            <pre v-if="displayedBody" class="debug-response-body">{{ displayedBody }}</pre>
            <p v-else-if="!pending" class="muted">响应体为空。</p>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>
