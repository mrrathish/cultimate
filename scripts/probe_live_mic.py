"""Send a known-good 16 kHz mono WAV directly to Gemini Live, bypassing CultiMate."""
import argparse, asyncio, os, wave
from pathlib import Path
from dotenv import load_dotenv
from google import genai
from google.genai import types
load_dotenv()

async def main():
    p=argparse.ArgumentParser()
    p.add_argument('wav')
    p.add_argument('--mode',choices=['auto','manual'],default='manual')
    p.add_argument('--model',default=os.getenv('GEMINI_LIVE_MODEL','gemini-4-live'))
    args=p.parse_args()
    with wave.open(args.wav,'rb') as f:
        if (f.getnchannels(),f.getsampwidth(),f.getframerate())!=(1,2,16000):
            raise SystemExit('WAV must contain 16 kHz mono 16-bit PCM')
        if not 0<f.getnframes()<=16000*30:raise SystemExit('Provide a WAV shorter than 30 seconds')
        pcm=f.readframes(f.getnframes())
    key=os.getenv('GEMINI_API_KEY');project=os.getenv('GOOGLE_CLOUD_PROJECT')
    if not key and not project:raise SystemExit('Configure Gemini credentials in .env')
    client=genai.Client(api_key=key,http_options={'api_version':'v1beta'}) if key else genai.Client(vertexai=True,project=project,location=os.getenv('GOOGLE_CLOUD_LOCATION','us-central1'))
    manual=args.mode=='manual'; chunks=[];rate=24000
    cfg={'response_modalities':['AUDIO'],'input_audio_transcription':{},'output_audio_transcription':{},'realtime_input_config':{'automatic_activity_detection':{'disabled':manual}}}
    print(f'Connecting to {args.model}, {args.mode} mode; audio: {len(pcm)/32000:.1f}s',flush=True)
    async with client.aio.live.connect(model=args.model,config=cfg) as session:
        async def send():
            if manual:await session.send_realtime_input(activity_start=types.ActivityStart())
            for i in range(0,len(pcm),1280):
                await session.send_realtime_input(audio=types.Blob(data=pcm[i:i+1280],mime_type='audio/pcm;rate=16000'))
                await asyncio.sleep(.04)
            if manual:await session.send_realtime_input(activity_end=types.ActivityEnd())
            else:await session.send_realtime_input(audio_stream_end=True)
            print('Audio input completed.',flush=True)
        async def receive():
            nonlocal rate
            async for message in session.receive():
                if getattr(message,'voice_activity',None):print('Activity:',message.voice_activity,flush=True)
                sc=message.server_content
                if not sc:continue
                if sc.input_transcription:print('User:',sc.input_transcription.text,flush=True)
                if sc.output_transcription:print('Gemini:',sc.output_transcription.text,flush=True)
                for part in getattr(sc.model_turn,'parts',None) or []:
                    blob=part.inline_data
                    if blob and blob.data and (blob.mime_type or '').startswith('audio/pcm'):
                        chunks.append(blob.data)
                        mime=blob.mime_type
                        if 'rate=' in mime:rate=int(mime.split('rate=')[1].split(';')[0])
                if sc.turn_complete:break
        try:await asyncio.wait_for(asyncio.gather(send(),receive()),timeout=45)
        except TimeoutError:print('Timed out waiting for a complete voice response.')
    if not chunks:raise SystemExit('No Gemini PCM audio returned. Compare with alternate speech mode/model.')
    out=Path('gemini_mic_probe_reply.wav')
    with wave.open(str(out),'wb') as f:
        f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(b''.join(chunks))
    print(f'Received {sum(map(len,chunks))} bytes; listen to {out}')

if __name__=='__main__':asyncio.run(main())
