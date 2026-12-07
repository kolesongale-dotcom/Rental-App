import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { localStorage } from "@/lib/storage";

describe("local storage driver", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rentals-storage-"));
  afterAll(() => rm(dir, { recursive: true, force: true }));
  const s = localStorage(dir);

  it("round-trips bytes and deletes", async () => {
    await s.put("leases/abc/file.pdf", new Uint8Array([1, 2, 3]), "application/pdf");
    expect(await s.get("leases/abc/file.pdf")).toEqual(new Uint8Array([1, 2, 3]));
    await s.delete("leases/abc/file.pdf");
    expect(await s.get("leases/abc/file.pdf")).toBeNull();
  });

  it("refuses keys that escape the root", async () => {
    await expect(s.put("../evil.txt", new Uint8Array(), "text/plain")).rejects.toThrow();
    await expect(s.get("/etc/passwd")).rejects.toThrow();
    await expect(s.put("a/../../b", new Uint8Array(), "text/plain")).rejects.toThrow();
  });
});
