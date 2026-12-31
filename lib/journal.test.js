import { describe, it, expect } from "vitest";
import { appendToNote, transcribableVoiceAttachments } from "./journal.js";

describe("appendToNote", () => {
  it("uses the draft alone when the note is empty", () => {
    expect(appendToNote("", "Hari ini mual.")).toBe("Hari ini mual.");
    expect(appendToNote(null, "Hari ini mual.")).toBe("Hari ini mual.");
  });

  it("appends below existing text with a blank line between", () => {
    expect(appendToNote("Pagi cerah.", "Siang mual.")).toBe("Pagi cerah.\n\nSiang mual.");
  });

  it("trims surrounding whitespace on both sides", () => {
    expect(appendToNote("  Pagi cerah.\n\n", "\n Siang mual.  ")).toBe("Pagi cerah.\n\nSiang mual.");
  });

  it("leaves the note untouched when the draft is empty", () => {
    expect(appendToNote("Pagi cerah. ", "   ")).toBe("Pagi cerah. ");
    expect(appendToNote(undefined, "")).toBe("");
  });
});

describe("transcribableVoiceAttachments", () => {
  it("keeps only voice notes that have a storage path, in order", () => {
    const list = [
      { id: 1, kind: "photo", storage_path: "u/e/a.jpg" },
      { id: 2, kind: "voice", storage_path: "u/e/b.webm" },
      { id: 3, kind: "voice" },
      { id: 4, kind: "video", storage_path: "u/e/c.mp4" },
      { id: 5, kind: "voice", storage_path: "u/e/d.webm" },
    ];
    expect(transcribableVoiceAttachments(list).map((a) => a.id)).toEqual([2, 5]);
  });

  it("returns an empty list for missing input", () => {
    expect(transcribableVoiceAttachments(null)).toEqual([]);
    expect(transcribableVoiceAttachments([])).toEqual([]);
    expect(transcribableVoiceAttachments([null])).toEqual([]);
  });
});
