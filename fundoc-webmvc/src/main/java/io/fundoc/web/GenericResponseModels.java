package io.fundoc.web;

import io.swagger.v3.core.converter.AnnotatedType;
import io.swagger.v3.core.converter.ModelConverters;
import io.swagger.v3.core.converter.ResolvedSchema;
import io.swagger.v3.core.util.Json;
import io.swagger.v3.core.util.Json31;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.media.ComposedSchema;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.ObjectSchema;
import io.swagger.v3.oas.models.media.Schema;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import org.springdoc.core.customizers.GlobalOpenApiCustomizer;
import org.springdoc.core.customizers.GlobalOperationCustomizer;
import org.springframework.core.GenericTypeResolver;
import org.springframework.core.ResolvableType;
import org.springframework.http.HttpEntity;
import org.springframework.http.ResponseEntity;
import org.springframework.web.method.HandlerMethod;

final class GenericResponseModels implements GlobalOperationCustomizer, GlobalOpenApiCustomizer {

    private static final String RETURN_TYPE = "x-fundoc-internal-controller-return-type";
    private static final String SCHEMAS = "#/components/schemas/";

    @Override
    public Operation customize(Operation operation, HandlerMethod handler) {
        Type type = GenericTypeResolver.resolveType(handler.getMethod().getGenericReturnType(), handler.getBeanType());
        ResolvableType resolved = ResolvableType.forType(type);
        Class<?> returnClass = resolved.toClass();
        if (returnClass == HttpEntity.class || returnClass == ResponseEntity.class) {
            resolved = resolved.getGeneric(0);
        }
        Class<?> wrapper = resolved.toClass();
        if (resolved.getType() instanceof ParameterizedType && !resolved.hasUnresolvableGenerics()
                && !Collection.class.isAssignableFrom(wrapper) && !Map.class.isAssignableFrom(wrapper)) {
            if (operation.getExtensions() == null || !operation.getExtensions().containsKey(RETURN_TYPE)) {
                // Springdoc does not pass the HandlerMethod to the document customizer.
                operation.addExtension(RETURN_TYPE, resolved);
            }
        }
        return operation;
    }

    @Override
    public void customise(OpenAPI openApi) {
        if (openApi.getPaths() == null) {
            return;
        }
        boolean openApi31 = openApi.getOpenapi() != null && openApi.getOpenapi().startsWith("3.1.");
        ModelConverters converters = ModelConverters.getInstance(openApi31);
        Map<String, Schema> schemas = openApi.getComponents() == null ? null : openApi.getComponents().getSchemas();
        Map<String, WrapperModel> wrappers = new HashMap<>();
        Set<String> aliases = new LinkedHashSet<>();
        openApi.getPaths().values().forEach(path -> path.readOperations().forEach(operation -> {
            if (operation.getExtensions() == null || !(operation.getExtensions().get(RETURN_TYPE) instanceof ResolvableType)) {
                return;
            }
            ResolvableType type = (ResolvableType) operation.getExtensions().remove(RETURN_TYPE);
            if (operation.getExtensions().isEmpty()) {
                operation.setExtensions(null);
            }
            if (schemas != null && operation.getResponses() != null) {
                composeResponses(operation, type, converters, schemas, wrappers, aliases);
            }
        }));

        if (!aliases.isEmpty()) {
            String document = openApi31 ? Json31.pretty(openApi) : Json.pretty(openApi);
            if (document != null) {
                aliases.removeIf(name -> document.contains("\"" + SCHEMAS + name + "\""));
                aliases.forEach(schemas::remove);
            }
        }
    }

    private void composeResponses(Operation operation, ResolvableType type, ModelConverters converters,
            Map<String, Schema> schemas, Map<String, WrapperModel> wrappers, Set<String> aliases) {
        String concreteName = componentName(resolve(converters, type.getType()).schema);
        Schema<?> concrete = schemas.get(concreteName);
        if (concrete == null || concrete.getProperties() == null || concrete.getProperties().isEmpty()) {
            return;
        }
        Class<?> wrapper = type.toClass();
        ResolvedSchema raw = resolve(converters, wrapper);
        String baseName = componentName(raw.schema);
        Schema<?> template = raw.referencedSchemas.get(baseName);
        if (template == null || template.getProperties() == null || baseName.equals(concreteName)) {
            return;
        }

        operation.getResponses().forEach((code, response) -> {
            if ((code.matches("2[0-9]{2}") || "2XX".equals(code)) && response.getContent() != null) {
                response.getContent().values().forEach(media -> {
                    Schema<?> responseSchema = media.getSchema();
                    if (concreteName.equals(componentName(responseSchema)) && isPlainReference(responseSchema)) {
                        compose(media, wrapper, baseName, template, concreteName, concrete, schemas, wrappers, aliases);
                    }
                });
            }
        });
    }

    private void compose(MediaType media, Class<?> wrapper, String baseName, Schema<?> template, String concreteName,
            Schema<?> concrete, Map<String, Schema> schemas, Map<String, WrapperModel> wrappers, Set<String> aliases) {
        WrapperModel model = wrappers.get(baseName);
        if (model == null) {
            if (schemas.containsKey(baseName)) {
                return;
            }
            model = new WrapperModel(wrapper, template);
            wrappers.put(baseName, model);
            schemas.put(baseName, model.schema);
        } else if (!model.type.equals(wrapper)) {
            return;
        }

        model.retainCommonProperties(template, concrete);
        ComposedSchema composed = new ComposedSchema();
        composed.addAllOfItem(new Schema<>().$ref(SCHEMAS + baseName));
        composed.addAllOfItem(concrete);
        media.setSchema(composed);
        aliases.add(concreteName);
    }

    private static ResolvedSchema resolve(ModelConverters converters, Type type) {
        return converters.resolveAsResolvedSchema(new AnnotatedType(type).resolveAsRef(true));
    }

    private static String componentName(Schema<?> schema) {
        String ref = schema == null ? null : schema.get$ref();
        return ref != null && ref.startsWith(SCHEMAS) ? ref.substring(SCHEMAS.length()) : null;
    }

    private static boolean isPlainReference(Schema<?> schema) {
        return schema.equals(new Schema<>().specVersion(schema.getSpecVersion()).$ref(schema.get$ref()));
    }

    private static final class WrapperModel {
        private final Class<?> type;
        private final Schema<Object> schema;

        private WrapperModel(Class<?> type, Schema<?> template) {
            this.type = type;
            this.schema = new ObjectSchema().description(template.getDescription());
            FolderAnnotations.addModelFolder(schema, type);
        }

        private void retainCommonProperties(Schema<?> template, Schema<?> concrete) {
            template.getProperties().forEach((name, property) -> {
                Schema<?> shared = schema.getProperties() == null
                        ? property : schema.getProperties().getOrDefault(name, property);
                if (property.equals(shared) && property.equals(concrete.getProperties().get(name))) {
                    schema.addProperty(name, property);
                } else {
                    schema.addProperty(name, new Schema<>().description(property.getDescription()));
                }
            });
        }
    }
}
