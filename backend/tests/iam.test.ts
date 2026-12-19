// Guards against the template's IAM drifting behind the code. DynamoDB Local and the memory adapters
// ignore IAM, so a missing action only shows up live as AccessDenied → 500 (this happened to
// POST /reports when duplicate merging added a Query + UpdateItem, D-039).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Normalise line endings: Git on Windows (core.autocrlf) checks the template out with CRLF.
const template = readFileSync(fileURLToPath(new URL('../../infra/template.yaml', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

/** The text of one top-level resource, up to the next one. */
function resource(name: string): string {
  const start = template.indexOf(`\n  ${name}:\n`);
  if (start < 0) throw new Error(`${name} not in template`);
  const rest = template.slice(start + 1);
  const next = rest.slice(1).search(/\n  [A-Za-z0-9]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** Pairs of (action, resource) from the resource's inline policy statements. */
function grants(name: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const re = /Action: \[?([^\]\n]+)\]?[^\n]*\n\s+Resource: ([^\n]+)/g;
  for (const m of resource(name).matchAll(re)) {
    const [, actions = '', target = ''] = m;
    for (const a of actions.split(',')) out.push([a.trim(), target.trim()]);
  }
  return out;
}

const REQUESTS = '!GetAtt RequestsTable.Arn';
const STATUS_INDEX = "!Sub '${RequestsTable.Arn}/index/status-created_at-index'";

// What each function's code calls (repository methods → DynamoDB actions).
const REQUIRED: Record<string, Array<[string, string]>> = {
  CreateReportFunction: [
    ['dynamodb:PutItem', REQUESTS], // repo.create
    ['dynamodb:Query', STATUS_INDEX], // repo.listByStatus('OPEN') for findDuplicate
    ['dynamodb:UpdateItem', REQUESTS], // repo.merge
    ['dynamodb:UpdateItem', '!GetAtt UsageTable.Arn'], // Bedrock daily budget
  ],
  ListRequestsFunction: [['dynamodb:Query', STATUS_INDEX]],
  ClaimRequestFunction: [
    ['dynamodb:UpdateItem', REQUESTS],
    ['dynamodb:GetItem', REQUESTS],
    ['dynamodb:PutItem', '!GetAtt ClaimsTable.Arn'],
  ],
  DeliverRequestFunction: [
    ['dynamodb:UpdateItem', REQUESTS],
    ['dynamodb:GetItem', REQUESTS],
    ['dynamodb:UpdateItem', '!GetAtt ClaimsTable.Arn'],
  ],
  ManageRequestFunction: [
    ['dynamodb:UpdateItem', REQUESTS],
    ['dynamodb:GetItem', REQUESTS],
    ['dynamodb:DeleteItem', '!GetAtt ClaimsTable.Arn'],
  ],
  ScheduledCheckFunction: [
    ['dynamodb:Query', STATUS_INDEX],
    ['dynamodb:UpdateItem', REQUESTS],
    ['sns:Publish', '!Ref AlertTopic'],
  ],
  VoiceFunction: [['dynamodb:UpdateItem', '!GetAtt UsageTable.Arn']],
};

describe('template IAM covers what each function calls', () => {
  for (const [fn, needs] of Object.entries(REQUIRED)) {
    it(fn, () => {
      const have = grants(fn);
      for (const need of needs) expect(have, `${fn} lacks ${need[0]} on ${need[1]}`).toContainEqual(need);
    });
  }
});
