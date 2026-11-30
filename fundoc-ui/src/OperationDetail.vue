<script setup lang="ts">
import { computed, ref } from 'vue'
import DebugWorkbench from './DebugWorkbench.vue'
import { asObject, asText, formatMediaExample, operationParameters, operationRequestHeaders, resolveReference } from './openapi'
import type { JsonObject, Operation } from './openapi'
import type { EnvironmentSettings } from './environments'

const props = defineProps<{
  operation: Operation
  root: JsonObject
  breadcrumb: string[]
  debugEnabled: boolean
  specUrl: string
  applicationUrl: string
  environmentSettings: EnvironmentSettings
}>()
const view = ref<'document' | 'debug'>('document')
const requestBody = computed(() => resolveReference(props.root, props.operation.definition.requestBody))
const responses = computed(() => Object.entries(asObject(props.operation.definition.responses) ?? {}))
const parameters = computed(() => operationParameters(props.root, props.operation).filter((parameter) => parameter.in !== 'header'))
const headers = computed(() => operationRequestHeaders(props.root, props.operation))

function media(value: unknown) {
  const content = asObject(resolveReference(props.root, value)?.content) ?? {}
  return Object.entries(content).map(([type, definition]) => ({
    type,
    example: formatMediaExample(props.root, definition, type),
  }))
}
</script>

<template>
  <article class="endpoint">
    <nav v-if="breadcrumb.length" class="breadcrumb" aria-label="当前位置">
      <ol>
        <li v-for="(crumb, index) in breadcrumb" :key="index">{{ crumb }}</li>
      </ol>
    </nav>
    <h1>{{ operation.summary }}</h1>
    <div v-if="debugEnabled" class="operation-view-switch" role="group" aria-label="接口视图">
      <button type="button" :aria-pressed="view === 'document'" @click="view = 'document'">文档</button>
      <button type="button" :aria-pressed="view === 'debug'" @click="view = 'debug'">调试</button>
    </div>
    <DebugWorkbench v-if="debugEnabled" v-show="view === 'debug'" :key="`${specUrl}:${environmentSettings.activeId}`"
      :operation="operation" :root="root" :spec-url="specUrl" :application-url="applicationUrl"
      :environment-settings="environmentSettings" />
    <div v-show="view === 'document'" class="endpoint-document-view">
    <div class="endpoint-route">
      <span class="method" :data-method="operation.method">{{ operation.method }}</span>
      <code>{{ operation.path }}</code>
    </div>
    <p v-if="operation.description" class="description">{{ operation.description }}</p>

    <section v-if="headers.length" class="detail-section request-headers" aria-labelledby="request-headers-title">
      <h2 id="request-headers-title">请求头</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th scope="col">名称</th><th scope="col">类型</th><th scope="col">是否必填</th><th scope="col">示例或可选值</th><th scope="col">说明</th></tr>
          </thead>
          <tbody>
            <tr v-for="header in headers" :key="header.name">
              <td><code>{{ header.name }}</code></td>
              <td>{{ header.type }}</td>
              <td>{{ header.required ? '必填' : '可选' }}</td>
              <td><code>{{ header.value === '' ? '""' : header.value ?? '—' }}</code></td>
              <td>{{ header.description || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="parameters.length" class="detail-section">
      <h2>请求参数</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>名称</th><th>位置</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>
            <tr v-for="(parameter, index) in parameters" :key="index">
              <td><code>{{ parameter.name }}</code><span v-if="parameter.required"> · 必填</span></td>
              <td>{{ parameter.in }}</td>
              <td>{{ asObject(parameter.schema)?.type || '—' }}</td>
              <td>{{ parameter.description || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="requestBody" class="detail-section">
      <h2>请求体 <span v-if="requestBody.required" class="section-meta">必填</span></h2>
      <p v-if="requestBody.description">{{ requestBody.description }}</p>
      <div v-for="item in media(requestBody)" :key="item.type" class="payload">
        <div class="payload-header"><code>{{ item.type }}</code><span>{{ item.example === undefined ? '暂无示例' : '示例' }}</span></div>
        <pre v-if="item.example !== undefined">{{ item.example }}</pre>
      </div>
    </section>

    <section class="detail-section">
      <h2>响应</h2>
      <div v-for="[status, response] in responses" :key="status" class="response">
        <h3>
          <code class="status-code" :data-success="status.startsWith('2')">{{ status }}</code>
          {{ asText(resolveReference(root, response)?.description) }}
        </h3>
        <div v-for="item in media(response)" :key="item.type" class="payload">
          <div class="payload-header"><code>{{ item.type }}</code><span>{{ item.example === undefined ? '暂无示例' : '示例' }}</span></div>
          <pre v-if="item.example !== undefined">{{ item.example }}</pre>
        </div>
      </div>
      <p v-if="!responses.length" class="muted">文档未声明响应。</p>
    </section>
    </div>
  </article>
</template>
