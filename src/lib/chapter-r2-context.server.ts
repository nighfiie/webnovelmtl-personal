export interface ChapterR2Bucket {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}

const buckets = new WeakMap<Request, ChapterR2Bucket>();

export function attachChapterBucket(request: Request, bucket: ChapterR2Bucket | undefined) {
  if (bucket) buckets.set(request, bucket);
}

export function chapterBucketForRequest(request: Request | undefined) {
  const bucket = request ? buckets.get(request) : undefined;
  if (!bucket) throw new Error("R2 bucket binding CHAPTERS is not configured on this Worker");
  return bucket;
}
