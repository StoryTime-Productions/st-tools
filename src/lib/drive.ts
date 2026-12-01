import { createSign } from "node:crypto";
import { resizeThumbnailLink, type DrivePhotoSize } from "@/lib/drive-core";

// Read-only access to the group's shared photo folder through a Google service account. The key
// lives in one env var (DRIVE_SA_KEY_JSON, the whole JSON file) and never reaches the client.

const API = "https://www.googleapis.com/drive/v3/files";
const FILE_FIELDS = "id,name,mimeType,parents,thumbnailLink";

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface DrivePhoto {
  id: string;
  name: string;
}

export type FolderPhotos =
  | { state: "ok"; photos: DrivePhoto[] }
  | { state: "not-configured" | "not-shared" | "error" };

interface DriveFileInfo {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  thumbnailLink?: string;
}

let cachedToken: { value: string; expiresAt: number } | null = null;

function readKey(): ServiceAccountKey | null {
  const raw = process.env.DRIVE_SA_KEY_JSON;
  if (!raw) return null;
  try {
    const key = JSON.parse(raw) as ServiceAccountKey;
    return key.client_email && key.private_key ? key : null;
  } catch {
    return null;
  }
}

export function driveConfigured() {
  return readKey() !== null;
}

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function accessToken(key: ServiceAccountKey) {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt - 60_000 > now) return cachedToken.value;

  const tokenUri = key.token_uri ?? "https://oauth2.googleapis.com/token";
  const issued = Math.floor(now / 1000);
  const unsigned = `${base64url({ alg: "RS256", typ: "JWT" })}.${base64url({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: tokenUri,
    iat: issued,
    exp: issued + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!response.ok) throw new Error(`Drive token request failed: ${response.status}`);
  const body = (await response.json()) as { access_token: string; expires_in?: number };
  cachedToken = { value: body.access_token, expiresAt: now + (body.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

async function authedFetch(url: string) {
  const key = readKey();
  if (!key) throw new Error("Drive is not configured");
  return fetch(url, { headers: { Authorization: `Bearer ${await accessToken(key)}` } });
}

/**
 * The images directly inside a folder, oldest name first. Drive answers an EMPTY list, not an
 * error, for a folder the service account cannot see, so the folder itself is checked first.
 */
export async function listFolderPhotos(folderId: string): Promise<FolderPhotos> {
  if (!driveConfigured()) return { state: "not-configured" };
  try {
    const folder = await authedFetch(`${API}/${folderId}?fields=id&supportsAllDrives=true`);
    if (folder.status === 404) return { state: "not-shared" };
    if (!folder.ok) return { state: "error" };

    const photos: DrivePhoto[] = [];
    let pageToken = "";
    do {
      const params = new URLSearchParams({
        q: `'${folderId}' in parents and trashed = false and mimeType contains 'image/'`,
        fields: "nextPageToken,files(id,name)",
        orderBy: "name",
        pageSize: "200",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const response = await authedFetch(`${API}?${params}`);
      if (!response.ok) return { state: "error" };
      const page = (await response.json()) as { files: DrivePhoto[]; nextPageToken?: string };
      photos.push(...page.files);
      pageToken = page.nextPageToken ?? "";
    } while (pageToken);
    return { state: "ok", photos };
  } catch {
    return { state: "error" };
  }
}

/** A file's type and parent folders, or null when it is missing or not an image. */
export async function getPhotoInfo(fileId: string): Promise<DriveFileInfo | null> {
  if (!driveConfigured()) return null;
  try {
    const response = await authedFetch(
      `${API}/${fileId}?fields=${FILE_FIELDS}&supportsAllDrives=true`
    );
    if (!response.ok) return null;
    const info = (await response.json()) as DriveFileInfo;
    return info.mimeType.startsWith("image/") ? info : null;
  } catch {
    return null;
  }
}

/**
 * The image bytes at a given size, as a Response ready to return. `thumbnailLink` URLs expire, so
 * one is read per request and never stored; a file without one falls back to the original.
 */
export async function fetchPhoto(info: DriveFileInfo, size: DrivePhotoSize) {
  try {
    const upstream = info.thumbnailLink
      ? await fetch(resizeThumbnailLink(info.thumbnailLink, size))
      : await authedFetch(`${API}/${info.id}?alt=media&supportsAllDrives=true`);
    return upstream.ok && upstream.body ? upstream : null;
  } catch {
    return null;
  }
}

/** Test hook: forget the cached token. */
export function resetDriveTokenCache() {
  cachedToken = null;
}
