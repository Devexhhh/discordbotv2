-- Change embedding dimensions to match Ollama's nomic-embed-text model.
-- Clear any old embeddings but preserve all document chunks.
ALTER TABLE "DocumentChunk"
  ALTER COLUMN embedding TYPE vector(768)
  USING NULL;
