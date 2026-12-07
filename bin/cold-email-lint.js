#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { lintEmail, checkMonoculture, checkDomainDns } from '../src/index.js';

const args = process.argv.slice(2);
const cmd = args[0];
const jsonOut = args.includes('--json');
const positional = args.slice(1).filter((a) => !a.startsWith('--'));

function printHelp() {
  console.log(`
cold-email-lint — Audit B2B cold emails & sending domains for deliverability killers

Usage:
  cold-email-lint check <file> [--json]         Audit a single cold email draft (or use "-" for stdin)
  cold-email-lint similarity <f1> <f2> [..]     Detect Template Fingerprinting / Outbound B2B Monoculture
  cold-email-lint dns <domain> [--json]         Check MX, SPF, DMARC, and common DKIM selectors

Examples:
  cold-email-lint check examples/good.txt
  cold-email-lint similarity examples/clone-1.txt examples/clone-2.txt
  cold-email-lint dns zipleed.com
`.trim());
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  if (!cmd || cmd === '-h' || cmd === '--help') {
    printHelp();
    process.exit(0);
  }

  if (cmd === 'check') {
    const target = positional[0];
    if (!target) {
      console.error('Error: Provide a file path or "-" for stdin.');
      process.exit(1);
    }
    const raw = target === '-' ? await readStdin() : fs.readFileSync(path.resolve(target), 'utf8');
    const res = lintEmail(raw);

    if (jsonOut) {
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.issues.some((i) => i.severity === 'error') ? 2 : 0);
    }

    console.log(`\nScore: ${res.score}/100 (Grade ${res.grade})`);
    if (res.subject) console.log(`Subject: ${res.subject}`);
    console.log(`Words: ${res.metrics.wordCount} | Sentences: ${res.metrics.sentenceCount} | Avg words/sentence: ${res.metrics.avgWordsPerSentence}`);

    if (res.issues.length === 0) {
      console.log('\nPASS: No deliverability or reply-rate red flags detected.\n');
    } else {
      console.log('\nFindings:');
      for (const issue of res.issues) {
        const tag = issue.severity === 'error' ? '[ERROR]' : '[WARN] ';
        console.log(`  ${tag} ${issue.code}: ${issue.message}`);
      }
      console.log('');
    }
    process.exit(res.issues.some((i) => i.severity === 'error') ? 2 : 0);
  }

  if (cmd === 'similarity') {
    if (positional.length < 2) {
      console.error('Error: Provide at least 2 draft files to compare.');
      process.exit(1);
    }
    const drafts = positional.map((p) => ({
      name: path.basename(p),
      content: fs.readFileSync(path.resolve(p), 'utf8'),
    }));
    const res = checkMonoculture(drafts);

    if (jsonOut) {
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.avgSimilarity >= 0.60 ? 2 : 0);
    }

    console.log(`\nTemplate Fingerprinting / Monoculture Check (${res.draftCount} drafts)`);
    console.log(`Average 3-shingle similarity: ${(res.avgSimilarity * 100).toFixed(1)}%`);
    console.log(`Max pairwise similarity:      ${(res.maxSimilarity * 100).toFixed(1)}%`);
    console.log(`Risk assessment:              ${res.risk}\n`);
    for (const pair of res.pairs.slice(0, 10)) {
      console.log(`  ${pair.a} <-> ${pair.b}: ${(pair.similarity * 100).toFixed(1)}%`);
    }
    console.log('');
    process.exit(res.avgSimilarity >= 0.60 ? 2 : 0);
  }

  if (cmd === 'dns') {
    const domain = positional[0];
    if (!domain) {
      console.error('Error: Provide a domain name (e.g., example.com).');
      process.exit(1);
    }
    const res = await checkDomainDns(domain);

    if (jsonOut) {
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.issues.length > 0 ? 2 : 0);
    }

    console.log(`\nDNS Deliverability Audit: ${res.domain}`);
    console.log(`MX:    ${res.mx.length ? res.mx.join(', ') : 'None'}`);
    console.log(`SPF:   ${res.spf || 'Missing'}`);
    console.log(`DMARC: ${res.dmarc || 'Missing'}`);
    console.log(`DKIM:  ${res.dkimSelectorsFound.length ? res.dkimSelectorsFound.join(', ') : 'No common selector found'}`);

    if (res.issues.length === 0) {
      console.log('\nPASS: Core DNS authentication records look healthy.\n');
    } else {
      console.log('\nFindings:');
      for (const issue of res.issues) console.log(`  [WARN] ${issue}`);
      console.log('');
    }
    process.exit(0);
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
