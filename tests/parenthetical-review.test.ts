import { expect, it } from 'vitest';
import { anchorIssues } from '../lib/checker/anchor';
import { DEFAULT_SETTINGS } from '../lib/settings/schema';

it('rejects a gratuitous sentence split and capital inside an inline aside',()=>{
  const original='I may even have better models available (you can also check my hardware spec).';
  const replacement='I may even have better models available. (You can also check my hardware spec).';
  const result=anchorIssues(original,[{type:'spelling',original,replacement,explanation:'Missing period and capitalisation.'}],DEFAULT_SETTINGS.categories);
  expect(result).toEqual({issues:[],dropped:0});
});

it('retains genuine spelling and grammar corrections inside parentheses',()=>{
  const result=anchorIssues('A draft (you will recieve it).',[{type:'spelling',original:'recieve',replacement:'receive',explanation:'Misspelling.'}],DEFAULT_SETTINGS.categories);
  expect(result.issues).toHaveLength(1);expect(result.issues[0]!.original).toBe('recieve');
});

it('rejects a capital-only change to a common inline aside opener, but keeps sentence starts and I',()=>{
  const categories=DEFAULT_SETTINGS.categories;
  const issue={type:'grammar' as const,original:'you',replacement:'You',explanation:'Capitalise.'};
  expect(anchorIssues('A draft (you can read it).',[issue],categories).issues).toEqual([]);
  expect(anchorIssues('A draft. (you can read it.)',[issue],categories).issues).toHaveLength(1);
  expect(anchorIssues('A draft (i wrote it).',[{...issue,original:'i',replacement:'I'}],categories).issues).toHaveLength(1);
});
