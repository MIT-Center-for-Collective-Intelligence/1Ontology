#!/usr/bin/env bash
#
# Deploy the collaborative editing server (this folder) to Cloud Run.
#
#   ./deploy.sh dev     websocket-server-dev, Firebase project ontology-dev-31917
#   ./deploy.sh prod    websocket-server,     Firebase project ontology-41607
#
# A deployment is staged, so a revision that does not work never takes traffic:
#
#   1. build the image in Cloud Build (linux/amd64 on any laptop) and tag it
#      with the commit it was built from;
#   2. create the revision with no traffic, under the `pending` tag;
#   3. wait until https://pending---<service>/health answers;
#   4. move all traffic to it and check https://<service>/health, and if that
#      fails, move traffic back to the revision that served before.
#
# The script refuses to run if yjsServer/ has uncommitted changes, so what
# runs is always a commit.
#
# Optional: APP_URL=https://<the app> ./deploy.sh prod
# Passes the app's URL to the server, which then asks the app to reindex
# titles and descriptions for search after edits. Without it, no reindexing.
set -euo pipefail
cd "$(dirname "$0")"

PROJECT=ontology-41607
REGION=us-central1
REPOSITORY=ontology-repo
TAG=pending
HEALTH_TIMEOUT=180 # seconds to wait for a revision to answer

case "${1:-}" in
  dev)
    SERVICE=websocket-server-dev
    FIREBASE_PROJECT_ID=ontology-dev-31917
    ;;
  prod)
    SERVICE=websocket-server
    FIREBASE_PROJECT_ID=ontology-41607
    ;;
  *)
    echo "usage: $0 dev|prod" >&2
    exit 1
    ;;
esac

if [ -n "$(git status --porcelain -- .)" ]; then
  echo "Commit (or stash) the changes in yjsServer/ first:" >&2
  echo "the image is tagged with the commit it was built from." >&2
  exit 1
fi
command -v gcloud >/dev/null 2>&1 || {
  echo "gcloud is not installed: https://cloud.google.com/sdk/docs/install" >&2
  exit 1
}
gcloud auth print-access-token >/dev/null 2>&1 || {
  echo "Not signed in to gcloud: run 'gcloud auth login' first." >&2
  exit 1
}

COMMIT=$(git rev-parse --short HEAD)
IMAGE="$REGION-docker.pkg.dev/$PROJECT/$REPOSITORY/$SERVICE:$COMMIT"

# Environment variables for the revision, as a file: values with commas or
# spaces need no escaping this way. Replaces every variable on the service.
ENV_FILE=$(mktemp)
trap 'rm -f "$ENV_FILE"' EXIT
{
  echo "FIREBASE_PROJECT_ID: $FIREBASE_PROJECT_ID"
  if [ -n "${APP_URL:-}" ]; then echo "APP_URL: $APP_URL"; fi
} >"$ENV_FILE"

# Does the tagged revision answer its health check yet?
healthy() {
  curl -fsS --max-time 5 "$1/health" >/dev/null 2>&1
}

wait_for_health() {
  for _ in $(seq "$HEALTH_TIMEOUT"); do
    healthy "$1" && return 0
    sleep 1
  done
  return 1
}

# The revision serving before this deploy, to roll back to, if any.
PREVIOUS=$(gcloud run services describe "$SERVICE" \
  --project "$PROJECT" --region "$REGION" \
  --format='value(status.latestReadyRevisionName)' 2>/dev/null || true)

rollback() {
  if [ -z "$PREVIOUS" ]; then
    echo "No revision served before this deploy; traffic is left as it is." >&2
    return 0
  fi
  echo "Moving traffic back to $PREVIOUS" >&2
  gcloud run services update-traffic "$SERVICE" \
    --project "$PROJECT" --region "$REGION" \
    --to-revisions "$PREVIOUS=100" --quiet || true
}

echo "Deploying $SERVICE to Cloud Run"
echo "  commit:   $COMMIT"
echo "  image:    $IMAGE"
echo "  Firebase: $FIREBASE_PROJECT_ID"
if [ -n "${APP_URL:-}" ]; then
  echo "  app:      $APP_URL"
else
  echo "  app:      not set, so no search reindex after edits"
fi

echo "Building"
gcloud builds submit --project "$PROJECT" --tag "$IMAGE" --quiet .

echo "Creating the revision, with no traffic yet"
gcloud run deploy "$SERVICE" \
  --project "$PROJECT" \
  --region "$REGION" \
  --image "$IMAGE" \
  --no-traffic \
  --tag "$TAG" \
  --env-vars-file "$ENV_FILE" \
  --labels "commit=$COMMIT" \
  --min-instances 1 \
  --max-instances 1 \
  --concurrency 1000 \
  --timeout 3600 \
  --session-affinity \
  --no-cpu-throttling \
  --execution-environment gen2 \
  --allow-unauthenticated \
  --quiet
trap 'rollback' ERR

URL=$(gcloud run services describe "$SERVICE" \
  --project "$PROJECT" --region "$REGION" \
  --format='value(status.url)')
TAGGED_URL="https://$TAG---${URL#https://}"

echo "Checking $TAGGED_URL/health"
if ! wait_for_health "$TAGGED_URL"; then
  echo "The new revision did not answer; it keeps no traffic." >&2
  exit 1
fi

echo "Sending all traffic to the new revision"
gcloud run services update-traffic "$SERVICE" \
  --project "$PROJECT" --region "$REGION" --to-latest --quiet

echo "Checking $URL/health"
if ! wait_for_health "$URL"; then
  echo "$URL/health did not answer after the traffic switch." >&2
  rollback
  exit 1
fi
trap - ERR

REVISION=$(gcloud run services describe "$SERVICE" \
  --project "$PROJECT" --region "$REGION" \
  --format='value(status.latestReadyRevisionName)')
echo "Deployed $SERVICE ($REVISION): $URL"
