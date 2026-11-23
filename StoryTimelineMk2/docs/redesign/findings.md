# Findings that need your call

Bugs I found but did not fix. Each one changes data or behaviour that you should decide on, so the fix is only proposed here.

---

## F-1 Shift all items leaves the characters' own dates behind

### What happens

- *Shift all items* (⋯ → Shift all items…) moves every row in `items` by N years. Nothing else moves. (`StoryTimeline.Data/Database/ItemRepo.cs:544` `ShiftItems`)
- A character's birth and death are stored twice:
  - on the character (`characters.birth_year`, `birth_date`, `absolute_start` and the death equivalents);
  - on the two items generated from it (`birth_item_id`, `death_item_id`).
- The character owns those dates. On every save, `CharacterRepo.SaveCharacterFull` rebuilds the birth and death items from the character, through `MergeGenerated` (`CharacterRepo.cs:171`), and the payload is built by `buildGeneratedItem` in `utils/characterItems.ts` from the character's dates.

### How it goes wrong

1. Ann is born in 1455. Shift all items by +100.
2. The birth event now sits at 1555 on the timeline. The Characters window still says 1455, and so do the ages in the Relations views.
3. Open Ann, change her nickname and save. The birth event jumps back to 1455.

### Also left unshifted

- Relation dates (`character_relationships.start_year` / `end_year`).
- Hidden years (`timeline_hidden_ranges.start_year` / `end_year`). The hidden stretch stays where it was, so it now hides different events.

### Proposed fix

- In `ShiftItems`, shift in one transaction:
  - the items, as now;
  - this timeline's own characters' birth and death fields;
  - their relations' dates;
  - `timeline_hidden_ranges`.
- **Needs your call:** shared characters (`characters.shared = 1`) appear in other timelines too. Shifting them would move them in those timelines as well. Not shifting them leaves this bug in place for them. My suggestion: skip shared characters and say so in the dialog ("Shared characters keep their dates").
- Then update the dialog's hint, which currently reads "Move every item in this timeline by N years."

### Why I didn't fix it

It writes to three more tables, and the shared-character rule is a product decision. D-5 says no schema changes. This fix needs none, but it does change what the command does to data.

---

## F-2 The two bulk commands' backend counts include rows nobody added (fixed on the frontend)

`ShiftItems` and `SetLodMask` return how many rows they updated. That count includes rows the status bar leaves out, so the toast and the status bar disagreed: "Shifted 342 items" next to "340 items". The extra rows are:

- the two boundary markers (types 8 and 9);
- the birth and death items of characters with *Show on timeline* off, which `GetItemsByTimeline` filters out.

The dialogs now report the status bar's own count (D-28). The backend still returns the raw count. Only the dev console helper in `utils/devHelpers.ts` reads it now. It's harmless, so you can drop it or keep it.

---

## F-3 Saving any Timeline Setting pins the layout preset for good

A timeline has two layout states: *locked* to a preset it chose, or *following* the app theme (Dark → `ls_dark`, Light → `ls_default`, and from D-47 whatever preset the theme names). New timelines follow. But `HandleSaveSettings` (`DataActions.App.cs`) calls `TimelineRepo.SetLayoutPreset` on every save, and that sets `layout_settings_locked = 1`. Nothing in the UI ever clears it.

So the first time you touch anything in Timeline Settings, zoom step, calendar, whatever, the timeline is pinned to the preset the dropdown happened to show, and switching the app from Dark to Light no longer changes its canvas. Every timeline that has ever had its settings saved is in this state, which is likely all of yours.

Why it matters now: step B lets an app theme carry a timeline look, and that only shows on timelines that still follow.

Proposal (not built, UI pattern is your call): a first entry **"Follow the app theme"** in the Layout Preset dropdown. Picking it saves no preset id and clears the lock; picking a named preset locks as today. An unlocked timeline opens Timeline Settings with that entry selected, so saving the zoom step no longer pins the look. Cost: `LayoutSettingsLocked` added to the TS `TimelineProject` interface, a branch in `HandleSaveSettings`, one repo method to clear the lock, one option in the dropdown. Existing pinned timelines stay pinned until you pick the entry once.
