package com.example.ragazure.ingestion;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.document.Document;
import org.springframework.ai.reader.tika.TikaDocumentReader;
import org.springframework.ai.transformer.splitter.TokenTextSplitter;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.ai.vectorstore.filter.FilterExpressionBuilder;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.ai.vectorstore.SearchRequest;

import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

@Service
public class IngestionService {

    public record IngestResult(String source, int chunks) { }

    private static final Logger log =
            LoggerFactory.getLogger(IngestionService.class);

    private static final java.util.Set<String> ALLOWED =
            java.util.Set.of("pdf", "docx", "txt", "md");

    private final VectorStore vectorStore;

    private final TokenTextSplitter splitter =
            TokenTextSplitter.builder().build();

    public IngestionService(VectorStore vectorStore) {
        this.vectorStore = vectorStore;
    }

    public IngestResult ingest(MultipartFile file, String sessionId) {

        validateSessionId(sessionId);

        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Please choose a file");
        }

        String original = StringUtils.cleanPath(
                Objects.requireNonNullElse(
                        file.getOriginalFilename(), "unnamed"));

        String ext = StringUtils.getFilenameExtension(original);

        if (ext == null || !ALLOWED.contains(ext.toLowerCase(Locale.ROOT))) {
            throw new ResponseStatusException(
                    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                    "Unsupported file type. Allowed: " + ALLOWED);
        }

        String source = safeName(original);

        byte[] bytes;

        try {
            bytes = file.getBytes();
        } catch (IOException e) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Could not read the uploaded file");
        }

        try {
            List<Document> parsed =
                    new TikaDocumentReader(
                            new ByteArrayResource(bytes)).get();

            // Add metadata to every extracted document.
            for (Document document : parsed) {
                document.getMetadata().put("source", source);
                document.getMetadata().put("sessionId", sessionId);
            }

            // Split document into chunks.
            List<Document> chunks = splitter.apply(parsed);

            if (chunks.isEmpty()) {
                throw new IllegalStateException(
                        "No readable text found. Scanned PDFs need OCR.");
            }

            // Remove only the old version belonging to this session.
            try {
                deleteBySource(source, sessionId);
            } catch (RuntimeException e) {
                log.warn("Could not remove old version of '{}': {}",
                        source, e.toString());
            }

            // Embed and upload chunks.
            vectorStore.add(chunks);

            log.info("Indexed '{}' for session '{}' as {} chunks",
                    source, sessionId, chunks.size());

            return new IngestResult(source, chunks.size());

        } catch (ResponseStatusException e) {
            throw e;
        } catch (RuntimeException e) {
            log.error("Ingestion failed for '{}'", source, e);

            throw new ResponseStatusException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "Could not process this file: " + e.getMessage());
        }
    }

/** Azure cannot delete by filter, so find the chunk ids first, then delete by id.
 *  source == null deletes the whole conversation. */
private void deleteChunks(String sessionId, String source) {
    FilterExpressionBuilder b = new FilterExpressionBuilder();
    var filter = (source == null)
            ? b.eq("sessionId", sessionId).build()
            : b.and(b.eq("sessionId", sessionId), b.eq("source", source)).build();

    Set<String> deleted = new HashSet<>();
    for (int round = 0; round < 20; round++) {
        List<Document> found = vectorStore.similaritySearch(SearchRequest.builder()
                .query(source == null ? "document" : source)
                .topK(100)
                .similarityThreshold(0.0)
                .filterExpression(filter)
                .build());
        if (found == null || found.isEmpty()) return;

        List<String> ids = found.stream()
                .map(Document::getId)
                .filter(id -> !deleted.contains(id))
                .toList();
        if (ids.isEmpty()) return;

        vectorStore.delete(ids);   // delete by id IS supported
        deleted.addAll(ids);
    }
}

    /**
     * Delete a document only when both its source and session ID match.
     */
    public void deleteBySource(String source, String sessionId) {

        validateSessionId(sessionId);

        String name = safeName(source);

        FilterExpressionBuilder builder =
                new FilterExpressionBuilder();

        var filter = builder.and(
                builder.eq("source", name),
                builder.eq("sessionId", sessionId)
        ).build();

        vectorStore.delete(filter);
    }

    private void validateSessionId(String sessionId) {
        if (sessionId == null ||
                !sessionId.matches("[A-Za-z0-9_-]{1,100}")) {

            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Invalid session ID");
        }
    }

    

    static String safeName(String name) {
        return name.replaceAll("[^A-Za-z0-9._ -]", "_");
    }
}