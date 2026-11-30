package example.mall;

import io.fundoc.annotation.FundocFolder;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "订单管理")
@FundocFolder(OrderController.FOLDER)
class OrderController {
    static final String FOLDER = "商城/订单管理";
    private static final String RESPONSE_FOLDER = "通用/响应包装";

    @GetMapping(path = "/orders/{orderNo}", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getOrder", summary = "查询订单")
    @ApiResponse(responseCode = "200", description = "订单详情")
    public ApiResult<OrderInfo> getOrder(
            @PathVariable("orderNo") @Parameter(description = "订单编号", example = "ORD-111222") String orderNo) {
        return new ApiResult<>(0, "success", new OrderInfo(orderNo, "xxx"));
    }

    @GetMapping("/orders/{orderNo}/summary")
    @FundocFolder(FOLDER + "/摘要")
    @Operation(operationId = "getOrderSummary", summary = "查询订单摘要")
    @ApiResponse(responseCode = "200", description = "订单摘要")
    public R<OrderInfo> getOrderSummary(
            @PathVariable("orderNo") @Parameter(description = "订单编号", example = "ORD-111222") String orderNo) {
        return new R<>(200, "OK", new OrderInfo(orderNo, "xxx"));
    }

    @Schema(description = "通用响应包装")
    @FundocFolder(RESPONSE_FOLDER)
    static class ApiResult<T> {
        @Schema(description = "业务状态码", example = "0")
        public final int code;

        @Schema(description = "响应消息", example = "success")
        public final String msg;

        @Schema(description = "业务数据")
        public final T data;

        ApiResult(int code, String msg, T data) {
            this.code = code;
            this.msg = msg;
            this.data = data;
        }
    }

    @Schema(description = "订单摘要响应包装")
    @FundocFolder(RESPONSE_FOLDER)
    static class R<T> {
        @Schema(description = "业务状态码", example = "200")
        public final int status;

        @Schema(description = "响应消息", example = "OK")
        public final String message;

        @Schema(description = "摘要数据")
        public final T result;

        R(int status, String message, T result) {
            this.status = status;
            this.message = message;
            this.result = result;
        }
    }

    @Schema(name = "OrderInfo", description = "订单信息")
    @FundocFolder(FOLDER)
    static class OrderInfo {
        @Schema(description = "订单编号", example = "ORD-111222")
        public final String orderNo;

        @Schema(description = "商品名称", example = "xxx")
        public final String prodcutName;

        OrderInfo(String orderNo, String prodcutName) {
            this.orderNo = orderNo;
            this.prodcutName = prodcutName;
        }
    }
}
