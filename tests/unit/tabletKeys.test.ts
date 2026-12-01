import { describe, expect, it } from "vitest";
import { completeNumber } from "@/lib/tabletKeys";
import { padKeyResult, padStepResult, type PadKey } from "@/lib/tabletNumberPad";
import { safeShareName } from "@/lib/ipadFiles";

/** Types a run of keys into a box that starts with `start` selected, as tapping it leaves it. */
function typed(start: string, keys: PadKey[]): string {
  let value = start;
  keys.forEach((key, index) => {
    value = padKeyResult(value, key, index === 0);
  });
  return value;
}

describe("Mintr's number pad on iPad", () => {
  it("starts a new number with the first key, then adds to it", () => {
    expect(typed("20.00", ["3"])).toBe("3");
    expect(typed("20.00", ["3", "5", ".", "5"])).toBe("35.5");
  });

  it("allows one decimal point, and reads a bare point as 0.", () => {
    expect(typed("20.00", ["."])).toBe("0.");
    expect(typed("", ["1", ".", "2", ".", "5"])).toBe("1.25");
  });

  it("does not stack a leading zero", () => {
    expect(typed("20.00", ["0", "5"])).toBe("5");
    expect(typed("20.00", ["0", ".", "5"])).toBe("0.5");
  });

  it("deletes the last digit, or the whole old number when nothing was typed yet", () => {
    expect(padKeyResult("36.5", "back", false)).toBe("36.");
    expect(padKeyResult("20.00", "back", true)).toBe("");
    expect(padKeyResult("36.5", "clear", false)).toBe("");
  });

  it("flips between negative and positive without losing the number", () => {
    expect(padKeyResult("12.5", "sign", true)).toBe("-12.5");
    expect(padKeyResult("-12.5", "sign", false)).toBe("12.5");
    expect(typed("", ["sign", "0", "5"])).toBe("-5");
  });

  it("steps up and down, keeping the decimals that were showing", () => {
    expect(padStepResult("20.00", 1)).toBe("21.00");
    expect(padStepResult("0.50", -1)).toBe("-0.50");
    expect(padStepResult("36.5", 1, 0.25)).toBe("36.75");
    expect(padStepResult("5", -1)).toBe("4");
  });

  it("leaves anything that is not a plain number alone when stepping", () => {
    expect(padStepResult("", 1)).toBe("");
    expect(padStepResult("width / 2", 1)).toBe("width / 2");
  });

  it("knows a half-typed number from a whole one", () => {
    expect(completeNumber("2.5")).toBe(true);
    expect(completeNumber("-3")).toBe(true);
    expect(completeNumber(".5")).toBe(true);
    expect(completeNumber("2.")).toBe(false);
    expect(completeNumber("-")).toBe(false);
    expect(completeNumber("")).toBe(false);
  });
});

describe("files sent to the iPad's share sheet", () => {
  it("keep their name, minus characters Files won't take", () => {
    expect(safeShareName("Box.stl")).toBe("Box.stl");
    expect(safeShareName("Lid: v2/final.3mf")).toBe("Lid- v2-final.3mf");
    expect(safeShareName("  ")).toBe("Mintr file");
  });
});
