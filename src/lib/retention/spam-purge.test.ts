import { describe, expect, it, vi } from "vitest";
import { parseSpamPurgeResult, runSpamPurge } from "./spam-purge";

const RESULT = {
  dry_run: false,
  spam_threads: 2,
  spam_messages: 3,
  spam_attachments: 1,
  storage_paths: ["mail/a", "mail/b"],
};

function client(data: unknown, error: { message: string } | null = null) {
  const remove = vi.fn(async () => ({ error: null }));
  return {
    remove,
    rpc: vi.fn(async () => ({ data, error })),
    storage: { from: vi.fn(() => ({ remove })) },
  };
}

describe("parseSpamPurgeResult", () => {
  it("valida la forma del resultado", () => {
    expect(parseSpamPurgeResult(RESULT)).toEqual(RESULT);
    expect(() => parseSpamPurgeResult({ ...RESULT, spam_threads: -1 })).toThrow();
    expect(() => parseSpamPurgeResult(null)).toThrow();
  });
});

describe("runSpamPurge", () => {
  it("invoca el RPC y borra los ficheros de Storage en una purga real", async () => {
    const c = client(RESULT);
    const out = await runSpamPurge(c as never, { dryRun: false, bucket: "adj" });
    expect(c.rpc).toHaveBeenCalledWith("purge_expired_spam_threads", { dry_run: false });
    expect(c.remove).toHaveBeenCalledWith(["mail/a", "mail/b"]);
    expect(out.storage_removed).toBe(2);
  });

  it("en dry-run no toca Storage", async () => {
    const c = client({ ...RESULT, dry_run: true });
    const out = await runSpamPurge(c as never, { dryRun: true, bucket: "adj" });
    expect(c.remove).not.toHaveBeenCalled();
    expect(out.storage_removed).toBe(0);
  });

  it("propaga el error del RPC", async () => {
    await expect(
      runSpamPurge(client(null, { message: "boom" }) as never, { dryRun: true }),
    ).rejects.toThrow("boom");
  });
});
