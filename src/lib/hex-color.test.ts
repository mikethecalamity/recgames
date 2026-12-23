import { expect, it } from "vitest";
import { hexColor } from "./hex-color";

it("reads a hex color however it's typed", () => {
  expect(["1A73E8", " #1a73e8 ", "#abc", "red", "#12345", ""].map(hexColor)).toEqual(["#1a73e8", "#1a73e8", "#aabbcc", null, null, null]);
});
