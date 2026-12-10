import { blobToVector, vectorToBlob } from '../store/db.js';

/**
 * Replaces the stored index with the given chunks and embedding vectors in one transaction.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {import('../ingest/loadCorpus.js').Chunk[]} chunks
 * @param {Float32Array[]} vectors Same order and length as chunks.
 * @returns {void}
 */
export function saveChunks(db, chunks, vectors) {
  const insert = db.prepare(`
    INSERT INTO chunks (
      chunk_id, doc_id, title, section_id, chunk_index, heading_number, section_path,
      team, version, date, status, is_current, source_path, text, embedding
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM chunks');
    chunks.forEach((chunk, index) => {
      insert.run(
        chunk.chunk_id,
        chunk.doc_id,
        chunk.title,
        chunk.section_id,
        chunk.chunk_index,
        chunk.heading_number,
        chunk.section_path,
        chunk.team,
        chunk.version,
        chunk.date,
        chunk.status,
        chunk.is_current ? 1 : 0,
        chunk.source_path,
        chunk.text,
        vectorToBlob(vectors[index]),
      );
    });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Reads every stored chunk with its embedding vector.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {(import('../ingest/loadCorpus.js').Chunk & { embedding: Float32Array })[]}
 */
export function loadChunks(db) {
  return db
    .prepare('SELECT * FROM chunks ORDER BY doc_id, version, section_id, chunk_index')
    .all()
    .map((row) => ({
      chunk_id: row.chunk_id,
      doc_id: row.doc_id,
      title: row.title,
      section_id: row.section_id,
      chunk_index: row.chunk_index,
      heading_number: row.heading_number,
      section_path: row.section_path,
      team: row.team,
      version: row.version,
      date: row.date,
      status: row.status,
      is_current: row.is_current === 1,
      source_path: row.source_path,
      text: row.text,
      embedding: blobToVector(row.embedding),
    }));
}
