<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import DebugFields from './DebugFields.vue'
import { readEnvironmentSettings, resolveEnvironmentBase } from './environments'
import type { EnvironmentSettings, SettingField } from './environments'

const props = defineProps<{ settings: EnvironmentSettings; applicationUrl: string; storageError: string }>()
const emit = defineEmits<{ save: [settings: EnvironmentSettings]; close: [] }>()
const dialog = ref<HTMLDialogElement>()
const draft = reactive(readEnvironmentSettings(JSON.stringify(props.settings)))
const selectedId = ref(draft.activeId || draft.environments[0]?.id || '')
const section = ref<'environments' | 'globals'>('environments')
const validationError = ref('')
const selected = computed(() => draft.environments.find((environment) => environment.id === selectedId.value))

onMounted(() => dialog.value?.showModal())

function addEnvironment() {
  const id = crypto.randomUUID?.() ?? `environment-${Date.now()}-${Math.random().toString(36).slice(2)}`
  let number = draft.environments.length + 1
  while (draft.environments.some((environment) => environment.name === `环境 ${number}`)) number++
  draft.environments.push({ id, name: `环境 ${number}`, baseUrl: '', variables: [] })
  selectedId.value = id
  draft.activeId = id
  validationError.value = ''
}

function removeEnvironment(id: string) {
  draft.environments = draft.environments.filter((environment) => environment.id !== id)
  if (draft.activeId === id) draft.activeId = ''
  selectedId.value = draft.environments[0]?.id ?? ''
  validationError.value = ''
}

function namedFields(fields: SettingField[], label: string): string[] {
  const names: string[] = []
  for (const field of fields) {
    const name = field.name.trim()
    if (!name && field.value) throw new Error(`请补全${label}的名称。`)
    if (name) names.push(name)
  }
  return names
}

function save() {
  validationError.value = ''
  try {
    const names = new Set(['默认环境'])
    for (const environment of draft.environments) {
      const name = environment.name.trim()
      if (!name || names.has(name)) throw new Error('环境名称不能为空或重复。')
      names.add(name)

      const variables = namedFields(environment.variables, `「${name}」环境变量`)
      if (variables.some((variable) => /[{}]/.test(variable))) {
        throw new Error(`「${name}」的变量名不能包含花括号。`)
      }
      if (new Set(variables).size !== variables.length) throw new Error(`「${name}」的变量名不能重复。`)
      try {
        resolveEnvironmentBase(environment, props.applicationUrl)
      } catch (reason) {
        throw new Error(`「${name}」${reason instanceof Error ? reason.message : '前置 URL 无效。'}`)
      }
    }
    namedFields(draft.globalQuery, '全局查询参数')
    namedFields(draft.globalHeaders, '全局请求头')
    emit('save', readEnvironmentSettings(JSON.stringify(draft)))
  } catch (reason) {
    validationError.value = reason instanceof Error ? reason.message : '请检查环境配置。'
  }
}
</script>

<template>
  <dialog ref="dialog" class="environment-dialog" aria-labelledby="environment-title" @cancel.prevent="emit('close')">
    <form class="environment-form" @submit.prevent="save">
      <header class="environment-heading">
        <h2 id="environment-title">环境配置</h2>
        <button type="button" class="environment-close" aria-label="关闭环境配置" @click="emit('close')">×</button>
      </header>
      <div class="debug-subtabs environment-tabs" role="group" aria-label="环境配置类型">
        <button type="button" :aria-pressed="section === 'environments'" @click="section = 'environments'">环境</button>
        <button type="button" :aria-pressed="section === 'globals'" @click="section = 'globals'">全局参数</button>
      </div>
      <div class="environment-dialog-content">
        <div v-if="section === 'environments'" class="environment-editor">
          <nav class="environment-list" aria-label="环境列表">
            <button v-for="environment in draft.environments" :key="environment.id" type="button"
              :aria-pressed="selectedId === environment.id" @click="selectedId = environment.id">
              {{ environment.name || '未命名环境' }}
            </button>
            <button type="button" class="environment-add" @click="addEnvironment">＋ 添加环境</button>
          </nav>
          <div v-if="selected" class="environment-details">
            <div class="environment-name-row">
              <label>环境名称
                <input v-model="selected.name" autocomplete="off" placeholder="例如 生产环境">
              </label>
              <button type="button" class="environment-delete" @click="removeEnvironment(selected.id)">删除环境</button>
            </div>
            <label>前置 URL
              <input v-model="selected.baseUrl" autocomplete="off" spellcheck="false" placeholder="https://api.example.com/mall 或 /mall">
            </label>
            <section class="environment-section" aria-label="环境变量">
              <h3>环境变量</h3>
              <p class="environment-help">用 <code v-pre>{{变量名}}</code> 在请求地址、参数或请求体里引用。</p>
              <DebugFields v-model:fields="selected.variables" label="变量" />
            </section>
          </div>
          <p v-else class="muted environment-empty">添加一个环境来设置前置 URL 和变量。</p>
        </div>
        <div v-else class="environment-globals">
          <p class="environment-help">全局参数用于所有接口。同名接口参数优先，变量值取自当前环境。</p>
          <section class="environment-section" aria-label="全局查询参数">
            <h3>Query</h3>
            <DebugFields v-model:fields="draft.globalQuery" label="全局查询参数" />
          </section>
          <section class="environment-section" aria-label="全局请求头">
            <h3>Headers</h3>
            <DebugFields v-model:fields="draft.globalHeaders" label="全局请求头" />
          </section>
        </div>
      </div>
      <p v-if="validationError || storageError" role="alert" class="notice error environment-error">
        {{ validationError || storageError }}
      </p>
      <footer class="environment-footer">
        <span>保存在当前浏览器</span>
        <div>
          <button type="button" class="refresh-button" @click="emit('close')">取消</button>
          <button type="submit" class="debug-send">保存</button>
        </div>
      </footer>
    </form>
  </dialog>
</template>
