import test from "node:test";
import assert from "node:assert/strict";
import {
  isStaleModuleError,
  shouldAttemptStaleReload,
  STALE_RELOAD_COOLDOWN_MS,
  STALE_RELOAD_STORAGE_KEY,
  type StorageLike,
} from "./route-error-recovery";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test("isStaleModuleError detects Safari, Chrome, Firefox, and chunk preload failures", () => {
  assert.equal(isStaleModuleError(new TypeError("Importing a module script failed.")), true);
  assert.equal(
    isStaleModuleError(new TypeError("Failed to fetch dynamically imported module: https://app.example/assets/blocks-123.js")),
    true,
  );
  assert.equal(
    isStaleModuleError(new Error("error loading dynamically imported module: https://app.example/a.js")),
    true,
  );
  assert.equal(isStaleModuleError(new Error("Loading chunk 42 failed.")), true);
  assert.equal(isStaleModuleError(new Error("Unable to preload CSS for /assets/app.css")), true);
  assert.equal(
    isStaleModuleError(new Error("Wrapper error", { cause: new TypeError("Importing a module script failed.") })),
    true,
  );
});

test("isStaleModuleError returns false for regular application errors", () => {
  assert.equal(isStaleModuleError(new Error("Cannot read properties of undefined")), false);
  assert.equal(isStaleModuleError(new Error("Network request timed out")), false);
  assert.equal(isStaleModuleError(null), false);
  assert.equal(isStaleModuleError("unexpected failure"), false);
});

test("shouldAttemptStaleReload enforces cooldown window and handles missing or throwing storage", () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;

  assert.equal(shouldAttemptStaleReload(storage, t0), true);
  assert.equal(storage.getItem(STALE_RELOAD_STORAGE_KEY), String(t0));

  // Within cooldown -> suppressed
  assert.equal(shouldAttemptStaleReload(storage, t0 + 1_000), false);
  assert.equal(shouldAttemptStaleReload(storage, t0 + STALE_RELOAD_COOLDOWN_MS - 1), false);

  // After cooldown -> allowed again
  assert.equal(shouldAttemptStaleReload(storage, t0 + STALE_RELOAD_COOLDOWN_MS), true);
  assert.equal(storage.getItem(STALE_RELOAD_STORAGE_KEY), String(t0 + STALE_RELOAD_COOLDOWN_MS));

  // Missing or failing storage -> never loops
  assert.equal(shouldAttemptStaleReload(null, t0), false);
  assert.equal(
    shouldAttemptStaleReload(
      {
        getItem() {
          throw new Error("SecurityError");
        },
        setItem() {},
      },
      t0,
    ),
    false,
  );
});
