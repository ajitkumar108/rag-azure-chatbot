package com.example.ragazure.ingestion;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.document.Document;
import org.springframework.ai.reader.tika.TikaDocumentReader;
import org.springframework.ai.transformer.splitter.TokenTextSplitter;
import org.springframework.ai.vectorstore.SearchRequest;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.ai.vectorstore.filter.FilterExpressionBuilder;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

/**
 * Ingestion pipeline:
 *   file -> Tika (extract text) -> tag with "source" -> split into chunks
 *        -> VectorStore.add (embeds each chunk and uploads it to Azure AI Search)
 */
@Service
public class IngestionService {

    public record IngestResult(String source, int chunks) { }

    private static final Logger log = LoggerFactory.getLogger(IngestionService.class);
    private static final Set<String> ALLOWED = Set.of("pdf", "docx", "txt", "md");

    private final VectorStore vectorStore;
    private final TokenTextSplitter splitter = TokenTextSplitter.builder().build(); // ~800 tokens per chunk

    public IngestionService(VectorStore vectorStore) {
        this.vectorStore = vectorStore;
    }

    public IngestResult ingest(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Please choose a file");
        }
        String original = StringUtils.cleanPath(Objects.requireNonNullElse(file.getOriginalFilename(), "unnamed"));
        String ext = StringUtils.getFilenameExtension(original);
        if (ext == null || !ALLOWED.contains(ext.toLowerCase(Locale.ROOT))) {
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                    "Unsupported file type. Allowed: " + ALLOWED);
        }
        String source = safeName(original);

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not read the uploaded file");
        }

        try {
            List<Document> parsed = new TikaDocumentReader(new ByteArrayResource(bytes)).get();
            for (Document d : parsed) {
                d.getMetadata().put("source", source);
            }

            List<Document> chunks = splitter.apply(parsed); // chunks keep the metadata
            if (chunks.isEmpty()) {
                throw new IllegalStateException("No readable text found (scanned PDFs need OCR)");
            }

            // Re-uploading the same file replaces the old version instead of duplicating it.
            // If the cleanup fails, we still index the new version.
            try {
                deleteBySource(source);
            } catch (RuntimeException e) {
                log.warn("Could not remove old version of '{}': {}", source, e.toString());
            }

            vectorStore.add(chunks);
            log.info("Indexed '{}' as {} chunks", source, chunks.size());
            return new IngestResult(source, chunks.size());

        } catch (ResponseStatusException e) {
            throw e;
        } catch (RuntimeException e) {
            log.warn("Ingestion failed for '{}': {}", source, e.toString(), e);
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Could not process this file: " + e.getMessage());
        }
    }

    /**
     * Removes every chunk that came from this file.
     * Azure's store can't delete by filter, so we find the chunk IDs with a search and delete by ID.
     */
    public void deleteBySource(String source) {
        String name = safeName(source);
        FilterExpressionBuilder b = new FilterExpressionBuilder();
        Set<String> deleted = new HashSet<>();

        for (int round = 0; round < 20; round++) {
            List<Document> found = vectorStore.similaritySearch(SearchRequest.builder()
                    .query(name)
                    .topK(100)
                    .similarityThreshold(0.0)
                    .filterExpression(b.eq("source", name).build())
                    .build());
            if (found == null || found.isEmpty()) {
                return;
            }
            List<String> ids = found.stream()
                    .map(Document::getId)
                    .filter(id -> !deleted.contains(id))
                    .toList();
            if (ids.isEmpty()) {
                return;
            }
            vectorStore.delete(ids);
            deleted.addAll(ids);
        }
    }

    /** Keeps only safe characters so the name can be used inside an Azure filter expression. */
    static String safeName(String name) {
        return name.replaceAll("[^A-Za-z0-9._ -]", "_");
    }
}