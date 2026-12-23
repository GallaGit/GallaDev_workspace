import { describe, expect, it } from "vitest";
import { applySpamLearning, learnSpamSenders, unlearnSpamSenders } from "./spam-learning-store";

type Op = { op: string; table: string; args: unknown[]; filters: [string, ...unknown[]][] };

/** Cliente falso: registra upsert/delete con sus filtros; `existing` responde al select de direcciones. */
function fake(existing: string[] = [], fail = false) {
  const ops: Op[] = [];
  const client = {
    from: (table: string) => {
      const mk = (op: string, args: unknown[]) => {
        const rec: Op = { op, table, args, filters: [] };
        ops.push(rec);
        const q: Record<string, unknown> = {};
        for (const f of ["eq", "in", "ilike"]) {
          q[f] = (...a: unknown[]) => {
            rec.filters.push([f, ...a]);
            return q;
          };
        }
        q.then = (resolve: (v: unknown) => unknown) =>
          resolve({ data: op === "select" ? existing.map((value) => ({ value })) : null, error: fail ? { code: "X" } : null });
        return q;
      };
      return {
        upsert: (...a: unknown[]) => mk("upsert", a),
        delete: (...a: unknown[]) => mk("delete", a),
        select: (...a: unknown[]) => mk("select", a),
      };
    },
  };
  return { client: client as never, ops };
}

const upserts = (ops: Op[]) => ops.filter((o) => o.op === "upsert");

describe("learnSpamSenders", () => {
  it("aprende la dirección exacta como 'learned' sin pisar entradas existentes", async () => {
    const { client, ops } = fake();
    const res = await learnSpamSenders(client, ["Ana@Spam.com"]);
    expect(res).toEqual({ addresses: ["ana@spam.com"], domains: [] });
    const [rows, opts] = upserts(ops)[0].args as [unknown[], { ignoreDuplicates: boolean; onConflict: string }];
    expect(rows).toEqual([{ kind: "address", value: "ana@spam.com", source: "learned" }]);
    expect(opts).toMatchObject({ onConflict: "kind,value", ignoreDuplicates: true });
  });

  it("freemail: aprende la dirección, nunca el dominio, aunque haya 3+", async () => {
    const { client, ops } = fake(["a@gmail.com", "b@gmail.com", "c@gmail.com"]);
    const res = await learnSpamSenders(client, ["a@gmail.com", "b@gmail.com", "c@gmail.com"]);
    expect(res.addresses).toHaveLength(3);
    expect(res.domains).toEqual([]);
    expect(upserts(ops)).toHaveLength(1);
  });

  it("dominio propio: no aprende nada", async () => {
    const { client, ops } = fake();
    expect(await learnSpamSenders(client, ["hola@galladev.com", "x@galladev.com"])).toEqual({ addresses: [], domains: [] });
    expect(ops).toHaveLength(0);
  });

  it("3+ direcciones distintas de un dominio no gratuito: aprende el dominio", async () => {
    const { client, ops } = fake(["a@spam.net", "b@spam.net", "c@spam.net"]);
    const res = await learnSpamSenders(client, ["c@spam.net"]);
    expect(res.domains).toEqual(["spam.net"]);
    const domainUpsert = upserts(ops)[1].args[0] as unknown[];
    expect(domainUpsert).toEqual([{ kind: "domain", value: "spam.net", source: "learned" }]);
  });

  it("con menos de 3 direcciones no aprende el dominio", async () => {
    const { client, ops } = fake(["a@spam.net", "b@spam.net"]);
    expect((await learnSpamSenders(client, ["b@spam.net"])).domains).toEqual([]);
    expect(upserts(ops)).toHaveLength(1);
  });

  it("un fallo de BD no lanza", async () => {
    const { client } = fake([], true);
    expect(await learnSpamSenders(client, ["a@spam.net"])).toEqual({ addresses: [], domains: [] });
  });
});

describe("unlearnSpamSenders", () => {
  it("borra solo entradas learned (dirección y dominio), nunca las manuales", async () => {
    const { client, ops } = fake();
    await unlearnSpamSenders(client, ["A@Spam.net"]);
    const dels = ops.filter((o) => o.op === "delete");
    expect(dels).toHaveLength(2);
    for (const d of dels) expect(d.filters).toContainEqual(["eq", "source", "learned"]);
    expect(dels[0].filters).toContainEqual(["in", "value", ["a@spam.net"]]);
    expect(dels[1].filters).toContainEqual(["in", "value", ["spam.net"]]);
  });

  it("sin direcciones válidas no hace nada", async () => {
    const { client, ops } = fake();
    await unlearnSpamSenders(client, ["", null, "sin-arroba"]);
    expect(ops).toHaveLength(0);
  });
});

describe("applySpamLearning", () => {
  it("spam true aprende, false olvida, undefined no hace nada", async () => {
    const a = fake();
    await applySpamLearning(a.client, true, ["a@spam.net"]);
    expect(a.ops.some((o) => o.op === "upsert")).toBe(true);
    const b = fake();
    await applySpamLearning(b.client, false, ["a@spam.net"]);
    expect(b.ops.every((o) => o.op === "delete")).toBe(true);
    const c = fake();
    await applySpamLearning(c.client, undefined, ["a@spam.net"]);
    expect(c.ops).toHaveLength(0);
  });
});
