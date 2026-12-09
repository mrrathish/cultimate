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
  self.assertEqual(len(cfg.tools[0].function_declarations),3)

class DemoKnowledge(unittest.TestCase):
 def setUp(self):
  from unittest.mock import patch
  self.env=patch.dict(os.environ,{'CULTIMATE_DEMO_ENABLED':'true','CULTIMATE_PILOT_USER':'admin','CULTIMATE_PILOT_PASSWORD':'test-only-pilot-secret','CULTIMATE_DEMO_DAILY_SIGNUPS':'200','CULTIMATE_DEMO_DAILY_AI_LIMIT':'1000'})
  self.env.start();self.addCleanup(self.env.stop)
  self.admin=TestClient(app)
  self.assertEqual(self.admin.post('/api/auth/login',json={'username':'admin','password':'test-only-pilot-secret'}).status_code,200)
 def guest(self):
  c=TestClient(app);r=c.post('/api/auth/demo');self.assertEqual(r.status_code,200,r.text);self.assertTrue(r.json()['demo'])
  return c,r.json()['username']
 def test_managed_login_and_demo_isolation(self):
  from unittest.mock import patch
  self.assertEqual(TestClient(app).post('/api/auth/login',json={'username':'admin','password':'wrong-pass'}).status_code,401)
  self.assertEqual(TestClient(app).post('/api/auth/register',json={'username':'intruder','password':'test-only-pilot-secret'}).status_code,403)
  a,an=self.guest();b,bn=self.guest();self.assertNotEqual(an,bn)
  item=a.post('/api/mate/layout',json={'farm':'test','inputs':SPEC}).json()
  self.assertEqual(b.get('/api/mate/actions?farm=test').json(),[])
  self.assertEqual(b.post('/api/mate/actions/'+item['id']+'/decision',json={'decision':'approved'}).status_code,404)
  self.assertEqual(a.get('/api/plantings?farm_id=private').status_code,403)
  self.assertEqual(a.get('/api/compost/batches?farm_id=private').status_code,403)
  with patch.dict(os.environ,{'CULTIMATE_PILOT_PASSWORD':'new-test-secret'}):
   self.assertEqual(TestClient(app).post('/api/auth/login',json={'username':'admin','password':'test-only-pilot-secret'}).status_code,401)
   self.assertEqual(TestClient(app).post('/api/auth/login',json={'username':'admin','password':'new-test-secret'}).status_code,200)
  self.assertEqual(a.post('/api/auth/logout').status_code,200)
  self.assertEqual(a.get('/api/mate/actions').status_code,401)
 def test_demo_disabled_and_request_budget(self):
  from unittest.mock import patch
  with patch.dict(os.environ,{'CULTIMATE_DEMO_ENABLED':'false'}):
   self.assertEqual(TestClient(app).post('/api/auth/demo').status_code,403)
  with patch.dict(os.environ,{'CULTIMATE_DEMO_ACTION_REQUESTS':'1'}):
   c,_=self.guest()
   self.assertEqual(c.post('/api/knowledge/search',json={'query':'cauliflower'}).status_code,200)
   self.assertEqual(c.post('/api/knowledge/search',json={'query':'cauliflower'}).status_code,429)
 def test_document_search_private_and_delete(self):
  a,an=self.guest();b,bn=self.guest()
  r=a.post('/api/knowledge/documents',files={'file':('guide.txt',b'ZanzibarUniqueTrialTopic: inspect the marked bed before planting.','text/plain')})
  self.assertEqual(r.status_code,200,r.text);ident=r.json()['id']
  self.assertEqual(a.post('/api/knowledge/search',json={'query':'ZanzibarUniqueTrialTopic'}).json()['matches'][0]['id'],ident)
  self.assertEqual(b.post('/api/knowledge/search',json={'query':'ZanzibarUniqueTrialTopic'}).json()['matches'],[])
  self.assertEqual(b.delete('/api/knowledge/documents/'+ident).status_code,404)
  self.assertEqual(a.delete('/api/knowledge/documents/'+ident).status_code,200)
  self.assertEqual(a.post('/api/knowledge/search',json={'query':'ZanzibarUniqueTrialTopic'}).json()['matches'],[])
  self.assertTrue(a.post('/api/knowledge/search',json={'query':'cauliflower insect'}).json()['matches'])
  self.assertTrue(a.post('/api/knowledge/search',json={'query':'பூச்சி'}).json()['matches'])
  self.assertEqual(a.post('/api/knowledge/documents',files={'file':('payload.exe',b'bad','application/octet-stream')}).status_code,422)
  self.assertEqual(a.post('/api/knowledge/search',json={'query':'" OR * ( nonsense'}).status_code,200)
 def test_connector_sync_restricted_and_retrievable(self):
  a,_=self.guest()
  route='/api/knowledge/connectors/sample-community-bulletin/sync'
  self.assertEqual(a.post(route).status_code,403)
  r=self.admin.post(route);self.assertEqual(r.status_code,200,r.text)
  found=a.post('/api/knowledge/search',json={'query':'illustrative sample community bulletin','top_k':5}).json()['matches']
  self.assertTrue(any(h['source_type']=='connector:file' for h in found),found)
  from unittest.mock import patch
  with patch('app.knowledge.connector_config',return_value=[]):
   self.assertFalse(any(h['source_type'].startswith('connector:') for h in a.post('/api/knowledge/search',json={'query':'sample community bulletin','top_k':5}).json()['matches']))
 def test_https_connector_rejects_unapproved_host_and_private_ip(self):
  from app.knowledge import HTTPSConnector
  from unittest.mock import patch
  c=HTTPSConnector()
  with self.assertRaises(ValueError):c.read({'url':'https://example.org/source','allowed_hosts':['elsewhere.org']})
  with patch('socket.getaddrinfo',return_value=[(None,None,None,None,('127.0.0.1',443))]):
   with self.assertRaises(ValueError):c.read({'url':'https://example.org/source','allowed_hosts':['example.org']})
 def test_https_connector_can_index_an_approved_snapshot(self):
  from app.knowledge import sync_connector,retrieve
  from unittest.mock import patch, MagicMock
  source={'id':'mock-http-export','title':'Approved mock export','type':'https','url':'https://example.org/feed.json','allowed_hosts':['example.org'],'format':'json','enabled':True}
  response=MagicMock()
  response.__enter__.return_value.read.return_value=b'{"advisory":"UniqueExternalSnapshotTerm field note"}'
  opener=MagicMock();opener.open.return_value=response
  with patch('app.knowledge.connector_config',return_value=[source]),patch('app.knowledge.socket.getaddrinfo',return_value=[(None,None,None,None,('93.184.216.34',443))]),patch('app.knowledge.build_opener',return_value=opener):
   doc=sync_connector(source['id'])
   hits=retrieve('admin','UniqueExternalSnapshotTerm')
   self.assertEqual(hits[0]['id'],doc['id'])
   self.assertEqual(hits[0]['source_type'],'connector:https')
   self.assertEqual(hits[0]['source_uri'],'https://example.org/feed.json')
 def test_typed_chat_reads_only_session_documents(self):
  from unittest.mock import patch
  from types import SimpleNamespace as NS
  a,_=self.guest();b,_=self.guest()
  a.post('/api/knowledge/documents',files={'file':('notes.md',b'PrivateTestToken: this trial has a unique reference.','text/plain')})
  captured=[]
  def generate_content(**kwargs):
   captured.append(kwargs['contents']);return NS(text='test answer')
  with patch.dict(os.environ,{'GEMINI_API_KEY':'test-only'}),patch('google.genai.Client',return_value=NS(models=NS(generate_content=generate_content))):
   one=a.post('/api/chat',json={'message':'PrivateTestToken','language':'en','farm_id':'admin:private'})
   two=b.post('/api/chat',json={'message':'PrivateTestToken','language':'en','farm_id':'admin:private'})
  self.assertEqual(one.status_code,200,one.text);self.assertEqual(two.status_code,200,two.text)
  self.assertTrue(one.json()['sources']);self.assertEqual(two.json()['sources'],[])
  self.assertIn('unique reference',captured[0]);self.assertNotIn('unique reference',captured[1])
  self.assertTrue(one.json()['farm_id'].startswith('demo_'))
 def test_live_retrieval_dispatch_is_read_only(self):
  import asyncio
  from threading import Event
  from types import SimpleNamespace as NS
  from contextlib import asynccontextmanager
  from unittest.mock import patch
  a,_=self.guest();returned=Event()
  class Stub:
   async def send_realtime_input(self,**kw):pass
   async def send_tool_response(self,function_responses):
    result=function_responses[0].response
    assert result['status']=='found' and result['matches']
    returned.set()
   async def receive(self):
    yield NS(server_content=None,tool_call=NS(function_calls=[NS(id='knowledge1',name='search_farm_knowledge',args={'query':'cauliflower insect'})]))
    await asyncio.sleep(60)
  @asynccontextmanager
  async def fake_connect(**kwargs):yield Stub()
  with patch.dict(os.environ,{'GEMINI_API_KEY':'fake'}),patch('google.genai.Client',return_value=NS(aio=NS(live=NS(connect=fake_connect)))):
   with a.websocket_connect('/api/live',headers={'origin':'http://testserver'}) as ws:
    ws.send_json({'type':'start','mode':'crop','language':'ta','farm':'test'})
    self.assertEqual(ws.receive_json()['type'],'ready')
    self.assertEqual(ws.receive_json()['type'],'diagnostics')
    ev=ws.receive_json();self.assertEqual(ev['type'],'knowledge');self.assertTrue(ev['matches'])
    self.assertTrue(returned.wait(2));ws.send_json({'type':'stop'})
  self.assertEqual(a.get('/api/mate/actions?farm=test').json(),[])

if __name__=='__main__':unittest.main()
