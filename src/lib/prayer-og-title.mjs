export function formatPrayerOgTitle(rawTitle) {
  const normalized = String(rawTitle || "代禱").replace(/\s+/g, " ").trim() || "代禱";
  const chars = Array.from(normalized);
  return chars.length > 21 ? `${chars.slice(0, 20).join("")}…` : normalized;
}
