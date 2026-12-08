# ReadNovel Library

Imported website: https://readnovel.eu/

## Development

Install dependencies with Bun and run the Vite development server using the project scripts.

## Chapter storage on Cloudflare R2

Chapter content is stored privately in the `readnovel-chapters` R2 bucket and accessed only by server-side functions. Create a private bucket and an R2 API token scoped to that bucket with Object Read, Object Write, and Object Delete permissions. Do not enable public access or use account-wide credentials.

Configure these variables in Vercel under **Project → Settings → Environment Variables**:

- `R2_ENDPOINT` — `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
- `R2_BUCKET_NAME` — `readnovel-chapters`
- `R2_ACCESS_KEY_ID` — the token access key ID
- `R2_SECRET_ACCESS_KEY` — the token secret access key

Add all four to **Production**, **Preview**, and **Development** environments where chapter storage is required. Keep these names unprefixed (never `VITE_`) so they remain server-only. For local development, put the same variables in an untracked `.env.local` file at the project root; never commit credentials. Redeploy the relevant Vercel deployment after changing environment variables.

The endpoint must be the account-level HTTPS S3 endpoint, not a public bucket URL. Existing object keys and JSON payloads are retained; no migration is required. The storage adapter uses the Node-compatible AWS S3 client from server-only modules.

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/c83357ab-1c18-4e90-ad87-040a70fe3c40).

- Ship faster: describe what you want to build and Lovable handles the code.
- Stay in sync: changes are committed straight to this repository.
- Full ownership: this code is yours.

## Development setup

Clone the repository, install dependencies with the package manager, and start the dev script.
