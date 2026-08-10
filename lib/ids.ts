/** Room codes people can read aloud: no O/0, no I/1, no S/5. */
const ALPHABET = "ABCDEFGHJKLMNPQRTUVWXYZ2346789";

export function roomCode(len = 4): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function token(): string {
  return crypto.randomUUID();
}

export function normaliseCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function cleanName(raw: unknown): string {
  return String(raw ?? "").trim().slice(0, 14);
}
