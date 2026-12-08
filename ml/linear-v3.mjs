import { charNgrams } from './url-features-v3.mjs';
import { TERMS, IDF_F32, COEF_F64, SUBLINEAR_TF_F32, INTERCEPT } from './models/v3/linear-data.mjs';

function decodeArray(base64, width) {
  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (width === 4) return Float32Array.from({ length: bytes.length / width }, (_, index) => view.getFloat32(index * width, true));
  return Float64Array.from({ length: bytes.length / width }, (_, index) => view.getFloat64(index * width, true));
}

export function createLinearScorer(expectedTerms) {
  const terms = new Map(TERMS.split('\n').map((term, id) => [term, id]));
  const idf = decodeArray(IDF_F32, 4), weights = decodeArray(COEF_F64, 8), tf = decodeArray(SUBLINEAR_TF_F32, 4);
  if (terms.size !== expectedTerms || idf.length !== expectedTerms || weights.length !== expectedTerms) {
    throw new Error('Incompatible v3 TF-IDF vocabulary');
  }
  return fields => {
    const counts = new Map();
    for (const term of charNgrams(fields)) {
      const id = terms.get(term);
      if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    // scipy CSR uses feature-index order; TF-IDF weights and normalized values are float32.
    const indices = [...counts.keys()].sort((a, b) => a - b);
    let normSquared = 0;
    for (const id of indices) {
      const value = Math.fround(tf[counts.get(id)] * idf[id]);
      counts.set(id, value);
      normSquared += Math.fround(value * value);
    }
    let dot = 0;
    if (normSquared > 0) {
      const norm = Math.sqrt(normSquared);
      for (const id of indices) dot += Math.fround(counts.get(id) / norm) * weights[id];
    }
    return 1 / (1 + Math.exp(-(dot + INTERCEPT)));
  };
}
