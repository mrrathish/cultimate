// Lightweight, language-independent, amplitude-based endpointer.
// Uses 40ms PCM frames, not browser speech recognition or transcription.
export class TurnDetector {
  constructor({pauseMs=880,onStart,onAudio,onEnd}){
    this.pauseMs=pauseMs;this.onStart=onStart;this.onAudio=onAudio;this.onEnd=onEnd;
    this.noise=.003;this.reset();
  }
  reset(){this.active=false;this.pre=[];this.attack=0;this.quiet=0;this.elapsed=0;}
  threshold(playback=false){return Math.max(playback ? .035 : .009,Math.min(.12,this.noise*(playback?5:3)));}
  push(buffer,rms,playback=false){
    const ms=buffer.byteLength/32; // 16-bit mono PCM at 16kHz
    const start=this.threshold(playback);
    if(!this.active){
      this.pre.push(buffer);while(this.pre.length>9)this.pre.shift();
      const above=rms>=start;
      if(!above&&!playback){this.noise=.96*this.noise+.04*Math.max(.0005,rms);}
      this.attack=above?this.attack+ms:0;
      if(this.attack<(playback?200:120))return;
      this.active=true;this.quiet=0;this.elapsed=0;
      const pre=this.pre;this.pre=[];
      this.onStart();
      for(const frame of pre)this.onAudio(frame);
      return;
    }
    this.onAudio(buffer);this.elapsed+=ms;
    const end=Math.max(.006,Math.min(.09,this.noise*1.9));
    this.quiet=rms>=end?0:this.quiet+ms;
    if(this.quiet>=this.pauseMs||this.elapsed>=60000)this.finish();
  }
  finish(){const wasActive=this.active;this.reset();if(wasActive)this.onEnd();}
}
