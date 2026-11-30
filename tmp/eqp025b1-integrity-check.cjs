const fs = require('fs');
const { Client } = require('pg');

function parseEnvFile(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim().replace(/^"|"$/g, '');
    out[key] = value;
  }
  return out;
}

(async () => {
  const env = parseEnvFile('C:/Users/User/AppData/Local/SandutaPgTest/secrets/sanduta_test.env');
  const dbUrl = env.TEST_DATABASE_URL;
  const u = new URL(dbUrl);

  if (u.hostname !== '127.0.0.1' || String(u.port) !== '5434' || u.pathname.replace(/^\//, '') !== 'sanduta_test') {
    throw new Error('Unsafe DB target');
  }

  const client = new Client({ connectionString: dbUrl });
  await client.connect();

  const ident = await client.query('select current_database() as db, inet_server_addr()::text as host, inet_server_port() as port');
  const ids = ['cmun8g92z0000ikdifo301eru', 'cmwxqfxj20007jgdi7xww6ay6'];

  const byId = await client.query(
    'select id, name, "equipmentTypeCatalogItemId", "updatedAt" from machines where id = any($1::text[]) order by id asc',
    [ids]
  );

  const eqp = await client.query(
    "select id, name, \"equipmentTypeCatalogItemId\", \"updatedAt\" from machines where name like 'EQP-MANUAL-%' order by name asc"
  );

  const unclassified = await client.query(
    "select id, name, \"equipmentTypeCatalogItemId\" from machines where name like 'EQP-MANUAL-UNCLASSIFIED%' order by \"updatedAt\" desc nulls last limit 1"
  );

  await client.end();

  const ir = ident.rows[0] || {};
  console.log(`DB_GUARD=PASS host=${u.hostname} port=${u.port} db=${u.pathname.replace(/^\//, '')}`);
  console.log(`DB_IDENTITY=db:${ir.db}|host:${ir.host}|port:${ir.port}`);

  console.log('AFFECTED_ROWS_START');
  for (const r of byId.rows) {
    console.log(`id=${r.id};name=${r.name};catalog=${r.equipmentTypeCatalogItemId === null ? 'null' : r.equipmentTypeCatalogItemId};updatedAt=${r.updatedAt}`);
  }
  if (byId.rows.length === 0) {
    console.log('none');
  }
  console.log('AFFECTED_ROWS_END');

  console.log('EQP_ROWS_START');
  for (const r of eqp.rows) {
    console.log(`id=${r.id};name=${r.name};catalog=${r.equipmentTypeCatalogItemId === null ? 'null' : r.equipmentTypeCatalogItemId};updatedAt=${r.updatedAt}`);
  }
  console.log('EQP_ROWS_END');

  const urow = unclassified.rows[0] || null;
  if (urow) {
    console.log(`UNCLASSIFIED_ROW=id=${urow.id};name=${urow.name};catalog=${urow.equipmentTypeCatalogItemId === null ? 'null' : urow.equipmentTypeCatalogItemId}`);
  } else {
    console.log('UNCLASSIFIED_ROW=missing');
  }
})();
