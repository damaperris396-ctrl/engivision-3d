import { createHash, createHmac } from "node:crypto";

import { config, isStorageConfigured } from "./config.js";

/**
 * Minimal S3-compatible object storage using AWS Signature Version 4.
 * Works with AWS S3, Cloudflare R2 and MinIO. No SDK dependency.
 */

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function encodeKey(key: string): string {
  return key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function signingKey(secret: string, dateStamp: string, region: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

interface SignedRequestOptions {
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  key: string;
  expiresSeconds?: number;
  contentType?: string;
  body?: Buffer;
}

function buildUrl(key: string): URL {
  const endpoint = config.storage.endpoint.replace(/\/+$/, "");
  return new URL(`${endpoint}/${config.storage.bucket}/${encodeKey(key)}`);
}

async function signedFetch(input: SignedRequestOptions): Promise<Response> {
  if (!isStorageConfigured()) {
    throw new Error("Object storage is not configured (S3_* env vars)");
  }
  const { method, key, contentType, body } = input;
  const url = buildUrl(key);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = config.storage.region;
  const payloadHash = sha256(body ?? "");

  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (contentType) headers["content-type"] = contentType;

  const signedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaderKeys
    .map((name) => `${name}:${headers[name]!.trim()}\n`)
    .join("");
  const signedHeaders = signedHeaderKeys.join(";");
  const canonicalRequest = [
    method,
    url.pathname,
    url.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signature = hmac(
    signingKey(config.storage.secretAccessKey, dateStamp, region),
    stringToSign,
  ).toString("hex");

  headers.authorization = `AWS4-HMAC-SHA256 Credential=${config.storage.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(url, {
    method,
    headers,
    body: body ? new Uint8Array(body) : undefined,
  });
}

export async function putObject(
  key: string,
  body: Buffer,
  contentType: string,
): Promise<{ key: string; url: string }> {
  const response = await signedFetch({ method: "PUT", key, body, contentType });
  if (!response.ok) {
    throw new Error(`Storage PUT failed (${response.status}): ${await response.text()}`);
  }
  return { key, url: publicObjectUrl(key) };
}

export async function deleteObject(key: string): Promise<void> {
  if (!isStorageConfigured()) return;
  const response = await signedFetch({ method: "DELETE", key });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Storage DELETE failed (${response.status})`);
  }
}

export async function deleteObjects(keys: Array<string | null | undefined>): Promise<void> {
  const unique = Array.from(new Set(keys.filter((k): k is string => Boolean(k))));
  await Promise.allSettled(unique.map((key) => deleteObject(key)));
}

export function publicObjectUrl(key: string): string {
  const base = config.storage.publicBaseUrl || `${config.storage.endpoint.replace(/\/+$/, "")}/${config.storage.bucket}`;
  return `${base}/${encodeKey(key)}`;
}

/** Presigned GET URL (default 15 minutes). */
export function presignedGetUrl(key: string, expiresSeconds = 900): string {
  const url = buildUrl(key);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = config.storage.region;
  const scope = `${dateStamp}/${region}/s3/aws4_request`;

  url.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  url.searchParams.set(
    "X-Amz-Credential",
    `${config.storage.accessKeyId}/${scope}`,
  );
  url.searchParams.set("X-Amz-Date", amzDate);
  url.searchParams.set("X-Amz-Expires", String(expiresSeconds));
  url.searchParams.set("X-Amz-SignedHeaders", "host");

  const canonicalRequest = [
    "GET",
    url.pathname,
    url.searchParams.toString(),
    `host:${url.host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signature = hmac(
    signingKey(config.storage.secretAccessKey, dateStamp, region),
    stringToSign,
  ).toString("hex");

  url.searchParams.set("X-Amz-Signature", signature);
  return url.toString();
}

export async function getObject(key: string): Promise<Buffer> {
  const response = await signedFetch({ method: "GET", key });
  if (!response.ok) throw new Error(`Storage GET failed (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}
