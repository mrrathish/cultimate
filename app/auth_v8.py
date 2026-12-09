"""SQLite-backed local accounts, managed pilot sign-in, and bounded guest sessions."""
import hashlib, hmac, os, re, secrets, sqlite3, time
from contextvars import ContextVar
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

router=APIRouter(prefix='/api/auth',tags=['Accounts'])
DB=os.environ.get('CULTIMATE_DB','/tmp/cultimate.sqlite3')
COOKIE='cultimate_session'
DEMO_PREFIX='demo_'
demo_owner=ContextVar('demo_owner', default=None)
request_owner=ContextVar('request_owner', default=None)

def env_int(name, default, low, high):
    try: return min(high,max(low,int(os.getenv(name,str(default)))))
    except ValueError: return default

def demo_enabled():
    return os.getenv('CULTIMATE_DEMO_ENABLED','false').lower()=='true'

def is_demo(username):
    return bool(username and username.startswith(DEMO_PREFIX))

def conn():
    os.makedirs(os.path.dirname(DB) or '.',exist_ok=True)
    db=sqlite3.connect(DB,timeout=10)
    db.execute('CREATE TABLE IF NOT EXISTS app_users (username TEXT PRIMARY KEY, salt BLOB NOT NULL, password_hash BLOB NOT NULL)')
    db.execute('CREATE TABLE IF NOT EXISTS app_sessions (token_hash TEXT PRIMARY KEY, username TEXT NOT NULL, expires INTEGER NOT NULL)')
    db.execute('CREATE TABLE IF NOT EXISTS demo_usage (scope TEXT, bucket TEXT, count INTEGER NOT NULL, PRIMARY KEY(scope,bucket))')
    return db

class Credentials(BaseModel):
    username:str=Field(min_length=3,max_length=40)
    password:str=Field(min_length=8,max_length=128)

def validate(c):
    if not re.fullmatch(r'[A-Za-z0-9_.-]{3,40}',c.username):raise HTTPException(422,'Username must contain 3–40 letters, digits, dots, hyphens or underscores')
    if is_demo(c.username) or c.username.startswith('__'):raise HTTPException(422,'This username is reserved.')

def hash_pw(password,salt):return hashlib.scrypt(password.encode(),salt=salt,n=2**14,r=8,p=1,dklen=32)

def identity(username,expires=None):
    return {'username':username,'demo':is_demo(username),'expires':expires}

def purge_demo(db,username):
    if not is_demo(username):return
    tables={row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if 'knowledge_docs' in tables:
        db.execute('DELETE FROM knowledge_chunks WHERE doc_id IN (SELECT id FROM knowledge_docs WHERE owner=?)',(username,))
        db.execute('DELETE FROM knowledge_docs WHERE owner=?',(username,))
    if 'mate_actions' in tables:db.execute('DELETE FROM mate_actions WHERE owner=?',(username,))
    db.execute('DELETE FROM demo_usage WHERE scope=?',(username,))

def cleanup_sessions(db):
    now=int(time.time())
    for row in db.execute('SELECT DISTINCT username FROM app_sessions WHERE expires<=?',(now,)).fetchall():
        purge_demo(db,row[0])
    db.execute('DELETE FROM app_sessions WHERE expires<=?',(now,))
    # Retain current and previous daily buckets only.
    for row in db.execute("SELECT bucket FROM demo_usage WHERE scope='global'").fetchall():
        try:day=int(row[0].split(':',1)[0])
        except ValueError:continue
        if day<now//86400-1:db.execute("DELETE FROM demo_usage WHERE scope='global' AND bucket=?",(row[0],))

def revoke(db,token):
    digest=hashlib.sha256(token.encode()).hexdigest()
    row=db.execute('SELECT username FROM app_sessions WHERE token_hash=?',(digest,)).fetchone()
    if row:purge_demo(db,row[0])
    db.execute('DELETE FROM app_sessions WHERE token_hash=?',(digest,))

def set_session(db,username,response,previous='',ttl=86400):
    token=secrets.token_urlsafe(40)
    expiry=int(time.time())+ttl
    cleanup_sessions(db)
    if previous:revoke(db,previous)
    db.execute('INSERT INTO app_sessions VALUES (?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),username,expiry))
    db.commit()
    response.set_cookie(COOKIE,token,max_age=ttl,httponly=True,samesite='lax',secure=os.getenv('CULTIMATE_HTTPS','false').lower()=='true',path='/')
    return identity(username,expiry)

def managed_credentials():
    return os.getenv('CULTIMATE_PILOT_USER','pilot'),os.getenv('CULTIMATE_PILOT_PASSWORD')

def pilot_matches(c,pilot_user,password):
    return c.username==pilot_user and bool(password) and hmac.compare_digest(c.password.encode(),password.encode())

@router.get('/options')
def options():
    return {'demo_enabled':demo_enabled(),'registration_restricted':bool(managed_credentials()[1]),
            'demo_minutes':env_int('CULTIMATE_DEMO_TTL_MINUTES',30,5,120),
            'voice_minutes':env_int('CULTIMATE_DEMO_VOICE_MINUTES',3,1,5),
            'voice_sessions':env_int('CULTIMATE_DEMO_VOICE_SESSIONS',2,1,4),
            'ai_requests':env_int('CULTIMATE_DEMO_AI_REQUESTS',12,1,30)}

@router.post('/register')
def register(c:Credentials,response:Response,request:Request):
    validate(c)
    pilot_user,pilot=managed_credentials()
    if pilot and not pilot_matches(c,pilot_user,pilot):
        raise HTTPException(403,'Pilot registration is restricted. Sign in with your configured pilot credentials or try the demo.')
    salt=os.urandom(16)
    with conn() as db:
        db.execute('BEGIN IMMEDIATE')
        if db.execute('SELECT 1 FROM app_users WHERE username=?',(c.username,)).fetchone():raise HTTPException(409,'Username already exists; use Sign in.')
        db.execute('INSERT INTO app_users VALUES (?,?,?)',(c.username,salt,hash_pw(c.password,salt)))
        return set_session(db,c.username,response,request.cookies.get(COOKIE,''))

@router.post('/login')
def login(c:Credentials,response:Response,request:Request):
    validate(c)
    pilot_user,pilot=managed_credentials()
    with conn() as db:
        db.execute('BEGIN IMMEDIATE')
        if pilot and c.username==pilot_user:
            # Configured operator secret is the source of truth, including after
            # Cloud Run instance recreation or password rotation. No public bootstrap.
            if not pilot_matches(c,pilot_user,pilot):raise HTTPException(401,'Incorrect username or password')
            salt=os.urandom(16)
            db.execute('INSERT INTO app_users VALUES (?,?,?) ON CONFLICT(username) DO UPDATE SET salt=excluded.salt,password_hash=excluded.password_hash',
                       (c.username,salt,hash_pw(c.password,salt)))
        else:
            row=db.execute('SELECT salt,password_hash FROM app_users WHERE username=?',(c.username,)).fetchone()
            if not row or not hmac.compare_digest(hash_pw(c.password,row[0]),row[1]):raise HTTPException(401,'Incorrect username or password')
        return set_session(db,c.username,response,request.cookies.get(COOKIE,''))

def _consume(db,scope,bucket,limit):
    row=db.execute('SELECT count FROM demo_usage WHERE scope=? AND bucket=?',(scope,bucket)).fetchone()
    if row and row[0]>=limit:raise HTTPException(429,'Demo usage limit reached. Sign in with a regular account or try later.')
    db.execute('INSERT INTO demo_usage VALUES (?,?,1) ON CONFLICT(scope,bucket) DO UPDATE SET count=count+1',(scope,bucket))

def consume_demo(username,kind):
    if not is_demo(username):return
    if not demo_enabled():raise HTTPException(403,'Demo access is disabled')
    if kind=='voice':
        limit=env_int('CULTIMATE_DEMO_VOICE_SESSIONS',2,1,4)
    elif kind=='ai':
        limit=env_int('CULTIMATE_DEMO_AI_REQUESTS',12,1,30)
    else:
        limit=env_int('CULTIMATE_DEMO_ACTION_REQUESTS',60,1,100)
    with conn() as db:
        db.execute('BEGIN IMMEDIATE')
        _consume(db,username,kind,limit)
        # A global per-instance/provider workload guard even if guests sign up repeatedly.
        if kind in ('ai','voice'):
            day=str(int(time.time())//86400)
            _consume(db,'global',day+':'+kind,env_int('CULTIMATE_DEMO_DAILY_AI_LIMIT',120,1,1000))

@router.post('/demo')
def demo(response:Response,request:Request):
    if not demo_enabled():raise HTTPException(403,'Demo access is disabled')
    with conn() as db:
        db.execute('BEGIN IMMEDIATE')
        _consume(db,'global',str(int(time.time())//86400)+':signup',env_int('CULTIMATE_DEMO_DAILY_SIGNUPS',30,1,200))
        username=DEMO_PREFIX+secrets.token_hex(12)
        return set_session(db,username,response,request.cookies.get(COOKIE,''),env_int('CULTIMATE_DEMO_TTL_MINUTES',30,5,120)*60)

@router.get('/me')
def me(request:Request):
    token=request.cookies.get(COOKIE,'')
    if not token:return identity(None)
    with conn() as db:
        row=db.execute('SELECT username,expires FROM app_sessions WHERE token_hash=? AND expires>?',(hashlib.sha256(token.encode()).hexdigest(),int(time.time()))).fetchone()
        if not row or (is_demo(row[0]) and not demo_enabled()):return identity(None)
        return identity(row[0],row[1])

@router.post('/logout')
def logout(request:Request,response:Response):
    token=request.cookies.get(COOKIE,'')
    if token:
        with conn() as db:
            revoke(db,token)
    response.delete_cookie(COOKIE,path='/')
    return {'ok':True}
