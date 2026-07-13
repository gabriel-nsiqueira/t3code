import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  resolveServerBackedAppDisplayName,
  resolveServerBackedAppStageLabel,
} from "./branding.logic";

const originalWindow = globalThis.window;

afterEach(() => {
  vi.resetModules();

  if (originalWindow === undefined) {
    Reflect.deleteProperty(globalThis, "window");
    return;
  }

  globalThis.window = originalWindow;
});

describe("branding", () => {
  it("uses injected desktop branding when available", async () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        desktopBridge: {
          getAppBranding: () => ({
            baseName: "T3Code",
            stageLabel: "Fork Nightly",
            displayName: "T3Code (Fork Nightly)",
          }),
        },
      },
    });

    const branding = await import("./branding");

    expect(branding.APP_BASE_NAME).toBe("T3Code");
    expect(branding.APP_STAGE_LABEL).toBe("Fork Nightly");
    expect(branding.APP_DISPLAY_NAME).toBe("T3Code (Fork Nightly)");
  });

  it("normalizes hosted app channel metadata", async () => {
    vi.stubEnv("VITE_HOSTED_APP_CHANNEL", "nightly");

    const branding = await import("./branding");

    expect(branding.HOSTED_APP_CHANNEL).toBe("nightly");
    expect(branding.HOSTED_APP_CHANNEL_LABEL).toBe("Fork Nightly");
    expect(branding.APP_STAGE_LABEL).toBe("Fork Nightly");
    expect(branding.APP_DISPLAY_NAME).toBe("T3Code (Fork Nightly)");
  });

  it("ignores unknown hosted app channels", async () => {
    vi.stubEnv("VITE_HOSTED_APP_CHANNEL", "preview");

    const branding = await import("./branding");

    expect(branding.HOSTED_APP_CHANNEL).toBeNull();
    expect(branding.HOSTED_APP_CHANNEL_LABEL).toBeNull();
  });
});

describe("branding logic", () => {
  it("returns Fork Nightly for nightly primary server versions", () => {
    expect(
      resolveServerBackedAppStageLabel({
        primaryServerVersion: "0.0.28-nightly.20260616.12",
        fallbackStageLabel: "Fork",
      }),
    ).toBe("Fork Nightly");
  });

  it("updates the display name for nightly primary server versions", () => {
    expect(
      resolveServerBackedAppDisplayName({
        baseName: "T3Code",
        fallbackDisplayName: "T3Code (Fork)",
        fallbackStageLabel: "Fork",
        primaryServerVersion: "0.0.28-nightly.20260616.12",
      }),
    ).toBe("T3Code (Fork Nightly)");
  });

  it("keeps the fallback display name for stable primary server versions", () => {
    expect(
      resolveServerBackedAppDisplayName({
        baseName: "T3Code",
        fallbackDisplayName: "T3Code (Fork)",
        fallbackStageLabel: "Fork",
        primaryServerVersion: "0.0.27",
      }),
    ).toBe("T3Code (Fork)");
  });

  it("keeps the fallback display name for malformed nightly primary server versions", () => {
    expect(
      resolveServerBackedAppDisplayName({
        baseName: "T3Code",
        fallbackDisplayName: "T3Code (Fork)",
        fallbackStageLabel: "Fork",
        primaryServerVersion: "0.0.28-nightly.20260616",
      }),
    ).toBe("T3Code (Fork)");
  });
});
