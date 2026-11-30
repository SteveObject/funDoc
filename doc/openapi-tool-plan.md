# FunDoc Spring Boot Starter 方案

FunDoc 是面向 Java 项目的 OpenAPI 3 文档与调试工作台。业务项目引入与 Spring Boot 版本匹配的 Starter，在开发或测试环境启用后，即可从应用自身打开界面，浏览多级接口目录并调试 HTTP 和 SSE。集成方式参考 Knife4j，接口树和请求、响应的操作流程参考 ApiPost。三条 Starter 共用 FunDoc 的界面与交互。[Knife4j](https://doc.xiaominfo.com/) · [ApiPost API 调试](https://wiki.apipost.cn/docs/http/debug/) · [ApiPost 环境管理](https://wiki.apipost.cn/docs/http/environment-variables/)

## Spring Boot 集成与兼容范围

首版计划提供三个 Spring MVC Starter。使用者选择一个依赖，已有 Controller 可以直接用于文档生成。WebFlux 需要单独做 Starter 适配，它与浏览器调试 SSE 的能力可以独立交付。

| 依赖名 | 首批验证的 Spring Boot 版本 | JDK 验收矩阵 | 默认的规范生成依赖 |
| --- | --- | --- | --- |
| `fundoc-spring-boot2-starter` | 2.7.18 | 8、21。[Boot 2.7.18 要求](https://docs.spring.io/spring-boot/docs/2.7.18/reference/html/getting-started.html#getting-started.system-requirements) | springdoc 1.8.x，`springdoc-openapi-webmvc-core` |
| `fundoc-spring-boot3-starter` | 支持 JDK 25 的 3.5.x 补丁版本 | 17、21、25。[Boot 3.5 要求](https://docs.spring.io/spring-boot/3.5/system-requirements.html) | 与 3.5.x 匹配的 springdoc 2.x，`springdoc-openapi-starter-webmvc-api` |
| `fundoc-spring-boot4-starter` | 4.0.x | 17、21、25。[Boot 4.0 要求](https://docs.spring.io/spring-boot/4.0/system-requirements.html) | springdoc 3.0.x，`springdoc-openapi-starter-webmvc-api` |

这张表是首批验证目标。Boot 2.6 及更早版本、Boot 3.0–3.4、Boot 4.1 及更新版本按实际项目需求扩展。正式兼容矩阵列出跑过集成测试的 Boot、JDK、springdoc 组合。例如 springdoc 官方矩阵给 Boot 3.2、3.5 和 Boot 4.0、4.1 分别列出了不同的版本范围，扩展时通过 Maven `dependencyManagement` 或 Gradle 约束选择对应版本，必要时为差异较大的组合增加适配模块。[Boot 2.7 文档](https://docs.spring.io/spring-boot/docs/2.7.x/reference/htmlsingle/) · [Boot 3 迁移指南](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide) · [Boot 4 迁移指南](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide) · [springdoc 1.x](https://springdoc.org/v1/) · [springdoc 2.x 兼容矩阵](https://springdoc.org/v2/faq.html) · [springdoc 3.x 兼容文档](https://springdoc.org/index.html)

### 项目结构与接入

- **`fundoc-ui`** 用 Vue 3、TypeScript 和 Vite 构建一次，产物封装为 Maven 资源 JAR。应用运行时由 Starter 提供本地静态资源，浏览器即可使用。[Vue TypeScript 指南](https://vuejs.org/guide/typescript/overview)
- **三个 Starter** 分别负责自动配置、静态资源映射、页面启动配置和对应的 springdoc 依赖。默认读取应用的 `/v3/api-docs`，兼容配置后的规范路径及 `GroupedOpenApi` 分组。规范生成和泛型增强的 Java 类型留在各自的适配层。Boot 2 使用 Servlet 的 `javax` 命名空间，Boot 3、4 使用 `jakarta`，Boot 4 的 JSON 兼容性单独验证。[Boot 3 迁移指南](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide) · [Boot 4 迁移指南](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide)
- **统一访问方式** 使用 `/fundoc/` 提供工作台，`/fundoc/config` 提供文档源和调试开关。接口菜单由各文档源的 OpenAPI Tag 生成。页面资源、配置和接口深链接适配应用的 context path 及网关公开路径前缀。应用已有 springdoc 时沿用其文档和分组设置，验证对齐后的依赖版本。
- **部署配置** 用 `fundoc.enabled` 控制 UI 与配置路由，用 `fundoc.debug.enabled` 控制调试入口，两项默认关闭。宿主应用继续管理访问权限，按环境配置对应的 springdoc 文档端点。已有 Spring Security 的项目用现有规则保护页面、配置和文档路由。

接入示例使用 Boot 3，依赖名见上表，坐标在发布前确定。以本地开发环境为例，引入对应依赖，在 `application-dev.yml` 添加以下配置，用 `dev` profile 启动，访问 `http://localhost:8080/fundoc/`。

```yaml
fundoc:
  enabled: true
  debug:
    enabled: true
```

### OpenAPI 文档版本

- **直接读取**。三条 Starter 共享浏览器端解析逻辑，都可以读取项目提供的 OpenAPI 3.2 JSON/YAML。首版验收 3.0、3.1、3.2 的常用 HTTP 文档结构和相应的 Tag 字段，并按文档版本处理 Schema。[OpenAPI 3.0.4](https://spec.openapis.org/oas/v3.0.4.html) · [OpenAPI 3.1.2](https://spec.openapis.org/oas/v3.1.2.html) · [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1.html)
- **从 Java 自动生成**。工作台默认读取本应用的 `/v3/api-docs`。已核对的 springdoc 1.8.0、2.10.1 和 3.2.1 均只提供 OpenAPI 3.0 和 3.1 的生成选项。沿用生成器输出的版本，通过 `x-fundoc-parent` 得到同样的目录结构。原生 3.2 文档可以通过独立的规范 URL 或文件提供。[springdoc 1.8.0 配置源码](https://github.com/springdoc/springdoc-openapi/blob/v1.8.0/springdoc-openapi-common/src/main/java/org/springdoc/core/SpringDocConfigProperties.java#L1283-L1291) · [springdoc 2.10.1 配置源码](https://github.com/springdoc/springdoc-openapi/blob/v2.10.1/springdoc-openapi-starter-common/src/main/java/org/springdoc/core/properties/SpringDocConfigProperties.java#L1656-L1664) · [springdoc 3.2.1 配置](https://springdoc.org/index.html#properties)

文档内的循环引用按需展开，缺失引用给出位置，跨文件引用可先打包成单文件。刷新失败时保留上次成功读取的规范。

## 多级接口菜单

**首版从 OpenAPI Tag 构建文件夹树。** 顶栏切换服务或 OpenAPI 分组，左栏按当前文档的 Tag 展开目录。每个 Tag 是一个文件夹，接口用标准的 `Operation.tags` 归入对应文件夹。父子关系决定目录深度，能在同一个服务中混用两级、三级和四级节点。以下示例把接口计为最后一级。

```text
商城
└── 商品管理
    └── 类目管理
        └── POST 新增类目
```

OpenAPI 3.2 的 `Tag.parent` 指向同一文档中上一级 Tag 的 `name`。每个 Tag 可指定一个父级，父级也可以继续指向上一级，规范未设固定深度。接口使用 `Operation.tags` 引用“类目管理”，在页面上成为第四级。OpenAPI 3.0 和 3.1 使用 FunDoc 的 `x-fundoc-parent` 表达同一关系。两种写法最终使用同一棵树，3.2 优先读取原生 `parent`。[OpenAPI 3.0 Tag](https://spec.openapis.org/oas/v3.0.4.html#tag-object) · [OpenAPI 3.1 Tag](https://spec.openapis.org/oas/v3.1.2.html#tag-object) · [OpenAPI 3.2 Tag](https://spec.openapis.org/oas/v3.2.1.html#tag-object)

以下是一份可以独立导入的 OpenAPI 3.2 示例。

```json
{
  "openapi": "3.2.1",
  "info": { "title": "商城 API", "version": "1.0.0" },
  "tags": [
    { "name": "商城" },
    { "name": "商品管理", "parent": "商城" },
    { "name": "类目管理", "parent": "商品管理" }
  ],
  "paths": {
    "/categories": {
      "post": {
        "summary": "新增类目",
        "tags": ["类目管理"],
        "responses": { "201": { "description": "类目已创建" } }
      }
    }
  }
}
```

### Spring Boot 中声明目录

当 springdoc 生成 OpenAPI 3.0 或 3.1 时，在已有的 `@OpenAPIDefinition` 中用 Swagger 注解定义 `x-fundoc-parent`，在 Controller 或接口方法上用 `@Tag` 关联。项目也可以通过现有的 `OpenAPI` Bean 或 springdoc 定制器用 Java 代码生成这些 Tag。两种写法都以导出的 OpenAPI 为准，并验证默认和 `GroupedOpenApi` 文档都保留父 Tag 及扩展。[Swagger 注解](https://github.com/swagger-api/swagger-core/wiki/Swagger-2.X---Annotations) · [springdoc Java 定制方式](https://springdoc.org/faq.html)

```java
@OpenAPIDefinition(tags = {
    @Tag(name = "商城"),
    @Tag(name = "商品管理", extensions = @Extension(properties =
        @ExtensionProperty(name = "x-fundoc-parent", value = "商城"))),
    @Tag(name = "类目管理", extensions = @Extension(properties =
        @ExtensionProperty(name = "x-fundoc-parent", value = "商品管理")))
})
@Configuration
class ApiDocumentationConfig {}
```

新增类目的 Controller 或方法使用 `@Tag(name = "类目管理")`。已有 `@OpenAPIDefinition` 时在原定义里补充目录 Tag。

### 菜单回退与定位

- 没有父 Tag 的标签显示在第一层。接口引用了未在顶层声明的 Tag 时，仍按 Tag 名分组。没有任何 Tag 的接口归入“未分组”。
- 父 Tag 缺失、引用成环或 Tag 名重复时显示诊断。受影响的标签按平面分组展示，仍能打开其中的接口。
- 接口身份使用「文档源 ID + Method + Path」。同一接口可出现在多个 Tag 下，共用详情链接和调试草稿。搜索按接口去重，点击后自动展开对应分支。

## HTTP、SSE 与 WebSocket 调试

### HTTP

选择接口后从文档填入示例，调试页编辑 Path、Query、Headers、Body 和认证。支持 JSON、纯文本、URL 编码表单及 multipart 文件上传。保留环境切换、Base URL、变量引用、请求预览以及 API Key、Basic、Bearer。对跨环境切换和同名接口隔离草稿，凭据仅保存在当前会话，并绑定环境和目标 Origin。

调试默认由浏览器向当前应用或配置的环境发送。展示状态码、耗时、可读的响应头、格式化内容，区分 HTTP 错误响应和连接错误。调试与文档加载都遵守浏览器 CORS 及应用的登录、CSRF 规则。若后续需要网关或代理，可复用已有的固定服务路由。[Fetch 标准](https://fetch.spec.whatwg.org/) · [浏览器 CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)

### SSE

将 SSE 纳入首版联调目标。文档中声明 `text/event-stream` 时推荐 SSE 模式。规范遗漏声明时允许手动选择，同样以实际响应的 Content-Type 判断是否按事件流解析。

- 用 `fetch` 和响应流增量读取，复用 HTTP 请求构建，覆盖需要 Bearer Header 的 GET，以及发送 JSON Body 后返回 SSE 的 POST。MVC 验收样例用 `SseEmitter` 提供事件。
- 按 SSE 文本格式解析 UTF-8，处理跨分块的数据、空行分隔、多行 `data`、`event`、`id`、`retry` 及注释心跳。响应区实时显示连接状态、首条事件耗时、时间、事件类型与内容，支持文本和 JSON 两种查看方式。
- 提供停止和清空，限制保留的事件数，关闭调试会话时取消读取。首版由用户主动重连。后续若增加按 `Last-Event-ID` 续接，先覆盖支持续接的 GET 流，并单独定义 POST 重试行为。
- 验收时通过应用直连和常用反向代理分别验证，确认第一条事件在连接关闭前可见，适配流式传输所需的代理缓冲与空闲超时设置。[WHATWG SSE 格式和行为](https://html.spec.whatwg.org/multipage/server-sent-events.html) · [Spring MVC 异步请求](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-async.html)

### WebSocket 扩展

暂将需求里的 `wc` 按 WebSocket（WS）理解。工作台统一管理连接状态、取消和带时间戳的消息。HTTP、SSE 共用请求编辑器，WebSocket 后续增加握手配置、消息发送区和双向消息日志，再确定连接信息与消息 Schema 的文档来源。

## 泛型数据模型

**建议支持实际类型已确定的 Java 泛型。** 重点是让 `Result<UserVO>`、`Result<List<UserVO>>`、`Result<PageResult<UserVO>>` 在生成的 OpenAPI 中保留正确的字段类型。前端按 Schema 和 `$ref` 展示请求模型、响应模型及示例。Java 导出时把具体的类型组合解析为实际 Schema，外部规范也可以用同样的结构展示。[OpenAPI 3.1 Schema](https://spec.openapis.org/oas/v3.1.2.html#schema-object)

| 方案 | 适用场景 | 采用方式 |
| --- | --- | --- |
| 直接使用 springdoc 的解析结果 | Controller 请求或响应签名中声明了完整参数，例如 `ResponseEntity<Result<UserVO>>` | 首选。用样例核验生成的 Schema 和实际 JSON，再决定是否增强。 |
| 在生成阶段补泛型解析 | 父类、接口、嵌套封装等场景存在可解析的类型，但生成结果退化成了 `object` | 在对应适配层从实际 Controller 的方法声明和实现类解析类型绑定，再调用匹配版本的 springdoc 或 swagger-core Schema 解析能力。只修补明确可定位的内容，尊重项目显式指定的 Schema。 |
| 显式声明模型 | 返回原始类型 `Result`、签名为 `Object`，或由全局 `ResponseBodyAdvice` 包装响应 | 允许项目明确声明实际响应模型或为特定接口登记包装规则。类型无法确定时保留已知字段并在文档中提示。 |

增强前先验证 springdoc 本身的输出。按 Spring 的方法返回值和实现类解析继承关系中的类型变量，保留嵌套类型、数组元素和 Map 值。只拆除 `ResponseEntity` 这一类 HTTP 传输包装，`Result<T>` 等业务 JSON 包装保留。生成组件时使用完整类型签名与上下文区分不同参数组合，避免 `Result<UserVO>` 和 `Result<OrderVO>` 共享错误的组件引用。循环结构用 `$ref` 引用，模型名称与已有组件冲突时生成可复现的唯一名称。[Spring ResolvableType](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/core/ResolvableType.html) · [swagger-core 模型转换](https://github.com/swagger-api/swagger-core/wiki/Swagger-2.X---Extensions)

优先用项目自有的 `PageResult<T>` 作为分页验收样例。比如 `Result<PageResult<UserVO>>` 的 `data.records` 在文档中显示为 `UserVO` 数组，能展开到 `id` 等字段。若业务直接返回 Spring Data 的 `Page<T>`，以实际使用的序列化形态为准验证字段和元素类型。SSE 的单条事件类型可以用明确声明的事件数据模型做后续增强，与流的解码和展示独立验证。

## 界面设计

| 区域 | 布局和视觉 |
| --- | --- |
| 顶栏 | 左侧放产品名、文档源和搜索。右侧放环境选择及导入入口，调试时持续显示当前环境。 |
| 左侧导航 | 浅灰蓝底色，文件夹和接口用缩进及节点图标区分，支持拖动改变宽度。选中行用浅色背景与左侧强调线标记，Method 保留颜色和文字。 |
| 文档区 | 以接口标题、Method 和 Path 为视觉锚点，参数表与 Schema 使用可展开的结构。桌面端右侧展示可折叠示例，窄屏时并入正文。 |
| 调试区 | 请求地址和发送按钮固定在调试区顶部。宽屏左右展示请求和响应，窄屏上下排列。SSE 用事件列表与事件详情显示持续更新的响应。 |

采用石板灰文字、低对比度分隔线和靛蓝主操作色，Path 和 JSON 使用等宽字。使用键盘可以展开树、切换接口和搜索。重点评审四层目录、长路径、表格和 Schema 嵌套、持续接收事件四种高密度场景。先用真实接口样本画工作台原型，实施时通过浏览器验证桌面和窄屏的操作节奏。视觉方案可参考 OpenAI 的前端设计指引。[OpenAI 前端设计指引](https://developers.openai.com/api/docs/guides/frontend-prompt)

## 实施顺序与验收

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| 1. Starter 接入 | 三个 MVC 样例项目、一份 UI 产物、自动配置和文档源发现 | 按 JDK 矩阵启动业务样例，访问 `/fundoc/`。默认、自定义规范路径及分组可打开。在 context path、网关前缀及 Spring Security 场景中验证请求路径和权限。 |
| 2. 文档工作台 | 多级菜单、全局搜索、参数和模型展示 | 验证三个 Starter 的默认与分组文档可导出 Tag 扩展，并与原生 OpenAPI 3.2 的 `parent` 导入样本生成同样的四级菜单。搜索能定位深层节点，非法父链接可回退。验收文档内引用及 `Result<T>`、嵌套分页、继承绑定、同名 DTO、原始类型的实际输出。 |
| 3. HTTP 与 SSE | 环境与认证配置、HTTP 调试、事件流调试 | 验证文件上传、跨环境草稿和凭据隔离。用认证 GET 与 JSON POST 的 SSE 样例验证增量显示、多行数据、跨分块 UTF-8、停止和有界缓存。 |
| 后续 | WebSocket、规范变更对比、响应契约校验、请求预设 | 按实际项目补齐 Boot 次版本及 WebFlux。独立验证新协议与契约功能。 |

实际使用的 Boot 次版本决定首批测试矩阵。可用一组现有 Controller 及其导出的 Tag 验证四级菜单，再用项目的响应包装类、分页类和 Controller 签名验证泛型解析。
