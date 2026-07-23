import { rmSync } from "node:fs";
import { resolve } from "node:path";

import { E2E_ENV } from "../../playwright.config";

export default function globalTeardown() {
  rmSync(resolve(process.cwd(), E2E_ENV.SQLITE_PATH), { force: true });
  rmSync(resolve(process.cwd(), E2E_ENV.NEXT_DIST_DIR), {
    recursive: true,
    force: true,
  });
}
