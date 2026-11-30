package example.mall;

import io.fundoc.annotation.FundocFolder;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@Tag(name = "类目管理")
@FundocFolder(CategoryController.FOLDER)
class CategoryController {
    static final String FOLDER = "商城/商品管理/类目管理";

    private final AtomicLong categoryIds = new AtomicLong();
    private final ScheduledExecutorService categoryEventScheduler;

    CategoryController(ScheduledExecutorService categoryEventScheduler) {
        this.categoryEventScheduler = categoryEventScheduler;
    }

    @PostMapping(path = "/categories", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "新增类目", description = "按名称新增一个商品类目，返回该类目的编号与名称。")
    @ApiResponse(responseCode = "201", description = "类目已创建")
    public Category createCategory(@RequestBody CreateCategoryRequest request) {
        return new Category(categoryIds.incrementAndGet(), request.name);
    }

    @GetMapping(path = "/categories/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "类目事件流", description = "分三次推送类目同步进度，推送完成后关闭连接。")
    @ApiResponse(responseCode = "200", description = "类目同步事件",
            content = @Content(mediaType = MediaType.TEXT_EVENT_STREAM_VALUE, schema = @Schema(type = "string")))
    public SseEmitter categoryEvents(@RequestParam(defaultValue = "商城") String scope) {
        SseEmitter emitter = new SseEmitter(15_000L);
        AtomicBoolean finished = new AtomicBoolean();
        emitter.onCompletion(() -> finished.set(true));
        emitter.onTimeout(() -> finished.set(true));
        emitter.onError(error -> finished.set(true));

        String[] messages = { "开始同步类目", "正在整理类目", "类目同步完成" };
        for (int index = 0; index < messages.length; index++) {
            int sequence = index + 1;
            String message = messages[index];
            categoryEventScheduler.schedule(() -> {
                if (finished.get()) {
                    return;
                }
                Map<String, Object> event = new LinkedHashMap<>();
                event.put("scope", scope);
                event.put("message", message);
                try {
                    emitter.send(SseEmitter.event().id(Integer.toString(sequence))
                            .name(sequence == messages.length ? "complete" : "progress")
                            .data(event, MediaType.APPLICATION_JSON));
                    if (sequence == messages.length) {
                        emitter.complete();
                    }
                } catch (IOException | IllegalStateException error) {
                    finished.set(true);
                }
            }, index * 900L + 100L, TimeUnit.MILLISECONDS);
        }
        return emitter;
    }

    @FundocFolder(FOLDER)
    static class CreateCategoryRequest {
        @Schema(description = "类目名称", example = "家用电器")
        public String name;
    }

    @FundocFolder(FOLDER)
    static class Category {
        @Schema(description = "类目编号", example = "1")
        public final long id;

        @Schema(description = "类目名称", example = "家用电器")
        public final String name;

        Category(long id, String name) {
            this.id = id;
            this.name = name;
        }
    }
}
