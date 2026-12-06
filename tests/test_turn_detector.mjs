import assert from 'node:assert/strict';
import {TurnDetector} from '../frontend/src/turn-detector.js';
const frames=[],events=[];
const d=new TurnDetector({onStart:()=>events.push('start'),onAudio:b=>frames.push(b),onEnd:()=>events.push('end')});
const frame=new ArrayBuffer(1280);
function feed(n,rms,playback=false){for(let i=0;i<n;i++)d.push(frame,rms,playback);}
feed(50,.002);assert.deepEqual(events,[]);
feed(2,.06);assert.deepEqual(events,[]);
feed(1,.06);assert.deepEqual(events,['start']);assert.equal(frames.length,9,'prefix includes speech onset');
feed(20,.06);feed(12,.001);assert.equal(d.active,true,'a 480ms pause does not end the turn');
feed(12,.05);feed(21,.002);assert.deepEqual(events,['start']);
feed(1,.002);assert.deepEqual(events,['start','end'],'automatically finishes at 880ms');
const count=frames.length;feed(100,.002);assert.equal(frames.length,count,'no PCM sent during idle');
feed(3,.07);feed(10,.07);feed(22,.001);assert.deepEqual(events,['start','end','start','end'],'second turn without button');
feed(20,.015,true);assert.equal(d.active,false,'low echo ignored during playback');
feed(5,.09,true);assert.equal(d.active,true,'strong sustained user audio can interrupt');
d.finish();d.finish();assert.deepEqual(events,['start','end','start','end','start','end'],'one end per turn');
console.log('Verified automatic speech onset, pre-roll, pause tolerance, repeated turns and barge-in threshold.');
