#!/usr/bin/env bash
set -euo pipefail
: "${PROJECT_ID:?Set PROJECT_ID to your GCP project}"
: "${REGION:=asia-south1}"
: "${SERVICE:=cultimate}"
: "${SERVICE_ACCOUNT:?Set SERVICE_ACCOUNT to the runtime service account email}"
: "${LIVE_MODEL:=gemini-4-live}"
: "${PILOT_USER:=pilot}"
: "${DEMO_ENABLED:=true}"
gcloud run deploy "$SERVICE" --source . --project "$PROJECT_ID" --region "$REGION" \
  --service-account "$SERVICE_ACCOUNT" --allow-unauthenticated \
  --update-secrets "GEMINI_API_KEY=cultimate-gemini-key:latest,CULTIMATE_PILOT_PASSWORD=cultimate-pilot-password:latest" \
  --update-env-vars "GEMINI_LIVE_MODEL=$LIVE_MODEL,CULTIMATE_PILOT_USER=$PILOT_USER,CULTIMATE_HTTPS=true,CULTIMATE_DEMO_ENABLED=$DEMO_ENABLED" \
  --memory 1Gi --cpu 1 --timeout 1800 --concurrency 10 --max-instances 1
