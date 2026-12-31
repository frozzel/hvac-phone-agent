import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

// A real, temporary MongoDB. It never uses the database in your .env file.
export async function startTestDatabase() {
  const mongo = await MongoMemoryServer.create();
  const client = new MongoClient(mongo.getUri());
  return {
    db: client.db('hvac_test'),
    async stop() {
      await client.close();
      await mongo.stop();
    },
  };
}
