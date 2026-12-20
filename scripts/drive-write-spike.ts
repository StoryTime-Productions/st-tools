/**
 * Drive write spike: can the service account create, share and delete an event folder?
 *
 * Usage (never commit the key file; it stays outside the repo):
 *   DRIVE_SA_KEY_FILE=C:/path/to/key.json DRIVE_FOLDER_ID=<st-uff folder id> pnpm tsx scripts/drive-write-spike.ts [--keep]
 *
 * Creates "spike-delete-me" under the folder, shares it with anyone-with-the-link as writer, prints
 * the link, then deletes it again unless --keep is given (so you can test a real upload). Never
 * prints the key or the access token.
 */
import { readFileSync } from "node:fs";

const keyFile = process.env.DRIVE_SA_KEY_FILE;
const parentId = process.env.DRIVE_FOLDER_ID;
if (!keyFile || !parentId) {
  console.error("Set DRIVE_SA_KEY_FILE (path to the service account JSON) and DRIVE_FOLDER_ID.");
  process.exit(1);
}
// drive.ts reads the key from this env var, so the spike exercises the real code path.
process.env.DRIVE_SA_KEY_JSON = readFileSync(keyFile, "utf8");

async function main() {
  const { createEventFolder } = await import("../src/lib/drive");
  const folder = await createEventFolder(parentId!, "spike-delete-me");
  if (!folder) {
    console.error("Create or share failed (see the Drive scope and the service account's role).");
    process.exit(1);
  }
  console.log(`created ${folder.id}\n${folder.link}`);
  if (process.argv.includes("--keep")) {
    console.log("kept; delete it by hand when you are done.");
    return;
  }
  const { deleteFolder } = await import("../src/lib/drive");
  console.log((await deleteFolder(folder.id)) ? "deleted" : "DELETE FAILED, remove it by hand");
}

void main();
