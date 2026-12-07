import dns from 'node:dns/promises';

const SPAM_PHRASES = [
  'act now',
  '100% free',
  'guaranteed',
  'risk-free',
  'limited time',
  'click here',
  'buy now',
  'no obligation',
  'urgent',
  'exclusive deal',
  'lowest price',
  'double your',
  'increase sales',
  'revolutionary',
  'game-changing',
  'synergy',
  'industry-leading',
  'best-in-class',
  'circle back',
  'just checking in',
  'bumping this to the top',
  'hope this email finds you well',
];

const HIGH_FRICTION_CTA_PATTERNS = [
  { pattern: /calendly\.com|cal\.com|hubspot\.com\/meetings|chilipiper\.com/i, label: 'Direct calendar link in first touch' },
  { pattern: /\b(15|20|30|45|60)[\s-]*(min|minute)s?\s*(call|chat|demo|meeting)\b/i, label: 'Explicit time-commitment request (e.g., 15/30-min call)' },
  { pattern: /\bbook a (call|demo|meeting|time)\b/i, label: '"Book a call/demo" high-friction ask' },
  { pattern: /\bschedule a (call|demo|meeting|time)\b/i, label: '"Schedule a call/demo" high-friction ask' },
];

const UNFILLED_MERGE_TAG = /\{\{[^}]+\}\}|\[(?:First Name|Company|Name|Title)\]/gi;
const URL_REGEX = /https?:\/\/[^\s<>")]+/gi;
const HTML_TAG_REGEX = /<(?:div|table|img|a|span|p|br|style|script)\b[^>]*>/gi;

/**
 * Parse an optional "Subject: ..." first line from a raw email draft.
 */
export function parseDraft(raw) {
  const normalized = String(raw || '').replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');
  let subject = '';
  let body = normalized;

  if (lines.length > 0 && /^subject\s*:/i.test(lines[0])) {
    subject = lines[0].replace(/^subject\s*:\s*/i, '').trim();
    body = lines.slice(1).join('\n').trim();
  }

  return { subject, body };
}

/**
 * Count words, sentences, and approximate readability.
 */
function textMetrics(text) {
  const clean = text.replace(URL_REGEX, ' ').trim();
  const words = clean ? clean.split(/\s+/).filter(Boolean) : [];
  const sentences = clean
    ? clean.split(/[.!?]+(?:\s|$)/).map((s) => s.trim()).filter(Boolean)
    : [];
  const wordCount = words.length;
  const sentenceCount = sentences.length;
  const avgWordsPerSentence = sentenceCount > 0 ? +(wordCount / sentenceCount).toFixed(1) : 0;
  return { wordCount, sentenceCount, avgWordsPerSentence };
}

/**
 * Audit a single cold email draft for deliverability & reply-rate killers.
 */
export function lintEmail(raw) {
  const { subject, body } = parseDraft(raw);
  const metrics = textMetrics(body);
  const issues = [];
  let score = 100;

  const addIssue = (severity, code, message, penalty) => {
    issues.push({ severity, code, message });
    score = Math.max(0, score - penalty);
  };

  // 1. Subject line checks
  if (subject) {
    const subjWords = subject.split(/\s+/).filter(Boolean).length;
    if (subjWords > 6) {
      addIssue('warn', 'SUBJECT_LONG', `Subject line is ${subjWords} words (aim for 2–5 plain words).`, 8);
    }
    if (/[!?]{2,}|[A-Z]{5,}/.test(subject)) {
      addIssue('warn', 'SUBJECT_SHOUTY', 'Subject line uses excessive punctuation or ALL CAPS.', 10);
    }
    if (/^(re:|fwd:)/i.test(subject)) {
      addIssue('error', 'FAKE_THREAD', 'Fake "Re:" or "Fwd:" prefix hurts trust and triggers spam filters.', 15);
    }
  }

  // 2. Body length & sentence count (3-sentence plain-text benchmark)
  if (metrics.wordCount === 0) {
    addIssue('error', 'EMPTY_BODY', 'Email body is empty.', 100);
  } else if (metrics.wordCount > 125) {
    addIssue('error', 'BODY_TOO_LONG', `Body is ${metrics.wordCount} words (cold emails over 125 words sharply drop reply rates; aim for 40–85 words).`, 20);
  } else if (metrics.wordCount > 85) {
    addIssue('warn', 'BODY_LONG', `Body is ${metrics.wordCount} words (sweet spot is 40–85 words / ~3 sentences).`, 8);
  }

  if (metrics.sentenceCount > 5) {
    addIssue('warn', 'TOO_MANY_SENTENCES', `${metrics.sentenceCount} sentences detected (try tightening to 3–4 sentences).`, 6);
  }

  // 3. HTML & link density
  const htmlTags = body.match(HTML_TAG_REGEX) || [];
  if (htmlTags.length > 0) {
    addIssue('error', 'HTML_DETECTED', `${htmlTags.length} HTML tag(s) detected. Send plain-text emails to avoid Promotions/Spam classification.`, 18);
  }

  const urls = body.match(URL_REGEX) || [];
  if (urls.length > 1) {
    addIssue('error', 'TOO_MANY_LINKS', `${urls.length} URLs found. Multiple links in a first-touch cold email hurt inbox placement.`, 15);
  } else if (urls.length === 1) {
    addIssue('warn', 'LINK_IN_FIRST_TOUCH', '1 URL found. Consider removing links on email #1 for maximum plain-text deliverability.', 5);
  }

  // 4. Spam & fluff phrases
  const lowerFull = `${subject}\n${body}`.toLowerCase();
  const matchedSpam = SPAM_PHRASES.filter((phrase) => lowerFull.includes(phrase));
  if (matchedSpam.length > 0) {
    addIssue(
      'warn',
      'SPAM_OR_FLUFF',
      `Detected spam/cliché phrase(s): ${matchedSpam.map((p) => `"${p}"`).join(', ')}.`,
      Math.min(24, matchedSpam.length * 6)
    );
  }

  // 5. High-friction CTA check
  const matchedCtas = HIGH_FRICTION_CTA_PATTERNS
    .filter((c) => c.pattern.test(body))
    .map((c) => c.label);
  if (matchedCtas.length > 0) {
    addIssue(
      'warn',
      'HIGH_FRICTION_CTA',
      `High-friction CTA detected (${matchedCtas.join('; ')}). Low-friction interest checks ("Worth a quick look?") typically outperform calendar links.`,
      10
    );
  }

  // 6. Unfilled merge tags
  const mergeTags = `${subject}\n${body}`.match(UNFILLED_MERGE_TAG) || [];
  if (mergeTags.length > 0) {
    addIssue('error', 'UNFILLED_MERGE_TAG', `Unfilled merge tag(s) detected: ${mergeTags.join(', ')}.`, 25);
  }

  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';

  return {
    score,
    grade,
    subject: subject || null,
    metrics,
    issues,
  };
}

/**
 * Create word k-shingles for template fingerprinting detection.
 */
function shingles(text, k = 3) {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const set = new Set();
  if (tokens.length < k) {
    if (tokens.length > 0) set.add(tokens.join(' '));
    return set;
  }
  for (let i = 0; i <= tokens.length - k; i++) {
    set.add(tokens.slice(i, i + k).join(' '));
  }
  return set;
}

/**
 * Compute Jaccard similarity between two sets of shingles.
 */
export function jaccardSimilarity(textA, textB, k = 3) {
  const a = shingles(textA, k);
  const b = shingles(textB, k);
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return +(intersection / union).toFixed(3);
}

/**
 * Analyze a batch of emails for Template Fingerprinting / Outbound B2B Monoculture.
 */
export function checkMonoculture(drafts) {
  const pairs = [];
  let sum = 0;
  let max = 0;

  for (let i = 0; i < drafts.length; i++) {
    for (let j = i + 1; j < drafts.length; j++) {
      const bodyA = parseDraft(drafts[i].content).body;
      const bodyB = parseDraft(drafts[j].content).body;
      const sim = jaccardSimilarity(bodyA, bodyB);
      sum += sim;
      if (sim > max) max = sim;
      pairs.push({
        a: drafts[i].name,
        b: drafts[j].name,
        similarity: sim,
      });
    }
  }

  const avgSimilarity = pairs.length > 0 ? +(sum / pairs.length).toFixed(3) : 0;
  const risk =
    avgSimilarity >= 0.60 ? 'HIGH (Template Fingerprinting / Outbound B2B Monoculture)' :
    avgSimilarity >= 0.35 ? 'MEDIUM (Shared boilerplate detected)' :
    'LOW (Structurally diverse copy)';

  return {
    draftCount: drafts.length,
    pairCount: pairs.length,
    avgSimilarity,
    maxSimilarity: max,
    risk,
    pairs: pairs.sort((x, y) => y.similarity - x.similarity),
  };
}

/**
 * Inspect live DNS records (MX, SPF, DMARC, common DKIM selectors) for a sending domain.
 */
export async function checkDomainDns(domain) {
  const cleanDomain = String(domain || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();

  const result = {
    domain: cleanDomain,
    mx: [],
    spf: null,
    dmarc: null,
    dkimSelectorsFound: [],
    issues: [],
  };

  try {
    const mxRecords = await dns.resolveMx(cleanDomain);
    result.mx = mxRecords.sort((a, b) => a.priority - b.priority).map((r) => `${r.exchange} (prio ${r.priority})`);
  } catch {
    result.issues.push('No MX records found — replies to this domain may bounce.');
  }

  try {
    const txtRecords = await dns.resolveTxt(cleanDomain);
    const flat = txtRecords.map((chunks) => chunks.join(''));
    result.spf = flat.find((r) => /^v=spf1\b/i.test(r)) || null;
    if (!result.spf) {
      result.issues.push('Missing SPF record (v=spf1).');
    } else if (/\+all\b/i.test(result.spf)) {
      result.issues.push('SPF record ends with "+all" (allows any server to spoof your domain).');
    }
  } catch {
    result.issues.push('Could not resolve TXT records for SPF.');
  }

  try {
    const dmarcRecords = await dns.resolveTxt(`_dmarc.${cleanDomain}`);
    const flat = dmarcRecords.map((chunks) => chunks.join(''));
    result.dmarc = flat.find((r) => /^v=DMARC1\b/i.test(r)) || null;
    if (!result.dmarc) {
      result.issues.push('Missing DMARC record at _dmarc.' + cleanDomain);
    } else if (/p=none\b/i.test(result.dmarc)) {
      result.issues.push('DMARC policy is p=none (monitoring only; consider p=quarantine or p=reject once aligned).');
    }
  } catch {
    result.issues.push('Missing DMARC record at _dmarc.' + cleanDomain);
  }

  const commonSelectors = ['google', 'selector1', 'selector2', 'default', 'k1', 'mail', 's1', 's2'];
  await Promise.all(
    commonSelectors.map(async (sel) => {
      try {
        const recs = await dns.resolveTxt(`${sel}._domainkey.${cleanDomain}`);
        const flat = recs.map((c) => c.join(''));
        if (flat.some((r) => /v=DKIM1|p=/i.test(r))) {
          result.dkimSelectorsFound.push(sel);
        }
      } catch {
        // selector not present
      }
    })
  );

  if (result.dkimSelectorsFound.length === 0) {
    result.issues.push('No common DKIM selector detected (checked: google, selector1, selector2, default, k1, mail, s1, s2). Custom selectors may still exist.');
  }

  return result;
}
