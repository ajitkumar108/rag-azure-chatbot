package com.example.ragazure.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.document.Document;
import org.springframework.ai.embedding.Embedding;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.embedding.EmbeddingRequest;
import org.springframework.ai.embedding.EmbeddingResponse;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Calls the Azure Foundry embeddings endpoint directly, the same way the working
 * PowerShell test does (api-key header), with a small retry on 404.
 */
public class FoundryEmbeddingModel implements EmbeddingModel {

    private static final Logger log = LoggerFactory.getLogger(FoundryEmbeddingModel.class);
    private static final int ATTEMPTS = 8;

    private final RestClient client;
    private final String url;
    private final String model;

    public FoundryEmbeddingModel(String baseUrl, String apiKey, String model) {
        this.url = baseUrl.replaceAll("/+$", "") + "/embeddings";
        this.model = model;
        this.client = RestClient.builder().defaultHeader("api-key", apiKey).build();
        log.info("Embeddings: POST {} (model '{}')", url, model);
    }

    @Override
    public EmbeddingResponse call(EmbeddingRequest request) {
        Map<String, Object> body = Map.of("model", model, "input", request.getInstructions());
        Map<?, ?> response = post(body);

        List<?> data = (List<?>) response.get("data");
        List<Embedding> out = new ArrayList<>();
        for (Object item : data) {
            Map<?, ?> m = (Map<?, ?>) item;
            List<?> vec = (List<?>) m.get("embedding");
            float[] f = new float[vec.size()];
            for (int i = 0; i < f.length; i++) {
                f[i] = ((Number) vec.get(i)).floatValue();
            }
            out.add(new Embedding(f, ((Number) m.get("index")).intValue()));
        }
        return new EmbeddingResponse(out);
    }

    @Override
    public float[] embed(Document document) {
        return embed(document.getText());
    }

    @Override
    public int dimensions() {
        return 1536; // text-embedding-3-small
    }

    private Map<?, ?> post(Map<String, Object> body) {
        for (int attempt = 1; ; attempt++) {
            try {
                return client.post().uri(url).contentType(MediaType.APPLICATION_JSON)
                        .body(body).retrieve().body(Map.class);
            } catch (RestClientResponseException e) {
                if (e.getStatusCode().value() == 404 && attempt < ATTEMPTS) {
                    log.warn("Embeddings 404, attempt {}/{}", attempt, ATTEMPTS);
                    try {
                        Thread.sleep(700L);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        throw e;
                    }
                    continue;
                }
                throw e;
            }
        }
    }
}