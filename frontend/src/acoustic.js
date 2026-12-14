// Dependency-free streaming PCM16 conditioning. 16 kHz mono, 512-point STFT,
// 160-sample hop; normalized overlap-add, fixed 352-sample analysis delay.
// This is classical DSP, not a speech-separation or neural denoising model.
export const SAMPLE_RATE=16000, FFT_SIZE=512, HOP=160, CALIBRATION_FRAMES=30;
export const DEFAULT_ACOUSTICS=Object.freeze({enabled:false,echoCancellation:true,noiseSuppression:true,autoGainControl:true,highpass:true,denoise:true,adaptiveVad:true,networkGuard:true,geminiVad:'noise',reduction:.85});
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export function rmsPCM(buffer){let sum=0;const a=new Int16Array(buffer);for(const i of a)sum+=(i/32768)**2;return Math.sqrt(sum/Math.max(1,a.length))}
export const dbfs=x=>20*Math.log10(Math.max(1e-7,x));
export function pcm16(x){return Math.round(clamp(x,-1,32767/32768)*32768);}
export function fft(re,im,inverse=false){
  const n=re.length;
  for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
  for(let len=2;len<=n;len*=2){const a=(inverse?2:-2)*Math.PI/len;const cr=Math.cos(a),ci=Math.sin(a);for(let i=0;i<n;i+=len){let wr=1,wi=0;for(let j=0;j<len/2;j++){const k=i+j,m=k+len/2,tr=wr*re[m]-wi*im[m],ti=wr*im[m]+wi*re[m];re[m]=re[k]-tr;im[m]=im[k]-ti;re[k]+=tr;im[k]+=ti;const nr=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=nr;}}}
  if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}
}
export class Conditioner{
  constructor(options={}){
    this.options={...DEFAULT_ACOUSTICS,...options};this.win=Float64Array.from({length:FFT_SIZE},(_,i)=>Math.sqrt(.5-.5*Math.cos(2*Math.PI*(i+.5)/FFT_SIZE)));
    this.input=new Float64Array(FFT_SIZE);this.out=new Float64Array(FFT_SIZE);this.weight=new Float64Array(FFT_SIZE);this.noise=new Float64Array(FFT_SIZE/2+1);this.gain=new Float64Array(FFT_SIZE/2+1).fill(1);
    this.hpX=0;this.hpY=0;this.calHops=0;this.calFrames=0;this.rawSq=0;this.processedSq=0;this.samples=0;this.clipped=0;
  }
  get calibrated(){return this.calFrames>=CALIBRATION_FRAMES;}
  process(buffer,calibrating=false){
    const raw=new Int16Array(buffer);
    if(!this.options.enabled)return buffer;
    if(raw.length%HOP!==0)throw Error('Conditioner expects whole 10 ms PCM hops');
    const result=new Int16Array(raw.length);
    for(let pos=0;pos<raw.length;pos+=HOP){
      const hop=new Float64Array(HOP);
      for(let i=0;i<HOP;i++){let x=raw[pos+i]/32768;if(Math.abs(raw[pos+i])>=32760)this.clipped++;this.rawSq+=x*x;
        if(this.options.highpass){const y=.954*(this.hpY+x-this.hpX);this.hpX=x;this.hpY=y;x=y;}hop[i]=x;}
      if(!this.options.denoise){for(let i=0;i<HOP;i++)result[pos+i]=pcm16(hop[i]);continue;}
      this.input.copyWithin(0,HOP);this.input.set(hop,FFT_SIZE-HOP);
      const re=Float64Array.from(this.input,(x,i)=>x*this.win[i]),im=new Float64Array(FFT_SIZE);fft(re,im);
      for(let k=0;k<=FFT_SIZE/2;k++){
        const p=re[k]*re[k]+im[k]*im[k];
        if(calibrating){this.noise[k]+=(p-this.noise[k])/(this.calHops+1);}
        else if(p<this.noise[k]*1.6){this.noise[k]=.98*this.noise[k]+.02*p;}
        // Conservative gain floor preserves speech; track lesser-power bins for drift.
        const desired=calibrating?1:Math.sqrt(Math.max(.035,1-clamp(this.options.reduction,0,1.5)*this.noise[k]/Math.max(1e-10,p)));
        this.gain[k]=calibrating?1:.35*this.gain[k]+.65*desired;
        re[k]*=this.gain[k];im[k]*=this.gain[k];if(k>0&&k<FFT_SIZE/2){re[FFT_SIZE-k]*=this.gain[k];im[FFT_SIZE-k]*=this.gain[k];}
      }
      if(calibrating)this.calHops++;
      fft(re,im,true);
      for(let i=0;i<FFT_SIZE;i++){this.out[i]+=re[i]*this.win[i];this.weight[i]+=this.win[i]*this.win[i];}
      for(let i=0;i<HOP;i++)result[pos+i]=pcm16(this.out[i]/Math.max(1e-9,this.weight[i]));
      this.out.copyWithin(0,HOP);this.out.fill(0,FFT_SIZE-HOP);this.weight.copyWithin(0,HOP);this.weight.fill(0,FFT_SIZE-HOP);
    }
    for(const x of result)this.processedSq+=(x/32768)**2;
    this.samples+=raw.length;if(calibrating)this.calFrames++;
    return result.buffer;
  }
  metrics(){return {beforeDb:dbfs(Math.sqrt(this.rawSq/Math.max(1,this.samples))),afterDb:dbfs(Math.sqrt(this.processedSq/Math.max(1,this.samples))),clippingPct:100*this.clipped/Math.max(1,this.samples),calibrated:this.calibrated};}
}
export function appliedBrowserOptions(options){
  const cfg=options.acoustics;
  if(cfg?.enabled)return {echoCancellation:!!cfg.echoCancellation,noiseSuppression:!!cfg.noiseSuppression,autoGainControl:!!cfg.autoGainControl};
  return {echoCancellation:!options.rawMic,noiseSuppression:!options.rawMic,autoGainControl:!options.rawMic};
}
// Deterministic digital test mixture. Scaling both sources together preserves target SNR.
export function mixAtSNR(speech,noise,snrDb){
  if(!speech.length||!noise.length)throw Error('Both speech and noise recordings must contain audio.');
  let signal=0,nPower=0;
  for(let i=0;i<speech.length;i++){signal+=speech[i]**2;nPower+=noise[i%noise.length]**2;}
  if(signal<1e-10||nPower<1e-10)throw Error('Speech/noise recording is silent.');
  const gain=Math.sqrt(signal/nPower)*10**(-snrDb/20);
  let peak=0;const mixed=Float32Array.from(speech,(v,i)=>{const value=v+noise[i%noise.length]*gain;peak=Math.max(peak,Math.abs(value));return value});
  const scale=peak>.95?.95/peak:1;
  return {mixed:Float32Array.from(mixed,v=>v*scale),noiseGain:gain*scale,signalGain:scale};
}
export function wavBlob(samples,sampleRate=16000){
  const buf=new ArrayBuffer(44+samples.length*2),v=new DataView(buf);
  const str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,buf.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,pcm16(samples[i]),true);return new Blob([buf],{type:'audio/wav'});
}
export function controlledAB(speech,noise,snrDb,options){
  const {mixed,noiseGain,signalGain}=mixAtSNR(speech,noise,snrDb);
  const c=new Conditioner({...options,enabled:true});
  // Learn a noise-only profile from the SAME noise recording at the scaled level.
  const size=640;
  for(let f=0;f<CALIBRATION_FRAMES;f++){
    const frame=Int16Array.from({length:size},(_,i)=>pcm16(noise[(f*size+i)%noise.length]*noiseGain));
    c.process(frame.buffer,true);
  }
  // Include tail padding to compensate for fixed STFT delay in the comparison files.
  const delay=options.denoise?FFT_SIZE-HOP:0;
  const paddedLength=Math.ceil((mixed.length+delay)/size)*size;
  const padded=new Int16Array(paddedLength);for(let i=0;i<mixed.length;i++)padded[i]=pcm16(mixed[i]);
  const output=new Int16Array(paddedLength);
  for(let off=0;off<paddedLength;off+=size){output.set(new Int16Array(c.process(padded.slice(off,off+size).buffer,false)),off);}
  return {before:mixed,after:Float32Array.from(output.slice(delay,delay+mixed.length),x=>x/32768),snrDb,signalGain,noiseGain};
}

// A sustained queue, rather than a momentary spike, triggers the circuit breaker.
// Photos share the socket; a bounded grace period lets a normal JPEG drain.
export class BacklogGuard{
  constructor({threshold=32000,duration=1000}={}){this.threshold=threshold;this.duration=duration;this.since=null;this.graceUntil=0;}
  photo(now){this.graceUntil=now+2000;this.since=null;}
  observe(bytes,now){
    if(now<this.graceUntil||bytes<=this.threshold){this.since=null;return false;}
    if(this.since===null)this.since=now;
    return now-this.since>=this.duration;
  }
}
