const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

/**
 * Phone numbers: an optional `+` and country code, then groups of digits separated by spaces, dots, dashes or
 * parentheses, with at least 9 digits in all. Version numbers (`3.2.1`), years and year ranges (`2019-2023`) have
 * too few.
 */
const PHONE =
  /(?<![\w.])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])(?:\d{2,4}[\s.-]){0,2}\d{3,4}(?!\w|\.\d)/g;

/** Replace email addresses and phone numbers with `[email]` and `[phone]`, for transcripts. */
export function redact(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(PHONE, (match) => (match.replace(/\D/g, '').length >= 9 ? '[phone]' : match));
}
