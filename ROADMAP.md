# Roadmap

What isn't built yet, what's weak in what is built, and what can't be measured or trusted fully yet. Ordered by how much each would improve the advice.

## Not built yet

1. **Live data.** Google Analytics, ad platforms and Stripe. Today most diagnoses run on numbers you type in or on labelled assumptions. This is the biggest gap. Since 2026-12-10, `check_search_console` reads Search Console data that another MCP server or a CSV export provides, rather than this server signing in to Google; the same pattern could cover the others. Since 2026-12-22 it also reads rows from Google's own Search Console MCP server and generative AI rows. Tried on rows from a signed-in call to that server for one real property, too small to test most of the lists.
2. **Done 2026-10-05:** the three playbooks the evaluations showed were needed: founder-led-sales, activation-and-analytics and marketplace-and-registry-listings (mobile app stores: app-store-discovery).
3. **The agent channel in strategy answers.** Done 2026-10-05: scan_source reports an MCP server and check_answer with agentChannel requires a line on how coding agents find and choose it.

## Known weak spots

4. **Evidence qualifiers still get dropped.** This was the top named error in the latest evaluation (12 times in 18 runs). `check_answer` catches some by matching each labelled claim to a playbook passage: the one a quoted phrase comes from, else the best hit in a playbook the sentence names, else search. Since 2026-10-13 a longer label on a lower-ranked passage no longer outweighs a better match that carries the answer's label as written; that fixed a false flag seen in 2 of 3 self-assessment runs. Sentences that blend two passages are still matched to one.
5. **Moves still get bundled.** `check_answer` flags moves that combine several actions or lack a test or stop line, but agents don't always fix what it flags (6 bundled moves and 3 missing tests or stops in 18 runs).
6. **Plain language.** Unexplained jargon still appears (9 times in 18 runs), mostly terms the jargon check doesn't know.

## Not yet measured or fully trusted

7. **Breadth is untested.** Every evaluation case so far is a developer tool or a gaming hobby product. The ecommerce, local-services, consumer-app, marketplace, professional-services and retail playbooks have never been scored. New cases are needed for those business types.
8. **Some research figures still come from search snippets.** On 2026-10-05 a re-verification pass read the primary sources behind the snippet-only citations in all research notes: about 525 confirmed and about 150 corrected, and the playbooks were updated to match. About 100 citations stay marked "re-check" because the source is paywalled, behind a bot check, or needs a contact header (SSRN, ScienceDirect, Wiley, sec.gov, Reddit). Those need a library login or another route.
9. **The agent-channel evidence is a simulation.** The test of how coding agents choose between MCP tools used a text list of tools, not a live agent session. The next test is a live agent loop in a small repo, scoring whether a tool is called at any step.

## Not planned

- A web interface.
- Multiple users or shared accounts, until someone besides the owner uses the free version (see VISION.md, "Where it may go").
- Memory beyond the business profiles stored on your machine.
