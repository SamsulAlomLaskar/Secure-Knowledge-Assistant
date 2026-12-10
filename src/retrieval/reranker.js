import { AutoModelForSequenceClassification, AutoTokenizer } from '@huggingface/transformers';

const MAX_LENGTH = 512;

/**
 * Local cross-encoder that scores how well each passage answers a query (loaded on first use).
 */
export class Reranker {
  /**
   * @param {string} modelName
   */
  constructor(modelName) {
    this.modelName = modelName;
    this.tokenizer = null;
    this.model = null;
  }

  /**
   * @returns {Promise<void>}
   */
  async load() {
    this.tokenizer ??= await AutoTokenizer.from_pretrained(this.modelName);
    this.model ??= await AutoModelForSequenceClassification.from_pretrained(this.modelName);
  }

  /**
   * Returns one relevance score per passage, in the same order. Higher is more relevant.
   * @param {string} query
   * @param {string[]} passages
   * @returns {Promise<number[]>}
   */
  async score(query, passages) {
    if (passages.length === 0) {
      return [];
    }
    await this.load();
    const inputs = this.tokenizer(new Array(passages.length).fill(query), {
      text_pair: passages,
      padding: true,
      truncation: true,
      max_length: MAX_LENGTH,
    });
    const { logits } = await this.model(inputs);
    return Array.from(logits.data);
  }
}
