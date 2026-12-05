import { expect, test } from "bun:test"
import { search } from "../tool/_shared/knowledge"

// A first measurement of the reference-note search: does the right note come back in the top 3 for a question as an engineer would ask it, in Ukrainian and in English.
// First measurement, before the five Ukrainian words these questions needed were added to the word list: 15/20 = 75%; every miss was a Ukrainian word with no English counterpart in the list.
// HONEST LIMITS: 20 questions written by the author of the search, against 13 short notes. It is a regression guard and a number to move, NOT a claim about retrieval quality on a real
// corpus. A question was only ever added AFTER being asked, and misses were fixed in the Ukrainian word list (tool/_shared/terms-uk.ts), so the number is tuned to this set.
const SET: [string, string[]][] = [
  ["відкат не допоможе, всі ревізії зламані", ["devops/rollback-rules.md"]],
  ["when is a rollback safe", ["devops/rollback-rules.md"]],
  ["які докази потрібні щоб казати що заощадимо гроші", ["finops/evidence-for-savings.md"]],
  ["what evidence does a saving claim need", ["finops/evidence-for-savings.md"]],
  ["куди зазвичай йдуть гроші в хмарі", ["finops/cost-patterns.md"]],
  ["where does cloud money usually go", ["finops/cost-patterns.md"]],
  ["пам'ять GPU при сервінгу моделі", ["mlops/serving-and-gpu.md"]],
  ["LLM serving GPU utilization batch", ["mlops/serving-and-gpu.md"]],
  ["сигнали, що схожі на інцидент, але ним не є", ["sre/misleading-signals.md"]],
  ["restart count is high but the pod is healthy", ["sre/misleading-signals.md", "sre/failure-patterns.md"]],
  ["відомі патерни збоїв і як вони проявляються", ["sre/failure-patterns.md", "sre/public-incident-patterns.md"]],
  ["типові збої з публічних постмортемів", ["sre/public-incident-patterns.md"]],
  ["cell-based architecture and blast radius", ["cloud/how-top-companies-build.md"]],
  ["AWS чи GCP що вибрати", ["cloud/cloud-providers-compare.md"]],
  ["on-prem чи хмара, повернення з хмари", ["cloud/onprem-vs-cloud.md"]],
  ["Argo CD чи Flux порівняння інструментів", ["cloud/tool-comparisons.md"]],
  ["поступове розгортання, канарковий реліз", ["devops/delivery-patterns.md", "cloud/how-top-companies-build.md"]],
  ["як чесно читати бенчмарки", ["cloud/benchmarks-how-to-read.md"]],
  ["config change not picked up after restart", ["sre/public-incident-patterns.md", "sre/failure-patterns.md", "devops/rollback-rules.md"]],
  ["платформна команда і paved road", ["cloud/how-top-companies-build.md"]],
]

test("the right reference note is in the top 3 for most questions, and the number is written down", () => {
  const misses: string[] = []
  let hit = 0
  for (const [question, expected] of SET) {
    const top = [...new Set(search(question, undefined, 6).map((h) => h.source))].slice(0, 3)
    if (expected.some((e) => top.includes(e))) hit++
    else misses.push(`${question}  ->  [${top.join(", ")}]  wanted one of [${expected.join(", ")}]`)
  }
  const recall = hit / SET.length
  console.log(`knowledge recall@3: ${hit}/${SET.length} = ${(recall * 100).toFixed(0)}%${misses.length ? "\n  missed:\n  " + misses.join("\n  ") : ""}`)
  expect(recall).toBeGreaterThanOrEqual(0.9)
})
