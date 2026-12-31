import { buildTrace } from './buildTrace.js';

const MAX_TRIES = 8;
const STUCK_MS = 2 * 60 * 1000;      // a send that was cut off, for example by a restart
const NO_ANALYSIS_MS = 5 * 60 * 1000; // Retell never sent call_analyzed

// Saves what Retell sends after a call. Safe to repeat.
export async function saveCall(db, call, { analyzed, now = new Date() }) {
  const { access_token: _secret, ...rest } = call;
  const calls = db.collection('calls');
  // A late call_ended must not replace the fuller call_analyzed.
  const filter = analyzed ? { callId: call.call_id } : { callId: call.call_id, analyzed: { $ne: true } };
  const update = {
    $set: { call: rest, analyzed, agentVersion: call.agent_version ?? null },
    $setOnInsert: { traceStatus: 'waiting', tries: 0, nextTryAt: new Date(+now + NO_ANALYSIS_MS) },
  };
  try {
    await calls.updateOne(filter, update, { upsert: true });
  } catch (err) {
    if (err.code !== 11000) throw err; // already saved by the other event
    if (analyzed) await calls.updateOne(filter, { $set: update.$set });
  }
  if (analyzed) {
    await calls.updateOne({ callId: call.call_id, traceStatus: 'waiting' }, { $set: { traceStatus: 'pending', nextTryAt: now } });
  }
}

// Sends every call that is ready. Returns the traces that were sent.
export async function sendPending({ db, sender, now = () => new Date(), log = console }) {
  const calls = db.collection('calls');
  const sent = [];
  for (;;) {
    const time = now();
    const doc = await calls.findOneAndUpdate(
      { traceStatus: { $in: ['waiting', 'pending', 'sending'] }, nextTryAt: { $lte: time } },
      { $set: { traceStatus: 'sending', nextTryAt: new Date(+time + STUCK_MS) }, $inc: { tries: 1 } },
      { returnDocument: 'after' },
    );
    if (!doc) return sent;
    try {
      const toolLog = await db.collection('tool_calls').find({ callId: doc.callId }).toArray();
      const trace = buildTrace(doc.call, toolLog);
      const traceId = await sender.send(trace);
      await calls.updateOne({ _id: doc._id }, { $set: { traceStatus: 'sent', traceId, sentAt: now() }, $unset: { traceError: '' } });
      sent.push(trace);
    } catch (err) {
      const giveUp = doc.tries >= MAX_TRIES;
      const waitMs = Math.min(60 * 60 * 1000, 15_000 * 2 ** (doc.tries - 1));
      await calls.updateOne({ _id: doc._id }, { $set: { traceStatus: giveUp ? 'failed' : 'pending', nextTryAt: new Date(+now() + waitMs), traceError: String(err.message).slice(0, 500) } });
      log.error(`Could not trace call ${doc.callId} (try ${doc.tries}): ${err.message}`);
    }
  }
}

// Checks for finished calls every few seconds, and right away when told to.
export function startWorker({ db, ready, sender, everyMs = 10_000 }) {
  let running = null;
  let again = false;
  async function loop() {
    do {
      again = false;
      try {
        await ready();
        await sendPending({ db, sender });
      } catch (err) {
        console.error(`Trace worker: ${err.message}`);
      }
    } while (again);
  }
  function wake() {
    if (running) again = true;
    else running = loop().finally(() => { running = null; });
  }
  const timer = setInterval(wake, everyMs);
  wake();
  return {
    wake,
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
