# Authorized chapter ingestion

The endpoint `POST /api/public/ingest-chapter` accepts JSON and requires `Authorization: Bearer <secret>`. Configure `CRAWL_SECRET` in the server deployment environment with a unique random value of at least 32 characters; never commit it or embed it in the userscript source. Configure Supabase server credentials as already required by the app. R2 is used when all `R2_ENDPOINT`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` settings are configured. If R2 is not configured, content is stored in Supabase. R2 write failures are reported rather than silently falling back.

Example body:

```json
{
  "novelSlug": "sample-novel",
  "chapterNumber": 12,
  "title": "Chapter 12",
  "content": "Visible chapter text...",
  "language": "original",
  "sourceUrl": "https://permitted-source.example/chapter/12"
}
```

`language` must be `original` or `translated`. Content is limited to 900,000 characters; the full JSON request is capped at 1 MB. The endpoint resolves an existing novel slug and updates the matching `(novel_id, number)` chapter without replacing the other language. Responses include `success`, a structured `error` on failure, and the chapter ID/storage backend on success. HTTP 401 means the credential is wrong; HTTP 503 means server configuration is missing; HTTP 404 means unknown slug.

## Userscript setup

Install `scripts/readnovel-authorized-ingest.user.js` in Tampermonkey. Before use, change its `@match` to the exact host(s) where automated extraction is expressly permitted, and update its `@connect` directives for the ReadNovel host. Do not use broad wildcard matching. The script reads the visible page title, article/main text, and a chapter number in the URL; it submits the current page only and does not automatically follow links or bypass source restrictions. Enter your endpoint, server secret, target slug, and per-session limit in the panel. Only extract content that the source permits you to automate, as presented to you; do not bypass challenges or remove attribution/watermarks. A submission failure is displayed and does not advance the page.

The secret is stored in Tampermonkey's local script storage; use a dedicated ingestion secret and rotate it if exposed. Restrict access to the endpoint at your hosting layer where possible. A shared secret is not a complete rate limiter; apply platform rate limiting before enabling broad use.

## Troubleshooting

- `unauthorized`: confirm the Bearer secret matches `CRAWL_SECRET` exactly.
- `unknown_novel`: use the novel's existing slug.
- `invalid_chapter`: verify the chapter number, title, language, and content bounds.
- `storage_failure`: inspect server logs and confirm Supabase/R2 configuration; the endpoint intentionally does not expose internal error details.
- Browser request blocked: ensure the endpoint host is listed in the userscript `@connect`, and allow cross-origin requests for the userscript's origin at the hosting layer if required.
