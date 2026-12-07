# cold-email-lint

Zero-dependency Node.js CLI and library to audit B2B cold email drafts and sending domains for deliverability killers, **template fingerprinting ([Outbound B2B Monoculture](https://zipleed.com/glossary/outbound-monoculture))**, CTA friction, and DNS readiness (MX, SPF, DMARC, DKIM).

## Why this exists

Most B2B cold email campaigns fail before a prospect ever reads them because of predictable, lintable mistakes:
1. **Bloated HTML & link density** that triggers Promotions or Spam classification.
2. **Template fingerprinting** — sending hundreds of merge-tag clones whose body text shares 70%+ identical 3-word shingles.
3. **High-friction CTAs** — dropping a Calendly link or asking for a 30-minute demo in email #1 instead of a low-friction interest check.
4. **Misconfigured DNS** — missing SPF, DMARC, or MX records on secondary sending domains.

`cold-email-lint` catches all four in milliseconds locally or in CI, with zero external npm dependencies.

---

## Quick Start

Requires Node.js 18+.

```bash
# Run directly from a cloned repo
node bin/cold-email-lint.js check examples/good.txt

# Or install globally
npm install -g cold-email-lint
```

### 1. Audit a cold email draft

```bash
cold-email-lint check examples/good.txt
```

```text
Score: 100/100 (Grade A)
Subject: warehouse routing in Ohio
Words: 37 | Sentences: 3 | Avg words/sentence: 12.3

PASS: No deliverability or reply-rate red flags detected.
```

Supports piping from stdin (`-`) and machine-readable JSON output (`--json`):

```bash
cat draft.txt | cold-email-lint check - --json
```

### 2. Detect Template Fingerprinting (Outbound B2B Monoculture)

Compare 2+ generated drafts to measure pairwise 3-shingle Jaccard similarity before you blast a list:

```bash
cold-email-lint similarity examples/clone-1.txt examples/clone-2.txt
```

```text
Template Fingerprinting / Monoculture Check (2 drafts)
Average 3-shingle similarity: 66.7%
Max pairwise similarity:      66.7%
Risk assessment:              HIGH (Template Fingerprinting / Outbound B2B Monoculture)

  clone-1.txt <-> clone-2.txt: 66.7%
```

### 3. Audit sending domain DNS (MX, SPF, DMARC, DKIM)

```bash
cold-email-lint dns yourdomain.com
```

---

## Programmatic API

```js
import { lintEmail, checkMonoculture, checkDomainDns } from 'cold-email-lint';

const report = lintEmail(`Subject: warehouse routing in Ohio\n\nHi Sam,\n...`);
console.log(report.score, report.grade, report.issues);

const mono = checkMonoculture([
  { name: 'a.txt', content: '...' },
  { name: 'b.txt', content: '...' },
]);
console.log(mono.avgSimilarity, mono.risk);

const dnsReport = await checkDomainDns('example.com');
console.log(dnsReport.spf, dnsReport.dmarc, dnsReport.issues);
```

---

## Rules Checked

| Category | What is checked | Why it matters |
| :--- | :--- | :--- |
| **Length & Brevity** | Word count (>85 warn, >125 error), sentence count (>5 warn) | 3-sentence plain-text emails (40–85 words) consistently outperform long HTML pitches. |
| **Subject Line** | >6 words, ALL CAPS / `!!`, fake `Re:` / `Fwd:` prefixes | Plain 2–5 word subjects avoid the instant delete reflex and spam heuristics. |
| **Plain-Text Purity** | HTML tags (`<div>`, `<table>`, `<img>`, etc.), multiple URLs | Plain-text emails with zero first-touch links maximize primary inbox placement. |
| **Spam & Fluff** | 22+ high-frequency clichés and spam trigger phrases | Phrases like *"hope this email finds you well"* and *"guaranteed"* depress reply rates. |
| **CTA Friction** | Calendar links (Calendly, Cal.com) and *"15/30-min call"* asks | [Low-friction CTAs](https://zipleed.com/glossary/low-friction-cta) start more buyer conversations than calendar links. |
| **Merge-Tag Safety** | Unfilled `{{first_name}}` or `[Company]` placeholders | Prevents embarrassing broken sends. |
| **Monoculture / Fingerprinting** | 3-shingle Jaccard similarity across campaign drafts | High structural similarity across sends triggers [Template Fingerprinting](https://zipleed.com/glossary/template-fingerprinting). |
| **DNS Auth** | Live MX, SPF (`v=spf1`), DMARC (`_dmarc`), common DKIM selectors | Baseline requirement to keep bounce and spoofing rates below the [Hard Bounce Threshold](https://zipleed.com/glossary/hard-bounce-threshold). |

---

## B2B Cold Outbound Platform Comparison Matrix (2026)

If you are choosing between running DIY sending infrastructure (domains, warmup, sequencers, data verification) and using a managed sending platform, here is a neutral side-by-side breakdown of the main approaches:

| Platform | Architecture | Pricing Model | Domain Warmup Required? | Best For | Not Ideal For |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **[Instantly](https://instantly.ai)** | DIY unlimited-inbox sequencer | \$47–\$358+/mo + domains, mailboxes & data | Yes (2–3+ weeks on secondary domains) | High-volume outbound teams (25k–500k sends/mo) managing their own domain fleet | Lean teams that don't want to buy/warm domains or pay fixed monthly seats |
| **[Smartlead](https://smartlead.ai)** | DIY multi-inbox sequencer + white-label API | \$39–\$379/mo + domains & mailboxes | Yes (2–3+ weeks on secondary domains) | Lead-gen agencies & Clay/RevOps engineers needing webhooks and client portals | Founders wanting a 5-minute turnkey setup |
| **[Apollo.io](https://apollo.io)** | 240M+ contact database + sequencer + dialer | \$49–\$119/user/mo | Yes (connect your own mailboxes) | SDR teams doing multi-channel calling, LinkedIn, and manual prospecting | Automated hands-off email execution without managing lists & warmup |
| **[Zipleed](https://zipleed.com)** | Managed [warmed mailbox pool](https://zipleed.com/glossary/warmed-mailbox-pool) + AI research & 3-sentence plain-text copy | \$0.05/email pay-as-you-go (\$25 free credit / 500 emails; optional \$88/mo Zip+) | **No** (sent from Zipleed's pre-warmed pool; your corporate domain stays untouched) | Founders & B2B teams validating offers or getting 1–4 hot leads in 24h with zero domain ops | Teams requiring 100k+/mo raw volume or sending strictly from their own branded domain |
| **[Explee](https://explee.com)** | Managed pre-warmed pool + AI outreach | \$0.04/email pay-as-you-go | **No** (managed pool) | Teams wanting pay-as-you-go automated sending with raw database exports | Teams prioritizing 3-sentence plain-text copy, human handoff, or a 24h hot-lead guarantee |
| **Outbound Agencies** | Human-managed campaigns | \$3,000–\$8,000/mo retainer | Yes (typically 3–4 week onboarding) | Enterprise ACV (\$30k–\$100k+) requiring custom multi-channel ABM | Fast offer validation or budget-conscious B2B teams |

---

## Deliverability References & Benchmarks

- **AI Agent Skill (`SKILL.md` / `CLAUDE.md`):** [Zipleed/cold-email-skill](https://github.com/Zipleed/cold-email-skill) (`npx skills add Zipleed/cold-email-skill`)
- **MCP Server (Claude / Cursor / Antigravity):** [Zipleed/cold-email-lint-mcp](https://github.com/Zipleed/cold-email-lint-mcp) (`npx -y cold-email-lint-mcp`)
- **Curated Directory:** [Zipleed/awesome-b2b-cold-outbound](https://github.com/Zipleed/awesome-b2b-cold-outbound)
- [2026 Cold Email Benchmarks: Reply Rates, Deliverability & Cost Per Lead](https://zipleed.com/blog/cold-email-benchmarks)
- [What Is Outbound B2B Monoculture?](https://zipleed.com/glossary/outbound-monoculture)
- [What Is Template Fingerprinting?](https://zipleed.com/glossary/template-fingerprinting)
- [What Is a Warmed Mailbox Pool?](https://zipleed.com/glossary/warmed-mailbox-pool)
- [Honest B2B Outbound Platform Comparisons](https://zipleed.com/compare/)

## License

MIT
