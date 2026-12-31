// Sums and small helpers used by both the web app and the widget.
// The widget is one pasted script, so this file must not import anything.

// What a heart says, in the words of the country it was sent from.
export const THINKING = { PE: "Pensando en ti", US: "Thinking of you" };

// A code is "project.supabase.co~publishable key~secret token".
export function encodeCode({ host, key, token }) {
  return [host, key, token].join("~");
}

// Takes a bare code or a full invite link. Returns null if it is neither.
export function decodeCode(text) {
  const code = String(text || "").trim().split("#").pop();
  const match = /^([a-z0-9]+\.supabase\.co)~([\w.-]+)~([0-9a-f]{64})$/.exec(code);
  return match && { host: match[1], key: match[2], token: match[3] };
}

export function rpcUrl(host, name) {
  return `https://${host}/rest/v1/rpc/together_${name}`;
}

// Dates are plain days ("2023-09-14") with no time zone, so a day count never
// shifts because of the clock.
function dayNumber(day) {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

export function dayOf(date) {
  const two = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function daysBetween(from, to) {
  return dayNumber(to) - dayNumber(from);
}

// Calendar years, months and days between two plain days, as people count them.
export function calendarSpan(from, to) {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months -= 1;
  // Step the start forward by whole months, holding to the last day of short ones.
  const y = y1 + Math.floor((m1 - 1 + months) / 12);
  const m = (((m1 - 1 + months) % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const anchor = Date.UTC(y, m, Math.min(d1, lastDay)) / 86400000;
  return { years: Math.floor(months / 12), months: months % 12, days: dayNumber(to) - anchor };
}

export function plural(n, word) {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

export function spanText({ years, months, days }) {
  const parts = [];
  if (years) parts.push(plural(years, "year"));
  if (months) parts.push(plural(months, "month"));
  if (days || !parts.length) parts.push(plural(days, "day"));
  return parts.join(", ");
}

export function distanceKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function hasPlace(person) {
  return person.lat !== null && person.lon !== null;
}

// null: a place is missing. near: too close for the rounded places to tell apart.
export function distanceBetween(me, them) {
  if (!hasPlace(me) || !hasPlace(them)) return null;
  const km = distanceKm(me, them);
  const value = Math.round(me.miles ? km / 1.609344 : km);
  return { near: km < 3, value, unit: me.miles ? "miles" : "km" };
}

export function ago(at, now) {
  const minutes = Math.max(0, Math.floor((now - at) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour")} ago`;
  return `${plural(Math.floor(hours / 24), "day")} ago`;
}
