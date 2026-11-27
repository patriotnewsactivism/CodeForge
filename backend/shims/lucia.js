/**
 * Local stand-in for `lucia`'s Scrypt helper (used only by the test-user
 * seeding utilities in the backend modules).
 */
import crypto from "node:crypto";

const SALT = "codeforge-local";

export class Scrypt {
  async hash(password) {
    const digest = crypto.scryptSync(String(password), SALT, 32).toString("hex");
    return `scrypt:${digest}`;
  }

  async verify(hash, password) {
    const expected = String(hash).replace("scrypt:", "");
    const actual = crypto.scryptSync(String(password), SALT, 32).toString("hex");
    return expected === actual;
  }
}

export default { Scrypt };
