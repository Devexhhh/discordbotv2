
const OLLAMA_BASE_URL =
    process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";

export const EMBEDDING_MODEL = "nomic-embed-text";
export const EMBEDDING_DIMENSIONS = 768;

export async function generateEmbedding(text: string): Promise<number[]> {
    const input = text.trim();

    if (!input) {
        throw new Error("Cannot generate an embedding for empty text.");
    }

    const response = await fetch(`${OLLAMA_BASE_URL}/api/embed`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            model: EMBEDDING_MODEL,
            input,
        }),
        signal: AbortSignal.timeout(60_000),
    });

    if (!response.ok) {
        const details = await response.text();
        throw new Error(
            `Ollama embedding request failed (${response.status}): ${details}`,
        );
    }

    const data = (await response.json()) as {
        embeddings?: number[][];
    };

    const embedding = data.embeddings?.[0];

    if (
        !embedding ||
        embedding.length !== EMBEDDING_DIMENSIONS ||
        !embedding.every(Number.isFinite)
    ) {
        throw new Error("Ollama returned an invalid embedding vector.");
    }

    return embedding;
}

export function toVectorLiteral(embedding: number[]): string {
    if (
        embedding.length !== EMBEDDING_DIMENSIONS ||
        !embedding.every(Number.isFinite)
    ) {
        throw new Error("Invalid embedding vector.");
    }

    return `[${embedding.join(",")}]`;
}
