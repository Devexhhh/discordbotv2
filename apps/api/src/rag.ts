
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

export async function answerQuestion(
    guildId: string,
    question: string,
): Promise<RagResponse> {
    // 1. Retrieve relevant document chunks.
    const chunks = await retrieveRelevantChunks(
        guildId,
        question,
        5,
    );

    // 2. Handle cases where no documents are available.
    if (chunks.length === 0) {
        return {
            answer:
                "I couldn't find any relevant information in this server's uploaded documents.",
            sources: [],
        };
    }

    // 3. Prepare the context for the LLM.
    const context = chunks
        .map(
            (chunk, index) =>
                `[Source ${index + 1}: ${chunk.filename}]\n${chunk.content}`,
        )
        .join("\n\n");

    // 4. Generate an answer using the retrieved context.
    const answer = await generateAnswer(question, context);

    // 5. Return the answer and its sources.
    return {
        answer,
        sources: chunks.map((chunk) => ({
            documentId: chunk.id,
            filename: chunk.filename,
            chunkIndex: chunk.chunkIndex,
            similarity: chunk.similarity,
        })),
    };
}
