export type JsonObject = Record<string, unknown>

export interface Operation {
  id: string
  method: string
  path: string
  summary: string
  description: string
  operationId: string
  definition: JsonObject
}

export interface Folder<T = Operation> {
  key: string
  label: string
  children: Folder<T>[]
  items: T[]
}

export interface DataModel {
  name: string
  schema: JsonObject | boolean
}

export interface ApiDocument {
  title: string
  version: string
  specificationVersion: string
  root: JsonObject
  folders: Folder[]
  operations: Operation[]
  models: DataModel[]
  modelTree: Folder<DataModel>
  warnings: string[]
}

const httpMethods = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query'])

export function asObject(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : undefined
}

export function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.map(asText).filter(Boolean))] : []
}

function folder<T>(key: string, label: string): Folder<T> {
  return { key, label, children: [], items: [] }
}

function folderPath(object: JsonObject | undefined): string[] {
  return asText(object?.['x-fundoc-folder']).split('/').map((part) => part.trim()).filter(Boolean)
}

function addToFolder<T>(root: Folder<T>, path: string[], item: T) {
  let current = root
  let key = 'folder:'
  for (const label of path) {
    key += `/${label}`
    const matching = current.children.filter((child) => child.label === label)
    let next = matching.length === 1 ? matching[0] : matching.find((child) => child.key === key)
    if (!next) {
      next = folder(key, label)
      current.children.push(next)
    }
    current = next
  }
  current.items.push(item)
}

function populatedFolders(folders: Folder[]): Folder[] {
  return folders.filter((entry) => {
    entry.children = populatedFolders(entry.children)
    return entry.items.length > 0 || entry.children.length > 0
  })
}

function checkParents(parents: Map<string, string>, tags: Map<string, Folder>, warnings: string[]) {
  for (const [name, parent] of parents) {
    if (!tags.has(parent)) {
      warnings.push(`标签「${name}」引用了缺失的父标签「${parent}」。`)
      parents.delete(name)
    }
  }

  const checked = new Set<string>()
  for (const start of parents.keys()) {
    const chain: string[] = []
    const positions = new Map<string, number>()
    let current: string | undefined = start
    while (current && !checked.has(current)) {
      const position = positions.get(current)
      if (position !== undefined) {
        const cycle = chain.slice(position)
        warnings.push(`标签父子关系成环：${[...cycle, current].join(' → ')}。`)
        for (const name of cycle) parents.delete(name)
        break
      }
      positions.set(current, chain.length)
      chain.push(current)
      current = parents.get(current)
    }
    for (const name of chain) checked.add(name)
  }
}

export function resolveReference(document: JsonObject, value: unknown): JsonObject | undefined {
  let current = asObject(value)
  const seen = new Set<string>()
  while (current && typeof current.$ref === 'string' && current.$ref.startsWith('#/')) {
    const reference = current.$ref
    if (seen.has(reference)) return current
    seen.add(reference)

    let pointer: string
    try {
      pointer = decodeURIComponent(reference.slice(2))
    } catch {
      return current
    }

    let target: unknown = document
    for (const segment of pointer.split('/')) {
      const key = segment.replace(/~1/g, '/').replace(/~0/g, '~')
      const object = asObject(target)
      target = object && Object.hasOwn(object, key) ? object[key] : undefined
    }
    const next = asObject(target)
    if (!next) return current
    current = next
  }
  return current
}

export function isJsonMediaType(contentType: string): boolean {
  const type = contentType.split(';', 1)[0].trim().toLowerCase()
  return type === 'application/json' || type.endsWith('+json')
}

function schemaSample(root: JsonObject, input: unknown, generate: boolean, depth = 0): unknown {
  if (depth > 5) return undefined
  const schema = resolveReference(root, input)
  if (!schema) return undefined

  const example = [schema.example, Array.isArray(schema.examples) ? schema.examples[0] : undefined]
    .find((value) => value !== undefined)
  if (example !== undefined || !generate) return example

  const fallback = [schema.default, schema.const, Array.isArray(schema.enum) ? schema.enum[0] : undefined]
    .find((value) => value !== undefined)
  if (fallback !== undefined) return fallback

  const properties = asObject(schema.properties)
  const inherited = Array.isArray(schema.allOf) ? schema.allOf.flatMap((part) => {
    const sample = asObject(schemaSample(root, part, generate, depth + 1))
    return Object.entries(sample ?? {})
  }) : []
  if (properties || inherited.length) {
    const own = Object.entries(properties ?? {}).flatMap(([name, value]) => {
      const sample = schemaSample(root, value, generate, depth + 1)
      return sample === undefined ? [] : [[name, sample]]
    })
    return Object.fromEntries([...inherited, ...own])
  }

  const type = Array.isArray(schema.type) ? schema.type.find((value) => value !== 'null') ?? schema.type[0] : schema.type
  switch (type) {
    case 'array': {
      const item = schemaSample(root, schema.items, generate, depth + 1)
      return item === undefined ? [] : [item]
    }
    case 'boolean': return false
    case 'integer':
    case 'number': return 0
    case 'string': return ''
    case 'object': return {}
    case 'null': return null
    default: return undefined
  }
}

export function formatMediaExample(
  root: JsonObject, input: unknown, contentType: string, generate?: boolean,
): string | undefined {
  const media = asObject(input)
  if (!media) return undefined
  const json = isJsonMediaType(contentType)
  const structured = json || contentType.trim() === '*/*'

  let example = media.example
  if (example === undefined) {
    const examples = Object.values(asObject(media.examples) ?? {})
    example = examples.map((item) => resolveReference(root, item)?.value).find((value) => value !== undefined)
  }
  if (example === undefined) example = schemaSample(root, media.schema, generate ?? structured)
  if (example === undefined) return undefined

  if (typeof example === 'string' && !json) return example
  return JSON.stringify(example, null, structured ? 2 : undefined)
}

export function operationParameters(root: JsonObject, operation: Operation): JsonObject[] {
  const pathItem = resolveReference(root, asObject(root.paths)?.[operation.path])
  const parameters = new Map<string, JsonObject>()
  for (const value of [pathItem?.parameters, operation.definition.parameters]) {
    for (const entry of Array.isArray(value) ? value : []) {
      const parameter = resolveReference(root, entry)
      if (!parameter) continue
      const name = asText(parameter.name)
      parameters.set(`${parameter.in}:${parameter.in === 'header' ? name.toLowerCase() : name}`, parameter)
    }
  }
  return [...parameters.values()]
}

interface RequestHeaderDoc {
  name: string
  type: string
  required: boolean
  value: string | undefined
  description: string
}

export function operationRequestHeaders(root: JsonObject, operation: Operation): RequestHeaderDoc[] {
  const headers: RequestHeaderDoc[] = []
  const body = resolveReference(root, operation.definition.requestBody)
  const bodyTypes = Object.keys(asObject(body?.content) ?? {})
  if (bodyTypes.length) {
    headers.push({
      name: 'Content-Type', type: 'string', required: body?.required === true, value: bodyTypes.join(', '),
      description: '发送请求体时使用与其格式对应的媒体类型。',
    })
  }

  const responses = Object.entries(asObject(operation.definition.responses) ?? {})
  const accepted = new Set(responses.flatMap(([status, response]) => /^2(?:\d{2}|XX)$/.test(status)
    ? Object.keys(asObject(resolveReference(root, response)?.content) ?? {}) : []))
  if (accepted.size) {
    headers.push({
      name: 'Accept', type: 'string', required: false, value: [...accepted].join(', '),
      description: '客户端希望接收的响应媒体类型。',
    })
  }

  const reserved = new Set(['accept', 'content-type', 'authorization'])
  for (const parameter of operationParameters(root, operation)) {
    const name = asText(parameter.name)
    if (parameter.in !== 'header' || !name || reserved.has(name.toLowerCase())) continue
    const [mediaType, media] = Object.entries(asObject(parameter.content) ?? {})[0] ?? []
    const schema = resolveReference(root, parameter.schema ?? asObject(media)?.schema)
    const type = Array.isArray(schema?.type) ? schema.type.map(asText).filter(Boolean).join(' | ') : asText(schema?.type)
    const value = formatMediaExample(root, parameter, 'text/plain', false)
      ?? (mediaType ? formatMediaExample(root, media, mediaType, false) : undefined)
      ?? formatMediaExample(root, { example: schema?.default }, 'text/plain', false)
    headers.push({ name, type: type || '—', required: parameter.required === true, value, description: asText(parameter.description) })
  }
  return headers
}

export function readOpenApi(input: unknown): ApiDocument {
  const root = asObject(input)
  const specificationVersion = asText(root?.openapi)
  const minor = /^3\.([012])\.\d+$/.exec(specificationVersion)?.[1]
  if (!root || minor === undefined) {
    throw new Error('请选择 OpenAPI 3.0、3.1 或 3.2 文档。')
  }

  const info = asObject(root.info)
  const warnings: string[] = []
  const tags = new Map<string, Folder>()
  const parents = new Map<string, string>()
  for (const entry of Array.isArray(root.tags) ? root.tags : []) {
    const tag = asObject(entry)
    const name = asText(tag?.name)
    if (!tag || !name) continue
    if (tags.has(name)) {
      parents.delete(name)
      warnings.push(`标签「${name}」重复声明，已按平面分组显示。`)
      continue
    }

    const label = minor === '2' ? asText(tag.summary) || name : name
    tags.set(name, folder(`tag:${name}`, label))
    const parent = asText(tag[minor === '2' ? 'parent' : 'x-fundoc-parent'])
    if (parent) parents.set(name, parent)
  }
  checkParents(parents, tags, warnings)

  const operations: Operation[] = []
  const assignedFolders: Array<{ path: string[]; operation: Operation }> = []
  const untagged = folder<Operation>('untagged', '未分组')
  for (const [path, item] of Object.entries(asObject(root.paths) ?? {})) {
    if (!path.startsWith('/')) continue
    const pathItem = resolveReference(root, item)
    for (const [name, value] of Object.entries(pathItem ?? {})) {
      const definition = asObject(value)
      if (!definition || !httpMethods.has(name) || (name === 'query' && minor !== '2')) continue
      const method = name.toUpperCase()
      const id = `${method} ${path}`
      const operation: Operation = {
        id,
        method,
        path,
        summary: asText(definition.summary) || path,
        description: asText(definition.description),
        operationId: asText(definition.operationId),
        definition,
      }
      operations.push(operation)

      const explicitPath = folderPath(definition)
      if (explicitPath.length) {
        assignedFolders.push({ path: explicitPath, operation })
        continue
      }
      const names = strings(definition.tags)
      if (names.length === 0) untagged.items.push(operation)
      for (const tag of names) {
        let entry = tags.get(tag)
        if (!entry) {
          entry = folder(`tag:${tag}`, tag)
          tags.set(tag, entry)
        }
        entry.items.push(operation)
      }
    }
  }

  const interfaceTree = folder<Operation>('interfaces', '')
  for (const [name, entry] of tags) {
    const parent = tags.get(parents.get(name) ?? '')
    if (parent) parent.children.push(entry)
    else interfaceTree.children.push(entry)
  }
  for (const { path, operation } of assignedFolders) addToFolder(interfaceTree, path, operation)
  const folders = assignedFolders.length ? populatedFolders(interfaceTree.children) : interfaceTree.children
  if (untagged.items.length > 0) folders.push(untagged)

  const schemas = asObject(asObject(root.components)?.schemas) ?? {}
  const modelTree = folder<DataModel>('models', '')
  const models = Object.entries(schemas).flatMap(([name, value]) => {
    const schema = typeof value === 'boolean' ? value : asObject(value)
    if (schema === undefined) return []
    const model = { name, schema }
    addToFolder(modelTree, folderPath(asObject(schema)), model)
    return [model]
  })

  return {
    title: asText(info?.title) || 'API 文档',
    version: asText(info?.version),
    specificationVersion,
    root,
    folders,
    operations,
    models,
    modelTree,
    warnings,
  }
}

function filterFolders<T>(folders: Folder<T>[], matches: (value: string) => boolean,
  matchesItem: (item: T) => boolean): Folder<T>[] {
  return folders.flatMap((entry) => {
    if (matches(entry.label)) return [entry]
    const children = filterFolders(entry.children, matches, matchesItem)
    const items = entry.items.filter(matchesItem)
    return children.length || items.length ? [{ ...entry, children, items }] : []
  })
}

export function searchFolders(folders: Folder[], query: string): Folder[] {
  if (!query) return folders
  const matches = (value: string) => value.toLocaleLowerCase().includes(query)
  return filterFolders(folders, matches, (operation) =>
    [operation.id, operation.summary, operation.operationId].some(matches))
}

export function searchModelTree(tree: Folder<DataModel>, query: string): Folder<DataModel> {
  if (!query) return tree
  const matches = (value: string) => value.toLocaleLowerCase().includes(query)
  const matchesModel = (model: DataModel) => {
    const schema = asObject(model.schema)
    return [model.name, asText(schema?.title), asText(schema?.description)].some(matches)
  }
  return { ...tree, children: filterFolders(tree.children, matches, matchesModel), items: tree.items.filter(matchesModel) }
}

export function findBreadcrumb(folders: Folder[], operationId: string): string[] {
  for (const entry of folders) {
    if (entry.items.some((operation) => operation.id === operationId)) return [entry.label]
    const nested = findBreadcrumb(entry.children, operationId)
    if (nested.length) return [entry.label, ...nested]
  }
  return []
}
