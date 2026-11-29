package com.example.ragazure.chat;

import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.document.Document;
import org.springframework.ai.vectorstore.SearchRequest;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import reactor.core.publisher.Flux;

import java.util.ArrayList;
import java.util.List;

/**
 * The RAG loop:
 *   1. Retrieve - find the chunks in Azure AI Search most similar to the question.
 *   2. Augment  - put them in the prompt as numbered context.
 *   3. Generate - GPT-4o mini streams an answer that uses only that context.
 */
@Service
public class RagService {

    public record Source(int index, String source, String snippet, Double score) { }

    public record RagResult(List<Source> sources, Flux<String> tokens) { }

    static final String NOT_FOUND =
            "I couldn't find anything relevant in the uploaded documents. "
          + "Try rephrasing, or upload a document that covers this topic.";

    private final ChatClient chatClient;
    private final VectorStore vectorStore;
    private final int topK;
    private final double similarityThreshold;
    private final int historyTurns;

    public RagService(ChatClient.Builder chatClientBuilder,
                      VectorStore vectorStore,
                      @Value("${app.rag.top-k}") int topK,
                      @Value("${app.rag.similarity-threshold}") double similarityThreshold,
                      @Value("${app.rag.history-turns}") int historyTurns) {
        this.chatClient = chatClientBuilder.build();
        this.vectorStore = vectorStore;
        this.topK = topK;
        this.similarityThreshold = similarityThreshold;
        this.historyTurns = historyTurns;
    }

    public RagResult ask(String question, List<ChatRequest.Message> history) {
        List<Document> hits = retrieve(question);

        if (hits.isEmpty()) {
            return new RagResult(List.of(), Flux.just(NOT_FOUND));
        }

        String prompt = PromptBuilder.userPrompt(lastN(history), hits, question);

        // Explicit Message objects (not .user(String)): .user(String) is treated as a template,
        // and "{" or "}" inside document text would break it.
        Flux<String> tokens = chatClient.prompt()
                .messages(new SystemMessage(PromptBuilder.SYSTEM_PROMPT), new UserMessage(prompt))
                .stream()
                .content();

        return new RagResult(toSources(hits), tokens);
    }

    private List<Document> retrieve(String question) {
        SearchRequest request = SearchRequest.builder()
                .query(question)
                .topK(topK)
                .similarityThreshold(similarityThreshold)
                .build();
        List<Document> result = vectorStore.similaritySearch(request);
        return result == null ? List.of() : result;
    }

    private List<ChatRequest.Message> lastN(List<ChatRequest.Message> history) {
        if (history == null || history.isEmpty()) {
            return List.of();
        }
        int from = Math.max(0, history.size() - historyTurns);
        return history.subList(from, history.size());
    }

    private static List<Source> toSources(List<Document> hits) {
        List<Source> out = new ArrayList<>();
        for (int i = 0; i < hits.size(); i++) {
            Document d = hits.get(i);
            out.add(new Source(
                    i + 1,
                    String.valueOf(d.getMetadata().getOrDefault("source", "unknown")),
                    PromptBuilder.truncate(d.getText(), 300),
                    d.getScore()));
        }
        return out;
    }
}
