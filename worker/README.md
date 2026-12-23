# TechMate HK Worker API（第 0–1 期：地基＋真同步）

狀態：**程式準備好，未部署、未接帳戶、未建立任何 Cloudflare 資源。**
Matthew 已批准第 0–1 期方向；真正部署要佢授權建立資源＋一次安全授權（見下），唔經聊天傳 token／密碼。

## 有咩

- `src/index.js`：Worker API
  - `GET /api/health`：健康檢查（唔使登入，唔含敏感資料）
  - `GET /api/me`：Access 身份
  - `GET /api/sync?since=<seq>`：增量拉取＋未解決衝突清單
  - `POST /api/sync`：批量推送（冪等 op、version 樂觀鎖、衝突保留兩份、敏感欄位拒絕、裝置撤銷檢查）
  - `GET/POST /api/devices`：裝置清單／撤銷／取消撤銷
  - CORS 只放行 `ALLOWED_ORIGINS`；身份只信 Access JWT（設定咗就強制驗證）或 Access 電郵標頭
- `migrations/0001_phase1_sync.sql`：D1 schema（sync_items／ops／conflicts／seq／devices／audit_log）
- `test/worker.test.mjs`：本機測試（node:sqlite 扮 D1，真 SQL，唔使網絡）

同步單位係前端資料組（資產／工單／紀錄等，連回收站）；相片（第 5 期 R2）、BYOK、裝置顯示設定唔同步。
衝突永不靜默覆蓋，前端出確認卡要用戶逐組揀。

## 本機驗證（已做）

```bash
cd worker && node test/worker.test.mjs   # 25 項
```

## 部署步驟（授權後，Muse 自動做，Matthew 只做一次授權）

1. 建立 D1：`wrangler d1 create techmate-hk-db`，將 database_id 填入 `wrangler.toml`。
2. 跑 migration：`wrangler d1 migrations apply techmate-hk-db --remote`。
3. 部署 Worker：`wrangler deploy`（或經 GitHub Actions `deploy-worker.yml`，要先將
   `CLOUDFLARE_API_TOKEN`／`CLOUDFLARE_ACCOUNT_ID` 安全放入 repo Secrets，之後 push 自動部署）。
4. Cloudflare Zero Trust 開 Access application 保護 Worker 網域，只准 Matthew 電郵；
   將 team domain 同 AUD 填入 `wrangler.toml` vars（`ACCESS_TEAM_DOMAIN`／`ACCESS_AUD`）再部署一次，
   之後 API 只信 JWT 驗證結果。
5. 前端「部署/同步說明 → Cloudflare 後端真同步」填 API 網址，測試連線，開登入頁登入，啟用同步。
6. **第 0 期關鍵實測**：github.io 前端跨網域呼叫 workers.dev API 嘅 Access 登入流程
   （cookie 跨網域可能被瀏覽器擋）。實測唔得嘅後備方案：前端搬 Cloudflare Pages 統一網域，
   或買域名（要批准支出）。實測成功先算第 1 期接通，唔好假設得。

免費額度（2026-12-23 查核，部署前再核官方）：Workers 10 萬請求／日、D1 5GB＋讀 500 萬／寫 10 萬行／日，
個人＋小團隊夠用；R2 未開（超額會收費，要另行批准）。
