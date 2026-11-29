package com.example.ragazure.chat;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * The frontend sends the question plus the recent conversation, so the backend stays stateless.
 */
public record ChatRequest(
        @NotBlank @Size(max = 2000, message = "Question is too long (max 2000 characters)") String question,
        @Size(max = 20) List<@Valid Message> history) {

    /** role is "user" or "assistant". */
    public record Message(@NotBlank String role, @NotBlank @Size(max = 4000) String content) { }
}
