/**
 * Backfill the ST-uff photo gallery from existing Drive albums.
 *
 * Every subfolder of the group's photo folder is matched to a bucket-list item by title (ignoring
 * case and extra spaces). A match gets its `driveFolderId` set; no match creates a Done item.
 * An album named "Title @ Place - 8th of March 2026" gives the item that title, the date (with its
 * season and year) and a "Where:" note; any other name is the title as is, dated from the earliest
 * photo. Folders with no images are skipped, as is any folder named with --skip.
 *
 * The standard album name is "2026-03-08 Title @ Place". A "description" Google Doc (or description.txt) inside the folder with a
 * "With: A, B" line and a "Notes: ..." line adds both to the item's notes; --people <file.json>
 * ({"<item title>": ["Name", ...]}) overrides the With line.
 *
 * A new item also gets a real hangout, already past: Scheduled on the event date, one stop for the
 * place (no coordinates, so no map), the people from the With line as attendees when a member has
 * exactly that display name (case ignored, never guessed) and as guests otherwise, and a single
 * "Imported from the photo album" entry on its timeline. The dry run prints every name match.
 *
 * A name matches a member by display name only. For a member whose display name is a handle, give
 * --alias "Name=their email" (repeatable); a name with an alias always goes to that member, and a
 * mistyped email stops the run.
 *
 * Dry run by default: prints the plan and changes nothing. Add --apply to write.
 *
 * Usage (the key stays outside the repo; DATABASE_URL comes from .env, so check which database it is):
 *   DRIVE_SA_KEY_FILE=C:/path/key.json DRIVE_FOLDER_ID=<st-uff folder id> \
 *     pnpm backfill:photos --suggester you@example.com [--people people.json] [--skip "Folder name"] \
 *     [--alias "Name=member@example.com"] [--apply]
 */
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { normalizeTitle } from "../src/lib/bucket-list-core";
import {
  backfillNotes,
  backfillSlot,
  matchPeople,
  parseAliases,
  parseEventFolder,
  parseDescription,
  seasonOf,
} from "../src/lib/bucket-list-backfill";
import { logHangoutEvent } from "../src/lib/hangout-events";
import { prisma } from "../src/lib/prisma";

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface DriveFile {
  id: string;
  name: string;
  createdTime?: string;
  imageMediaMetadata?: { time?: string };
}

const apply = process.argv.includes("--apply");
const flagValues = (flag: string) =>
  process.argv.flatMap((arg, i) => (arg === flag ? [process.argv[i + 1]] : []));
const suggesterEmail = flagValues("--suggester")[0];
const skipped = new Set(flagValues("--skip").map((name) => name.toLowerCase()));
const peopleFile = flagValues("--people")[0];
// --alias "Kiara=kiara@example.com": the member whose display name is a handle (repeatable)
const aliases = parseAliases(flagValues("--alias"));
const keyFile = process.env.DRIVE_SA_KEY_FILE;
const rootId = process.env.DRIVE_FOLDER_ID;
if (!keyFile || !rootId || !suggesterEmail?.includes("@")) {
  console.error(
    "Set DRIVE_SA_KEY_FILE and DRIVE_FOLDER_ID, and pass --suggester <email of the user the new items are credited to>."
  );
  process.exit(1);
}

const key = JSON.parse(readFileSync(keyFile, "utf8")) as ServiceAccountKey;
const people = new Map(
  Object.entries(
    peopleFile ? (JSON.parse(readFileSync(peopleFile, "utf8")) as Record<string, string[]>) : {}
  ).map(([title, names]) => [normalizeTitle(title).toLowerCase(), names])
);
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function accessToken() {
  const tokenUri = key.token_uri ?? "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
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
  if (!response.ok) throw new Error(`Token request failed: ${response.status}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

async function list(token: string, parent: string, mime: "folder" | "image"): Promise<DriveFile[]> {
  const kind =
    mime === "folder"
      ? "mimeType = 'application/vnd.google-apps.folder'"
      : "mimeType contains 'image/'";
  const files: DriveFile[] = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: `'${parent}' in parents and trashed = false and ${kind}`,
      fields: "nextPageToken,files(id,name,createdTime,imageMediaMetadata(time))",
      pageSize: "200",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok)
      throw new Error(
        `Drive list failed for ${parent}: ${response.status} ${await response.text()}`
      );
    const page = (await response.json()) as { files: DriveFile[]; nextPageToken?: string };
    files.push(...page.files);
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return files;
}

/** The text of a folder's "description" file (a Google Doc, or a plain description.txt), or "" when it has none. */
async function readDescription(token: string, folder: string): Promise<string> {
  const params = new URLSearchParams({
    q: `'${folder}' in parents and trashed = false and (name = 'description' or name = 'description.txt')`,
    fields: "files(id,mimeType)",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const headers = { Authorization: `Bearer ${token}` };
  const found = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, { headers });
  if (!found.ok) throw new Error(`Drive list failed for ${folder}: ${found.status}`);
  const file = ((await found.json()) as { files: { id: string; mimeType: string }[] }).files[0];
  if (!file) return "";
  const isDoc = file.mimeType === "application/vnd.google-apps.document";
  const url = isDoc
    ? `https://www.googleapis.com/drive/v3/files/${file.id}/export?mimeType=text/plain`
    : `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`;
  const body = await fetch(url, { headers });
  if (!body.ok) throw new Error(`Could not read the description in ${folder}: ${body.status}`);
  return body.text();
}

/** The earliest photo date: EXIF time when Drive has it ("2024:07:14 12:00:00"), else upload time. */
function earliest(photos: DriveFile[]): Date {
  const dates = photos
    .map((photo) => {
      const exif = photo.imageMediaMetadata?.time?.replace(/^(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3");
      const date = new Date(exif ?? photo.createdTime ?? "");
      return Number.isNaN(date.getTime()) ? null : date;
    })
    .filter((date): date is Date => date !== null);
  return new Date(Math.min(...dates.map((date) => date.getTime())));
}

const sameTitle = (a: string, b: string) =>
  normalizeTitle(a).toLowerCase() === normalizeTitle(b).toLowerCase();

async function main() {
  const suggester = await prisma.user.findFirst({
    where: { email: { equals: suggesterEmail, mode: "insensitive" } },
    select: { id: true, name: true },
  });
  if (!suggester) throw new Error(`No user with email ${suggesterEmail}`);

  const token = await accessToken();
  const folders = (await list(token, rootId!, "folder")).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const items = await prisma.bucketItem.findMany({
    select: { id: true, title: true, status: true, driveFolderId: true },
  });
  const users = await prisma.user.findMany({ select: { id: true, name: true, email: true } });
  for (const [alias, email] of aliases) {
    // a mistyped email must stop the run, not quietly turn a member into a guest
    if (!users.some((user) => user.email.toLowerCase() === email)) {
      console.error(`--alias "${alias}": no member has the email ${email}.`);
      process.exit(1);
    }
  }
  const claimed = new Set<string>();

  console.log(
    `${apply ? "APPLY" : "DRY RUN"}: ${folders.length} subfolders, credited to ${suggester.name ?? suggesterEmail}\n`
  );
  let linked = 0;
  let created = 0;

  for (const folder of folders) {
    if (skipped.has(folder.name.toLowerCase())) {
      console.log(`skip   "${folder.name}": named with --skip`);
      continue;
    }
    const event = parseEventFolder(folder.name);
    const photos = await list(token, folder.id, "image");
    if (photos.length === 0) {
      console.log(`skip   "${folder.name}": no images directly inside`);
      continue;
    }
    const match = items.find((item) => sameTitle(item.title, event.title) && !claimed.has(item.id));
    if (match) {
      claimed.add(match.id);
      if (match.driveFolderId === folder.id) {
        console.log(`skip   "${folder.name}": already linked`);
      } else if (match.driveFolderId) {
        console.log(`skip   "${folder.name}": item already has a different folder`);
      } else {
        const note =
          match.status === "DONE"
            ? ""
            : ` (item is ${match.status}; gallery shows once it is Done)`;
        console.log(`link   "${folder.name}" -> existing item, ${photos.length} photos${note}`);
        if (apply) {
          await prisma.bucketItem.update({
            where: { id: match.id },
            data: { driveFolderId: folder.id },
          });
        }
        linked++;
      }
      continue;
    }

    const doneAt = event.date ?? earliest(photos);
    const description = parseDescription(await readDescription(token, folder.id));
    const withWho = people.get(event.title.toLowerCase()) ?? description.people;
    const notes = backfillNotes(event.place, withWho, description.note);
    const when = event.date ? seasonOf(event.date) : { season: null, seasonYear: null };
    const matches = matchPeople(withWho, users, aliases);
    const attendeeIds = [
      ...new Set(matches.flatMap((match) => (match.userId ? [match.userId] : []))),
    ];
    const guests = matches.filter((match) => !match.userId).map((match) => match.name);
    console.log(
      `create "${event.title}": Done ${doneAt.toISOString().slice(0, 10)}${event.date ? "" : " (from photos)"}, ` +
        `${photos.length} photos${notes ? `, notes: ${notes.split("\n").join(" | ")}` : ""}`
    );
    for (const match of matches) {
      console.log(
        `         ${match.name} -> ${
          match.userId
            ? `member ${match.userName}${match.viaAlias ? " (by --alias)" : ""}`
            : match.ambiguous
              ? "guest (two members share that name)"
              : "guest (no member by that name)"
        }`
      );
    }
    if (apply) {
      const hangoutId = await prisma.$transaction(async (tx) => {
        const item = await tx.bucketItem.create({
          data: {
            title: event.title,
            notes,
            ...when,
            status: "DONE",
            doneAt,
            driveFolderId: folder.id,
            suggestedById: suggester.id,
          },
        });
        const hangout = await tx.hangout.create({
          data: {
            title: event.title,
            description: description.note,
            status: "SCHEDULED",
            startSlot: backfillSlot(doneAt),
            bucketItemId: item.id,
            stops: {
              create: {
                position: 0,
                type: "LOCATION",
                title: event.place ?? event.title,
                address: event.place,
                durationMinutes: 60,
              },
            },
            attendees: { create: attendeeIds.map((userId) => ({ userId, status: "GOING" })) },
            guests: { create: guests.map((name) => ({ name })) },
          },
          select: { id: true },
        });
        return hangout.id;
      });
      await logHangoutEvent({
        hangoutId,
        actorId: null,
        kind: "import.album",
        summary: "Imported from the photo album",
        after: { folder: folder.name },
      });
    }
    created++;
  }

  console.log(`\n${apply ? "Applied" : "Would apply"}: ${linked} linked, ${created} created.`);
  if (!apply) console.log("Nothing was changed. Re-run with --apply to write.");
}

main()
  .catch((error) => {
    console.error(String(error instanceof Error ? error.message : error));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
