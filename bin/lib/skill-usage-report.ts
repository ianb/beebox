/**
 * Renders `UsageStats` as a JSON summary for `bin/skill-usage.ts`. Only names, labels, dates, and counts are emitted.
 */

import { categoryOf, type SkillCatalog } from "./skill-usage-catalog.ts";
import {
  EVENT_KINDS, SOURCES, type Counter, type EventKind, type SkillStats, type Source, type UsageStats,
} from "./skill-usage-stats.ts";

/** Distinct sessions with any invocation or load of the skill, across both sources. */
function usedSessions(entry: Record<Source, SkillStats>): Set<string> {
  const all = new Set<string>();
  for (const source of SOURCES) {
    for (const kind of ["human", "agent", "load"] satisfies EventKind[]) {
      for (const s of entry[source].kinds[kind].sessions) all.add(`${source}:${s}`);
    }
  }
  return all;
}

function orderedSkills(stats: UsageStats, catalog: SkillCatalog): string[] {
  const names = new Set([...catalog.repo, ...catalog.retired, ...catalog.user, ...stats.skills.keys()]);
  const rank = { repo: 0, retired: 1, user: 2, harness: 3, other: 4 };
  return [...names].toSorted((a, b) => rank[categoryOf(catalog, a)] - rank[categoryOf(catalog, b)] || a.localeCompare(b));
}

function entryOf(stats: UsageStats, name: string): Record<Source, SkillStats> {
  return { claude: stats.skill(name, "claude"), codex: stats.skill(name, "codex") };
}

function counterJson(c: Counter): { events: number; sessions: number } {
  return { events: c.events, sessions: c.sessions.size };
}

export function renderJson(stats: UsageStats, opts: { catalog: SkillCatalog; sinceDays: number }): unknown {
  const skills = Object.fromEntries(orderedSkills(stats, opts.catalog).map((n) => {
    const e = entryOf(stats, n);
    const perSource = Object.fromEntries(SOURCES.map((s) => [s, {
      ...Object.fromEntries(EVENT_KINDS.map((k) => [k, counterJson(e[s].kinds[k])])),
      forms: e[s].forms, via: e[s].via, agentByKind: Object.fromEntries([...e[s].agentByKind].map(([k, c]) => [k, counterJson(c)])),
      shortAfterLoad: e[s].shortAfterLoad, repeatLoad: e[s].repeatLoad,
      attributedTurns: e[s].attributedTurns, lastUsed: e[s].lastUsed || null,
    }]));
    return [n, { category: categoryOf(opts.catalog, n), sessions: usedSessions(e).size, ...perSource }];
  }));
  const labels = (m: Map<string, Record<Source, Counter>>): unknown =>
    Object.fromEntries([...m].map(([l, r]) => [l, { claude: counterJson(r.claude), codex: counterJson(r.codex) }]));
  return {
    sinceDays: opts.sinceDays,
    sessions: Object.fromEntries(SOURCES.map((s) => {
      const t = stats.tally[s];
      return [s, { ...Object.fromEntries([...t.sessions].map(([k, v]) => [k, v.size])), subagents: t.subagents, skippedFiles: t.skippedFiles, firstEvent: t.firstEvent, lastEvent: t.lastEvent }];
    })),
    skills,
    monthly: Object.fromEntries(stats.monthly),
    otherCommands: Object.fromEntries([...stats.otherCommands].map(([n, c]) => [n, counterJson(c)])),
    humanPatterns: labels(stats.humanPatterns),
    failures: labels(stats.failures),
    aliases: Object.fromEntries(opts.catalog.aliases),
  };
}
