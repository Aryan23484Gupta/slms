import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Load server/.env when present (Node >= 20.12 has a built-in loader, so no dotenv dependency).
try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  /* no .env file - rely on real environment variables */
}

const env = process.env;
const bool = (value, fallback = false) =>
  value === undefined || value === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
const int = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
};
const list = (value, fallback = []) =>
  value ? String(value).split(',').map((s) => s.trim()).filter(Boolean) : fallback;

const nodeEnv = env.NODE_ENV || 'development';
const clientUrl = (env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');

export const config = {
  root,
  nodeEnv,
  isProd: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: int(env.PORT, 5000),
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/slms',
  mongoMaxPoolSize: int(env.MONGODB_MAX_POOL_SIZE, 20),
  jwtSecret: env.JWT_SECRET,
  jwtExpiresIn: env.JWT_EXPIRES_IN || '7d',
  qrSecret: env.QR_SECRET || env.JWT_SECRET,
  bcryptRounds: nodeEnv === 'test' ? 4 : int(env.BCRYPT_ROUNDS, 11),
  clientUrl,
  // Base URL printed in ID card QR codes (the web app's /verify/:token page). Defaults to CLIENT_URL.
  verifyBaseUrl: (env.VERIFY_BASE_URL || clientUrl).replace(/\/$/, ''),
  corsOrigins: list(env.CORS_ORIGINS, [clientUrl]),
  // Behind one reverse proxy (Render, Railway, Heroku...) the client IP is in X-Forwarded-For. Without this,
  // every user shares the proxy's IP and one person's failed logins lock everybody out. Render sets RENDER=true.
  trustProxy: env.TRUST_PROXY ? (/^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : bool(env.TRUST_PROXY)) : env.RENDER ? 1 : false,
  timezone: env.APP_TIMEZONE || 'Asia/Kolkata',
  uploadDir: path.resolve(root, env.UPLOAD_DIR || 'uploads'),
  // Payment screenshots: never served statically, only through authorised endpoints.
  privateUploadDir: path.resolve(root, env.PRIVATE_UPLOAD_DIR || 'private-uploads'),
  maxUploadMb: int(env.MAX_UPLOAD_MB, 2),
  // Profile photos and library logos. "supabase" when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set,
  // otherwise "local" (files under UPLOAD_DIR, fine for development and tests but wiped on every Render deploy).
  storage: {
    driver: (env.STORAGE_DRIVER || (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? 'supabase' : 'local')).toLowerCase(),
    supabaseUrl: (env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    // Server-only secret. Never put it in client/ or mobile/ env files.
    supabaseServiceRoleKey: (env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    bucket: (env.SUPABASE_BUCKET_NAME || 'slms-media').trim(),
  },
  serveClient: bool(env.SERVE_CLIENT, false),
  clientDist: path.resolve(root, env.CLIENT_DIST || '../client/dist'),
  rateLimit: {
    disabled: bool(env.RATE_LIMIT_DISABLED, nodeEnv === 'test'),
    loginMax: int(env.RATE_LIMIT_LOGIN_MAX, 10),
    // Failed logins per account (any IP) in 15 minutes: stops password guessing spread over many IPs.
    accountLoginMax: int(env.RATE_LIMIT_ACCOUNT_LOGIN_MAX, 10),
    authMax: int(env.RATE_LIMIT_AUTH_MAX, 30),
    apiMax: int(env.RATE_LIMIT_API_MAX, 600),
    verifyMax: int(env.RATE_LIMIT_VERIFY_MAX, 30),
    uploadMax: int(env.RATE_LIMIT_UPLOAD_MAX, 30),
  },
  scheduler: {
    enabled: bool(env.ENABLE_SCHEDULER, nodeEnv !== 'test'),
    intervalMinutes: Math.max(1, int(env.SCHEDULER_INTERVAL_MINUTES, 15)),
  },
  scanCooldownSeconds: int(env.SCAN_COOLDOWN_SECONDS, 60),
  // Automatic check-out when a student's shift (or plan hours) is over. Runs on its own short timer.
  autoCheckout: {
    enabled: bool(env.AUTO_CHECKOUT_ENABLED, true),
    intervalSeconds: Math.max(15, int(env.AUTO_CHECKOUT_INTERVAL_SECONDS, 60)),
  },
  // Recent activity (audit log) records are deleted this many days after they were created.
  recentActivityTtlDays: Math.max(1, int(env.RECENT_ACTIVITY_TTL_DAYS, 7)),
  // Fingerprint devices: punches older than this are not turned into attendance (stored as 'stale').
  biometric: {
    maxPunchAgeHours: Math.max(1, int(env.BIOMETRIC_MAX_PUNCH_AGE_HOURS, 72)),
    // Optional: only accept ADMS pushes from these IPs (comma-separated). Empty = any IP.
    admsAllowedIps: (env.ADMS_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean),
  },
  email: {
    // smtp (default when SMTP_HOST is set) | json (logs rendered messages) | memory (tests)
    transport: env.EMAIL_TRANSPORT || (env.SMTP_HOST ? 'smtp' : 'none'),
    host: env.SMTP_HOST,
    port: int(env.SMTP_PORT, 587),
    secure: bool(env.SMTP_SECURE, false),
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.MAIL_FROM || 'Smart Library <no-reply@smartlibrary.local>',
  },
  sms: {
    provider: (env.SMS_PROVIDER || 'none').toLowerCase(), // none | twilio | webhook
    twilioSid: env.TWILIO_ACCOUNT_SID,
    twilioToken: env.TWILIO_AUTH_TOKEN,
    twilioFrom: env.TWILIO_FROM_NUMBER,
    webhookUrl: env.SMS_WEBHOOK_URL,
    webhookToken: env.SMS_WEBHOOK_TOKEN,
  },
  push: {
    // none | expo (Expo push service for the mobile app). Never on in tests unless a test turns it on.
    provider: nodeEnv === 'test' ? 'none' : (env.PUSH_PROVIDER || 'none').toLowerCase(),
    expoAccessToken: env.EXPO_ACCESS_TOKEN || '',
  },
  razorpay: {
    keyId: env.RAZORPAY_KEY_ID,
    keySecret: env.RAZORPAY_KEY_SECRET,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
  },
  admin: {
    name: env.ADMIN_NAME || 'Platform Admin',
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD,
    mobile: env.ADMIN_MOBILE || '9000000000',
  },
  supportEmail: env.SUPPORT_EMAIL || 'support@smartlibrary.local',
};

/** "anon" for Supabase public keys (legacy anon JWT or sb_publishable_...), "service" for secret keys, else null. */
function keyRole(key) {
  if (key.startsWith('sb_publishable_')) return 'anon';
  if (key.startsWith('sb_secret_')) return 'service';
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString('utf8'));
    return payload.role === 'anon' ? 'anon' : payload.role === 'service_role' ? 'service' : null;
  } catch {
    return null;
  }
}

export function assertConfig() {
  const problems = [];
  if (!config.jwtSecret) problems.push('JWT_SECRET is required (copy server/.env.example to server/.env).');
  if (config.isProd) {
    const placeholder = (value) => /^replace-with|^change-?me/i.test(String(value || ''));
    if (config.jwtSecret && config.jwtSecret.length < 32) problems.push('JWT_SECRET must be at least 32 characters in production.');
    if (placeholder(config.jwtSecret)) problems.push('JWT_SECRET still has the example value - generate a random secret.');
    if (!process.env.QR_SECRET) problems.push('QR_SECRET must be set in production.');
    else if (placeholder(process.env.QR_SECRET)) problems.push('QR_SECRET still has the example value - generate a random secret.');
    else if (process.env.QR_SECRET === config.jwtSecret) problems.push('QR_SECRET must be different from JWT_SECRET.');
    if (!process.env.MONGODB_URI) problems.push('MONGODB_URI must be set in production.');
  }
  const st = config.storage;
  if (!['local', 'supabase'].includes(st.driver)) problems.push('STORAGE_DRIVER must be "local" or "supabase".');
  if (st.driver === 'supabase') {
    if (!/^https:\/\/[^/]+$/i.test(st.supabaseUrl)) problems.push('SUPABASE_URL must look like https://<project-ref>.supabase.co');
    if (!st.supabaseServiceRoleKey) problems.push('SUPABASE_SERVICE_ROLE_KEY is required when STORAGE_DRIVER=supabase.');
    else if (keyRole(st.supabaseServiceRoleKey) === 'anon') problems.push('SUPABASE_SERVICE_ROLE_KEY is the public anon/publishable key. Use the service_role (secret) key.');
    if (!/^[a-z0-9][a-z0-9._-]{1,62}$/i.test(st.bucket)) problems.push('SUPABASE_BUCKET_NAME is not a valid bucket name.');
  } else if (config.isProd) {
    console.warn('[storage] Supabase Storage is not configured: profile photos and logos are saved on local disk and are lost when the server restarts. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  if (problems.length) {
    throw new Error(`Invalid configuration:\n - ${problems.join('\n - ')}`);
  }
}
