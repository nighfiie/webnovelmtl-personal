import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export type R2Config = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };

export function getR2Config(env: NodeJS.ProcessEnv = process.env): R2Config {
  const names = ["R2_ENDPOINT", "R2_BUCKET_NAME", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;
  const missing = names.filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`R2 storage is not configured. Missing environment variable${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
  let endpoint: URL;
  try { endpoint = new URL(env["R2_ENDPOINT"]!); } catch { throw new Error("R2_ENDPOINT must be a valid HTTPS URL"); }
  if (endpoint.protocol !== "https:") throw new Error("R2_ENDPOINT must be a valid HTTPS URL");
  return { endpoint: endpoint.toString().replace(/\/$/, ""), bucket: env["R2_BUCKET_NAME"]!.trim(), accessKeyId: env["R2_ACCESS_KEY_ID"]!.trim(), secretAccessKey: env["R2_SECRET_ACCESS_KEY"]!.trim() };
}

export function createChapterR2Storage(client: Pick<S3Client, "send">, bucket: string) {
  return {
    async get(key: string): Promise<string | null> {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!result.Body) return null;
        return await result.Body.transformToString("utf-8");
      } catch (error) {
        if ((error as { name?: string }).name === "NoSuchKey" || (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
        throw error;
      }
    },
    async put(key: string, value: string) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: value, ContentType: "application/json; charset=utf-8" }));
    },
    async delete(key: string) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

let storage: ReturnType<typeof createChapterR2Storage> | undefined;
export function chapterR2Storage() {
  if (!storage) {
    const config = getR2Config();
    const client = new S3Client({ endpoint: config.endpoint, region: "auto", credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } });
    storage = createChapterR2Storage(client, config.bucket);
  }
  return storage;
}
