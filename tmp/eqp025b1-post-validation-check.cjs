const fs = require('fs');
const { request } = require('playwright');

function parseEnv(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const env = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim().replace(/^"|"$/g, '');
  }
  return env;
}

(async () => {
  const creds = JSON.parse(fs.readFileSync('C:/Users/User/AppData/Local/SandutaPgTest/manual-credentials/eqp025b1-manual.json', 'utf8'));
  const env = parseEnv('C:/Users/User/AppData/Local/SandutaPgTest/secrets/sanduta_test.env');
  const dbUrl = new URL(env.TEST_DATABASE_URL);
  if (dbUrl.hostname !== '127.0.0.1' || String(dbUrl.port) !== '5434' || dbUrl.pathname.replace(/^\//, '') !== 'sanduta_test') {
    throw new Error('Unsafe DB URL');
  }

  const baseURL = 'http://localhost:3000';
  const api = await request.newContext({ baseURL });

  const csrfResp = await api.get('/api/auth/csrf');
  const csrfJson = await csrfResp.json();
  const csrfToken = csrfJson?.csrfToken;
  if (!csrfToken) throw new Error('Missing csrfToken');

  const form = new URLSearchParams();
  form.set('csrfToken', csrfToken);
  form.set('email', String(creds.email || ''));
  form.set('password', String(creds.password || ''));
  form.set('json', 'true');
  form.set('redirect', 'false');
  form.set('callbackUrl', `${baseURL}/admin/machines`);

  await api.post('/api/auth/callback/credentials', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    data: form.toString(),
  });

  const sessionResp = await api.get('/api/auth/session');
  const session = await sessionResp.json().catch(() => null);

  const typesResp = await api.get('/api/admin/equipment-types');
  const types = await typesResp.json().catch(() => []);
  const family = Array.isArray(types) ? types.find((x) => x && x.kind === 'FAMILY' && x.isActive !== false) : null;
  const group = Array.isArray(types) ? types.find((x) => x && x.kind === 'GROUP' && x.isActive !== false) : null;

  const missingIdResp = await api.post('/api/admin/machines', {
    data: {
      name: `POST-VALID-MISSING-${Date.now()}`,
      type: 'Digital Printer',
      equipmentType: 'DIGITAL_COLOR',
      status: 'AVAILABLE',
      active: true,
    },
  });

  const groupIdResp = await api.post('/api/admin/machines', {
    data: {
      name: `POST-VALID-GROUP-${Date.now()}`,
      type: 'Digital Printer',
      equipmentType: 'DIGITAL_COLOR',
      status: 'AVAILABLE',
      active: true,
      equipmentTypeCatalogItemId: group?.id ?? family?.id ?? 'missing',
    },
  });

  const missingIdBody = await missingIdResp.json().catch(() => null);
  const groupIdBody = await groupIdResp.json().catch(() => null);

  console.log(`AUTH_ROLE=${session?.user?.role ?? 'none'}`);
  console.log(`MISSING_ID_STATUS=${missingIdResp.status()}`);
  console.log(`MISSING_ID_ERROR=${missingIdBody?.error ?? 'none'}`);
  console.log(`GROUP_OR_FAMILY_STATUS=${groupIdResp.status()}`);
  console.log(`GROUP_OR_FAMILY_ERROR=${groupIdBody?.error ?? 'none'}`);

  await api.dispose();
})();
