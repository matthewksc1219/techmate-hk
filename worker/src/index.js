// TechMate HK Cloudflare Worker API（第 0–1 期：地基＋真同步）
// 狀態：程式準備好，未部署、未接帳戶。部署前要 Matthew 授權建立 Worker/D1 並設定 Access。
// 安全原則：身份只信 Cloudflare Access（JWT 驗證優先，標頭後備）；唔信前端傳入 user_id；
// 敏感欄位（password/secret/token/api_key/credential）拒絕同步；衝突保留兩份，永不靜默覆蓋。

export const VERSION = '2026-12-23.phase1';

// 同步單位 = 前端 localStorage 資料組（同匯出中心分組一致）。
// 唔同步：相片（第 5 期 R2）、BYOK、同步狀態本身、裝置專屬顯示設定。
export const SYNC_ENTITIES = new Set([
  'tm', 'tm_assets', 'tm_ipnet', 'tm_rack', 'tm_mdm', 'tm_monitor', 'tm_backup',
  'tm_cmdb_nodes', 'tm_cmdb_deps', 'tm_cmdb_sel', 'tm_oncall', 'tm_saas', 'tm_dex', 'tm_cloudcost',
  'tm_records', 'tm_reminders', 'tm_team', 'tm_opsreg', 'tm_cases_custom', 'tm_major',
  'tm_workflows', 'tm_audit', 'tm_sla', 'tm_inbox', 'tm_trash', 'tm_loans', 'tm_disc',
  'tm_quote', 'tm_contracts', 'tm_suppliers', 'tm_budget', 'tm_idle_seats', 'tm_idle_res', 'tm_idle_th',
  'tm_patches', 'tm_sec_baseline', 'tm_learn', 'tm_cpd', 'tm_exams', 'tm_watch', 'tm_ssvc',
  'tm_ioc_records', 'tm_mcp', 'tm_bkmap', 'tm_accounts', 'tm_funding', 'tm_dtspp', 'tm_ci',
  'tm_cpd_acts', 'tm_cpd_rules', 'tm_examwatch', 'tm_certs', 'tm_examplan', 'tm_opps',
  'tm_radar_kw', 'tm_qual', 'tm_qual_target', 'tm_qual_docs', 'tm_opendata', 'tm_privacy',
  'tm_corpid', 'tm_kev_match', 'tm_prefs', 'tm_home', 'tm_tts', 'tm_outbox', 'tm_offpack',
  'tm_byo', 'tm_ai_answers', 'tm_ai_templates'
]);

const BAD_KEY = /password|passwd|secret|token|api[_-]?key|credential|private[_-]?key/i;
const MAX_OPS = 200;
const MAX_PAYLOAD_BYTES = 512 * 1024;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export function badKeys(o) {
  if (!o || typeof o !== 'object') return false;
  return Object.entries(o).some(([k, v]) => BAD_KEY.test(k) || badKeys(v));
}

function allowedOrigins(env) {
  const raw = (env && env.ALLOWED_ORIGINS) || 'https://matthewksc1219.github.io';
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

export function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const ok = allowedOrigins(env).includes(origin);
  const h = { 'Vary': 'Origin' };
  if (ok) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Credentials'] = 'true';
    h['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type, Cf-Access-Jwt-Assertion';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

function json(request, env, obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(request, env) }
  });
}

// --- Cloudflare Access JWT 驗證（RS256 + JWKS）---
// 需要 env.ACCESS_TEAM_DOMAIN（例 yourteam.cloudflareaccess.com）同 env.ACCESS_AUD。
// 未設定時後備用 Access 注入嘅電郵標頭——只喺 Worker 真係放喺 Access 後面先可信，部署時必須開 Access。
let _jwksCache = { at: 0, keys: null };
function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
export async function verifyAccessJwt(token, env, fetchFn = fetch) {
  const domain = env && env.ACCESS_TEAM_DOMAIN, aud = env && env.ACCESS_AUD;
  if (!domain || !aud || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch (e) { return null; }
  if (header.alg !== 'RS256') return null;
  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) return null;
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return null;
  if (payload.iss && !String(payload.iss).includes(domain)) return null;
  if (!_jwksCache.keys || Date.now() - _jwksCache.at > 3600e3) {
    const r = await fetchFn(`https://${domain}/cdn-cgi/access/certs`);
    if (!r.ok) return null;
    const j = await r.json();
    _jwksCache = { at: Date.now(), keys: j.keys || [] };
  }
  const jwk = _jwksCache.keys.find(k => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key,
    b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return null;
  return (payload.email || '').trim().toLowerCase() || null;
}

export async function identity(request, env) {
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion') || '';
  if (env && env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    // 設定咗 JWT 驗證就只信驗證結果，唔退回標頭（防偽造標頭直連 workers.dev）
    return await verifyAccessJwt(jwt, env);
  }
  const email = (request.headers.get('Cf-Access-Authenticated-User-Email') || '').trim().toLowerCase();
  return email || null;
}

// --- 簡單限流（per-isolate 記憶體，best-effort，唔係精確配額）---
const _hits = new Map();
export function rateLimited(user, now = Date.now(), limit = 120) {
  const win = Math.floor(now / 60000);
  const k = user + ':' + win;
  const n = (_hits.get(k) || 0) + 1;
  _hits.set(k, n);
  if (_hits.size > 5000) { for (const key of _hits.keys()) { if (!key.endsWith(':' + win)) _hits.delete(key); } }
  return n > limit;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS sync_items(user_id TEXT,entity TEXT,entity_id TEXT,version INTEGER,seq INTEGER,updated_at TEXT,deleted_at TEXT,payload_json TEXT,PRIMARY KEY(user_id,entity,entity_id))`,
  `CREATE TABLE IF NOT EXISTS sync_ops(op_id TEXT PRIMARY KEY,user_id TEXT,entity TEXT,entity_id TEXT,op TEXT,payload_json TEXT,base_version INTEGER,applied_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS sync_conflicts(id TEXT PRIMARY KEY,user_id TEXT,entity TEXT,entity_id TEXT,server_version INTEGER,server_payload_json TEXT,client_payload_json TEXT,created_at TEXT,resolved_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS sync_seq(id INTEGER PRIMARY KEY CHECK(id=1),seq INTEGER)`,
  `INSERT OR IGNORE INTO sync_seq(id,seq) VALUES(1,0)`,
  `CREATE TABLE IF NOT EXISTS devices(id TEXT,user_id TEXT,name TEXT,last_seen_at TEXT,revoked_at TEXT,created_at TEXT,PRIMARY KEY(user_id,id))`,
  `CREATE TABLE IF NOT EXISTS audit_log(id TEXT PRIMARY KEY,user_id TEXT,action TEXT,entity TEXT,entity_id TEXT,created_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_sync_items_seq ON sync_items(user_id,seq)`
];
async function ensure(db) { await db.batch(SCHEMA.map(s => db.prepare(s))); }
async function audit(db, user, action, entity, entityId) {
  try {
    await db.prepare(`INSERT INTO audit_log(id,user_id,action,entity,entity_id,created_at) VALUES(?,?,?,?,?,?)`)
      .bind('au-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        user, action, entity || '', entityId || '', new Date().toISOString()).run();
  } catch (e) { /* 審計失敗唔阻同步 */ }
}

async function handleSyncGet(request, env, user) {
  const db = env.DB;
  const url = new URL(request.url);
  const since = Math.max(0, parseInt(url.searchParams.get('since') || '0', 10) || 0);
  const { results } = await db.prepare(
    `SELECT entity,entity_id,version,seq,updated_at,deleted_at,payload_json FROM sync_items WHERE user_id=? AND seq>? ORDER BY seq LIMIT 500`
  ).bind(user, since).all();
  const conf = await db.prepare(
    `SELECT id,entity,entity_id,server_version,server_payload_json,client_payload_json,created_at FROM sync_conflicts WHERE user_id=? AND resolved_at IS NULL ORDER BY created_at`
  ).bind(user).all();
  const seqRow = await db.prepare(`SELECT seq FROM sync_seq WHERE id=1`).first();
  return json(request, env, {
    data: {
      items: results.map(r => ({
        entity: r.entity, id: r.entity_id, version: r.version, seq: r.seq,
        updated_at: r.updated_at, deleted_at: r.deleted_at,
        payload: JSON.parse(r.payload_json || 'null')
      })),
      conflicts: conf.results.map(c => ({
        id: c.id, entity: c.entity, entity_id: c.entity_id, server_version: c.server_version,
        server_payload: JSON.parse(c.server_payload_json || 'null'),
        client_payload: JSON.parse(c.client_payload_json || 'null'),
        created_at: c.created_at
      })),
      server_seq: seqRow ? seqRow.seq : 0
    },
    source_status: 'live', generated_at: new Date().toISOString()
  });
}

async function handleSyncPost(request, env, user) {
  const db = env.DB;
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json(request, env, { error: '請求太大（上限 2MB），分批同步' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch (e) { return json(request, env, { error: 'JSON 無效' }, 400); }

  // 裝置登記／撤銷檢查
  const deviceId = String(body.device_id || '').slice(0, 64);
  if (deviceId) {
    const dev = await db.prepare(`SELECT revoked_at FROM devices WHERE user_id=? AND id=?`).bind(user, deviceId).first();
    if (dev && dev.revoked_at) return json(request, env, { error: '呢部裝置已被撤銷，唔可以再同步' }, 403);
    const now = new Date().toISOString();
    await db.prepare(
      `INSERT INTO devices(id,user_id,name,last_seen_at,created_at) VALUES(?,?,?,?,?)
       ON CONFLICT(user_id,id) DO UPDATE SET name=excluded.name,last_seen_at=excluded.last_seen_at`
    ).bind(deviceId, user, String(body.device_name || '').slice(0, 60), now, now).run();
  }

  const ops = Array.isArray(body.ops) ? body.ops.slice(0, MAX_OPS) : [];
  const out = [];
  for (const op of ops) {
    const entity = String(op.entity || ''), entityId = String(op.entity_id || '__group__');
    if (!op.op_id || !SYNC_ENTITIES.has(entity)) { out.push({ op_id: op.op_id || null, entity, status: 'invalid' }); continue; }
    const payloadJson = JSON.stringify(op.payload ?? null);
    if (payloadJson.length > MAX_PAYLOAD_BYTES) { out.push({ op_id: op.op_id, entity, status: 'too_large' }); continue; }
    if (badKeys(op.payload)) { out.push({ op_id: op.op_id, entity, status: 'rejected_sensitive' }); continue; }
    const seen = await db.prepare(`SELECT op_id FROM sync_ops WHERE op_id=?`).bind(String(op.op_id)).first();
    if (seen) { out.push({ op_id: op.op_id, entity, status: 'duplicate' }); continue; }
    const cur = await db.prepare(
      `SELECT version,payload_json,deleted_at FROM sync_items WHERE user_id=? AND entity=? AND entity_id=?`
    ).bind(user, entity, entityId).first();
    const base = Number(op.base_version || 0);
    const now = new Date().toISOString();
    if (cur && cur.version !== base && cur.payload_json !== payloadJson && !op.force) {
      const cid = 'cf-' + String(op.op_id);
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO sync_conflicts(id,user_id,entity,entity_id,server_version,server_payload_json,client_payload_json,created_at) VALUES(?,?,?,?,?,?,?,?)`)
          .bind(cid, user, entity, entityId, cur.version, cur.payload_json, payloadJson, now),
        db.prepare(`INSERT OR IGNORE INTO sync_ops(op_id,user_id,entity,entity_id,op,payload_json,base_version,applied_at) VALUES(?,?,?,?,?,?,?,?)`)
          .bind(String(op.op_id), user, entity, entityId, 'conflict', payloadJson, base, now)
      ]);
      await audit(db, user, 'sync_conflict', entity, entityId);
      out.push({ op_id: op.op_id, entity, status: 'conflict', server_version: cur.version, server_payload: JSON.parse(cur.payload_json || 'null') });
      continue;
    }
    const version = (cur ? cur.version : 0) + 1;
    await db.prepare(`UPDATE sync_seq SET seq=seq+1 WHERE id=1`).run();
    const seqRow = await db.prepare(`SELECT seq FROM sync_seq WHERE id=1`).first();
    const seq = seqRow ? seqRow.seq : version;
    await db.batch([
      db.prepare(
        `INSERT INTO sync_items(user_id,entity,entity_id,version,seq,updated_at,deleted_at,payload_json) VALUES(?,?,?,?,?,?,?,?)
         ON CONFLICT(user_id,entity,entity_id) DO UPDATE SET version=excluded.version,seq=excluded.seq,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at,payload_json=excluded.payload_json`
      ).bind(user, entity, entityId, version, seq, now, op.op === 'delete' ? now : null, payloadJson),
      db.prepare(`INSERT OR IGNORE INTO sync_ops(op_id,user_id,entity,entity_id,op,payload_json,base_version,applied_at) VALUES(?,?,?,?,?,?,?,?)`)
        .bind(String(op.op_id), user, entity, entityId, op.op || 'upsert', payloadJson, base, now),
      db.prepare(`UPDATE sync_conflicts SET resolved_at=? WHERE user_id=? AND entity=? AND entity_id=? AND resolved_at IS NULL`)
        .bind(now, user, entity, entityId)
    ]);
    out.push({ op_id: op.op_id, entity, status: 'applied', version, seq });
  }
  await audit(db, user, 'sync_push', '', String(ops.length));
  return json(request, env, { data: { results: out }, source_status: 'live', generated_at: new Date().toISOString() });
}

async function handleDevices(request, env, user) {
  const db = env.DB;
  if (request.method === 'GET') {
    const { results } = await db.prepare(
      `SELECT id,name,last_seen_at,revoked_at,created_at FROM devices WHERE user_id=? ORDER BY last_seen_at DESC`
    ).bind(user).all();
    return json(request, env, { data: { devices: results }, source_status: 'live', generated_at: new Date().toISOString() });
  }
  let body;
  try { body = await request.json(); } catch (e) { return json(request, env, { error: 'JSON 無效' }, 400); }
  if (body.action === 'revoke' && body.device_id) {
    await db.prepare(`UPDATE devices SET revoked_at=? WHERE user_id=? AND id=?`)
      .bind(new Date().toISOString(), user, String(body.device_id).slice(0, 64)).run();
    await audit(db, user, 'device_revoke', 'devices', String(body.device_id).slice(0, 64));
    return json(request, env, { data: { ok: true }, source_status: 'live' });
  }
  if (body.action === 'unrevoke' && body.device_id) {
    await db.prepare(`UPDATE devices SET revoked_at=NULL WHERE user_id=? AND id=?`)
      .bind(user, String(body.device_id).slice(0, 64)).run();
    await audit(db, user, 'device_unrevoke', 'devices', String(body.device_id).slice(0, 64));
    return json(request, env, { data: { ok: true }, source_status: 'live' });
  }
  return json(request, env, { error: 'action 不支援' }, 400);
}

export async function handle(request, env) {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  }
  if (url.pathname === '/api/health') {
    return json(request, env, {
      data: { ok: true, version: VERSION, d1_bound: !!env.DB, phase: '0-1 foundation+sync' },
      source_status: env.DB ? 'live' : 'planned', generated_at: new Date().toISOString()
    });
  }
  if (!url.pathname.startsWith('/api/')) {
    return json(request, env, { error: 'not found' }, 404);
  }
  if (!env.DB) {
    return json(request, env, { error: 'D1 未綁定（DB binding 未建立），後端未接通', source_status: 'planned' }, 503);
  }
  const user = await identity(request, env);
  if (!user) {
    return json(request, env, { error: '未有 Cloudflare Access 身份，拒絕。請先經 Access 登入。' }, 401);
  }
  if (rateLimited(user)) {
    return json(request, env, { error: '請求太密，稍後再試' }, 429);
  }
  try { await ensure(env.DB); } catch (e) {
    return json(request, env, { error: 'D1 建表失敗' }, 500);
  }
  if (url.pathname === '/api/me' && request.method === 'GET') {
    return json(request, env, { data: { email: user, version: VERSION }, source_status: 'live', generated_at: new Date().toISOString() });
  }
  if (url.pathname === '/api/sync' && request.method === 'GET') return handleSyncGet(request, env, user);
  if (url.pathname === '/api/sync' && request.method === 'POST') return handleSyncPost(request, env, user);
  if (url.pathname === '/api/devices' && (request.method === 'GET' || request.method === 'POST')) return handleDevices(request, env, user);
  return json(request, env, { error: 'not found' }, 404);
}

export default {
  async fetch(request, env) { return handle(request, env); }
};
