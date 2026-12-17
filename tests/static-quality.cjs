'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
test('entry point and essential controls',()=>{
 assert.match(html,/<!doctype html>/i);
 assert.match(html,/<meta\b[^>]*name=["']viewport["']/i);
 for(const id of ["audioStart","play","stop","bpm","rec","savePatch","loadPatch","panic"]){
  assert(new RegExp('\\bid=["\']'+id+'["\']').test(html),'Missing control: '+id);
 }
});
test('classic inline JavaScript parses, local scripts exist',()=>{
 const matches=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
 let count=0;
 for(const [,attrs,body] of matches){
  const src=attrs.match(/\bsrc=["']([^"']+)["']/i);
  if(src&&!/^(?:https?:|\/\/)/i.test(src[1])){
   const target=path.resolve(root,src[1]);
   assert(target.startsWith(root+path.sep)&&fs.existsSync(target),'Missing local script');
  }
  if(body.trim()&&!/\btype=["'](?:application\/json|importmap|module)["']/i.test(attrs)){new vm.Script(body);count++;}
 }
 assert(count>0,'Expected at least one inline script');
 for(const file of ["service-worker.js"])new vm.Script(fs.readFileSync(path.join(root,file),'utf8'),{filename:file});
});
test('PWA manifest and local icons',()=>{const m=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8'));assert(m.name&&m.start_url);for(const icon of m.icons||[]){const target=path.resolve(root,icon.src);assert(target.startsWith(root+path.sep)&&fs.existsSync(target),'Missing icon');}});

test('real PCM encoder clips, silences invalid samples and preserves channel order',async()=>{
 const begin=html.indexOf('function pcm16Stereo('),end=html.indexOf('async function startRecording()',begin);
 assert(begin>=0&&end>begin);
 const {pcm16Stereo,encodeWav}=vm.runInNewContext(html.slice(begin,end)+'\n;({pcm16Stereo,encodeWav})',{Blob,Uint8Array,DataView,ArrayBuffer});
 const chunk=pcm16Stereo(new Float32Array([-1,1,NaN,0.5]),new Float32Array([1,-1,Infinity,-0.5]));
 const wav=encodeWav([chunk],4,48000);
 const buf=Buffer.from(await wav.arrayBuffer());
 assert.equal(wav.type,'audio/wav');assert.equal(buf.length,60);assert.equal(buf.toString('ascii',0,4),'RIFF');assert.equal(buf.readUInt32LE(4),52);assert.equal(buf.toString('ascii',8,12),'WAVE');assert.equal(buf.readUInt16LE(22),2);assert.equal(buf.readUInt32LE(24),48000);assert.equal(buf.readUInt16LE(34),16);assert.equal(buf.readUInt32LE(40),16);
 assert.deepEqual(Array.from({length:8},(_,i)=>buf.readInt16LE(44+2*i)),[-32768,32767,32767,-32768,0,0,16383,-16384]);
 const clipped=pcm16Stereo(new Float32Array([2,-2,0]),new Float32Array([-2,2,0]),2);
 assert.equal(clipped.byteLength,8);
 assert.equal(encodeWav([clipped,clipped],4,44100).size,60);
 assert.throws(()=>encodeWav([clipped],3,44100),/incohérente/);
 assert.throws(()=>pcm16Stereo(new Float32Array(2),new Float32Array(1)),/invalide/);
});

test('offline worker preserves unrelated caches and only handles its own scope',async()=>{
 const listeners={},deleted=[],seen=[];
 const cache={match:async req=>{seen.push(req.url||req);return 'own-cache';},put:async()=>{}};
 const self={registration:{scope:'https://example.test/N8V/'},addEventListener:(name,fn)=>listeners[name]=fn,clients:{claim:async()=>{}},skipWaiting:async()=>{}};
 const caches={keys:async()=>['niko-analog37-v3','niko-analog37-v4','other-app-v7'],delete:async key=>deleted.push(key),open:async key=>{assert.equal(key,'niko-analog37-v4');return cache;}};
 vm.runInNewContext(fs.readFileSync(path.join(root,'service-worker.js'),'utf8'),{self,caches,URL,Response,fetch:async()=>{throw Error('offline');}});
 let work;listeners.activate({waitUntil:p=>work=p});await work;assert.deepEqual(deleted,['niko-analog37-v3']);
 for(const url of ['https://example.test/other/index.html','https://other.test/N8V/index.html']){let called=false;listeners.fetch({request:{method:'GET',mode:'navigate',url},respondWith:()=>called=true});assert.equal(called,false);}
 let response;listeners.fetch({request:{method:'GET',mode:'navigate',url:'https://example.test/N8V/'},respondWith:p=>response=p});
 assert.equal(await response,'own-cache');assert.deepEqual(seen,['https://example.test/N8V/']);
});

test('patch validation rejects unsafe tempo and oscillator values without changing current state',()=>{
 const s=html.slice(html.indexOf('const S={'),html.indexOf('function human('));
 const begin=html.indexOf('function validatePatch('),end=html.indexOf('function restore(',begin);
 assert(begin>=0&&end>begin);
 const {validatePatch,state}=vm.runInNewContext(s+html.slice(begin,end)+';({validatePatch,state:S})');
 const make=()=>({version:1,settings:{bpm:132,osc1wave:'square'},drumPattern:Array.from({length:8},()=>Array(16).fill(0)),bassSteps:Array(16).fill(null),melodySteps:Array(64).fill(null)});
 const valid=make();valid.bassSteps[0]={note:36,accent:true};valid.melodySteps[0]=48;assert.equal(validatePatch(JSON.stringify(valid)).settings.osc1wave,'square');
 const invalid=[p=>p.settings.bpm=0,p=>p.settings.bpm=-120,p=>p.settings.osc1wave='invalid',p=>p.settings.cutoff=0,p=>p.settings.seqPage=4,p=>p.settings.arpDiv='0',p=>p.drumPattern[0][0]=99,p=>p.bassSteps[0]={note:36},p=>p.melodySteps.pop(),p=>p.version=2];
 for(const mutate of invalid){const p=make();mutate(p);assert.throws(()=>validatePatch(JSON.stringify(p)));assert.equal(state.bpm,132);assert.equal(state.osc1wave,'sawtooth');}
});
