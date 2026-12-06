import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {PCMResampler} from '../frontend/src/microphone.js';
const code=fs.readFileSync(new URL('../frontend/public/pcm-worklet.js',import.meta.url),'utf8');
for(const rate of [16000,44100,48000]){
  let chunks=[],Processor;
  const realm={sampleRate:rate,AudioWorkletProcessor:class{constructor(){this.port={postMessage:b=>chunks.push(new Int16Array(b))}}},registerProcessor:(_,p)=>Processor=p};
  vm.runInNewContext(code,realm);
  const proc=new Processor();
  const source=Float32Array.from({length:rate},(_,i)=>0.25*Math.sin(2*Math.PI*440*i/rate));
  for(let i=0;i<source.length;i+=128){
    const input=source.subarray(i,i+128),output=new Float32Array(input.length).fill(1);
    assert.equal(proc.process([[input]],[[output]]),true);
    assert(output.every(v=>v===0),'processor output must be silent to prevent microphone feedback');
  }
  assert.equal(chunks.length,25,'one second must generate 25 40ms chunks');
  const compat=[];const resampler=new PCMResampler(rate,b=>compat.push(new Int16Array(b)));
  for(let i=0;i<source.length;i+=2048)resampler.push(source.subarray(i,i+2048));
  assert.equal(compat.length,25);
  for(let i=0;i<25;i++){
    assert.deepEqual([...chunks[i]],[...compat[i]]);
    assert(chunks[i].some(v=>Math.abs(v)>2000),'captured PCM should not be silent');
  }
  console.log(rate+' Hz: 16000 non-silent PCM samples, both engines agree');
}
