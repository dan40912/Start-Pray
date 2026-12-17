# Start Pray 個人 MCP

個人 MCP 提供四項工具。透過本人授權後，可以查看最新代禱、讀取全文、
留下文字回應，以及新建代禱。

| 工具 | OAuth scope | 行為 |
| --- | --- | --- |
| `list_latest_prayers` | `prayers:read` | 依建立時間列出最新公開代禱，預設五則，最多二十則，附有效分類代碼 |
| `get_prayer` | `prayers:read` | 讀取一則公開代禱和最近二十則已公開的文字回應 |
| `reply_to_prayer` | `prayers:reply` | 送出指定文字，預設匿名顯示，帳號仍歸屬已驗證的會員 |
| `create_prayer` | `prayers:create` | 建立文字代禱，預設私密，可指定公開，回傳發布狀態 |

兩個寫入工具都需要 `request_id`。每次新的送出使用新 UUID。連線中斷時用同一個
UUID 和相同內容重試，伺服器會回傳原結果。回應與建立共用網站的會員檢查、
頻率限制與審核流程。

## 本機端對端驗證

開始前需要 Node.js 20、專案依賴、Prisma Client，以及 `.env` 內指向本機 MySQL
的 `DATABASE_URL`。資料庫帳號需要能建立和刪除測試資料庫。

```bash
npx prisma generate
npm run qa:mcp
```

測試會啟動獨立的 Next.js 實例及測試用的 OAuth 發行者。MCP SDK 會發起真實的
HTTP OAuth 授權碼流程，使用 PKCE S256 取得簽章過的權杖，再呼叫四項工具。
代禱和回應會實際寫入用完即清除的 MySQL 測試資料庫。測試不會寄出通知信。

## 雲端設定

使用支援 Streamable HTTP、OAuth 授權碼流程及 PKCE S256 的 MCP 客戶端。OAuth
發行者須支援 RFC 8707 資源指示器，並為該資源核發 RS256 簽章的 JWT access token。
OAuth 授權請求的資源與 JWT 的 `aud` 對應到公開的 MCP 端點，例如
`https://startpray.online/mcp`。建議權杖有效期五至十五分鐘。

在 OAuth 發行者上註冊客戶端，使用客戶端提供的確切回呼網址。讓該應用程式
的授權政策只核發給本人的 OAuth 帳號。Start Pray 會另外驗證 JWT 裡的
`iss`、`sub`、`aud`、`exp`、`iat`、`client_id` 或 `azp`，並檢查綁定的
會員帳號及工具 scope。

| 變數 | 設定 |
| --- | --- |
| `MCP_ENABLED` | 完成其他設定後設為 `true` |
| `MCP_ORIGIN` | Start Pray 的 HTTPS origin，例如 `https://startpray.online` |
| `MCP_OAUTH_ISSUER` | OAuth 發行者的完整 issuer，保留實際的路徑和結尾斜線 |
| `MCP_OAUTH_JWKS_URL` | 授權發行者設定的公開金鑰網址 |
| `MCP_OAUTH_CLIENT_ID` | 已註冊的 OAuth 客戶端 ID |
| `MCP_OAUTH_OWNER_SUB` | 本人 OAuth 帳號在該 issuer 的 subject |
| `MCP_OWNER_USER_ID` | 本人 Start Pray 會員的 `User.id` |
| `MCP_ALLOWED_ORIGINS` | 選填。允許跨來源瀏覽器呼叫時，填逗號分隔的確切 origins |

部署依專案既有流程套用 Prisma migration，並保留反向代理傳入的公網
`Host`。客戶端填入 `/mcp` 的完整網址。未登入時端點會回傳 401 並提供
`/.well-known/oauth-protected-resource/mcp`，供客戶端發現授權伺服器。

暫停使用時關閉 `MCP_ENABLED` 並重啟服務，或從授權發行者停用本人在該
應用程式的授權。Token 被撤銷後，已發行的 JWT 最長仍可使用到其效期或伺服器
十五分鐘的年齡上限。需要立即切斷時關閉 MCP 即可。
