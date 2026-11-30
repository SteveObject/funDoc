import { readRequestSnapshot } from './debug-request.js'
import type { RequestSnapshot } from './debug-request.js'
import { asObject } from './openapi.js'

export interface StreamEvent {
  type: string
  id: string
  data: string
}

export interface DebugResponse {
  status: number
  label: string
  headers: [string, string][]
  elapsed: number
  body?: { text: string; bytes: number; truncated: boolean }
  events?: (StreamEvent & { number: number; elapsed: number })[]
}

export interface SuccessfulExchange {
  request?: RequestSnapshot
  response: DebugResponse
}

export function exchangeStorageKey(applicationUrl: string, specUrl: string, operationId: string, environmentId: string) {
  return `fundoc:debug-response:${JSON.stringify([new URL(applicationUrl).pathname, specUrl, operationId, environmentId])}`
}

function readResponse(value: unknown): DebugResponse | undefined {
  const response = asObject(value) as Partial<DebugResponse> | undefined
  if (typeof response?.status !== 'number' || !isSuccessfulResponse(response.status)
    || typeof response.label !== 'string' || !Number.isFinite(response.elapsed)
    || !Array.isArray(response.headers) || !response.headers.every((entry) =>
      Array.isArray(entry) && entry.length === 2 && entry.every((part) => typeof part === 'string'))) return undefined

  const body = asObject(response.body)
  const { events } = response
  if (events !== undefined) {
    if (!Array.isArray(events) || !events.every((event) =>
      event && typeof event.type === 'string' && typeof event.id === 'string' && typeof event.data === 'string'
      && Number.isInteger(event.number) && Number.isFinite(event.elapsed))) return undefined
  } else if (typeof body?.text !== 'string' || !Number.isFinite(body.bytes) || typeof body.truncated !== 'boolean') {
    return undefined
  }
  return response as DebugResponse
}

export function readSavedExchange(value: string | null): SuccessfulExchange | undefined {
  if (!value) return undefined
  try {
    const cached = asObject(JSON.parse(value))
    if (!cached) return undefined
    // Earlier versions stored the response directly under the same key.
    const response = readResponse(Object.hasOwn(cached, 'response') ? cached.response : cached)
    if (!response) return undefined
    const request = readRequestSnapshot(cached.request)
    return request ? { request, response } : { response }
  } catch {
    return undefined
  }
}

export function isSuccessfulResponse(status: number): boolean {
  return Number.isInteger(status) && status >= 200 && status < 300
}

const maxEventLength = 256 * 1024
const maxBodyBytes = 1024 * 1024

class EventStreamParser {
  private line = ''
  private skipLineFeed = false
  private eventType = ''
  private id = ''
  private data: string[] = []
  private dataLength = 0

  constructor(private readonly onEvent: (event: StreamEvent) => void) {}

  push(text: string) {
    if (!text) return
    let start = this.skipLineFeed && text[0] === '\n' ? 1 : 0
    const boundaries = /\r\n|[\r\n]/g
    boundaries.lastIndex = start
    this.skipLineFeed = text.endsWith('\r')
    for (const match of text.matchAll(boundaries)) {
      this.processLine(this.line + text.slice(start, match.index))
      this.line = ''
      start = match.index + match[0].length
    }
    this.line += text.slice(start)
    this.checkLength(this.line.length)
  }

  private checkLength(length: number) {
    if (length > maxEventLength) throw new Error('SSE 单条事件超过显示上限。')
  }

  private processLine(line: string) {
    this.checkLength(line.length)
    if (line === '') {
      if (this.data.length) {
        this.onEvent({ type: this.eventType || 'message', id: this.id, data: this.data.join('\n') })
      }
      this.data = []
      this.dataLength = 0
      this.eventType = ''
      return
    }
    if (line.startsWith(':')) return
    const separator = line.indexOf(':')
    const field = separator === -1 ? line : line.slice(0, separator)
    const value = separator === -1 ? '' : line.slice(separator + 1).replace(/^ /, '')
    switch (field) {
      case 'event':
        this.eventType = value
        break
      case 'data':
        this.dataLength += value.length + 1
        this.checkLength(this.dataLength)
        this.data.push(value)
        break
      case 'id':
        if (!value.includes('\0')) this.id = value
        break
    }
  }
}

export async function readEventStream(
  stream: ReadableStream<Uint8Array>,
  onEvent: (event: StreamEvent) => void,
): Promise<void> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  const parser = new EventStreamParser(onEvent)
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        parser.push(decoder.decode())
        return
      }
      parser.push(decoder.decode(value, { stream: true }))
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    throw error
  } finally {
    reader.releaseLock()
  }
}

export async function readResponseBody(stream: ReadableStream<Uint8Array> | null) {
  if (!stream) return { text: '', bytes: 0, truncated: false }
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  const chunks: string[] = []
  let bytes = 0
  let truncated = false
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      const chunk = value.subarray(0, maxBodyBytes - bytes)
      chunks.push(decoder.decode(chunk, { stream: true }))
      bytes += chunk.byteLength
      if (chunk.byteLength < value.byteLength) {
        truncated = true
        await reader.cancel()
        break
      }
    }
    chunks.push(decoder.decode())
    return { text: chunks.join(''), bytes, truncated }
  } finally {
    reader.releaseLock()
  }
}
