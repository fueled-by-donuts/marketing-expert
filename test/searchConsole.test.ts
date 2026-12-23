// Search Console rows and URL Inspection results read as passed in; nothing is fetched.
import { describe, it, expect } from "vitest";
import { checkSearchConsole, rowsFromApi, rowsFromCsv, binomialCdf, type SearchRow } from "../src/lib/searchConsole.js";

type Out = Record<string, any>;
const run = (i: Parameters<typeof checkSearchConsole>[0]) => checkSearchConsole(i) as Out;

describe("binomialCdf", () => {
  it("matches hand values and survives large n", () => {
    expect(binomialCdf(0, 10, 0.1)).toBeCloseTo(0.9 ** 10, 10);
    expect(binomialCdf(1, 2, 0.5)).toBeCloseTo(0.75, 10);
    expect(binomialCdf(5, 1_000_000, 0.05)).toBeLessThan(1e-300 + 1e-12);
    expect(binomialCdf(10, 10, 0.3)).toBe(1);
  });
});

describe("striking distance", () => {
  it("lists queries in range by impressions, and says how many low-impression rows it left out", () => {
    const rows: SearchRow[] = [
      { query: "postgres slow query", clicks: 2, impressions: 400, position: 11.4 },
      { query: "explain analyze tool", clicks: 1, impressions: 90, position: 8.2 },
      { query: "pg index advisor", clicks: 0, impressions: 12, position: 14 },
      { query: "query doctor", clicks: 50, impressions: 120, position: 1.1 },
      { query: "postgres tuning", clicks: 0, impressions: 300, position: 34 },
    ];
    const s = run({ rows }).strikingDistance;
    expect(s.rows.map((r: Out) => r.query)).toEqual(["postgres slow query", "explain analyze tool"]);
    expect(s.fewImpressions).toMatch(/^1 row in range had under 20/);
  });
  it("says page-only rows are pages, not queries", () => {
    expect(run({ rows: [{ page: "https://x.test/a", clicks: 1, impressions: 50, position: 9 }] }).strikingDistance.note).toMatch(/Rows have no query/);
  });
});

describe("low CTR", () => {
  // Four rows near position 3-5 at about 8% CTR, and one at the same position with 0.5%.
  const base: SearchRow[] = [
    { query: "a", clicks: 40, impressions: 500, position: 3.5 },
    { query: "b", clicks: 32, impressions: 400, position: 4.1 },
    { query: "c", clicks: 24, impressions: 300, position: 4.4 },
    { query: "d", clicks: 16, impressions: 200, position: 3.9 },
  ];
  it("flags a row far below the site's own CTR at that position", () => {
    const r = run({ rows: [...base, { query: "e", page: "https://x.test/e", clicks: 3, impressions: 600, position: 4 }] }).lowCtr;
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ query: "e", ctr: "0.5%", siteCtrAtThisPosition: "8%", basedOnRows: 4 });
  });
  it("doesn't flag a low CTR that a few impressions explain", () => {
    expect(run({ rows: [...base, { query: "e", clicks: 0, impressions: 25, position: 4 }] }).lowCtr.rows).toEqual([]);
  });
  it("skips rows with no comparable rows and says so", () => {
    const r = run({ rows: [{ query: "x", clicks: 0, impressions: 500, position: 1.5 }, ...base] }).lowCtr;
    expect(r.noBaseline).toMatch(/^1 row had too few/);
  });
  it("keeps brand searches out of the comparison", () => {
    const rows = [...base.map((r) => ({ ...r, query: `acme ${r.query}`, clicks: r.clicks * 5 })), { query: "e", clicks: 30, impressions: 600, position: 4 }, { query: "f", clicks: 40, impressions: 500, position: 4.2 }, { query: "g", clicks: 30, impressions: 400, position: 3.6 }, { query: "h", clicks: 20, impressions: 300, position: 4.8 }];
    expect(run({ rows }).lowCtr.rows.length).toBeGreaterThan(0);
    const r = run({ rows, brandTerms: ["Acme"] }).lowCtr;
    expect(r.rows).toEqual([]);
    expect(r.brandRowsSkipped).toBe(4);
  });
});

describe("overlapping pages", () => {
  it("lists a query that shows two pages with real impressions, not one with a stray second page", () => {
    const rows: SearchRow[] = [
      { query: "pricing", page: "https://x.test/pricing", clicks: 5, impressions: 100, position: 6 },
      { query: "pricing", page: "https://x.test/blog/pricing", clicks: 1, impressions: 60, position: 9 },
      { query: "docs", page: "https://x.test/docs", clicks: 5, impressions: 200, position: 3 },
      { query: "docs", page: "https://x.test/old", clicks: 0, impressions: 11, position: 40 },
    ];
    const o = run({ rows }).overlappingPages;
    expect(o.queries.map((q: Out) => q.query)).toEqual(["pricing"]);
  });
  it("is absent when rows lack either query or page", () => {
    expect(run({ rows: [{ query: "a", clicks: 1, impressions: 10, position: 3 }] }).overlappingPages).toBeUndefined();
  });
});

describe("indexing", () => {
  it("groups not-indexed URLs by reason and counts sitemap URLs not inspected", () => {
    const i = run({
      inspections: [
        { url: "https://x.test/", verdict: "PASS", coverageState: "Submitted and indexed" },
        { url: "https://x.test/a", verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed" },
        { url: "https://x.test/b", verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed" },
        { url: "https://x.test/c", verdict: "FAIL", coverageState: "Page with redirect" },
        { url: "https://x.test/d" },
      ],
      sitemapUrls: ["https://x.test/", "https://x.test/a", "https://x.test/e"],
    }).indexing;
    expect(i).toMatchObject({ inspected: 5, notIndexed: 3, sitemapUrls: 3, sitemapNotInspected: 1, notInspectedExamples: ["https://x.test/e"] });
    expect(i.byReason[0]).toMatchObject({ reason: "Crawled - currently not indexed", count: 2, inSitemap: 1 });
    expect(i.noVerdict).toMatch(/^1 inspection/);
  });
});

describe("data limits", () => {
  it("states the share of clicks the rows carry when totals are given, and warns when they aren't", () => {
    const rows: SearchRow[] = [{ query: "a", clicks: 30, impressions: 100, position: 2 }];
    expect(run({ rows, totals: { clicks: 60 } }).dataLimits[0]).toMatch(/^The rows carry 50% of the property's 60 clicks.*queries Google hides/);
    expect(run({ rows }).dataLimits[0]).toMatch(/46\.77% of clicks/);
    expect(run({ rows, totals: { clicks: 10 } }).dataLimits[0]).toMatch(/more clicks than the total given/);
  });
  it("doesn't say totals are missing when the total is 0 clicks", () => {
    const limits = run({ rows: [{ query: "a", clicks: 0, impressions: 30, position: 9 }], totals: { clicks: 0 } }).dataLimits.join(" ");
    expect(limits).not.toMatch(/No totals were given/);
    expect(limits).toMatch(/had 0 clicks in this period/);
  });
  it("counts rows without a position", () => {
    expect(run({ rows: [{ query: "a", clicks: 1, impressions: 50, position: null }] }).dataLimits.join(" ")).toMatch(/1 row had no position/);
  });
});

describe("rowsFromCsv", () => {
  it("reads a Queries.csv export, with quotes, a BOM and a decimal comma", () => {
    const csv = '﻿Top queries,Clicks,Impressions,CTR,Position\r\n"postgres, slow",12,"1,034",1.16%,"11,4"\r\nquery doctor,50,120,41.67%,1.1\r\n';
    expect(rowsFromCsv(csv)).toEqual([
      { query: "postgres, slow", clicks: 12, impressions: 1034, position: 11.4 },
      { query: "query doctor", clicks: 50, impressions: 120, position: 1.1 },
    ]);
  });
  it("reads Pages.csv and refuses an unknown header", () => {
    expect(rowsFromCsv("Top pages,Clicks,Impressions,CTR,Position\nhttps://x.test/,3,40,7.5%,5.2\n")).toEqual([{ page: "https://x.test/", clicks: 3, impressions: 40, position: 5.2 }]);
    expect(() => rowsFromCsv("Consultas principales,Clics,Impresiones\nx,1,2\n")).toThrow(/header not recognised/);
  });
});

describe("rowsFromApi", () => {
  it("reads rows from Google's own MCP server, whose dimensions are upper case", () => {
    expect(rowsFromApi([{ keys: ["2026-12-01", "pg index", "https://x.test/a"], clicks: 1, impressions: 9, position: 4 }], ["DATE", "QUERY", "PAGE"]))
      .toEqual([{ query: "pg index", page: "https://x.test/a", clicks: 1, impressions: 9, position: 4 }]);
  });
  it("reads lower-case dimensions and named fields, and counts absent clicks as 0", () => {
    expect(rowsFromApi([{ keys: ["a"], impressions: 9 }], ["query"])).toEqual([{ query: "a", clicks: 0, impressions: 9, position: undefined }]);
    expect(rowsFromApi([{ page: "https://x.test/a", clicks: 2, impressions: 9, position: 3 }])).toEqual([{ page: "https://x.test/a", clicks: 2, impressions: 9, position: 3 }]);
  });
  it("refuses keys it can't name", () => {
    expect(() => rowsFromApi([{ keys: ["a"], clicks: 0, impressions: 1 }])).toThrow(/need dimensions/);
    expect(() => rowsFromApi([{ keys: ["a", "b"], clicks: 0, impressions: 1 }], ["QUERY"])).toThrow(/2 keys.*1 dimension/);
  });
});

describe("generative AI features", () => {
  const aiRows = [
    { page: "https://x.test/a", clicks: 40, impressions: 1000 },
    { page: "https://x.test/b", clicks: 0, impressions: 600 },
    { page: "https://x.test/c", clicks: 0, impressions: 30 },
    { page: "https://x.test/d", clicks: 0, impressions: 5 },
  ];
  it("lists pages shown without a click, and marks which zeros chance explains", () => {
    const ai = run({ aiRows }).aiFeatures;
    expect(ai.shownNotClicked.rows.map((r: Out) => r.page)).toEqual(["https://x.test/b", "https://x.test/c"]);
    // b against a, c and d: 40 clicks in 1,035 impressions. c against a, b and d: 40 in 1,605.
    expect(ai.shownNotClicked.rows[0].chanceIfTypical).toBeLessThan(0.01);
    expect(ai.shownNotClicked.rows[1].chanceIfTypical).toBeCloseTo((1 - 40 / 1605) ** 30, 2);
    expect(ai.shownNotClicked.fewImpressions).toMatch(/^1 page without a click had under 20/);
  });
  it("gives no chance figure when no other AI row has a click", () => {
    const ai = run({ aiRows: aiRows.slice(1) }).aiFeatures;
    expect(ai.shownNotClicked.rows[0].chanceIfTypical).toBeUndefined();
  });
  it("gives AI's share of a page's impressions only against rows grouped by page alone", () => {
    const page = run({ aiRows, rows: [{ page: "https://x.test/a", clicks: 50, impressions: 4000, position: 6 }] }).aiFeatures;
    expect(page.pages[0]).toMatchObject({ page: "https://x.test/a", aiShareOfImpressions: "25%" });
    expect(page.pages[1].aiShareOfImpressions).toBeUndefined();
    const byQuery = run({ aiRows, rows: [{ query: "q", page: "https://x.test/a", clicks: 50, impressions: 4000, position: 6 }] }).aiFeatures;
    expect(byQuery.pages[0].aiShareOfImpressions).toBeUndefined();
    expect(byQuery.noShare).toMatch(/grouped by page alone/);
  });
  it("withholds a share over 100%, which means the two sets don't match", () => {
    const ai = run({ aiRows, rows: [{ page: "https://x.test/a", clicks: 5, impressions: 400, position: 6 }] }).aiFeatures;
    expect(ai.pages[0].aiShareOfImpressions).toBeUndefined();
    expect(ai.mismatch).toMatch(/^1 page had more AI impressions/);
  });
  it("adds up rows for the same page", () => {
    const ai = run({ aiRows: [aiRows[0], aiRows[0]] }).aiFeatures;
    expect(ai.pages).toHaveLength(1);
    expect(ai.pages[0]).toMatchObject({ impressions: 2000, clicks: 80 });
  });
  it("keeps AI rows out of the position checks, and treats position 0 as none", () => {
    expect(run({ aiRows }).lowCtr).toBeUndefined();
    const r = run({ rows: [{ page: "https://x.test/a", clicks: 0, impressions: 50, position: 0 }] });
    expect(r.dataLimits.join(" ")).toMatch(/1 row had no position/);
  });
});
