"""Independent Gemini native audio probe. Run from project directory.
No browser, microphone, WebSocket proxy, or database is involved."""
import asyncio, os, re, wave
from pathlib import Path
from dotenv import load_dotenv
from google import genai
load_dotenv()

async def main():
    key=os.getenv('GEMINI_API_KEY')
    project=os.getenv('GOOGLE_CLOUD_PROJECT')
    if not key and not project:
        raise SystemExit('Configure GEMINI_API_KEY or Vertex AI in .env')
    client=genai.Client(api_key=key,http_options={'api_version':'v1beta'}) if key else genai.Client(vertexai=True,project=project,location=os.getenv('GOOGLE_CLOUD_LOCATION','us-central1'))
    model=os.getenv('GEMINI_LIVE_MODEL','gemini-4-live')
    chunks=[];rate=None
    async with client.aio.live.connect(model=model,config={'response_modalities':['AUDIO'],'output_audio_transcription':{}}) as session:
        print('Connected:',model)
        await session.send_realtime_input(text='Speak one short sentence in English: Hello, I am CultiMate.')
        async for response in session.receive():
            sc=response.server_content
            if not sc:continue
            if sc.output_transcription:print('Caption:',sc.output_transcription.text)
            for part in getattr(sc.model_turn,'parts',None) or []:
                blob=part.inline_data
                if blob and blob.data and (blob.mime_type or '').startswith('audio/pcm'):
                    match=re.search(r'rate=(\d+)',blob.mime_type)
                    hz=int(match.group(1)) if match else 24000
                    if rate is not None and rate!=hz:raise RuntimeError('Sample rate changed mid-turn')
                    rate=hz;chunks.append(blob.data)
            if sc.turn_complete:break
    if not chunks:raise SystemExit('Gemini returned zero PCM bytes; check model and API access.')
    out=Path('gemini_audio_probe.wav')
    with wave.open(str(out),'wb') as f:
        f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(b''.join(chunks))
    print(f'Received {sum(map(len,chunks))} audio bytes at {rate} Hz; wrote {out.resolve()}')

if __name__=='__main__':
    try:asyncio.run(asyncio.wait_for(main(),timeout=45))
    except Exception as exc:raise SystemExit(f'Probe failed: {type(exc).__name__}; check model/API access and connectivity.') from None
