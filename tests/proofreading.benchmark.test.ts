import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CheckService } from '../lib/checker/service';
import type { PortResponse } from '../lib/messaging/protocol';
import { DEFAULT_SETTINGS } from '../lib/settings/schema';

const cases = readFileSync('tests/fixtures/proofreading.txt','utf8').trim().split(/\r?\n/).flatMap(line => {
  const source = line.replace(/\[([^|]+)\|([^\]]+)\]/,'$1');
  const target = line.replace(/\[([^|]+)\|([^\]]+)\]/,'$2');
  return source === target ? [{source,target}] : [{source,target}, {source:target,target}];
});

async function benchmark(ai: boolean) {
  const service = new CheckService(() => {});
  const settings = { ...DEFAULT_SETTINGS, checkingMode: ai ? 'ai-assisted' as const : 'offline' as const,
    provider: { ...DEFAULT_SETTINGS.provider, model: process.env.INKWELL_TEST_MODEL || DEFAULT_SETTINGS.provider.model,
      baseUrl: process.env.INKWELL_TEST_URL || DEFAULT_SETTINGS.provider.baseUrl } };
  let correct = 0, falsePositives = 0, missed = 0, partial = 0;
  const times: number[] = [];
  expect(new Set(cases.map(c=>c.source)).size).toBeGreaterThanOrEqual(200);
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
  console.log(JSON.stringify({ai, cases:cases.length,correct,falsePositives,missed,partial,precision,recall,
    firstMs, warmMedianMs:Math.round(times[Math.floor(times.length/2)]!),warmP95Ms:Math.round(times[Math.floor(times.length*.95)]!)}));
  expect(precision).toBeGreaterThanOrEqual(.95);
  expect(recall).toBeGreaterThanOrEqual(.85);
}

it('scores offline edits and clean controls',()=>benchmark(false),30000);
it.runIf(process.env.RUN_REAL_MODELS === '1')('scores local AI with the same controls',()=>benchmark(true),1200000);
