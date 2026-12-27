# 血壓日記

給家中長輩用的手機血壓紀錄 APP（單一網頁 `index.html`，以 Claude artifact 發布）。

- **拍照辨識**：拍血壓計螢幕，Claude 讀出收縮壓、舒張壓、脈搏；一定要使用者對照照片確認才會存。可一次選多張。
- **趨勢圖**：每日平均血壓與脈搏，附目標色帶；7／30／90 天與全部；早晚平均。
- **每日紀錄**：可修改、刪除、復原；可複製摘要或下載 CSV 給醫師。
- **目標範圍**：預設 < 130/80 mmHg（[2022 TSOC/THS 高血壓指引](https://doi.org/10.6515/ACS.202205_38(3).20220321A)，居家血壓、722 原則），可調整。偏低（< 90/60）、脈搏（60–100）與 180/120 警示為一般參考值。

## 資料與權限

- 只存數字、時間與備註，照片不保存。照片會送到 Claude 辨識。
- 紀錄在 artifact 的 `readings/*` 與 `settings/targets`，只有擁有者與「編輯者」能讀寫（`admin` 規則）。
- 宣告的 capabilities：`sample{images}`、`db`（根規則 read/write 皆為 `admin`）、`user`、`downloads`。
- 不在 Claude 裡開啟時改為本機模式：手動輸入，資料存在瀏覽器 localStorage。

## 測試

```
node test/smoke.js   # 需要 Playwright；Claude 環境為模擬
```
