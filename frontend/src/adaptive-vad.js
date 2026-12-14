// Calibrated amplitude-based VAD with hysteresis and low-quantile noise tracking.
// It does not identify speakers; competing speech may still activate it.
export class AdaptiveTurnDetector {
  constructor({pauseMs=880,onStart,onAudio,onEnd}){Object.assign(this,{pauseMs,onStart,onAudio,onEnd});this.noise=.003;this.history=[];this.reset();}
  reset(){this.active=false;this.pre=[];this.attack=0;this.quiet=0;this.elapsed=0;this.history=[];}
  calibrate(values){if(values.length){const a=[...values].sort((x,y)=>x-y);this.noise=Math.max(.0005,a[Math.floor(a.length*.5)]);}}
  threshold(playback=false){return Math.max(playback?.025:.006,this.noise*(playback?3.5:2.2));}
  endThreshold(){return Math.max(.003,this.noise*1.45);}
  push(buffer,rms,playback=false){
    const ms=buffer.byteLength/32;
    if(!this.active){
      this.pre.push(buffer);while(this.pre.length>9)this.pre.shift();
      // Track a low percentile, including sudden changes during idle. Do not adapt to playback.
      if(!playback){this.history.push(rms);if(this.history.length>50)this.history.shift();if(this.history.length>=10){const sorted=[...this.history].sort((a,b)=>a-b);const target=Math.max(.0005,sorted[Math.floor(sorted.length*.2)]);this.noise=.90*this.noise+.10*target;}}
      this.attack=rms>=this.threshold(playback)?this.attack+ms:0;
      if(this.attack<(playback?240:160))return;
      this.active=true;this.quiet=0;this.elapsed=0;const pre=this.pre;this.pre=[];this.onStart();for(const frame of pre)this.onAudio(frame);return;
    }
    this.onAudio(buffer);this.elapsed+=ms;this.quiet=rms<this.endThreshold()?this.quiet+ms:0;
    if(this.quiet>=this.pauseMs||this.elapsed>=60000)this.finish();
  }
  finish(){const active=this.active;this.reset();if(active)this.onEnd();}
}
