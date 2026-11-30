# FunDoc

FunDoc 为 Spring MVC 项目提供嵌入式 OpenAPI 文档页面。三个 Starter 共用一套 Vue 3 页面。接口和数据模型支持用同一个注解声明多级目录。

## 在 Java 项目中接入

在仓库根目录执行 `mvn install`，然后在业务项目添加对应依赖。构建需要 Maven 3.9+、JDK 21 和 Node.js 20.19+ 或 22.12+。

| Spring Boot | FunDoc 依赖 | 当前基线 | 商城样例已验证的 JDK |
| --- | --- | --- | --- |
| 2 | `io.github.steveobject.fundoc:fundoc-spring-boot2-starter:0.1.0-SNAPSHOT` | Boot 2.7.18 | 8、21 |
| 3 | `io.github.steveobject.fundoc:fundoc-spring-boot3-starter:0.1.0-SNAPSHOT` | Boot 3.5.16 | 21、25 |
| 4 | `io.github.steveobject.fundoc:fundoc-spring-boot4-starter:0.1.0-SNAPSHOT` | Boot 4.0.10 | 21、25 |

在开发环境的 `application.properties` 中设置 `fundoc.enabled=true`，启动后访问 `/fundoc/`。工作台默认读取 `springdoc.api-docs.path` 指定的地址，默认值为 `/v3/api-docs`。也可以用 `fundoc.spec-url` 选择其他规范，或添加文档源。

```properties
fundoc.sources[0].name=OpenAPI 3.2
fundoc.sources[0].url=/openapi/mall-3.2.json
```

以斜杠开头的本地规范路径相对于宿主应用的公开入口。URL 导入由浏览器读取，跨域来源需要允许页面访问。

## 接入 Springdoc 分组

FunDoc 自动发现 Springdoc 发布到应用 Web 端口的 `GroupedOpenApi` 分组，在右上角的「文档源」显示 `displayName` 或分组名。分组地址跟随 `springdoc.api-docs.path`，默认是 `/v3/api-docs/{group}`。用 `springdoc.group-configs` 创建的分组也会自动出现。

```java
@Bean
GroupedOpenApi orderApis() {
    return GroupedOpenApi.builder()
            .group("orders")
            .displayName("订单接口")
            .pathsToMatch("/orders/**")
            .build();
}
```

Spring Boot 2 导入 `org.springdoc.core.GroupedOpenApi`。Spring Boot 3 和 4 导入 `org.springdoc.core.models.GroupedOpenApi`。已有分组 Bean 可以直接使用。

## 运行商城示例

在仓库根目录选择宿主版本构建。每组命令会启动一个应用，商城样例默认使用 28080 端口。

```sh
mvn -pl fundoc-example-mall -am -Pboot2 package
java -jar fundoc-example-mall/target/boot-2.7.18/fundoc-mall-boot-2.7.18.jar

mvn -pl fundoc-example-mall -am package
java -jar fundoc-example-mall/target/boot-3.5.16/fundoc-mall-boot-3.5.16.jar

mvn -pl fundoc-example-mall -am -Pboot4 package
java -jar fundoc-example-mall/target/boot-4.0.10/fundoc-mall-boot-4.0.10.jar
```

打开 [商城接口文档](http://localhost:28080/fundoc/)。左栏可切换「接口」和「数据模型」。切换右上角的文档源可以看到同一个四级菜单 **商城 → 商品管理 → 类目管理 → 新增类目**，以及当前文档 `components.schemas` 中的数据模型。

- **应用接口**读取 Springdoc 导出的 `/v3/api-docs`，目录由商城 Controller 和 DTO 上的 `@FundocFolder` 生成。运行示例时可传入 `--springdoc.api-docs.version=openapi_3_0` 或 `--springdoc.api-docs.version=openapi_3_1` 验证两个版本。
- **类目接口**和**订单接口**分别加载 Springdoc 的 `categories` 和 `orders` 分组。
- **OpenAPI 3.2**读取项目中的 [商城规范](fundoc-example-mall/src/main/resources/static/openapi/mall-3.2.json)，演示标准 Tag `parent` 和 `x-fundoc-folder` 的混合使用。

本地菜单测试可在构建后执行 `npm --prefix fundoc-ui test`。

## 在代码中声明目录

从 `io.fundoc.annotation.FundocFolder` 导入注解。路径用 `/` 分层。多个 Controller 或 DTO 可以共用一个路径常量，具有相同路径的目录会合并。

- Controller 类上的 `@FundocFolder("商城/订单管理")` 为类里的接口设置默认目录。
- 方法上的 `@FundocFolder("商城/订单管理/摘要")` 为该接口指定完整路径，优先于 Controller 的默认目录。
- DTO 类上的 `@FundocFolder("商城/订单管理")` 把该类型放进「数据模型」侧栏中的对应目录。泛型包装类也可以使用注解。

Starter 把注解导出为操作或模型上的 `x-fundoc-folder`，其他工具可以照常使用原有的 `@Tag`。FunDoc 对未声明目录的接口继续读取 Tag，3.2 使用 `parent`，3.0 和 3.1 使用 `x-fundoc-parent`。未声明目录的数据模型显示在模型导航根部。

FunDoc Starter 从 Controller 的返回类型识别泛型包装。「查询订单」返回 `ApiResult<OrderInfo>`，示例在 `data` 中显示订单。「查询订单摘要」返回 `R<OrderInfo>`，示例在 `result` 中显示同一模型。数据模型列表分别登记 `ApiResult`、`R` 和 `OrderInfo`，每个接口使用内联 `allOf` 组合响应。自定义包装类可以直接写在 Controller 的返回类型中，字段名沿用 Springdoc 生成的模型。静态 OpenAPI 3.2 样例也使用这一结构。

## 接口调试

业务项目设置 `fundoc.debug.enabled=true` 后，接口详情会显示「调试」。商城样例已开启。调试请求由当前浏览器发送，使用目标服务的登录和跨域配置。

调试时请求在上、响应在下，Body 用按钮切换 Content-Type。FunDoc 按文档源、接口和环境在浏览器本地保存最近一次成功的请求参数和 2xx 响应。重新打开调试页会自动恢复，也可以点击「恢复上次成功参数」继续编辑。请求失败或停止时会保留之前的成功记录。环境变量在参数里保留原写法，再次发送时使用当前配置解析。

用顶栏的「环境配置」添加测试、生产等环境，填写前置 URL，例如 `https://api.example.com/mall` 或同源路径 `/mall`。切换环境后，调试地址会把该前缀与当前接口路径拼接。全局 Query 与 Headers 会用于所有接口，同名接口参数优先。可以用 `{{变量名}}` 引用当前环境的变量。配置与当前选择保存在浏览器本地。

- **新增类目**。选中 `POST /categories`，在「调试」的 Body 编辑 `name`，发送后查看状态码、耗时、响应体及响应头。
- **类目事件流**。选中 `GET /categories/events`，可以在 Query 编辑 `scope`。发送后，事件面板逐条显示类型、ID 和内容，可点击「停止」取消。

请求编辑与响应读取分开实现，后续 WebSocket 可接入独立的连接和消息发送逻辑，并复用事件展示。

## 许可证

FunDoc 采用 [Apache License 2.0](LICENSE)。
