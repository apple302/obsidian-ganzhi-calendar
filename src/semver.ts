/**
 * 语义化版本号对比（支持 "1.2.1", "v1.3.0" 等格式）
 * 返回：1 (a > b), -1 (a < b), 0 (a === b)
 */
export function compareSemver(a: string, b: string): number {
  const cleanA = a.trim().replace(/^v/i, "").split("-")[0];
  const cleanB = b.trim().replace(/^v/i, "").split("-")[0];
  const partsA = cleanA.split(".").map((n) => parseInt(n, 10) || 0);
  const partsB = cleanB.split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length, 3);

  for (let i = 0; i < len; i++) {
    const va = partsA[i] ?? 0;
    const vb = partsB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function normalizeVersionTag(tag: string): string {
  return tag.trim().replace(/^v/i, "");
}

export function isValidVersionString(ver: string): boolean {
  return /^\d+\.\d+\.\d+/.test(ver.trim().replace(/^v/i, ""));
}
