/**
 * The story groups: the vocabulary discovery assigns and the catalog renders.
 *
 * `discover.workflow.ts` holds its own copy in `GROUPS` and `GROUP_DEFS`,
 * because a workflow script can import nothing.
 * `test/scripts/user-stories/groups.test.ts` fails when that copy differs.
 */

/** Group titles, in the order the catalog reads: what a person does before what an operator does. */
export const GROUP_TITLES = {
  chat: "Chat",
  capture: "Capture — getting content in",
  browse: "Browsing and organizing",
  cards: "Cards",
  search: "Search",
  connectors: "Connectors — Gmail, Calendar, Drive",
  messaging: "Messaging out",
  automation: "Automation",
  knowledge: "What the agent knows",
  publish: "Publishing",
  mobile: "Mobile",
  admin: "Access and administration",
  deploy: "Install, deploy, and box lifecycle",
  dev: "Developer and maintainer tooling",
  other: "Other",
} as const;

export type StoryGroup = keyof typeof GROUP_TITLES;

export function isStoryGroup(value: string): value is StoryGroup {
  return Object.hasOwn(GROUP_TITLES, value);
}

/** The groups in catalog order. */
export const STORY_GROUPS = Object.keys(GROUP_TITLES).filter(isStoryGroup);

/** A group's title; a group outside the vocabulary shows as its own name. */
export function groupTitle(group: string): string {
  return isStoryGroup(group) ? GROUP_TITLES[group] : group;
}
