#!/usr/bin/env node
// Print verification / sign-in codes that reached the relay in the last N minutes, one line each.
// Reads the admin API (held requests + forward log), so only codes that appear in the
// subject are visible. Used by the scheduled Cloud Agents automation that posts codes to Slack.
//
//   WORKER_URL=... ADMIN_BEARER_TOKEN=... node scripts/recent-codes.mjs [--minutes 3]
const args = process.argv.slice(2);
const minutesFlag = args.indexOf("--minutes");
const minutes = minutesFlag === -1 ? 3 : Number(args[minutesFlag + 1]);
const url = process.env.WORKER_URL;
const token = process.env.ADMIN_BEARER_TOKEN;
if (!url || !token) {
  console.error("WORKER_URL and ADMIN_BEARER_TOKEN must be set");
  process.exit(2);
}
if (!Number.isFinite(minutes) || minutes <= 0) {
  console.error("--minutes must be a positive number");
  process.exit(2);
}

// "880404 is your X verification code", "Your X confirmation code is 386434",
// "SpaceXAI sign-in code: 608-986".
const CODE = /\b(\d{3}-\d{3}|\d{6})\b/;
const isCodeSubject = (subject) => /code/i.test(subject) && CODE.test(subject);

async function get(path) {
  const res = await fetch(new URL(path, url), { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status} ${await res.text()}`);
  return res.json();
}

// Timestamps from the relay are UTC "YYYY-MM-DD HH:MM:SS".
const parseUtc = (s) => Date.parse(`${s.replace(" ", "T")}Z`);

const since = Date.now() - minutes * 60_000;
const [held, log] = await Promise.all([get("/requests"), get("/log")]);
const seen = new Set();
const codes = [];
for (const { alias, subject, at } of [
  ...held.map((r) => ({ alias: r.alias, subject: r.subject ?? "", at: r.received_at })),
  ...log.map((r) => ({ alias: r.alias, subject: r.subject ?? "", at: r.sent_at })),
]) {
  if (!isCodeSubject(subject) || parseUtc(at) < since) continue;
  const code = subject.match(CODE)[1];
  const key = `${alias}|${code}`;
  if (seen.has(key)) continue;
  seen.add(key);
  codes.push({ alias, code, subject, at });
}
codes.sort((a, b) => parseUtc(a.at) - parseUtc(b.at));
for (const c of codes) console.log(`${c.alias}@xai.mr.pear.so: ${c.code} (${c.subject}, received ${c.at} UTC)`);
