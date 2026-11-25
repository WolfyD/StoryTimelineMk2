import type { TimelineItem } from '@/types/models';

/** The items without the timeline's start and end markers (types 8 and 9). */
export const withoutMarkers = (list: TimelineItem[]) => list.filter(i => i.TypeId !== 8 && i.TypeId !== 9);
