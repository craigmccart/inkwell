import { spawnSync } from 'node:child_process';
const files=['tests/e2e.ollama.test.ts'];
if(process.argv.includes('--benchmark'))files.push('tests/proofreading.benchmark.test.ts');
const result=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run',...files,'--maxWorkers=1','--reporter=verbose'],{stdio:'inherit',env:{...process.env,RUN_REAL_MODELS:'1'}});
process.exit(result.status ?? 1);
