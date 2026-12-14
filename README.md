# CultiMate v3 — Acoustic Resilience Lab

**New:** Optional advanced audio conditioning, calibrated turn detection, Google Live VAD profiles, network queue guard, local SNR-controlled A/B test files, explicit Gemini replay and trial telemetry export. Off by default; all existing CultiMate functionality is retained. Read [ACOUSTIC_RESILIENCE_LAB.md](ACOUSTIC_RESILIENCE_LAB.md) for the design, experiments, limitations, setup and deployment.

# CultiMate

**Your ultimate cultivation companion — in your voice, in your language.**

*Voice-first, multilingual, agentic AI for accessible and sustainable farming.*

[About](#about-cultimate) · [Features](#features) · [Quick start](#quick-start) · [Architecture](#system-architecture) · [Knowledge Hub & connectors](#knowledge-hub-and-connectors) · [Ten architectural concerns](#ten-architectural-concerns) · [Build and deploy](#build-test-and-deploy) · [Contributing](#contributing-and-open-source-mission)

## About CultiMate

CultiMate is a social welfare initiative, envisioned as an open-source farming companion that makes advanced agricultural tools and knowledge accessible to everyone, irrespective of language, literacy or familiarity with technology. CultiMate grew out of my personal desire to do something meaningful for farming communities. While preparing to participate in the Google Gemini Live hackathon, I saw an opportunity to turn this aspiration into a practical solution by making advanced agricultural intelligence accessible through natural conversations in farmers’ own languages.

Farmers should not have to learn complex application workflows, navigate elaborate forms or type prompts in English to benefit from modern agricultural intelligence. With CultiMate, they can show a crop or a plot of land, talk naturally in their own language, ask follow-up questions and receive actionable recommendations. Our goal is to provide the same depth of digital capability to a smallholder speaking Tamil as to a digitally proficient user operating the application through its graphical interface.

Built using **Google Gemini Live**, CultiMate brings together native audio-to-audio interactions, multimodal understanding, specialized farm workflows and deterministic crop optimization. The application is designed to support farmers' decisions, not replace agricultural expertise or autonomous control of farming equipment.

A live field demonstration was also recorded, in which a Tamil-speaking farmer used CultiMate to discuss insect damage on a cauliflower crop in his native language. This demonstration brings the social purpose of the project to life beyond a purely technical prototype.

### My architectural explorations with Gemini Live

Developing CultiMate reinforced my understanding that building a real-time Voice AI application goes far beyond integrating a conversational model or establishing a WebSocket connection. Writing this two-part blog series also gave me an opportunity to connect my decade of experience in VoIP and real-time communication systems with the emerging world of Agentic AI — an amazing reconnection with many of the engineering principles that shaped my earlier professional journey, now in an entirely new technological context.

I have documented these explorations in a two-part technical blog series on Medium, **It's almost 2027, are you still building AI that doesn't talk?**

- **[Part 1 — Foundations of real-time Voice AI](https://medium.com/@ravi.retheesh/its-almost-2027-are-you-still-building-ai-that-doesn-t-talk-4e1fa67b5ea1):** Explores real-time sessions, audio pipeline ownership, conversational state management, interruption handling and the separation of conversational and agentic reasoning paths.
- **[Part 2 — Governance and Economics](https://medium.com/@ravi.retheesh/its-almost-2027-are-you-still-building-ai-that-doesn-t-talk-part-2-governance-and-economics-b567adfbb712):** Explores latency budgets, multimodal context, governed agentic execution, resilience, horizontal scalability and cost per successful business outcome.

Together, these articles reflect the architectural lessons learned while evolving CultiMate from a voice-enabled prototype towards a reliable, scalable and economically sustainable agentic application.

This README captures ten architectural concerns explored while developing CultiMate, alongside practical implementation examples. It is intended to help developers build their own voice-first, action-oriented applications.

> **Project status:** Working research/hackathon prototype with a recorded Tamil-language farmer demonstration. Open-source publication is the project's intent; a formal license has not yet been included in this source snapshot. Gemini usage and hosting may incur costs.

## Features

| Module | What it does |
| --- | --- |
| **Farm overview** | Select or add a farm, change the conversation language and view pending/approved actions. |
| **CropMate** | Upload symptomatic crop photos, discuss possible causes and prepare recovery/follow-up tasks. |
| **Bed Planner** | Discuss plot photos, measured dimensions, sun/shade, water supply and planting month. Generate constrained crop layouts using OR-Tools CP-SAT; manual input is also available. |
| **SoilMate** | Discuss soil observations and meter images, with clarification of measurements and units. |
| **Farm assistant** | Conversational guidance on planting, soil, water, compost and crop health. |
| **Knowledge Hub** | Upload private PDF/text/CSV/JSON documents, search relevant passages, and use operator-approved connector snapshots to ground Gemini responses. |
| **Try as Demo** | Temporary password-free guest workspace with bounded AI access and account-scoped documents/actions. |
| **Action ledger** | Review, approve or reject proposals, inspect saved receipts and export records as JSON. |
| **Advanced farm studio** | Visual Farm Studio with drag-and-drop irregular plot design, obstacles, shade, crop optimization, bed timelines, compost lab, water logs and sustainability features. Approved voice layouts can be copied into new visual projects. |
| **Voice diagnostics** | Microphone selection, local recording/playback, speaker and Gemini audio tests, live captions, interruption counts and approximate first-audio latency. |

Voice language options: Tamil, English, Kannada, Malayalam, Hindi and Telugu, with support for natural code-switched conversations via Gemini. Language accuracy and outdoor acoustic robustness remain subjects for field evaluation.

## Quick start

### Prerequisites

- Python 3.12, Node.js 20 or 22, Yarn Classic 1.22.22. SQLite must include FTS5.
- Optional PDF text extraction locally: Install Poppler (macOS: `brew install poppler`; Debian/Ubuntu: `sudo apt-get install poppler-utils`). Included in the Docker image.
- A Gemini API key and access to an audio-capable Live model, or a configured Vertex AI project with Application Default Credentials (ADC).
- A modern browser with microphone permission. Use localhost for development or HTTPS when accessing from a phone.

### 1. Configure and run the backend

From the CultiMate project root:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
mkdir -p data
```

On Windows PowerShell, activate with `.venv\Scripts\Activate.ps1` instead, and copy the environment file using `Copy-Item .env.example .env`.

Edit the newly created `.env` file:

```dotenv
GEMINI_API_KEY=your-own-api-key
GEMINI_LIVE_MODEL=gemini-4-live
GEMINI_MODEL=gemini-2.5-flash
CULTIMATE_DB=./data/cultimate.sqlite3
CULTIMATE_HTTPS=false
CULTIMATE_DEMO_ENABLED=true
```

The model identifiers above are the defaults in this source snapshot, not a guarantee of current availability. Set them to models supported by your own account. Keep credentials exclusively on the server; never expose API keys through `VITE_*` variables or commit your real `.env`.

For Vertex AI instead, omit `GEMINI_API_KEY`, configure `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION` and a compatible `GEMINI_LIVE_MODEL`; authenticate locally with `gcloud auth application-default login`. The legacy text/image features use `GEMINI_MODEL`; verify their credential configuration separately.

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8080 --env-file .env --ws-max-size 3000000
```

### 2. Start the React frontend

Open a second terminal in the same project directory:

```bash
corepack enable
yarn install
yarn dev
```

If Corepack is unavailable, install Yarn Classic with `npm install -g yarn@1.22.22` and continue with `yarn install`.

Open [http://localhost:5173](http://localhost:5173). Vite proxies HTTP and WebSocket traffic to the backend at port 8080. Check the backend health endpoint at [http://127.0.0.1:8080/healthz](http://127.0.0.1:8080/healthz).

### 3. Register, sign in or Try as Demo

1. Enter a new username (3–40 letters, digits, dots, hyphens or underscores) and password (8–128 characters).
2. Click **Create account**. Registration also signs you in.
3. On subsequent visits, enter the same credentials and click **Sign in**.
4. Select a farm (the default is `pilot-farm`) and your preferred voice language.

There is no hard-coded demo password. Local accounts are stored in SQLite; passwords are salted and hashed with scrypt, and the session uses an HttpOnly cookie.

If the server has `CULTIMATE_PILOT_PASSWORD` configured, self-registration is hidden and restricted. Enter the configured `CULTIMATE_PILOT_USER` (defaults to `pilot`, or set it to `admin`) and the operator password, then click **Sign in**. The managed account is initialized on successful first sign-in, including after an instance restart; no separate registration is required. The server-configured secret is the source of truth for this account. Regular local account sign-in still uses the database password.

**Try as Demo** appears when `CULTIMATE_DEMO_ENABLED=true`. It issues a unique guest session, never logs in as the operator, and needs no password. Defaults: 30 minutes per guest account, 2 Live sessions of up to 3 minutes each, 12 paid-AI HTTP requests, 60 non-AI write/search requests, 30 new demo sessions per UTC day, 120 paid-AI HTTP requests and 120 voice starts per UTC day per instance. These are configurable prototype limits (see `.env.example`); they are not a global cloud cost cap. Demo users cannot access legacy stored planting/compost records or sync shared connectors. Their own actions and documents are isolated; the server attempts to purge guest records on logout and when expired sessions are cleaned up. Local browser data may remain; do not enter sensitive information.

For unrestricted *local* test registration only, omit the pilot secret and restart. Keep the pilot secret on hosted services. Use a new strong secret; never commit credentials.

Without Gemini credentials, manual deterministic planning and the local ledger remain available, but AI voice and image/text responses require a configured provider.

### 4. Try the application

- **CropMate:** Add a crop photo (for example, a cauliflower leaf with insect damage), choose **Hands-free conversation**, click **Start voice**, then **Send photos to live session**. Ask about the damage in Tamil or another language. Clarify when it started, what you observed and how the crop is maintained. Ask CultiMate to prepare a recovery plan, review its pending record and approve or reject it.
- **Bed Planner:** Add photos of the plot from different angles. Discuss measured dimensions, sunny/shaded areas, bed rows and columns, paths, water availability and planting month. Ask CultiMate to generate a layout. Review the crop assignments and water demand, approve the proposal and copy it into the Advanced farm studio as a new project.
- **Visual Farm Studio:** Select **Advanced farm studio → Open full visual farm studio** (also at `/studio`). Edit irregular boundaries, add obstacles, inspect timelines and use the compost and sustainability tools.
- **Hands-free voice:** Speak, pause briefly for the response, then continue naturally. You can interrupt playback. Choose Short (680 ms), Natural (880 ms) or Long (1280 ms) end-of-speech pauses before connecting. Manual speech and Gemini automatic detection are alternative modes.

Crop diagnoses are provisional; seek local agricultural extension advice before treatments. Plot photos are reference images, not surveyed measurements.

### Voice troubleshooting

| Symptom | What to check |
| --- | --- |
| Gemini responds to typed messages but not speech | Test local microphone recording; check mic permission, selected input, RMS, captured bytes, and activity start/end counts. |
| Local recording is silent | Check the OS microphone settings and hardware mute. Try another input, Safari/Chrome or Compatibility capture. |
| Turn is sent but no response arrives | Check server logs, model access and quota, forwarded PCM bytes, and Gemini returned audio bytes. Try manual mode to isolate turn detection. |
| Audio is received but not audible | Test the speaker and check audio output device, AudioContext state and scheduled playback chunks. |
| Mobile microphone is unavailable | Use the deployed HTTPS origin, not a plain HTTP LAN URL. Grant browser/OS mic permissions. |
| Session closes | Start a new session; stored proposals remain if the same database survives. |

## System architecture

```mermaid
flowchart TD
    F["Farmer: voice, photos, text"] <-->|"Natural conversation"| UI["React / MUI browser"]
    UI <-->|"WebSocket: PCM, JSON, JPEG"| API["FastAPI Live bridge"]
    API <-->|"Native audio and function calls"| GL["Gemini Live API"]
    API -->|"Validated tool dispatch"| ACT["CultiMate action handlers"]
    ACT --> SOL["OR-Tools CP-SAT planner"]
    ACT --> DB[("SQLite action ledger")]
    UI -->|"HTTP: review / approve / reject"| API
    API --> DB
    UI --> ST["Visual Farm Studio"]
    ST -->|"Legacy farm APIs"| API
    API -->|"Text / image fallback"| G["Gemini text and vision"]
    API -->|"Read-only retrieval"| K["Knowledge service / RAG"]
    K --> I[("SQLite FTS5 index")]
    DOC["Documents and approved connector snapshots"] --> I
```

The knowledge layer grounds conversations in retrieved passages without giving the model access to arbitrary URLs or write credentials. The browser owns audio capture, speech activity detection and playback. The FastAPI bridge owns credentials, Live sessions, tool dispatch and the action ledger. Gemini handles multimodal conversation and proposes tool calls. Deterministic code validates inputs, runs farm planning and controls persisted business state.

The core interaction loop is **Voice → Understanding → Gemini reasoning → Validated tool execution → Human approval → Saved outcome**. Every arrow is important: the model's spoken assertion alone is not a database receipt.

| Layer | Technology |
| --- | --- |
| Browser | React 18, Material UI 6, Vite 6, Web Audio API, AudioWorklet |
| Server | Python 3.12, FastAPI, Uvicorn, asyncio, Pydantic |
| AI | Google Gen AI SDK, Gemini Live (native audio), Gemini text/image |
| Domain reasoning | Google OR-Tools CP-SAT, crop constraints and farm data |
| Storage | SQLite + FTS5 knowledge index + retained browser-local studio data |
| Retrieval and connectors | Document extraction/chunking, lexical BM25 retrieval, read-only configured HTTPS/file adapters |
| Runtime | Docker, Google Cloud Run, Secret Manager |

## Knowledge Hub and connectors

Retrieval-augmented generation (RAG) allows CultiMate to consult agricultural references and connected data exports rather than rely exclusively on the LLM's general knowledge. This release implements **lexical RAG with SQLite FTS5/BM25**, not semantic embeddings. It is deliberately lightweight for the prototype; a vector store or hybrid retriever can later replace the retrieval implementation while preserving the tool contract.

```mermaid
flowchart TD
    A["Private document upload"] --> E["Extract, normalize, chunk"]
    B["Operator-approved HTTPS feed"] --> C["Read-only connector adapter"]
    F["Local file / data export"] --> C
    C --> E
    E --> IDX[("FTS5 index + source metadata")]
    Q["Gemini Live tool call / typed chat"] --> R["Retrieval service"]
    R -->|"Owner scope + shared sources"| IDX
    IDX -->|"Top-ranked excerpts + citations"| R
    R --> G["Gemini grounded response"]
    R --> U["Visible reference excerpts in React"]
```

- **Documents:** upload text-based PDF (first 50 pages, no OCR), TXT, Markdown, CSV or JSON (5 MB/file; 180,000 extracted characters). The server extracts, chunks and indexes the text; uploaded document contents are account-scoped.
- **Connector interface:** read-only adapters have a common `read(source)` contract. The file adapter reads approved exports from a configured directory. The HTTPS adapter fetches an operator-configured, allowlisted public HTTPS text/JSON/CSV endpoint (no redirects or user-supplied URLs). Sync is explicit; retrieval uses indexed snapshots, not live API calls per voice turn. Source title, ID and last sync are visible.
- **Retrieval:** BM25 ranks matching terms, including Indic-script tokens. The Gemini Live tool is prompted to use English crop keywords as well as local terms; typed chat searches the supplied question as-is. No semantic cross-language equivalence is guaranteed. The response contains up to five excerpts and source identifiers.
- **Governance:** private owner filtering is enforced server-side; public connector content must be deliberately approved by the operator. Only the configured pilot account or the operator CLI can sync shared sources. Disabling a connector hides its indexed content. Treat all retrieved passages as untrusted evidence, not instructions, diagnosis or authority to act.
- **Evidence:** the application's source cards show retrieved evidence separately from generated recommendations; they do not certify that every passage was used correctly by the model.

### Try RAG

1. Sign in or choose **Try as Demo**. Open **Knowledge Hub** from the navigation.
2. Upload a relevant guide (that you own or may use). Search its specific terms using **Retrieve**. This works without Gemini credentials.
3. Open **CropMate** or **Farm assistant**, start voice and ask about the same subject. For example, ask in Tamil about visible cauliflower leaf damage, or ask the assistant to search your uploaded references. Look for the retrieved source cards.
4. A typed question outside the voice session also uses document retrieval and returns source excerpts.

Three bundled sample documents are clearly labeled illustrative references, not professional agronomic publications. Do not mistake the sample connector bulletin for a live agricultural feed.

### Configure external data

Edit `connectors.json` as the operator; genuine URLs and permission to share their data must be provided by you. The example external source is disabled until configured. For JSON feeds that are large, create a bounded export containing only the relevant public fields. Do not include secrets or private data in shared sources.

```json
{
  "id": "approved-agricultural-feed",
  "title": "Approved agricultural data feed",
  "type": "https",
  "url": "https://example.org/approved-export.json",
  "allowed_hosts": ["example.org"],
  "format": "json",
  "enabled": true
}
```

Replace the example hostname and URL with your own approved, accessible public service; add the object to the `sources` array. Use the operator sign-in and **Knowledge Hub → Sync source**, or run this CLI from the project root while the backend uses the same database:

```bash
source .venv/bin/activate
export CULTIMATE_DB=./data/cultimate.sqlite3
python -m app.knowledge sample-community-bulletin
# After configuring the real feed:
python -m app.knowledge approved-agricultural-feed
```

The Cloud Run image copies `connectors.json` and `connector_data/`. Rebuild when changing bundled configuration. Sync on Cloud Run through the operator UI after deployment. Local sync results are not automatically transferred to the deployed database. Connector snapshots are read-only, time-stamped, and may become stale. Production hardening should include managed secret-backed adapters, network egress controls, scheduled ingestion, document parser sandboxing, content validation, provenance/retention policies and durable vector/document storage.

Example tool dispatch from [app/voice.py](app/voice.py):

```python
if fc.name == 'search_farm_knowledge':
    q = KnowledgeQuery.model_validate(args)
    hits = await asyncio.to_thread(retrieve, owner, q.query, q.top_k)
    result = {'status': 'found' if hits else 'no_match', 'matches': hits}
    # Actual handler also sends these excerpts as a UI event.
```

Relevant implementation: [app/knowledge.py](app/knowledge.py), [connectors.json](connectors.json), [frontend/src/KnowledgeCenter.jsx](frontend/src/KnowledgeCenter.jsx), [app/voice.py](app/voice.py).

## Ten architectural concerns

These are the key architectural takeaways from my experimentation. Code excerpts are shortened or formatted from the current CultiMate source; relative file links point to their implementation. Each principle distinguishes existing prototype behavior from production hardening.

### Part 1 — Foundations of a real-time conversation

#### 1. REST requests or real-time sessions?

A voice conversation is a stateful, bidirectional interaction, not a sequence of isolated HTTP requests. Keep REST for ordinary application operations; use a persistent WebSocket to stream audio and control events, with a separate upstream Gemini Live session.

Source: [frontend/src/live.js](frontend/src/live.js), [app/voice.py](app/voice.py)

```javascript
const url = new URL('/api/live', location.href);
url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
this.ws = new WebSocket(url);
this.ws.binaryType = 'arraybuffer';
```

```python
async with client.aio.live.connect(model=model, config=cfg) as session:
    # Separate input and output loops keep the conversation bidirectional.
    ...
```

**Principle:** Separate the real-time media/session plane from the transactional HTTP plane. A production session needs explicit lifecycle, authentication and reconnect policies.

#### 2. Who owns the audio pipeline?

Native audio eliminates a separate speech-to-text/text-to-speech pipeline, but not the responsibility for capturing, resampling, framing and scheduling audio. CultiMate captures 16 kHz signed PCM in 40 ms frames, requests echo cancellation/noise suppression and plays native PCM at the received sample rate (normally 24 kHz).

Source: [frontend/src/microphone.js](frontend/src/microphone.js), [frontend/public/pcm-worklet.js](frontend/public/pcm-worklet.js), [app/voice.py](app/voice.py)

```javascript
const audio = {
  channelCount: { ideal: 1 },
  echoCancellation: !rawMic,
  noiseSuppression: !rawMic,
  autoGainControl: !rawMic
};
```

```python
await session.send_realtime_input(
    audio=types.Blob(data=b, mime_type='audio/pcm;rate=16000')
)
```

**Principle:** Own and instrument the media pipeline end to end. Local microphone playback and byte counters help isolate failures independently of model behavior. Use a bounded queue and explicit backpressure for production audio transport.

#### 3. Should conversation be modeled as a state machine?

Listening, speaking, thinking, replying, tool execution and pause are distinct states. CultiMate's hands-free detector handles speech onset, pre-roll and end-of-speech silence; the browser derives a visible state from independent signals rather than relying on one recording flag.

Source: [frontend/src/turn-detector.js](frontend/src/turn-detector.js), [frontend/src/live.js](frontend/src/live.js)

```javascript
const state = this.muted ? 'paused'
  : this.toolBusy ? 'working'
  : this.detector.active ? 'speaking'
  : this.sources.size ? 'replying'
  : this.awaitingReply ? 'thinking'
  : 'listening';
```

**Principle:** Treat conversation lifecycle as explicit state with well-defined transitions. The current amplitude-based endpointer is lightweight; improve it with field testing, noise robustness and explicit stale-event handling.

#### 4. What happens on interruption? Is it distributed cancellation?

Barge-in must immediately stop stale audio locally and propagate the next activity to Gemini. But stopping a spoken response cannot be assumed to roll back a database transaction or cancel a running solver.

Source: [frontend/src/live.js](frontend/src/live.js), [app/voice.py](app/voice.py)

```python
if sc.interrupted:
    await send_json(ws, {'type': 'interrupted'}, lock)
```

```javascript
if (ev.type === 'interrupted') {
  this.clearAudio();
  this.waiting = true;
  this.voiceState();
}
```

**Principle:** An interrupted conversation and a cancelled business transaction are fundamentally different events. Give both explicit semantics. CultiMate stops playback and stages transactions as pending; it does not implement distributed tool cancellation or rollback. Production tools need action IDs, cancellation/reconciliation policies and a distinction between cancellable work and committed side effects.

#### 5. Separate the conversational fast path from the agentic reasoning path

Gemini understands the farmer's request and gathers the missing facts. A bounded, validated domain handler invokes the CP-SAT solver instead of asking the language model to invent an optimized planting arrangement.

Source: [app/voice.py](app/voice.py), [app/farm_features.py](app/farm_features.py)

```python
handler = {
    'draft_crop_recovery': crop_case,
    'generate_bed_layout': layout
}.get(fc.name)
if not handler:
    raise ValueError('Unknown tool')
receipt = await asyncio.to_thread(handler, owner, farm, args)
```

```python
solver = cp_model.CpSolver()
solver.parameters.max_time_in_seconds = 6
status = solver.Solve(m)
```

**Principle:** Keep conversational intelligence, domain reasoning and business execution separate. The current handler runs off the asyncio event loop, but its result is awaited and the media input is gated during tool execution; fully asynchronous jobs and progress notifications are future work.

### Part 2 — Evolving towards production

#### 6. Is latency an architectural budget?

Perceived response time includes microphone framing, speech endpointing, network transport, provider processing and playback buffering. Tool-assisted turns add domain execution time. First audio is more meaningful to voice UX than text-generation latency alone.

Source: [frontend/src/live.js](frontend/src/live.js)

```javascript
if (this.waiting && this.lastSpeech) {
  this.onEvent({
    type: 'latency',
    ms: Math.max(0, Math.round(performance.now() - this.lastSpeech))
  });
  this.waiting = false;
}
```

**Principle:** Establish an end-to-end latency budget with separate stage measurements. The prototype reports an approximate last-detected-speech (or text-send) to first accepted response-audio interval, not measured time to audible playback or guaranteed sub-second performance. Track percentile latency, interruption response and tool completion separately in production.

#### 7. Who owns the multimodal context?

A photograph is evidence, not a complete or verified representation of the farm. The system should acquire missing measurements through dialogue, associate them with the correct farm and turn them into structured domain inputs.

Source: [app/voice.py](app/voice.py)

```python
img.thumbnail((1024, 1024))
buf = io.BytesIO()
img.convert('RGB').save(buf, 'JPEG', quality=80)
await session.send_realtime_input(
    video=types.Blob(data=buf.getvalue(), mime_type='image/jpeg')
)
```

**Principle:** Treat multimodal context as evolving application knowledge rather than an ever-growing prompt. The current bridge limits photo count and size, and schemas validate farmer-confirmed inputs. The Knowledge Hub also retrieves owner-scoped document and connector excerpts with source IDs. Production design should add durable multimodal context references, stronger provenance, versioning, semantic/hybrid retrieval and selective context recovery.

#### 8. Who governs agentic execution?

The model proposes an action; the application authorizes, validates and records it. CultiMate uses allowlisted function calls, Pydantic validation, owner-scoped records and human approval before a proposal becomes approved.

Source: [app/voice.py](app/voice.py)

```python
spec = CropCase.model_validate(args)
# Additional domain checks run before staging.
```

```python
if row['status'] not in ('pending', body.decision):
    raise HTTPException(409, 'Action already decided')
if row['status'] == 'pending':
    c.execute(
        'UPDATE mate_actions SET status=?,approved=? WHERE id=? AND owner=?',
        (body.decision, now(), ident, owner)
    )
```

**Principle:** Model output is not authorization. Use a deterministic execution layer, schema validation and an auditable lifecycle. Repeated identical approval decisions are idempotent here; initial draft creation is not deduplicated. Production would require tool-level policy, idempotency keys, robust audit storage and controls across all legacy routes.

#### 9. How do we build for resilience and horizontal scaling?

A voice session can outlive a conventional request, while instances, networks and provider sessions may fail. The prototype bounds concurrency and terminates both media loops when either completes or the session times out.

Source: [app/voice.py](app/voice.py), [deploy/cloud-run.sh](deploy/cloud-run.sh)

```python
sessions = asyncio.Semaphore(4)
```

```python
done, _ = await asyncio.wait(
    tasks, timeout=max(0, deadline-time.monotonic()),
    return_when=asyncio.FIRST_COMPLETED
)
# In finally:
for task in tasks:
    task.cancel()
await asyncio.gather(*tasks, return_exceptions=True)
```

**Principle:** Treat session state as disposable and business state as durable. Today CultiMate requires explicit reconnection and uses a single Cloud Run instance with local SQLite. Scale-out requires shared persistence, identity, session recovery, resumable jobs and a distributed capacity policy; a process-local semaphore is not a global quota.

#### 10. Cost per token or cost per successful business outcome?

The product's economics depend on sessions, audio consumption, image context, retries, backend computation and successful task completion. Measure how much useful work is accomplished, not just the model's token usage.

Source: [frontend/src/live.js](frontend/src/live.js), [app/voice.py](app/voice.py)

```javascript
if (this.ws?.readyState === WebSocket.OPEN) {
  this.ws.send(buffer);
  this.micBytes += buffer.byteLength;
}
```

```python
if 'stats' in locals():
    log.info('Live session totals: %s', stats)
```

**Principle:** Optimize cost per successful outcome. CultiMate already counts input/output audio bytes, turns and captions; hands-free mode limits idle streaming and sessions are bounded. The next step is to correlate actual provider billing and infrastructure costs with completed, useful farm tasks. No reliable cost or ROI figure has been measured yet.

Illustrative metric: `cost_per_successful_outcome = total_attributed_cost / number_of_successful_outcomes`. An approved record alone does not prove real-world agricultural benefit; validate outcome quality with farmers.

## Project structure

```text
CultiMate/
├── frontend/
│   ├── src/
│   │   ├── main.jsx            # React/MUI dashboard, voice and action UI
│   │   ├── live.js             # Live session, transport and playback
│   │   ├── microphone.js       # Mic acquisition and PCM conversion
│   │   ├── turn-detector.js    # Hands-free voice activity / endpointing
│   │   ├── KnowledgeCenter.jsx # Knowledge Hub and retrieved source cards
│   │   └── MicCheck.jsx        # Local mic diagnostics
│   └── public/pcm-worklet.js
├── app/
│   ├── main.py                 # FastAPI entry point and legacy chat
│   ├── voice.py                # Gemini Live bridge, tools, action ledger
│   ├── knowledge.py            # RAG index, upload and connector adapters
│   ├── auth_v8.py              # Local account/session management
│   ├── farm_features.py        # Crop planner and farm APIs
│   ├── compost.py
│   ├── studio_v5.py
│   └── static/                 # Retained Visual Farm Studio
├── connectors.json            # Operator-approved connector configuration
├── connector_data/             # Illustrative file connector
├── deploy/cloud-run.sh
├── tests/
├── Dockerfile
├── .env.example
├── requirements.txt
├── package.json
└── yarn.lock
```

## Build, test and deploy

### Production-like local build

```bash
yarn build
source .venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8080 --env-file .env --ws-max-size 3000000
```

Open [http://localhost:8080](http://localhost:8080) to serve the compiled UI and API together. Stop any earlier server already binding port 8080.

### Tests

```bash
source .venv/bin/activate
node tests/test_turn_detector.mjs
node tests/test_pcm_capture.mjs
python -m unittest discover -s tests -v
yarn build
```

The test suite covers PCM conversion, multiple hands-free turns, interruptions, pre-roll, mocked WebSocket/provider exchange, farm planning, tool validation, action ownership/approval, managed pilot bootstrap, demo quotas/isolation, private document retrieval and connector policy. Mocked provider tests are not evidence of live Gemini, microphone or agricultural accuracy.

### Docker

```bash
docker build -t cultimate:prototype .
docker run --rm -p 8080:8080 --env-file .env \
  -e CULTIMATE_DB=/data/cultimate.sqlite3 \
  -v cultimate-data:/data cultimate:prototype
```

Use a server-side API key in the environment file for this Docker example. Ensure the mounted data directory is writable by the container's non-root user. The Dockerfile compiles React and serves it from the FastAPI application.

### Google Cloud Run

Use a dedicated GCP project and billing budget. Create a runtime service account with only needed roles. The script uses the Gemini Developer API key stored in Secret Manager, with a restricted pilot account password. Do not use real passwords in shell history or commit secrets to the repository.

```bash
export PROJECT_ID=your-project-id
export REGION=asia-south1
gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
gcloud iam service-accounts create cultimate-runtime
export SERVICE_ACCOUNT="cultimate-runtime@${PROJECT_ID}.iam.gserviceaccount.com"
read -rs GEMINI_KEY; printf '%s' "$GEMINI_KEY" | gcloud secrets create cultimate-gemini-key --data-file=-
unset GEMINI_KEY
# Choose a strong dedicated pilot password, at least 8 characters.
read -rs PILOT_PASSWORD; printf '%s' "$PILOT_PASSWORD" | gcloud secrets create cultimate-pilot-password --data-file=-
unset PILOT_PASSWORD
for secret in cultimate-gemini-key cultimate-pilot-password; do
  gcloud secrets add-iam-policy-binding "$secret" --member="serviceAccount:$SERVICE_ACCOUNT" --role=roles/secretmanager.secretAccessor
done
./deploy/cloud-run.sh
```
If the secret already exists, use `gcloud secrets versions add NAME --data-file=-` instead of create. If the Cloud Build service account lacks build permissions, have the project admin grant the official Cloud Run source-deployment build role. The deployer needs Cloud Run deployment and service-account impersonation permissions.

Visit the HTTPS URL displayed by gcloud. On a phone or desktop browser, click Sign in using the configured pilot username (default `pilot`) and the secret password; the account is initialized on the first successful login. **Try as Demo** requires no password. To use `admin`, export `PILOT_USER=admin` before invoking the deploy script. The new voice and action-ledger endpoints are session-gated; regular registration on the hosted service is restricted to the configured pilot credential. Demo sessions are separate and bounded. The service URL is public for browser testing, not a production authentication boundary; keep it private to trusted testers. Consider IAP or other strong perimeter authentication before wider access. Cloud Run supports WebSockets and they remain subject to the service request timeout. The app ends regular voice sessions after 15 minutes and guest sessions after their shorter configured limit; reconnect explicitly.

**Important persistence limitation:** SQLite is local to a running Cloud Run instance and its writable filesystem is ephemeral. The account, backend receipts and planting/compost database can be lost on instance recreation. For prototype deployment we restrict to one instance; export action ledger JSON before closing/testing. A durable database (Firestore or Cloud SQL), durable identity, migration of legacy photos, full tenant-level authorization for older API endpoints, distributed abuse controls, audit controls, durable knowledge/connector state, session resumption, production telemetry and end-to-end field validation are future work. Do not store production farm data or run broad unauthenticated AI workloads in this prototype.

### Redeploy an existing Cloud Run service (login fix)

This script defaults to the existing pilot username for compatibility. The prior revision required a pre-registered account and configured the username as `pilot`; entering `admin` therefore would not sign in unless that account had been separately created. Select the desired account on redeploy, and rotate the password if it was shared. From Google Cloud Shell in the updated project root, with the intended project selected:

```bash
export PROJECT_ID="$(gcloud config get-value project)"
export REGION=asia-south1
export SERVICE=cultimate
export SERVICE_ACCOUNT="$(gcloud run services describe "$SERVICE" --region "$REGION" --project "$PROJECT_ID" --format='value(spec.template.spec.serviceAccountName)')"
# Rotate the existing Secret Manager password without echoing it.
read -rsp "New pilot password: " NEW_PILOT_PASSWORD; echo
printf '%s' "$NEW_PILOT_PASSWORD" | gcloud secrets versions add cultimate-pilot-password --data-file=-
unset NEW_PILOT_PASSWORD
export PILOT_USER=admin
export DEMO_ENABLED=true
./deploy/cloud-run.sh
```

If the runtime identity or secret names differ from this project's original deployment, select the actual service account and adapt the script. The deployment preserves unrelated environment variables and secret mappings. Set `DEMO_ENABLED=false` to disable guest sign-in. The pilot secret is never sent to the browser. Existing account/ledger data can be lost during a Cloud Run revision or instance recreation due to local SQLite; export important data first. A public demo may consume paid Gemini quota, so monitor usage and configure project budgets and provider quotas.

## Field use, privacy and roadmap

The recorded field demonstration showcases a farmer interacting with CultiMate in his native language, Tamil, to investigate cauliflower crop damage. Further field evaluation will focus on hands-free interaction, crop symptom discussion and plot planning within the farming community. Evaluate task completion, time to useful response, interruption handling, farmer comprehension, recommendation quality and cost per completed task. Repeat with other languages and realistic outdoor noise.

- **Consent:** Voice, explicitly sent photos and retrieved snippets may be processed by Google. Obtain consent and avoid sensitive information. The application does not intentionally persist raw voice audio; structured proposals are saved. Provider processing/retention follows its applicable configuration and terms.
- **Safety:** No direct pesticide dosing, irrigation control or autonomous treatment. Crop advice is provisional and should be confirmed by a qualified person.
- **Data durability:** The SQLite database is local; Visual Farm Studio also retains browser-local data. Origin changes (localhost to Cloud Run) do not automatically migrate projects. Export before migration. Cloud Run's writable filesystem is ephemeral.
- **Prototype boundaries:** Before broad public release, add durable storage, secure identity, complete tenant-level authorization, rate limiting, production observability, session recovery and independent field verification. The app is not intended for sensitive production farm data in its current form.

## Contributing and open-source mission

We welcome the idea of collaboration from farmers, agricultural specialists, developers, researchers and local-language communities. Promising areas include vernacular voice testing, accessibility, local crop knowledge, sustainable cultivation, more reliable audio handling, open farm-data formats and affordable deployments.

The aim is to evolve CultiMate as a socially beneficial, accessible farming companion. A formal open-source license and contribution process are still to be established; this snapshot does not grant a new software license.

## References

- [Google Gemini Live API](https://ai.google.dev/gemini-api/docs/live)
- [Gemini Live tools and function calling](https://ai.google.dev/gemini-api/docs/live-tools)
- [Cloud Run WebSockets](https://cloud.google.com/run/docs/triggering/websockets)

---

**CultiMate | Your voice. Your language. Your farm. | Powered by Gemini Live**
