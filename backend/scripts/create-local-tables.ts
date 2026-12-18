/**
 * Creates the tables in DynamoDB Local with the SAME keys/indexes as infra/template.yaml.
 * Usage:  DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx scripts/create-local-tables.ts
 * Table names come from env (defaults: lwm-requests, lwm-volunteers, lwm-claims, lwm-stock, lwm-usage).
 */
import { CreateTableCommand, DynamoDBClient, ResourceInUseException, type CreateTableCommandInput } from '@aws-sdk/client-dynamodb';

const endpoint = process.env.DYNAMODB_ENDPOINT;
if (!endpoint) throw new Error('Set DYNAMODB_ENDPOINT (this script is for DynamoDB Local only)');
const client = new DynamoDBClient({ endpoint, region: process.env.AWS_REGION ?? 'ap-south-1', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });

export const tables: CreateTableCommandInput[] = [
  {
    TableName: process.env.REQUESTS_TABLE ?? 'lwm-requests',
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [
      { AttributeName: 'id', AttributeType: 'S' },
      { AttributeName: 'status', AttributeType: 'S' },
      { AttributeName: 'created_at', AttributeType: 'S' },
    ],
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'status-created_at-index',
        KeySchema: [{ AttributeName: 'status', KeyType: 'HASH' }, { AttributeName: 'created_at', KeyType: 'RANGE' }],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
  },
  {
    TableName: process.env.VOLUNTEERS_TABLE ?? 'lwm-volunteers',
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }],
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
  },
  {
    TableName: process.env.CLAIMS_TABLE ?? 'lwm-claims',
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [{ AttributeName: 'request_id', AttributeType: 'S' }],
    KeySchema: [{ AttributeName: 'request_id', KeyType: 'HASH' }],
  },
  {
    TableName: process.env.STOCK_TABLE ?? 'lwm-stock',
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [{ AttributeName: 'collection_point', AttributeType: 'S' }, { AttributeName: 'item', AttributeType: 'S' }],
    KeySchema: [{ AttributeName: 'collection_point', KeyType: 'HASH' }, { AttributeName: 'item', KeyType: 'RANGE' }],
  },
  {
    TableName: process.env.USAGE_TABLE ?? 'lwm-usage',
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }],
    KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }],
  },
];

for (const t of tables) {
  try {
    await client.send(new CreateTableCommand(t));
    console.log(`created ${t.TableName}`);
  } catch (err) {
    if (err instanceof ResourceInUseException) console.log(`exists  ${t.TableName}`);
    else throw err;
  }
}
