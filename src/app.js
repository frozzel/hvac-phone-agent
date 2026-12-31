import express from 'express';
import { retellRouter } from './retell.js';

// `checkDatabase` resolves when the database is usable and rejects when it is not.
// `retell` is optional: { db, ready, apiKey, canTransfer, onCallSaved }.
export function createApp({ checkDatabase, retell }) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/health', async (req, res) => {
    try {
      await checkDatabase();
      res.json({ status: 'ok', database: 'ok' });
    } catch (err) {
      console.error(`Health check failed: ${err.message}`);
      res.status(503).json({ status: 'error', database: 'unavailable' });
    }
  });

  if (retell) app.use('/retell', retellRouter(retell));

  return app;
}
