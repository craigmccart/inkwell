import {it,expect,vi,afterEach} from 'vitest';
import {validateProviderEndpoint} from '../lib/providers/validation';
import {ollamaProvider} from '../lib/providers/ollama';
import {migrateSettings} from '../lib/settings/store';
import {DEFAULT_SETTINGS} from '../lib/settings/schema';
afterEach(() => vi.unstubAllGlobals());
it.each(['https://example.test','http://localhost.evil.test','http://localhost@evil.test','http://127.1','http://localhost:90000','http://localhost/path','file:///tmp','http://localhost/?x','http://192.168.1.44','https://localhost','http://[::1]'])('refuses non-canonical endpoint %s',address=>{
  expect(()=>validateProviderEndpoint('ollama',address)).toThrow();
});
it.each(['http://localhost:11434','http://127.0.0.1:11439'])('accepts local server %s',address=>{
  expect(validateProviderEndpoint('ollama',address+'/').baseUrl).toEqual(address);
});
it.each(['openai','openai-compat','ollama','gemini','openrouter','anthropic'])('migrates remote %s to offline without losing preferences',kind=>{
  const result=migrateSettings({checkingMode:'ai-assisted',provider:{kind,baseUrl:'https://example.test',model:'legacy'},personalDictionary:['AppSec'],disabledSites:['example.test'],cloudAllowedSites:['example.test']});
  expect(result).toMatchObject({checkingMode:'offline',provider:DEFAULT_SETTINGS.provider,personalDictionary:['AppSec'],disabledSites:['example.test']});
  expect(result).not.toHaveProperty('cloudAllowedSites');
});
it.each([{}, {cloud:{disabled:false}}, {cloud:{disabled:'true'}}])('does not send text when cloud status is uncertain', async status=>{
  const fetch=vi.fn(async (_url:string,_options:RequestInit)=>Response.json(status));
  vi.stubGlobal('fetch',fetch);
  await expect(ollamaProvider.complete(DEFAULT_SETTINGS.provider,{messages:[{role:'user',content:'secret draft'}],temperature:0,maxTokens:20,signal:new AbortController().signal})).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({redirect:'error',credentials:'omit'});
  expect(JSON.stringify(fetch.mock.calls)).not.toContain('secret draft');
});
it('filters cloud aliases and models without local weights',async()=>{
  vi.stubGlobal('fetch',async (url:string)=>Response.json(url.endsWith('/status')?{cloud:{disabled:true}}:{models:[{name:'local',size:500},{name:'remote',size:200,remote_host:'example.test'},{name:'tiny:cloud',size:1},{name:'empty',size:0}]}));
  expect(await ollamaProvider.listModels(DEFAULT_SETTINGS.provider)).toEqual(['local']);
});
