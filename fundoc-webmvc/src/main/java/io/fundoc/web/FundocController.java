package io.fundoc.web;

import io.swagger.v3.oas.annotations.Hidden;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Hidden
@ConditionalOnProperty(prefix = "fundoc", name = "enabled", havingValue = "true")
class FundocController {
    private final FundocSources sources;
    private final boolean debugEnabled;

    FundocController(FundocProperties properties, FundocSources sources) {
        this.sources = sources;
        this.debugEnabled = properties.getDebug().isEnabled();
    }

    @GetMapping("/fundoc")
    ResponseEntity<Void> redirectToIndex() {
        return ResponseEntity.status(HttpStatus.TEMPORARY_REDIRECT.value())
                .location(URI.create("fundoc/"))
                .build();
    }

    @GetMapping(value = "/fundoc/", produces = MediaType.TEXT_HTML_VALUE)
    ResponseEntity<Resource> index() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noCache())
                .contentType(MediaType.TEXT_HTML)
                .body(new ClassPathResource("fundoc-ui/index.html"));
    }

    @GetMapping(value = "/fundoc/config", produces = MediaType.APPLICATION_JSON_VALUE)
    Map<String, Object> config() {
        Map<String, Object> config = new LinkedHashMap<>();
        config.put("sources", sources.list());
        config.put("debugEnabled", debugEnabled);
        return config;
    }
}
