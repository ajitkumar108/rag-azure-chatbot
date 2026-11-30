
package com.example.ragazure.ingestion;

import java.util.ArrayList;
import java.util.List;

public class RecursiveCharacterTextSplitter {

    private final int chunkSize;
    private final int chunkOverlap;

    // Separators are tried from highest to lowest logical priority.
    private static final List<String> SEPARATORS = List.of(
            "\n\n",  // Paragraph
            "\n",    // Line
            ". ",    // Sentence
            "? ",
            "! ",
            " ",     // Word
            ""       // Character (last resort)
    );

    public RecursiveCharacterTextSplitter(int chunkSize, int chunkOverlap) {

        if (chunkSize <= 0 || chunkOverlap < 0
                || chunkOverlap >= chunkSize) {
            throw new IllegalArgumentException(
                    "Chunk size must be positive and overlap must be smaller than chunk size."
            );
        }

        this.chunkSize = chunkSize;
        this.chunkOverlap = chunkOverlap;
    }

    public List<String> splitText(String text) {

        List<String> result = new ArrayList<>();

        if (text == null || text.isBlank()) {
            return result;
        }

        // Step 1: Recursively split using logical separators.
        List<String> pieces = recursiveSplit(text.strip(), 0);

        // Step 2: Merge pieces into chunks with overlap.
        StringBuilder currentChunk = new StringBuilder();

        for (String piece : pieces) {

            if (piece.isEmpty()) {
                continue;
            }

            if (currentChunk.length() + piece.length() > chunkSize) {

                if (!currentChunk.isEmpty()) {
                    result.add(currentChunk.toString().strip());
                }

                // Preserve overlapping context from the previous chunk.
                int keepLength = Math.min(
                        chunkOverlap,
                        Math.max(0, chunkSize - piece.length())
                );

                String previousText = currentChunk.toString();

                String overlap = previousText.substring(
                        Math.max(0, previousText.length() - keepLength)
                );

                currentChunk = new StringBuilder(overlap);
            }

            currentChunk.append(piece);
        }

        if (!currentChunk.isEmpty()) {
            String lastChunk = currentChunk.toString().strip();

            if (!lastChunk.isEmpty()) {
                result.add(lastChunk);
            }
        }

        return result;
    }

    private List<String> recursiveSplit(String text, int separatorIndex) {

        List<String> result = new ArrayList<>();

        if (text.isBlank()) {
            return result;
        }

        // Text already fits.
        if (text.length() <= chunkSize) {
            result.add(text);
            return result;
        }

        // Try the remaining separators in priority order.
        for (int i = separatorIndex; i < SEPARATORS.size(); i++) {

            String separator = SEPARATORS.get(i);

            if (separator.isEmpty()) {
                break;
            }

            List<String> pieces = splitPreservingSeparator(text, separator);

            // If separator was found, recursively process oversized pieces.
            if (pieces.size() > 1) {

                for (String piece : pieces) {

                    if (piece.length() <= chunkSize) {
                        result.add(piece);
                    } else {
                        result.addAll(recursiveSplit(piece, i + 1));
                    }
                }

                return result;
            }
        }

        // Last resort: split by character count.
        int step = Math.max(1, chunkSize - chunkOverlap);

        for (int start = 0; start < text.length(); start += step) {

            int end = Math.min(start + step, text.length());

            result.add(text.substring(start, end));
        }

        return result;
    }

    private List<String> splitPreservingSeparator(
            String text,
            String separator
    ) {

        List<String> pieces = new ArrayList<>();

        int start = 0;
        int index;

        while ((index = text.indexOf(separator, start)) != -1) {

            int end = index + separator.length();

            pieces.add(text.substring(start, end));

            start = end;
        }

        if (start < text.length()) {
            pieces.add(text.substring(start));
        }

        return pieces;
    }
}
