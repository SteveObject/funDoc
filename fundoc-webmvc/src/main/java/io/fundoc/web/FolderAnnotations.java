package io.fundoc.web;

import com.fasterxml.jackson.databind.JavaType;
import io.fundoc.annotation.FundocFolder;
import io.swagger.v3.core.converter.AnnotatedType;
import io.swagger.v3.core.converter.ModelConverter;
import io.swagger.v3.core.converter.ModelConverterContext;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.media.Schema;
import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Type;
import java.util.Arrays;
import java.util.Iterator;
import java.util.stream.Collectors;
import org.springdoc.core.customizers.GlobalOperationCustomizer;
import org.springframework.core.ResolvableType;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.web.method.HandlerMethod;

final class FolderAnnotations implements GlobalOperationCustomizer, ModelConverter {

    private static final String FOLDER = "x-fundoc-folder";
    private static final String SCHEMAS = "#/components/schemas/";

    @Override
    public Operation customize(Operation operation, HandlerMethod handler) {
        String folder = folderOn(handler.getMethod());
        if (folder.isEmpty()) {
            folder = folderOn(handler.getBeanType());
        }
        if (!folder.isEmpty()) {
            operation.addExtension(FOLDER, folder);
        }
        return operation;
    }

    @Override
    public Schema resolve(AnnotatedType type, ModelConverterContext context, Iterator<ModelConverter> chain) {
        if (!chain.hasNext()) {
            return null;
        }
        Schema<?> schema = chain.next().resolve(type, context, chain);
        if (schema == null || type == null || type.getType() == null) {
            return schema;
        }
        Type javaType = type.getType();
        Class<?> model = javaType instanceof JavaType
                ? ((JavaType) javaType).getRawClass() : ResolvableType.forType(javaType).toClass();
        String ref = schema.get$ref();
        Schema<?> definition = ref != null && ref.startsWith(SCHEMAS)
                ? context.getDefinedModels().get(ref.substring(SCHEMAS.length())) : schema;
        if (definition != null) {
            addModelFolder(definition, model);
        }
        return schema;
    }

    static void addModelFolder(Schema<?> schema, Class<?> model) {
        String folder = folderOn(model);
        if (!folder.isEmpty()) {
            schema.addExtension(FOLDER, folder);
        }
    }

    private static String folderOn(AnnotatedElement element) {
        FundocFolder annotation = AnnotatedElementUtils.findMergedAnnotation(element, FundocFolder.class);
        if (annotation == null) {
            return "";
        }
        return Arrays.stream(annotation.value().split("/"))
                .map(String::trim)
                .filter(segment -> !segment.isEmpty())
                .collect(Collectors.joining("/"));
    }
}
