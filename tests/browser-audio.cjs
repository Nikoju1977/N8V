'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,acceptDownloads:true,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:8080'?route.continue():route.abort());
  await page.goto('http://127.0.0.1:8080/',{waitUntil:'domcontentloaded'});
  await page.locator('#audioStart').click();
  await page.waitForFunction(()=>audio?.ctx.state==='running');
  await page.locator('#rec').click();
  await page.waitForFunction(()=>!!recorder);
  await page.locator('#play').click();
  await page.waitForFunction(()=>isPlaying);
  await page.waitForFunction(()=>recFrames>=audio.ctx.sampleRate*2,null,{timeout:20000});
  const pending=page.waitForEvent('download');
  await page.locator('#stop').click();
  const download=await pending;
  assert.match(download.suggestedFilename(),/\.wav$/i);
  const bytes=await fs.readFile(await download.path());
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.toString('ascii',8,12),'WAVE');
  assert.equal(bytes.readUInt32LE(4),bytes.length-8);
  assert.equal(bytes.readUInt16LE(22),2);
  assert.equal(bytes.readUInt16LE(34),16);
  assert.equal(bytes.readUInt32LE(40),bytes.length-44);
  const rate=bytes.readUInt32LE(24);let sum=0,peak=0;
  for(let i=44;i+1<bytes.length;i+=2){const v=bytes.readInt16LE(i);sum+=v*v;peak=Math.max(peak,Math.abs(v));}
  const rms=Math.sqrt(sum/((bytes.length-44)/2));
  assert.ok(rate>=22050&&rate<=96000);assert.ok(rms>100,'silent capture');assert.ok(peak>100&&peak<=32768);
  assert.ok((bytes.length-44)/(4*rate)>=1.9,'capture too short');
  const saved=await page.evaluate(()=>snapshot());
  const changed=JSON.parse(saved);changed.settings.bpm=123;
  await page.evaluate(p=>restore(p),JSON.stringify(changed));
  assert.equal(await page.locator('#bpm').inputValue(),'123');
  await page.evaluate(p=>restore(p),saved);
  assert.equal(await page.locator('#bpm').inputValue(),String(JSON.parse(saved).settings.bpm));
  assert.deepEqual(errors,[]);
  console.log('REAL WEB AUDIO PASS',JSON.stringify({rate,bytes:bytes.length,rms,peak}));
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
