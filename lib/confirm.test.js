import { describe, it, expect } from "vitest";
import { confirmCopy } from "./confirm.js";

describe("confirmCopy heading", () => {
  it("prefers an explicit confirmTitle", () => {
    expect(confirmCopy({ confirmTitle: "Ganti ke mode Menyusui?", title: "x" }).heading).toBe("Ganti ke mode Menyusui?");
  });

  it("turns the button title into a question", () => {
    expect(confirmCopy({ title: "Hapus vitamin ini" }).heading).toBe("Hapus vitamin ini?");
  });

  it("falls back to a generic question", () => {
    expect(confirmCopy({}).heading).toBe("Lanjutkan?");
    expect(confirmCopy().heading).toBe("Lanjutkan?");
  });
});

describe("confirmCopy tone", () => {
  it("lets an explicit tone win", () => {
    expect(confirmCopy({ confirmLabel: "Ya, hapus", tone: "primary" }).tone).toBe("primary");
  });

  it("treats delete and leave actions as danger", () => {
    ["Ya, hapus", "Ya, hapus semua", "Ya, keluar", "Ya, keluarkan"].forEach((l) => {
      expect(confirmCopy({ confirmLabel: l }).tone).toBe("danger");
    });
  });

  it("treats other confirmations as primary", () => {
    ["Ya, buat baru", "Ya, selesai", "Ya, batalkan", "Ya, abaikan", ""].forEach((l) => {
      expect(confirmCopy({ confirmLabel: l }).tone).toBe("primary");
    });
  });

  it("is primary when no label is given (ConfirmButton itself defaults to \"Ya, hapus\")", () => {
    expect(confirmCopy({ confirmLabel: undefined }).tone).toBe("primary");
  });
});
