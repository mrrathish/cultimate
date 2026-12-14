import React,{useEffect,useRef,useState} from 'react';
import {Alert,Box,Button,Stack,TextField,MenuItem,FormControlLabel,Checkbox,Typography} from '@mui/material';
import {openMicrophone} from './microphone';

// Browser-native recorder, independent of Web Audio, WebSocket, and Gemini.
export default function MicCheck({deviceId,setDeviceId,rawMic,setRawMic,captureMode,setCaptureMode,acoustics}){
  const [devices,setDevices]=useState([]),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[url,setUrl]=useState('');
  const ref=useRef({stream:null,recorder:null,timer:null,url:null,alive:true});
  useEffect(()=>{ref.current.alive=true;return ()=>{const r=ref.current;r.alive=false;clearTimeout(r.timer);if(r.recorder?.state==='recording')r.recorder.stop();r.stream?.getTracks().forEach(t=>t.stop());if(r.url)URL.revokeObjectURL(r.url);}},[]);
  async function refresh(){try{const all=await navigator.mediaDevices.enumerateDevices();if(ref.current.alive)setDevices(all.filter(d=>d.kind==='audioinput'&&d.deviceId));}catch(e){if(ref.current.alive)setStatus(e.message);}}
  useEffect(()=>{refresh()},[]);
  async function record(){
    const r=ref.current;if(busy)return;setBusy(true);setStatus('Requesting microphone…');setUrl('');
    if(r.url){URL.revokeObjectURL(r.url);r.url=null;}
    try{
      if(!window.MediaRecorder)throw Error('Native recording is not supported in this browser.');
      r.stream=await openMicrophone({deviceId,rawMic,acoustics});
      if(!r.alive){r.stream.getTracks().forEach(t=>t.stop());return;}
      await refresh();
      if(!r.alive){r.stream.getTracks().forEach(t=>t.stop());return;}
      const track=r.stream.getAudioTracks()[0],chunks=[];
      const recorder=r.recorder=new MediaRecorder(r.stream);
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
      recorder.onstop=()=>{
        clearTimeout(r.timer);r.stream?.getTracks().forEach(t=>t.stop());r.stream=null;
        if(!r.alive)return;
        const blob=new Blob(chunks,{type:recorder.mimeType||chunks[0]?.type||'audio/webm'});
        if(blob.size){r.url=URL.createObjectURL(blob);setUrl(r.url);}
        setStatus((blob.size?'Recording ready: '+blob.size+' bytes. Press Play below.':'No audio data captured.')+' Input: '+track.label);setBusy(false);
      };
      recorder.onerror=e=>{if(r.alive)setStatus('Recording error: '+(e.error?.message||'unknown'));if(recorder.state==='recording')recorder.stop();else{r.stream?.getTracks().forEach(t=>t.stop());if(r.alive)setBusy(false);}};
      recorder.start();setStatus('Recording for 5 seconds — speak now into '+track.label+'.');
      r.timer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop()},5000);
    }catch(e){r.stream?.getTracks().forEach(t=>t.stop());if(r.alive){setBusy(false);setStatus(e.message);}}
  }
  return <Box sx={{border:'1px solid #d9e2d6',borderRadius:2,p:1.5,mt:2,textAlign:'left'}}>
    <Typography variant="subtitle2">Microphone setup (local only)</Typography>
    <Stack spacing={1.25} sx={{mt:1}}>
      <TextField select size="small" fullWidth label="Input device" value={devices.some(d=>d.deviceId===deviceId)?deviceId:''} disabled={busy} onChange={e=>setDeviceId(e.target.value)}>
        <MenuItem value="">System default</MenuItem>{devices.filter(d=>d.deviceId!=='default').map((d,i)=><MenuItem key={d.deviceId} value={d.deviceId}>{d.label||'Microphone '+(i+1)}</MenuItem>)}
      </TextField>
      <TextField select size="small" label="Capture engine" value={captureMode} disabled={busy} onChange={e=>setCaptureMode(e.target.value)}><MenuItem value="worklet">AudioWorklet (recommended)</MenuItem><MenuItem value="compat">Compatibility capture</MenuItem></TextField>
      <FormControlLabel control={<Checkbox checked={rawMic} disabled={busy||acoustics?.enabled} onChange={e=>setRawMic(e.target.checked)}/>} label="Raw microphone baseline (disable browser processing; advanced mode uses lab switches)"/>
      <Button variant="outlined" disabled={busy} onClick={record}>{busy?'Recording…':'Record 5 seconds (native browser test)'}</Button>
      {status&&<Typography variant="caption" role="status">{status}</Typography>}
      {url&&<audio controls src={url} style={{width:'100%'}}/>}
      <Typography variant="caption" color="text.secondary">This recording stays in browser memory; no Gemini connection is needed. If it plays clearly but live PCM does not, use Compatibility capture.</Typography>
    </Stack>
  </Box>;
}
