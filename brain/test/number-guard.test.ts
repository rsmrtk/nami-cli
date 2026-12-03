import { expect, test } from "bun:test"
import { NumberGuard } from "../plugin/number-guard"
import { cellNumber, moneyFigures, tableTotalIssues } from "../tool/_shared/numbers"

const table = (training: string) => `
| Рядок | A (40 rps) |
|---|---|
| GPU асистент baseline | 14×730×1,7662 = 18 050 |
| GPU пік-надбавка (OD) | 31×60×2,8035 = 5 215 |
| Реранкер GPU | ~1 625 |
| Фрод CPU (c7i RI) | 3×730×0,2686 = 588 |
| Навчання | ${training} |
| Векторна БД | 316 |
| Сховище фіч | ~450 (350–600) |
| EKS + NAT | ~116 |
| Спостережуваність | ~800 |
| **РАЗОМ** | **~27,6k (25–30k)** |
`

test("numbers in table cells are read the way a person reads them", () => {
  expect(cellNumber("14×730×1,7662 = 18 050")).toBe(18050)
  expect(cellNumber("~27,6k (25–30k)")).toBe(27600)
  expect(cellNumber("~400 (250–650)")).toBe(400)
  expect(cellNumber("так")).toBeUndefined()
})

test("a total that does not match its rows is found, one that does is left alone", () => {
  expect(tableTotalIssues(table("~400 (250–650)"))).toEqual([])
  expect(tableTotalIssues(table("~4 000"))).toHaveLength(1)
  expect(tableTotalIssues(table("~4 000"))[0]).toContain("A (40 rps)")
})

test("money figures are counted, plain prose is not", () => {
  expect(moneyFigures("коштує $25 000, ще $3, і 12 $")).toBe(3)
  expect(moneyFigures("нічого про гроші")).toBe(0)
})

test("the guard says what the session really did, from its own record, and stays silent on non-money text", async () => {
  const guard = await NumberGuard({} as never)
  const money = "A: $27 600, B: $36 000, C: $70 000 на місяць"
  const bare = { text: money }
  await guard["experimental.text.complete"]!({ sessionID: "s1", messageID: "m", partID: "p" }, bare)
  expect(bare.text).toContain("не було жодного виклику calc")
  expect(bare.text).toContain("aws-price не викликався")
  await guard["tool.execute.after"]!({ tool: "calc", sessionID: "s2", callID: "c", args: {} }, { title: "", metadata: {}, output: "" })
  await guard["tool.execute.after"]!({ tool: "aws-price", sessionID: "s2", callID: "c", args: { instance_types: ["G6E.2xlarge"] } }, { title: "", metadata: {}, output: "" })
  const checked = { text: money }
  await guard["experimental.text.complete"]!({ sessionID: "s2", messageID: "m", partID: "p" }, checked)
  expect(checked.text).toContain("calc викликано 1 разів")
  expect(checked.text).toContain("g6e.2xlarge")
  const quiet = { text: "Привіт, це звичайна відповідь без грошей." }
  await guard["experimental.text.complete"]!({ sessionID: "s1", messageID: "m", partID: "p" }, quiet)
  expect(quiet.text).toBe("Привіт, це звичайна відповідь без грошей.")
})
