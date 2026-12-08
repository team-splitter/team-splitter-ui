import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  ScanCommand,
  PutCommand,
  GetCommand,
  DeleteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { scanAll } from "./scan_all.mjs";

const client = new DynamoDBClient({});

const dynamo = DynamoDBDocumentClient.from(client);

const envName = process.env.ENV;
const tableName = `game_schedule_${envName}`;

export const deleteGameSchedule = async (id) => {
  console.log(`[${tableName}] deleteGameSchedule id=${id}`);
  return await dynamo.send(
    new DeleteCommand({
      TableName: tableName,
      Key: {
        id: id,
      },
    })
  );
}

export const getGameSchedule = async (id) => {
  console.log(`[${tableName}] getGameSchedule id=${id}`);
  return await dynamo.send(
    new GetCommand({
      TableName: tableName,
      Key: {
        id: id,
      },
    })
  );
}

export const getAllGameSchedules = async () => {
  console.log(`[${tableName}] getAllGameSchedules`);
  return await scanAll(dynamo, { TableName: tableName });
}

export const saveGameSchedule = async (gameSchedule) => {
  console.log(`[${tableName}] saveGameSchedule id=${gameSchedule?.id}`);
  return await dynamo.send(
    new PutCommand({
      TableName: tableName,
      Item: gameSchedule,
    })
  );
}

export const getSchedulesByDateRangeAndStatus = async (fromDate, toDate, status) => {
  console.log(`[${tableName}] getSchedulesByDateRangeAndStatus fromDate=${fromDate}, toDate=${toDate}, status=${status}`);
  return await scanAll(dynamo, { TableName: tableName,
    FilterExpression: "#date >= :fromDate and #date <= :toDate and #status = :status",
    ExpressionAttributeNames: {
      '#date': 'date',
      '#status': 'status'
    },
    ExpressionAttributeValues: {
      ':fromDate': fromDate,
      ':toDate': toDate,
      ':status': status
    }
  });
}

export const updateGameScheduleStatusAndPollId = async (id, pollId, status) => {
  console.log(`[${tableName}] updateGameScheduleStatusAndPollId id=${id}, pollId=${pollId}, status=${status}`);
  return await dynamo.send(
      new UpdateCommand({
            TableName: tableName,
            Key: {
              id: id,
            },
            UpdateExpression: 'SET #status = :status, pollId = :pollId',
            ExpressionAttributeNames: { "#status" : "status" },
            ExpressionAttributeValues: { ":status": status, ":pollId": pollId }
          })
    );
}

// Sets scoreAskedAt only if it isn't set yet, so two runs can't both ask. Throws ConditionalCheckFailedException otherwise.
export const claimGameScheduleScoreQuestion = async (id, scoreAskedAt) => {
  console.log(`[${tableName}] claimGameScheduleScoreQuestion id=${id}, scoreAskedAt=${scoreAskedAt}`);
  return await dynamo.send(
      new UpdateCommand({
            TableName: tableName,
            Key: {
              id: id,
            },
            UpdateExpression: 'SET scoreAskedAt = :scoreAskedAt',
            ConditionExpression: 'attribute_not_exists(scoreAskedAt)',
            ExpressionAttributeValues: { ":scoreAskedAt": scoreAskedAt }
          })
    );
}

export const clearGameScheduleScoreAskedAt = async (id) => {
  console.log(`[${tableName}] clearGameScheduleScoreAskedAt id=${id}`);
  return await dynamo.send(
      new UpdateCommand({
            TableName: tableName,
            Key: {
              id: id,
            },
            UpdateExpression: 'REMOVE scoreAskedAt'
          })
    );
}

export const getSchedulesWithPoll = async () => {
  console.log(`[${tableName}] getSchedulesWithPoll`);
  const items = [];
  let lastKey;
  do {
    const page = await dynamo.send(
      new ScanCommand({ TableName: tableName,
        ProjectionExpression: "id, #date, #status, pollId",
        FilterExpression: "attribute_exists(pollId)",
        ExpressionAttributeNames: { '#date': 'date', '#status': 'status' },
        ExclusiveStartKey: lastKey
      })
    );
    items.push(...(page.Items || []));
    lastKey = page.LastEvaluatedKey;
  } while (lastKey);
  return items;
}
