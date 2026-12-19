import { SNSClient } from '@aws-sdk/client-sns';
import { ALERT_DEFAULTS } from '../domain/alerts.js';
import { getRequestRepository } from '../lib/config.js';
import { logPublisher, runScheduledCheck, snsPublisher } from '../services/alerts.js';

/**
 * EventBridge schedule (every 10 minutes, infra/template.yaml). Not an HTTP route.
 * Env: ALERT_TOPIC_ARN (optional; without it alerts are only logged), APP_URL, ESCALATE_SCORE,
 * ESCALATE_AFTER_MINUTES, STALE_CLAIM_HOURS.
 */
function num(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export async function handler(): Promise<void> {
  const topic = process.env.ALERT_TOPIC_ARN;
  const result = await runScheduledCheck({
    repo: getRequestRepository(),
    publish: topic ? snsPublisher(new SNSClient({}), topic) : logPublisher,
    appUrl: process.env.APP_URL,
    thresholds: {
      escalateScore: num('ESCALATE_SCORE', ALERT_DEFAULTS.escalateScore),
      escalateAfterMinutes: num('ESCALATE_AFTER_MINUTES', ALERT_DEFAULTS.escalateAfterMinutes),
      staleClaimHours: num('STALE_CLAIM_HOURS', ALERT_DEFAULTS.staleClaimHours),
    },
  });
  console.log(JSON.stringify({ msg: 'scheduled check', ...result }));
}
