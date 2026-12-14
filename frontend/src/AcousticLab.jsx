import React,{useEffect,useRef,useState} from 'react';
import {Alert,Box,Button,Chip,Collapse,Divider,FormControlLabel,Grid,MenuItem,Paper,Slider,Stack,Switch,TextField,Typography} from '@mui/material';
import {Science,FileDownload,ExpandMore} from '@mui/icons-material';
import {controlledAB,wavBlob} from './acoustic';
const format=(x,decimals=1,unit='')=>typeof x==='number'&&Number.isFinite(x)?x.toFixed(decimals)+unit:'—';
const controlLabels=[['echoCancellation','Browser echo cancellation'],['noiseSuppression','Browser noise suppression'],['autoGainControl','Browser automatic gain'],['highpass','App high-pass filter (~120 Hz)'],['denoise','App spectral noise reduction'],['adaptiveVad','Calibrated hands-free VAD'],['networkGuard','Network backlog guard']];
function download(name,contents,type='application/json'){
  const url=URL.createObjectURL(new Blob([contents],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function decode(file){
  if(!file||file.size>12*1024*1024)throw Error('Select an audio recording under 12 MB.');
  const context=new AudioContext();
  try{
    const data=await context.decodeAudioData(await file.arrayBuffer());if(data.duration>30||data.duration<.2)throw Error('Use an audio clip between 0.2 and 30 seconds.');
    const offline=new OfflineAudioContext(1,Math.ceil(data.duration*16000),16000);
    const source=offline.createBufferSource();source.buffer=data;source.connect(offline.destination);source.start();const rendered=await offline.startRendering();
    return Float32Array.from(rendered.getChannelData(0));
  }finally{await context.close();}
}
export default function AcousticLab({cfg,setCfg,locked,turnMode,metrics,server,interruptions,snapshot,sessionProfile,onReplay,canReplay,replaying,language,mode}){
  const [open,setOpen]=useState(false),[expanded,setExpanded]=useState(false),[trials,setTrials]=useState([]),[condition,setCondition]=useState('Quiet room'),[task,setTask]=useState('Not scored'),[notes,setNotes]=useState(''),[includeCaptions,setIncludeCaptions]=useState(false);
  const [speech,setSpeech]=useState(null),[noise,setNoise]=useState(null),[snr,setSnr]=useState(10),[ab,setAb]=useState(null),[fileBusy,setFileBusy]=useState(false),[error,setError]=useState(''),[fileStatus,setFileStatus]=useState('');
  const urls=useRef([]),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;urls.current.forEach(URL.revokeObjectURL)}},[]);
  const change=(key,value)=>setCfg(c=>({...c,[key]:value}));
  const m=metrics||{};
  function save(){
    const shot=snapshot();if(!shot)return;
    const row={timestamp:new Date().toISOString(),condition,taskRating:task,notes,language,mode,profile:sessionProfile,...shot};
    if(!includeCaptions)delete row.transcript;
    setTrials(t=>[...t,row]);setNotes('');setFileStatus('Trial saved locally in this tab. Export JSON before navigating away.');
  }
  async function createAB(){
    setError('');setFileBusy(true);try{
      const [s,n]=await Promise.all([decode(speech),decode(noise)]);if(!alive.current)return;
      const out=controlledAB(s,n,snr,cfg);urls.current.forEach(URL.revokeObjectURL);
      const before=URL.createObjectURL(wavBlob(out.before)),after=URL.createObjectURL(wavBlob(out.after));urls.current=[before,after];
      setAb({...out,beforeUrl:before,afterUrl:after,profile:{highpass:cfg.highpass,denoise:cfg.denoise,reduction:cfg.reduction}});
      setFileStatus('Generated matching PCM clips. A and B are time-aligned; no Gemini request has been made.');
    }catch(e){setError(e.message)}finally{if(alive.current)setFileBusy(false)}
  }
  async function replay(which){try{setError('');await onReplay(ab[which],{variant:which,snrDb:ab.snrDb,dsp:ab.profile,speechFile:speech?.name,noiseFile:noise?.name});setFileStatus('Clip '+which+' sent. Inspect the captions and outcome, then record a trial.')}catch(e){setError(e.message)}}
  return <Paper variant="outlined" sx={{mt:2,p:1.75,bgcolor:cfg.enabled?'#f3f8ee':'#fafcf9',borderColor:cfg.enabled?'#9bbd78':'#d9e2d6'}}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}><Stack direction="row" alignItems="center" gap={1}><Science color="primary"/><Box><Typography variant="subtitle1" fontWeight={800}>Acoustic Resilience Lab</Typography><Typography color="text.secondary" variant="caption">Research mode · controlled A/B comparison</Typography></Box></Stack><Chip size="small" color={cfg.enabled?'success':'default'} label={cfg.enabled?'Advanced ON':'Baseline OFF'}/></Stack>
    <FormControlLabel sx={{mt:1}} control={<Switch checked={cfg.enabled} disabled={locked||fileBusy} onChange={e=>{change('enabled',e.target.checked);if(e.target.checked)setOpen(true)}}/>} label="Enable advanced acoustic & network processing"/>
    <Typography variant="body2" color="text.secondary">{cfg.enabled?'Experimental conditioning and optional noise-aware detection. Remain quiet for the first 1.6 seconds when calibration is enabled.':'Original CultiMate audio pipeline, including its existing browser microphone settings.'} {locked?'End the voice session before changing the test profile.':'Change the profile before starting each A/B trial.'}</Typography>
    <Button size="small" sx={{mt:1}} endIcon={<ExpandMore/>} onClick={()=>setOpen(!open)}>{open?'Hide settings & measurements':'Settings & measurements'}</Button>
    <Collapse in={open}>
      <Divider sx={{my:1.5}}/>
      <Typography variant="subtitle2">Independent processing controls</Typography>
      <Grid container spacing={.5}>{controlLabels.map(([key,label])=><Grid item xs={12} sm={6} key={key}><FormControlLabel sx={{m:0}} control={<Switch size="small" checked={cfg[key]} disabled={!cfg.enabled||locked||fileBusy||(key==='adaptiveVad'&&turnMode!=='handsfree')} onChange={e=>change(key,e.target.checked)}/>} label={<Typography variant="body2">{label}</Typography>}/></Grid>)}</Grid>
      <Typography variant="caption" display="block" color="text.secondary">Browser capture toggles require a new microphone stream. The app filter and spectral reducer operate on PCM before Gemini; neither guarantees intelligible speech in all noise conditions.</Typography>
      <Box sx={{px:1,mt:2}}><Typography variant="caption">Spectral subtraction strength: {cfg.reduction.toFixed(2)}</Typography><Slider size="small" min={.2} max={1.5} step={.05} value={cfg.reduction} disabled={!cfg.enabled||!cfg.denoise||locked||fileBusy} onChange={(_,v)=>change('reduction',v)} valueLabelDisplay="auto"/></Box>
      <TextField fullWidth select size="small" label="Gemini automatic VAD profile" value={cfg.geminiVad} disabled={!cfg.enabled||locked||turnMode!=='auto'} onChange={e=>change('geminiVad',e.target.value)}><MenuItem value="standard">Standard (700 ms, high sensitivity)</MenuItem><MenuItem value="noise">Noise-tolerant (1000 ms, low sensitivity)</MenuItem></TextField>
      <Typography variant="caption" color="text.secondary">Gemini VAD profile applies only to Gemini automatic detection. It changes speech boundaries, not denoising.</Typography>
      <Divider sx={{my:1.5}}/>
      <Typography variant="subtitle2">Measured session telemetry</Typography>
      {m.calibrationRemaining>0&&<Alert severity="info" sx={{my:1}}>Measuring ambient noise: stay quiet for {(m.calibrationRemaining*.04).toFixed(1)} s.</Alert>}
      <Grid container spacing={1} sx={{mt:.5}}>{[['Input level',format(m.beforeDb,1,' dBFS')],['Conditioned level',format(m.afterDb,1,' dBFS')],['VAD noise floor estimate',format(m.noiseDb,1,' dBFS')],['Input clipping',format(m.clippingPct,3,'%')],['DSP per 40 ms frame',format(m.dspMs,2,' ms')],['DSP algorithmic delay',format(m.dspDelayMs,0,' ms')],['Browser ↔ backend RTT',format(m.rttMs,0,' ms')],['Peak outbound queue',format(m.queuePeak/1024,1,' KiB')],['Skipped/aborted frames',m.droppedFrames??'—'],['Local starts / ends',m.localStarts===undefined?'—':m.localStarts+' / '+m.localEnds],['Local barge-ins',m.localBargeIns??'—'],['Gemini interruptions',interruptions??0],['First audio mean / p95',format(m.firstAudioMean,0,'ms')+' / '+format(m.firstAudioP95,0,'ms')],['After turn end mean / p95',format(m.afterTurnMean,0,'ms')+' / '+format(m.afterTurnP95,0,'ms')],['Playback gap observations',m.playbackGaps??'—'],['Gemini completed turns',server?.turns??0]].map(([label,value])=><Grid item xs={6} sm={4} key={label}><Box sx={{p:1,bgcolor:'white',borderRadius:1,border:'1px solid #e1e8df'}}><Typography variant="caption" color="text.secondary" display="block">{label}</Typography><Typography fontSize={14} fontWeight={700}>{value}</Typography></Box></Grid>)}</Grid>
      <Typography sx={{mt:1}} variant="caption" display="block" color="text.secondary">Levels are session RMS in dBFS, not calibrated sound pressure or actual SNR. Browser RTT is an application echo, not Gemini latency. First audio is estimated from detected activity; endpointed turns have a separate latency. Gap counts are approximate.</Typography>
      <Typography variant="caption" display="block" sx={{my:1}}>Browser requested: {m.requested?Object.entries(m.requested).map(([k,v])=>k+': '+v).join(' · '):'—'}<br/>Browser reported: {m.settings?Object.entries(m.settings).map(([k,v])=>k+': '+v).join(' · '):'—'}</Typography>
      <Divider sx={{my:1.5}}/>
      <Typography variant="subtitle2">Save a trial for your blog</Typography>
      <Stack gap={1} mt={1}><TextField select size="small" label="Acoustic environment" value={condition} onChange={e=>setCondition(e.target.value)}>{['Quiet room','Water pump / machinery','Wind','Rain / insects','Competing speech','Speaker echo','Low bandwidth','Controlled digital clip','Other'].map(c=><MenuItem key={c} value={c}>{c}</MenuItem>)}</TextField><TextField select size="small" label="Intended task outcome (human rating)" value={task} onChange={e=>setTask(e.target.value)}>{['Not scored','Correct','Partially correct','Incorrect','No response'].map(c=><MenuItem key={c} value={c}>{c}</MenuItem>)}</TextField><TextField size="small" label="Notes, distance, SNR or test ID" value={notes} multiline maxRows={3} onChange={e=>setNotes(e.target.value.slice(0,600))}/><FormControlLabel control={<Switch checked={includeCaptions} onChange={e=>setIncludeCaptions(e.target.checked)} size="small"/>} label="Include conversation captions in export (optional)"/><Stack direction="row" flexWrap="wrap" gap={1}><Button size="small" variant="contained" disabled={!sessionProfile} onClick={save}>Save trial</Button><Button size="small" startIcon={<FileDownload/>} variant="outlined" disabled={!trials.length} onClick={()=>download('cultimate-acoustic-trials.json',JSON.stringify({schema:'cultimate-acoustic-v1',trials},null,2))}>Export {trials.length} trial(s)</Button></Stack></Stack>
      {trials.length>0&&<Box sx={{mt:1,maxHeight:180,overflow:'auto'}}>{trials.map((t,i)=><Typography key={i} variant="caption" display="block">#{i+1} · {t.profile?.acoustics?.enabled?'Advanced':'Baseline'} · {t.condition} · {t.taskRating} · {format(t.metrics?.afterTurnMean,0,' ms after turn')}</Typography>)}</Box>}
      <Divider sx={{my:1.5}}/><Stack direction="row" justifyContent="space-between" alignItems="center"><Typography variant="subtitle2">Controlled noise injection</Typography><Button size="small" onClick={()=>setExpanded(!expanded)}>{expanded?'Hide':'Open'} A/B lab</Button></Stack>
      <Collapse in={expanded}><Typography variant="body2" color="text.secondary" sx={{my:1}}>Use the same clean speech clip and noise-only recording at a chosen digital SNR. Both files stay local until you deliberately replay one to Gemini. This isolates app-side DSP, not device/browser audio processing.</Typography>
      <Stack gap={1}><Button variant="outlined" size="small" component="label">{speech?.name||'Choose clean speech recording'}<input type="file" accept="audio/*,.wav,.m4a,.mp3" hidden onChange={e=>{setSpeech(e.target.files[0]||null);setAb(null)}}/></Button><Button variant="outlined" size="small" component="label">{noise?.name||'Choose noise-only recording'}<input type="file" accept="audio/*,.wav,.m4a,.mp3" hidden onChange={e=>{setNoise(e.target.files[0]||null);setAb(null)}}/></Button>
      <Box sx={{px:1}}><Typography variant="caption">Target SNR: {snr} dB</Typography><Slider size="small" min={-10} max={30} step={5} value={snr} onChange={(_,v)=>{setSnr(v);setAb(null)}} marks={[{value:-10,label:'-10'},{value:0,label:'0'},{value:10,label:'10'},{value:20,label:'20'},{value:30,label:'30'}]} valueLabelDisplay="auto"/></Box>
      <Button variant="contained" size="small" disabled={!speech||!noise||fileBusy||replaying} onClick={createAB}>{fileBusy?'Processing…':'Generate A/B clips'}</Button>
      {ab&&<><Typography variant="caption" display="block">A = mixed input at {ab.snrDb} dB. B = identical mixture using app DSP settings from generation: HP {String(ab.profile.highpass)}, spectral {String(ab.profile.denoise)}, strength {ab.profile.reduction}.</Typography>{[['A · noisy baseline','before','beforeUrl'],['B · conditioned','after','afterUrl']].map(([label,key,url])=><Box key={key} sx={{p:1,bgcolor:'white',borderRadius:1}}><Typography variant="subtitle2">{label}</Typography><audio controls src={ab[url]} style={{width:'100%'}}/><Stack direction="row" gap={1}><Button href={ab[url]} download={'cultimate-'+key+'.wav'} size="small">Download WAV</Button><Button size="small" variant="outlined" disabled={!canReplay||replaying} onClick={()=>replay(key)}>{replaying?'Replaying…':'Send to Gemini Live'}</Button></Stack></Box>)}</>}<Typography variant="caption" color="text.secondary">Live replay requires a ready manual speech session with the microphone muted and previous reply completed. Choose A or B and repeat with the same prompt/session conditions. Replay bypasses browser capture, app DSP and local VAD, because the clip is already prepared.</Typography></Stack></Collapse>
      {fileStatus&&<Alert severity="info" sx={{mt:1}}>{fileStatus}</Alert>}{error&&<Alert severity="error" sx={{mt:1}}>{error}</Alert>}
    </Collapse>
  </Paper>;
}
