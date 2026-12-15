import assert from "node:assert/strict";
import test from "node:test";
import { formatWindow } from "./quota.ts";

const now = Date.parse("2026-01-01T00:00:00Z");
const session = {
  id: "5h",
  resetsAt: "2026-01-01T02:30:00Z",
  windowSeconds: null,
};

test("compares quota used with window elapsed", () => {
  assert.equal(
    formatWindow({ ...session, usedPercent: 62 }, now),
    "5h 62% used (12pp ahead) · resets in 2h 30m",
  );
  assert.equal(
    formatWindow({ ...session, usedPercent: 30 }, now),
    "5h 30% used (20pp behind) · resets in 2h 30m",
  );
  assert.equal(
    formatWindow({ ...session, usedPercent: 50 }, now),
    "5h 50% used (on pace) · resets in 2h 30m",
  );
});

test("uses the reported window length and omits pace without a valid reset", () => {
  const weekly = {
    id: "weekly",
    usedPercent: 55,
    windowSeconds: 604800,
    resetsAt: "2026-01-04T12:00:00Z",
  };
  assert.equal(
    formatWindow(weekly, now),
    "7d 55% used (5pp ahead) · resets in 3d 12h",
  );
  assert.equal(formatWindow({ ...weekly, resetsAt: null }, now), "7d 55% used");
  assert.equal(
    formatWindow({ ...weekly, resetsAt: "2025-12-31T23:59:00Z" }, now),
    "7d 55% used",
  );
});
