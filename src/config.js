const LANGFUSE = ['LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_BASE_URL'];

// Where Josie transfers callers. Returns +1XXXXXXXXXX, or '' when it is not set.
export function transferPhone(env = process.env) {
  if (!env.TRANSFER_PHONE) return '';
  const digits = env.TRANSFER_PHONE.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (!/^[2-9]\d{9}$/.test(digits)) throw new Error('TRANSFER_PHONE in .env must be a 10-digit US number.');
  return `+1${digits}`;
}

export function loadConfig(env = process.env) {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is missing. Copy .env.example to .env and fill it in.');
  }
  const missing = LANGFUSE.filter((name) => !env[name]);
  if (missing.length && missing.length < LANGFUSE.length) {
    throw new Error(`Langfuse is only partly set up. Missing from .env: ${missing.join(', ')}`);
  }
  return {
    mongoUri: env.MONGODB_URI,
    dbName: env.MONGODB_DB || 'hvac_demo',
    retellApiKey: env.RETELL_API_KEY || '',
    canTransfer: Boolean(transferPhone(env)),
    // null when Langfuse is not set up. Calls still work, they are just not traced.
    langfuse: missing.length ? null : { publicKey: env.LANGFUSE_PUBLIC_KEY, secretKey: env.LANGFUSE_SECRET_KEY, baseUrl: env.LANGFUSE_BASE_URL },
    port: Number(env.PORT) || 3000,
  };
}
