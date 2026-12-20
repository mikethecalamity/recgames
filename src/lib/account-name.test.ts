import { describe, expect, it } from "vitest";
import { accountFullName, accountName, parseAccountName } from "./account-name";

describe("account name", () => {
  it("needs both parts", () => {
    expect(accountName({ user_metadata: { first_name: "Jamie" } })).toBeNull();
    expect(accountName(null)).toBeNull();
    expect(accountFullName({ user_metadata: { first_name: " Jamie ", last_name: "Quillfeather" } })).toBe("Jamie Quillfeather");
  });
  it("cleans form input", () => {
    expect(parseAccountName("  Jamie  ", "Van  Dorn")).toEqual({ first: "Jamie", last: "Van Dorn" });
    expect(parseAccountName("Jamie", " ")).toEqual({ error: "Enter your first and last name." });
  });
});
