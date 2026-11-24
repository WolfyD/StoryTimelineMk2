import type {
	CharacterItem,
	CharacterAppearance,
	CharacterRelationship,
	RelationshipType,
	MediaItem,
	Story,
	Book,
	Chapter,
	TimelineItem,
	BulkRelation,
	BulkPlaceEdit,
	MapItem,
	LocationItem,
	MapEvent,
} from '@/types/models';
import type { CastMessage } from '@/utils/mapCast';
import { request } from '../transport';

/**
 * The story world: maps and places (BL-16), characters and their relations, stories,
 * books and the Archive (BL-88).
 */
export const world = {
	// ── BL-16: maps and locations ────────────────────────────────────────────────────────────────

	/** Every map in the timeline with its pins already attached — the tree, in one call. */
	async GetMaps(timelineId: number) {
		return await request<MapItem[]>('GetMaps', { timelineId });
	},
	/**
	 * One map with its pins and its drawable copies built — `GetMaps` deliberately does not wait for
	 * those. Call it for the map about to be shown; it can take a moment on a first open.
	 */
	async EnsureMapViews(mapId: string) {
		return await request<MapItem>('EnsureMapViews', { mapId });
	},
	/** The saved map comes back: a new one's Id is made backend-side. */
	async SaveMap(map: Partial<MapItem>) {
		return await request<{ status: string; map: MapItem }>('SaveMap', map);
	},
	/**
	 * Opens a file dialog on the host, imports what is picked and points the map at it. The map comes
	 * back with its drawable copies built. Replies `status: 'cancelled'` if the dialog is closed.
	 */
	async SetMapPicture(mapId: string) {
		return await request<{ status: string; Map?: MapItem }>('SetMapPicture', { mapId });
	},
	/**
	 * `mapId` opens the window on that map, or points the open one at it. `locationId` goes one step
	 * further and lands on the pin — the map flies the journey down to it itself. `characterId` comes
	 * from a character's own timeline and cuts the map's cast down to the people they appear with.
	 */
	async OpenMapWindow(timelineId: number, mapId?: string, locationId?: string, characterId?: string, toggle = false) {
		return await request<{ status: string }>(
			'OpenMapWindow',
			{ timelineId, mapId, locationId, characterId, toggle },
		);
	},
	/** BL-16: the map's cast window. `activate` false leaves the keys with the map. */
	async OpenMapCastWindow(timelineId: number, activate = true) {
		return await request<{ status: string }>('OpenMapCastWindow', { timelineId, activate });
	},
	async CloseMapCastWindow() {
		return await request<{ status: string }>('CloseMapCastWindow', {});
	},
	/** Passed on to every page as a `MapCast` push: the map and its cast window talking. */
	async MapCast(message: CastMessage) {
		return await request<{ status: string }>('MapCast', message);
	},
	/**
	 * The map and its own pins. A pin on another map that opened into this one keeps its place and
	 * loses only the doorway — deleting a map does not delete the place it depicted.
	 */
	async DeleteMap(mapId: string) {
		return await request<{ status: string }>('DeleteMap', { mapId });
	},
	async SaveLocation(location: Partial<LocationItem>) {
		return await request<{ status: string; location: LocationItem }>('SaveLocation', location);
	},
	/** The events that pointed here keep their dates and forget the place. */
	async DeleteLocation(locationId: string) {
		return await request<{ status: string }>('DeleteLocation', { locationId });
	},
	/** Refused whole when anything would go under a map inside it. */
	async BulkEditPlaces(edit: BulkPlaceEdit) {
		return await request<{ status: string; affected: number }>('BulkEditPlaces', edit);
	},
	/** What happened at this place, earliest first. */
	async GetLocationItems(locationId: string) {
		return await request<TimelineItem[]>('GetLocationItems', { locationId });
	},
	/**
	 * Everything that happened somewhere in this timeline, earliest first, with whoever was present —
	 * what the year scrubber reads and what the paths across the map are made of.
	 */
	async GetMapEvents(timelineId: number) {
		return await request<MapEvent[]>('GetMapEvents', { timelineId });
	},

	/** Remembers that the user took a character off an item, so the matcher stops re-adding them. */
	async DismissCharacterLink(itemId: string, characterId: string) {
		return await request<{ status: string }>('DismissCharacterLink', { itemId, characterId });
	},
	/** The reverse of an item's character list: every item a character appears in. */
	async GetCharacterAppearances(characterId: string) {
		return await request<CharacterAppearance[]>('GetCharacterAppearances', { characterId });
	},
	/** Asks whichever window is drawing the timeline to jump to an item and pulse it. */
	async FocusTimelineItem(itemId: string, absoluteStart: number) {
		return await request<{ status: string }>('FocusTimelineItem', { itemId, absoluteStart });
	},
	async SaveCharacter(character: Partial<CharacterItem>) {
		// The saved row comes back: a new character's Id is made backend-side, and Name is derived there.
		return await request<{ status: string; character: CharacterItem }>('SaveCharacter', character);
	},

	/**
	 * The character and the birth/death items *Show on timeline* generates for them, written as one
	 * transaction. `droppedItemIds` are the generated items they no longer own. The two items are
	 * re-titled backend-side, where `Name` is derived.
	 */
	async SaveCharacterFull(
		character: CharacterItem,
		droppedItemIds: string[],
		birthItem: TimelineItem | null,
		deathItem: TimelineItem | null,
	) {
		return await request<{ status: string; character: CharacterItem }>('SaveCharacterFull', {
			character,
			droppedItemIds,
			birthItem,
			deathItem,
		});
	},

	async DeleteCharacter(id: string) {
		return await request<{ status: string }>('DeleteCharacter', { id });
	},

	/**
	 * `characterId` opens the window on that character, or points the open one at them. `toggle` is the
	 * sidebar's: an open window closes instead. The same goes for the relations, map and archive opens.
	 */
	async OpenCharactersWindow(timelineId: number, characterId?: string, toggle = false) {
		return await request<{ status: string }>('OpenCharactersWindow', { timelineId, characterId, toggle });
	},

	/** BL-88: the Archive — everything the timeline holds, in one window that stays open. */
	async OpenArchiveWindow(timelineId: number, toggle = false) {
		return await request<{ status: string }>('OpenArchiveWindow', { timelineId, toggle });
	},

	/** The character a birth/death item belongs to — null for every other item. */
	async GetCharacterIdForItem(itemId: string) {
		return await request<{ characterId: string | null }>('GetCharacterIdForItem', { itemId });
	},

	/** Both halves in one round trip: the character's relations and the kinds to read them by. */
	async GetCharacterRelations(characterId: string) {
		return await request<{
			Relations: CharacterRelationship[];
			Types: RelationshipType[];
		}>('GetCharacterRelations', { characterId });
	},

	/** BL-73: the whole web at once — the relations window draws all three together. */
	async GetTimelineRelations(timelineId: number) {
		return await request<{
			Characters: CharacterItem[];
			Relations: CharacterRelationship[];
			Types: RelationshipType[];
		}>('GetTimelineRelations', { timelineId });
	},

	/** `characterId` centres the graph and roots the family tree on them. */
	async OpenRelationsWindow(timelineId: number, characterId?: string, toggle = false) {
		return await request<{ status: string }>('OpenRelationsWindow', { timelineId, characterId, toggle });
	},

	/** BL-88: the genogram alone, rooted on `characterId`, in a window of its own. */
	async OpenFamilyTreeWindow(timelineId: number, characterId: string) {
		return await request<{ status: string }>('OpenFamilyTreeWindow', { timelineId, characterId });
	},

	async SaveCharacterRelation(relation: CharacterRelationship) {
		// The saved row comes back, so a new relation picks up its backend-side id.
		return await request<{ status: string; relation: CharacterRelationship }>(
			'SaveCharacterRelation',
			relation,
		);
	},

	/** BL-88: `affected` is how many of them it related; the other, ticked too, is skipped. */
	async BulkRelate(bulk: BulkRelation) {
		return await request<{ status: string; affected: number }>('BulkRelate', bulk);
	},

	async DeleteCharacterRelation(id: number) {
		return await request<{ status: string }>('DeleteCharacterRelation', { id });
	},

	async GetRelationshipTypes() {
		return await request<RelationshipType[]>('GetRelationshipTypes', {});
	},

	async SaveRelationshipType(type: RelationshipType) {
		return await request<{ status: string }>('SaveRelationshipType', type);
	},

	/** Relations that used the kind keep its id, and show it raw until pointed at another. */
	async DeleteRelationshipType(id: string) {
		return await request<{ status: string }>('DeleteRelationshipType', { id });
	},

	/** Opens a file dialog on the host; replies `status: 'cancelled'` if the user closes it. */
	async SetCharacterPortrait(characterId: string) {
		return await request<{ status: string; Picture?: MediaItem }>('SetCharacterPortrait', {
			characterId,
		});
	},

	async GetAllStories() {
		return await request<Story[]>('GetAllStories', {});
	},

	async SearchBooks(query: string) {
		return await request<Book[]>('SearchBooks', { query });
	},

	async GetBookChapters(bookId: string) {
		return await request<Chapter[]>('GetBookChapters', { bookId });
	},

	// ── BL-88: the Archive's stories and books. Every write pushes `StoriesChanged`. ────────────────

	/** Every story, with this timeline's links; the page decides which to list. */
	async GetArchiveStories(timelineId: number) {
		return await request<Story[]>('GetArchiveStories', { timelineId });
	},
	/**
	 * A new story's Id is made backend-side. `timelineId` replaces that timeline's character, place and
	 * book links with the story's lists; without it (the item editor's quick create) links are untouched.
	 */
	async SaveStory(story: Partial<Story>, timelineId?: number) {
		return await request<{ status: string; story: Story }>('SaveStory', { story, timelineId });
	},
	/** Everywhere: items in every timeline lose the reference. */
	async DeleteStory(id: string) {
		return await request<{ status: string }>('DeleteStory', { id });
	},
	async GetArchiveBooks(timelineId: number) {
		return await request<Book[]>('GetArchiveBooks', { timelineId });
	},
	async SaveBook(book: Partial<Book>) {
		return await request<{ status: string; book: Book }>('SaveBook', book);
	},
	async SaveChapter(chapter: Partial<Chapter>) {
		return await request<{ status: string; chapter: Chapter }>('SaveChapter', chapter);
	},
	/** The book, its chapters and every item's reference to them. */
	async DeleteBook(id: string) {
		return await request<{ status: string }>('DeleteBook', { id });
	},
	async DeleteChapter(id: string) {
		return await request<{ status: string }>('DeleteChapter', { id });
	},
	/** This timeline's pictures and the unused ones, each with every use it has anywhere. */
	async GetArchiveMedia(timelineId: number) {
		return await request<MediaItem[]>('GetArchiveMedia', { timelineId });
	},
	async SavePictureInfo(id: string, title: string, description: string) {
		return await request<{ status: string }>('SavePictureInfo', { id, title, description });
	},
	/** The picture and every use of it; `timelineId`'s items that showed it are pushed again as ItemSaved. */
	async DeletePicture(id: string, timelineId: number) {
		return await request<{ status: string }>('DeletePicture', { id, timelineId });
	},
	/** BL-88: pictures onto one item, or off every item of a timeline (a character's birth and death kept); the items changed are pushed as ItemSaved. */
	async BulkEditMedia(edit: { ids: string[]; attachTo?: string; detachFrom?: number }) {
		return await request<{ status: string; affected: number }>('BulkEditMedia', edit);
	},
};
