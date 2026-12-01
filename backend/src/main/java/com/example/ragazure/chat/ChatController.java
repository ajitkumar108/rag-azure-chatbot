package com.example.ragazure.chat;

import jakarta.validation.Valid;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.web.bind.annotation.*;
import reactor.core.publisher.Flux;

import java.util.Map;

@RestController
@RequestMapping("/api/chat")
public class ChatController {

    private static final Logger log =
            LoggerFactory.getLogger(ChatController.class);

    private final RagService rag;

    public ChatController(RagService rag) {
        this.rag = rag;
    }

    @PostMapping(
            value = "/stream",
            produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<ServerSentEvent<Object>> stream(
            @Valid @RequestBody ChatRequest req) {

        return Flux.defer(() -> {

            RagService.RagResult result = rag.ask(
                    req.question(),
                    req.sessionId(),
                    req.history());

            Flux<ServerSentEvent<Object>> sources =
                    Flux.just(
                            ServerSentEvent.<Object>builder()
                                    .event("sources")
                                    .data(result.sources())
                                    .build());

            Flux<ServerSentEvent<Object>> tokens =
                    result.tokens().map(token ->
                            ServerSentEvent.<Object>builder()
                                    .event("token")
                                    .data(Map.of("t", token))
                                    .build());

            Flux<ServerSentEvent<Object>> done =
                    Flux.just(
                            ServerSentEvent.<Object>builder()
                                    .event("done")
                                    .data(Map.of("ok", true))
                                    .build());

            return Flux.concat(sources, tokens, done);

        }).onErrorResume(e -> {
            log.error("Chat stream failed", e);

            return Flux.just(
                    ServerSentEvent.<Object>builder()
                            .event("error")
                            .data(Map.of(
                                    "message",
                                    "The AI service is unavailable right now. Please try again."))
                            .build());
        });
    }
}