import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PLANES_LANDING_REVALIDATE_SECONDS,
  PRUEBA_PRO_LANDING_REVALIDATE_SECONDS,
  VIDEOS_LANDING_REVALIDATE_SECONDS,
} from "../src/lib/landingCacheConfig.ts";

/**
 * TTL de la landing (M3): planes 5 min, videos 10 min. Sin `revalidateTag`;
 * la landing sigue dinámica y el cache es server-side.
 */

test("los TTL de landing son los acordados", () => {
  assert.equal(PLANES_LANDING_REVALIDATE_SECONDS, 300);
  assert.equal(VIDEOS_LANDING_REVALIDATE_SECONDS, 600);
  assert.equal(PRUEBA_PRO_LANDING_REVALIDATE_SECONDS, 60);
});
