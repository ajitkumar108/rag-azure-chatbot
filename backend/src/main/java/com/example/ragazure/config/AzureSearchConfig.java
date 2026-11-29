package com.example.ragazure.config;

import com.azure.core.credential.AzureKeyCredential;
import com.azure.search.documents.indexes.SearchIndexClient;
import com.azure.search.documents.indexes.SearchIndexClientBuilder;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.ai.vectorstore.azure.AzureVectorStore;
import org.springframework.ai.vectorstore.azure.AzureVectorStore.MetadataField;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

import java.util.List;

@Configuration
public class AzureSearchConfig {

    /** Our own embedding model: same URL and header as the working PowerShell call. */
    @Bean
    @Primary
    EmbeddingModel foundryEmbeddingModel(@Value("${spring.ai.openai.base-url}") String baseUrl,
                                         @Value("${spring.ai.openai.api-key}") String apiKey,
                                         @Value("${app.embedding-model:text-embedding-3-small}") String model) {
        return new FoundryEmbeddingModel(baseUrl, apiKey, model);
    }

    @Bean
    SearchIndexClient searchIndexClient(@Value("${app.azure-search.endpoint}") String endpoint,
                                        @Value("${app.azure-search.api-key}") String apiKey) {
        return new SearchIndexClientBuilder()
                .endpoint(endpoint)
                .credential(new AzureKeyCredential(apiKey))
                .buildClient();
    }

    @Bean
    VectorStore vectorStore(SearchIndexClient searchIndexClient,
                            EmbeddingModel embeddingModel,
                            @Value("${app.azure-search.index-name}") String indexName) {
        return AzureVectorStore.builder(searchIndexClient, embeddingModel)
                .indexName(indexName)
                .initializeSchema(true)
                .filterMetadataFields(List.of(MetadataField.text("source")))
                .build();
    }
}