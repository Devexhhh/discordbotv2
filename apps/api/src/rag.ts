
import { retrieveRelevantChunks } from "./retrieval.js";
import { generateAnswer } from "./llm.js";

export interface RagResponse {
    answer: string;
    sources: {
        documentId: string;
        filename: string;
        chunkIndex: number;
        similarity: number;
    }[];
}

const MIN_SIMILARITY = Number(
    process.env.RAG_MIN_SIMILARITY ?? 0.53,
);

const INSUFFICIENT_INFORMATION =
    "I couldn't find enough information in this server's uploaded documents to answer that question.";

export async function answerQuestion(
    guildId: string,
    question: string,
): Promise<RagResponse> {
    // 1. Retrieve the most relevant chunks.
    const chunks = await retrieveRelevantChunks(
        guildId,
        question,
        5,
    );

    // 2. Keep only sufficiently relevant chunks.
    const relevantChunks = chunks.filter(
        (chunk) => chunk.similarity >= MIN_SIMILARITY,
    );

    // 3. If nothing is relevant, don't call the LLM.
    if (relevantChunks.length === 0) {
        return {
            answer: INSUFFICIENT_INFORMATION,
            sources: [],
        };
    }

    // 4. Construct context from relevant chunks.
    const context = relevantChunks
        .map(
            (chunk, index) =>
                `[Source ${index + 1}: ${chunk.filename}]\n${chunk.content}`,
        )
        .join("\n\n");

    // 5. Generate a grounded answer.
    const answer = await generateAnswer(question, context);

    // 6. Return the answer and supporting sources.
    return {
        answer,
        sources: relevantChunks.map((chunk) => ({
            documentId: chunk.id,
            filename: chunk.filename,
            chunkIndex: chunk.chunkIndex,
            similarity: chunk.similarity,
        })),
    };
}
