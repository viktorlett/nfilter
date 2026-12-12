// Ids are UUIDv7 (RFC 9562): 48 bits of Unix milliseconds, then random bits. They are made by the app, stored as
// BINARY(16) in MySQL and shown as the 36-character lowercase string everywhere else (API, URLs, JSON).
// Time first means new rows land at the end of the primary key (no page splits) and ids sort in creation order.
// No Node-only imports: the browser uses isUuid too.

/** Any RFC 9562 UUID (versions 1 to 8), any case. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** The canonical (lowercase) form of a UUID, or null when `v` isn't one. */
export function normalizeUuid(v: unknown): string | null {
  return isUuid(v) ? v.toLowerCase() : null;
}

/** A UUID read from untrusted JSON (e.g. a job payload), lowercased; throws when it isn't one. */
export function requireUuid(v: unknown, name: string): string {
  const id = normalizeUuid(v);
  if (!id) throw new TypeError(`${name} is not a valid id`);
  return id;
}

/** 16 bytes for the database. Throws on anything that isn't a UUID. */
export function uuidToBytes(id: string): Buffer {
  if (!isUuid(id)) throw new TypeError(`Not a UUID: ${JSON.stringify(id)}`);
  return Buffer.from(id.replace(/-/g, ""), "hex");
}

/** The 36-character string for 16 bytes read from the database. */
export function bytesToUuid(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new TypeError(`A UUID has 16 bytes, got ${bytes.length}`);
  const h = Buffer.from(bytes.buffer, bytes.byteOffset, 16).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The creation time (Unix ms) stored in a UUIDv7. */
export function uuidv7Time(id: string): number {
  return parseInt(id.replace(/-/g, "").slice(0, 12), 16);
}

// Monotonic within this process (RFC 9562 §6.2, method 3): ids made in the same millisecond, or while the clock
// steps back, reuse the last timestamp and add a random step to the random part. So the ids of a batch insert
// sort in the order they were made, which is the order rows are shown in by default.
let lastMs = 0;
let lastRand = BigInt(0); // the 74 random bits (12 of rand_a, 62 of rand_b) of the last id
const RAND_BITS = BigInt(74);
const RAND_MAX = (BigInt(1) << RAND_BITS) - BigInt(1);

function randomBigInt(bytes: number): bigint {
  const buf = globalThis.crypto.getRandomValues(new Uint8Array(bytes));
  return buf.reduce((n, b) => (n << BigInt(8)) | BigInt(b), BigInt(0));
}

/** A new UUIDv7, later than every id made before it in this process. `now` is for tests. */
export function uuidv7(now: number = Date.now()): string {
  let ms = Math.max(now, 0);
  let rand: bigint;
  if (ms > lastMs) {
    // Start a new millisecond with the top bit clear, leaving room to count up within it.
    rand = randomBigInt(10) & (RAND_MAX >> BigInt(1));
  } else {
    ms = lastMs;
    rand = lastRand + BigInt(1) + (randomBigInt(4) & BigInt(0xffffff));
    if (rand > RAND_MAX) {
      ms += 1;
      rand = randomBigInt(10) & (RAND_MAX >> BigInt(1));
    }
  }
  lastMs = ms;
  lastRand = rand;
  const randA = (rand >> BigInt(62)) & BigInt(0xfff);
  const randB = rand & ((BigInt(1) << BigInt(62)) - BigInt(1));
  const hex =
    ms.toString(16).padStart(12, "0").slice(-12) +
    "7" +
    randA.toString(16).padStart(3, "0") +
    ((BigInt(1) << BigInt(63)) | randB).toString(16).padStart(16, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
