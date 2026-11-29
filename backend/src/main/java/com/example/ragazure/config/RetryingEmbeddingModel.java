package com.example.ragazure.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.document.Document;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.embedding.EmbeddingRequest;
import org.springframework.ai.embedding.EmbeddingResponse;
import org.springframework.ai.openai.OpenAiEmbeddingOptions;

import java.util.function.Supplier;

/**
 * Wraps the OpenAI embedding model to (1) always send the Azure deployment name we want
 * and (2) retry a few times on Azure's 404 "deployment not found" responses.
 */
public class RetryingEmbeddingModel implements EmbeddingModel {

    private static final Logger log = LoggerFactory.getLogger(RetryingEmbeddingModel.class);
    private static final int ATTEMPTS = 3;

    private final EmbeddingModel delegate;
    private final String model;

    public RetryingEmbeddingModel(EmbeddingModel delegate, String model) {
        this.delegate = delegate;
        this.model = model;
        log.info("Embedding calls will use deployment/model name: {}", model);
    }

    @Override
    public EmbeddingResponse call(EmbeddingRequest request) {
        EmbeddingRequest forced = new EmbeddingRequest(
                request.getInstructions(),
                OpenAiEmbeddingOptions.builder().model(model).build());
        return retry(() -> delegate.call(forced));
    }

    @Override
    public float[] embed(Document document) {
        return retry(() -> delegate.embed(document));
    }

    @Override
    public int dimensions() {
        return 1536; // text-embedding-3-small; avoids a call to Azure at startup
    }

    private <T> T retry(Supplier<T> action) {
        RuntimeException last = null;
        for (int i = 1; i <= ATTEMPTS; i++) {
            try {
                return action.get();
            } catch (RuntimeException e) {
                String msg = String.valueOf(e.getMessage());
                if (!msg.contains("404") && !msg.contains("DeploymentNotFound")) {
                    throw e; // only retry the 404
                }
                last = e;
                log.warn("Embedding call got 404 (model '{}'), attempt {}/{}", model, i, ATTEMPTS);
                try {
                    Thread.sleep(1000L);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    throw e;
                }
            }
        }
        throw last;
    }
}