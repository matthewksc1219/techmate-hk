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
- 資產、紀錄、學習進度等存本機瀏覽器 localStorage，唔上傳；換裝置用平台內「匯出／匯入本機資料 JSON」。
- 公開數據由瀏覽器直接連官方來源：GovCERT 警報、CISA KEV、公務員事務局職位、香港天文台天氣；連唔到標示快照，唔扮即時。
- 公開網站：唔好入真密碼、真 API key、客戶敏感資料。AI/BYOK 只係示範，唔存真 key。
- 離線：Service Worker 只快取 app shell，唔快取即時數據。

## 本機試
`python3 -m http.server 8080`，開 http://localhost:8080

## 授權

MIT License 開源，冇廣告版、免費、任何人都可以用。見 [LICENSE](LICENSE)。
