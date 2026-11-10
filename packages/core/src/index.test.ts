import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index";

describe("@backstop/core", () => {
  it("loads", () => {
    expect(PACKAGE_NAME).toBe("@backstop/core");
  });
});
