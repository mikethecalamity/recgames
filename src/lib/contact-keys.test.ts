import { describe, expect, it } from "vitest";
import { contactClashes, emailKey, phoneKey } from "./contact-keys";

describe("contact keys", () => {
  it("normalizes", () => {
    expect(emailKey(" A@B.com ")).toBe("a@b.com");
    expect(phoneKey("+1 (555) 123-4567")).toBe("5551234567");
    expect(phoneKey("555.123.4567")).toBe("5551234567");
    expect(phoneKey("")).toBeNull();
  });
  it("finds clashes in the file and with other players", () => {
    const others = [{ slug: "amy", name: "Amy", email: "amy@x.com", phone: "555-000-1111" }];
    const file = [
      { slug: "bob", name: "Bob", email: "AMY@x.com", phone: null },
      { slug: "cal", name: "Cal", email: "cal@x.com", phone: "5550001111" },
      { slug: "dee", name: "Dee", email: "cal@x.com ", phone: null },
    ];
    const p = contactClashes(file, others);
    expect(p).toHaveLength(3);
    expect(p[0]).toMatch(/Bob has the same email as Amy/);
    expect(p.some((x) => /Dee has the same email as Cal/.test(x))).toBe(true);
    expect(p.some((x) => /Cal has the same phone number as Amy/.test(x))).toBe(true);
  });
});
