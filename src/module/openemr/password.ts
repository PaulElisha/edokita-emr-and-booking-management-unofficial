/** @format */

import { randomInt } from "node:crypto";

export function generateOpenEMRPassword(): string {
 const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
 const lower = "abcdefghijkmnpqrstuvwxyz";
 const digits = "23456789";
 const special = "!@#$%_-+=";
 const all = upper + lower + digits + special;
 const pick = (s: string) => s[randomInt(s.length)];
 const chars = [pick(upper), pick(lower), pick(digits), pick(special)];
 for (let i = 0; i < 14; i++) chars.push(pick(all));
 for (let i = chars.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [chars[i], chars[j]] = [chars[j], chars[i]];
 }
 return chars.join("");
}
