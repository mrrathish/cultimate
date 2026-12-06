/* Continuous streaming resampler with phase carried across render quanta. */
class PCM16Processor extends AudioWorkletProcessor {
  constructor(){super();this.phase=0;this.sum=0;this.count=0;this.chunk=new Int16Array(640);this.offset=0;}
  process(inputs,outputs){for(const channel of outputs[0]||[])channel.fill(0);const a=inputs[0]?.[0];if(!a)return true;
    for(let i=0;i<a.length;i++){
      this.sum+=a[i];this.count++;this.phase+=16000;
      if(this.phase>=sampleRate){
        this.phase-=sampleRate;const v=Math.max(-1,Math.min(1,this.sum/this.count));
        this.chunk[this.offset++]=v<0?v*32768:v*32767;this.sum=0;this.count=0;
        if(this.offset===this.chunk.length){const copy=this.chunk.buffer;this.port.postMessage(copy,[copy]);this.chunk=new Int16Array(640);this.offset=0;}
      }
    }return true;
  }
}
registerProcessor('pcm16',PCM16Processor);
