import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  hotp,
  newBackupCode,
  newTotpSecret,
  normaliseBackupCode,
  otpauthUri,
  timeStep,
  verifyTotp,
} from "../../src/modules/auth/totp.js";

// RFC 6238 Appendix B, SHA-1 key "12345678901234567890". The RFC lists 8-digit values; a 6-digit
// code is the same binary value mod 10^6, i.e. the last six digits.
const RFC_KEY = Buffer.from("12345678901234567890", "ascii");
const RFC_VECTORS: [number, string][] = [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
];

describe("TOTP (RFC 6238)", () => {
  it.each(RFC_VECTORS)("matches the RFC test vector at T=%i", (t, code) => {
    expect(hotp(RFC_KEY, timeStep(t * 1000))).toBe(code);
    expect(verifyTotp(base32Encode(RFC_KEY), code, t * 1000)).toBe(timeStep(t * 1000));
  });

  it("accepts one step of drift either way and nothing beyond", () => {
    const secret = base32Encode(RFC_KEY);
    const t = 1234567890 * 1000;
    const step = timeStep(t);
    expect(verifyTotp(secret, hotp(RFC_KEY, step - 1n), t)).toBe(step - 1n);
    expect(verifyTotp(secret, hotp(RFC_KEY, step + 1n), t)).toBe(step + 1n);
    expect(verifyTotp(secret, hotp(RFC_KEY, step - 2n), t)).toBeNull();
    expect(verifyTotp(secret, hotp(RFC_KEY, step + 2n), t)).toBeNull();
  });

  it("rejects malformed codes", () => {
    const secret = newTotpSecret();
    for (const bad of ["", "12345", "1234567", "abcdef", "12 456", "١٢٣٤٥٦"]) expect(verifyTotp(secret, bad, Date.now())).toBeNull();
  });

  it("generates 160-bit secrets and a standard otpauth URI", () => {
    const secret = newTotpSecret();
    expect(base32Decode(secret)).toHaveLength(20);
    expect(newTotpSecret()).not.toBe(secret);
    const uri = new URL(otpauthUri(secret, "ada@example.com"));
    expect(uri.protocol).toBe("otpauth:");
    expect(uri.host).toBe("totp");
    expect(decodeURIComponent(uri.pathname)).toBe("/PAYZEN:ada@example.com");
    expect(Object.fromEntries(uri.searchParams)).toEqual({ secret, issuer: "PAYZEN", algorithm: "SHA1", digits: "6", period: "30" });
  });
});

describe("base32 (RFC 4648)", () => {
  it.each([
    ["", ""],
    ["f", "MY"],
    ["fo", "MZXQ"],
    ["foo", "MZXW6"],
    ["foob", "MZXW6YQ"],
    ["fooba", "MZXW6YTB"],
    ["foobar", "MZXW6YTBOI"],
  ])("encodes %j", (raw, encoded) => {
    expect(base32Encode(Buffer.from(raw))).toBe(encoded);
    expect(base32Decode(encoded).toString()).toBe(raw);
  });

  it("refuses characters outside the alphabet", () => {
    expect(() => base32Decode("MZXW1")).toThrow();
  });
});

describe("secret encryption at rest", () => {
  const key = randomBytes(32);

  it("round-trips and never contains the plaintext", () => {
    const blob = encryptSecret(key, "JBSWY3DPEHPK3PXP", "user-1");
    expect(blob).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(blob).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(key, blob, "user-1")).toBe("JBSWY3DPEHPK3PXP");
    expect(encryptSecret(key, "JBSWY3DPEHPK3PXP", "user-1")).not.toBe(blob); // random IV
  });

  it("fails on another user's id, another key, or any tampering", () => {
    const blob = encryptSecret(key, "JBSWY3DPEHPK3PXP", "user-1");
    expect(() => decryptSecret(key, blob, "user-2")).toThrow();
    expect(() => decryptSecret(randomBytes(32), blob, "user-1")).toThrow();
    const [v, iv, ct, tag] = blob.split(".");
    const flipped = Buffer.from(ct!, "base64url");
    flipped[0] = flipped[0]! ^ 1;
    expect(() => decryptSecret(key, [v, iv, flipped.toString("base64url"), tag].join("."), "user-1")).toThrow();
    expect(() => decryptSecret(key, "v2.a.b.c", "user-1")).toThrow();
  });

  it("refuses a truncated authentication tag", () => {
    // A prefix of the real tag is a valid shorter GCM tag; accepting it would make forgery
    // a 2^32 search instead of 2^128.
    const [v, iv, ct, tag] = encryptSecret(key, "JBSWY3DPEHPK3PXP", "user-1").split(".");
    const short = Buffer.from(tag!, "base64url").subarray(0, 4).toString("base64url");
    expect(() => decryptSecret(key, [v, iv, ct, short].join("."), "user-1")).toThrow();
  });
});

describe("backup codes", () => {
  it("are 10 characters of an unambiguous alphabet", () => {
    const codes = new Set(Array.from({ length: 200 }, newBackupCode));
    expect(codes.size).toBe(200);
    for (const c of codes) expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  });

  it("normalise case, spacing and look-alike letters", () => {
    expect(normaliseBackupCode("ab3cd-ef4gh")).toBe("AB3CDEF4GH");
    expect(normaliseBackupCode(" AB3CD EF4GH ")).toBe("AB3CDEF4GH");
    expect(normaliseBackupCode("o0iL1-23456")).toBe("0011123456");
    expect(normaliseBackupCode("123456")).toBeNull();
    expect(normaliseBackupCode("ABCDE-FGHIU")).toBeNull(); // U is not in the alphabet
  });
});
