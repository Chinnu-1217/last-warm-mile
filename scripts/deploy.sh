#!/usr/bin/env bash
# Deploy the Last Warm Mile backend (SAM stack `last-warm-mile`, ap-south-1) with YOUR AWS credentials.
# Creates pay-per-use resources (DynamoDB on-demand, Lambda, HTTP API, Cognito, Amplify Hosting, Bedrock calls),
# then builds the frontend and publishes it to Amplify (scripts/deploy-frontend.sh).
# Usage (from the repo root):  bash scripts/deploy.sh            # uses your default AWS profile
#                              AWS_PROFILE=myprofile bash scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
REGION=ap-south-1
STACK=last-warm-mile

for tool in node npm aws sam curl; do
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
if ! npm ci; then
  echo >&2
  echo "npm ci failed. On Windows (EPERM) this almost always means the app is still running and locks files:" >&2
  echo "stop 'npm run dev:web' / 'npm run dev:api' with Ctrl+C (or: taskkill //F //IM node.exe), then run this script again." >&2
  echo "Nothing was deployed." >&2
  exit 1
fi
npm run check

echo "== sam deploy (you'll be shown the change set and asked to confirm) =="
rm -rf infra/.aws-sam   # never deploy a stale `sam build` output instead of template.yaml
(cd infra && sam validate --lint --template-file template.yaml && sam deploy --template-file template.yaml)

echo "== Stack outputs =="
out() { aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text | tr -d '\r'; }
API_URL=$(out ApiUrl); APP_URL=$(out AppUrl)
printf 'AppUrl=%s\nApiUrl=%s\nCognitoDomainUrl=%s\nUserPoolClientId=%s\nUserPoolId=%s\n' \
  "$APP_URL" "$API_URL" "$(out CognitoDomainUrl)" "$(out UserPoolClientId)" "$(out UserPoolId)"

echo "== Frontend → Amplify Hosting =="
bash scripts/deploy-frontend.sh

echo "== Live smoke test (read-only) =="
node scripts/smoke-live.mjs "$API_URL" --app "$APP_URL"
echo
echo "Share with teammates: $APP_URL"
echo "Next: node scripts/smoke-live.mjs $API_URL --app $APP_URL --write   # also submits 2 clearly-labelled TEST reports"
