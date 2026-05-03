export interface DiffOp {
  op: "eq" | "del" | "ins";
  text: string;
}

/** line i vs line i. good enough for now */
export function diffLines(a: string, b: string): DiffOp[] {
  const x = a.split("\n");
  const y = b.split("\n");
  const out: DiffOp[] = [];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === y[i]) {
      out.push({ op: "eq", text: x[i]! });
      continue;
    }
    if (x[i] !== undefined) out.push({ op: "del", text: x[i]! });
    if (y[i] !== undefined) out.push({ op: "ins", text: y[i]! });
  }
  return out;
}
