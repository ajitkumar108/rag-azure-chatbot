package com.example.ragazure.ingestion;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/documents")
public class DocumentController {

    private final IngestionService ingestion;

    public DocumentController(IngestionService ingestion) {
        this.ingestion = ingestion;
    }

    @PostMapping(consumes = "multipart/form-data")
    @ResponseStatus(HttpStatus.CREATED)
    public IngestionService.IngestResult upload(
            @RequestParam("file") MultipartFile file,
            @RequestParam("sessionId") String sessionId) {

        return ingestion.ingest(file, sessionId);
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            @RequestParam("source") String source,
            @RequestParam("sessionId") String sessionId) {

        ingestion.deleteBySource(source, sessionId);
    }
}