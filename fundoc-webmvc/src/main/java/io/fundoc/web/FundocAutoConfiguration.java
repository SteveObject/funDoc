package io.fundoc.web;

import org.springframework.beans.factory.ListableBeanFactory;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@AutoConfiguration
@ConditionalOnClass(WebMvcConfigurer.class)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@ConditionalOnProperty(prefix = "fundoc", name = "enabled", havingValue = "true")
@EnableConfigurationProperties(FundocProperties.class)
public class FundocAutoConfiguration {

    @Bean
    FundocController fundocController(FundocProperties properties, Environment environment, ListableBeanFactory beans) {
        return new FundocController(properties, new FundocSources(properties, environment, beans));
    }

    @Bean
    WebMvcConfigurer fundocResourceConfigurer() {
        return new WebMvcConfigurer() {
            @Override
            public void addResourceHandlers(ResourceHandlerRegistry registry) {
                registry.addResourceHandler("/fundoc/assets/**")
                        .addResourceLocations("classpath:/fundoc-ui/assets/");
            }
        };
    }

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass(name = "org.springdoc.core.customizers.GlobalOpenApiCustomizer")
    static class SpringdocConfiguration {

        @Bean
        GenericResponseModels fundocGenericResponseModels() {
            return new GenericResponseModels();
        }

        @Bean
        FolderAnnotations fundocFolderAnnotations() {
            return new FolderAnnotations();
        }
    }
}
