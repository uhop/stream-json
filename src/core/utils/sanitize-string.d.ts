/**
 * Internal: escapes a string for JSON text, without the surrounding quotes.
 * Shared by the JSON and JSONC stringers. Not part of the public API.
 */
declare function sanitizeString(value: string): string;

export default sanitizeString;
export {sanitizeString};
