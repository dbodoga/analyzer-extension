import { normalizeModelUrl } from './normalize-url.mjs';

export const FEATURE_ORDER = Object.freeze([
  'url_length_without_query_or_fragment',
  'hostname_length',
  'path_length',
  'hostname_dot_count',
  'hostname_hyphen_count',
  'path_segment_count',
  'digit_ratio_without_query_or_fragment',
  'percent_encoding_count_without_query_or_fragment',
  'has_ip_hostname',
  'has_punycode_hostname',
  'has_userinfo',
  'has_nondefault_port'
]);

function isCanonicalIpHostname(hostname) {
  // The WHATWG parser already validated and canonicalized this hostname.
  if (hostname.startsWith('[') && hostname.endsWith(']')) return true;
  const octets = hostname.split('.');
  return octets.length === 4 && octets.every(octet => /^\d+$/.test(octet) && Number(octet) <= 255);
}

/** Shared, synchronous URL-only extraction: no labels, I/O or runtime-specific APIs. */
export function extractUrlFeatures(input) {
  const normalized = normalizeModelUrl(input);
  if (normalized.status !== 'ok') return { ...normalized, feature_values: null };
  const modelUrl = normalized.model_url;
  const url = new URL(modelUrl);
  const hostname = url.hostname;
  const values = [
    modelUrl.length,
    hostname.length,
    url.pathname.length,
    (hostname.match(/\./g) || []).length,
    (hostname.match(/-/g) || []).length,
    url.pathname.split('/').filter(Boolean).length,
    (modelUrl.match(/[0-9]/g) || []).length / modelUrl.length,
    (modelUrl.match(/%[0-9A-Fa-f]{2}/g) || []).length,
    isCanonicalIpHostname(hostname) ? 1 : 0,
    hostname.split('.').some(label => label.startsWith('xn--')) ? 1 : 0,
    url.username || url.password ? 1 : 0,
    url.port ? 1 : 0
  ];
  if (!values.every(Number.isFinite)) throw new Error('Unexpected non-finite URL feature');
  return { ...normalized, feature_values: values };
}
