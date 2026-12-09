
export function chunkText(
    text: string,
    chunkSize = 1200,
    overlap = 200,
): string[] {
    if (chunkSize <= 0 || overlap < 0 || overlap >= chunkSize) {
        throw new Error("Invalid chunk size or overlap.");
    }

    const normalized = text.replace(/\r\n/g, "\n").trim();

    if (!normalized) return [];

    const chunks: string[] = [];
    let start = 0;

    while (start < normalized.length) {
        let end = Math.min(start + chunkSize, normalized.length);

        // Prefer breaking at a paragraph or word boundary.
        if (end < normalized.length) {
            const paragraphBreak = normalized.lastIndexOf("\n\n", end);
            const wordBreak = normalized.lastIndexOf(" ", end);
            const boundary = Math.max(paragraphBreak, wordBreak);

            if (boundary > start + chunkSize * 0.6) {
                end = boundary;
            }
        }

        const chunk = normalized.slice(start, end).trim();

        if (chunk) chunks.push(chunk);

        if (end >= normalized.length) break;

        start = Math.max(0, end - overlap);
    }

    return chunks;
}
