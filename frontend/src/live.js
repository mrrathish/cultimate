import {TurnDetector} from './turn-detector.js';
import {openMicrophone,PCMResampler} from './microphone.js';
import {Conditioner,DEFAULT_ACOUSTICS,CALIBRATION_FRAMES,rmsPCM,appliedBrowserOptions,dbfs,pcm16,BacklogGuard} from './acoustic.js';
import {AdaptiveTurnDetector} from './adaptive-vad.js';
export async function jpegData(file) {
  if(!file.type.startsWith('image/') || file.size>12*1024*1024) throw Error('Choose an image smaller than 12 MB.');
  const img=await createImageBitmap(file); try {
    const scale=Math.min(1,1024/Math.max(img.width,img.height));
    const canvas=document.createElement('canvas'); canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',.82);
  } finally {img.close();}
}

export class LiveSession {
  constructor(onEvent){this.onEvent=onEvent;this.sources=new Set();this.ready=false;this.lastSpeech=0;this.next=0;this.waiting=false;this.muted=false;this.closed=false;this.rate=24000;this.micBytes=0;this.rxBytes=0;this.playedChunks=0;this.lastReport=0;this.rms=0;this.streamOpen=false;this.manual=false;this.micPeak=0;this.micCaptured=0;this.testChunks=[];this.testRecording=false;}
  async start(options){
    this.acoustics={...DEFAULT_ACOUSTICS,...options.acoustics};this.conditioner=new Conditioner(this.acoustics);this.backlogGuard=new BacklogGuard();
    this.calibrationTotal=this.acoustics.enabled&&(this.acoustics.denoise||(this.acoustics.adaptiveVad&&options.turnMode==='handsfree'))?CALIBRATION_FRAMES+10:0;this.calibrationCount=0;this.calibrationLevels=[];this.conditioningMs=0;this.conditioningFrames=0;this.queuePeak=0;this.droppedFrames=0;this.rtt=null;this.maxRtt=0;this.latencies=[];this.turnLatencies=[];this.turnEndedAt=null;this.localStarts=0;this.localEnds=0;this.localBargeIns=0;this.playbackGaps=0;this.lastFrameReceived=0;this.captureFrames=0;this.rawPower=0;this.filteredPower=0;this.clippedSamples=0;this.totalSamples=0;this.startedAt=performance.now();this.requestedSettings=appliedBrowserOptions(options);
    this.manual=options.turnMode==='manual';this.handsfree=options.turnMode==='handsfree';this.muted=this.manual;
    this.awaitingReply=false;this.responsePending=false;this.toolBusy=false;this.lastVoiceState='';
    if(this.handsfree){const Detector=this.acoustics.enabled&&this.acoustics.adaptiveVad?AdaptiveTurnDetector:TurnDetector;this.detector=new Detector({
      pauseMs:options.pauseMs||880,
      onStart:()=>{this.localStarts++;if(this.sources.size)this.localBargeIns++;this.clearAudio();this.awaitingReply=false;this.send({type:'begin_turn'});this.streamOpen=true;this.lastSpeech=performance.now();this.waiting=true;this.voiceState();},
      onAudio:b=>this.forwardPCM(b),
      onEnd:()=>{this.localEnds++;this.turnEndedAt=performance.now();this.responsePending=true;this.send({type:'finish_turn'});this.streamOpen=false;this.awaitingReply=true;this.voiceState();}
    });}
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone access requires localhost or HTTPS.');
    this.ctx=new AudioContext();await this.ctx.resume();
    this.ctx.onstatechange=()=>this.report(true);
    this.stream=await openMicrophone(options);
    if(this.closed){this.stream.getTracks().forEach(t=>t.stop());return;}
    await this.ctx.resume();
    if(this.closed)return;
    this.input=this.ctx.createMediaStreamSource(this.stream);
    this.captureMode=options.captureMode==='compat'?'compat':'worklet';
    // Both processors write silence explicitly. Keep the graph pulled by the
    // destination without muting the graph using a zero-gain node.
    if(this.captureMode==='worklet'){
      try{
        await this.ctx.audioWorklet.addModule('/pcm-worklet.js?v=3');
        if(this.closed)return;
        this.node=new AudioWorkletNode(this.ctx,'pcm16',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'});
        this.node.port.onmessage=e=>this.capture(e.data);
        this.node.onprocessorerror=()=>this.onEvent({type:'playback_error',message:'PCM capture processor failed. Reconnect using Compatibility capture.'});
      }catch(e){
        if(this.closed)return;
        this.captureMode='compat';
        this.onEvent({type:'notice',message:'AudioWorklet unavailable; using compatibility capture.'});
      }
    }
    if(this.captureMode==='compat'){
      this.node=this.ctx.createScriptProcessor(2048,1,1);
      const resampler=new PCMResampler(this.ctx.sampleRate,b=>this.capture(b));
      this.node.onaudioprocess=e=>{
        e.outputBuffer.getChannelData(0).fill(0);
        if(e.inputBuffer.numberOfChannels)resampler.push(e.inputBuffer.getChannelData(0));
      };
    }
    this.input.connect(this.node).connect(this.ctx.destination);
    const url=new URL('/api/live',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';
    this.ws=new WebSocket(url);this.ws.binaryType='arraybuffer';
    this.ws.onopen=()=>this.send({type:'start',mode:options.mode,language:options.language,farm:options.farm,turnMode:options.turnMode,...(this.acoustics.enabled&&options.turnMode==='auto'?{vadProfile:this.acoustics.geminiVad}:{})});
    this.ws.onmessage=e=>{
      if(this.closed)return;
      if(typeof e.data!=='string'){this.rxBytes+=e.data.byteLength;if(this.handsfree&&this.detector.active)return;this.awaitingReply=false;try{this.play(e.data)}catch(err){this.onEvent({type:'playback_error',message:err.message})}this.report(this.rxBytes===e.data.byteLength);return;}
      let ev;try{ev=JSON.parse(e.data)}catch{return;}
      if(ev.type==='ready'){this.ready=true;this.report(true);this.voiceState();{this.pingTimer=setInterval(()=>{if(this.ws?.readyState===WebSocket.OPEN&&this.ws.bufferedAmount<4096)this.send({type:'ping',sent:performance.now()});},2000);}}
      if(ev.type==='pong'&&Number.isFinite(ev.sent)){this.rtt=Math.max(0,performance.now()-ev.sent);this.maxRtt=Math.max(this.maxRtt,this.rtt);this.report(true);return;}
      if(ev.type==='turn_complete'){this.replyChunkSeen=false;this.responsePending=false;this.awaitingReply=false;this.voiceState();}
      if(ev.type==='tool_busy'){this.toolBusy=ev.busy;if(ev.busy)this.detector?.finish();this.voiceState();}
      if(ev.type==='audio_format'&&Number.isInteger(ev.rate)&&ev.rate>=8000&&ev.rate<=96000)this.rate=ev.rate;
      if(ev.type==='interrupted'){this.clearAudio();this.waiting=true;this.voiceState();}
      if(ev.type==='error'){this.onEvent(ev);this.stop();return;}
      this.onEvent(ev);
    };
    this.ws.onerror=()=>this.onEvent({type:'error',message:'Voice connection failed. Verify backend, authentication and Gemini configuration.'});
    this.ws.onclose=()=>{if(!this.closed){this.onEvent({type:'closed'});this.stop();}};
  }
  capture(buffer){
      if(this.closed)return;
      const raw=buffer;const samples=new Int16Array(raw);const before=rmsPCM(raw);
      this.rawRms=before;this.rawPower+=before*before;
      for(const sample of samples)if(Math.abs(sample)>=32760)this.clippedSamples++;
      this.totalSamples+=samples.length;
      const calibrating=this.calibrationCount<this.calibrationTotal;
      if(this.acoustics.enabled){
        const t=performance.now();buffer=this.conditioner.process(raw,calibrating&&this.calibrationCount<CALIBRATION_FRAMES);
        this.conditioningMs+=performance.now()-t;this.conditioningFrames++;
      }
      const rms=rmsPCM(buffer);this.filteredPower+=rms*rms;this.captureFrames++;
      if(calibrating){
        if(this.calibrationCount>=CALIBRATION_FRAMES)this.calibrationLevels.push(rms);
        this.calibrationCount++;
        if(this.calibrationCount===this.calibrationTotal){this.detector?.calibrate?.(this.calibrationLevels);this.onEvent({type:'acoustic_calibrated'});}
      }
      this.rms=rms;this.micPeak=Math.max(this.micPeak,rms);this.micCaptured+=buffer.byteLength;
      if(this.testRecording&&this.testChunks.length<200)this.testChunks.push(buffer.slice(0));
      if(calibrating){this.report();this.voiceState();return;}
      const queue=this.ws?.bufferedAmount||0;this.queuePeak=Math.max(this.queuePeak,queue);
      if(this.ready&&!this.muted&&!this.testRecording&&!this.toolBusy&&this.ws?.readyState===WebSocket.OPEN&&this.acoustics.enabled&&this.acoustics.networkGuard&&this.backlogGuard.observe(queue,performance.now())){this.droppedFrames++;this.onEvent({type:'error',message:'Network backlog stayed above 1 second of input PCM for another second. Voice stopped to avoid a stale or partial command. Retry or type your question.'});this.stop();return;}
      if(queue>256000&&!this.muted&&!this.testRecording&&!this.toolBusy)this.droppedFrames++;
      if(this.ready&&!this.muted&&!this.testRecording&&!this.toolBusy&&this.ws?.readyState===WebSocket.OPEN&&this.ws.bufferedAmount<=256000){
        if(this.handsfree){
          this.detector.push(buffer,rms,this.sources.size>0);
          if(this.detector.active&&rms>=this.detector.threshold(false))this.lastSpeech=performance.now();
        }else{
          if(rms>.018){this.lastSpeech=performance.now();this.waiting=true;}
          this.forwardPCM(buffer);this.streamOpen=true;
        }
      }
      this.report();this.voiceState();
  }
  forwardPCM(buffer){if(this.ws?.readyState===WebSocket.OPEN){this.ws.send(buffer);this.micBytes+=buffer.byteLength;}}
  voiceState(){
    if(!this.ready||!this.handsfree)return;
    const state=this.calibrationCount<this.calibrationTotal?'calibrating':this.muted?'paused':this.toolBusy?'working':this.detector.active?'speaking':this.sources.size?'replying':this.awaitingReply?'thinking':'listening';
    if(state!==this.lastVoiceState){this.lastVoiceState=state;this.onEvent({type:'voice_state',state});}
  }
  send(obj){if(this.ws?.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify(obj));}
  text(text){if(this.replaying)return;if(this.manual&&!this.muted)this.mute(true);if(this.handsfree){this.detector.finish();this.awaitingReply=true;this.voiceState();}this.lastSpeech=performance.now();this.turnEndedAt=null;this.waiting=true;this.responsePending=true;this.send({type:'text',text});}
  image(data){if(this.replaying)return;this.backlogGuard?.photo(performance.now());this.send({type:'image',data:data.split(',')[1]});}
  report(force=false){
    if(!force&&performance.now()-this.lastReport<500)return;
    this.lastReport=performance.now();
    this.onEvent({type:'browser_audio',micBytes:this.micBytes,rxBytes:this.rxBytes,playedChunks:this.playedChunks,rms:Math.round(this.rms*1000)/1000,peak:Math.round(this.micPeak*1000)/1000,captured:this.micCaptured,device:this.stream?.getAudioTracks()[0]?.label||'Unknown microphone',track:this.stream?.getAudioTracks()[0]?.readyState||'none',trackMuted:this.stream?.getAudioTracks()[0]?.muted||false,captureMode:this.captureMode,contextRate:this.ctx?.sampleRate,context:this.ctx?.state||'none',rate:this.rate,acoustic:this.acousticMetrics()});
  }
  async replayPCM(samples,metadata={}){
    if(!this.ready||!this.manual||!this.muted||this.testRecording||this.toolBusy||this.replaying||this.responsePending||this.sources.size||this.calibrationCount<this.calibrationTotal)throw Error('Use manual speech mode, pause microphone, wait for calibration and the previous response.');
    if(!samples.length||samples.length>480000)throw Error('Replay supports clips up to 30 seconds.');
    this.replaying=true;this.responsePending=true;this.lastReplay={...metadata,latencyReference:'end of replay clip, not annotated speech endpoint',sampleCount:samples.length,durationSeconds:samples.length/16000,time:new Date().toISOString()};
    try{
      this.send({type:'begin_turn'});this.localStarts++;this.streamOpen=true;this.waiting=true;this.lastSpeech=performance.now();
      for(let i=0;i<samples.length;i+=640){
        if(this.closed||!this.ready)throw Error('Replay stopped.');
        if(this.ws.bufferedAmount>32000){this.droppedFrames++;this.stop();this.onEvent({type:'closed'});throw Error('Replay aborted due to a network backlog.');}
        const frame=Int16Array.from({length:640},(_,j)=>pcm16(samples[i+j]||0));this.forwardPCM(frame.buffer);this.lastSpeech=performance.now();
        await new Promise(r=>setTimeout(r,40));
      }
      this.localEnds++;this.turnEndedAt=performance.now();this.awaitingReply=true;this.streamOpen=false;this.send({type:'finish_turn'});this.report(true);
    }finally{this.replaying=false;}
  }
  acousticMetrics(){
    const mean=(a)=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
    const p95=(a)=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(.95*a.length)-1]:null;
    const settings=this.stream?.getAudioTracks()[0]?.getSettings?.()||{};
    return {enabled:!!this.acoustics?.enabled,calibrationRemaining:Math.max(0,(this.calibrationTotal||0)-(this.calibrationCount||0)),beforeDb:dbfs(Math.sqrt((this.rawPower||0)/Math.max(1,this.captureFrames||0))),afterDb:dbfs(Math.sqrt((this.filteredPower||0)/Math.max(1,this.captureFrames||0))),instantBeforeDb:dbfs(this.rawRms||0),instantAfterDb:dbfs(this.rms||0),noiseDb:this.detector?dbfs(this.detector.noise):null,clippingPct:100*(this.clippedSamples||0)/Math.max(1,this.totalSamples||0),dspMs:(this.conditioningMs||0)/Math.max(1,this.conditioningFrames||0),dspDelayMs:this.acoustics?.enabled&&this.acoustics.denoise?22:0,requested:this.requestedSettings,settings:Object.fromEntries(['echoCancellation','noiseSuppression','autoGainControl','sampleRate','channelCount'].map(k=>[k,settings[k]??'unknown'])),queueBytes:this.ws?.bufferedAmount||0,queuePeak:this.queuePeak||0,droppedFrames:this.droppedFrames||0,rttMs:this.rtt,maxRttMs:this.maxRtt||0,localStarts:this.localStarts||0,localEnds:this.localEnds||0,localBargeIns:this.localBargeIns||0,firstAudioMean:mean(this.latencies||[]),firstAudioP95:p95(this.latencies||[]),latencyCount:(this.latencies||[]).length,afterTurnMean:mean(this.turnLatencies||[]),afterTurnP95:p95(this.turnLatencies||[]),afterTurnCount:(this.turnLatencies||[]).length,playbackGaps:this.playbackGaps||0};
  }
  mute(value){
    if(this.replaying||this.muted===value)return;
    this.muted=value;
    if(this.handsfree){if(value)this.detector.finish();else this.detector.reset();this.voiceState();this.report(true);return;}
    if(value&&(this.streamOpen||this.manual)){this.turnEndedAt=performance.now();this.localEnds++;this.responsePending=true;this.send({type:'finish_turn'});this.streamOpen=false;}
    if(!value&&this.manual){this.localStarts++;this.clearAudio();this.send({type:'begin_turn'});this.streamOpen=true;}
    this.report(true);
  }
  startMicTest(){
    if(this.calibrationCount<this.calibrationTotal)throw Error('Wait for ambient calibration to finish.');
    this.mute(true);this.clearAudio();this.testChunks=[];this.micPeak=0;this.testRecording=true;this.report(true);
  }
  async playMicTest(){
    this.testRecording=false;const chunks=this.testChunks;this.testChunks=[];
    if(!chunks.length)throw Error('No microphone samples captured. Check browser and macOS microphone permissions.');
    await this.ctx.resume();const audio=this.ctx.createBuffer(1,chunks.reduce((sum,b)=>sum+b.byteLength/2,0),16000);
    const channel=audio.getChannelData(0);let offset=0;for(const chunk of chunks){for(const sample of new Int16Array(chunk))channel[offset++]=sample/32768;}
    const source=this.ctx.createBufferSource();source.buffer=audio;source.connect(this.ctx.destination);this.sources.add(source);source.onended=()=>this.sources.delete(source);source.start();
    return audio.duration;
  }
  async speakerTest(){
    if(!this.ctx||this.ctx.state==='closed')throw Error('Start the voice session first.');
    await this.ctx.resume();
    const tone=this.ctx.createOscillator(),gain=this.ctx.createGain();
    tone.frequency.value=440;gain.gain.value=.08;
    tone.connect(gain).connect(this.ctx.destination);tone.start();tone.stop(this.ctx.currentTime+.5);
    this.report(true);
  }
  play(buffer){
    if(!this.ctx||this.ctx.state==='closed'||!buffer.byteLength||buffer.byteLength%2)throw Error('Invalid PCM data or audio context closed');
    if(this.ctx.state!=='running')this.onEvent({type:'playback_error',message:'Audio context is '+this.ctx.state+'. Click Test speaker to resume audio.'});
    if(this.waiting&&this.lastSpeech){const n=Math.max(0,Math.round(performance.now()-this.lastSpeech));this.latencies.push(n);this.onEvent({type:'latency',ms:n});this.waiting=false;}
    if(this.turnEndedAt!==null){this.turnLatencies.push(Math.max(0,performance.now()-this.turnEndedAt));this.turnEndedAt=null;}
    if(this.replyChunkSeen&&this.next+.015<this.ctx.currentTime)this.playbackGaps++;this.replyChunkSeen=true;
    const data=new Int16Array(buffer);const audio=this.ctx.createBuffer(1,data.length,this.rate);const channel=audio.getChannelData(0);
    for(let i=0;i<data.length;i++)channel[i]=data[i]/32768;
    const source=this.ctx.createBufferSource();source.buffer=audio;source.connect(this.ctx.destination);
    this.next=Math.max(this.ctx.currentTime+.025,this.next);
    source.start(this.next);this.next+=audio.duration;this.sources.add(source);this.playedChunks+=1;source.onended=()=>{this.sources.delete(source);this.voiceState();};this.voiceState();
  }
  clearAudio(){this.replyChunkSeen=false;for(const source of this.sources){try{source.stop()}catch{}}this.sources.clear();this.next=this.ctx?.currentTime||0;}
  stop(){if(this.closed)return;this.closed=true;clearInterval(this.pingTimer);this.ready=false;this.detector?.reset();this.testRecording=false;this.testChunks=[];this.clearAudio();this.send({type:'stop'});try{this.ws?.close()}catch{};this.stream?.getTracks().forEach(t=>t.stop());this.node?.disconnect();this.input?.disconnect();this.sink?.disconnect();if(this.ctx?.state!=='closed')this.ctx?.close().catch(()=>{});}
}
