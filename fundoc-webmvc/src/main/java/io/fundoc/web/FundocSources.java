package io.fundoc.web;

import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.BeanFactoryUtils;
import org.springframework.beans.factory.ListableBeanFactory;
import org.springframework.core.env.Environment;
import org.springframework.util.ClassUtils;
import org.springframework.util.ReflectionUtils;
import org.springframework.util.StringUtils;
import org.springframework.web.util.UriUtils;

final class FundocSources {
    private static final String DEFAULT_RESOURCE = "org.springdoc.webmvc.api.OpenApiWebMvcResource";
    private static final String GROUP_RESOURCE = "org.springdoc.webmvc.api.MultipleOpenApiWebMvcResource";
    private static final String GROUP_TYPE = "org.springdoc.core.models.GroupedOpenApi";
    private static final String LEGACY_GROUP_TYPE = "org.springdoc.core.GroupedOpenApi";

    private final FundocProperties properties;
    private final ListableBeanFactory beans;
    private final String docsPath;

    FundocSources(FundocProperties properties, Environment environment, ListableBeanFactory beans) {
        this.properties = properties;
        this.beans = beans;
        this.docsPath = environment.getProperty("springdoc.api-docs.path", "/v3/api-docs");
    }

    List<FundocProperties.Source> list() {
        Map<String, FundocProperties.Source> sources = new LinkedHashMap<>();
        String specUrl = properties.getSpecUrl();
        Class<?> defaultResource = findType(DEFAULT_RESOURCE);
        if (StringUtils.hasText(specUrl)) {
            sources.put(specUrl, new FundocProperties.Source("应用接口", specUrl));
        } else if (defaultResource == null || hasResource(defaultResource)) {
            sources.put(docsPath, new FundocProperties.Source("应用接口", docsPath));
        }

        addGroupedSources(sources);
        for (FundocProperties.Source source : properties.getSources()) {
            if (StringUtils.hasText(source.getUrl())) {
                sources.put(source.getUrl(), source);
            }
        }
        return new ArrayList<>(sources.values());
    }

    private void addGroupedSources(Map<String, FundocProperties.Source> sources) {
        if (!hasResource(findType(GROUP_RESOURCE))) {
            return;
        }
        // Springdoc 2 moved GroupedOpenApi to the models package.
        Class<?> groupType = findType(GROUP_TYPE);
        if (groupType == null) {
            groupType = findType(LEGACY_GROUP_TYPE);
        }
        if (groupType == null) {
            return;
        }
        Method groupGetter = ReflectionUtils.findMethod(groupType, "getGroup");
        Method displayNameGetter = ReflectionUtils.findMethod(groupType, "getDisplayName");
        if (groupGetter == null) {
            return;
        }

        for (Object bean : BeanFactoryUtils.beansOfTypeIncludingAncestors(beans, groupType, false, false).values()) {
            String group = (String) ReflectionUtils.invokeMethod(groupGetter, bean);
            if (!StringUtils.hasText(group)) {
                continue;
            }
            String displayName = displayNameGetter == null ? null : (String) ReflectionUtils.invokeMethod(displayNameGetter, bean);
            String url = docsPath + "/" + UriUtils.encodePathSegment(group, StandardCharsets.UTF_8);
            String label = StringUtils.hasText(displayName) ? displayName : group;
            sources.putIfAbsent(url, new FundocProperties.Source(label, url));
        }
    }

    private boolean hasResource(Class<?> type) {
        return type != null && BeanFactoryUtils.beanNamesForTypeIncludingAncestors(beans, type, false, false).length > 0;
    }

    private static Class<?> findType(String name) {
        try {
            return ClassUtils.forName(name, FundocSources.class.getClassLoader());
        } catch (ClassNotFoundException ignored) {
            return null;
        }
    }
}
