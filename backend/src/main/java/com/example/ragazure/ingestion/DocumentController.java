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

    /** Upload one file (PDF, DOCX, TXT, MD) and index it. */
    @PostMapping(consumes = "multipart/form-data")
    @ResponseStatus(HttpStatus.CREATED)
    public IngestionService.IngestResult upload(@RequestParam("file") MultipartFile file) {
        return ingestion.ingest(file);
    }

    /** Remove every chunk that came from this file name. */
    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@RequestParam("source") String source) {
        ingestion.deleteBySource(source);
    }
}
