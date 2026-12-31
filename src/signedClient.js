import Retell from 'retell-sdk';

// Sends requests the way Retell does. Used by the tests and the stage 2 check.
export function signedClient(baseUrl, apiKey) {
  return async (tool, args, { callId = 'test-call', key = apiKey } = {}) => {
    const body = JSON.stringify({ name: tool, call: { call_id: callId }, args });
    const headers = { 'content-type': 'application/json' };
    if (key) headers['x-retell-signature'] = await Retell.sign(body, key);
    const res = await fetch(`${baseUrl}/retell/tools/${tool}`, { method: 'POST', headers, body });
    return { httpStatus: res.status, ...(await res.json()) };
  };
}
