import { normalizeModelUrl } from './normalize-url.mjs';

export const EXTRA_FEATURES = Object.freeze([
  'offsite_brand_subdomain', 'offsite_brand_path', 'offsite_critical_subdomain', 'offsite_critical_path',
  'subdomain_consonant_vowel_ratio', 'path_consonant_vowel_ratio', 'registrable_consonant_vowel_ratio',
  'subdomain_longest_consonant_run', 'path_longest_consonant_run', 'registrable_longest_consonant_run',
  'subdomain_longest_digit_run', 'path_longest_digit_run', 'registrable_longest_digit_run',
  'path_uppercase_count', 'subdomain_nonalnum_ratio', 'path_nonalnum_ratio',
  'subdomain_registrable_ratio', 'path_url_ratio', 'private_suffix',
  'subdomain_longest_token', 'path_longest_token', 'path_token_count', 'path_token_unique_ratio',
  'path_has_extension', 'path_hex_token_count', 'registrable_digit_ratio'
]);

const brandOwners = {
  paypal: ['paypal.com'], microsoft: ['microsoft.com', 'microsoftonline.com'],
  apple: ['apple.com', 'icloud.com'], google: ['google.com', 'google.co.uk', 'googleusercontent.com'],
  amazon: ['amazon.com', 'amazon.co.uk', 'amazon.de'], netflix: ['netflix.com'],
  dhl: ['dhl.com'], office365: ['office365.com', 'microsoft.com', 'microsoftonline.com'],
  outlook: ['outlook.com', 'microsoft.com', 'live.com'], icloud: ['icloud.com', 'apple.com'],
  adobe: ['adobe.com'], dropbox: ['dropbox.com'], facebook: ['facebook.com', 'meta.com'],
  instagram: ['instagram.com'], whatsapp: ['whatsapp.com'], telegram: ['telegram.org', 't.me'],
  linkedin: ['linkedin.com'], coinbase: ['coinbase.com'], binance: ['binance.com'],
  steam: ['steampowered.com', 'steamcommunity.com'], roblox: ['roblox.com'],
  chase: ['chase.com'], hsbc: ['hsbc.com', 'hsbc.co.uk'], fedex: ['fedex.com'], ups: ['ups.com']
};
const official = new Set(Object.values(brandOwners).flat());
const critical = new Set(['bank', 'login', 'signin', 'verify', 'secure', 'account', 'update',
  'wallet', 'password', 'auth', 'confirm', 'verification', 'recover', 'reset']);
const words = text => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const count = (text, pattern) => text.match(pattern)?.length ?? 0;
const ratio = (value, size) => size ? value / size : 0;
const longest = (parts = []) => parts.reduce((max, part) => Math.max(max, part.length), 0);
const vowels = /[aeiou]/gi;
const consonants = /[b-df-hj-np-tv-z]/gi;
const loadRule = rule => new URL('http://' + rule).hostname;

function compilePsl(psl) {
  const rules = new Map();
  let privateSuffix = false;
  for (const raw of psl.split(/\r?\n/)) {
    const rule = raw.trim();
    if (rule.includes('BEGIN PRIVATE DOMAINS')) privateSuffix = true;
    if (!rule || rule.startsWith('//')) continue;
    const prefix = rule.startsWith('*.') ? '*.' : rule.startsWith('!') ? '!' : '';
    rules.set(prefix + loadRule(rule.slice(prefix.length)), privateSuffix);
  }
  if (!rules.size) throw new Error('Empty Public Suffix List');
  return rules;
}

function domainParts(hostname, rules) {
  const host = hostname.replace(/\.$/, '');
  const labels = host.split('.');
  if (host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host) || labels.includes('')) {
    return { suffix: '', tld: '', registrable: '', label: '', subdomain: '', privateSuffix: 0 };
  }
  let size = 1, privateSuffix = false;
  for (let index = 0; index < labels.length; index++) {
    const candidate = labels.slice(index).join('.');
    const suffixSize = labels.length - index;
    if (rules.has('!' + candidate)) {
      size = suffixSize - 1;
      privateSuffix = rules.get('!' + candidate);
      break;
    }
    if (rules.has(candidate) && suffixSize >= size) {
      size = suffixSize;
      privateSuffix = rules.get(candidate);
    }
    if (index && rules.has('*.' + candidate) && suffixSize + 1 > size) {
      size = suffixSize + 1;
      privateSuffix = rules.get('*.' + candidate);
    }
  }
  const suffix = labels.slice(-size).join('.');
  const registeredAt = labels.length - size - 1;
  return {
    suffix, tld: labels.at(-1), registrable: registeredAt < 0 ? '' : labels.slice(registeredAt).join('.'),
    label: labels[registeredAt] ?? '', subdomain: registeredAt < 1 ? '' : labels.slice(0, registeredAt).join('.'),
    privateSuffix: Number(privateSuffix)
  };
}

function outsideCount(tokens, registeredWords, accepts) {
  return tokens.reduce((sum, token) => sum + Number(!registeredWords.has(token) && accepts(token)), 0);
}

function shape(text) {
  return [
    count(text, consonants) / Math.max(1, count(text, vowels)),
    longest(text.match(/[b-df-hj-np-tv-z]+/gi) ?? []),
    longest(text.match(/[0-9]+/g) ?? [])
  ];
}

/** Separate hostname/path windows; no query, fragment, credentials or cross-field grams. */
export function charNgrams(fields) {
  const grams = [];
  for (const field of fields) {
    const text = '^' + field + '$';
    for (let size = 3; size <= 5; size++) {
      for (let start = 0; start + size <= text.length; start++) grams.push(text.slice(start, start + size));
    }
  }
  return grams;
}

/** Appends lexical features to v2 offline, with a frozen shared parser and PSL. */
export function createUrlCoreV3Extractor(psl) {
  const rules = compilePsl(psl);
  return input => {
    const normalized = normalizeModelUrl(input);
    if (normalized.status !== 'ok') return null;
    const { hostname, pathname } = new URL(normalized.model_url);
    const { suffix, tld, registrable, label, subdomain, privateSuffix } = domainParts(hostname, rules);
    const decoded = pathname.replace(/%([0-7][0-9a-f])/gi, (_, bytes) => String.fromCharCode(parseInt(bytes, 16)));
    const subWords = words(subdomain), pathWords = words(decoded);
    const registeredWords = new Set(words(registrable));
    const offsiteBrand = token => Object.hasOwn(brandOwners, token) && !brandOwners[token].includes(registrable);
    const offsiteCritical = token => !official.has(registrable) && critical.has(token);
    const subShape = shape(subdomain), pathShape = shape(pathname), labelShape = shape(label);
    return { suffix, tld, registrable, fields: [hostname.toLowerCase().slice(0, 160), pathname.toLowerCase().slice(0, 192)], values: [
      outsideCount(subWords, registeredWords, offsiteBrand),
      outsideCount(pathWords, registeredWords, offsiteBrand),
      outsideCount(subWords, registeredWords, offsiteCritical),
      outsideCount(pathWords, registeredWords, offsiteCritical),
      subShape[0], pathShape[0], labelShape[0], subShape[1], pathShape[1], labelShape[1],
      subShape[2], pathShape[2], labelShape[2],
      count(pathname, /[A-Z]/g),
      ratio(count(subdomain, /[^a-z0-9]/gi), subdomain.length),
      ratio(count(pathname, /[^a-z0-9]/gi), pathname.length),
      ratio(subdomain.length, registrable.length),
      ratio(pathname.length, normalized.model_url.length),
      privateSuffix, longest(subWords), longest(pathWords), pathWords.length,
      ratio(new Set(pathWords).size, pathWords.length),
      Number(/\.[a-z0-9]{2,6}\/?$/i.test(pathname)),
      pathWords.filter(token => /^[0-9a-f]{8,}$/i.test(token)).length,
      ratio(count(label, /[0-9]/g), label.length)
    ] };
  };
}
