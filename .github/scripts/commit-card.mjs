// Generates output/commit_activity.svg from commits authored by a user.
// Uses the commit Search API instead of the contribution calendar, because
// the calendar can be empty/stale for some accounts.
// Usage: GH_TOKEN=... node commit-card.mjs <user> [outfile]
import { writeFileSync } from "node:fs";

const user = process.argv[2] ?? "musugi";
const out = process.argv[3] ?? "output/commit_activity.svg";
const token = process.env.GH_TOKEN;
const TZ_OFFSET_H = 9; // Tokyo
const WEEKS = 26;

async function fetchCommitDates() {
  const dates = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(
      `https://api.github.com/search/commits?q=author:${user}&sort=author-date&order=desc&per_page=100&page=${page}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "commit-card",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
    );
    if (!res.ok) throw new Error(`Search API ${res.status}: ${await res.text()}`);
    const json = await res.json();
    for (const it of json.items) dates.push(it.commit.author.date);
    if (json.items.length < 100) return { dates, total: json.total_count };
    await new Promise((r) => setTimeout(r, 2500)); // stay under search rate limit
  }
  return { dates, total: dates.length };
}

const dayKey = (d) => new Date(d.getTime() + TZ_OFFSET_H * 3600e3).toISOString().slice(0, 10);
const addDays = (key, n) => {
  const d = new Date(key + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const { dates, total } = await fetchCommitDates();
const perDay = new Map();
for (const s of dates) {
  const k = dayKey(new Date(s));
  perDay.set(k, (perDay.get(k) ?? 0) + 1);
}

const today = dayKey(new Date());
const active = [...perDay.keys()].sort();

// longest streak
let longest = 0, run = 0, prev = null;
for (const k of active) {
  run = prev && addDays(prev, 1) === k ? run + 1 : 1;
  longest = Math.max(longest, run);
  prev = k;
}
// current streak (today may still be empty)
let current = 0;
let cursor = perDay.has(today) ? today : addDays(today, -1);
while (perDay.has(cursor)) { current++; cursor = addDays(cursor, -1); }

// heatmap: columns = weeks (Sun..Sat), ending with this week
const todayDow = new Date(today + "T00:00:00Z").getUTCDay();
const start = addDays(today, -(todayDow + (WEEKS - 1) * 7));
const levels = ["#2a221b", "#5a2a10", "#8f3a0e", "#c2440f", "#ff6a1f"];
const level = (n) => (n === 0 ? 0 : n < 2 ? 1 : n < 4 ? 2 : n < 7 ? 3 : 4);
const CELL = 11, GAP = 3, X0 = 20, Y0 = 130;
let cells = "";
for (let w = 0; w < WEEKS; w++) {
  for (let d = 0; d < 7; d++) {
    const k = addDays(start, w * 7 + d);
    if (k > today) continue;
    const n = perDay.get(k) ?? 0;
    cells += `<rect x="${X0 + w * (CELL + GAP)}" y="${Y0 + d * (CELL + GAP)}" width="${CELL}" height="${CELL}" rx="2" fill="${levels[level(n)]}"><title>${k}: ${n} commit${n === 1 ? "" : "s"}</title></rect>\n    `;
  }
}
const last6 = [...perDay.entries()].filter(([k]) => k >= start).reduce((a, [, n]) => a + n, 0);

const stat = (x, value, label, unit = "") => `
  <text x="${x}" y="88" text-anchor="middle" font-size="26" font-weight="bold" fill="#f3f3f3">${value}<tspan font-size="12" font-weight="normal" fill="#a89f9b"> ${unit}</tspan></text>
  <text x="${x}" y="108" text-anchor="middle" font-size="11" fill="#a89f9b">${label}</text>`;

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="410" height="266" viewBox="0 0 410 266" xmlns="http://www.w3.org/2000/svg" font-family="system-ui, -apple-system, sans-serif">
  <style>
    @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
    .fade { opacity: 0; animation: fadeIn 1s ease-in forwards; }
  </style>
  <rect x="1" y="1" width="408" height="264" rx="15" ry="15" fill="#19140f" stroke-width="1"/>
  <text class="fade" x="20" y="40" font-size="18" font-weight="bold" fill="#db4c0f">Commit Activity</text>
  <text class="fade" x="390" y="40" text-anchor="end" font-size="11" fill="#a89f9b">@${user}</text>
  <g class="fade">${stat(78, total, "Total commits")}${stat(205, current, "Current streak", "days")}${stat(332, longest, "Longest streak", "days")}
  </g>
  <line x1="20" y1="58" x2="390" y2="58" stroke="#2a221b"/>
  <g class="fade">
    ${cells}</g>
  <text x="20" y="252" font-size="10" fill="#a89f9b">${last6} commits in the last ${WEEKS} weeks</text>
  <g transform="translate(${390 - 5 * 13 - 62},243)" font-size="10" fill="#a89f9b">
    <text x="0" y="9">Less</text>
    ${levels.map((c, i) => `<rect x="${28 + i * 13}" y="0" width="10" height="10" rx="2" fill="${c}"/>`).join("")}
    <text x="${28 + 5 * 13 + 2}" y="9">More</text>
  </g>
</svg>
`;
writeFileSync(out, svg);
console.log(`wrote ${out}: total=${total} current=${current} longest=${longest} last${WEEKS}w=${last6}`);
