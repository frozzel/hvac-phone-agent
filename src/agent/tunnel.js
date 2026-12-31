import { signedClient } from '../signedClient.js';

// Makes sure Retell will be able to reach the tools before anything else happens.
export async function checkTunnel(publicUrl, apiKey) {
  let answer;
  try {
    answer = await signedClient(publicUrl, apiKey)('check_service_area', { zip: '30188' }, { callId: 'setup-check' });
  } catch {
    throw new Error(`Nothing useful answered at ${publicUrl}. Is "npm start" running, and is ngrok running?`);
  }
  if (answer.httpStatus === 401) throw new Error('The server refused the signature. Restart "npm start" so it reads RETELL_API_KEY from .env.');
  if (answer.in_service_area !== true) throw new Error(`The tools answered with an error (HTTP ${answer.httpStatus}). Look at the "npm start" window.`);
}
