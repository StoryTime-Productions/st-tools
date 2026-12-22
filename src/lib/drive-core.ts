// Pure Google Drive helpers. No network or env access, so client components can import it.

const FOLDER_ID = /^[A-Za-z0-9_-]{10,128}$/;
const FOLDER_URL =
  /^https:\/\/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/|folderview\?id=)([A-Za-z0-9_-]+)/;

/** The folder ID from a pasted Drive folder link or a bare ID; null when it is neither. */
export function parseDriveFolderId(raw: string): string | null {
  const value = raw.trim();
  const fromUrl = FOLDER_URL.exec(value)?.[1];
  const id = fromUrl ?? value;
  return FOLDER_ID.test(id) ? id : null;
}

/** Drive file IDs share the folder ID alphabet, so a route param can be checked before it reaches Drive. */
export function isDriveId(value: string) {
  return FOLDER_ID.test(value);
}

export type DrivePhotoSize = "thumb" | "full";

export const DRIVE_PHOTO_SIZES: Record<DrivePhotoSize, number> = { thumb: 480, full: 1600 };

/** Drive's `thumbnailLink` ends in `=s220`; swap in the width a view needs. */
export function resizeThumbnailLink(link: string, size: DrivePhotoSize) {
  return link.replace(/=s\d+$/, `=s${DRIVE_PHOTO_SIZES[size]}`);
}

/** Shown when a pasted photos folder is not a Drive folder link; the edit dialog matches on it. */
export const DRIVE_FOLDER_ERROR = "That isn't a Google Drive folder link.";
