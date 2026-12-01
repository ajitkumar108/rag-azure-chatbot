package com.example.ragazure.chat;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ChatRequest(

        @NotBlank
        @Size(max = 2000, message = "Question is too long")
        String question,

        @NotBlank
        String sessionId,

        @Size(max = 20)
        List<@Valid Message> history) {

    public record Message(
            @NotBlank String role,
            @NotBlank @Size(max = 4000) String content) {
    }
}