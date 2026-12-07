import { describe, expect, it } from "vitest";
import { greetingFor, hourIn } from "@/lib/time";
import { paginate, tableParams } from "@/server/table";

describe("greeting", () => {
  it("uses the company time zone", () => {
    // 2026-12-07 03:30 UTC is 22:30 on Dec 6 in New York (EST, UTC-5)
    expect(hourIn("America/New_York", new Date("2026-12-07T03:30:00Z"))).toBe(22);
    expect(greetingFor(22)).toBe("Good evening");
  });
  it("has the agreed boundaries", () => {
    expect(greetingFor(4)).toBe("Good evening");
    expect(greetingFor(5)).toBe("Good morning");
    expect(greetingFor(11)).toBe("Good morning");
    expect(greetingFor(12)).toBe("Good afternoon");
    expect(greetingFor(16)).toBe("Good afternoon");
    expect(greetingFor(17)).toBe("Good evening");
  });
});

describe("table params", () => {
  const schema = tableParams(["name", "email"] as const, "name");
  it("rejects unknown sort columns and odd page sizes", () => {
    const p = schema.parse({ sort: "-passwordHash", per_page: "999", page: "-3", search: "  jo " });
    expect(p.sort).toEqual({ col: "name", desc: false, raw: "name" });
    expect(p.per_page).toBe(15);
    expect(p.page).toBe(1);
    expect(p.search).toBe("jo");
  });
  it("reads descending sorts", () => {
    expect(schema.parse({ sort: "-email" }).sort).toEqual({ col: "email", desc: true, raw: "-email" });
  });
  it("paginates", () => {
    expect(paginate([1, 2], 12, 2, 10)).toMatchObject({ from: 11, to: 12, lastPage: 2 });
    expect(paginate([], 0, 1, 10)).toMatchObject({ from: 0, to: 0, lastPage: 1 });
  });
});
