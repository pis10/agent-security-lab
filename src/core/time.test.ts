import assert from "node:assert/strict";
import test from "node:test";
import { formatBeijingTime } from "../lib/time.ts";

test("北京时间跨日按 UTC+8 格式化，不随部署机器时区变化", () => {
  const previous = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/Los_Angeles", "Asia/Shanghai"]) {
      process.env.TZ = zone;
      assert.equal(formatBeijingTime(Date.parse("2026-11-13T15:59:59Z") / 1000), "2026-11-13 23:59:59");
      assert.equal(formatBeijingTime(Date.parse("2026-11-13T16:00:00Z") / 1000), "2026-11-14 00:00:00");
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
