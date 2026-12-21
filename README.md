# TechMate HK｜香港資訊科技人員工作平台（GitHub Pages 版）

公開靜態 WebApp，push 到 `main` 自動部署，唔使人手上載。

## 自動部署（全自動，唔使人手上載）
1. Muse 將呢個資料夾所有檔案 push 上 GitHub repo（`index.html` 喺 repo 根目錄）。
2. Muse 設定 Pages：Settings → Pages → Source 揀 **Deploy from a branch**，`main` / `(root)`。
   靜態網站唔需要 GitHub Actions workflow，所以唔使任何人手上載 workflow 檔案。
3. 之後每次 push `main`，GitHub Pages 自動重新部署；網址係 `https://<帳戶>.github.io/<repo>/`。

注意：免費 GitHub Pages 需要公開 repo；私人 repo 唔可以用免費 Pages。
公開嘅只有程式碼同網站本身，用戶紀錄只存本機瀏覽器，唔會上載。

## 資料同保安
- 資產、紀錄、學習進度等存本機瀏覽器 localStorage，並自動鏡像一份去 IndexedDB（同一裝置第二份，localStorage 被清走個別資料時可還原欠缺），唔上傳；換裝置用平台內「匯出／匯入本機資料 JSON」。
- 資料耐久：平台會顯示持久儲存（navigator.storage.persist）狀態同用量，安裝到主畫面後會自動申請；IndexedDB 唔係異地備份，清除網站資料通常兩份一齊刪，要定期匯出（提醒間隔 3/7/14/30 日可揀，預設 7 日）。
- 公開數據由瀏覽器直接連官方來源：GovCERT 警報、CISA KEV、公務員事務局職位、香港天文台天氣；連唔到標示快照，唔扮即時。
- 公開網站：唔好入真密碼、真 API key、客戶敏感資料。AI/BYOK 只係示範，唔存真 key。
- 離線：Service Worker 只快取 app shell，唔快取即時數據；有新版本會喺頁頂提示，用戶撳「立即更新」先套用，唔會無故重新載入填到一半嘅表格。改 shell 檔案部署前記得升 sw.js 嘅 CACHE 版本。

## 本機試
`python3 -m http.server 8080`，開 http://localhost:8080

- 香港期限/合規：資助計劃狀態核實（核實超過 90 日自動降級）、《保護關鍵基礎設施（電腦系統）條例》義務日曆同 12/48/14 事故計時（一般資訊，非法律意見）；專業考試頁有退役追蹤，CPD 頁有規則引擎同證據包匯出。
- 機會雷達/慳錢：職位（公務員事務局開放數據）/招標/資助統一期限+關鍵字配對、政府 IT 職位資格就緒包（CRE/語文/IELTS 有效期、雙截止，申請只經官方 G.F.340）、SaaS 席位+雲端孤兒資源閒置回收（匯入 CSV 本機估算，輸出人手確認清單，唔自動刪帳戶/關資源）。
- 運維閉環：輕量 CMDB 依賴/兩層影響分析/孤兒循環檢查（只跟本機登記推算，唔自動探索）、重大事故指揮（角色、時間線、對外更新範本、無責覆盤、MTTA/MTTR 本機統計）、On-call 未來 30 日覆蓋缺口+疲勞檢查+ICS 匯出（唔做真推送/電話）。
- 離線同同步：離線工作包（快照標時間、48 小時降級）+ Outbox（離線記低、連線後逐項預覽先套用，永不自動）；匯入行合併預覽（預設保留本機、清單合併去重、匯入前快照可還原）；BYO 雲端同步只做設計同手動加密檔案流程，冇接任何帳戶、唔存 token，真自動同步要授權先接。
