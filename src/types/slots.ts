// Extension slots a partner module can fill. Source of truth: each host app's slot registry
// (checked 2026-11-18):
//   students  coucouLearnUsersWebFront/src/helpers/slots*, core/modules/slotRegistry
//   parents   intsinziParentsFront/src/helpers/slots.ts
//   orgs      intsinziOrganisationsFront/src/helpers/slots/index.ts
// The creators web app (intsinzi-creators) has NO slot host today, so `creator.*` slots render
// nowhere; they are kept only so old manifests still type-check.
export type HostedSlotName =
  // Students web
  | 'student.nav.item'
  | 'student.activity'
  | 'student.dashboard.widget'
  | 'student.marketplace.listing'
  // Parents web
  | 'parent.nav.item'
  | 'parent.child.tab'
  | 'parent.inbox.type'
  | 'parent.hub.tile'
  | 'parent.marketplace.listing'
  // Organisations web
  | 'org.nav.section'
  | 'org.dashboard.widget'
  | 'org.settings.tab'
  | 'org.plugins.listing';

/** @deprecated no host renders these (see header). */
export type UnhostedSlotName =
  | 'student.course.blockType'
  | 'creator.nav.section'
  | 'creator.tool'
  | 'creator.lecture.blockType'
  | 'creator.dashboard.widget';

export type SlotName = HostedSlotName | UnhostedSlotName;

export const HOSTED_SLOTS: readonly HostedSlotName[] = [
  'student.nav.item', 'student.activity', 'student.dashboard.widget', 'student.marketplace.listing',
  'parent.nav.item', 'parent.child.tab', 'parent.inbox.type', 'parent.hub.tile', 'parent.marketplace.listing',
  'org.nav.section', 'org.dashboard.widget', 'org.settings.tab', 'org.plugins.listing',
];

export interface SlotContribution {
  id: string;
  component: (props: Record<string, unknown>) => unknown;
  props?: Record<string, unknown>;
}
