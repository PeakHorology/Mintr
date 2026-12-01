import { describe, expect, it } from "vitest";
import { isUiThemePreference, resolveUiTheme } from "@/lib/uiTheme";
import { ipadAppIconName } from "@/lib/ipadFiles";

describe("the Automatic theme", () => {
  it("follows the device when the choice is Automatic", () => {
    expect(resolveUiTheme("auto", true)).toBe("dark");
    expect(resolveUiTheme("auto", false)).toBe("light");
  });

  it("keeps a chosen light or dark whatever the device does", () => {
    expect(resolveUiTheme("light", true)).toBe("light");
    expect(resolveUiTheme("dark", false)).toBe("dark");
  });

  it("knows what can be stored, so anything else counts as no choice", () => {
    expect(isUiThemePreference("auto")).toBe(true);
    expect(isUiThemePreference("light")).toBe(true);
    expect(isUiThemePreference("sepia")).toBe(false);
    expect(isUiThemePreference(null)).toBe(false);
  });
});

describe("the iPad app icon choice", () => {
  it("names the icon sets in the Xcode project, or none for Automatic", () => {
    expect(ipadAppIconName("light")).toBe("AppIcon-Light");
    expect(ipadAppIconName("dark")).toBe("AppIcon-Dark");
    expect(ipadAppIconName("auto")).toBeNull();
  });
});
