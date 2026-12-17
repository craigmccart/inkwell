import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CheckService } from '../lib/checker/service';
import type { PortResponse } from '../lib/messaging/protocol';
import { DEFAULT_SETTINGS } from '../lib/settings/schema';

function loadCases(name: string) {
  return readFileSync('tests/fixtures/' + name + '.txt', 'utf8').trim().split(/\r?\n/).flatMap(line => {
    const source = line.replace(/\[([^|]+)\|([^\]]+)\]/,'$1');
    const target = line.replace(/\[([^|]+)\|([^\]]+)\]/,'$2');
    return source === target ? [{source,target}] : [{source,target}, {source:target,target}];
  });
}

const corpora = [
  { name: 'proofreading', cases: loadCases('proofreading'), mistakes: 112, size: 264 },
  { name: 'contextual', cases: loadCases('contextual'), mistakes: 50, size: 130 },
  { name: 'correspondence', cases: loadCases('correspondence'), mistakes: 30, size: 106 },
];

it('keeps all the labelled examples distinct, with one clean control per mistake', () => {
  const all = new Set<string>();
  for (const {cases, size, mistakes} of corpora) {
    expect(cases).toHaveLength(size);
    expect(cases.filter(c => c.source !== c.target)).toHaveLength(mistakes);
    const controls = new Set(cases.filter(c => c.source === c.target).map(c => c.target));
    for (const {source, target} of cases) {
      expect(source.trim()).not.toBe('');
      expect(all.has(source), source).toBe(false);
      expect(controls.has(target), target).toBe(true);
      all.add(source);
    }
  }
});

async function benchmark({ name, cases }: typeof corpora[number], ai: boolean) {
  const service = new CheckService(() => {});
  const settings = { ...DEFAULT_SETTINGS, checkingMode: ai ? 'ai-assisted' as const : 'offline' as const,
    provider: { ...DEFAULT_SETTINGS.provider, model: process.env.INKWELL_TEST_MODEL || DEFAULT_SETTINGS.provider.model,
      baseUrl: process.env.INKWELL_TEST_URL || DEFAULT_SETTINGS.provider.baseUrl } };
  let correct = 0, falsePositives = 0, missed = 0, partial = 0;
  const times: number[] = [];
  for (const [i,{source,target}] of cases.entries()) {
    const start = performance.now();
    const result = await new Promise<PortResponse>(resolve =>
      service.enqueue({id:'benchmark',origin:'chrome-extension://synthetic'},String(i),String(i),source,resolve,
        {authorise:async()=>({settings})}));
    times.push(performance.now()-start);
    if(result.t !== 'result' || result.incomplete || (ai && result.coverage !== 'ai-assisted')) {
      throw new Error('Incomplete benchmark at sample ' + i + ': ' + JSON.stringify(result));
    }
    if(result.dropped) partial++;
    // Each marked sentence contains exactly one reference correction. Score
    // actual edits, including extra suggestions on otherwise correct text.
    let hit = false;
    for (const issue of result.issues) {
      expect(source.slice(issue.start,issue.end)).toBe(issue.original);
      if (!hit && source !== target && source.slice(0,issue.start)+issue.replacement+source.slice(issue.end) === target) {
        correct++; hit=true;
      } else {
        falsePositives++;
        console.log('Extra', i, source, issue.original, '->', issue.replacement);
      }
    }
    if(source!==target && !hit) { missed++; console.log('Miss',i,source); }
  }
  const precision = correct / (correct + falsePositives);
  const recall = correct / (correct + missed);
  const firstMs = Math.round(times.shift()!);
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({name,ai, cases:cases.length,correct,falsePositives,missed,partial,precision,recall,
    firstMs, warmMedianMs:Math.round(times[Math.floor(times.length/2)]!),warmP95Ms:Math.round(times[Math.floor(times.length*.95)]!)}));
  expect(precision).toBeGreaterThanOrEqual(.95);
  expect(recall).toBeGreaterThanOrEqual(.85);
}

for (const corpus of corpora) {
  it('scores offline edits and clean controls for ' + corpus.name, () => benchmark(corpus, false), 30000);
  it.runIf(process.env.RUN_REAL_MODELS === '1')('scores local AI for ' + corpus.name, () => benchmark(corpus, true), 1200000);
}
