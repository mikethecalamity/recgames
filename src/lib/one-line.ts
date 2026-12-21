/** A one-line field as typed by anyone: line breaks, control characters and text-direction overrides become one space. */
export const oneLine = (v: unknown) =>
  typeof v === "string" ? v.replace(/[\s\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, " ").trim() : "";
