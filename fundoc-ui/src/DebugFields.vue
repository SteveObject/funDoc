<script setup lang="ts">
import HeaderNameInput from './HeaderNameInput.vue'
import type { RequestField } from './debug-request'

defineProps<{ label: string; fixedNames?: boolean; suggestHeaderNames?: boolean; automaticFields?: RequestField[] }>()
const fields = defineModel<RequestField[]>('fields', { required: true })

function remove(index: number) {
  fields.value = fields.value.filter((_, position) => position !== index)
}
</script>

<template>
  <div class="debug-fields">
    <table v-if="fields.length || automaticFields?.length">
      <thead>
        <tr><th scope="col">名称</th><th scope="col">值</th><th v-if="!fixedNames" scope="col"><span class="visually-hidden">操作</span></th></tr>
      </thead>
      <tbody>
        <tr v-for="field in automaticFields" :key="field.name">
          <td><code>{{ field.name }}</code><span class="debug-field-origin">自动</span></td>
          <td><input :value="field.value" :aria-label="field.name" readonly></td>
          <td v-if="!fixedNames"></td>
        </tr>
        <tr v-for="(field, index) in fields" :key="index">
          <td>
            <code v-if="fixedNames">{{ field.name }}</code>
            <HeaderNameInput v-else-if="suggestHeaderNames" v-model="field.name" :label="`${label}名称 ${index + 1}`" />
            <input v-else v-model="field.name" :aria-label="`${label}名称 ${index + 1}`" placeholder="名称">
          </td>
          <td>
            <input v-model="field.value" :aria-label="field.name || `${label}值 ${index + 1}`"
              :type="/^(authorization|proxy-authorization|cookie|x-api-key)$/i.test(field.name) ? 'password' : 'text'"
              :placeholder="field.required ? '必填' : '值'" autocomplete="off">
          </td>
          <td v-if="!fixedNames" class="debug-field-action">
            <button type="button" class="debug-remove" :aria-label="`删除${label} ${index + 1}`" @click="remove(index)">×</button>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else-if="fixedNames" class="muted">当前接口没有{{ label }}。</p>
    <button v-if="!fixedNames" type="button" class="debug-add" @click="fields = [...fields, { name: '', value: '' }]">
      ＋ 添加{{ label }}
    </button>
  </div>
</template>
