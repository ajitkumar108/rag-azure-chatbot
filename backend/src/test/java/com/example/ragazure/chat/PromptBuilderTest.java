package com.example.ragazure.chat;

import org.junit.jupiter.api.Test;
import org.springframework.ai.document.Document;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class PromptBuilderTest {

    @Test
    void numbersContextBlocksAndIncludesSourceAndQuestion() {
        List<Document> hits = List.of(
                new Document("Leave policy is 24 days.", Map.of("source", "hr.pdf")),
                new Document("Notice period is 60 days.", Map.of("source", "contract.docx")));

        String prompt = PromptBuilder.userPrompt(List.of(), hits, "How many leave days?");

        assertThat(prompt)
                .contains("[1] (file: hr.pdf)")
                .contains("[2] (file: contract.docx)")
                .contains("Leave policy is 24 days.")
                .endsWith("QUESTION: How many leave days?");
    }

    @Test
    void includesPreviousConversationWhenPresent() {
        List<ChatRequest.Message> history = List.of(
                new ChatRequest.Message("user", "What is the leave policy?"),
                new ChatRequest.Message("assistant", "24 days a year."));

        String prompt = PromptBuilder.userPrompt(history, List.of(new Document("x")), "And for sick leave?");

        assertThat(prompt)
                .contains("User: What is the leave policy?")
                .contains("Assistant: 24 days a year.");
    }

    @Test
    void curlyBracesInDocumentsAreKeptAsPlainText() {
        List<Document> hits = List.of(new Document("config = {\"a\": 1}", Map.of("source", "c.txt")));

        assertThat(PromptBuilder.userPrompt(null, hits, "q")).contains("{\"a\": 1}");
    }
}
