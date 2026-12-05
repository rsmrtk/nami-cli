// The reference notes are English and an engineer asks in Ukrainian: a query with no English word found nothing at all ("перезапуск конфіг не підхопився" -> no hit). This maps the stem
// of a Ukrainian word to the English terms the notes use. Not a translator: a small list of what an operator says, extended when a real query misses. A stem matches a word that starts with it.
export const UK_TO_EN: Record<string, string[]> = {
  перезапуск: ["restart", "rollout"], перезапуст: ["restart", "rollout"], запуст: ["start", "startup"], масштабув: ["scale", "autoscaling"], розгорн: ["deploy", "rollout"], перезавант: ["restart", "reboot"], конфіг: ["config", "configmap"], налаштуван: ["config", "settings"], підхоп: ["picked", "reload", "restart"],
  відкат: ["rollback", "undo"], відкоти: ["rollback", "undo"], ревізі: ["revision", "replicaset"], пам: ["memory", "oom"], нестач: ["insufficient", "shortage"],
  под: ["pod"], контейнер: ["container"], ресурс: ["resources", "requests"], ліміт: ["limit", "limits"], тротл: ["throttling", "throttled"], процесор: ["cpu"],
  секрет: ["secret"], образ: ["image", "imagepull"], мереж: ["network", "dns"], диск: ["disk", "volume", "pvc"], том: ["volume", "pvc"], сховищ: ["storage", "storageclass"],
  вартіст: ["cost", "price", "spend"], витрат: ["cost", "spend"], економ: ["savings", "rightsizing"], простоюю: ["idle"], простій: ["idle"], метрик: ["metric", "prometheus"],
  лог: ["log", "logs"], алерт: ["alert", "alertmanager"], помилк: ["error"], збій: ["failure", "failing"], відмов: ["failure", "outage"], падає: ["crash", "crashloop", "failing"],
  масштаб: ["scale", "autoscaling", "hpa"], автоскейл: ["autoscaler", "hpa"], розгортан: ["deploy", "deployment", "rollout"], реліз: ["release", "rollout"],
  сервіс: ["service", "endpoints"], ендпоінт: ["endpoints", "endpoint"], селектор: ["selector", "labels"], черг: ["queue"], затримк: ["latency"], тайм: ["timeout"],
  сертифікат: ["certificate", "tls"], доступ: ["access", "rbac", "permissions"], безпек: ["security"], квот: ["quota", "resourcequota"], вузл: ["node", "nodes"],
  кластер: ["cluster"], завдан: ["job", "cronjob"], розклад: ["cron", "schedule", "cronjob"], накопич: ["pile", "accumulate", "concurrencypolicy"], пробa: ["probe"], проб: ["probe", "readiness", "liveness"],
  готовн: ["readiness", "ready"], зависа: ["stuck", "hang", "pending"], зависл: ["stuck", "pending"], крашит: ["crashloop", "crash"], інцидент: ["incident"], причин: ["cause", "root"],
  запуск: ["start", "startup"], застаріл: ["stale", "outdated"], змін: ["change", "changes"], конфлікт: ["conflict"], дрейф: ["drift"], модел: ["model", "serving"], навчан: ["training"],
  доказ: ["evidence", "proof"], докаж: ["evidence", "proof"], груш: ["cost", "money", "spend"], грош: ["cost", "money", "spend"], хмар: ["cloud"], заощад: ["savings", "saving", "claim"],
  патерн: ["pattern", "patterns"], збо: ["failure", "failures"], постмортем: ["postmortem", "postmortems", "incident"], бенчмарк: ["benchmark", "benchmarks"], чесн: ["honest", "honestly"], читан: ["read", "reading"],
  чергов: ["oncall", "on-call"], відновлен: ["recovery", "restore"], резервн: ["backup"], база: ["database", "db"], кеш: ["cache"],
}

/** The English terms a query's Ukrainian words stand for (a stem matches a word that starts with it). */
export function englishFor(words: string[]): string[] {
  const out = new Set<string>()
  for (const w of words)
    for (const [stem, en] of Object.entries(UK_TO_EN)) if (w.startsWith(stem)) for (const e of en) out.add(e)
  return [...out]
}
