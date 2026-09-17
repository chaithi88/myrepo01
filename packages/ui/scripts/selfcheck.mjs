import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ACTION_LIFECYCLE,
  BRAND_STATUS,
  CRITICAL_SCREENS,
  OPERATING_MODES,
  SCREEN_STATES,
  STAFF_ROLES,
  cssVarsForScreenState,
  screenStateVisuals,
  tokens,
} from "../dist/index.js";

describe("@rideguard/ui tokens", () => {
  it("exposes exactly Standard and Enhanced modes", () => {
    assert.deepEqual([...OPERATING_MODES], ["standard", "enhanced"]);
  });

  it("keeps staff roles separate from modes", () => {
    assert.ok(STAFF_ROLES.includes("classroom_teacher"));
    assert.ok(STAFF_ROLES.includes("pickup_staff"));
    assert.equal(OPERATING_MODES.includes("classroom"), false);
  });

  it("defines six screen states with icon and label", () => {
    assert.deepEqual([...SCREEN_STATES], [
      "normal",
      "stale",
      "error",
      "denied",
      "offline",
      "loading",
    ]);
    for (const state of SCREEN_STATES) {
      const visual = screenStateVisuals[state];
      assert.ok(visual.icon.length > 0);
      assert.ok(visual.label.length > 0);
    }
  });

  it("lists wave-1 critical screens", () => {
    assert.deepEqual([...CRITICAL_SCREENS], [
      "rcc-live",
      "teacher-classroom-staging",
      "handoff-confirmation",
    ]);
  });

  it("labels RideGuard Kit brand from Master Reference pack", () => {
    assert.match(BRAND_STATUS, /RideGuard Kit/);
    assert.match(BRAND_STATUS, /Safelane/);
    assert.equal(tokens.color.brand.primary.toLowerCase(), "#001c49");
    assert.equal(tokens.color.brand.secondary.toLowerCase(), "#008b8b");
  });

  it("forbids pickup-bay UI flag", () => {
    assert.equal(tokens.layout.noPickupBayUi, true);
  });

  it("distinguishes action lifecycle stages", () => {
    assert.deepEqual([...ACTION_LIFECYCLE], [
      "pending",
      "committed",
      "failed",
      "physical",
    ]);
  });

  it("maps screen states to CSS variables", () => {
    assert.equal(cssVarsForScreenState("denied").fg, "var(--rg-color-state-denied-fg)");
  });
});
