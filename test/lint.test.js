import test from 'node:test';
import assert from 'node:assert/strict';
import { lintEmail, checkMonoculture, jaccardSimilarity } from '../src/index.js';

test('clean 3-sentence plain-text email scores A (100)', () => {
  const draft = `Subject: warehouse routing in Ohio

Hi Sam,

Noticed Apex Freight added three Midwest cross-dock hubs this quarter. We help regional carriers cut empty backhaul miles by pairing existing TMS manifests with spot-lane demand.

Worth seeing how this maps to your Columbus routes?`;

  const res = lintEmail(draft);
  assert.equal(res.score, 100);
  assert.equal(res.grade, 'A');
  assert.equal(res.issues.length, 0);
});

test('flags HTML, spam phrases, calendar link, unfilled merge tag, and fake Re:', () => {
  const badDraft = `Subject: Re: URGENT!!! Guaranteed 100% free revolutionary synergy!!

<p>Hi {{first_name}},</p>
<p>Hope this email finds you well! Act now to double your pipeline with our industry-leading platform.</p>
<p>Book a 30-minute demo here: https://calendly.com/acme/demo and check https://acme.com/pricing</p>`;

  const res = lintEmail(badDraft);
  assert.ok(res.score < 50, `Expected low score, got ${res.score}`);
  const codes = new Set(res.issues.map((i) => i.code));
  assert.ok(codes.has('FAKE_THREAD'));
  assert.ok(codes.has('HTML_DETECTED'));
  assert.ok(codes.has('TOO_MANY_LINKS'));
  assert.ok(codes.has('SPAM_OR_FLUFF'));
  assert.ok(codes.has('HIGH_FRICTION_CTA'));
  assert.ok(codes.has('UNFILLED_MERGE_TAG'));
});

test('detects template fingerprinting / Outbound B2B Monoculture on merge-tag clones', () => {
  const clone1 = `Subject: Quick question

Hi Alex,

We help B2B SaaS teams like Acme Corp automate outbound sales and book 30 meetings a month with zero manual prospecting. Open to a quick chat next Tuesday?`;

  const clone2 = `Subject: Quick question

Hi Jordan,

We help B2B SaaS teams like Beta Inc automate outbound sales and book 30 meetings a month with zero manual prospecting. Open to a quick chat next Tuesday?`;

  const res = checkMonoculture([
    { name: 'clone1.txt', content: clone1 },
    { name: 'clone2.txt', content: clone2 },
  ]);

  assert.ok(res.avgSimilarity >= 0.60, `Expected high similarity, got ${res.avgSimilarity}`);
  assert.match(res.risk, /^HIGH/);
});

test('scores genuinely unique drafts as LOW monoculture risk', () => {
  const a = 'Noticed your team migrated from AWS ECS to Kubernetes last month. We build automated cost anomaly alerts for EKS clusters. Worth a quick look?';
  const b = 'Saw you opened two new cold-storage facilities near Dallas. Our routing engine reduces refrigerated LTL dwell time by 18%. Open to a 2-line breakdown?';

  const sim = jaccardSimilarity(a, b);
  assert.ok(sim < 0.2, `Expected low similarity, got ${sim}`);
});
