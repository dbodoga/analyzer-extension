export const CONTRACT_ID = 'http-url-lexical';
export const CONTRACT_VERSION = '1.0.0';

/** Normalize a model input without network access or feature extraction. */
export function normalizeModelUrl(input) {
  const identity = { contract_id: CONTRACT_ID, contract_version: CONTRACT_VERSION };
  const reject = reason => ({ ...identity, status: 'unevaluated', reason, model_url: null });
  if (typeof input !== 'string' || input.trim().length === 0) return reject('invalid_input');
  let url;
  try { url = new URL(input); } catch { return reject('invalid_url'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return reject('unsupported_scheme');
  // Keep canonical HTTP hosts within WHATWG domain constraints even if a runtime
  // permissively serializes a forbidden space as %20 instead of rejecting it.
  if (!url.hostname || /[%\u0000-\u0020\u007f]/.test(url.hostname)) return reject('invalid_url');
  url.search = '';
  url.hash = '';
  return { ...identity, status: 'ok', reason: null, model_url: url.href };
}
