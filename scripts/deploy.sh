#!/usr/bin/env bash
# Deploy the Last Warm Mile backend (SAM stack `last-warm-mile`, ap-south-1) with YOUR AWS credentials.
# Creates pay-per-use resources (DynamoDB on-demand, Lambda, HTTP API, Cognito, Bedrock calls).
# Usage (from the repo root):  bash scripts/deploy.sh            # uses your default AWS profile
#                              AWS_PROFILE=myprofile bash scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
REGION=ap-south-1
STACK=last-warm-mile

for tool in node npm aws sam; do
  command -v "$tool" >/dev/null || { echo "Missing '$tool'. Install: Node 22, AWS CLI v2, AWS SAM CLI." >&2; exit 1; }
done

echo "== AWS identity that will own the stack =="
aws sts get-caller-identity --output table
read -r -p "Deploy stack '$STACK' to $REGION in this account? [y/N] " ok
[[ "$ok" == "y" || "$ok" == "Y" ]] || { echo "Cancelled."; exit 1; }

echo "== Checking for an existing stack named '$STACK' (would be UPDATED, not replaced) =="
if existing=$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
      --query 'Stacks[0].[StackStatus,Description,CreationTime]' --output text 2>/dev/null); then
  echo "A stack named '$STACK' already exists: $existing"
  echo "Deploying will UPDATE it with this template. If it is not a Last Warm Mile stack, stop now."
  read -r -p "Type 'update $STACK' to continue: " confirm
  [[ "$confirm" == "update $STACK" ]] || { echo "Cancelled."; exit 1; }
else
  echo "No existing stack: a new one will be created."
fi

echo "== Install + test + build =="
npm ci
npm run check

echo "== sam deploy (you'll be shown the change set and asked to confirm) =="
rm -rf infra/.aws-sam   # never deploy a stale `sam build` output instead of template.yaml
(cd infra && sam validate --lint --template-file template.yaml && sam deploy --template-file template.yaml)

echo "== Stack outputs =="
out() { aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
API_URL=$(out ApiUrl); DOMAIN=$(out CognitoDomainUrl); CLIENT=$(out UserPoolClientId); POOL=$(out UserPoolId)
printf 'ApiUrl=%s\nCognitoDomainUrl=%s\nUserPoolClientId=%s\nUserPoolId=%s\n' "$API_URL" "$DOMAIN" "$CLIENT" "$POOL"

# Public identifiers only (no secrets); file is git-ignored (.env*). Lets `npm run dev:web` use the live API + Cognito.
if [[ -f frontend/.env.local ]]; then
  cp frontend/.env.local "frontend/.env.local.bak.$(date +%Y%m%d%H%M%S)"
  echo "Backed up existing frontend/.env.local"
fi
cat > frontend/.env.local <<ENV
VITE_API_BASE_URL=$API_URL
VITE_COGNITO_DOMAIN=$DOMAIN
VITE_COGNITO_CLIENT_ID=$CLIENT
ENV
echo "Wrote frontend/.env.local (public values, git-ignored)."

echo "== Live smoke test (read-only) =="
node scripts/smoke-live.mjs "$API_URL"
echo
echo "Next: node scripts/smoke-live.mjs $API_URL --write   # also submits 2 clearly-labelled TEST reports"
