export function loadConfig(env = process.env) {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is missing. Copy .env.example to .env and fill it in.');
  }
  return {
    mongoUri: env.MONGODB_URI,
    dbName: env.MONGODB_DB || 'hvac_demo',
    retellApiKey: env.RETELL_API_KEY || '',
    port: Number(env.PORT) || 3000,
  };
}
