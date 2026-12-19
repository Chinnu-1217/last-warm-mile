#!/usr/bin/env bash
# Seed (or remove) SIMULATED demo data in the DEPLOYED stack. Every seeded request has is_simulated = true and a
# SIMULATED tag in the app; --remove deletes only those (real reports are protected by a conditional delete).
#   bash scripts/seed-demo.sh            # 40 simulated reports + a few simulated claims/deliveries
#   bash scripts/seed-demo.sh --remove   # delete all simulated requests again
# Uses AWS_PROFILE (default lwm). Writes to your DynamoDB tables (cost: fractions of a cent). No Bedrock calls.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_PROFILE="${AWS_PROFILE:-lwm}"
export AWS_REGION="${AWS_REGION:-ap-south-1}"
STACK="${STACK_NAME:-last-warm-mile}"
MODE="${1:-}"
[[ -z "$MODE" || "$MODE" == "--remove" ]] || { echo "Usage: bash scripts/seed-demo.sh [--remove]" >&2; exit 1; }

out() {
  aws cloudformation describe-stacks --stack-name "$STACK" --region "$AWS_REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text | tr -d '\r'
}
REQUESTS_TABLE=$(out RequestsTableName)
CLAIMS_TABLE=$(out ClaimsTableName)
[[ -n "$REQUESTS_TABLE" && "$REQUESTS_TABLE" != "None" ]] || { echo "Stack $STACK not found in $AWS_REGION (check aws sso login --profile $AWS_PROFILE)." >&2; exit 1; }

ACCOUNT=$(aws sts get-caller-identity --query Account --output text | tr -d '\r')
WORD=$([[ "$MODE" == "--remove" ]] && echo remove || echo seed)
echo "Account $ACCOUNT · stack $STACK · tables $REQUESTS_TABLE, $CLAIMS_TABLE"
if [[ "$WORD" == seed ]]; then echo "This adds 40 SIMULATED reports (labelled in the app) to the LIVE app."; else echo "This deletes all SIMULATED requests from the LIVE app."; fi
read -r -p "Type '$WORD' to continue: " answer
[[ "$answer" == "$WORD" ]] || { echo "Cancelled."; exit 1; }

cd backend
STORAGE_MODE=dynamodb REQUESTS_TABLE="$REQUESTS_TABLE" CLAIMS_TABLE="$CLAIMS_TABLE" npx tsx scripts/seed-demo.ts $MODE
