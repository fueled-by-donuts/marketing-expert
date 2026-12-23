// Reads Google Search Console data that the agent fetched elsewhere (a Search Console MCP server, the API, or a CSV
// exported from the Performance report) and points at what to act on. Nothing is fetched here and no Google account is
// used. Sources, read 2026-12-10 and 2026-12-22: research/search-console-data.md.

const PERF_HELP = "https://support.google.com/webmasters/answer/17011364";
const DATA_HELP = "https://support.google.com/webmasters/answer/96568";
const AI_HELP = "https://support.google.com/webmasters/answer/16984139";

export interface SearchRow {
  query?: string;
  page?: string;
  clicks: number;
  impressions: number;
  position?: number | null;
}

export interface Inspection {
  url: string;
  verdict?: string;
  coverageState?: string;
}

/** A row as Google's API or MCP server returns it (keys in the order of the dimensions), or with named fields. */
export interface ApiRow {
  query?: string;
  page?: string;
  keys?: string[];
  clicks?: number;
  impressions: number;
  position?: number | null;
}

export interface AiRow {
  page: string;
  clicks: number;
  impressions: number;
}

export interface SearchConsoleInput {
  rows?: SearchRow[];
  aiRows?: AiRow[];
  totals?: { clicks?: number };
  brandTerms?: string[];
  inspections?: Inspection[];
  sitemapUrls?: string[];
  strikingRange?: [number, number];
  minImpressions?: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const rowsN = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
const pct = (n: number) => `${r1(n * 100)}%`;

/** P(X <= k) for X ~ Binomial(n, p), summed in log space so large n doesn't underflow. */
export function binomialCdf(k: number, n: number, p: number): number {
  if (k >= n || p <= 0) return 1;
  if (p >= 1) return 0;
  const lq = Math.log1p(-p);
  const ratio = Math.log(p) - lq;
  let logPmf = n * lq;
  let sum = Math.exp(logPmf);
  for (let i = 0; i < k; i++) {
    logPmf += Math.log(n - i) - Math.log(i + 1) + ratio;
    sum += Math.exp(logPmf);
  }
  return Math.min(1, sum);
}

/** Rows from the API (dimensions like "query") or from Google's MCP server (dimensions like "QUERY"). */
export function rowsFromApi(rows: ApiRow[], dimensions: string[] = []): SearchRow[] {
  const dims = dimensions.map((d) => d.toLowerCase());
  return rows.map((r) => {
    if (r.keys && !dims.length) throw new Error("rows with keys need dimensions, in the order the keys come in");
    if (r.keys && r.keys.length !== dims.length) throw new Error(`a row has ${r.keys.length} keys but ${dims.length} ${dims.length === 1 ? "dimension was" : "dimensions were"} given; pass the dimensions of the request, in order`);
    const at = (d: string) => (r.keys && dims.includes(d) ? r.keys[dims.indexOf(d)] : undefined);
    const query = r.query ?? at("query");
    const page = r.page ?? at("page");
    return { ...(query !== undefined ? { query } : {}), ...(page !== undefined ? { page } : {}), clicks: r.clicks ?? 0, impressions: r.impressions, position: r.position };
  });
}

/** Minimal CSV reader for Search Console exports: quoted fields, commas inside quotes, CRLF. */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) out.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) out.push(row);
  return out;
}

const HEADERS: Record<string, keyof SearchRow> = {
  "top queries": "query", query: "query", queries: "query",
  "top pages": "page", page: "page", pages: "page",
  clicks: "clicks", impressions: "impressions", position: "position",
};

/** Rows from a Performance report CSV (Queries.csv or Pages.csv). CTR is recomputed from clicks and impressions. */
export function rowsFromCsv(csv: string): SearchRow[] {
  const [head, ...body] = parseCsv(csv);
  if (!head) return [];
  const cols = head.map((h) => HEADERS[h.trim().toLowerCase()]);
  if (!cols.includes("clicks") || !cols.includes("impressions") || !(cols.includes("query") || cols.includes("page")))
    throw new Error(`CSV header not recognised: "${head.join(",")}". Expected a Search Console export with "Top queries" or "Top pages", "Clicks", "Impressions" and "Position" (English column names), or pass rows instead.`);
  // Clicks and impressions are counts, so any comma is a thousands separator; a comma in a position is a decimal comma.
  const count = (s: string) => Number(s.replace(/[^\d]/g, "") || "0");
  const decimal = (s: string) => (s.trim() === "" ? null : Number(s.trim().replace(",", ".")));
  return body.map((cells) => {
    const r: SearchRow = { clicks: 0, impressions: 0 };
    cols.forEach((k, i) => {
      const v = cells[i] ?? "";
      if (k === "query" || k === "page") r[k] = v;
      else if (k === "clicks" || k === "impressions") r[k] = count(v);
      else if (k === "position") r.position = decimal(v);
    });
    return r;
  });
}

const bandOf = (p: number) => (p < 2 ? "1-2" : p < 3 ? "2-3" : p < 5 ? "3-5" : p < 10 ? "5-10" : p < 20 ? "10-20" : "20+");
const label = (r: SearchRow) => ({ ...(r.query !== undefined ? { query: r.query } : {}), ...(r.page !== undefined ? { page: r.page } : {}) });
const LIST_MAX = 20;
// Google leaves position out for Discover, News and AI rows; a 0 can't be a real position either.
const hasPosition = (r: SearchRow) => typeof r.position === "number" && r.position >= 1;

function byPage(rows: Array<{ page?: string; clicks: number; impressions: number }>): Map<string, AiRow> {
  const out = new Map<string, AiRow>();
  for (const r of rows) {
    if (r.page === undefined) continue;
    const p = out.get(r.page) ?? { page: r.page, clicks: 0, impressions: 0 };
    out.set(r.page, { page: r.page, clicks: p.clicks + r.clicks, impressions: p.impressions + r.impressions });
  }
  return out;
}

/** Pages shown in Google's generative AI features. Google gives no query and no position for these. */
function aiFeatures(aiRows: AiRow[], rows: SearchRow[], minImpr: number) {
  const pages = [...byPage(aiRows).values()].sort((a, b) => b.impressions - a.impressions);
  // Query rows leave out hidden queries, so a page's total can only come from rows grouped by page alone.
  const overall = byPage(rows.filter((r) => r.query === undefined));
  const clicks = pages.reduce((s, p) => s + p.clicks, 0);
  const impressions = pages.reduce((s, p) => s + p.impressions, 0);
  const pagesN = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;
  const mismatched = pages.filter((p) => overall.has(p.page) && p.impressions > overall.get(p.page)!.impressions);
  const zero = pages.filter((p) => p.clicks === 0 && p.impressions > 0);
  const listed = zero.filter((p) => p.impressions >= minImpr);
  return {
    pagesShown: pages.length,
    pages: pages.slice(0, LIST_MAX).map((p) => {
      const all = overall.get(p.page);
      return { ...p, ...(p.impressions ? { ctr: pct(p.clicks / p.impressions) } : {}), ...(all && all.impressions > 0 && p.impressions <= all.impressions ? { aiShareOfImpressions: pct(p.impressions / all.impressions) } : {}) };
    }),
    ...(pages.length > LIST_MAX ? { notListed: `${pagesN(pages.length - LIST_MAX)} more; the ${LIST_MAX} with the most AI impressions are listed.` } : {}),
    ...(overall.size ? {} : { noShare: "AI's share of each page's impressions needs rows grouped by page alone (no query) for the same dates and search type." }),
    ...(mismatched.length ? { mismatch: `${pagesN(mismatched.length)} had more AI impressions than overall impressions, so the two sets probably cover different dates, filters or search types. No share is given for ${mismatched.length === 1 ? "it" : "them"}.` } : {}),
    shownNotClicked: {
      found: listed.length,
      rows: listed.slice(0, LIST_MAX).map((p) => {
        const base = clicks / (impressions - p.impressions);
        return { page: p.page, impressions: p.impressions, ...(clicks > 0 ? { chanceIfTypical: Number(binomialCdf(0, p.impressions, base).toPrecision(2)) } : {}) };
      }),
      ...(listed.length > LIST_MAX ? { notListed: `${pagesN(listed.length - LIST_MAX)} more; the ${LIST_MAX} with the most impressions are listed.` } : {}),
      ...(zero.length > listed.length ? { fewImpressions: `${pagesN(zero.length - listed.length)} without a click had under ${minImpr} impressions and were left out.` } : {}),
      note: `chanceIfTypical is how often a page with that many impressions would get no click if it had the CTR of the site's other AI rows. Above about 0.05, the zero says little.${clicks > 0 ? "" : " It is missing here because none of the rows has a click to compare with."} A page shown without clicks may still have been read as a source; these rows can't tell.`,
    },
    note: "Google reports these rows without queries or positions, so they don't show which questions the page appeared for or how prominently. They cover AI Overviews and AI Mode in Search (or AI features in Discover, if that search type was asked for), not the Gemini app or other companies' assistants. Data starts 2026-05-18. Overall Search Console figures already include these clicks and impressions: don't add the two.",
  };
}

export function checkSearchConsole(input: SearchConsoleInput) {
  const rows = input.rows ?? [];
  const [lo, hi] = input.strikingRange ?? [8, 20];
  const minImpr = input.minImpressions ?? 20;
  const brand = (input.brandTerms ?? []).map((t) => t.toLowerCase()).filter(Boolean);
  const isBrand = (r: SearchRow) => r.query !== undefined && brand.some((t) => r.query!.toLowerCase().includes(t));
  const positioned = rows.filter((r) => hasPosition(r) && r.impressions > 0);
  const hasQuery = rows.some((r) => r.query !== undefined);
  const hasPage = rows.some((r) => r.page !== undefined);
  const dataLimits: string[] = [];
  const out: Record<string, unknown> = {};

  if (rows.length) {
    const clicks = rows.reduce((s, r) => s + r.clicks, 0);
    if (input.totals?.clicks) {
      const share = clicks / input.totals.clicks;
      dataLimits.push(share <= 1
        ? `The rows carry ${pct(share)} of the property's ${input.totals.clicks} clicks for this period; the rest is in rows not passed in${hasQuery ? " or queries Google hides as too rare" : ""}. Quote the totals, not a sum of rows.`
        : `The rows add up to more clicks than the total given (${clicks} vs ${input.totals.clicks}), so the total may be for other dates or filters. The share of clicks the rows carry is unknown.`);
    } else if (input.totals?.clicks === 0 && clicks === 0) {
      dataLimits.push(`The property had 0 clicks in this period, so the click checks have nothing to compare.${hasQuery ? " Impressions from queries Google hides as too rare are missing from these rows." : ""}`);
    } else if (input.totals?.clicks === 0) {
      dataLimits.push(`The rows add up to ${clicks} clicks but the total given is 0, so the total may be for other dates or filters. The share of clicks the rows carry is unknown.`);
    } else if (hasQuery) {
      dataLimits.push("No totals were given, so it isn't known what share of clicks these rows carry. Google leaves out queries too rare to show: across a vendor's sample of 887,534 sites they held 46.77% of clicks, and low-traffic sites seem to lose more. Don't add the rows up and call it the site's traffic.");
    }
    dataLimits.push(`Average position is the site's topmost position on each results page, averaged. It mixes days, devices and places, so a query "at 12" may have sat at 4 on some searches and 30 on others. Rows under ${minImpr} impressions rest on few searches and are left out of the position checks.`);
    const noPos = rows.length - rows.filter(hasPosition).length;
    if (noPos) dataLimits.push(`${rowsN(noPos)} had no position (Discover, News and AI results have none) and were skipped by the position checks.`);
  }

  // Striking distance: queries already on page one's lower half or page two, where a better page can move clicks most.
  if (rows.length) {
    const inRange = positioned.filter((r) => r.position! >= lo && r.position! <= hi);
    const listed = inRange.filter((r) => r.impressions >= minImpr).sort((a, b) => b.impressions - a.impressions);
    out.strikingDistance = {
      range: `${lo}-${hi}`,
      found: listed.length,
      rows: listed.slice(0, LIST_MAX).map((r) => ({ ...label(r), impressions: r.impressions, clicks: r.clicks, position: r1(r.position!), ...(isBrand(r) ? { brand: true } : {}) })),
      ...(listed.length > LIST_MAX ? { notListed: `${rowsN(listed.length - LIST_MAX)} more in range; the ${LIST_MAX} with the most impressions are listed.` } : {}),
      ...(inRange.length > listed.length ? { fewImpressions: `${rowsN(inRange.length - listed.length)} in range had under ${minImpr} impressions and were left out.` } : {}),
      note: hasQuery
        ? "Google already shows the site for these queries at this average position, so improving the page that ranks is a cheaper first try than a new page. A gain is not guaranteed: the position is an average, and the results above may be hard to beat. See the seo-content-and-architecture playbook."
        : "Rows have no query, so these are whole pages averaging this position across all their queries; group by page and query to see which queries to work on.",
    };
  }

  // Low CTR: compared with the site's own rows at a similar position, not with an industry curve, since click-through
  // at a given position varies with AI Overviews, ads and the kind of query.
  if (rows.length) {
    const pool = positioned.filter((r) => !isBrand(r));
    const bands = new Map<string, SearchRow[]>();
    for (const r of pool) bands.set(bandOf(r.position!), [...(bands.get(bandOf(r.position!)) ?? []), r]);
    const flagged: unknown[] = [];
    let tested = 0;
    let noBaseline = 0;
    for (const r of pool) {
      if (r.impressions < minImpr) continue;
      const others = bands.get(bandOf(r.position!))!.filter((o) => o !== r);
      const oImpr = others.reduce((s, o) => s + o.impressions, 0);
      if (others.length < 3 || oImpr < 100) { noBaseline++; continue; }
      tested++;
      const base = others.reduce((s, o) => s + o.clicks, 0) / oImpr;
      const ctr = r.clicks / r.impressions;
      const p = binomialCdf(r.clicks, r.impressions, base);
      if (p < 0.01 && ctr <= base / 2) flagged.push({ ...label(r), impressions: r.impressions, clicks: r.clicks, ctr: pct(ctr), position: r1(r.position!), siteCtrAtThisPosition: pct(base), basedOnRows: others.length, chanceIfTypical: Number(p.toPrecision(2)) });
    }
    out.lowCtr = {
      found: flagged.length,
      rows: (flagged as Array<{ impressions: number }>).sort((a, b) => b.impressions - a.impressions).slice(0, LIST_MAX),
      ...(flagged.length > LIST_MAX ? { notListed: `${flagged.length - LIST_MAX} more; the ${LIST_MAX} with the most impressions are listed.` } : {}),
      tested,
      ...(noBaseline ? { noBaseline: `${rowsN(noBaseline)} had too few other rows at a similar position (fewer than 3, or under 100 impressions between them) to compare with, and were not checked.` } : {}),
      ...(brand.length ? { brandRowsSkipped: pool.length === positioned.length ? 0 : positioned.length - pool.length } : {}),
      note: `A row is listed when its CTR is at most half the CTR of the site's other rows in the same position band (1-2, 2-3, 3-5, 5-10, 10-20, 20+) and a CTR that low would happen by chance under 1% of the time if the row were typical. Possible causes: a title or description that doesn't match the query, or an AI Overview, ads or other features above the result. Check the live results page before rewriting.${brand.length ? "" : " No brandTerms were given: if searches for the brand name are among the rows and get far more clicks than other searches at the same position, the comparison is too strict for the rest."}`,
    };
  }

  // Two of the site's pages showing for one query.
  if (hasQuery && hasPage) {
    const byQuery = new Map<string, SearchRow[]>();
    for (const r of rows) if (r.query !== undefined && r.page !== undefined && r.impressions >= 10) byQuery.set(r.query, [...(byQuery.get(r.query) ?? []), r]);
    const found = [...byQuery.entries()]
      .map(([query, rs]) => ({ query, rs: rs.sort((a, b) => b.impressions - a.impressions) }))
      .filter(({ rs }) => rs.length >= 2 && rs[1].impressions >= rs[0].impressions * 0.2)
      .sort((a, b) => b.rs[0].impressions - a.rs[0].impressions);
    out.overlappingPages = {
      found: found.length,
      queries: found.slice(0, LIST_MAX).map(({ query, rs }) => ({ query, pages: rs.slice(0, 5).map((r) => ({ page: r.page, impressions: r.impressions, clicks: r.clicks, position: typeof r.position === "number" ? r1(r.position) : null })) })),
      note: "Each listed query showed two or more of the site's pages, each with 10+ impressions and the second with at least a fifth of the first's. Google can also show two pages side by side on one results page, which is not a problem. Group by date: if the pages take turns, they compete, and merging them (301-redirect the weaker) is the usual fix.",
    };
  }

  if (input.aiRows?.length) out.aiFeatures = aiFeatures(input.aiRows, rows, minImpr);

  // Indexing, from URL Inspection results.
  if (input.inspections?.length || input.sitemapUrls?.length) {
    const sitemap = new Set((input.sitemapUrls ?? []).map((u) => u.trim()));
    const inspected = new Map((input.inspections ?? []).map((i) => [i.url.trim(), i]));
    const notIndexed = [...inspected.values()].filter((i) => i.verdict !== undefined && i.verdict.toUpperCase() !== "PASS");
    const unknown = [...inspected.values()].filter((i) => i.verdict === undefined);
    const groups = new Map<string, string[]>();
    for (const i of notIndexed) groups.set(i.coverageState ?? "(no coverage state)", [...(groups.get(i.coverageState ?? "(no coverage state)") ?? []), i.url]);
    const notInspected = [...sitemap].filter((u) => !inspected.has(u));
    out.indexing = {
      inspected: inspected.size,
      notIndexed: notIndexed.length,
      byReason: [...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([reason, urls]) => ({
        reason,
        count: urls.length,
        ...(sitemap.size ? { inSitemap: urls.filter((u) => sitemap.has(u)).length } : {}),
        examples: urls.slice(0, 10),
      })),
      ...(unknown.length ? { noVerdict: `${unknown.length} inspection ${unknown.length === 1 ? "result" : "results"} had no verdict (the inspection may have failed) and were not counted.` } : {}),
      ...(sitemap.size ? { sitemapUrls: sitemap.size, sitemapNotInspected: notInspected.length, ...(notInspected.length ? { notInspectedExamples: notInspected.slice(0, 10) } : {}) } : {}),
      note: `A URL counts as indexed only when its verdict is PASS. ${sitemap.size ? "URLs in the sitemap are ones the site asks Google to index, so those not indexed matter most. " : "Pass sitemapUrls to see which of these the site asks Google to index. "}URLs were matched as exact strings, so a trailing slash or http/https difference counts as a different URL. Google allows 2,000 inspections a day per property.`,
    };
  }

  out.dataLimits = [...dataLimits, `Search Console data usually arrives 2-3 days late, and the latest days can still change (${DATA_HELP}).`];
  out.notChecked = "Nothing was fetched. Only the rows and inspections passed in were read; Search Console returns only the top rows, so rows past its limit or the limit asked for, and dates outside the request, were not seen. The live results pages, the pages' content and conversions were not checked.";
  out.sources = [PERF_HELP, DATA_HELP, ...(input.aiRows?.length ? [AI_HELP] : [])];
  return out;
}
