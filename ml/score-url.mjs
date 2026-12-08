import { createUrlCoreV2Extractor, FEATURE_ORDER_V2, FROZEN_PSL_SHA256 } from './url-features-v2.mjs';
import { createUrlCoreV3Extractor, EXTRA_FEATURES } from './url-features-v3.mjs';
import { classifyUrlScore, validThresholds } from './score-levels.mjs';
import { createLinearScorer } from './linear-v3.mjs';
import { treeProbabilities } from './models/v3/lightgbm.mjs';
import { PSL_TEXT, RISK, MODEL_BINDING as meta } from './models/v3/suffix-data.mjs';

const initializationStart = performance.now();
const order = [...FEATURE_ORDER_V2, ...EXTRA_FEATURES, 'psl_oof_log_odds', 'tld_oof_log_odds'];

export function assertModelBinding(metadata) {
  if (metadata?.contract_id !== 'http-url-lexical' || metadata.contract_version !== '3.0.0' ||
      metadata.model_version !== 'url-hybrid-v3.0.0' ||
      metadata.frozen_psl_sha256 !== FROZEN_PSL_SHA256 ||
      JSON.stringify(metadata.feature_order) !== JSON.stringify(order) ||
      JSON.stringify(metadata.class_order) !== '[0,1]' ||
      metadata.weights?.lightgbm !== .75 || metadata.weights?.ngram !== .25 ||
      metadata.threshold_comparison !== 'score >= threshold' || metadata.threshold_policy !== 'variant_A' ||
      !validThresholds(metadata.thresholds)) {
    throw new Error('Incompatible hybrid v3 model binding');
  }
}
assertModelBinding(meta);
export const MODEL_METADATA = Object.freeze({ ...meta, class_order: Object.freeze([...meta.class_order]),
  feature_order: Object.freeze([...meta.feature_order]), weights: Object.freeze({ ...meta.weights }),
  thresholds: Object.freeze({ ...meta.thresholds }) });

const extractV2 = createUrlCoreV2Extractor(PSL_TEXT);
const extractV3 = createUrlCoreV3Extractor(PSL_TEXT);
const suffixRisk = new Map(Object.entries(RISK.suffix));
const tldRisk = new Map(Object.entries(RISK.tld));
const linearProbability = createLinearScorer(meta.vocabulary_size);
performance.measure('v3:model-initialization', { start: initializationStart });

export function extractHybridInput(input) {
  const v2 = extractV2(input);
  if (v2.status !== 'ok') return { status: v2.status, reason: v2.reason };
  const v3 = extractV3(v2.model_url);
  return { status: 'ok', reason: null, fields: v3.fields, values: [
    ...v2.feature_values, ...v3.values, suffixRisk.get(v3.suffix) ?? 0, tldRisk.get(v3.tld) ?? 0
  ] };
}

export function predictHybridInput({ values, fields }) {
  const tree = treeProbabilities(values)[1];
  const linear = linearProbability(fields);
  return { values, tree, linear, score: meta.weights.lightgbm * tree + meta.weights.ngram * linear };
}

/** Local URL severity only. The binary label remains an alert indicator. */
export function scoreUrl(input) {
  const extracted = extractHybridInput(input);
  const { model_version, contract_id, contract_version, thresholds } = MODEL_METADATA;
  const base = { model_version, contract_id, contract_version, thresholds };
  if (extracted.status !== 'ok') {
    return { ...base, ...extracted, state: 'unevaluated', score: null, predicted_label: null };
  }
  const { score, tree, linear } = predictHybridInput(extracted);
  const state = classifyUrlScore(score, thresholds);
  if (state === 'unevaluated') throw new Error('Non-finite hybrid score');
  return {
    ...base,
    status: 'ok',
    reason: null,
    state,
    score,
    predicted_label: Number(state !== 'below_threshold'),
    componente: {
      lightgbm: tree,
      ngrame: linear
    }
  };
}
