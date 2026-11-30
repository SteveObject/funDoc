<script setup lang="ts">
import { computed } from 'vue'
import { asObject, asText, resolveReference } from './openapi'
import type { DataModel, JsonObject } from './openapi'

const props = defineProps<{ model: DataModel; root: JsonObject }>()

const definition = computed(() => resolveReference(props.root, props.model.schema))
const description = computed(() => asText(asObject(props.model.schema)?.description) || asText(definition.value?.description))
const fields = computed(() => {
  const required = new Set(Array.isArray(definition.value?.required) ? definition.value.required : [])
  return Object.entries(asObject(definition.value?.properties) ?? {}).map(([name, value]) => ({
    name,
    type: fieldType(value),
    required: required.has(name),
    description: asText(asObject(value)?.description),
  }))
})

function fieldType(value: unknown): string {
  if (typeof value === 'boolean') return value ? '任意值' : '无有效值'
  const schema = asObject(value)
  const reference = asText(schema?.$ref)
  const modelPrefix = '#/components/schemas/'
  if (reference) return reference.startsWith(modelPrefix) ? reference.slice(modelPrefix.length) : reference
  const type = Array.isArray(schema?.type) ? schema.type.map(asText).filter(Boolean).join(' | ') : asText(schema?.type)
  const format = asText(schema?.format)
  return format ? `${type || '—'} (${format})` : type || '—'
}
</script>

<template>
  <article class="endpoint model-detail">
    <div class="breadcrumb model-breadcrumb">数据模型</div>
    <h1>{{ model.name }}</h1>
    <p v-if="description" class="description model-description">{{ description }}</p>

    <section v-if="fields.length" class="detail-section">
      <h2>字段</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th scope="col">名称</th><th scope="col">类型</th><th scope="col">是否必填</th><th scope="col">说明</th></tr></thead>
          <tbody>
            <tr v-for="field in fields" :key="field.name">
              <td><code>{{ field.name }}</code></td>
              <td><code>{{ field.type }}</code></td>
              <td>{{ field.required ? '必填' : '可选' }}</td>
              <td>{{ field.description || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="detail-section">
      <h2>Schema</h2>
      <div class="payload schema-source">
        <pre>{{ JSON.stringify(model.schema, null, 2) }}</pre>
      </div>
    </section>
  </article>
</template>
