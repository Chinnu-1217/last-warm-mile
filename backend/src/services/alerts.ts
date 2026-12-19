import { PublishCommand, type SNSClient } from '@aws-sdk/client-sns';
import { ALERT_DEFAULTS, formatAlert, selectEscalations, selectStaleClaims, type AlertThresholds } from '../domain/alerts.js';
import type { AssistanceRequest } from '../domain/types.js';
import type { AlertField, RequestRepository } from '../repositories/requestRepository.js';
import { rescore } from './requestService.js';

export type AlertPublisher = (subject: string, message: string) => Promise<void>;

export function snsPublisher(client: SNSClient, topicArn: string): AlertPublisher {
  return async (subject, message) => {
    await client.send(new PublishCommand({ TopicArn: topicArn, Subject: subject, Message: message }));
  };
}

/** No topic configured (no alert email set, or local dev): the alert is only logged. */
export const logPublisher: AlertPublisher = async (subject, message) => {
  console.log(JSON.stringify({ msg: 'alert (no SNS topic configured)', subject, message }));
};

export interface CheckResult {
  open: number;
  claimed: number;
  escalated: string[];
  staleClaims: string[];
  published: boolean;
}

/**
 * The 10-minute check (D-040): find critical unclaimed requests and stuck claims, claim each alert exactly once
 * with a conditional write, then send ONE summary. If sending fails the marks are undone so the next run retries.
 */
export async function runScheduledCheck(deps: {
  repo: RequestRepository;
  publish: AlertPublisher;
  now?: () => Date;
  thresholds?: AlertThresholds;
  appUrl?: string;
}): Promise<CheckResult> {
  const now = (deps.now ?? (() => new Date()))();
  const at = now.toISOString();
  const t = deps.thresholds ?? ALERT_DEFAULTS;
  const [open, claimed] = await Promise.all([deps.repo.listByStatus('OPEN', 500), deps.repo.listByStatus('CLAIMED', 500)]);
  const rescored = open.map((r) => rescore(r, now));

  const mark = async (items: AssistanceRequest[], field: AlertField, status: 'OPEN' | 'CLAIMED') => {
    const won = await Promise.all(items.map((r) => deps.repo.markAlerted(r.id, field, status, at)));
    return items.filter((_, i) => won[i]);
  };
  const escalated = await mark(selectEscalations(rescored, now, t), 'escalated_at', 'OPEN');
  const stale = await mark(selectStaleClaims(claimed, now, t), 'stale_claim_alerted_at', 'CLAIMED');

  let published = false;
  if (escalated.length || stale.length) {
    const { subject, message } = formatAlert(escalated, stale, now, deps.appUrl);
    try {
      await deps.publish(subject, message);
      published = true;
    } catch (err) {
      await Promise.all([
        ...escalated.map((r) => deps.repo.clearAlerted(r.id, 'escalated_at', at)),
        ...stale.map((r) => deps.repo.clearAlerted(r.id, 'stale_claim_alerted_at', at)),
      ]);
      throw err;
    }
  }
  return { open: open.length, claimed: claimed.length, escalated: escalated.map((r) => r.id), staleClaims: stale.map((r) => r.id), published };
}
