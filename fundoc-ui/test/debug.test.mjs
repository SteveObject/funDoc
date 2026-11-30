import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { automaticContentType, createRequestDraft, environmentOperationUrl, prepareRequest, previewRequestUrl, restoreRequest, snapshotRequest } from '../target/menu-test/debug-request.js'
import { exchangeStorageKey, readEventStream, readResponseBody, readSavedExchange } from '../target/menu-test/debug-response.js'
import { environmentStorageKey, readEnvironmentSettings } from '../target/menu-test/environments.js'
import { readOpenApi } from '../target/menu-test/openapi.js'

const rootUrl = 'http://127.0.0.1:28080/mall/'
const mall = JSON.parse(readFileSync(new URL(
  '../../fundoc-example-mall/src/main/resources/static/openapi/mall-3.2.json', import.meta.url), 'utf8'))
const api = readOpenApi(mall)
const draftFor = (id) => createRequestDraft(api.root, api.operations.find((operation) => operation.id === id),
  new URL('openapi/mall-3.2.json', rootUrl).href, rootUrl)

test('the mall request uses the host prefix and the declared JSON example', () => {
  const draft = draftFor('POST /categories')
  assert.equal(automaticContentType(draft), 'application/json')
  const request = prepareRequest(draft, rootUrl)
  assert.equal(request.url.href, rootUrl + 'categories')
  assert.equal(request.init.method, 'POST')
  assert.deepEqual(JSON.parse(request.init.body), { name: '家用电器' })
  assert.equal(request.init.headers.get('content-type'), 'application/json')
  draft.body = '{ invalid'
  assert.throws(() => prepareRequest(draft, rootUrl), /有效的 JSON/)
})

test('the automatic header follows a referenced request body and the selected media type', () => {
  const root = structuredClone(mall)
  root.components.requestBodies = {
    newCategory: { content: { 'application/xml': { example: '<category />' }, 'text/plain': { example: 'Category' } } },
  }
  root.paths['/categories'].post.requestBody = { $ref: '#/components/requestBodies/newCategory' }
  const operation = readOpenApi(root).operations.find((item) => item.id === 'POST /categories')
  const draft = createRequestDraft(root, operation, rootUrl, rootUrl)
  assert.deepEqual(draft.declaredContentTypes, ['application/xml', 'text/plain'])
  assert.equal(automaticContentType(draft), 'application/xml')
  assert.equal(prepareRequest(draft, rootUrl).init.body, '<category />')
  draft.contentType = 'text/plain'
  assert.equal(automaticContentType(draft), 'text/plain')
  assert.equal(prepareRequest(draft, rootUrl).init.headers.get('Content-Type'), 'text/plain')
})

test('explicit Content-Type values override the automatic one without combining values', () => {
  const draft = draftFor('POST /categories')
  const context = { globalHeaders: [{ name: 'CONTENT-TYPE', value: 'application/xml' }] }
  assert.equal(automaticContentType(draft, context), 'application/xml')
  assert.equal(prepareRequest(draft, rootUrl, context).init.headers.get('Content-Type'), 'application/xml')
  draft.headers.push({ name: 'Content-Type', value: 'text/plain' }, { name: 'content-type', value: 'application/json' })
  assert.equal(automaticContentType(draft, context), undefined)
  assert.equal(prepareRequest(draft, rootUrl, context).init.headers.get('Content-Type'), 'application/json')
})

test('SSE uses the same URL builder and declares Accept, with no GET body', () => {
  const draft = draftFor('GET /categories/events')
  assert.equal(automaticContentType(draft), undefined)
  draft.query[0].value = '家用 电器'
  draft.headers.push({name: 'X-Debug', value: 'fun-doc'})
  draft.body = 'ignored'
  const { url, init } = prepareRequest(draft, rootUrl)
  assert.equal(url.pathname, '/mall/categories/events')
  assert.equal(url.searchParams.get('scope'), '家用 电器')
  assert.equal(init.headers.get('accept'), 'text/event-stream')
  assert.equal(init.headers.has('content-type'), false)
  assert.equal(init.headers.get('x-debug'), 'fun-doc')
  assert.equal(init.body, undefined)
})

test('last successful exchanges are scoped by application, source, operation and environment', () => {
  const spec = rootUrl + 'v3/api-docs'
  const key = exchangeStorageKey(rootUrl, spec, 'POST /categories', 'test')
  assert.equal(key, `fundoc:debug-response:${JSON.stringify(['/mall/', spec, 'POST /categories', 'test'])}`)
  assert.notEqual(key, exchangeStorageKey(rootUrl, spec, 'POST /categories', 'prod'))
  assert.notEqual(key, exchangeStorageKey(rootUrl, spec, 'GET /categories/events', 'test'))
  assert.notEqual(key, exchangeStorageKey(rootUrl, spec + '?group=other', 'POST /categories', 'test'))
  assert.notEqual(key, exchangeStorageKey(new URL('/other/', rootUrl).href, spec, 'POST /categories', 'test'))

  const response = {
    status: 201, label: 'Created', elapsed: 23, headers: [['content-type', 'application/json']],
    body: { text: '{"ok":true}', bytes: 11, truncated: false },
  }
  const draft = draftFor('POST /categories')
  const request = snapshotRequest(draft, draft.url)
  assert.deepEqual(readSavedExchange(JSON.stringify({ request, response })), { request, response })
  assert.deepEqual(readSavedExchange(JSON.stringify(response)), { response })
  assert.deepEqual(readSavedExchange(JSON.stringify({ request: { body: 42 }, response })), { response })
  assert.equal(readSavedExchange(JSON.stringify({ request, response: { ...response, status: 400 } })), undefined)
  assert.equal(readSavedExchange(JSON.stringify({ ...response, body: null })), undefined)
  assert.equal(readSavedExchange('{broken'), undefined)
})

test('request snapshots restore editable fields without sharing references or pinning the default URL', () => {
  const draft = draftFor('GET /orders/{orderNo}/summary')
  const defaultUrl = draft.url
  draft.path[0].value = 'ORD-SAVED'
  draft.query = [{ name: 'tag', value: 'one' }, { name: 'tag', value: 'two' }]
  draft.headers = [{ name: 'X-Tenant', value: '{{tenant}}' }]
  const saved = snapshotRequest(draft, defaultUrl)
  draft.query[0].value = 'edited'
  draft.headers[0].value = 'edited'
  draft.path[0].value = 'edited'
  const newDefault = 'https://api.example.test/orders/{orderNo}/summary'
  restoreRequest(draft, saved, newDefault)
  assert.equal(draft.url, newDefault)
  assert.equal(draft.path[0].value, 'ORD-SAVED')
  assert.deepEqual(draft.query.map(({ value }) => value), ['one', 'two'])
  assert.equal(draft.headers[0].value, '{{tenant}}')
  draft.query[0].value = 'changed again'
  assert.equal(saved.query[0].value, 'one')

  const post = draftFor('POST /categories')
  post.url += '?source=manual'
  post.body = 'name=test'
  post.contentType = 'application/x-www-form-urlencoded'
  restoreRequest(post, snapshotRequest(post, rootUrl), newDefault)
  assert.equal(post.url, rootUrl + 'categories?source=manual')
  assert.equal(post.body, 'name=test')
  assert.equal(post.contentType, 'application/x-www-form-urlencoded')
})

test('path values are encoded and duplicate query values are retained', () => {
  const draft = draftFor('GET /categories/events')
  draft.url = rootUrl + 'categories/{categoryId}'
  draft.path = [{name: 'categoryId', value: 'a/b'}]
  draft.query = [{name:'tag',value:'a'}, {name:'tag',value:'b'}, {name:'empty',value:''}]
  const url = previewRequestUrl(draft, rootUrl)
  assert.equal(url.pathname, '/mall/categories/a%2Fb')
  assert.deepEqual(url.searchParams.getAll('tag'), ['a','b'])
  assert.equal(url.searchParams.has('empty'), false)
  draft.path[0].value = ''
  assert.throws(() => previewRequestUrl(draft, rootUrl), /路径参数/)
})

test('environment prefixes, global parameters, and typed JSON variables apply to the request', () => {
  const environment = {
    id: 'production', name: '生产环境', baseUrl: 'https://api.example.test/{{prefix}}/',
    variables: [{ name: 'prefix', value: 'gateway/v2' }, { name: 'tenant', value: 'mall' },
      { name: 'category', value: '家用"电器' }, { name: 'quantity', value: '2' }],
  }
  const draft = draftFor('POST /categories')
  draft.url = environmentOperationUrl(environment, rootUrl, '/categories/{id}')
  draft.path = [{ name: 'id', value: '{{tenant}} / 1' }]
  draft.body = '{"name":"{{category}}","quantity":{{quantity}}}'
  draft.query = [{ name: 'scope', value: '本接口' }, { name: 'tenant', value: '', required: true }]
  draft.headers = [{ name: 'X-Scope', value: 'operation' }, { name: 'X-Tenant', value: '', required: true }]
  const context = {
    environment,
    globalQuery: [{ name: 'scope', value: '{{unused}}' }, { name: 'tenant', value: '{{tenant}}' }],
    globalHeaders: [{ name: 'x-scope', value: '{{unused}}' }, { name: 'x-tenant', value: '{{tenant}}' }],
  }
  const { url, init } = prepareRequest(draft, rootUrl, context)
  assert.equal(url.href, previewRequestUrl(draft, rootUrl, context).href)
  assert.equal(url.origin, 'https://api.example.test')
  assert.equal(url.pathname, '/gateway/v2/categories/mall%20%2F%201')
  assert.equal(url.searchParams.get('scope'), '本接口')
  assert.equal(url.searchParams.get('tenant'), 'mall')
  assert.equal(init.headers.get('x-scope'), 'operation')
  assert.equal(init.headers.get('x-tenant'), 'mall')
  assert.deepEqual(JSON.parse(init.body), { name: '家用"电器', quantity: 2 })
  assert.equal(environmentOperationUrl({ ...environment, baseUrl: '/catalog' }, rootUrl, '/categories'),
    'http://127.0.0.1:28080/catalog/categories')
  assert.throws(() => prepareRequest(draft, rootUrl, { ...context, environment: undefined }), /未配置变量 tenant/)
})

test('environment settings restore active selection and separate application paths', () => {
  const persisted = {
    activeId: 'test',
    environments: [{ id: 'test', name: '测试环境', baseUrl: '/mall', variables: [{ name: 'tenant', value: '1' }] }],
    globalQuery: [{ name: 'tenant', value: '{{tenant}}' }],
    globalHeaders: [],
  }
  assert.deepEqual(readEnvironmentSettings(JSON.stringify(persisted)), persisted)
  assert.equal(readEnvironmentSettings('{ invalid').activeId, '')
  assert.equal(readEnvironmentSettings(JSON.stringify({ ...persisted, activeId: 'removed' })).activeId, '')
  assert.notEqual(environmentStorageKey(rootUrl), environmentStorageKey('http://127.0.0.1:28080/another/'))
})

test('SSE handles UTF-8 and CRLF across chunks, multiple data lines and incomplete EOF', async () => {
  const data = '\uFEFF:heartbeat\r\nid: 42\r\nevent: progress\r\ndata: 商城\r\ndata: 第二行\r\n\r\n'
    + 'data: next\r\r' + 'id: 9\u0000\ndata:\n\n' + 'data: unfinished'
  const bytes = new TextEncoder().encode(data)
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
  const events = []
  await readEventStream(stream, (event) => events.push(event))
  assert.deepEqual(events, [
    { type: 'progress', id: '42', data: '商城\n第二行' },
    { type: 'message', id: '42', data: 'next' },
    { type: 'message', id: '42', data: '' },
  ])
})

test('HTTP response body has a bounded preview', async () => {
  const bytes = new Uint8Array(1024 * 1024 + 1).fill(97)
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(bytes); controller.close() },
  })
  const response = await readResponseBody(stream)
  assert.equal(response.bytes, 1024 * 1024)
  assert.equal(response.text.length, response.bytes)
  assert.equal(response.truncated, true)
})
