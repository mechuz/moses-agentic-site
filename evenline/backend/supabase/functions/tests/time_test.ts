import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  addDaysISO,
  inLocalWindow,
  isOpen,
  isQuietHours,
  localDateISO,
  weekdayOfISO,
  zonedParts,
  zonedToUtc,
} from "../_shared/time.ts";

Deno.test("zonedToUtc handles standard and daylight time", () => {
  assertEquals(
    zonedToUtc(2026, 1, 15, 10, 0, "America/New_York").toISOString(),
    "2026-01-15T15:00:00.000Z",
  );
  assertEquals(
    zonedToUtc(2026, 7, 15, 10, 0, "America/New_York").toISOString(),
    "2026-07-15T14:00:00.000Z",
  );
  assertEquals(
    zonedToUtc(2026, 7, 15, 10, 0, "America/Phoenix").toISOString(),
    "2026-07-15T17:00:00.000Z",
  ); // no DST
  // Day after the spring-forward change (2026-03-08 in the US)
  assertEquals(
    zonedToUtc(2026, 3, 9, 9, 30, "America/Chicago").toISOString(),
    "2026-03-09T14:30:00.000Z",
  );
});

Deno.test("zoned parts and dates", () => {
  const d = new Date("2026-12-07T03:30:00Z"); // 22:30 Dec 6 in New York
  const z = zonedParts(d, "America/New_York");
  assertEquals([z.year, z.month, z.day, z.hour, z.minute, z.weekday], [
    2026,
    12,
    6,
    22,
    30,
    "sun",
  ]);
  assertEquals(localDateISO(d, "America/New_York"), "2026-12-06");
  assertEquals(weekdayOfISO("2026-12-08"), "tue");
  assertEquals(addDaysISO("2026-12-31", 1), "2027-01-01");
});

Deno.test("windows, business hours and TCPA quiet hours", () => {
  const tz = "America/New_York";
  const at = (iso: string) => new Date(iso);
  assert(inLocalWindow(at("2026-12-07T01:00:00Z"), tz, "19:00", "07:00")); // 20:00 local, overnight window
  assert(!inLocalWindow(at("2026-12-07T17:00:00Z"), tz, "19:00", "07:00")); // 12:00 local
  const hours = { mon: ["08:00", "17:00"] as [string, string], sun: null };
  assert(isOpen(at("2026-12-07T15:00:00Z"), tz, hours)); // Mon 10:00
  assert(!isOpen(at("2026-12-06T15:00:00Z"), tz, hours)); // Sun
  assert(isQuietHours(at("2026-12-07T03:00:00Z"), tz)); // 22:00 local
  assert(!isQuietHours(at("2026-12-07T15:00:00Z"), tz)); // 10:00 local
  assert(isQuietHours(at("2026-12-07T12:59:00Z"), tz)); // 07:59 local
});
