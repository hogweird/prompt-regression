export interface DiffOp {
  op: "eq" | "del" | "ins";
  text: string;
}

type Edit = { op: DiffOp["op"]; i: number };

// past this many edits the trace gets big and the diff useless anyway
const MAX_EDITS = 4000;

/**
 * Myers' O(ND) diff. Returns edits referencing a (eq/del) or b (ins) by index.
 * Falls back to "delete everything, insert everything" for huge differences.
 */
function myers<T>(a: readonly T[], b: readonly T[]): Edit[] {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, MAX_EDITS);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];

  let found = false;
  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)
          ? v[offset + k + 1]!
          : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break outer;
      }
    }
  }
  if (!found) {
    return [...a.map((_, i) => ({ op: "del" as const, i })), ...b.map((_, i) => ({ op: "ins" as const, i }))];
  }

  const edits: Edit[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const tv = trace[d]!;
    const k = x - y;
    const prevK = k === -d || (k !== d && tv[offset + k - 1]! < tv[offset + k + 1]!) ? k + 1 : k - 1;
    const prevX = tv[offset + prevK]!;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      edits.push({ op: "eq", i: --x });
      y--;
    }
    if (d > 0) edits.push(x === prevX ? { op: "ins", i: prevY } : { op: "del", i: prevX });
    x = prevX;
    y = prevY;
  }
  return edits.reverse();
}

export function diffLines(a: string, b: string): DiffOp[] {
  const x = a.split("\n");
  const y = b.split("\n");
  return myers(x, y).map((e) => ({ op: e.op, text: e.op === "ins" ? y[e.i]! : x[e.i]! }));
}

/**
 * Word-level diff, whitespace kept as its own tokens so the text can be put
 * back together exactly.
 */
export function diffWords(a: string, b: string): DiffOp[] {
  const x = a.split(/(\s+)/).filter(Boolean);
  const y = b.split(/(\s+)/).filter(Boolean);
  const raw = myers(x, y).map((e) => ({ op: e.op, text: e.op === "ins" ? y[e.i]! : x[e.i]! }));
  return cleanup(raw);
}

/**
 * Raw word diffs come out choppy: "it yesterday" -> "your order today" keeps
 * the spaces as matches and alternates del/ins around them. A whitespace-only
 * match between two changes is folded into the change, and each changed run
 * becomes one del followed by one ins.
 */
function cleanup(ops: DiffOp[]): DiffOp[] {
  const out: DiffOp[] = [];
  let del = "";
  let ins = "";
  const flush = () => {
    if (del) out.push({ op: "del", text: del });
    if (ins) out.push({ op: "ins", text: ins });
    del = ins = "";
  };
  const changedAt = (i: number) => ops[i] !== undefined && ops[i]!.op !== "eq";
  ops.forEach((o, i) => {
    const glue = o.op === "eq" && /^\s+$/.test(o.text) && changedAt(i - 1) && changedAt(i + 1);
    if (o.op === "del" || glue) del += o.text;
    if (o.op === "ins" || glue) ins += o.text;
    if (o.op === "eq" && !glue) {
      flush();
      const last = out.at(-1);
      if (last?.op === "eq") last.text += o.text;
      else out.push({ ...o });
    }
  });
  flush();
  return out;
}
