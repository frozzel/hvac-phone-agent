import { loadConfig } from '../src/config.js';
import { createClient } from '../src/db.js';
import { seed } from '../src/seed.js';

let client;
try {
  const config = loadConfig();
  client = createClient(config.mongoUri);
  const result = await seed(client.db(config.dbName));
  console.log(`Database "${config.dbName}" is ready.`);
  console.log(`Customers added: ${result.customersAdded}`);
  console.log(`Slots added: ${result.slotsAdded} (${result.slotsInWindow} in the next 14 days)`);
} catch (err) {
  console.error(`Seed failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client?.close();
}
