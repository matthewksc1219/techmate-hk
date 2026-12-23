-- TechMate HK 第 0–1 期 D1 schema（地基＋真同步）
-- 未部署：部署授權後先建立 D1，再跑呢個 migration（Worker 亦會 CREATE IF NOT EXISTS 保底）。
-- user_id 由 Cloudflare Access 身份伺服器端決定，唔信前端。
CREATE TABLE IF NOT EXISTS sync_items(
  user_id TEXT, entity TEXT, entity_id TEXT,
  version INTEGER, seq INTEGER,
  updated_at TEXT, deleted_at TEXT, payload_json TEXT,
  PRIMARY KEY(user_id, entity, entity_id)
);
CREATE TABLE IF NOT EXISTS sync_ops(
  op_id TEXT PRIMARY KEY, user_id TEXT, entity TEXT, entity_id TEXT,
  op TEXT, payload_json TEXT, base_version INTEGER, applied_at TEXT
);
CREATE TABLE IF NOT EXISTS sync_conflicts(
  id TEXT PRIMARY KEY, user_id TEXT, entity TEXT, entity_id TEXT,
  server_version INTEGER, server_payload_json TEXT, client_payload_json TEXT,
  created_at TEXT, resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS sync_seq(id INTEGER PRIMARY KEY CHECK(id=1), seq INTEGER);
INSERT OR IGNORE INTO sync_seq(id, seq) VALUES(1, 0);
CREATE TABLE IF NOT EXISTS devices(
  id TEXT, user_id TEXT, name TEXT,
  last_seen_at TEXT, revoked_at TEXT, created_at TEXT,
  PRIMARY KEY(user_id, id)
);
CREATE TABLE IF NOT EXISTS audit_log(
  id TEXT PRIMARY KEY, user_id TEXT, action TEXT,
  entity TEXT, entity_id TEXT, created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sync_items_seq ON sync_items(user_id, seq);
