// A small arithmetic evaluator for the `calc` tool: no eval, no access to anything. Lines are `expression` or `name = expression`;
// a name can be used in later lines. + - * / ^ % ( ), unary minus, numbers like 1_000 and 2.5e3, and a few functions.
const FUNCTIONS: Record<string, (...n: number[]) => number> = {
  ceil: Math.ceil, floor: Math.floor, round: (x, digits = 0) => Math.round(x * 10 ** digits) / 10 ** digits,
  abs: Math.abs, sqrt: Math.sqrt, min: Math.min, max: Math.max, log2: Math.log2, log10: Math.log10, ln: Math.log,
}
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E }

export class CalcError extends Error {}

export function evaluate(expression: string, vars: Record<string, number> = {}): number {
  const tokens = expression.match(/\s*(\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z_0-9]*|[-+*/^%(),])/gy)?.map((t) => t.trim()) ?? []
  if (tokens.join("").length !== expression.replace(/\s+/g, "").length) throw new CalcError(`unexpected character in "${expression}"`)
  let at = 0
  const peek = () => tokens[at]
  const take = (expected?: string) => {
    const t = tokens[at++]
    if (expected && t !== expected) throw new CalcError(`expected "${expected}" in "${expression}"`)
    return t
  }
  const primary = (): number => {
    const t = take()
    if (t === undefined) throw new CalcError(`expression ends too early: "${expression}"`)
    if (t === "(") {
      const value = sum()
      take(")")
      return value
    }
    if (t === "-") return -power()
    if (t === "+") return power()
    if (/^[\d.]/.test(t)) return Number(t.replace(/_/g, ""))
    const name = t.toLowerCase()
    if (peek() === "(") {
      const fn = FUNCTIONS[name]
      if (!fn) throw new CalcError(`unknown function "${t}"`)
      take("(")
      const args = [sum()]
      while (peek() === ",") {
        take(",")
        args.push(sum())
      }
      take(")")
      return fn(...args)
    }
    if (t in vars) return vars[t]!
    if (name in CONSTANTS) return CONSTANTS[name]!
    throw new CalcError(`unknown name "${t}"`)
  }
  const power = (): number => {
    const base = primary()
    if (peek() !== "^") return base
    take()
    return base ** power() // right-associative, and -2^2 is -(2^2) because the unary minus above wraps power()
  }
  const product = (): number => {
    let value = power()
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = take()
      const right = power()
      if ((op === "/" || op === "%") && right === 0) throw new CalcError(`division by zero in "${expression}"`)
      value = op === "*" ? value * right : op === "/" ? value / right : value % right
    }
    return value
  }
  const sum = (): number => {
    let value = product()
    while (peek() === "+" || peek() === "-") value = take() === "+" ? value + product() : value - product()
    return value
  }
  const result = sum()
  if (at < tokens.length) throw new CalcError(`cannot read "${tokens.slice(at).join(" ")}" in "${expression}"`)
  return result
}

export const show = (n: number) => (Number.isInteger(n) ? String(n) : Number(n.toPrecision(10)).toString())

/** Evaluates lines in order. A line that fails is reported, and the lines after it still run. */
export function run(lines: string[]): { line: string; name?: string; value?: number; error?: string }[] {
  const vars: Record<string, number> = {}
  return lines
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const assign = /^([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.+)$/.exec(line)
      try {
        const value = evaluate(assign ? assign[2]! : line, vars)
        if (!Number.isFinite(value)) throw new CalcError("the result is not a finite number")
        if (assign) vars[assign[1]!] = value
        return { line, name: assign?.[1], value }
      } catch (error) {
        return { line, error: error instanceof Error ? error.message : String(error) }
      }
    })
}
