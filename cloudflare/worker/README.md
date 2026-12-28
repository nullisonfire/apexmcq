# Porikkha Ghor private support file storage (Cloudflare R2)

This Worker replaces Firebase Storage for Live Support attachments. Firebase Authentication and the existing Firestore conversation/message documents remain unchanged.

## 1. Create the private R2 bucket

From this directory:

```bash
npx wrangler login
npx wrangler r2 bucket create porikkha-ghor-support
```

Do not enable public bucket access or attach an R2 public custom domain. All reads and writes go through the Worker.

## 2. Configure allowed website origins

Edit `wrangler.toml` and set `ALLOWED_ORIGINS` to the exact origins that host the app, comma-separated, with no trailing slash. Keep only origins you actually use. Local development commonly uses `http://localhost:3000`; the production defaults in this file include the Porikkha Ghor AI Studio and Cloud Run hostnames previously configured for this app.

## 3. Deploy the Worker

```bash
npx wrangler deploy
```

The Worker is configured as `porikkha-ghor-support-files` and binds the private bucket as `SUPPORT_FILES`. After deployment, copy the Worker URL, for example:

```
https://porikkha-ghor-support-files.<your-account-subdomain>.workers.dev
```

## 4. Configure the React app

Set this environment variable in the app's local `.env.local` and production hosting environment:

```env
VITE_SUPPORT_FILES_URL=https://porikkha-ghor-support-files.<your-account-subdomain>.workers.dev
```

Restart/redeploy the React app after setting it. Do not add a trailing slash.

## 5. How access is enforced

- The browser sends its Firebase Authentication ID token to the Worker.
- The Worker asks the configured Firestore database to read the specific `support_conversations/{conversationId}` document using that same user token. Firestore Rules therefore decide whether the student owns the conversation or the staff member has `manage_support`.
- The Worker verifies the Firebase token signature and only allows an upload into a path matching the authenticated UID.
- R2 remains private. Downloads also pass through the Worker and repeat the Firestore authorization check; attachment URLs are not public object URLs.
- Allowed file types and the 30 MB maximum are enforced by both the client and Worker.

The Worker needs no R2 access key in the browser and uses its R2 binding rather than exposing credentials.

## Notes

- The configured Firestore database ID must remain `ai-studio-87746fa6-9796-4df3-a89e-98ba0c5b9d1b` for this Firebase project.
- Users must be signed in and satisfy the existing Firestore support-conversation read rules. The current rules require verified email for signed-in access.
- Existing Firestore messages and text chat are not migrated. Any legacy attachment URL created by Firebase Storage remains a Firebase Storage URL; this change affects new uploads and downloads.
- If you use another app hostname, add its exact origin to `ALLOWED_ORIGINS` and redeploy the Worker.
- Worker deployment and real browser upload/download tests still need to be performed in your Cloudflare account.
