
import { prisma } from "@guildgpt/db";
import {
    generateEmbedding,
    toVectorLiteral,
} from "./embeddings.js";

export interface RetrievedChunk {
    id: string;
    content: string;
    filename: string;
    chunkIndex: number;
    similarity: number;
}

export async function retrieveRelevantChunks(
    guildId: string,
    query: string,
    limit = 5,
): Promise<RetrievedChunk[]> {
    const embedding = await generateEmbedding(query);
    const vector = toVectorLiteral(embedding);

    const results = await prisma.$queryRaw<RetrievedChunk[]>`
    SELECT
      c.id,
      c.content,
      d.filename,
      c."chunkIndex",
      (1 - (c.embedding <=> ${vector}::vector))::float8 AS similarity
    FROM "DocumentChunk" c
    JOIN "Document" d ON d.id = c."documentId"
    WHERE d."guildId" = ${guildId}
      AND d.status = 'READY'
      AND c.embedding IS NOT NULL
    ORDER BY c.embedding <=> ${vector}::vector
    LIMIT ${limit}
  `;

    return results;
}
