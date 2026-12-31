// Reads data that came from somewhere else. Each of these throws when it is not as expected.

export type Fields = Record<string, unknown>;

export function object(data: unknown, what = "This"): Fields {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error(`${what} is no object`);
  return data as Fields;
}
export function list<T>(data: unknown, read: (item: unknown) => T, what = "This"): T[] {
  if (!Array.isArray(data)) throw new Error(`${what} is no list`);
  return data.map(read);
}
export function text(data: unknown, what = "This"): string {
  if (typeof data !== "string") throw new Error(`${what} is no text`);
  return data;
}
export function number(data: unknown, what = "This"): number {
  if (typeof data !== "number" || !Number.isFinite(data)) throw new Error(`${what} is no number`);
  return data;
}
export function flag(data: unknown, what = "This"): boolean {
  if (typeof data !== "boolean") throw new Error(`${what} is neither true nor false`);
  return data;
}
export function oneOf<const T extends string>(data: unknown, options: readonly T[], what = "This"): T {
  const found = options.find((option) => option === data);
  if (found === undefined) throw new Error(`${what} has to be one of ${options.join(", ")}`);
  return found;
}
export const orNull = <T>(data: unknown, read: (data: unknown) => T): T | null =>
  data === null || data === undefined ? null : read(data);

/** The data is fine, but this code is too old for it. */
export class NewerFormat extends Error {}

/**
 * Stops at data in a format that is newer than `known`. Data without a number is from before there were numbers, and
 * has format 1. Call this before anything else is read, because a newer format can differ in all of it.
 */
export function checkFormat(data: Fields, known: number, what: string): void {
  const format = data.format === undefined ? 1 : number(data.format, "format");
  if (format > known) throw new NewerFormat(`${what} has format ${format}, but this version knows only up to ${known}`);
}
