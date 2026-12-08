import { describe, expect, it, vi } from "vitest";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createChapterR2Storage, getR2Config } from "@/lib/chapter-r2-s3.server";

const config = { R2_ENDPOINT: "https://abc.r2.cloudflarestorage.com", R2_BUCKET_NAME: "readnovel-chapters", R2_ACCESS_KEY_ID: "key-id", R2_SECRET_ACCESS_KEY: "secret-value" };

describe("R2 S3 adapter", () => {
  it("validates configuration without including credential values in errors", () => {
    expect(getR2Config(config)).toMatchObject({ endpoint: config.R2_ENDPOINT, bucket: config.R2_BUCKET_NAME, accessKeyId: config.R2_ACCESS_KEY_ID });
    expect(() => getR2Config({ ...config, R2_SECRET_ACCESS_KEY: "" })).toThrow("R2_SECRET_ACCESS_KEY");
    expect(() => getR2Config({ ...config, R2_SECRET_ACCESS_KEY: "" })).not.toThrow("secret-value");
    expect(() => getR2Config({ ...config, R2_ENDPOINT: "http://invalid.test" })).toThrow("HTTPS");
  });

  it("maps reads, writes, and deletes to the configured bucket and key", async () => {
    const send = vi.fn()
      .mockResolvedValueOnce({ Body: { transformToString: async () => '{"original":"a","translated":null}' } })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({});
    const storage = createChapterR2Storage({ send } as never, config.R2_BUCKET_NAME);
    expect(await storage.get("novels/n/chapter/c.json")).toBe('{"original":"a","translated":null}');
    await storage.put("novels/n/chapter/c.json", "payload");
    await storage.delete("novels/n/chapter/c.json");
    const readCommand = send.mock.calls[0]?.[0];
    const writeCommand = send.mock.calls[1]?.[0];
    const deleteCommand = send.mock.calls[2]?.[0];
    expect(readCommand).toBeInstanceOf(GetObjectCommand);
    expect(readCommand?.input).toMatchObject({ Bucket: config.R2_BUCKET_NAME, Key: "novels/n/chapter/c.json" });
    expect(writeCommand).toBeInstanceOf(PutObjectCommand);
    expect(writeCommand?.input).toMatchObject({ Bucket: config.R2_BUCKET_NAME, Key: "novels/n/chapter/c.json", Body: "payload" });
    expect(deleteCommand).toBeInstanceOf(DeleteObjectCommand);
  });

  it("returns null for missing objects and propagates other errors", async () => {
    const send = vi.fn().mockRejectedValueOnce(Object.assign(new Error("missing"), { name: "NoSuchKey" }));
    expect(await createChapterR2Storage({ send } as never, config.R2_BUCKET_NAME).get("missing")).toBeNull();
  });
});
