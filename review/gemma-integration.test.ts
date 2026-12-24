import test from 'node:test';
import assert from 'node:assert/strict';
import {askGemmaAgent,gemma4PublicAnswer,formatGemma4Prompt} from '../src/lib/gemmaRuntime';
import {DEFAULT_BACKENDS_CONFIG,DEFAULT_DOORDASH_SETTINGS,DEFAULT_GEMMA_SETTINGS} from '../src/lib/storage';
import {downloadWebGemmaToOpfs,GEMMA_WEB_MODEL} from '../src/lib/modelDownload';

const obj=(key:string,value:unknown)=>Object.defineProperty(globalThis,key,{configurable:true,value});
test('Gemma 4 receives system/user turns and opt-in thinking only',()=>{
 const p=formatGemma4Prompt('Use local Hub context','How do I plan tomorrow?');
 assert.ok(p.startsWith('<|turn>system\nUse local Hub context<turn|>'));
 assert.ok(p.includes('<|turn>user\nHow do I plan tomorrow?<turn|>'));
 assert.doesNotMatch(p,/start_of_turn|<\|think\|>/);
 assert.ok(formatGemma4Prompt('System','Question',true).includes('<|turn>system\n<|think|>\n'));
 assert.equal(DEFAULT_GEMMA_SETTINGS.thinkingEnabled,false);
 assert.equal(DEFAULT_GEMMA_SETTINGS.wasmPath,'/gemma-wasm');
});
test('Gemma internal thought and unapproved tool requests are not presented as ordinary answers',()=>{
 const full='<|turn>model\n<|channel>thought\ninternal analysis<channel|>\nAnswer 56.<turn|>';
 assert.equal(gemma4PublicAnswer(full),'Answer 56.');
 assert.equal(gemma4PublicAnswer('<|channel>thought\nstill reasoning'),'');
 assert.match(gemma4PublicAnswer('<|tool_call>action=pay()'),/none was executed/);
});
test('Gallery selection cannot masquerade as embedded inference',async()=>{
 const result=await askGemmaAgent('Why is the sky blue?',{
  captures:[],doordashSettings:DEFAULT_DOORDASH_SETTINGS,
  backendsConfig:DEFAULT_BACKENDS_CONFIG,
  gemmaSettings:{...DEFAULT_GEMMA_SETTINGS,preferredProvider:'edge-gallery'}
 });
 assert.equal(result.provider,'local-rules');
 assert.match(result.reply,/Gemma is NOT running/);
});
test('insecure browser never starts model download',async()=>{
 obj('window',{isSecureContext:false});
 obj('navigator',{storage:{getDirectory:()=>{throw Error('unexpected storage access')}}});
 obj('fetch',()=>{throw Error('unexpected fetch')});
 await assert.rejects(downloadWebGemmaToOpfs(()=>{}),/HTTPS/);
});
test('model download refuses insufficient private storage before network',async()=>{
 obj('window',{isSecureContext:true});
 let networkCalls=0;
 obj('navigator',{storage:{
  getDirectory:async()=>({getDirectoryHandle:async()=>({getFileHandle:async()=>{throw Error('missing model')}})}),
  estimate:async()=>({quota:1_000,usage:0})
 }});
 obj('fetch',()=>{networkCalls++;throw Error('network should not be called')});
 await assert.rejects(downloadWebGemmaToOpfs(()=>{}),/Insufficient browser storage/);
 assert.equal(networkCalls,0);
});
test('model source size is fixed and URL stays in official LiteRT community model',()=>{
 assert.ok(GEMMA_WEB_MODEL.expectedBytes>1_900_000_000);
 assert.equal(new URL(GEMMA_WEB_MODEL.url).hostname,'huggingface.co');
 assert.match(GEMMA_WEB_MODEL.url,/litert-community\/gemma-4-E2B-it-litert-lm/);
});
