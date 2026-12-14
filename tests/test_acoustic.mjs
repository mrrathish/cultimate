import assert from 'node:assert/strict';
import {Conditioner,CALIBRATION_FRAMES,fft,pcm16,controlledAB,mixAtSNR,appliedBrowserOptions,rmsPCM,BacklogGuard} from '../frontend/src/acoustic.js';
import {AdaptiveTurnDetector} from '../frontend/src/adaptive-vad.js';
import {LiveSession} from '../frontend/src/live.js';

const baseline=new Conditioner({enabled:false});
const input=Int16Array.from({length:640},(_,i)=>Math.sin(i*.2)*10000).buffer;
assert.equal(baseline.process(input),input,'OFF passes exact original PCM object');
assert.deepEqual(appliedBrowserOptions({rawMic:false,acoustics:{enabled:false}}),{echoCancellation:true,noiseSuppression:true,autoGainControl:true});
assert.deepEqual(appliedBrowserOptions({rawMic:true,acoustics:{enabled:false}}),{echoCancellation:false,noiseSuppression:false,autoGainControl:false});
assert.equal(appliedBrowserOptions({rawMic:true,acoustics:{enabled:true,noiseSuppression:true}}).noiseSuppression,true);
const re=Float64Array.from({length:512},(_,i)=>Math.sin(i*.22)+.2*Math.cos(i*.05)),original=re.slice(),im=new Float64Array(512);
fft(re,im);fft(re,im,true);assert.ok(re.every((v,i)=>Math.abs(v-original[i])<1e-10));
const noFilter=new Conditioner({enabled:true,highpass:false,denoise:false});
assert.deepEqual(new Int16Array(noFilter.process(input)),new Int16Array(input));
let seed=47;function random(){seed=(1664525*seed+1013904223)>>>0;return (seed/4294967296)*2-1;}
const noise=Float32Array.from({length:16000},(_,i)=>.08*Math.sin(2*Math.PI*100*i/16000)+.025*random());
const speech=Float32Array.from({length:16000},(_,i)=>.2*Math.sin(2*Math.PI*640*i/16000)*(.3+.7*Math.sin(i*.0006)**2));
const m=mixAtSNR(speech,noise,5),power=a=>a.reduce((s,v)=>s+v*v,0);
assert.ok(Math.abs(10*Math.log10(power(speech)*m.signalGain**2/(power(noise)*m.noiseGain**2))-5)<1e-6);
const ab=controlledAB(speech,noise,5,{highpass:true,denoise:true,reduction:.85});
assert.equal(ab.before.length,ab.after.length);assert.ok(ab.after.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
const pass=controlledAB(speech,noise,5,{highpass:false,denoise:true,reduction:0});
const error=pass.after.slice(1000).map((v,i)=>v-pass.before[i+1000]);assert.ok(Math.sqrt(power(error)/error.length)<.0001,'unity spectral processing aligns the audio');
const hp=new Conditioner({enabled:true,highpass:true,denoise:false});let lo,hi;
for(let i=0;i<10;i++)lo=rmsPCM(hp.process(Int16Array.from({length:640},(_,j)=>pcm16(.2*Math.sin(2*Math.PI*40*(i*640+j)/16000))).buffer));
for(let i=0;i<10;i++)hi=rmsPCM(hp.process(Int16Array.from({length:640},(_,j)=>pcm16(.2*Math.sin(2*Math.PI*1000*(i*640+j)/16000))).buffer));
assert.ok(lo<hi*.4,'highpass reduces low-frequency rumble more than speech-band tone');
const den=new Conditioner({enabled:true,denoise:true,highpass:false,reduction:.95});const tone=Int16Array.from({length:640},(_,i)=>pcm16(.1*Math.sin(2*Math.PI*400*i/16000))).buffer;
for(let i=0;i<CALIBRATION_FRAMES;i++)den.process(tone,true);
let atten;for(let i=0;i<10;i++)atten=rmsPCM(den.process(tone,false));
assert.ok(atten<rmsPCM(tone)*.5,'calibrated stationary tone attenuated');
const events=[];const d=new AdaptiveTurnDetector({onStart:()=>events.push('start'),onAudio:()=>{},onEnd:()=>events.push('end')});const frame=new ArrayBuffer(1280);
d.calibrate(Array(10).fill(.03));for(let i=0;i<100;i++)d.push(frame,.03);assert.deepEqual(events,[]);
for(let i=0;i<6;i++)d.push(frame,.12);assert.deepEqual(events,['start']);
for(let i=0;i<22;i++)d.push(frame,.03);assert.deepEqual(events,['start','end']);
console.log('Verified bypass, FFT reconstruction, exact controlled SNR, delay alignment, rumble and stationary tone attenuation, calibrated VAD.');
// Test recorded replay sends 40ms frames and keeps start/end boundary order without network.
globalThis.WebSocket={OPEN:1};
const ev=[],wsSent=[],s=new LiveSession(e=>ev.push(e));Object.assign(s,{ready:true,manual:true,muted:true,calibrationCount:0,calibrationTotal:0,ws:{readyState:1,bufferedAmount:0,send:x=>wsSent.push(x)},latencies:[],turnLatencies:[],localStarts:0,localEnds:0,responsePending:false});
await s.replayPCM(new Float32Array(800).fill(.02),{variant:'before'});
assert.equal(JSON.parse(wsSent[0]).type,'begin_turn');assert.equal(wsSent[1].byteLength,1280);assert.equal(wsSent[2].byteLength,1280);assert.equal(JSON.parse(wsSent[3]).type,'finish_turn');
assert.equal(s.responsePending,true);await assert.rejects(()=>s.replayPCM(new Float32Array(640)),/previous response/);
console.log('Verified paced manual replay boundaries and prevention of overlapping replay.');

const guard=new BacklogGuard();assert.equal(guard.observe(40000,0),false);assert.equal(guard.observe(40000,999),false);assert.equal(guard.observe(40000,1000),true);assert.equal(guard.observe(1000,1001),false);guard.photo(1100);assert.equal(guard.observe(100000,3000),false);assert.equal(guard.observe(100000,3100),false);assert.equal(guard.observe(100000,4100),true);console.log('Verified sustained queue guard and bounded photo grace.');
