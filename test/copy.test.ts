import { describe, it, expect } from "vitest";
import { analyzeCopy, checkLimits, countSyllables } from "../src/lib/copy.js";
import { countChars, PLATFORM_LIMITS } from "../src/lib/platformLimits.js";
import { buildUtm } from "../src/lib/utm.js";

describe("copy analysis", () => {
  it("flags hype and writer-centric framing", () => {
    const r = analyzeCopy("We built a revolutionary, seamless platform. Our team leverages cutting-edge AI. We are the best. Our mission is our customers.");
    const msgs = r.flags.map((f) => f.message).join("\n");
    expect(msgs).toMatch(/revolutionary/);
    expect(msgs).toMatch(/seamless/);
    expect(msgs).toMatch(/cutting-edge/);
    expect(msgs).toMatch(/leverage/);
    expect(r.flags.some((f) => f.type === "framing")).toBe(true);
  });
  it("does not flag substrings", () => {
    const r = analyzeCopy("Misleading breakfast reports.");
    expect(r.flags.filter((f) => f.type === "vague")).toHaveLength(0);
  });
  it("readability is sane", () => {
    const easy = analyzeCopy("Send the file. Get paid. It takes two minutes.").readability;
    const hard = analyzeCopy("Organizational transformation initiatives necessitate comprehensive stakeholder alignment methodologies.").readability;
    expect(easy.fleschReadingEase).toBeGreaterThan(hard.fleschReadingEase);
    expect(countSyllables("table")).toBe(2);
    expect(countSyllables("cat")).toBe(1);
  });
});

describe("limits", () => {
  it("counts CJK double and X links as 23", () => {
    expect(countChars("日本語", "cjk-double")).toBe(6);
    expect(countChars("abc", "cjk-double")).toBe(3);
    expect(countChars("see https://example.com/a/very/long/path/that/goes/on", "x-links-23")).toBe(4 + 23);
  });
  it("checks google rsa", () => {
    const r = checkLimits("google_rsa", { headline: ["Short headline", "This headline is definitely way too long"] });
    expect(r.checks.map((c) => c.status)).toEqual(["ok", "over_max"]);
  });
  it("unverified limits never hard-fail", () => {
    PLATFORM_LIMITS.__test = { label: "test", counting: "plain", source: "", fields: { text: { max: 10, verified: false } } };
    try {
      expect(checkLimits("__test", { text: "x".repeat(11) }).checks[0].status).toBe("unverified_limit");
    } finally {
      delete PLATFORM_LIMITS.__test;
    }
  });
  it("LinkedIn intro text allows 3,000 characters", () => {
    expect(checkLimits("linkedin_single_image", { intro_text: "x".repeat(700) }).checks[0].status).toBe("over_recommended");
    expect(checkLimits("linkedin_single_image", { intro_text: "x".repeat(3001) }).checks[0].status).toBe("over_max");
  });
  it("counts Apple's keyword field in UTF-8 bytes and other App Store fields in characters", () => {
    const ja = "瞑想,睡眠,集中,習慣,タイマー,ポモドーロ,勉強,記録,呼吸法,リラックス"; // 38 characters, 96 bytes: fits
    const k = checkLimits("app_store", { keywords: ja }).checks[0];
    expect(k).toMatchObject({ length: 96, unit: "bytes", status: "ok" });
    expect(checkLimits("app_store", { keywords: ja + ",瞑想アプリ" }).checks[0]).toMatchObject({ length: 112, status: "over_max" });
    expect(checkLimits("app_store", { keywords: "focus,timer,pomodoro" }).checks[0]).toMatchObject({ length: 20, status: "ok" });
    const sub = checkLimits("app_store", { subtitle: "集中タイマーと勉強記録" }).checks[0];
    expect(sub).toMatchObject({ length: 11, status: "ok" });
    expect(sub.unit).toBeUndefined();
  });
  it("Google Play counts full-width characters as 1", () => {
    expect(checkLimits("google_play", { short_description: "あ".repeat(80) }).checks[0].status).toBe("ok");
    expect(checkLimits("google_play", { title: "x".repeat(31) }).checks[0].status).toBe("over_max");
  });
  it("rejects unknown field", () => {
    expect(() => checkLimits("google_rsa", { nope: "x" })).toThrow(/Known/);
  });
});

describe("utm", () => {
  it("normalises and warns", () => {
    const r = buildUtm({ url: "https://ex.com/p?a=1#h", source: "Newsletter", medium: "Email", campaign: "spring sale" });
    expect(r.url).toBe("https://ex.com/p?a=1&utm_source=newsletter&utm_medium=email&utm_campaign=spring-sale#h");
    expect(r.warnings.length).toBeGreaterThanOrEqual(2);
  });
  it("flags source used as medium", () => {
    const r = buildUtm({ url: "https://ex.com", source: "fb", medium: "facebook", campaign: "x" });
    expect(r.warnings.join(" ")).toMatch(/looks like a source/);
  });
});

// A founder's saved voice: words to avoid and preferred swaps, checked like the hype list. Rules that aren't
// phrases can't be matched, so they are listed as not checked instead of passing silently.
describe("copy analysis against a saved voice", () => {
  const voice = { dont: ["cheap", "best-in-town"], prefer: { users: "teams", "sign up": "start free" }, do: ["short sentences, no exclamation marks"] };
  it("flags avoided words and preferred swaps, with the replacement", () => {
    const r = analyzeCopy("Cheap plans for Users. Sign up today and invite more users.", voice);
    const msgs = r.flags.filter((f) => f.type === "voice").map((f) => f.message);
    expect(msgs.some((m) => /"cheap" ×1/.test(m))).toBe(true);
    expect(msgs.some((m) => /"users" ×2.*"teams"/.test(m))).toBe(true);
    expect(msgs.some((m) => /"sign up" ×1.*"start free"/.test(m))).toBe(true);
  });
  it("matches plurals and spacing variants but not substrings", () => {
    expect(analyzeCopy("Two user accounts.", { prefer: { user: "team" } }).flags.some((f) => f.type === "voice")).toBe(true);
    expect(analyzeCopy("Our users love it.", { prefer: { user: "team" } }).flags.some((f) => f.type === "voice")).toBe(true);
    expect(analyzeCopy("Sign\n up now.", { prefer: { "sign up": "start free" } }).flags.some((f) => f.type === "voice")).toBe(true);
    expect(analyzeCopy("For superusers and cheapskates.", { dont: ["cheap"], prefer: { users: "teams" } }).flags.some((f) => f.type === "voice")).toBe(false);
  });
  it("lists what it could not check: do rules and long dont entries", () => {
    const r = analyzeCopy("Plans for teams.", { ...voice, dont: [...voice.dont, "never talk down to beginners or make them feel slow"] });
    expect(r.flags.some((f) => f.type === "voice")).toBe(false);
    expect(r.voice?.checked).toEqual(expect.arrayContaining(["cheap", "best-in-town", "users", "sign up"]));
    expect(r.voice?.notChecked.join("\n")).toMatch(/short sentences/);
    expect(r.voice?.notChecked.join("\n")).toMatch(/never talk down/);
    expect(r.voice?.note).toMatch(/by word, not meaning/);
  });
  const voiceMsgs = (text: string, v: Parameters<typeof analyzeCopy>[1]) => analyzeCopy(text, v).flags.filter((f) => f.type === "voice");
  it("doesn't flag a word where the preferred wording already contains it", () => {
    const v = { prefer: { app: "mobile app" } };
    expect(voiceMsgs("Download the mobile app. Our mobile apps sync.", v)).toEqual([]);
    const f = voiceMsgs("The mobile app is out. Get the app now.", v);
    expect(f[0].message).toMatch(/"app" ×1/);
    expect(f[0].excerpt).toMatch(/Get the app now/);
  });
  it("matches straight and curly apostrophes alike", () => {
    expect(voiceMsgs("Don\u2019t worry about it.", { dont: ["don't worry"] })).toHaveLength(1);
    expect(voiceMsgs("Don't worry about it.", { dont: ["don\u2019t worry"] })).toHaveLength(1);
  });
  it("finds plurals that change y to ies, and not other words", () => {
    expect(voiceMsgs("For agencies and one agency.", { prefer: { agency: "studio" } })[0].message).toMatch(/×2/);
    expect(voiceMsgs("Three days, two keys.", { dont: ["day", "key"] })).toHaveLength(2);
    expect(voiceMsgs("Agent work.", { dont: ["agency"] })).toEqual([]);
  });
  it("says nothing about voice when none is given", () => {
    expect(analyzeCopy("Plans for users.").voice).toBeUndefined();
  });
});
