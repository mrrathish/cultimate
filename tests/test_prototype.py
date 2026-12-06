"""Offline integration checks: no external model credentials or fake voice success."""
import os,tempfile,unittest
from pathlib import Path
tmp=tempfile.TemporaryDirectory()
os.environ['CULTIMATE_DB']=str(Path(tmp.name)/'test.sqlite3')
os.environ.pop('GEMINI_API_KEY',None)
os.environ.pop('GOOGLE_CLOUD_PROJECT',None)
os.environ.pop('CULTIMATE_PILOT_PASSWORD',None)
from fastapi.testclient import TestClient
from app.main import app
from app.voice import crop_case,TOOLS
from google.genai import types

SPEC={'length_m':20,'width_m':12,'rows':2,'columns':3,'path_width_m':.6,'sunlight_hours':7,'shade_beds':['A1'],'shade_hours':4,'month':12,'water_lpd':800}

class Prototype(unittest.TestCase):
 def setUp(self):
  import uuid
  self.client=TestClient(app)
  self.username='test_'+uuid.uuid4().hex[:10]
  self.assertEqual(self.client.post('/api/auth/register',json={'username':self.username,'password':'test-password'}).status_code,200)
 def test_ledger_and_optimizer(self):
  response=self.client.post('/api/mate/layout',json={'farm':'test','inputs':SPEC})
  self.assertEqual(response.status_code,200,response.text)
  item=response.json();p=item['payload']['plan']
  self.assertEqual(len(p['beds']),6)
  self.assertLessEqual(p['estimated_irrigation_lpd'],p['usable_water_lpd']+.3)
  self.assertEqual(item['status'],'pending')
  self.assertEqual(next(x for x in p['beds'] if x['id']=='A1')['sun_hours'],4)
  url='/api/mate/actions/'+item['id']+'/decision'
  self.assertEqual(self.client.post(url,json={'decision':'approved'}).json()['status'],'approved')
  self.assertEqual(self.client.post(url,json={'decision':'approved'}).status_code,200)
  self.assertEqual(self.client.post(url,json={'decision':'rejected'}).status_code,409)
  self.assertEqual(self.client.get('/api/mate/actions?farm=test').json()[0]['id'],item['id'])
  another=TestClient(app)
  another.post('/api/auth/register',json={'username':self.username+'_other','password':'test-password'})
  self.assertEqual(another.get('/api/mate/actions?farm=test').json(),[])
  self.assertEqual(another.post(url,json={'decision':'approved'}).status_code,404)
 def test_crop_tool(self):
  item=crop_case(self.username,'test',{'crop':'Tomato','symptoms':'Yellow leaves; farmer reported only','possible_causes':['Water stress'],'recovery_tasks':['Check drainage','Document symptom spread'],'follow_up':'Inspect tomorrow'})
  self.assertEqual(self.client.get('/api/mate/actions?farm=test').json()[0]['id'],item['id'])
  self.assertEqual(item['status'],'pending')
 def test_invalid_layout(self):
  r=self.client.post('/api/mate/layout',json={'farm':'test','inputs':{**SPEC,'shade_beds':['Z9']}})
  self.assertEqual(r.status_code,422)
 def test_config_and_voice_without_key(self):
  self.assertFalse(self.client.get('/api/mate/config').json()['configured'])
  with self.client.websocket_connect('/api/live',headers={'origin':'http://testserver'}) as ws:
   ws.send_json({'type':'start','mode':'crop','language':'ta','farm':'test'})
   self.assertEqual(ws.receive_json()['type'],'error')
 def test_auth_and_original_routes(self):
  self.assertEqual(TestClient(app).get('/api/mate/actions').status_code,401)
  self.assertEqual(self.client.get('/studio').status_code,200)
  self.assertEqual(self.client.get('/api/compost/guide').status_code,200)
  self.assertEqual(self.client.post('/api/v5/geometry',json={'vertices':[[0,0],[5,0],[5,5],[0,5]],'unit':'m'}).json()['area_m2'],25)
 def test_live_bridge_protocol_with_stub_transport(self):
  # Test the bridge protocol only. The production application never uses this stub.
  import asyncio
  from types import SimpleNamespace as NS
  from contextlib import asynccontextmanager
  from unittest.mock import patch
  from threading import Event
  got_audio=Event();got_tool=Event();got_end=Event()
  class Stub:
   async def send_realtime_input(self,**kw):
    if kw.get('audio'):got_audio.set()
    if kw.get('audio_stream_end'):got_end.set()
   async def send_tool_response(self,function_responses):
    assert function_responses[0].response['status']=='pending'
    got_tool.set()
   async def receive(self):
    while not got_audio.is_set():await asyncio.sleep(.01)
    yield NS(server_content=NS(interrupted=True,input_transcription=NS(text='test',finished=True),output_transcription=None,turn_complete=False),data=None,tool_call=None)
    yield NS(server_content=NS(interrupted=False,input_transcription=None,output_transcription=None,turn_complete=False,model_turn=NS(parts=[NS(inline_data=NS(data=b'\x00\x00'*240,mime_type='audio/pcm;rate=24000')),NS(inline_data=NS(data=b'\x00\x00'*120,mime_type='audio/pcm;rate=24000'))])),tool_call=None)
    yield NS(server_content=None,data=None,tool_call=NS(function_calls=[NS(id='call1',name='draft_crop_recovery',args={'crop':'Tomato','symptoms':'test only','possible_causes':['Water stress'],'recovery_tasks':['Check soil'],'follow_up':'Inspect tomorrow'})]))
    await asyncio.sleep(60)
  @asynccontextmanager
  async def fake_connect(**kwargs):
   yield Stub()
  client=NS(aio=NS(live=NS(connect=fake_connect)))
  with patch.dict(os.environ,{'GEMINI_API_KEY':'test-only'}),patch('google.genai.Client',return_value=client):
   with self.client.websocket_connect('/api/live',headers={'origin':'http://testserver'}) as ws:
    ws.send_json({'type':'start','mode':'crop','language':'ta','farm':'test'})
    self.assertEqual(ws.receive_json()['type'],'ready')
    self.assertEqual(ws.receive_json()['type'],'diagnostics')
    ws.send_bytes(b'\x00\x00'*640)
    self.assertEqual(ws.receive_json()['type'],'interrupted')
    self.assertEqual(ws.receive_json()['type'],'transcript')
    self.assertEqual(ws.receive_json(),{'type':'audio_format','rate':24000,'encoding':'pcm_s16le','channels':1})
    self.assertEqual(len(ws.receive_bytes()),480)
    self.assertEqual(ws.receive_json()['gemini_audio_bytes'],480)
    self.assertEqual(len(ws.receive_bytes()),240)
    action=ws.receive_json()
    self.assertEqual(action['type'],'action')
    self.assertEqual(action['record']['kind'],'crop_case')
    self.assertTrue(got_tool.wait(2))
    ws.send_json({'type':'finish_turn'})
    self.assertTrue(got_end.wait(2))
    self.assertEqual(ws.receive_json()['type'],'diagnostics')
    self.assertEqual(ws.receive_json()['type'],'notice')
    ws.send_json({'type':'stop'})
  self.assertEqual(len(self.client.get('/api/mate/actions?farm=test').json()),1)
 def test_manual_voice_turn_protocol(self):
  import asyncio
  from types import SimpleNamespace as NS
  from contextlib import asynccontextmanager
  from unittest.mock import patch
  calls=[]
  class Stub:
   async def send_realtime_input(self,**kw):calls.append(kw)
   async def receive(self):
    await asyncio.sleep(60)
    if False:yield None
  @asynccontextmanager
  async def fake_connect(**kwargs):
   self.assertTrue(kwargs['config']['realtime_input_config']['automatic_activity_detection']['disabled'])
   yield Stub()
  client=NS(aio=NS(live=NS(connect=fake_connect)))
  with patch.dict(os.environ,{'GEMINI_API_KEY':'test-only'}),patch('google.genai.Client',return_value=client):
   with self.client.websocket_connect('/api/live',headers={'origin':'http://testserver'}) as ws:
    ws.send_json({'type':'start','mode':'crop','language':'ta','farm':'test','turnMode':'manual'})
    self.assertEqual(ws.receive_json()['turnMode'],'manual')
    self.assertEqual(ws.receive_json()['type'],'diagnostics')
    ws.send_bytes(b'\x00\x00'*640)
    ws.send_json({'type':'begin_turn'})
    self.assertEqual(ws.receive_json()['activity_starts'],1)
    ws.send_bytes(b'\x01\x00'*640)
    ws.send_json({'type':'finish_turn'})
    self.assertEqual(ws.receive_json()['activity_ends'],1)
    self.assertEqual(ws.receive_json()['type'],'notice')
    ws.send_bytes(b'\x00\x00'*640)
    ws.send_json({'type':'stop'})
  self.assertEqual([next(iter(c)) for c in calls],['activity_start','audio','activity_end'])
  self.assertEqual(calls[1]['audio'].mime_type,'audio/pcm;rate=16000')
 def test_handsfree_repeated_turn_protocol(self):
  import asyncio
  from types import SimpleNamespace as NS
  from contextlib import asynccontextmanager
  from unittest.mock import patch
  calls=[]
  class Stub:
   async def send_realtime_input(self,**kw):calls.append(kw)
   async def receive(self):
    await asyncio.sleep(60)
    if False:yield None
  @asynccontextmanager
  async def fake_connect(**kwargs):
   self.assertTrue(kwargs['config']['realtime_input_config']['automatic_activity_detection']['disabled'])
   yield Stub()
  client=NS(aio=NS(live=NS(connect=fake_connect)))
  with patch.dict(os.environ,{'GEMINI_API_KEY':'test-only'}),patch('google.genai.Client',return_value=client):
   with self.client.websocket_connect('/api/live',headers={'origin':'http://testserver'}) as ws:
    ws.send_json({'type':'start','mode':'crop','language':'ta','farm':'test','turnMode':'handsfree'})
    self.assertEqual(ws.receive_json()['turnMode'],'handsfree')
    self.assertEqual(ws.receive_json()['type'],'diagnostics')
    ws.send_bytes(b'\x00\x00'*640)
    ws.send_json({'type':'begin_turn'})
    self.assertEqual(ws.receive_json()['activity_starts'],1)
    ws.send_bytes(b'\x01\x00'*640)
    ws.send_json({'type':'finish_turn'})
    self.assertEqual(ws.receive_json()['activity_ends'],1)
    self.assertEqual(ws.receive_json()['type'],'notice')
    ws.send_bytes(b'\x00\x00'*640)
    ws.send_json({'type':'begin_turn'})
    self.assertEqual(ws.receive_json()['activity_starts'],2)
    ws.send_bytes(b'\x01\x00'*640)
    ws.send_json({'type':'finish_turn'})
    self.assertEqual(ws.receive_json()['activity_ends'],2)
    self.assertEqual(ws.receive_json()['type'],'notice')
    ws.send_json({'type':'stop'})
  self.assertEqual([next(iter(c)) for c in calls],['activity_start','audio','activity_end']*2)
  self.assertEqual(calls[1]['audio'].mime_type,'audio/pcm;rate=16000')
 def test_provider_error_diagnostics_redact_credentials(self):
  from app.voice import safe_live_error
  from google.genai.errors import APIError
  from unittest.mock import patch
  with patch.dict(os.environ,{'GEMINI_API_KEY':'secret-key-for-test'}):
   result=safe_live_error(APIError(400,{'error':{'message':'Invalid audio format. key=secret-key-for-test','status':'INVALID_ARGUMENT'}}))
  self.assertIn('400',result)
  self.assertIn('INVALID_ARGUMENT',result)
  self.assertIn('Invalid audio format',result)
  self.assertNotIn('secret-key-for-test',result)
 def test_compiled_app(self):
  from app.main import DIST
  if not (DIST/'index.html').is_file():self.skipTest('Frontend not built yet')
  res=self.client.get('/')
  self.assertEqual(res.status_code,200)
  self.assertIn('CultiMate',res.text)
  self.assertEqual(self.client.get('/pcm-worklet.js').status_code,200)
  for path in (DIST/'assets').iterdir():
   self.assertEqual(self.client.get('/assets/'+path.name).status_code,200)
 def test_live_sdk_schema(self):
  cfg=types.LiveConnectConfig.model_validate({'response_modalities':['AUDIO'],'input_audio_transcription':{},'output_audio_transcription':{},'tools':[{'function_declarations':TOOLS}]})
  self.assertEqual(len(cfg.tools[0].function_declarations),2)

if __name__=='__main__':unittest.main()
