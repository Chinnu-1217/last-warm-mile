#!/usr/bin/env bash
# Subscribe an email address to coordinator alerts (Phase 6, D-040). AWS sends a confirmation email first;
# alerts start after the link in it is clicked. Usage:  bash scripts/subscribe-alerts.sh coordinator@example.org
# Uses AWS_PROFILE (default lwm) and the deployed stack's AlertTopicArn output. Unsubscribe via the link in any alert.
set -euo pipefail
EMAIL="${1:-}"
[[ "$EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || { echo "Usage: bash scripts/subscribe-alerts.sh you@example.org" >&2; exit 1; }
export AWS_PROFILE="${AWS_PROFILE:-lwm}"
REGION="${AWS_REGION:-ap-south-1}"
STACK="${STACK_NAME:-last-warm-mile}"
TOPIC=$(aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='AlertTopicArn'].OutputValue" --output text | tr -d '\r')
[[ "$TOPIC" == arn:aws:sns:* ]] || { echo "AlertTopicArn not found: deploy the Phase 6 stack first (bash scripts/deploy.sh)." >&2; exit 1; }
aws sns subscribe --topic-arn "$TOPIC" --protocol email --notification-endpoint "$EMAIL" --region "$REGION" --output text >/dev/null
echo "Subscribed $EMAIL (pending). Click the confirmation link AWS just emailed to start receiving alerts."
