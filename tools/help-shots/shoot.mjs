// Takes each screen's picture, light and dark. `X`: name, page, the words it starts at (null: the top), its height
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.NODE_PATH + "/")("playwright");
const [, , OUT, TEAM] = process.argv;
const L = "http://localhost:3112";
const O = "/sandbar/admin",
  LG = O + "/leagues/volleyball",
  SE = LG + "/seasons/2027-winter";
// name, page, the words the picture starts at (null: the top), its height, anything to press first
const X = [
  ["dashboard", O, null, 740],
  ["admins", O + "/admins", null, 770],
  ["privacy", O + "/settings", "Privacy", 470],
  ["venues", O + "/venues", null, 460],
  ["league-scorecards", LG + "/settings", "Scorecards", 690],
  ["league-standings", LG + "/settings", "Standings", 720],
  ["players", O + "/players", null, 560],
  ["refs", LG + "/refs", null, 430],
  ["new-season", LG + "/seasons/new", null, 720],
  ["import-season", LG + "/seasons/import", null, 760],
  ["season", SE, null, 1120],
  ["season-dates", SE + "/settings", "Dates", 620],
  ["season-venues", SE + "/venues", null, 520],
  ["teams", SE + "/teams", null, 560],
  ["team", SE + "/teams/" + TEAM, null, 760],
  ["season-refs", SE + "/refs", "Who refs each venue", 700],
  ["generate", SE + "/schedule", null, 900],
  ["schedule-games", SE + "/schedule", "Tue, Dec 29", 520],
  ["season-playoffs", SE + "/playoffs", null, 1040],
  ["ref-card", "/s/local-test-ref-link-000000000001", null, 800],
  ["scores", SE + "/scores", null, 820],
  ["change-night", SE + "/change-night", null, 900],
  ["message", SE + "/message", null, 560],
  ["pages", O + "/pages", null, 560],
  ["activity", O + "/activity", null, 320],
  ["public", "/sandbar/2027-winter", null, 800],
  ["checker", SE + "/schedule", "CHECK", 760],
];
(async () => {
  const b = await chromium.launch();
  const jobs = [];
  for (const cs of ["dark", "light"]) for (const x of X) jobs.push([cs, x]);
  const ctx = {};
  for (const cs of ["dark", "light"]) {
    ctx[cs] = await b.newContext({
      viewport: { width: 390, height: 1100 },
      colorScheme: cs,
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
    });
    const p = await ctx[cs].newPage();
    await p.goto(`${L}/auth/confirm?token_hash=x&type=email&next=${L}/sandbar/admin`);
    await p.waitForTimeout(800);
    await p.close();
  }
  await Promise.all(
    [0, 1, 2, 3].map(async () => {
      for (let j; (j = jobs.shift()); ) {
        const [cs, [n, u, from, h]] = j;
        const p = await ctx[cs].newPage();
        p.setDefaultTimeout(20000);
        try {
          await p.goto(L + u);
          await p.waitForTimeout(1800);
          await p.addStyleTag({ content: "nextjs-portal,footer{display:none!important}" });
          let y = 0;
          if (from == "CHECK") {
            await p
              .getByRole("button", { name: "Schedule checker" })
              .or(p.getByRole("tab", { name: "Schedule checker" }))
              .first()
              .click();
            await p.waitForTimeout(800);
            y = (await p.getByText("Schedule checker").first().boundingBox()).y - 16;
          } else if (from)
            y = Math.max(0, (await p.getByText(from, { exact: true }).first().boundingBox()).y - 22 + (await p.evaluate(() => scrollY)));
          const H = await p.evaluate(() => document.documentElement.scrollHeight);
          await p.screenshot({ path: `${OUT}/${n}-${cs}.png`, fullPage: true, clip: { x: 0, y, width: 390, height: Math.min(h, H - y) } });
        } catch (e) {
          console.log(cs, n, e.message.slice(0, 150));
        }
        await p.close();
      }
    }),
  );
  await b.close();
})();
