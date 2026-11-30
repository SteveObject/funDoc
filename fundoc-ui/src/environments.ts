import { asObject, asText } from './openapi.js'

export interface SettingField {
  name: string
  value: string
}

export interface DebugEnvironment {
  id: string
  name: string
  baseUrl: string
  variables: SettingField[]
}

export interface EnvironmentSettings {
  activeId: string
  environments: DebugEnvironment[]
  globalQuery: SettingField[]
  globalHeaders: SettingField[]
}

export const environmentStorageKey = (applicationUrl: string) =>
  `fundoc:environment-settings:${new URL(applicationUrl).pathname}`

function readFields(value: unknown): SettingField[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    const item = asObject(entry)
    const name = asText(item?.name)
    return name && typeof item?.value === 'string' ? [{ name, value: item.value }] : []
  })
}

export function readEnvironmentSettings(value: string | null): EnvironmentSettings {
  let stored: ReturnType<typeof asObject>
  try {
    stored = value ? asObject(JSON.parse(value)) : undefined
  } catch {
    stored = undefined
  }

  const environments: DebugEnvironment[] = []
  for (const entry of Array.isArray(stored?.environments) ? stored.environments : []) {
    const environment = asObject(entry)
    const id = asText(environment?.id)
    const name = asText(environment?.name)
    if (!id || !name || environments.some((item) => item.id === id)) continue
    environments.push({ id, name, baseUrl: asText(environment?.baseUrl), variables: readFields(environment?.variables) })
  }
  const activeId = asText(stored?.activeId)
  return {
    activeId: environments.some((item) => item.id === activeId) ? activeId : '',
    environments,
    globalQuery: readFields(stored?.globalQuery),
    globalHeaders: readFields(stored?.globalHeaders),
  }
}

export function resolveVariables(text: string, variables: ReadonlyMap<string, string>, json = false): string {
  const valueFor = (name: string) => {
    const key = name.trim()
    const value = variables.get(key)
    if (value === undefined) throw new Error(`当前环境未配置变量 ${key}。`)
    return value
  }
  if (!json) return text.replace(/\{\{([^{}]+)\}\}/g, (_token, name: string) => valueFor(name))

  let inString = false
  return text.replace(/\\.|"|\{\{([^{}]+)\}\}/g, (token, name: string | undefined) => {
    if (name !== undefined) {
      const value = valueFor(name)
      return inString ? JSON.stringify(value).slice(1, -1) : value
    }
    if (token === '"') inString = !inString
    return token
  })
}

export const variableValues = (fields: SettingField[] = []) => new Map(fields.map(({ name, value }) => [name.trim(), value]))

export function resolveEnvironmentBase(environment: DebugEnvironment | undefined, applicationUrl: string): URL | undefined {
  if (!environment?.baseUrl.trim()) return undefined
  const value = resolveVariables(environment.baseUrl.trim(), variableValues(environment.variables))
  if (!/^https?:\/\//i.test(value) && !/^\/(?![\/\\])/.test(value)) {
    throw new Error('前置 URL 请输入 HTTP / HTTPS 地址或以 / 开头的路径。')
  }
  let url: URL
  try {
    url = new URL(value, applicationUrl)
  } catch {
    throw new Error('前置 URL 格式不正确。')
  }
  if (url.username || url.password || url.hash) throw new Error('前置 URL 请填写不含认证信息和锚点的地址。')
  return url
}
