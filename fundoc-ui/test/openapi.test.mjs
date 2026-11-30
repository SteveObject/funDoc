import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { findBreadcrumb, formatMediaExample, operationRequestHeaders, readOpenApi, searchFolders, searchModelTree } from '../target/menu-test/openapi.js'

const mallUrl = new URL('../../fundoc-example-mall/src/main/resources/static/openapi/mall-3.2.json', import.meta.url)
const mall = JSON.parse(readFileSync(mallUrl, 'utf8'))
const operationId = 'POST /categories'
const mallBreadcrumb = ['商城', '商品管理', '类目管理']

test('request header documentation derives media types and resolves operation overrides', () => {
  const document = structuredClone(mall)
  const path = document.paths['/categories']
  path.parameters = [{ name: 'X-Mall-Region', in: 'header', schema: { type: 'string' }, example: 'default' }]
  path.post.parameters = [
    { name: 'x-mall-region', in: 'header', required: true, description: '商城区域', schema: { type: 'string' }, example: 'east' },
    { name: 'Content-Type', in: 'header', example: 'ignored' },
    { name: 'search', in: 'query', example: 'filter' },
  ]
  const parsed = readOpenApi(document)
  const operation = parsed.operations.find((item) => item.id === operationId)
  const headers = operationRequestHeaders(parsed.root, operation)
  assert.deepEqual(headers.map(({ name, required, value }) => [name, required, value]), [
    ['Content-Type', true, 'application/json'],
    ['Accept', false, 'application/json'],
    ['x-mall-region', true, 'east'],
  ])
  const sse = parsed.operations.find((item) => item.id === 'GET /categories/events')
  assert.deepEqual(operationRequestHeaders(parsed.root, sse).map(({ name, value }) => [name, value]), [
    ['Accept', 'text/event-stream'],
  ])
})

test('request and response media can produce JSON examples from referenced fields', () => {
  const operation = mall.paths['/categories'].post
  const type = 'application/json'
  const request = { schema: operation.requestBody.content[type].schema }
  assert.deepEqual(JSON.parse(formatMediaExample(mall, request, type)), { name: '家用电器' })
  assert.deepEqual(JSON.parse(formatMediaExample(mall, operation.responses['201'].content[type], type)), {
    id: 1,
    name: '家用电器',
  })
})

test('media examples take precedence over generated data, including falsy values', () => {
  const root = { components: { examples: { nullExample: { value: null } } } }
  const media = {
    schema: { type: 'integer', example: 2 },
    examples: { reference: { $ref: '#/components/examples/nullExample' } },
  }
  assert.equal(formatMediaExample(root, media, 'application/json'), 'null')
  assert.equal(formatMediaExample(root, { ...media, example: false }, 'application/problem+json'), 'false')
  assert.equal(formatMediaExample(root, { schema: { type: 'string' } }, 'text/event-stream'), undefined)
  assert.equal(formatMediaExample(root, { schema: { type: 'string', example: 'raw text' } }, 'text/plain'), 'raw text')
})

test('inline responses combine different wrappers with the same payload model', () => {
  const document = structuredClone(mall)
  const parsed = readOpenApi(document)
  assert.deepEqual(parsed.models.map(({ name }) => name), ['CreateCategoryRequest', 'ApiResult', 'R', 'OrderInfo', 'Category'])

  const media = document.paths['/orders/{orderNo}'].get.responses['200'].content['application/json']
  const order = { orderNo: 'ORD-111222', prodcutName: 'xxx' }
  assert.deepEqual(JSON.parse(formatMediaExample(document, media, 'application/json')), {
    code: 0, msg: 'success', data: order,
  })

  const summary = document.paths['/orders/{orderNo}/summary'].get.responses['200'].content['application/json']
  assert.deepEqual(JSON.parse(formatMediaExample(document, summary, '*/*')), {
    status: 200, message: 'OK', result: order,
  })

  media.schema.allOf[1].properties.data = { type: 'array', items: { $ref: '#/components/schemas/OrderInfo' } }
  assert.deepEqual(JSON.parse(formatMediaExample(document, media, 'application/json')), {
    code: 0, msg: 'success', data: [order],
  })
})

test('OpenAPI 3.2 uses the native parent chain', () => {
  const document = structuredClone(mall)
  document.tags[1]['x-fundoc-parent'] = '类目管理'
  const parsed = readOpenApi(document)
  assert.deepEqual(parsed.warnings, [])
  assert.deepEqual(findBreadcrumb(parsed.folders, operationId), mallBreadcrumb)
  assert.equal(parsed.folders[0].children[0].children[0].items[0].summary, '新增类目')
  assert.deepEqual(findBreadcrumb(searchFolders(parsed.folders, '/categories'), operationId), mallBreadcrumb)
})

test('explicit operation folders share common paths and take priority over tags', () => {
  const document = structuredClone(mall)
  const categories = document.paths['/categories'].post
  categories['x-fundoc-folder'] = '商城 / 商品管理 / 配置'
  document.paths['/orders/{orderNo}/summary'].get['x-fundoc-folder'] = '商城/订单管理/配置'
  document.paths['/categories/events'].get['x-fundoc-folder'] = '商城/商品管理/配置'

  const parsed = readOpenApi(document)
  assert.deepEqual(parsed.folders.map(({ label }) => label), ['商城'])
  assert.deepEqual(findBreadcrumb(parsed.folders, operationId), ['商城', '商品管理', '配置'])
  assert.deepEqual(findBreadcrumb(parsed.folders, 'GET /categories/events'), ['商城', '商品管理', '配置'])
  assert.deepEqual(findBreadcrumb(parsed.folders, 'GET /orders/{orderNo}'), ['商城', '订单管理'])
  assert.deepEqual(findBreadcrumb(parsed.folders, 'GET /orders/{orderNo}/summary'), ['商城', '订单管理', '配置'])
})

for (const version of ['3.0.3', '3.1.0']) {
  test(`OpenAPI ${version} reads the same hierarchy through x-fundoc-parent`, () => {
    const document = structuredClone(mall)
    document.openapi = version
    for (const tag of document.tags) {
      if (tag.parent) tag['x-fundoc-parent'] = tag.parent
    }
    document.tags[1].parent = '类目管理'
    const parsed = readOpenApi(document)
    assert.deepEqual(parsed.warnings, [])
    assert.deepEqual(findBreadcrumb(parsed.folders, operationId), mallBreadcrumb)
  })
}

test('cyclic and missing parents leave their operations available', () => {
  const document = structuredClone(mall)
  document.tags[0].parent = '商品管理'
  document.tags[2].parent = '未知目录'
  const parsed = readOpenApi(document)
  assert.equal(parsed.warnings.length, 2)
  assert.deepEqual(findBreadcrumb(parsed.folders, operationId), ['类目管理'])
});

test('models come from components.schemas independently of operations', () => {
  const document = structuredClone(mall)
  document.paths = {}
  document.components.schemas.AllValues = true
  document.components.schemas.NoValues = false
  document.components.schemas.Invalid = null
  const parsed = readOpenApi(document)
  assert.deepEqual(parsed.operations, [])
  assert.deepEqual(parsed.models.map((model) => model.name), ['CreateCategoryRequest', 'ApiResult', 'R', 'OrderInfo', 'Category', 'AllValues', 'NoValues'])
  assert.equal(parsed.models.find((model) => model.name === 'NoValues').schema, false)
  assert.deepEqual(parsed.modelTree.items.map(({ name }) => name), ['AllValues', 'NoValues'])
  const order = searchModelTree(parsed.modelTree, '订单信息')
  assert.deepEqual(order.children[0].children[0].items.map(({ name }) => name), ['OrderInfo'])
  const shared = searchModelTree(parsed.modelTree, '响应包装')
  assert.deepEqual(shared.children[0].children[0].items.map(({ name }) => name), ['ApiResult', 'R'])
  assert.deepEqual(readOpenApi({ openapi: '3.0.3', paths: {} }).models, [])
})
