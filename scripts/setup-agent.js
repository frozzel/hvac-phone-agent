// Creates or updates Josie in your Retell account.
import { readFile, writeFile } from 'node:fs/promises';
import Retell from 'retell-sdk';
import { transferPhone } from '../src/config.js';
import { DEFAULT_MODEL } from '../src/agent/flow.js';
import { setupAgent } from '../src/agent/setup.js';
import { checkTunnel } from '../src/agent/tunnel.js';

const savedFile = new URL('../.retell.json', import.meta.url);

async function readSaved() {
  try {
    return JSON.parse(await readFile(savedFile, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

try {
  const { RETELL_API_KEY: apiKey, RETELL_VOICE_ID: voiceId, PUBLIC_URL } = process.env;
  const transferTo = transferPhone();
  const model = process.env.RETELL_MODEL || DEFAULT_MODEL;
  if (!apiKey) throw new Error('RETELL_API_KEY is missing from .env.');
  if (!PUBLIC_URL?.startsWith('https://')) throw new Error('Set PUBLIC_URL in .env to your ngrok address. It starts with https://');
  const publicUrl = new URL(PUBLIC_URL).origin;

  await checkTunnel(publicUrl, apiKey);
  console.log(`Tools reachable at ${publicUrl}`);

  const result = await setupAgent({ retell: new Retell({ apiKey }), publicUrl, voiceId, model, transferTo, saved: await readSaved() });
  await writeFile(savedFile, `${JSON.stringify({ flowId: result.flowId, agentId: result.agentId }, null, 2)}\n`);
  console.log(`${result.created ? 'Created' : 'Updated'} "${result.agentName}" (voice: ${result.voiceId}, model: ${model})`);
  console.log(transferTo ? `Transfers go to the number ending in ${transferTo.slice(-4)}` : 'TRANSFER_PHONE is not set, so callers who want a person leave a message.');
  console.log('Test her at https://dashboard.retellai.com under Agents.');
} catch (err) {
  console.error(`Setup stopped: ${err.message}`);
  if (err.status === 401) console.error('Retell did not accept RETELL_API_KEY.');
  if (err.status === 404) console.error('The saved agent no longer exists in Retell. Delete .retell.json and run this again.');
  process.exitCode = 1;
}
