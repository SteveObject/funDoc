import { asObject, asText, formatMediaExample, isJsonMediaType, operationParameters, resolveReference } from './openapi.js'
import type { JsonObject, Operation } from './openapi.js'
import { resolveEnvironmentBase, resolveVariables, variableValues } from './environments.js'
import type { DebugEnvironment, SettingField } from './environments.js'

export interface RequestField {
  name: string
  value: string
  required?: boolean
}

export interface RequestDraft {
  method: string
  url: string
  path: RequestField[]
  query: RequestField[]
  headers: RequestField[]
  body: string
  contentType: string
  declaredContentTypes: string[]
  bodyRequired: boolean
  acceptsEvents: boolean
}

export type RequestSnapshot = Pick<RequestDraft, 'path' | 'query' | 'headers' | 'body' | 'contentType'> & { url?: string }

function copyFields(fields: RequestField[]) {
  return fields.map((field) => ({ ...field }))
}

export function snapshotRequest(draft: RequestDraft, defaultUrl: string): RequestSnapshot {
  return {
    url: draft.url === defaultUrl ? undefined : draft.url,
    path: copyFields(draft.path),
    query: copyFields(draft.query),
    headers: copyFields(draft.headers),
    body: draft.body,
    contentType: draft.contentType,
  }
}

export function restoreRequest(draft: RequestDraft, snapshot: RequestSnapshot, defaultUrl: string) {
  const pathValues = new Map(snapshot.path.map(({ name, value }) => [name, value]))
  draft.url = snapshot.url ?? defaultUrl
  draft.path = draft.path.map((field) => ({ ...field, value: pathValues.get(field.name) ?? field.value }))
  draft.query = copyFields(snapshot.query)
  draft.headers = copyFields(snapshot.headers)
  draft.body = snapshot.body
  draft.contentType = snapshot.contentType
}

function isRequestFields(value: unknown): value is RequestField[] {
  return Array.isArray(value) && value.every((entry) => {
    const field = asObject(entry)
    return typeof field?.name === 'string' && typeof field.value === 'string'
      && (field.required === undefined || typeof field.required === 'boolean')
  })
}

export function readRequestSnapshot(value: unknown): RequestSnapshot | undefined {
  const request = asObject(value)
  if (!request) return undefined
  const { url, path, query, headers, body, contentType } = request
  if ((url !== undefined && typeof url !== 'string') || typeof body !== 'string' || typeof contentType !== 'string'
    || !isRequestFields(path) || !isRequestFields(query) || !isRequestFields(headers)) return undefined
  return { url: typeof url === 'string' ? url : undefined, path, query, headers, body, contentType }
}

export interface RequestContext {
  environment?: DebugEnvironment
  globalQuery?: SettingField[]
  globalHeaders?: SettingField[]
}

export const canSendBody = (method: string) => method !== 'GET' && method !== 'HEAD'

function appendOperationPath(base: URL, path: string): string {
  return `${base.origin}${base.pathname.replace(/\/+$/, '')}${path}${base.search}`
}

export function environmentOperationUrl(environment: DebugEnvironment | undefined, applicationUrl: string, path: string) {
  const base = resolveEnvironmentBase(environment, applicationUrl)
  return base && appendOperationPath(base, path)
}

function operationUrl(root: JsonObject, operation: Operation, documentUrl: string, applicationUrl: string): string {
  const application = new URL(applicationUrl)
  const document = new URL(documentUrl)
  const path = asObject(root.paths)?.[operation.path]
  const pathItem = resolveReference(root, path)
  const found = [operation.definition.servers, pathItem?.servers, root.servers]
    .find((value) => Array.isArray(value) && value.length > 0)
  const server = Array.isArray(found) ? asObject(found[0]) : undefined
  const variables = asObject(server?.variables)
  const template = asText(server?.url)
  const expanded = template.replace(/\{([^{}]+)\}/g, (match, name: string) => {
    const value = asObject(variables?.[name])?.default
    return typeof value === 'string' ? value : match
  })
  const fallback = document.origin === application.origin ? application : new URL('/', document)
  let base = fallback
  if (expanded) {
    try {
      const url = new URL(expanded, document)
      if (url.protocol === 'https:' || url.protocol === 'http:') base = url
    } catch {
      // A spec with an invalid server URL can still be edited in the workbench.
    }
  }
  return appendOperationPath(base, operation.path)
}

export function createRequestDraft(
  root: JsonObject, operation: Operation, documentUrl: string, applicationUrl: string,
): RequestDraft {
  const requestBody = resolveReference(root, operation.definition.requestBody)
  const mediaTypes = asObject(requestBody?.content) ?? {}
  const mediaKeys = Object.keys(mediaTypes)
  const declaredContentTypes = mediaKeys.filter((type) => !type.split(';', 1)[0].includes('*'))
  const contentType = declaredContentTypes.includes('application/json')
    ? 'application/json'
    : declaredContentTypes[0] ?? 'application/json'
  const body = formatMediaExample(root, mediaTypes[contentType] ?? mediaTypes[mediaKeys[0]], contentType, true) ?? ''
  const responses = Object.values(asObject(operation.definition.responses) ?? {})
  const acceptsEvents = responses.some((response) =>
    Object.keys(asObject(resolveReference(root, response)?.content) ?? {})
      .some((type) => type.split(';', 1)[0].trim().toLowerCase() === 'text/event-stream'))

  const path: RequestField[] = []
  const query: RequestField[] = []
  const headers: RequestField[] = []
  for (const parameter of operationParameters(root, operation)) {
    const name = asText(parameter.name)
    if (!name) continue
    const schema = resolveReference(root, parameter.schema)
    const value = parameter.example ?? schema?.example ?? schema?.default
    const field = { name, value: typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
      ? String(value) : '', required: parameter.required === true }
    if (parameter.in === 'path') path.push(field)
    else if (parameter.in === 'query') query.push(field)
    else if (parameter.in === 'header') headers.push(field)
  }
  for (const match of operation.path.matchAll(/\{([^{}]+)\}/g)) {
    if (!path.some((field) => field.name === match[1])) path.push({ name: match[1], value: '', required: true })
  }

  return {
    method: operation.method,
    url: operationUrl(root, operation, documentUrl, applicationUrl),
    path, query, headers, body, contentType, declaredContentTypes, acceptsEvents,
    bodyRequired: requestBody?.required === true,
  }
}

export function automaticContentType(draft: RequestDraft, context: RequestContext = {}): string | undefined {
  const variables = variableValues(context.environment?.variables)
  const isContentType = ({ name, value }: SettingField) => {
    try {
      return value !== '' && resolveVariables(name.trim(), variables).toLowerCase() === 'content-type'
    } catch {
      return false
    }
  }
  if (draft.headers.some(isContentType)) return undefined
  const globalType = context.globalHeaders?.filter(isContentType).at(-1)
  if (globalType) {
    try {
      return resolveVariables(globalType.value, variables)
    } catch {
      return globalType.value
    }
  }
  if (canSendBody(draft.method) && (draft.declaredContentTypes.length || draft.body !== '')) return draft.contentType
}

export function previewRequestUrl(draft: RequestDraft, applicationUrl: string, context: RequestContext = {}): URL {
  if (!draft.url.trim()) throw new Error('请输入请求地址。')
  const variables = variableValues(context.environment?.variables)
  const expanded = resolveVariables(draft.url, variables).replace(/\{([^{}]+)\}/g, (_match, name: string) => {
    const field = draft.path.find((item) => item.name === name)
    if (field?.value === undefined || field.value === '') throw new Error(`请填写路径参数 ${name}。`)
    return encodeURIComponent(resolveVariables(field.value, variables))
  })
  let url: URL
  try {
    url = new URL(expanded, applicationUrl)
  } catch {
    throw new Error('请求地址格式不正确。')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('请求地址必须使用 HTTP 或 HTTPS。')
  if (url.username || url.password) throw new Error('请通过请求头设置认证信息。')
  url.hash = ''
  const provided = new Set(url.searchParams.keys())
  for (const field of draft.query.filter((item) => item.name.trim() && item.value !== '')) {
    const name = resolveVariables(field.name.trim(), variables)
    if (!name) continue
    provided.add(name)
    url.searchParams.append(name, resolveVariables(field.value, variables))
  }
  for (const field of context.globalQuery ?? []) {
    const name = resolveVariables(field.name.trim(), variables)
    if (name && !provided.has(name)) url.searchParams.append(name, resolveVariables(field.value, variables))
  }
  return url
}

export function prepareRequest(
  draft: RequestDraft, applicationUrl: string, context: RequestContext = {},
): { url: URL; init: RequestInit } {
  const url = previewRequestUrl(draft, applicationUrl, context)
  const variables = variableValues(context.environment?.variables)
  const headers = new Headers()
  const provided = new Set<string>()
  function appendHeader(name: string, value: string) {
    const resolved = resolveVariables(value, variables)
    try {
      if (name.toLowerCase() === 'content-type') headers.set(name, resolved)
      else headers.append(name, resolved)
    } catch {
      throw new Error(`请求头 ${name} 的名称或值格式不正确。`)
    }
  }
  for (const field of draft.headers.filter((item) => item.name.trim() && item.value !== '')) {
    const name = resolveVariables(field.name.trim(), variables)
    if (!name) continue
    provided.add(name.toLowerCase())
    appendHeader(name, field.value)
  }
  for (const field of context.globalHeaders ?? []) {
    const name = resolveVariables(field.name.trim(), variables)
    const key = name.toLowerCase()
    if (name && !provided.has(key) && (key !== 'content-type' || field.value !== '')) appendHeader(name, field.value)
  }
  for (const field of draft.headers.filter((item) => item.required)) {
    const name = resolveVariables(field.name.trim(), variables)
    if (!headers.has(name)) throw new Error(`请填写请求头 ${name}。`)
  }
  for (const field of draft.query.filter((item) => item.required)) {
    const name = resolveVariables(field.name.trim(), variables)
    if (!url.searchParams.has(name)) throw new Error(`请填写查询参数 ${name}。`)
  }
  if (draft.acceptsEvents && !headers.has('accept')) headers.set('Accept', 'text/event-stream')
  let body = canSendBody(draft.method) && draft.body !== '' ? draft.body : undefined
  if (canSendBody(draft.method) && draft.bodyRequired && body === undefined) throw new Error('请填写请求体。')
  if (body !== undefined) {
    if (!headers.has('content-type')) headers.set('Content-Type', draft.contentType)
    const json = isJsonMediaType(headers.get('content-type') ?? '')
    body = resolveVariables(body, variables, json)
    if (json) {
      try {
        JSON.parse(body)
      } catch {
        throw new Error('请求体不是有效的 JSON。')
      }
    }
  }
  return { url, init: { method: draft.method, headers, body, credentials: 'same-origin' } }
}

export function formatResponseText(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}
