/** D-091: the company's name and contact details, edited in Admin → Company. */
import { beforeAll, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ForbiddenError, type StaffContext } from "@/lib/permissions/context";
import { getCompanyDetails, saveCompanyDetails } from "@/server/company-details";
import { siteCompany } from "@/server/stay/site";
import { buildWorld, signIn } from "../support/fixtures";

let owner: StaffContext;
let managerA: StaffContext;

beforeAll(async () => {
  const w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
});

it("needs company settings permission", async () => {
  await expect(getCompanyDetails(managerA)).rejects.toBeInstanceOf(ForbiddenError);
  await expect(saveCompanyDetails(managerA, { name: "Mine now" })).rejects.toBeInstanceOf(ForbiddenError);
});

it("saves the details, tidies them, and public pages use them", async () => {
  await saveCompanyDetails(owner, { name: " Hill Homes ", phone: "215.555.0142", email: " Office@Example.com ", address1: "1 Main St", city: "Lancaster", state: "PA", zip: "17603", legalName: "", guestSiteName: "" });
  expect(await getCompanyDetails(owner)).toEqual({ name: "Hill Homes", legalName: null, guestSiteName: null, phone: "(215) 555-0142", email: "office@example.com", address1: "1 Main St", address2: null, city: "Lancaster", state: "PA", zip: "17603" });
  expect(await siteCompany()).toMatchObject({ name: "Hill Homes", phone: "(215) 555-0142", email: "office@example.com" });
  const log = await db.auditLog.findFirstOrThrow({ where: { companyId: owner.companyId, action: "company.update" } });
  expect(JSON.stringify(log.meta)).toContain("phone");
});

it("keeps other countries' numbers as typed, and a blank field clears it", async () => {
  await saveCompanyDetails(owner, { name: "Hill Homes", phone: "+44 20 7946 0958", email: "", state: "", zip: "" });
  expect(await getCompanyDetails(owner)).toMatchObject({ phone: "+44 20 7946 0958", email: null, state: null, zip: null });
});

it("refuses a missing name and details that can't be right", async () => {
  await expect(saveCompanyDetails(owner, { name: " " })).rejects.toThrow(/name/);
  await expect(saveCompanyDetails(owner, { name: "X", phone: "call me" })).rejects.toThrow(/phone/);
  await expect(saveCompanyDetails(owner, { name: "X", email: "nope" })).rejects.toThrow(/email/);
  await expect(saveCompanyDetails(owner, { name: "X", zip: "12" })).rejects.toThrow(/ZIP/);
});
