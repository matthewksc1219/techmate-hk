// 本機測試：用 node:sqlite 扮 D1（真 SQL），唔使 wrangler / 唔使網絡。
// 跑法：node test/worker.test.mjs
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert';
import { handle, badKeys, SYNC_ENTITIES } from '../src/index.js';

function makeD1() {
  const db = new DatabaseSync(':memory:');
  const wrap = (sql, args = []) => ({
    bind: (...a) => wrap(sql, a),
    async first() { return db.prepare(sql).get(...args) ?? null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { db.prepare(sql).run(...args); return { success: true }; }
  });
  return {
    prepare: sql => wrap(sql),
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; }
  };
}

const env = { DB: makeD1(), ALLOWED_ORIGINS: 'https://matthewksc1219.github.io' };
const H = { 'Cf-Access-Authenticated-User-Email': 'Matthew@Example.com', 'Origin': 'https://matthewksc1219.github.io', 'Content-Type': 'application/json' };
const req = (path, opts = {}) => new Request('https://techmate-hk-api.example.workers.dev' + path, { headers: H, ...opts });
const post = (path, body, headers = H) => req(path, { method: 'POST', headers, body: JSON.stringify(body) });

let n = 0; const ok = (name, cond) => { assert(cond, name); n++; console.log('✓', name); };

// health 公開、標示 D1 已綁
let r = await handle(req('/api/health'), env); let j = await r.json();
ok('health ok + d1_bound', r.status === 200 && j.data.ok && j.data.d1_bound === true);

// CORS：白名單來源有 ACAO，其他來源冇
ok('CORS 白名單', r.headers.get('Access-Control-Allow-Origin') === 'https://matthewksc1219.github.io');
r = await handle(new Request('https://x.workers.dev/api/health', { headers: { Origin: 'https://evil.example' } }), env);
ok('CORS 非白名單冇 ACAO', !r.headers.get('Access-Control-Allow-Origin'));
r = await handle(req('/api/sync', { method: 'OPTIONS' }), env);
ok('preflight 204', r.status === 204);

// 未登入拒絕
r = await handle(new Request('https://x.workers.dev/api/me'), env);
ok('未登入 401', r.status === 401);

// 身份由 Access 標頭決定（小寫化），唔信前端
r = await handle(req('/api/me'), env); j = await r.json();
ok('me 身份', j.data.email === 'matthew@example.com');

// D1 未綁定誠實 503
r = await handle(req('/api/sync'), { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS });
ok('D1 未綁 503 planned', r.status === 503);

// 推第一組資產
let op1 = { op_id: 'op1', entity: 'tm_assets', entity_id: '__group__', base_version: 0, payload: [{ id: 'TM-001', name: '手提電腦' }] };
r = await handle(post('/api/sync', { device_id: 'dev-ipad', device_name: 'iPad', ops: [op1] }), env); j = await r.json();
ok('push applied v1', j.data.results[0].status === 'applied' && j.data.results[0].version === 1);

// 冪等：同一 op_id 重推 = duplicate
r = await handle(post('/api/sync', { device_id: 'dev-ipad', ops: [op1] }), env); j = await r.json();
ok('冪等 duplicate', j.data.results[0].status === 'duplicate');

// 敏感欄位拒絕（成組唔入）
r = await handle(post('/api/sync', { ops: [{ op_id: 'op2', entity: 'tm_records', base_version: 0, payload: [{ title: 'x', api_key: 'sk-123' }] }] }), env); j = await r.json();
ok('敏感欄位 rejected_sensitive', j.data.results[0].status === 'rejected_sensitive');
ok('badKeys 巢狀偵測', badKeys({ a: [{ password: 'x' }] }) === true && badKeys({ name: 'ok' }) === false);

// 白名單外 entity 拒絕（相片/BYOK 唔同步）
ok('相片/BYOK 唔喺白名單', !SYNC_ENTITIES.has('tm_photos') && !SYNC_ENTITIES.has('tm_byok_demo'));
r = await handle(post('/api/sync', { ops: [{ op_id: 'op3', entity: 'tm_photos', base_version: 0, payload: [] }] }), env); j = await r.json();
ok('白名單外 invalid', j.data.results[0].status === 'invalid');

// 另一裝置用舊 base 改同一組 → 衝突保留兩份，唔覆寫
let opC = { op_id: 'op4', entity: 'tm_assets', entity_id: '__group__', base_version: 0, payload: [{ id: 'TM-002', name: '另一部機改' }] };
r = await handle(post('/api/sync', { device_id: 'dev-phone', device_name: '電話', ops: [opC] }), env); j = await r.json();
ok('衝突唔覆寫', j.data.results[0].status === 'conflict' && j.data.results[0].server_version === 1
  && j.data.results[0].server_payload[0].id === 'TM-001');

// 拉取：增量 + 衝突清單
r = await handle(req('/api/sync?since=0'), env); j = await r.json();
ok('pull items+conflicts', j.data.items.length === 1 && j.data.conflicts.length === 1 && j.data.server_seq >= 1);
const seq1 = j.data.server_seq;
r = await handle(req('/api/sync?since=' + seq1), env); j = await r.json();
ok('增量 pull 冇新嘢', j.data.items.length === 0);

// 用戶揀保留本機（force + base=server version）→ 套用並解決衝突
let opF = { op_id: 'op5', entity: 'tm_assets', entity_id: '__group__', base_version: 1, force: true, payload: opC.payload };
r = await handle(post('/api/sync', { device_id: 'dev-phone', ops: [opF] }), env); j = await r.json();
ok('force 解決衝突 v2', j.data.results[0].status === 'applied' && j.data.results[0].version === 2);
r = await handle(req('/api/sync?since=0'), env); j = await r.json();
ok('衝突已解決清走', j.data.conflicts.length === 0 && j.data.items[0].payload[0].id === 'TM-002');

// 用戶隔離：第二個用戶睇唔到第一個嘅資料
const H2 = { ...H, 'Cf-Access-Authenticated-User-Email': 'other@example.com' };
r = await handle(new Request('https://x.workers.dev/api/sync?since=0', { headers: H2 }), env); j = await r.json();
ok('用戶隔離', j.data.items.length === 0);

// 裝置清單 + 撤銷後唔可以再同步
r = await handle(req('/api/devices'), env); j = await r.json();
ok('裝置清單 2 部', j.data.devices.length === 2);
r = await handle(post('/api/devices', { action: 'revoke', device_id: 'dev-phone' }), env);
ok('撤銷裝置', r.status === 200);
r = await handle(post('/api/sync', { device_id: 'dev-phone', ops: [{ op_id: 'op6', entity: 'tm_records', base_version: 0, payload: [] }] }), env);
ok('已撤銷裝置 403', r.status === 403);
r = await handle(post('/api/devices', { action: 'unrevoke', device_id: 'dev-phone' }), env);
ok('取消撤銷', r.status === 200);

// 刪除 tombstone
r = await handle(post('/api/sync', { ops: [{ op_id: 'op7', entity: 'tm_records', entity_id: '__group__', op: 'delete', base_version: 0, payload: [] }] }), env); j = await r.json();
ok('delete applied', j.data.results[0].status === 'applied');
r = await handle(req('/api/sync?since=0'), env); j = await r.json();
ok('tombstone 有 deleted_at', !!j.data.items.find(i => i.entity === 'tm_records').deleted_at);

console.log(`\n全部 ${n} 項通過`);
