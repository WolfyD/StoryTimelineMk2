import { computed } from 'vue';
import { BackendAPI } from '@/bridge/api';
import { useTimelineStore } from '@/stores/timelineStore';
import type { TimelineItem } from '@/types/models';

/**
 * What the canvas's right-click menu does to the data: drop a marker, remove one, delete an item.
 * Each resolves true once the store holds the change, and the canvas redraws; a backend failure
 * rejects, and the bridge's net logs it and tells the user.
 */
export function useTimelineItemActions(timelineId: () => number) {
    const store = useTimelineStore();

    const hasTimelineStart = computed(() => store.items.some(i => i.TypeId === 8));
    const hasTimelineEnd   = computed(() => store.items.some(i => i.TypeId === 9));

    /** A marker dropped at a moment: a bookmark, or the timeline's start or end flag. */
    async function addMarker(absoluteTime: number, marker: Pick<TimelineItem, 'TypeId' | 'Title' | 'Color' | 'Importance'>) {
        const year = Math.floor(absoluteTime);
        const item: TimelineItem = {
            Id: crypto.randomUUID(), Description: '', Content: '', StoryId: null,
            Year: year, AbsoluteStart: absoluteTime, EndYear: year, AbsoluteEnd: absoluteTime,
            BookTitle: '', Chapter: '', Page: '',
            CreationGranularity: store.currentLodIndex,
            TimelineId: timelineId(),
            ItemIndex: 0, ShowInNotes: false, MinLodLevel: 0, LodVisibilityMask: 255,
            ...marker,
        };
        const result = await BackendAPI.SaveItem(item, [], [], [], []);
        if (result?.status !== 'ok') return false;
        store.addItem({ ...item, Id: result.itemId });
        return true;
    }

    const addBookmark = (absoluteTime: number) =>
        addMarker(absoluteTime, { TypeId: 6, Title: `Bookmark ${Math.floor(absoluteTime)}`, Color: '#4b5563', Importance: 5 });

    const addBoundary = (typeId: 8 | 9, absoluteTime: number) => addMarker(absoluteTime, typeId === 8
        ? { TypeId: 8, Title: 'Timeline Start', Color: '#22c55e', Importance: 0 }
        : { TypeId: 9, Title: 'Timeline End',   Color: '#ef4444', Importance: 0 });

    /** Deletes an item. `undoable` keeps a snapshot first, so Undo can put it back with its links. */
    async function removeItem(itemId: string, undoable: boolean) {
        const project = store.currentProject?.Id;
        if (undoable && project) {
            const snapshot = await BackendAPI.GetItemForEdit(project, itemId);
            if (snapshot?.Item) {
                store.setLastDeleted({
                    item: snapshot.Item,
                    tagNames: snapshot.Tags.map(t => t.Name),
                    characterAppearances: snapshot.Characters.map(c => ({ CharacterId: c.CharacterId, Role: c.Role })),
                    storyRefs: snapshot.StoryRefs.map(s => s.StoryId),
                    chapterRefs: snapshot.ChapterRefs.map(c => c.ChapterId),
                });
            }
        }
        const result = await BackendAPI.DeleteItem(itemId);
        if (result?.status !== 'ok') return false;
        store.removeItem(itemId);
        return true;
    }

    return { hasTimelineStart, hasTimelineEnd, addBookmark, addBoundary, removeItem };
}
