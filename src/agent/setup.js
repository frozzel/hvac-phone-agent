import { company } from '../company.js';
import { buildFlow } from './flow.js';

const agentName = `${company.agentName} - ${company.name}`;

const settings = {
  agent_name: agentName,
  language: 'en-US',
  timezone: company.timeZone,
  max_call_duration_ms: 8 * 60 * 1000,
  end_call_after_silence_ms: 30 * 1000,
  data_storage_retention_days: 30,
  boosted_keywords: ['Bramblewick', company.agentName, 'furnace', 'heat pump', 'thermostat', 'tune-up', 'Woodstock', 'Canton', 'Kennesaw', 'Acworth'],
};

// Retell's own voices cost the least, so the default is one of those.
async function pickVoice(retell) {
  const voices = await retell.voice.list();
  const women = voices.filter((v) => v.gender === 'female' && v.provider === 'platform');
  const voice = women.find((v) => /american/i.test(v.accent ?? '')) ?? women[0];
  if (!voice) throw new Error('No default voice found. Pick one in the Retell dashboard and set RETELL_VOICE_ID in .env.');
  return voice.voice_id;
}

// Creates the agent the first time and updates the same one after that.
export async function setupAgent({ retell, publicUrl, voiceId, model, transferTo, saved }) {
  const flow = buildFlow({ publicUrl, model, transferTo });
  const webhook = { webhook_url: `${publicUrl}/retell/events`, webhook_events: ['call_ended', 'call_analyzed'] };

  if (saved) {
    await retell.conversationFlow.update(saved.flowId, flow);
    // The voice is left alone unless .env names one, so a choice made in the dashboard stays.
    const agent = await retell.agent.update(saved.agentId, { ...settings, ...webhook, ...(voiceId && { voice_id: voiceId }) });
    return { created: false, flowId: saved.flowId, agentId: saved.agentId, voiceId: agent.voice_id, agentName };
  }

  const voice_id = voiceId || (await pickVoice(retell));
  const { conversation_flow_id: flowId } = await retell.conversationFlow.create(flow);
  try {
    const agent = await retell.agent.create({
      ...settings,
      ...webhook,
      voice_id,
      response_engine: { type: 'conversation-flow', conversation_flow_id: flowId },
    });
    return { created: true, flowId, agentId: agent.agent_id, voiceId: agent.voice_id, agentName };
  } catch (err) {
    await retell.conversationFlow.delete(flowId).catch(() => {}); // do not leave half a setup behind
    throw err;
  }
}
