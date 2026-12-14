import {appliedBrowserOptions} from './acoustic.js';
// Native microphone acquisition shared by the recorder and live PCM capture.
export async function openMicrophone({deviceId='',rawMic=false,acoustics}={}){
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('Microphone capture requires localhost or HTTPS.');
  const audio={channelCount:{ideal:1},...appliedBrowserOptions({rawMic,acoustics})};
  if(deviceId)audio.deviceId={exact:deviceId};
  try{return await navigator.mediaDevices.getUserMedia({audio});}
  catch(e){throw Error('Microphone: '+e.name+' — '+e.message);}
}

// Streaming 16kHz signed PCM; carries fractional sample phase across callbacks.
export class PCMResampler {
  constructor(rate,emit){this.rate=rate;this.emit=emit;this.phase=0;this.sum=0;this.count=0;this.buffer=new Int16Array(640);this.offset=0;}
  push(samples){
    for(const s of samples){
      this.sum+=s;this.count++;this.phase+=16000;
      if(this.phase>=this.rate){
        this.phase-=this.rate;const v=Math.max(-1,Math.min(1,this.sum/this.count));
        this.buffer[this.offset++]=v<0?v*32768:v*32767;this.sum=0;this.count=0;
        if(this.offset===this.buffer.length){const ready=this.buffer;this.buffer=new Int16Array(640);this.offset=0;this.emit(ready.buffer);}
      }
    }
  }
}
