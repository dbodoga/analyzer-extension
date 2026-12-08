import { extractUrlFeatures, FEATURE_ORDER } from './url-features.mjs';
import contract from './url-core-v2-contract.mjs';

export const FEATURE_ORDER_V2 = Object.freeze([...contract.feature_order]);
export const FROZEN_PSL_SHA256 = contract.frozen_psl_sha256;

const ipIndex = FEATURE_ORDER.indexOf('has_ip_hostname');
const phishingTokens = new Set(contract.phishing_tokens);
const suffixIds = new Map(Object.entries(contract.public_suffix_ids));
const utf8 = new TextEncoder();

function compilePsl(text) {
  const rules = new Set();
  for (const line of text.split(/\r?\n/)) {
    const rule = line.trim();
    if (!rule || rule.startsWith('//')) continue;
    const prefix = rule.startsWith('*.') ? '*.' : rule.startsWith('!') ? '!' : '';
    const normalized = new URL('http://' + rule.slice(prefix.length)).hostname;
    rules.add(prefix + normalized);
  }
  if (!rules.size) throw new Error('Empty Public Suffix List');
  return rules;
}

function suffixLength(labels, rules) {
  let length = 1;
  for (let i = 0; i < labels.length; i++) {
    const candidate = labels.slice(i).join('.');
    const count = labels.length - i;
    if (rules.has('!' + candidate)) return count - 1;
    if (rules.has(candidate)) length = Math.max(length, count);
    if (i > 0 && rules.has('*.' + candidate)) length = Math.max(length, count + 1);
  }
  return length;
}

function maxLength(parts) {
  return parts.reduce((max, part) => Math.max(max, part.length), 0);
}

function digitRatio(serialized) {
  return serialized.length ? (serialized.match(/[0-9]/g)?.length ?? 0) / serialized.length : 0;
}

function entropy(serialized) {
  const bytes = utf8.encode(serialized);
  const frequencies = new Uint32Array(256);
  for (const byte of bytes) frequencies[byte]++;
  let bits = 0;
  for (const count of frequencies) {
    if (count === 0) continue;
    const probability = count / bytes.length;
    bits -= probability * Math.log2(probability);
  }
  return bits;
}

function decodeAsciiEscapes(pathname) {
  return pathname.replace(/%([0-7][0-9a-f])/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function phishingTokenCount(value) {
  const tokens = value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return tokens.reduce((count, token) => count + Number(phishingTokens.has(token)), 0);
}

/** Compile the caller's frozen PSL once. The returned pure extractor works in a browser or Node. */
export function createUrlCoreV2Extractor(pslText) {
  const rules = compilePsl(pslText);
  return input => {
    const base = extractUrlFeatures(input);
    const result = { ...base, contract_version: contract.contract_version };
    if (base.status !== 'ok') return result;

    const { hostname, pathname, protocol } = new URL(base.model_url);
    const hostLabels = hostname.replace(/\.$/, '').split('.');
    const labels = base.feature_values[ipIndex] || hostLabels.includes('') ? [] : hostLabels;
    const suffixSize = labels.length ? suffixLength(labels, rules) : 0;
    const registrableIndex = labels.length - suffixSize - 1;
    const suffix = suffixSize ? labels.slice(-suffixSize).join('.') : '';
    const lexicalPath = decodeAsciiEscapes(pathname);

    const featureValues = [
      ...base.feature_values,
      Number(protocol === 'https:'),
      labels[registrableIndex]?.length ?? 0,
      Math.max(0, registrableIndex),
      maxLength(labels),
      maxLength(pathname.split('/')),
      digitRatio(hostname),
      digitRatio(pathname),
      entropy(hostname),
      entropy(pathname),
      pathname.match(/%[0-9a-f]{2}/gi)?.length ?? 0,
      pathname.match(/\//g)?.length ?? 0,
      lexicalPath.match(/https?:\/\//gi)?.length ?? 0,
      phishingTokenCount(hostname),
      phishingTokenCount(lexicalPath),
      suffixIds.get(suffix) ?? 0
    ];
    return { ...result, feature_values: featureValues };
  };
}
