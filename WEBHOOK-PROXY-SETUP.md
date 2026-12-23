# PrimeGuard Roblox → Discord Webhook Proxy

Public dashboard: https://www.primeguardsecuritynetwork.app/webhooks.html

## One-time setup

1. Open [webhook-proxy-setup.sql](./webhook-proxy-setup.sql), copy the entire file and run it once in your Supabase SQL Editor.
2. Vercel production should already have PG_SUPABASE_URL, PG_SUPABASE_KEY and SESSION_SECRET. The proxy uses a key derived with HKDF from SESSION_SECRET unless a dedicated PG_WEBHOOK_ENCRYPTION_KEY is configured.
3. (Recommended) To use a standalone key, set PG_WEBHOOK_ENCRYPTION_KEY to base64 of 32 cryptographically random bytes in the Vercel production environment **before creating any proxies**. Do not later change or remove the key: old saved webhook destinations would become undecryptable.
4. Verify that the Vercel deployment builds successfully after the GitHub commit.
5. Create an ordinary Discord incoming webhook in the desired Discord server using the channel's Integrations settings.
6. Sign in with Discord at /webhooks.html, enter the server ID, then register the **full webhook URL**. PrimeGuard validates that Discord reports the webhook as belonging to that server.
7. Copy the resulting PrimeGuard URL. The format is https://www.primeguardsecuritynetwork.app/hooks/PROXY_UUID/SECRET.
8. In Roblox Studio enable Game Settings → Security → Allow HTTP Requests. In a **ServerScriptService Script**, send JSON:

```lua
local HttpService = game:GetService("HttpService")
local proxyUrl = "YOUR_PRIMEGUARD_PROXY_URL"
local response = HttpService:RequestAsync({
    Url = proxyUrl,
    Method = "POST",
    Headers = {["Content-Type"] = "application/json"},
    Body = HttpService:JSONEncode({
        content = "Game server online",
        username = "Roblox Server"
    })
})
print(response.StatusCode, response.Body)
```

## Features

- Per-guild dashboard based on Discord Manage Server OAuth membership.
- Discord webhook destination verified through Discord Webhook GET and encrypted at rest via AES-256-GCM.
- Random 256-bit URL bearer secret. SHA-256 hashed secret used for authentication.
- Create, copy, disable, re-enable, rotate and delete proxies.
- Atomic rate limit: at most 20 sends per minute and one attempted message per two seconds per proxy.
- JSON only (16 KB); content (max 2000 characters), embeds (max 10), optional username and HTTPS avatar_url. No file attachments or arbitrary upstream routes.
- Disables mention parsing to avoid unexpected @everyone/role pings.
- Counts successful deliveries, last delivery time and HTTP status, **without storing message bodies**.

## Security / operational notes

- Proxy URLs are passwords. **Never** put them in client LocalScripts or public repositories. Rotate on exposure.
- Discord webhook URL is never returned to the dashboard after setup; only the PrimeGuard proxy URL is shown.
- The bot's permissions do not affect incoming webhook forwarding.
- A server manager who legitimately has a Discord webhook URL can register it; matching Discord guild ID is required.
- Discord and Roblox rate limits and terms still apply. Discord 429 is returned as HTTP 429, and transient failures can be retried with care.
- The proxy does not impersonate Discord or alter webhook messages apart from sanitising supported fields and preventing mention parsing.
- A deployment does not run Supabase SQL automatically. Without the SQL, creating and sending proxies will fail.
- Rotating SESSION_SECRET when using fallback HKDF encryption makes existing saved destinations unreadable; plan secret rotations.
