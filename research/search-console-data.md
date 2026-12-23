# What can an agent safely read from Google Search Console data? (checked 2026-12-10; §6 2026-12-22)

Question: `check_search_console` reads Search Console rows and URL Inspection results that another tool fetched. What do the rows mean, what do they leave out, and which checks hold up at founder traffic? Which Search Console MCP server exists for agents to fetch with, and what shape is its output?

Hop 0 (seed). Access: Google pages and the seotesting.com post were seen through WebFetch (fetch summary). A direct curl of developers.google.com was refused by the proxy (403). The mcp-search-console package was downloaded from PyPI and its source read. Already in the repo and cited, not repeated: 46.77% of clicks sit in queries Search Console hides (`query-page-outcomes.md` item 2); AI Overviews cut organic CTR (`landscape-2026.md`, Ahrefs and Seer); Performance report fields (`seo-advanced.md` §C).

## Sources

1. Google, "Performance report (Search results): About the data." Search Console Help. https://support.google.com/webmasters/answer/17011364 [read 2026-12-10; fetch summary] [first-party]
2. Google, "About Search Console data." Search Console Help. https://support.google.com/webmasters/answer/96568 [read 2026-12-10; fetch summary] [first-party]
3. Google, "Search Analytics: query." Search Console API reference. https://developers.google.com/webmaster-tools/v1/searchanalytics/query [read 2026-12-10; fetch summary] [first-party]
4. Google, "Usage limits." Search Console API. https://developers.google.com/webmaster-tools/limits [read 2026-12-10; fetch summary] [first-party]
5. AminForou (GitHub) and contributors, mcp-search-console 0.6.0 (PyPI, released 2026-12-09; MIT). https://github.com/AminForou/mcp-gsc, https://pypi.org/project/mcp-search-console/ [read 2026-12-10: package source `gsc_server.py`; README through a fetch summary]
6. Swan, N., "Striking Distance Keywords," SEOTesting, updated 9 Mar 2026. https://seotesting.com/blog/striking-distance-keywords/ [read 2026-12-10; fetch summary] [practitioner; vendor: sells SEO testing software; no outcome data]
7. Google, "A deep dive into Search Console performance data filtering and limits," Search Central Blog, Oct 2022. https://developers.google.com/search/blog/2022/10/performance-data-deep-dive [not read: the fetch returned navigation only and curl was refused]

## 1. What a row means

- Position: "The topmost position of your property in Search results is reported" when aggregated by property; by page, "the topmost position of that specific page". [first-party, 1]
- Impressions: by property, a site shown twice on one results page counts once; by page, "each unique page is counted separately". [first-party, 1] So a page-grouped table can add up to more impressions than the property total. [derived]
- An average position mixes searches, days, devices and countries; a row at 12 is not a page sitting at 12. [derived from 1]

## 2. What the rows leave out

- Data "should be available in 2-3 days"; the newest days are preliminary and "may change". [first-party, 1, 2]
- Google "might not track some queries that are made a very small number of times", and "not all queries beyond anonymized queries will be shown". [first-party, 2]
- The API "does not guarantee to return all data rows but rather top ones"; `rowLimit` is 1 to 25,000 (default 1,000), paged with `startRow`. Default `dataState` returns only finalised data. [first-party, 3]
- How far back data goes is not stated on pages 1-3; the 16-month figure often quoted was not found in what was read. [derived]
- So: never sum query rows and call it the site's traffic. Compare the rows with the property total for the same dates. [derived from 2, 3]

## 3. URL Inspection

- Quota per property: 2,000 a day and 600 a minute. [first-party, 4]
- A site with more sitemap URLs than that needs several days, or a sample, to inspect them all. [derived]

## 4. A Search Console MCP server agents can use

- mcp-search-console (AminForou/mcp-gsc): about 20 tools, MIT, Python 3.11+, run with `uvx mcp-search-console`. Releases on 17 Apr, 29 Jul, 15 Sep, 6 Nov, 8 Dec and 9 Dec 2026. [5]
- Auth: OAuth with the user's own Google account (a Desktop app client secrets file), or a service account added as a user on the property. [5]
- Output: JSON. `get_search_analytics` and `get_advanced_search_analytics` return `rows` of `{<dimension>: value, clicks, impressions, ctr, position}`, plus `coverage` with `total_clicks`, `total_impressions` and `clicks_share` (the same request with no dimensions). `position` is null for Discover, News and AI results. `batch_url_inspection` takes up to 10 URLs and returns `results` of `{url, index_verdict, coverage_state, last_crawled}`; `inspect_url_enhanced` returns `verdict` and `coverage_state`. [5, source read]
- `get_search_analytics` caps `row_limit` at 500; `get_advanced_search_analytics` pages past that. [5]
- Several other Search Console MCP servers are listed in directories; none was checked. [derived]

## 5. Checks and their basis

- **Striking distance.** Practitioners call queries just off the top results "striking distance" and suggest improving the page that ranks, linking to it, then links from other sites. Ranges vary: source 6 uses average position 11-30. No source gives outcome data. [practitioner, 6] `check_search_console` uses 8-20 by default, adjustable; that choice is a judgment call. [derived]
- **Low CTR.** No fixed CTR-by-position curve is used: CTR at a position moves with AI Overviews (see `landscape-2026.md`), ads and query type. The tool compares a row with the site's own other rows in the same position band, and lists it only when its CTR is at most half of theirs and a binomial lower tail puts the chance below 1%. Bands are narrow at the top (1-2, 2-3) because CTR falls fast there. Brand searches can be left out with `brandTerms`. [derived]
- **Overlapping pages.** A query showing two of the site's pages with real impressions each; `seo-content-and-architecture.md` gives merging and 301 as the fix when they compete. Google can show two pages on one results page, so the tool asks for a date view before acting. [derived]

## 6. Google's own MCP server and generative AI rows (checked 2026-12-22)

Sources:

8. `https://searchconsole.googleapis.com/mcp`, called directly without signing in: `initialize`, `tools/list`, `tools/call`, and its OAuth metadata at `/.well-known/oauth-protected-resource/mcp`. [read 2026-12-22]
9. Google, "Generative AI performance report (Search)." https://support.google.com/webmasters/answer/16984139; Discover version: https://support.google.com/webmasters/answer/16983858 [read 2026-12-22; fetch summary] [first-party]
10. Google Search Central Blog, 9 Dec 2026. https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms [read 2026-12-22; fetch summary] [first-party]
11. Schwartz, B., Search Engine Roundtable, 22 Dec 2026. https://www.seroundtable.com/google-search-console-mcp-42834.html [read 2026-12-22; fetch summary] [trade press]
12. Southern, M., Search Engine Journal. https://www.searchenginejournal.com/google-server-lets-ai-assistants-query-search-console-data/602670/ [read 2026-12-22; fetch summary] [trade press]
13. Claude Code docs, MCP. https://code.claude.com/docs/en/mcp [read 2026-12-22; fetch summary], and `claude mcp add --help` (2.1.347)

The server:

- It runs on Google's own API host and lists two tools, both marked read-only: `sites_list` and `query`. No URL inspection and no sitemaps. [8]
- `query` takes `siteUrl`, `startDate`, `endDate`, `dimensions`, `rowLimit` (1 to 25,000), `startRow`, `type` and `scope`. Its values are upper case (`QUERY`, `PAGE`, `GENERATIVE_AI`) where the API's are lower or camel case. Its schema returns `rows` of `{keys, clicks, impressions, ctr, position}`, none marked required. [8]
- Neither trade article found Google documentation or an announcement, and source 12 found no Google statement on whether it is meant for public use. It could change or go away without notice. [11, 12; derived]
- `tools/list` works without signing in; `tools/call` returns 401. Google's authorization server advertises no dynamic client registration, so a client needs an OAuth client ID made in the user's own Google Cloud project. [8]
- The metadata lists both `webmasters` (write) and `webmasters.readonly`. Pin the second. [8]

Setup in Claude Code [derived from 8 and 13; the OAuth client type and scope were tested with a script, this command was not]: enable the Search Console API in a Google Cloud project, create a "Desktop app" OAuth client, then run this and sign in with `/mcp`:

```bash
claude mcp add-json google-search-console '{"type":"http","url":"https://searchconsole.googleapis.com/mcp","oauth":{"clientId":"YOUR_CLIENT_ID","callbackPort":8080,"scopes":"https://www.googleapis.com/auth/webmasters.readonly"}}' --client-secret
```

Generative AI rows:

- Clicks, impressions and CTR from AI Overviews and AI Mode together, by page, country, device and date; Discover has its own report without devices. Data from 18 May 2026. [first-party, 9, 10; API reference, 3]
- "Average position and query-level breakdowns aren't included." [first-party, 10] Asking for AI data by query returns an error. [11, 12]
- The Gemini app and Search Labs experiments are not included. [first-party, 9]
- The default scope, overall, includes the AI rows. [first-party, 3] So AI and overall figures must not be added. [derived]
- A page's AI share is computed only against rows grouped by page alone: rows with a query leave out hidden queries, so they understate the page's total. [derived from 2]
- A page with no AI clicks is listed with the chance of that zero at the CTR of the site's other AI rows; on few impressions the zero says little. [derived]

Signed-in run, 2026-12-22, on one small real property, with a Desktop app OAuth client and only the `webmasters.readonly` scope [read 2026-12-22]:

- `sites_list` and `query` both worked. Rows came back as `{keys, clicks, impressions, ctr, position}`, with zeros written out; AI rows had no `position`. The same rows are in `structuredContent` and as JSON text.
- AI data by `QUERY` returned `isError` with "Request for scope GENERATIVE_AI cannot be grouped by QUERY".
- Over 28 days (under 200 impressions, no clicks) every list was empty, and the tool said how many rows were under the impression floor.
- From 18 May, 62 pages had AI impressions and each got a share of its overall impressions, none over 100%. Two pages were in striking distance. No page without AI clicks reached 20 impressions, so that list is still untested on real data.

## Open questions

- None of these checks has been run on a property with enough traffic to fill the lists. Next run: compare the striking-distance and low-CTR lists with what an SEO would pick by hand.
- Whether 8-20 or 11-30 finds more pages that then move.
- Read source 7 when a session can reach developers.google.com: it likely states the daily row cap per property.
