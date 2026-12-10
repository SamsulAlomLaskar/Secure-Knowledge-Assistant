import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS chunks (
  chunk_id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  title TEXT NOT NULL,
  section_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  heading_number TEXT,
  section_path TEXT NOT NULL,
  team TEXT NOT NULL CHECK (team IN ('hr', 'finance', 'all')),
  version TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL,
  is_current INTEGER NOT NULL CHECK (is_current IN (0, 1)),
  source_path TEXT NOT NULL,
  text TEXT NOT NULL,
  embedding BLOB
);

CREATE TABLE IF NOT EXISTS api_keys (
  key_id TEXT PRIMARY KEY,
  team TEXT NOT NULL CHECK (team IN ('hr', 'finance', 'general')),
  key_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  request_id TEXT NOT NULL,
  interface TEXT NOT NULL,
  key_id TEXT,
  team TEXT,
  tool TEXT NOT NULL,
  query TEXT,
  outcome TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_scope ON chunks (team, is_current);
CREATE INDEX IF NOT EXISTS idx_chunks_section ON chunks (doc_id, section_id);
`;

/**
 * Opens the SQLite database, creating the file, folder, and tables on first use.
 * @param {string} dbPath
 * @returns {DatabaseSync}
 */
export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  return db;
}

/**
 * Converts an embedding vector to bytes for storage in a BLOB column.
 * @param {Float32Array} vector
 * @returns {Uint8Array}
 */
export function vectorToBlob(vector) {
  return new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
}

/**
 * Restores an embedding vector from the bytes read back from a BLOB column.
 * @param {Uint8Array} blob
 * @returns {Float32Array}
 */
export function blobToVector(blob) {
  const copy = blob.slice();
  return new Float32Array(copy.buffer, copy.byteOffset, copy.byteLength / Float32Array.BYTES_PER_ELEMENT);
}
