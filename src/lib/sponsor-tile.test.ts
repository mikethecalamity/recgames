import { describe, expect, it } from "vitest";
import { contentBox, tileFor } from "./sponsor-tile";

/** n pixels of one color, plus `clear` fully transparent ones */
function px(rgba: [number, number, number, number], n: number, clear = 0) {
  const out = new Uint8ClampedArray((n + clear) * 4);
  for (let i = 0; i < n; i++) out.set(rgba, i * 4);
  return out;
}

describe("tileFor", () => {
  it("puts white logos on a dark tile", () => {
    expect(tileFor(px([255, 255, 255, 255], 30, 70))).toBe("dark");
  });
  it("puts black and colorful logos on a light tile", () => {
    expect(tileFor(px([0, 0, 0, 255], 30, 70))).toBe("light");
    expect(tileFor(px([16, 120, 220, 255], 30, 70))).toBe("light");
  });
  it("logos with their own background get a light tile", () => {
    expect(tileFor(px([255, 255, 255, 255], 100))).toBe("light");
  });
  it("empty images get a light tile", () => {
    expect(tileFor(px([0, 0, 0, 0], 0, 50))).toBe("light");
  });
});

describe("contentBox", () => {
  /** w×h image of `bg`, with a `fg` square from (x0,y0) to (x1,y1) */
  function img(w: number, h: number, bg: number[], fg: number[], [x0, y0, x1, y1]: number[]) {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(x >= x0 && x <= x1 && y >= y0 && y <= y1 ? fg : bg, (y * w + x) * 4);
    return out;
  }
  it("trims transparent margins", () => {
    expect(contentBox(img(100, 50, [0, 0, 0, 0], [0, 0, 0, 255], [20, 10, 79, 39]), 100, 50)).toEqual({ x: 18, y: 8, w: 64, h: 34 });
  });
  it("trims a solid white box around the logo", () => {
    expect(contentBox(img(100, 50, [255, 255, 255, 255], [200, 30, 30, 255], [40, 20, 59, 29]), 100, 50)).toEqual({
      x: 39,
      y: 19,
      w: 22,
      h: 12,
    });
  });
  it("leaves logos that already fill the image", () => {
    expect(contentBox(img(10, 10, [0, 0, 0, 255], [255, 0, 0, 255], [0, 0, 9, 9]), 10, 10)).toBeNull();
  });
});
