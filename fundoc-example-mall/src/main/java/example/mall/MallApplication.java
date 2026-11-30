package example.mall;

import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.info.Info;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
@OpenAPIDefinition(
        info = @Info(title = "商城 API", version = "1.0.0", description = "商城商品与类目管理接口"))
public class MallApplication {
    public static void main(String[] args) {
        SpringApplication.run(MallApplication.class, args);
    }

    @Bean(destroyMethod = "shutdownNow")
    ScheduledExecutorService categoryEventScheduler() {
        return Executors.newSingleThreadScheduledExecutor();
    }
}
