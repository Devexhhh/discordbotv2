
import dotenv from "dotenv";
import express from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma } from "@prisma/client";
import { prisma } from "@guildgpt/db";
import { chunkText } from "./document-utils.js";
import {
    generateEmbedding,
    toVectorLiteral,
} from "./embeddings.js";
import { retrieveRelevantChunks } from "./retrieval.js";
import { answerQuestion } from "./rag.js";

const currentDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(currentDir, "../../..");

dotenv.config({ path: resolve(rootDir, ".env") });

const app = express();
const port = Number(process.env.API_PORT ?? 4000);
const uploadDir = resolve(rootDir, "storage/uploads");
const maxFileSize = 10 * 1024 * 1024;

app.use(express.json({ limit: "1mb" }));

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: maxFileSize,
        files: 1,
    },
    fileFilter: (_req, file, callback) => {
        const extension = extname(file.originalname).toLowerCase();

        const supported =
            (extension === ".pdf" && file.mimetype === "application/pdf") ||
            (extension === ".txt" && file.mimetype === "text/plain") ||
            (extension === ".md" &&
                ["text/markdown", "text/plain", "text/x-markdown"].includes(
                    file.mimetype,
                ));

        if (!supported) {
            callback(new Error("Upload a PDF, TXT, or Markdown file."));
            return;
        }

        callback(null, true);
    },
});

app.get("/health", async (_req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;

        res.json({
            status: "ok",
            database: "connected",
            service: "guildgpt-api",
            timestamp: new Date().toISOString(),
        });
    } catch {
        res.status(503).json({
            status: "error",
            database: "disconnected",
            service: "guildgpt-api",
        });
    }
});

app.post("/guilds", async (req, res) => {
    const { discordId, name } = req.body ?? {};

    if (
        typeof discordId !== "string" ||
        !/^\d{17,20}$/.test(discordId) ||
        (name !== undefined &&
            (typeof name !== "string" || name.length > 100))
    ) {
        res.status(400).json({
            error: "Provide a valid Discord server ID and optional name.",
        });
        return;
    }

    try {
        const guild = await prisma.guild.create({
            data: {
                discordId,
                name: name?.trim() || null,
            },
        });

        res.status(201).json({ guild });
    } catch (error) {
        if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
        ) {
            res.status(409).json({
                error: "This Discord server is already registered.",
            });
            return;
        }

        console.error("Failed to create guild:", error);
        res.status(500).json({ error: "Unable to create guild." });
    }
});


app.post("/guilds/:guildId/ask", async (req, res) => {
    const guildId = req.params.guildId;
    const question = req.body?.question;

    if (typeof guildId !== "string") {
        res.status(400).json({ error: "Invalid guild ID." });
        return;
    }

    if (
        typeof question !== "string" ||
        !question.trim() ||
        question.length > 2000
    ) {
        res.status(400).json({
            error: "Provide a question of 1–2000 characters.",
        });
        return;
    }

    try {
        const guild = await prisma.guild.findUnique({
            where: { id: guildId },
            select: { id: true },
        });

        if (!guild) {
            res.status(404).json({ error: "Guild not found." });
            return;
        }

        const result = await answerQuestion(
            guildId,
            question.trim(),
        );

        res.json({
            guildId,
            question: question.trim(),
            answer: result.answer,
            sources: result.sources,
        });
    } catch (error) {
        console.error("RAG answer generation failed:", error);

        res.status(500).json({
            error: "Unable to generate an answer.",
        });
    }
});


app.post("/discord-guilds/:discordId/ask", async (req, res) => {
    const discordId = req.params.discordId;
    const question = req.body?.question;

    if (typeof discordId !== "string" || !discordId.trim()) {
        res.status(400).json({ error: "Invalid Discord guild ID." });
        return;
    }

    if (
        typeof question !== "string" ||
        !question.trim() ||
        question.length > 2000
    ) {
        res.status(400).json({
            error: "Provide a question of 1–2000 characters.",
        });
        return;
    }

    try {
        const guild = await prisma.guild.findUnique({
            where: { discordId },
            select: { id: true },
        });

        if (!guild) {
            res.status(404).json({
                error: "This Discord server is not registered with GuildGPT.",
            });
            return;
        }

        const result = await answerQuestion(
            guild.id,
            question.trim(),
        );

        res.json({
            discordId,
            question: question.trim(),
            answer: result.answer,
            sources: result.sources,
        });
    } catch (error) {
        console.error("Discord RAG answer generation failed:", error);

        res.status(500).json({
            error: "Unable to generate an answer.",
        });
    }
});


app.post(
    "/guilds/:guildId/documents",
    upload.single("file"),
    async (req, res) => {
        let storedFilePath: string | undefined;

        try {
            const guildId = req.params.guildId;

            if (typeof guildId !== "string") {
                res.status(400).json({
                    error: "Invalid guild ID.",
                });
                return;
            }
            const file = req.file;

            if (!file) {
                res.status(400).json({
                    error: 'Attach a file using the multipart field "file".',
                });
                return;
            }

            const guild = await prisma.guild.findUnique({
                where: { id: guildId },
                select: { id: true },
            });

            if (!guild) {
                res.status(404).json({ error: "Guild not found." });
                return;
            }

            let extractedText: string;

            try {
                if (file.mimetype === "application/pdf") {
                    const pdfModule = await import("pdf-parse");
                    const parsePdf = pdfModule.default;
                    const parsed = await parsePdf(file.buffer);
                    extractedText = parsed.text;
                } else {
                    extractedText = file.buffer.toString("utf8");
                }

            } catch {
                res.status(400).json({
                    error: "Could not extract text from this file.",
                });
                return;
            }

            const chunks = chunkText(extractedText);

            if (chunks.length === 0) {
                res.status(400).json({
                    error: "The file contains no extractable text.",
                });
                return;
            }

            const safeExtension = extname(file.originalname).toLowerCase();
            const storageName = `${randomUUID()}${safeExtension}`;

            await mkdir(uploadDir, { recursive: true });
            storedFilePath = resolve(uploadDir, storageName);

            await writeFile(storedFilePath, file.buffer, { flag: "wx" });

            const document = await prisma.$transaction(async (tx) => {
                const created = await tx.document.create({
                    data: {
                        guildId: guild.id,
                        filename: file.originalname,
                        mimeType: file.mimetype,
                        storagePath: `storage/uploads/${storageName}`,
                        status: "PROCESSING",
                    },
                });

                await tx.documentChunk.createMany({
                    data: chunks.map((content, chunkIndex) => ({
                        documentId: created.id,
                        chunkIndex,
                        content,
                    })),
                });

                return tx.document.update({
                    where: { id: created.id },
                    data: { status: "READY" },
                    select: {
                        id: true,
                        guildId: true,
                        filename: true,
                        status: true,
                        createdAt: true,
                        _count: { select: { chunks: true } },
                    },
                });
            });

            res.status(201).json({ document });
        } catch (error) {
            if (storedFilePath) {
                await unlink(storedFilePath).catch(() => undefined);
            }

            console.error("Document upload failed:", error);

            if (error instanceof multer.MulterError) {
                res.status(413).json({
                    error:
                        error.code === "LIMIT_FILE_SIZE"
                            ? "File exceeds the 10 MB limit."
                            : "Upload limit exceeded.",
                });
                return;
            }

            res.status(500).json({ error: "Unable to process document." });
        }
    },
);


app.post("/guilds/:guildId/embeddings/reindex", async (req, res) => {
    const guildId = req.params.guildId;

    if (typeof guildId !== "string") {
        res.status(400).json({ error: "Invalid guild ID." });
        return;
    }

    try {
        const guild = await prisma.guild.findUnique({
            where: { id: guildId },
            select: { id: true },
        });

        if (!guild) {
            res.status(404).json({ error: "Guild not found." });
            return;
        }

        const chunks = await prisma.$queryRaw<
            Array<{
                id: string;
                content: string;
            }>
        >`
        SELECT c.id, c.content
        FROM "DocumentChunk" c
        JOIN "Document" d ON d.id = c."documentId"
        WHERE d."guildId" = ${guildId}
            AND d.status = 'READY'
            AND c.embedding IS NULL
        ORDER BY c."documentId" ASC, c."chunkIndex" ASC
        LIMIT 100
        `;


        let embedded = 0;

        for (const chunk of chunks) {
            const embedding = await generateEmbedding(chunk.content);
            const vector = toVectorLiteral(embedding);

            await prisma.$executeRaw`
        UPDATE "DocumentChunk"
        SET embedding = ${vector}::vector
        WHERE id = ${chunk.id}
          AND embedding IS NULL
      `;

            embedded++;
        }

        res.json({
            guildId,
            processed: embedded,
            message: "Embedding backfill completed for this batch.",
        });
    } catch (error) {
        console.error("Embedding backfill failed:", error);

        res.status(500).json({
            error: "Unable to generate embeddings.",
        });
    }
});



app.post("/guilds/:guildId/search", async (req, res) => {
    const guildId = req.params.guildId;
    const query = req.body?.query;

    if (typeof guildId !== "string") {
        res.status(400).json({ error: "Invalid guild ID." });
        return;
    }

    if (
        typeof query !== "string" ||
        !query.trim() ||
        query.length > 2000
    ) {
        res.status(400).json({
            error: "Provide a query of 1–2000 characters.",
        });
        return;
    }

    try {
        const guild = await prisma.guild.findUnique({
            where: { id: guildId },
            select: { id: true },
        });

        if (!guild) {
            res.status(404).json({ error: "Guild not found." });
            return;
        }

        const results = await retrieveRelevantChunks(
            guildId,
            query.trim(),
        );

        res.json({
            query: query.trim(),
            results,
        });
    } catch (error) {
        console.error("Semantic search failed:", error);

        res.status(500).json({
            error: "Unable to search the knowledge base.",
        });
    }
});



app.use(
    (
        error: unknown,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
    ) => {
        if (error instanceof multer.MulterError) {
            res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
                error:
                    error.code === "LIMIT_FILE_SIZE"
                        ? "File exceeds the 10 MB limit."
                        : "Upload limit exceeded.",
            });
            return;
        }

        if (error instanceof Error && error.message.startsWith("Upload a PDF")) {
            res.status(400).json({ error: error.message });
            return;
        }

        console.error("Unhandled API error:", error);
        res.status(500).json({ error: "Internal server error." });
    },
);

const server = app.listen(port, () => {
    console.log(`GuildGPT API listening on http://localhost:${port}`);
});

async function shutdown() {
    server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
    });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
