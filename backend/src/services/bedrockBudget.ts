import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { extractWithRules } from '../domain/ruleExtractor.js';
import type { Extractor } from './requestService.js';

/**
 * Hard daily cap on Bedrock calls: the public POST /reports route could otherwise run up model costs
 * (PRE_DEPLOY_AUDIT §7). Each call atomically takes one unit of today's (UTC) allowance; when it is used up,
 * or the counter can't be reached, extraction uses the rule-based extractor instead. Fails closed on cost.
 */
export interface DailyBudget {
  /** true if a call may be made now (and it has been counted). */
  tryConsume(): Promise<boolean>;
}

/** Counter per service and UTC day, e.g. `bedrock#2026-12-19`, `transcribe#2026-12-19`. */
const dayKey = (now: Date, name = 'bedrock') => `${name}#${now.toISOString().slice(0, 10)}`;

export class DynamoDailyBudget implements DailyBudget {
  constructor(
    private readonly doc: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly limit: number,
    private readonly now: () => Date = () => new Date(),
    private readonly name = 'bedrock',
  ) {}

  async tryConsume(): Promise<boolean> {
    if (!(this.limit > 0)) return false; // 0 (or NaN from a bad env value) = never call the model
    const now = this.now();
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { pk: dayKey(now, this.name) },
          UpdateExpression: 'ADD #c :one SET expires_at = if_not_exists(expires_at, :ttl)',
          ConditionExpression: 'attribute_not_exists(#c) OR #c < :limit',
          ExpressionAttributeNames: { '#c': 'count' },
          ExpressionAttributeValues: { ':one': 1, ':limit': this.limit, ':ttl': Math.floor(now.getTime() / 1000) + 3 * 86400 },
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException || (err as { name?: string }).name === 'ConditionalCheckFailedException') return false;
      console.warn(JSON.stringify({ msg: 'daily budget counter unavailable; refusing the call', counter: this.name, error: String(err) }));
      return false;
    }
  }
}

export class MemoryDailyBudget implements DailyBudget {
  private used = new Map<string, number>();
  constructor(private readonly limit: number, private readonly now: () => Date = () => new Date(), private readonly name = 'bedrock') {}
  async tryConsume(): Promise<boolean> {
    if (!(this.limit > 0)) return false;
    const k = dayKey(this.now(), this.name);
    const n = this.used.get(k) ?? 0;
    if (n >= this.limit) return false;
    this.used.set(k, n + 1);
    return true;
  }
}

/** Use `model` only while today's budget lasts; otherwise the rule-based extractor. */
export function withDailyBudget(model: Extractor, budget: DailyBudget, log: (e: Record<string, unknown>) => void = (e) => console.warn(JSON.stringify(e))): Extractor {
  return async (text) => {
    if (await budget.tryConsume()) return model(text);
    log({ msg: 'bedrock daily budget exhausted; used rules', kind: 'daily_budget' });
    return extractWithRules(text);
  };
}
