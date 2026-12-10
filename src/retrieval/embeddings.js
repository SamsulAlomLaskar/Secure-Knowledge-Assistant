import { pipeline } from '@huggingface/transformers';

const BATCH_SIZE = 16;

/**
 * Local sentence-embedding model (loaded on first use). Vectors are mean-pooled and L2-normalised,
 * so cosine similarity is a plain dot product.
 */
export class Embedder {
  /**
   * @param {string} modelName
   */
  constructor(modelName) {
    this.modelName = modelName;
    this.extractor = null;
  }

  /**
   * @returns {Promise<import('@huggingface/transformers').FeatureExtractionPipeline>}
   */
  async load() {
    this.extractor ??= await pipeline('feature-extraction', this.modelName);
    return this.extractor;
  }

  /**
   * @param {string[]} texts
   * @returns {Promise<Float32Array[]>}
   */
  async embed(texts) {
    const extractor = await this.load();
    const vectors = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const batch = texts.slice(start, start + BATCH_SIZE);
      const output = await extractor(batch, { pooling: 'mean', normalize: true });
      const [rows, width] = output.dims;
      for (let row = 0; row < rows; row += 1) {
        vectors.push(output.data.slice(row * width, (row + 1) * width));
      }
    }
    return vectors;
  }
}

/**
 * Dot product of two equal-length, already normalised vectors.
 * @param {Float32Array} left
 * @param {Float32Array} right
 * @returns {number}
 */
export function dot(left, right) {
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) {
    sum += left[index] * right[index];
  }
  return sum;
}
