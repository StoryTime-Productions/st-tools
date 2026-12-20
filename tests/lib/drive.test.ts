import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isDriveId, parseDriveFolderId, resizeThumbnailLink } from "@/lib/drive-core";

const FOLDER = "1AbCdEfGhIjKlMnOpQrStUvWx";

describe("drive-core", () => {
  it("reads a folder ID from links and bare IDs", () => {
    expect(parseDriveFolderId(FOLDER)).toBe(FOLDER);
    expect(parseDriveFolderId(`  ${FOLDER}  `)).toBe(FOLDER);
    expect(parseDriveFolderId(`https://drive.google.com/drive/folders/${FOLDER}?usp=sharing`)).toBe(
      FOLDER
    );
    expect(parseDriveFolderId(`https://drive.google.com/drive/u/1/folders/${FOLDER}`)).toBe(FOLDER);
    expect(parseDriveFolderId(`https://drive.google.com/folderview?id=${FOLDER}`)).toBe(FOLDER);
  });

  it("refuses anything else", () => {
    expect(parseDriveFolderId("")).toBeNull();
    expect(parseDriveFolderId("short")).toBeNull();
    expect(parseDriveFolderId("https://example.com/folders/" + FOLDER)).toBeNull();
    expect(parseDriveFolderId("not a folder!!")).toBeNull();
    expect(isDriveId(FOLDER)).toBe(true);
    expect(isDriveId("../etc/passwd")).toBe(false);
  });

  it("swaps the thumbnail width", () => {
    expect(resizeThumbnailLink("https://x.test/a=s220", "thumb")).toBe("https://x.test/a=s480");
    expect(resizeThumbnailLink("https://x.test/a=s220", "full")).toBe("https://x.test/a=s1600");
    expect(resizeThumbnailLink("https://x.test/a", "full")).toBe("https://x.test/a");
  });
});

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const KEY = JSON.stringify({
  client_email: "sa@x.iam.gserviceaccount.com",
  private_key: privateKey,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function load(env: string | null = KEY) {
  vi.resetModules();
  if (env === null) delete process.env.DRIVE_SA_KEY_JSON;
  else process.env.DRIVE_SA_KEY_JSON = env;
  return import("@/lib/drive");
}

describe("drive", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.DRIVE_SA_KEY_JSON;
  });

  /** Token first, then whatever the test queues for the Drive calls. */
  function queue(...responses: Array<Response | Error>) {
    fetchMock.mockResolvedValueOnce(json({ access_token: "tok", expires_in: 3600 }));
    for (const response of responses) {
      if (response instanceof Error) fetchMock.mockRejectedValueOnce(response);
      else fetchMock.mockResolvedValueOnce(response);
    }
  }

  it("is not configured without a usable key", async () => {
    for (const env of [null, "", "not json", JSON.stringify({ client_email: "a" })]) {
      const drive = await load(env);
      expect(drive.driveConfigured()).toBe(false);
      expect(await drive.listFolderPhotos(FOLDER)).toEqual({ state: "not-configured" });
      expect(await drive.getPhotoInfo("f".repeat(12))).toBeNull();
    }
  });

  it("lists photos across pages and reuses the token", async () => {
    const drive = await load();
    drive.resetDriveTokenCache();
    queue(
      json({ id: FOLDER }),
      json({ files: [{ id: "a", name: "1.jpg" }], nextPageToken: "next" }),
      json({ files: [{ id: "b", name: "2.jpg" }] })
    );
    expect(await drive.listFolderPhotos(FOLDER)).toEqual({
      state: "ok",
      photos: [
        { id: "a", name: "1.jpg" },
        { id: "b", name: "2.jpg" },
      ],
    });
    const tokenCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("oauth2"));
    expect(tokenCalls).toHaveLength(1);
    const listCall = String(fetchMock.mock.calls[3][0]);
    expect(listCall).toContain("pageToken=next");
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer tok");

    // a second call within the token's life does not ask for another
    fetchMock
      .mockResolvedValueOnce(json({ id: FOLDER }))
      .mockResolvedValueOnce(json({ files: [] }));
    expect(await drive.listFolderPhotos(FOLDER)).toEqual({ state: "ok", photos: [] });
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("oauth2"))).toHaveLength(1);
  });

  it("tells a folder that is not shared from other failures", async () => {
    const drive = await load();
    queue(json({}, 404));
    expect(await drive.listFolderPhotos(FOLDER)).toEqual({ state: "not-shared" });
    queue(json({}, 500));
    expect(await drive.listFolderPhotos(FOLDER)).toEqual({ state: "error" });
    queue(json({ id: FOLDER }), json({}, 500));
    expect(await drive.listFolderPhotos(FOLDER)).toEqual({ state: "error" });
    queue(new Error("offline"));
    expect(await drive.listFolderPhotos(FOLDER)).toEqual({ state: "error" });
  });

  it("errors when the token request fails", async () => {
    const drive = await load();
    drive.resetDriveTokenCache();
    fetchMock.mockResolvedValueOnce(json({}, 401));
    expect(await drive.listFolderPhotos(FOLDER)).toEqual({ state: "error" });
  });

  it("returns info only for images", async () => {
    const drive = await load();
    queue(json({ id: "a", name: "a.jpg", mimeType: "image/jpeg", parents: [FOLDER] }));
    expect(await drive.getPhotoInfo("a".repeat(12))).toMatchObject({ id: "a" });
    queue(json({ id: "a", name: "a.pdf", mimeType: "application/pdf" }));
    expect(await drive.getPhotoInfo("a".repeat(12))).toBeNull();
    queue(json({}, 404));
    expect(await drive.getPhotoInfo("a".repeat(12))).toBeNull();
    queue(new Error("offline"));
    expect(await drive.getPhotoInfo("a".repeat(12))).toBeNull();
  });

  it("fetches a resized thumbnail, or the original without one", async () => {
    const drive = await load();
    const info = { id: "a", name: "a.jpg", mimeType: "image/jpeg" };

    fetchMock.mockResolvedValueOnce(new Response("img"));
    const resized = await drive.fetchPhoto(
      { ...info, thumbnailLink: "https://t.test/x=s220" },
      "full"
    );
    expect(resized?.ok).toBe(true);
    expect(fetchMock).toHaveBeenLastCalledWith("https://t.test/x=s1600");

    queue(new Response("orig"));
    const original = await drive.fetchPhoto(info, "thumb");
    expect(original?.ok).toBe(true);
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain("alt=media");

    fetchMock.mockResolvedValueOnce(new Response("no", { status: 403 }));
    expect(
      await drive.fetchPhoto({ ...info, thumbnailLink: "https://t.test/x=s220" }, "thumb")
    ).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(
      await drive.fetchPhoto({ ...info, thumbnailLink: "https://t.test/x=s220" }, "thumb")
    ).toBeNull();
  });

  it("creates a shared event folder", async () => {
    const drive = await load();
    drive.resetDriveTokenCache();
    queue(
      json({ id: "new1", webViewLink: "https://drive.google.com/drive/folders/new1" }),
      json({})
    );
    expect(await drive.createEventFolder(FOLDER, "2026-12-19 Sauce @ Place")).toEqual({
      id: "new1",
      link: "https://drive.google.com/drive/folders/new1",
    });
    const [createUrl, createInit] = fetchMock.mock.calls[1];
    expect(String(createUrl)).toContain("supportsAllDrives=true");
    expect(createInit.method).toBe("POST");
    expect(JSON.parse(createInit.body)).toEqual({
      name: "2026-12-19 Sauce @ Place",
      mimeType: "application/vnd.google-apps.folder",
      parents: [FOLDER],
    });
    expect(createInit.headers.Authorization).toBe("Bearer tok");
    const [shareUrl, shareInit] = fetchMock.mock.calls[2];
    expect(String(shareUrl)).toContain("/new1/permissions");
    expect(JSON.parse(shareInit.body)).toEqual({ type: "anyone", role: "writer" });
  });

  it("builds the link itself when Drive omits it", async () => {
    const drive = await load();
    queue(json({ id: "new2" }), json({}));
    expect(await drive.createEventFolder(FOLDER, "x")).toEqual({
      id: "new2",
      link: "https://drive.google.com/drive/folders/new2",
    });
  });

  it("deletes a folder it could not share, and fails soft", async () => {
    const drive = await load();
    queue(json({ id: "new3" }), json({}, 403), new Response(null, { status: 204 }));
    expect(await drive.createEventFolder(FOLDER, "x")).toBeNull();
    const del = fetchMock.mock.calls.at(-1)!;
    expect(del[1].method).toBe("DELETE");
    expect(String(del[0])).toContain("/new3?");

    queue(json({}, 403));
    expect(await drive.createEventFolder(FOLDER, "x")).toBeNull();
    queue(new Error("offline"));
    expect(await drive.createEventFolder(FOLDER, "x")).toBeNull();
    const off = await load(null);
    expect(await off.createEventFolder(FOLDER, "x")).toBeNull();
  });

  it("deletes a folder and reports whether Drive accepted it", async () => {
    const drive = await load();
    queue(new Response(null, { status: 204 }));
    expect(await drive.deleteFolder("new4")).toBe(true);
    fetchMock.mockResolvedValueOnce(json({}, 403));
    expect(await drive.deleteFolder("new4")).toBe(false);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await drive.deleteFolder("new4")).toBe(false);
    expect(await (await load(null)).deleteFolder("new4")).toBe(false);
  });
  it("renames a folder only when the name differs", async () => {
    const drive = await load();
    drive.resetDriveTokenCache();
    queue(json({ name: "Dinner" }), json({ id: FOLDER }));
    expect(await drive.renameFolder(FOLDER, "Winter Dinner")).toBe("renamed");
    const patch = fetchMock.mock.calls[2];
    expect(patch[1].method).toBe("PATCH");
    expect(JSON.parse(patch[1].body)).toEqual({ name: "Winter Dinner" });

    fetchMock.mockResolvedValueOnce(json({ name: "Winter Dinner" }));
    expect(await drive.renameFolder(FOLDER, "Winter Dinner")).toBe("same");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("reports a gone folder as missing and other trouble as failed", async () => {
    const drive = await load();
    drive.resetDriveTokenCache();
    queue(json({}, 404));
    expect(await drive.renameFolder(FOLDER, "x")).toBe("missing");
    fetchMock.mockResolvedValueOnce(json({ name: "x", trashed: true }));
    expect(await drive.renameFolder(FOLDER, "y")).toBe("missing");
    fetchMock.mockResolvedValueOnce(json({}, 500));
    expect(await drive.renameFolder(FOLDER, "y")).toBe("failed");
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await drive.renameFolder(FOLDER, "y")).toBe("failed");
  });
});
