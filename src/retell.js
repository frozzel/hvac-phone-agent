import { randomUUID } from 'node:crypto';
import express from 'express';
import Retell from 'retell-sdk';
import { InputError } from './tools/input.js';
import { tools } from './tools/index.js';
import { saveCall } from './tracing/worker.js';

// Phone and web calls carry a call_id and text chats a chat_id. Dashboard tests may
// carry neither, so those get a one-time ID.
function conversationId(body) {
  const id = body?.call?.call_id ?? body?.chat?.chat_id;
  return typeof id === 'string' && id ? id : `no-id-${randomUUID()}`;
}

export function retellRouter({ db, ready, apiKey, canTransfer = false, now = () => new Date(), onCallSaved = () => {} }) {
  const router = express.Router();

  // The signature covers the exact bytes Retell sent, so it is checked before parsing.
  router.use(express.raw({ type: () => true, limit: '10mb' }));
  router.use(async (req, res, next) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const signature = req.get('x-retell-signature') ?? '';
    if (!apiKey || !(await Retell.verify(raw, apiKey, signature))) {
      return res.status(401).json({ status: 'error', message: 'Invalid signature' });
    }
    try {
      req.body = JSON.parse(raw);
    } catch {
      return res.status(400).json({ status: 'error', message: 'Invalid JSON' });
    }
    next();
  });

  router.post('/tools/:name', async (req, res) => {
    const { name } = req.params;
    const tool = tools.get(name);
    if (!tool) return res.status(404).json({ status: 'error', message: 'Unknown tool' });
    const callId = conversationId(req.body);

    const args = req.body?.args ?? {};
    const startedAt = new Date();
    let result;
    let error = null;
    let httpStatus = 200;
    try {
      await ready();
      result = await tool({ db, callId, call: req.body?.call, canTransfer, args, now: now() });
    } catch (err) {
      error = err.message;
      if (err instanceof InputError) {
        // Status 200 so the agent reads the message and asks the caller again.
        result = { status: 'invalid_input', message: err.message };
      } else {
        // Status 500 makes Retell retry once. Details stay in our log.
        console.error(`Tool ${name} failed: ${err.message}`);
        httpStatus = 500;
        result = { status: 'error', message: 'The system is having trouble. Offer to take a message.' };
      }
    }
    res.status(httpStatus).json(result);

    // Logged after replying, so a slow log never keeps a caller waiting.
    db.collection('tool_calls')
      .insertOne({ callId, tool: name, args, result, error, startedAt, endedAt: new Date() })
      .catch((err) => console.error(`Could not log ${name}: ${err.message}`));
  });

  // Retell sends these after a call. We save first and answer quickly. Tracing happens later.
  router.post('/events', async (req, res) => {
    const { event, call } = req.body ?? {};
    if (!['call_ended', 'call_analyzed'].includes(event) || typeof call?.call_id !== 'string' || !call.start_timestamp) {
      return res.sendStatus(204);
    }
    try {
      await ready();
      await saveCall(db, call, { analyzed: event === 'call_analyzed' });
      res.sendStatus(204);
      onCallSaved();
    } catch (err) {
      console.error(`Could not save ${event}: ${err.message}`);
      res.sendStatus(500); // Retell tries again
    }
  });

  return router;
}
