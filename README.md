# WhatsApp Bot V7 — CRM, Analytics, Webhooks & API Tokens

V7 melanjutkan V6 dengan:
- CRM contacts + tags melalui modul campaign/contact existing
- Analytics pesan, campaign, contact dan trend harian
- Webhook management per WhatsApp session
- HMAC SHA-256 webhook signature
- Delivery log + retry webhook (maks. 4 attempt)
- API Token management untuk integrasi Laravel/Flutter/ERP
- Public API `/api/v1` menggunakan `Authorization: Bearer <token>`

## Run

```bash
cp .env.example .env
docker compose up -d
npm install
npm run db:migrate
npm run dev
```

Dashboard: `http://localhost:3000`

## API Token

Admin dapat membuat token di menu **API Token**. Token hanya ditampilkan sekali.

Contoh:

```http
GET /api/v1/cs-1/chats
Authorization: Bearer wabot_xxxxxxxxx
```

Send message:

```http
POST /api/v1/cs-1/send
Authorization: Bearer wabot_xxxxxxxxx
Content-Type: application/json

{"jid":"6281234567890@s.whatsapp.net","text":"Halo dari API"}
```

Analytics:

```http
GET /api/v1/cs-1/analytics
Authorization: Bearer wabot_xxxxxxxxx
```

## Webhook

Buat webhook di dashboard dan pilih event. Payload dikirim sebagai:

```json
{
  "id": "delivery-id",
  "event": "message.received",
  "timestamp": "2026-08-16T10:00:00.000Z",
  "data": {
    "sessionId": "cs-1",
    "remoteJid": "6281234567890@s.whatsapp.net",
    "text": "Halo"
  }
}
```

Jika secret diisi, header:

`x-webhook-signature: sha256=<HMAC-SHA256>`

## Catatan production

- Gunakan HTTPS untuk dashboard dan webhook endpoint.
- Simpan API token dan webhook secret di secret manager.
- Batasi akses PostgreSQL/Redis ke private network.
- Gunakan HTTPS reverse proxy (Nginx/Caddy/Cloudflare Tunnel) di depan Node.js.
- Gunakan recipient yang memiliki consent untuk campaign/broadcast.
