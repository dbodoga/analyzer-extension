import { extractUrlFeatures, FEATURE_ORDER } from './url-features.mjs';
import { CONTRACT_ID, CONTRACT_VERSION } from './normalize-url.mjs';
import { MODEL_METADATA, predictFeatureVector } from './models/v1/url-rf-v1.mjs';

export function assertModelBinding(metadata) {
  if (metadata.contract_id !== CONTRACT_ID || metadata.contract_version !== CONTRACT_VERSION ||
      JSON.stringify(metadata.feature_order) !== JSON.stringify(FEATURE_ORDER) ||
      JSON.stringify(metadata.class_order) !== '[0,1]' ||
      typeof metadata.model_version !== 'string' || !metadata.model_version ||
      !Number.isFinite(metadata.threshold) || metadata.threshold < 0 ||
      !['threshold', 'no_alerts'].includes(metadata.threshold_mode) ||
      (metadata.threshold_mode === 'threshold' && metadata.threshold > 1) ||
      (metadata.threshold_mode === 'no_alerts' && metadata.threshold <= 1) ||
      metadata.threshold_comparison !== 'score >= threshold') {
    throw new Error('Incompatible URL model binding');
  }
}
assertModelBinding(MODEL_METADATA);

/** Local URL assessment only; no I/O, URL logging or implicit safety verdict. */
export function scoreUrl(input) {
  const extracted = extractUrlFeatures(input);
  const base = { contract_id: CONTRACT_ID, contract_version: CONTRACT_VERSION,
    model_version: MODEL_METADATA.model_version, status: extracted.status, reason: extracted.reason };
  if (extracted.status !== 'ok') return { ...base, score: null, predicted_label: null };
  const { score, predicted_label } = predictFeatureVector(extracted.feature_values);
  return {
    ...base,
    score,
    predicted_label,
    feature_values: predicted_label === 1 ? extracted.feature_values : null
  };
}
