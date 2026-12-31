import { createHash } from 'node:crypto';
import { LangfuseClient } from '@langfuse/client';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { createTraceId, propagateAttributes, startObservation } from '@langfuse/tracing';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';

// Sends finished traces to Langfuse, one at a time. Every ID is worked out from the
// call ID, so sending the same call again replaces it instead of adding a copy.
export function createLangfuseSender({ publicKey, secretKey, baseUrl }) {
  const ids = { traceId: '', next: 0 };
  const processor = new LangfuseSpanProcessor({ publicKey, secretKey, baseUrl, mediaUploadEnabled: false });
  const provider = new NodeTracerProvider({
    spanProcessors: [processor],
    idGenerator: {
      generateTraceId: () => ids.traceId,
      generateSpanId: () => createHash('sha256').update(`${ids.traceId}:${ids.next++}`).digest('hex').slice(0, 16),
    },
  });
  provider.register();
  const client = new LangfuseClient({ publicKey, secretKey, baseUrl });

  async function sendOne(trace) {
    ids.traceId = await createTraceId(trace.callId);
    ids.next = 0;

    const shared = { traceName: trace.name, tags: trace.tags, metadata: { call_id: trace.callId } };
    if (trace.version) shared.version = trace.version;
    propagateAttributes(shared, () => {
      const root = startObservation(trace.name, { input: trace.input, output: trace.output, metadata: trace.metadata }, { asType: 'agent', startTime: new Date(trace.start) });
      const parentSpanContext = root.otelSpan.spanContext();
      for (const { type, name, start, end, ...attributes } of trace.observations) {
        const child = startObservation(name, attributes, { asType: type, startTime: new Date(start), parentSpanContext });
        if (type !== 'event') child.end(new Date(Math.max(start, end))); // events end by themselves
      }
      root.end(new Date(trace.end));
    });
    await processor.forceFlush();

    const reply = await client.api.scores.create(trace.scores.map((score) => ({
      ...score,
      id: `${ids.traceId}-${score.name}`,
      traceId: ids.traceId,
      timestamp: new Date(trace.end).toISOString(),
    })));
    if (reply?.rejected) throw new Error(`Langfuse rejected ${reply.rejected} score(s): ${reply.errors.map((e) => e.message).join('; ')}`);
    return ids.traceId;
  }

  let queue = Promise.resolve();
  return {
    send(trace) {
      const result = queue.then(() => sendOne(trace));
      queue = result.catch(() => {});
      return result;
    },
    async close() {
      await queue;
      await provider.shutdown().catch(() => {});
      await client.shutdown?.();
    },
  };
}
