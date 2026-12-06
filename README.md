# CultiMate
**Your Ultimate Cultivation Companion. Your Voice. Your Language. Your Farm.**

CultiMate is a React 18 + Material UI (MUI 6) browser prototype derived from the actual final v8 Visual Farm Studio archive. It adds a native Gemini Live voice interface and preserves the original Python FastAPI, OR-Tools crop planning, vision, compost, multilingual text assistant and visual studio functionality.

## Architecture
```mermaid
flowchart TD
  A[React MUI browser] <-->|WebSocket PCM audio JPEG text| B[FastAPI Live bridge]
  B <-->|Native audio and tool calls| C[Gemini Live API]
  B --> D[CultiMate Agents]
  D --> E[Original OR-Tools planner]
  D --> F[SQLite action ledger]
  A -->|Review and approve| F
  A --> G[Original advanced visual studio]
  G --> E
```

- Native Gemini audio (16 kHz mono PCM input, 24 kHz mono PCM playback), not browser speech recognition + TTS.
- Voice activity detection and barge-in are provided by Gemini; the browser clears buffered playback when it receives the interruption event.
- Microphone echo cancellation/noise suppression are requested. Field robustness/language accuracy require pilot evaluation.
- The **CropMate** workflow accepts up to 6 uploaded photo references, supports conversational clarification, and can call a validated backend tool to stage a crop case and recovery tasks.
- The **Bed Planner** uses the original CP-SAT solver after spoken clarification of plot geometry, paths, shade, water and planting month. It visualizes the proposed grid, water budget and crops. Irregular shapes/objects are handled in the retained Advanced farm studio; photo-to-survey reconstruction is not implemented.
- **SoilMate** and Farm assistant provide voice/photo conversations. Typed fallback uses the original text or image Gemini endpoint; it does not execute tools.
- Tool calls write actual pending rows to SQLite, scoped by signed-in username + farm. Review/approve/reject them in the UI; approvals are idempotent. Approved layouts can be copied into the original visual designer as new browser-local projects. No existing project is overwritten.
- Original farm overview, irregular plot editing, bed timeline, photos, compost and sustainability features are retained under /studio as a legacy JavaScript compatibility module, not rewritten in React. The new dashboard, voice, manual planning, ledger and login are native React/MUI.
- Legacy browser storage keys deliberately retained for same-origin compatibility. Moving from a VM to localhost or Cloud Run changes browser origin; old data does not automatically transfer. Export/migrate old projects separately.
- Pilot scope: a real Tamil-speaking smallholder, with Kannada, Malayalam, Hindi, English, Telugu and code-switched conversations tested separately.

## Prerequisites
Node.js 20 or 22, Yarn Classic 1.22.22, Python 3.12, a modern Chromium browser. On your M1 Mac use native ARM Node/Python. Chrome microphone access requires localhost or HTTPS. Gemini API access and billing/quota may be required. No API key is distributed.

## Local development
From the extracted CultiMate directory:
```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env: set GEMINI_API_KEY to your AI Studio key.
# GEMINI_LIVE_MODEL is configurable; check availability in your account.
mkdir -p data
uvicorn app.main:app --host 127.0.0.1 --port 8080 --env-file .env --ws-max-size 3000000
```

Second terminal in the same directory:
```bash
corepack enable
yarn install
yarn dev
```
If corepack is not installed, install Yarn Classic with npm install -g yarn@1.22.22, then use yarn. Open **http://localhost:5173**, register a test account, and select Tamil. Vite proxies HTTP and WebSocket requests to FastAPI; no key goes into the browser. The frontend uses the account cookie. To use a different backend set CULTIMATE_BACKEND before running Vite.

Without credentials, the UI, original deterministic planning, action ledger and advanced studio work; live voice and AI image/text features require credentials. No fake AI responses are generated.

### Gemini model configuration
By default this uses the Gemini Developer API and `gemini-4-live`, as documented in the current Live API overview. Set GEMINI_LIVE_MODEL to the audio-capable model available to your own Google account if needed. Vertex AI alternative: unset GEMINI_API_KEY, set GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION and GEMINI_LIVE_MODEL to a Vertex-compatible native-audio model; authenticate locally with `gcloud auth application-default login`. The original vision/text endpoints use GEMINI_MODEL. Set only one credential path at a time.

Current official references:
- https://ai.google.dev/gemini-api/docs/live
- https://ai.google.dev/gemini-api/docs/live-tools
- https://cloud.google.com/run/docs/triggering/websockets

## Prototype demo
1. Start the backend and frontend, register and select Tamil.
2. CropMate: add a real symptomatic crop photo; Start voice → Send photos → ask in Tamil. Explain symptom timing, watering and drainage. Interrupt with a correction while Gemini is speaking. Ask to prepare/save a recovery case. Verify the pending backend receipt and click Approve & save. A diagnosis remains provisional.
3. Bed Planner: upload plot photos from several angles; start a fresh voice session. Explain actual measured dimensions, the intended orientation, rows/columns, path width, sunny/shaded bed identifiers, actual sunlight hours, water supply and planting month. Example only: 20m × 12m, 2 rows × 3 columns, .6m paths, A1 shaded 4h, others 7h, 800L/day, December. Ask to generate a layout, check the CP-SAT output, approve and optionally open it as a new advanced farm.
4. Repeat in Kannada, Malayalam, Hindi-English, and Tamil-English. Try background noise and record task completion. Headphones can help if speakers cause feedback.
5. The latency chip is an estimate from last locally detected microphone activity (or text submission) to first received audio, not a server-measured p50. Record trial measurements and interruptions, approval IDs, recommendations, and user feedback. No latency, cost or accuracy claims have been validated.
6. Manual planning alternative can be used independently of the voice API.

Voice tool writes are staged by the spoken conversation; irreversible farm operations or recommendations are not applied autonomously. Approval is intentionally a UI action. No direct irrigation/pesticide actuation. Voice data and sent photos are processed by Google; obtain farmer consent and avoid personal or sensitive photos. The app does not persist voice audio; photo context and captions reside in the page during the session, while structured proposals are persisted in the action ledger.

## Production bundle / Docker
```bash
yarn build
# Serve compiled React frontend and API together:
source .venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8080 --env-file .env --ws-max-size 3000000
# Visit http://localhost:8080
```

```bash
docker build -t cultimate:prototype .
docker run --rm -p 8080:8080 --env-file .env -e CULTIMATE_DB=/data/cultimate.sqlite3 -v cultimate-data:/data cultimate:prototype
```
For Docker use an API key in .env; set only the server environment variables, never VITE_ variables. On Cloud Run the multi-stage Dockerfile compiles React and serves compiled assets and API from one HTTPS origin.

## Deploy to Cloud Run (not automatically deployed)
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

Visit the HTTPS URL displayed by gcloud, create the account with username `pilot` and the chosen pilot password, then sign in. Access to API tools is session-gated; registrations on the hosted service are restricted to the one pilot credential. The service URL is public for browser testing, not a production authentication boundary; keep it private to trusted testers. Consider IAP or other strong perimeter authentication before wider access. Cloud Run supports WebSockets and they remain subject to the service request timeout. The app ends voice sessions after 15 minutes; reconnect explicitly.

**Important persistence limitation:** SQLite is local to a running Cloud Run instance and its writable filesystem is ephemeral. The account, backend receipts and planting/compost database can be lost on instance recreation. For prototype deployment we restrict to one instance; export action ledger JSON before closing/testing. A durable database (Firestore or Cloud SQL), durable identity, migration of legacy photos, tenant-level authorization for older API endpoints, rate limiting, audit controls, session resumption, production telemetry and end-to-end field validation are future work. Do not store production farm data or run broad unauthenticated AI workloads in this prototype.

## Test
```bash
source .venv/bin/activate
python -m unittest discover -s tests -v
yarn build
```
The tests check original APIs, geometry, crop optimization, voice action validation, owner isolation, approval behavior and missing-credential error; configuration types are validated against the installed Google SDK. Actual native audio and photo interaction requires your key/model and a microphone-enabled browser. No live credentials are included.

### Build validation for this release
- Yarn Classic dependency resolution and production Vite build succeeded (built assets are also included in the archive).
- 8 Python integration tests passed, including a **test-only** stub upstream to check WebSocket PCM forwarding, interruption events, transcript forwarding, tool-response handling and a real SQLite draft write; the stub is not used by the application.
- Compiled assets and worklet route returned HTTP 200 in the test client.
- Browser smoke test could not run in the build environment because its Chromium runtime binary was missing. Live Gemini voice, microphone playback, deployment and field performance still require testing using your account and browser.
