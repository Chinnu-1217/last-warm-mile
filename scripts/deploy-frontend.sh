#!/usr/bin/env bash
# Build the frontend against the deployed stack and publish it to Amplify Hosting (manual deploy, no GitHub link).
# Called by scripts/deploy.sh; can also be run alone for frontend-only updates:
#   AWS_PROFILE=lwm bash scripts/deploy-frontend.sh
set -euo pipefail
cd "$(dirname "$0")/.."
REGION=ap-south-1
STACK=last-warm-mile

out() { aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text | tr -d '\r'; }  # \r: AWS CLI on Windows
API_URL=$(out ApiUrl); DOMAIN=$(out CognitoDomainUrl); CLIENT=$(out UserPoolClientId)
APP_ID=$(out AmplifyAppId); APP_URL=$(out AppUrl)
if [[ -z "$APP_ID" || "$APP_ID" == "None" ]]; then
  echo "The stack has no Amplify app yet: run bash scripts/deploy.sh first." >&2; exit 1
fi

# Public identifiers only (no secrets); git-ignored. Used by `vite build` here and by `npm run dev:web` locally.
if [[ -f frontend/.env.local ]]; then
  cp frontend/.env.local "frontend/.env.local.bak.$(date +%Y%m%d%H%M%S)"
fi
cat > frontend/.env.local <<ENV
VITE_API_BASE_URL=$API_URL
VITE_COGNITO_DOMAIN=$DOMAIN
VITE_COGNITO_CLIENT_ID=$CLIENT
ENV

echo "== Building the frontend for $APP_URL =="
npm run build --workspace frontend
mkdir -p .deploy   # repo-relative (git-ignored): avoids Git Bash ↔ Windows temp-path translation issues
ZIP=.deploy/web.zip
node scripts/zip-dir.mjs frontend/dist "$ZIP"

echo "== Uploading to Amplify (app $APP_ID, branch main) =="
read -r JOB_ID UPLOAD_URL < <(aws amplify create-deployment --region "$REGION" --app-id "$APP_ID" --branch-name main \
  --query '[jobId, zipUploadUrl]' --output text | tr -d '\r')
curl --fail --silent --show-error -X PUT -H 'Content-Type: application/zip' --upload-file "$ZIP" "$UPLOAD_URL"
aws amplify start-deployment --region "$REGION" --app-id "$APP_ID" --branch-name main --job-id "$JOB_ID" >/dev/null

printf 'Publishing (job %s)' "$JOB_ID"
for _ in $(seq 1 60); do
  STATUS=$(aws amplify get-job --region "$REGION" --app-id "$APP_ID" --branch-name main --job-id "$JOB_ID" \
    --query 'job.summary.status' --output text | tr -d '\r')
  case "$STATUS" in
    SUCCEED) echo; echo "✅ Web app live: $APP_URL"; exit 0 ;;
    FAILED|CANCELLED) echo; echo "Amplify deployment $STATUS. See the Amplify console → last-warm-mile → main." >&2; exit 1 ;;
  esac
  printf '.'; sleep 5
done
echo; echo "Still publishing after 5 minutes; check the Amplify console → last-warm-mile → main." >&2; exit 1
