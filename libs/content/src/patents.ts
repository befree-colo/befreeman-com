/** `US12530268B2` → `US 12,530,268 B2`. */
export function patentNumber(number: string): string {
  const m = /^([A-Z]{2})(\d+)([A-Z]\d?)$/.exec(number);
  if (!m) return number;
  const [, country, digits, kind] = m;
  return `${country} ${Number(digits).toLocaleString('en-US')} ${kind}`;
}

/** The patent's public record on Google Patents. */
export function patentUrl(number: string): string {
  return `https://patents.google.com/patent/${encodeURIComponent(number)}/en`;
}
