import { describe, expect, it } from "vitest";

import {
  computeCost,
  type CostByType,
  priceSplitByType,
  priceTokenSplit,
  resolveModel,
  type TokenSplit,
  type Tokens,
} from "@/core/cost";

// A Tokens value with every bucket set, so each test can zero out all but the
// bucket it cares about and reason about one price at a time.
function tokens(partial: Partial<Tokens>): Tokens {
  const input = partial.input ?? 0;
  const output = partial.output ?? 0;
  const cacheWrite = partial.cacheWrite ?? 0;
  const cacheRead = partial.cacheRead ?? 0;
  return {
    input,
    output,
    cacheWrite,
    cacheRead,
    total: partial.total ?? input + output + cacheWrite + cacheRead,
  };
}

describe("computeCost — known resolved models", () => {
  it("prices claude-opus-4-8 input at $5/MTok", () => {
    // 1,000,000 input tokens at $5/MTok = $5.
    const result = computeCost(tokens({ input: 1_000_000 }), "claude-opus-4-8");
    expect(result).toEqual({ usd: 5, unpriced: false, approximate: false });
  });

  it("prices claude-opus-4-8 output at $25/MTok", () => {
    const result = computeCost(tokens({ output: 1_000_000 }), "claude-opus-4-8");
    expect(result).toEqual({ usd: 25, unpriced: false, approximate: false });
  });

  it("prices claude-sonnet-4-6 at its own (cheaper) rates", () => {
    // 1M input @ $3 + 1M output @ $15 = $18.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-sonnet-4-6");
    expect(result).toEqual({ usd: 18, unpriced: false, approximate: false });
  });

  it("prices claude-sonnet-5 at its own rates ($2/$10 per MTok)", () => {
    // 1M input @ $2 + 1M output @ $10 = $12 — the launch rate became the
    // standard list rate; the planned $3/$15 increase was cancelled.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-sonnet-5");
    expect(result).toEqual({ usd: 12, unpriced: false, approximate: false });
  });

  it("prices claude-haiku-4-5-20251001 cache reads at $0.10/MTok (0.1x input)", () => {
    const result = computeCost(tokens({ cacheRead: 1_000_000 }), "claude-haiku-4-5-20251001");
    expect(result).toEqual({ usd: 0.1, unpriced: false, approximate: false });
  });

  it("prices claude-fable-5 at $10/$50 per MTok (above Opus tier)", () => {
    // 1M input @ $10 + 1M output @ $50 = $60.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-fable-5");
    expect(result).toEqual({ usd: 60, unpriced: false, approximate: false });
  });

  it("prices claude-fable-5-1 at $10/$50 per MTok (same tier as fable-5)", () => {
    // 1M input @ $10 + 1M output @ $50 = $60.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-fable-5-1");
    expect(result).toEqual({ usd: 60, unpriced: false, approximate: false });
  });

  it("prices claude-fable-5-1 cache reads at $0.25/MTok (0.025x input, not the standard 0.1x)", () => {
    const result = computeCost(tokens({ cacheRead: 1_000_000 }), "claude-fable-5-1");
    expect(result).toEqual({ usd: 0.25, unpriced: false, approximate: false });
    // fable-5 keeps the standard 0.1x cache read: $1/MTok.
    expect(computeCost(tokens({ cacheRead: 1_000_000 }), "claude-fable-5").usd).toBe(1);
  });

  it("prices claude-fable-5-1 cache writes at the standard multipliers ($12.50 5m / $20 1h per MTok)", () => {
    expect(priceTokenSplit(split({ cacheWrite5m: 1_000_000 }), "claude-fable-5-1").usd).toBe(12.5);
    expect(priceTokenSplit(split({ cacheWrite1h: 1_000_000 }), "claude-fable-5-1").usd).toBe(20);
  });

  it("prices claude-opus-4-6 at Opus-tier rates ($5/$25 per MTok)", () => {
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-opus-4-6");
    expect(result).toEqual({ usd: 30, unpriced: false, approximate: false });
  });

  it("prices claude-opus-5 at Opus-tier rates ($5/$25 per MTok)", () => {
    // 1M input @ $5 + 1M output @ $25 = $30.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-opus-5");
    expect(result).toEqual({ usd: 30, unpriced: false, approximate: false });
  });

  it("prices claude-opus-5 cache tiers at the standard multipliers", () => {
    // 5m write = 1.25x $5 = $6.25/MTok; read = 0.1x $5 = $0.50/MTok.
    expect(computeCost(tokens({ cacheWrite: 1_000_000 }), "claude-opus-5").usd).toBe(6.25);
    expect(computeCost(tokens({ cacheRead: 1_000_000 }), "claude-opus-5").usd).toBe(0.5);
  });

  it("prices claude-opus-5-5 at $4/$20 per MTok (below the older Opus tier)", () => {
    // 1M input @ $4 + 1M output @ $20 = $24.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-opus-5-5");
    expect(result).toEqual({ usd: 24, unpriced: false, approximate: false });
  });

  it("prices claude-opus-5-5 cache reads at $0.20/MTok (0.05x input, not the standard 0.1x)", () => {
    const result = computeCost(tokens({ cacheRead: 1_000_000 }), "claude-opus-5-5");
    expect(result).toEqual({ usd: 0.2, unpriced: false, approximate: false });
  });

  it("prices claude-opus-5-5 cache writes at the standard multipliers ($5 5m / $8 1h per MTok)", () => {
    expect(priceTokenSplit(split({ cacheWrite5m: 1_000_000 }), "claude-opus-5-5").usd).toBe(5);
    expect(priceTokenSplit(split({ cacheWrite1h: 1_000_000 }), "claude-opus-5-5").usd).toBe(8);
  });

  it("prices claude-fable-5-2 at $8/$40 per MTok (below the older Fable tier)", () => {
    // 1M input @ $8 + 1M output @ $40 = $48.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-fable-5-2");
    expect(result).toEqual({ usd: 48, unpriced: false, approximate: false });
  });

  it("prices claude-fable-5-2 cache reads at $0.20/MTok (0.025x input, not the standard 0.1x)", () => {
    const result = computeCost(tokens({ cacheRead: 1_000_000 }), "claude-fable-5-2");
    expect(result).toEqual({ usd: 0.2, unpriced: false, approximate: false });
  });

  it("prices claude-fable-5-2 cache writes at the standard multipliers ($10 5m / $16 1h per MTok)", () => {
    expect(priceTokenSplit(split({ cacheWrite5m: 1_000_000 }), "claude-fable-5-2").usd).toBe(10);
    expect(priceTokenSplit(split({ cacheWrite1h: 1_000_000 }), "claude-fable-5-2").usd).toBe(16);
  });

  it("prices claude-sonnet-5-5 at $2/$10 per MTok (same base rates as sonnet-5)", () => {
    // 1M input @ $2 + 1M output @ $10 = $12.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-sonnet-5-5");
    expect(result).toEqual({ usd: 12, unpriced: false, approximate: false });
  });

  it("prices claude-sonnet-5-5 cache reads at $0.10/MTok (0.05x input, not the standard 0.1x)", () => {
    const result = computeCost(tokens({ cacheRead: 1_000_000 }), "claude-sonnet-5-5");
    expect(result).toEqual({ usd: 0.1, unpriced: false, approximate: false });
    // sonnet-5 keeps the standard 0.1x cache read: $0.20/MTok.
    expect(computeCost(tokens({ cacheRead: 1_000_000 }), "claude-sonnet-5").usd).toBe(0.2);
  });

  it("prices claude-sonnet-5-5 cache writes at the standard multipliers ($2.50 5m / $4 1h per MTok)", () => {
    expect(priceTokenSplit(split({ cacheWrite5m: 1_000_000 }), "claude-sonnet-5-5").usd).toBe(2.5);
    expect(priceTokenSplit(split({ cacheWrite1h: 1_000_000 }), "claude-sonnet-5-5").usd).toBe(4);
  });

  it("prices claude-opus-5-6 at $4/$20 per MTok (same base rates as opus-5-5)", () => {
    // 1M input @ $4 + 1M output @ $20 = $24.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-opus-5-6");
    expect(result).toEqual({ usd: 24, unpriced: false, approximate: false });
  });

  it("prices claude-opus-5-6 cache reads at $0.20/MTok (0.05x input, not the standard 0.1x)", () => {
    const result = computeCost(tokens({ cacheRead: 1_000_000 }), "claude-opus-5-6");
    expect(result).toEqual({ usd: 0.2, unpriced: false, approximate: false });
  });

  it("prices claude-opus-5-6 cache writes at the standard multipliers ($5 5m / $8 1h per MTok)", () => {
    expect(priceTokenSplit(split({ cacheWrite5m: 1_000_000 }), "claude-opus-5-6").usd).toBe(5);
    expect(priceTokenSplit(split({ cacheWrite1h: 1_000_000 }), "claude-opus-5-6").usd).toBe(8);
  });

  it("prices claude-sonnet-5-6 at $2/$10 per MTok (same base rates as sonnet-5-5)", () => {
    // 1M input @ $2 + 1M output @ $10 = $12.
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "claude-sonnet-5-6");
    expect(result).toEqual({ usd: 12, unpriced: false, approximate: false });
  });

  it("prices claude-sonnet-5-6 cache reads at $0.10/MTok (0.05x input, not the standard 0.1x)", () => {
    const result = computeCost(tokens({ cacheRead: 1_000_000 }), "claude-sonnet-5-6");
    expect(result).toEqual({ usd: 0.1, unpriced: false, approximate: false });
  });

  it("prices claude-sonnet-5-6 cache writes at the standard multipliers ($2.50 5m / $4 1h per MTok)", () => {
    expect(priceTokenSplit(split({ cacheWrite5m: 1_000_000 }), "claude-sonnet-5-6").usd).toBe(2.5);
    expect(priceTokenSplit(split({ cacheWrite1h: 1_000_000 }), "claude-sonnet-5-6").usd).toBe(4);
  });
});

function split(partial: Partial<TokenSplit>): TokenSplit {
  return {
    input: partial.input ?? 0,
    output: partial.output ?? 0,
    cacheWrite5m: partial.cacheWrite5m ?? 0,
    cacheWrite1h: partial.cacheWrite1h ?? 0,
    cacheRead: partial.cacheRead ?? 0,
  };
}

describe("priceTokenSplit — cache tiers are distinct", () => {
  it("prices a 5m cache write at 1.25x base input ($6.25/MTok on opus-4-8)", () => {
    const result = priceTokenSplit(split({ cacheWrite5m: 1_000_000 }), "claude-opus-4-8");
    expect(result).toEqual({ usd: 6.25, unpriced: false, approximate: false });
  });

  it("prices a 1h cache write at 2x base input ($10/MTok on opus-4-8) — distinct from 5m", () => {
    const result = priceTokenSplit(split({ cacheWrite1h: 1_000_000 }), "claude-opus-4-8");
    expect(result).toEqual({ usd: 10, unpriced: false, approximate: false });
    // The 5m and 1h tiers must price differently.
    expect(result.usd).not.toBe(6.25);
  });
});

describe("computeCost — merged cacheWrite is priced at the 5m tier", () => {
  it("prices merged cacheWrite at the 5m rate, not the 1h rate", () => {
    // 1M merged cacheWrite → priced as 5m: 1M * $6.25/MTok = $6.25.
    const result = computeCost(tokens({ cacheWrite: 1_000_000 }), "claude-opus-4-8");
    expect(result).toEqual({ usd: 6.25, unpriced: false, approximate: false });
  });
});

describe("computeCost — bare aliases price at family-latest, flagged approximate", () => {
  it("prices `opus` at claude-opus-5-6 (family-latest) rates and flags approximate (still priced)", () => {
    const alias = computeCost(tokens({ input: 1_000_000 }), "opus");
    const resolved = computeCost(tokens({ input: 1_000_000 }), "claude-opus-5-6");
    expect(alias.usd).toBe(resolved.usd);
    expect(alias.unpriced).toBe(false);
    expect(alias.approximate).toBe(true);
  });

  it("prices `sonnet` at claude-sonnet-5-6 (family-latest) rates, approximate", () => {
    // Cache reads tell sonnet-5-6 ($0.10/MTok) from sonnet-5 ($0.20/MTok); base rates are equal.
    const result = computeCost(tokens({ cacheRead: 1_000_000 }), "sonnet");
    expect(result).toEqual({ usd: 0.1, unpriced: false, approximate: true });
  });

  it("prices `haiku` at claude-haiku-4-5 rates, approximate", () => {
    const result = computeCost(tokens({ input: 1_000_000 }), "haiku");
    expect(result).toEqual({ usd: 1, unpriced: false, approximate: true });
  });
});

describe("computeCost — synthetic and unknown models contribute $0, flagged unpriced", () => {
  it("flags <synthetic> as unpriced with $0", () => {
    const result = computeCost(tokens({ input: 1_000_000, output: 1_000_000 }), "<synthetic>");
    expect(result).toEqual({ usd: 0, unpriced: true, approximate: false });
  });

  it("flags an unknown model as unpriced with $0", () => {
    const result = computeCost(tokens({ input: 1_000_000 }), "some-future-model-99");
    expect(result).toEqual({ usd: 0, unpriced: true, approximate: false });
  });
});

describe("Tokens.total is the sum of all token buckets", () => {
  it("computes a known model's cost across every bucket and reflects total", () => {
    const t = tokens({
      input: 100,
      output: 200,
      cacheWrite: 300,
      cacheRead: 400,
    });
    // total auto-summed by the helper.
    expect(t.total).toBe(1000);
    // Cost still computes over the individual buckets (opus-4-8, cacheWrite@5m):
    //   100*$5 + 200*$25 + 300*$6.25 + 400*$0.50  (all /MTok)
    const perMTok = 1_000_000;
    const expected = (100 * 5 + 200 * 25 + 300 * 6.25 + 400 * 0.5) / perMTok;
    const result = computeCost(t, "claude-opus-4-8");
    expect(result.usd).toBeCloseTo(expected, 12);
    expect(result.unpriced).toBe(false);
  });
});

describe("priceSplitByType — per-bucket cost split summing to the total", () => {
  it("splits each bucket at its own opus-4-8 rate, summing to usd", () => {
    // 100 input @ $5, 200 output @ $25, 300 cw5m @ $6.25, 50 cw1h @ $10,
    // 400 cacheRead @ $0.50 — all /MTok.
    const perMTok = 1_000_000;
    const result = priceSplitByType(
      split({
        input: 100,
        output: 200,
        cacheWrite5m: 300,
        cacheWrite1h: 50,
        cacheRead: 400,
      }),
      "claude-opus-4-8",
    );
    const expected: CostByType = {
      input: (100 * 5) / perMTok,
      output: (200 * 25) / perMTok,
      // cacheWrite combines 5m (1.25x) + 1h (2x), each at its own rate.
      cacheWrite: (300 * 6.25 + 50 * 10) / perMTok,
      cacheRead: (400 * 0.5) / perMTok,
    };
    expect(result.byType.input).toBeCloseTo(expected.input, 12);
    expect(result.byType.output).toBeCloseTo(expected.output, 12);
    expect(result.byType.cacheWrite).toBeCloseTo(expected.cacheWrite, 12);
    expect(result.byType.cacheRead).toBeCloseTo(expected.cacheRead, 12);
    // The four buckets sum exactly to the total usd.
    const summed = result.byType.input + result.byType.output + result.byType.cacheWrite + result.byType.cacheRead;
    expect(summed).toBeCloseTo(result.usd, 12);
    expect(result.usd).toBe(
      priceTokenSplit(
        split({
          input: 100,
          output: 200,
          cacheWrite5m: 300,
          cacheWrite1h: 50,
          cacheRead: 400,
        }),
        "claude-opus-4-8",
      ).usd,
    );
    expect(result.unpriced).toBe(false);
    expect(result.approximate).toBe(false);
  });

  it("a zero bucket is exactly 0", () => {
    const result = priceSplitByType(split({ input: 1_000_000 }), "claude-opus-4-8");
    expect(result.byType.input).toBe(5);
    expect(result.byType.output).toBe(0);
    expect(result.byType.cacheWrite).toBe(0);
    expect(result.byType.cacheRead).toBe(0);
  });

  it("unpriced model contributes $0 to every bucket and flags unpriced", () => {
    const result = priceSplitByType(
      split({ input: 1_000_000, output: 1_000_000, cacheWrite5m: 5, cacheRead: 5 }),
      "<synthetic>",
    );
    expect(result.byType).toEqual({
      input: 0,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0,
    });
    expect(result.usd).toBe(0);
    expect(result.unpriced).toBe(true);
    expect(result.approximate).toBe(false);
  });

  it("a bare alias prices at family-latest and flags approximate", () => {
    const result = priceSplitByType(split({ input: 1_000_000 }), "opus");
    expect(result.byType.input).toBe(4);
    expect(result.unpriced).toBe(false);
    expect(result.approximate).toBe(true);
  });
});

describe("resolveModel — shared resolution logic", () => {
  it("maps a known model to itself, not approximate, not unpriced", () => {
    expect(resolveModel("claude-opus-4-8")).toEqual({
      key: "claude-opus-4-8",
      approximate: false,
      unpriced: false,
    });
  });

  it("maps a bare alias to family-latest and flags approximate", () => {
    expect(resolveModel("opus")).toEqual({
      key: "claude-opus-5-6",
      approximate: true,
      unpriced: false,
    });
    expect(resolveModel("sonnet")).toEqual({
      key: "claude-sonnet-5-6",
      approximate: true,
      unpriced: false,
    });
  });

  it("maps <synthetic> to no key, unpriced", () => {
    expect(resolveModel("<synthetic>")).toEqual({
      key: null,
      approximate: false,
      unpriced: true,
    });
  });
});
