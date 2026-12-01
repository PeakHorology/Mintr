# Mintr on Mac and iPad: one set of designs

Research and plan, written 2026-11-22.

**Status 2026-11-25:** Phases 1 and 2 are written, not yet run on a real iPad or Mac. The rules are
in `apps/web/src/lib/cloudSync.ts` (tested in `tests/unit/cloudSync.test.ts`), the Swift side is
`MintrCloudPlugin` in `apps/ipad/ios/App/App/AppDelegate.swift`, and the page wiring is in
`page.tsx` (search "iCloud Drive folder"). Owner setup steps are in `apps/ipad/README.md`.
Differences from the plan below: a conflict copy is named "(other device)", because the app can't
tell which device wrote a file; a design open on screen is updated once it's closed, with no
prompt; locked designs upload still locked but aren't loaded on the other device; project files
are already compressed (done separately on 2026-11-25), so that Phase 3 item is done.

## The short version

**The goal.** Work on a design on the iPad, pick up the Mac, and the same design is there and up to date. And the other way round.

**What we recommend.**

1. **The Mac app is the iPad app.** Apple-silicon Macs (M1 and newer) can run an iPad app as it is. We run the same Xcode project on the Mac instead of the iPad. No new app to build. The owner's Mac is Apple silicon (confirmed 2026-11-22), so this works.
2. **Designs live in a Mintr folder in iCloud Drive.** Every design is saved there automatically as a `.mintr` file, the same file Windows Mintr already uses. iCloud carries the files between the iPad and the Mac. The folder also shows up in the Files app and in Finder.
3. **If both devices changed the same design, Mintr keeps both.** One stays as it is, the other shows up beside it as a copy with the device's name. Nothing is ever thrown away silently.

**Why this path.** Mintr on Windows already saves every design to a `.mintr` file as you work. We reuse that same machinery on Apple devices and point it at iCloud. It's the least new code, and your designs stay ordinary files you can see, copy and back up.

**What you need to do.** Three things, all one-time (details in [What the owner does](#what-the-owner-does)):

- Have a paid Apple Developer membership. Already in place (confirmed 2026-11-22).
- In Xcode, switch on "iCloud Documents" for Mintr. It's a few clicks and we'll write them out.
- Be signed in to the same Apple ID, with iCloud Drive on, on both the iPad and the Mac.

**How it's phased.**

| Phase | What you get | Size |
|---|---|---|
| 0 | Save a design to Files and open one from Files, by hand. (Another session is building this now.) | In progress |
| 1 | Mintr runs on the Mac. | Tiny, no code |
| 2 | **Designs sync by themselves through iCloud.** This is the phase that delivers the goal. | About a week |
| 3 | Polish: a "saved to iCloud" mark, tap a `.mintr` file in Files to open it, folders sync too. | A few days |
| 4 | Optional: Windows Mintr joins the same folder. A proper Mac app with the fast desktop engine. App Store. | Later, only if wanted |

The rest of this document is the technical detail behind that.

---

## 1. The .mintr format today

### How the file is written and read

- **Format code:** [peakcadDocument.ts](../apps/web/src/lib/peakcadDocument.ts). A `.mintr` file is one JSON text document: `format: "peakcad"`, `version: 1`, `savedAt`, `project` (id, name, dates, `revision`, workspace settings, both thumbnails as data URLs), `shapes`, optional `history` + `historyIndex` (the undo steps), optional `guide`, optional `fonts` (added fonts the design uses, embedded).
- **Desktop file access:** [projectFile.cjs](../electron/projectFile.cjs) and [peakcadPath.cjs](../electron/peakcadPath.cjs). Plain text read and write, through IPC. Writes go to a temp file and are renamed over the target, so a half-written file never replaces a good one. The comment there already names sync clients as a reason.
- **The bridge the web app talks to:** `window.peakcadFile`, typed as `PeakcadFileApi` in [peakcadFile.ts](../apps/web/src/lib/peakcadFile.ts): `open`, `read`, `write`, `writeNew`, `saveAs`, `resolveName`, `defaultDir`, `reveal`. Only Electron provides it today. In a browser, Open is a file picker and Save As is a download.
- **Autosave to file (desktop only):** [page.tsx](../apps/web/src/app/page.tsx). Every design gets a file in `Documents/Mintr`, its path is kept on the dashboard entry as `filePath`, and each autosave is also written to that file (around lines 1411–1430, guarded by `lastDiskRevisionRef` so an older write never lands on a newer one).
- **Size guards:** 512 MB cap. If a save is too big, `serializePeakcadDocument` drops rebuildable mesh caches, then older undo steps, then thumbnails, until it fits.
- **Passwords:** a file can be encrypted (`isEncryptedPeakcadText`, folder locks). An encrypted file syncs like any other; the other device needs the password.

### How the browser and the iPad store designs

The iPad app is the web build in a Capacitor shell, so it stores designs exactly like the browser:

- **The design list** is in `localStorage` ([dashboardStorage.ts](../apps/web/src/components/home/dashboardStorage.ts)): id, name, dates, revision, thumbnails, folder, `filePath`. Folders and the design-to-folder map are separate `localStorage` keys.
- **The shapes and undo history** are in IndexedDB, database `sketchForge.projectShapes` ([projectStoreOps.ts](../apps/web/src/lib/projectStoreOps.ts)), written by a worker. Mesh data is stored once and shared between undo steps.
- `navigator.storage.persist()` is requested at start.

So today an iPad design exists **only inside the app**. Deleting the app deletes the designs, and nothing leaves the device unless the user exports. This is the gap to close, and it's a backup problem as much as a sync problem.

On Windows, IndexedDB is also the working copy. The `.mintr` file is a mirror that is written, but **never read back on its own**. If the file changes on disk, Mintr doesn't notice. Sync needs that missing half: noticing a newer file and loading it.

### Is the format safe to share between devices?

Mostly yes. The same code reads and writes it on every platform, and there's nothing machine-specific in it. The points to know:

| Point | State | What it means for sync |
|---|---|---|
| Version field | `version: 1`. A file with a higher version is refused with "saved by a newer Mintr". | Good. A newer device can't have its file quietly downgraded, **as long as we bump the version when a change matters.** |
| Fields added without a version bump | `fonts`, `guide`, `sameAs` pointers were added at version 1. The reader keeps only top-level fields it knows. | An older Mintr on one device would open a newer file, drop what it doesn't know, and autosave that back. **Rule: both devices run the same Mintr build.** Easy now, since both come from the same zip. Later, add a "written by Mintr x.y" field and refuse to autosave over a file from a newer build. |
| Embedded meshes | Imported and combined shapes carry their mesh as plain JSON number arrays. | Works everywhere, but it's bulky: roughly 5–10× larger than it needs to be. |
| Undo history | Saved in the file, deduplicated. | Nice to have on the other device. It is the main reason files get big. |
| Thumbnails | Two data-URL pictures inside `project`. | Fine. Means the dashboard can show a synced design without opening it fully. |
| Size | Simple designs are tens of KB. A design with imported STLs and a long history can be tens of MB. Cap is 512 MB. | iCloud handles it, but a big file takes a while to upload on every autosave. Phase 2 debounces cloud writes. Phase 3 can compress (guides already are gzip-packed by `packMintrGuideText`; projects are not). |
| Revision | `project.revision` is `Date.now()` at save. | Good for "did this change", **not** for "which is newer", because two devices' clocks differ. Conflict handling below doesn't rely on comparing clocks. |
| Not in the file | Folders, design order, saved textures, settings, laser machine choice. | These stay per device in Phase 2. Folders can sync in Phase 3. |

No format change is needed to start.

---

## 2. Mac app options

There's no Mac app today. Windows is Electron ([electron/](../electron/)), packaged by electron-builder with Windows-only targets, and it uses the C++ engine `MintrKernel.exe` for fillet, chamfer, booleans, hollow, threads and push/pull. When the native engine isn't there, the app already falls back to the WebAssembly engine ([occtKernelClient.ts](../apps/web/src/lib/occtKernelClient.ts), `reply.fallback`). The iPad always uses WebAssembly.

| | "Designed for iPad" on the Mac | Mac Catalyst | Electron for macOS |
|---|---|---|---|
| What it is | The iPad app, unchanged, running on an Apple-silicon Mac | The iPad project rebuilt as a Mac app | The Windows desktop app, built for Mac |
| New work | **None.** Pick "My Mac (Designed for iPad)" in Xcode and press Run | Medium, and risky. Capacitor doesn't officially support Catalyst, and the web view behaves differently there (copy, full screen and delegate bugs reported) | Large. Mac packaging, signing and notarising; must be built on a Mac or a cloud Mac; `kernelHost.cjs`, the kernel build script, slicer catalog and updater are Windows-only today |
| Feels native | Least. An iPad window on the Mac: no real menu bar, iPad-style layout. Mouse, trackpad and keyboard do work | Middle. Real menus possible | **Most.** Real Mac window, menus, file associations, same layout as Windows |
| Engine | WebAssembly (same as iPad and the web) | WebAssembly | Could use the C++ engine, once OpenCascade and the kernel are built for macOS. WebAssembly until then |
| iCloud | **Same app, same iCloud folder, automatically** | Same container, if the bundle ID is shared | Not an iCloud app. It can read and write the folder at `~/Library/Mobile Documents/iCloud~com~peakhorology~mintr/Documents` as plain files (Obsidian's Mac app does this), but that's outside Apple's supported API |
| Works on Intel Macs | No | Yes | Yes |
| Giving it to other people | App Store or TestFlight only | App Store, or a notarised download | Notarised download, like Windows today |
| With today's cable workflow | Yes. Same zip, same Xcode project | Needs a second build setup | Needs a whole new release pipeline |

**Least work: Designed for iPad.** **Most native: Electron.**

**Recommendation: Designed for iPad now.** It costs nothing, and because it *is* the iPad app, whatever we build for iCloud works on the Mac the moment it works on the iPad. One code path, one engine, so a design looks identical on both. The engine point matters: mixing the C++ engine on the Mac with WebAssembly on the iPad invites small geometry differences between the two devices, which is exactly what a "one suite" feel should avoid.

Keep Electron-for-Mac as a later option, if the iPad-on-Mac window feels too much like an iPad, or when Mintr should go to Mac users outside the App Store. The sync design below is file-based on purpose, so an Electron Mac app could join the same folder later.

One small thing to add for the Mac: the shell can tell it's on a Mac (`ProcessInfo.processInfo.isiOSAppOnMac`). We pass that to the web app so it can use the desktop layout rather than the touch layout ([tabletLayout.ts](../apps/web/src/lib/tabletLayout.ts) currently turns the tablet layout on whenever it's inside the shell).

---

## 3. Sync options

### A. Plain "open from and save to Files"

The share sheet and the Files picker. The user saves a `.mintr` to iCloud Drive on one device and opens it on the other.

- **Good:** almost no native code, no Apple account setup, works with any cloud folder. It's being built now by another session, and it's needed anyway for STL/3MF export.
- **Bad:** it's manual. Each open makes a separate copy inside the app, so it's "send a copy", not "the same design". Doesn't meet the goal alone.
- **Role:** Phase 0. Also the fallback when iCloud is off.

### B. iCloud Drive document storage (a ubiquity container)

Mintr gets its own folder in iCloud Drive. Files in the container's `Documents` folder appear in the Files app and Finder under "Mintr", and Apple syncs them between devices signed in to the same Apple ID.

- **Good:** designs stay ordinary `.mintr` files. Apple does the uploading, downloading, offline queueing and storage. No server, no accounts, no cost to us. Visible and backup-able by the user. Fits the existing "autosave to a file" code. Works for cable-installed development builds; no App Store needed.
- **Bad:** Apple decides *when* files sync (usually seconds, sometimes minutes, never while offline). We must read and write through Apple's file coordination or risk reading a half-synced file. Conflicts are ours to handle. Needs the paid developer membership.
- **Role:** the recommended sync layer. Phase 2.

### C. The iOS document-based app model (UIDocument, document types, UTI)

Two separate things hide under this name:

1. **Registering the file type.** Declare `.mintr` (and `.mintrguide`, `.peakcad`) as Mintr's document types in `Info.plist`, with an exported type identifier such as `com.peakhorology.mintr.project`, plus `LSSupportsOpeningDocumentsInPlace`. Then tapping a `.mintr` file in Files, Mail or AirDrop opens Mintr. This is small and worth doing. The web app already has a hook for "the system asked us to open this file" (`onOpenPath` in `PeakcadFileApi`).
2. **Rebuilding the app around `UIDocument` and Apple's document browser.** The app would open on Apple's file browser instead of Mintr's dashboard. That would replace the dashboard, folders and thumbnails Mintr already has, and it doesn't fit a web-based shell.

- **Role:** do part 1 in Phase 3. Skip part 2. Inside our Swift plugin we use the same safety tools `UIDocument` uses underneath (`NSFileCoordinator`, `NSFileVersion`), without adopting the whole model.

### D. CloudKit

Apple's cloud database. Each design would be a record with the file attached.

- **Good:** finer control, change notifications, could later sync small things (folders, settings) neatly. Has a web API, so in theory Windows and the browser could join.
- **Bad:** much more code: a schema, change tokens, our own upload/download and conflict logic. Designs stop being visible files. Separate development and production databases to manage. No benefit for the goal over option B.
- **Role:** not now. Revisit only if we want sync on the website too.

### Conflict handling

When can a conflict happen? Both devices edit the same design before either has seen the other's save. Most often: one was offline.

**Principle: never merge, never silently pick. Keep both.** Merging two edited CAD designs isn't something to attempt.

How it works:

1. For each synced design, the device remembers the **revision it last saw in iCloud** (call it the base).
2. **Before writing** to iCloud, check the file there. If its revision still equals the base, write. If it's different, the other device got there first: that's a conflict.
3. **When a file arrives** from iCloud with a new revision: if this device has no unsaved changes since the base, load the new one quietly. If this device also changed it: conflict.
4. **On a conflict**, the iCloud file keeps its place, and this device's version is saved beside it as a new design named like "Bracket (from iPad)". Mintr shows one plain line: "This design was also changed on your other device. Both are kept." Mintr already does nearly this when a different file of the same design is opened: it opens as "(opened copy)" ([page.tsx](../apps/web/src/app/page.tsx) around line 1027).
5. iCloud can also flag its own conflict versions (`NSFileVersion.unresolvedConflictVersionsOfItem`). The plugin turns each one into a copy the same way, then marks it resolved, so none pile up unseen.
6. **If the design is open on screen** when a newer one arrives: don't swap it under the user. Show "A newer version came from your other device", with **Load it** and **Keep mine as a copy**.

No clock comparison is involved, so two devices with slightly different times can't trick it.

**Deleting.** In Phase 2, deleting a design on one device only removes it there, and the file stays in iCloud. That's the safe default. Proper "delete everywhere" with a confirmation comes in Phase 3.

### Capacitor plugins: what exists and what we write

| Need | Exists? |
|---|---|
| Share sheet / save to Files | `@capacitor/share` and `@capacitor/filesystem` (official). The other session's area. |
| Pick a file from Files | `@capawesome/capacitor-file-picker` (community). |
| "Open with Mintr" from Files | `@capacitor/app` gives the `appUrlOpen` event, once the document types are declared. |
| **iCloud Drive container: list, read, write, watch for changes, conflicts** | **Nothing maintained.** Searching found only Flutter plugins, a key-value CloudKit wrapper (1 MB limit, wrong tool), and one project that hacked `@capacitor/filesystem`. `@capacitor/filesystem` has no iCloud location. |

So we write one small Swift plugin, kept in the Xcode project (not a separate npm package). Rough shape:

- `status()`: is iCloud available, and where is the container (`FileManager.url(forUbiquityContainerIdentifier:)`).
- `list()`: files in `Documents`, with name, size, modified date and whether each is downloaded.
- `read(name)`: download if needed (`startDownloadingUbiquitousItem`), then a coordinated read. Hand the web view a file URL to fetch, rather than pushing a large string across the bridge.
- `write(name, text)`: coordinated, atomic write.
- `remove(name)`, `rename(from, to)`.
- A `changed` event, driven by `NSMetadataQuery`, when files arrive or change.
- Conflict versions surfaced as described above.
- `isMac`: for the layout switch.

About 300–400 lines of Swift. It's plain text in the repo, so it can be written on Windows, but it can only be compiled and tested on the Mac.

On the web side the plugin is wrapped as a `window.peakcadFile` provider, so the existing autosave-to-file code in `page.tsx` drives it. One thing to check first: `isDesktop` on that API may also switch on Windows-only things (updates, slicer hand-off). If so, add a separate flag for "has project files" and leave `isDesktop` alone.

### Fitting the build-on-Windows, run-from-Xcode workflow

- Entitlements (`App.entitlements`), `Info.plist` keys (`NSUbiquitousContainers`, document types) and the Swift file all live in `apps/ipad/ios` and travel in the zip. The owner doesn't edit them.
- iCloud works in development builds installed by cable. The App Store isn't required.
- Slow loop: Swift can't be compiled on Windows. Each fix is zip → Mac → Run. Plan for a few rounds, and keep the Swift small and the logic in TypeScript, where it can be unit-tested on Windows with a fake plugin.
- iCloud is unreliable in the iOS Simulator. Test on the real iPad and the real Mac.
- The Files app only shows the Mintr folder after the build number goes up and the app has written at least one file. Both are known Apple quirks.

---

## 4. Recommended path, in phases

**Mac = the iPad app on the Mac. Sync = `.mintr` files in Mintr's iCloud Drive folder, mirrored automatically, keep-both on conflict.**

### Phase 0: Files by hand (in progress, another session)

Save to Files and open from Files on the iPad. Gives a manual way to move a design today, and is the fallback when iCloud is off. No work for this plan.

### Phase 1: Mintr on the Mac

- Owner: in Xcode, choose **My Mac (Designed for iPad)** as the place to run, press Run.
- Us: a test pass on the Mac (mouse orbit and zoom, keyboard shortcuts, typing numbers, window resize), then pass the "is a Mac" flag so the Mac gets the desktop layout.
- Result: Mintr on both devices, designs not yet shared.

### Phase 2: iCloud sync. The smallest step that delivers the goal

1. Entitlements and `Info.plist` for the iCloud container `iCloud.com.peakhorology.mintr`.
2. The Swift plugin (above).
3. A `peakcadFile` provider on top of it, so every design autosaves to `iCloud Drive/Mintr/<name>.mintr`. Cloud writes are debounced (for example, a few seconds after the last change, and when the app goes to the background) so a big design isn't uploaded on every tweak.
4. **The new half: pulling changes in.** On launch, on returning to the app, and on the plugin's `changed` event: list the folder, and for each file that is new or changed since this device last saw it, load it or raise a conflict by the rules above. Cheap check first (name, size, modified date), parse only what changed.
5. First run: designs already on the device are copied up. Same design already in iCloud from the other device → treated by the conflict rules, so nothing is lost.
6. iCloud off or signed out: Mintr carries on storing designs locally, exactly as today, with one quiet line in Settings saying sync is off.
7. Unit tests for the sync rules against a fake plugin, in `tests/unit`. No geometry changes, so the golden designs test isn't affected.

Done means: draw on the iPad, open the Mac, the design is on the dashboard, current. Change it on the Mac, it's current on the iPad. Edit both offline, get two designs and one clear message.

Not in Phase 2: folders, design order and settings stay per device. Deletes don't travel. No sync status shown beyond the Settings line.

### Phase 3: Polish

- A small cloud mark on each design: saved to iCloud / waiting / only on this device.
- Declare the document types, so tapping a `.mintr` or `.mintrguide` in Files, Mail or AirDrop opens Mintr.
- Folders and design order sync (one small `library.json` in the container).
- Delete everywhere, with a confirmation.
- Compress project files for iCloud. This needs care: every Mintr, Windows included, must be able to read the compressed form before any device writes it.
- A "written by Mintr x.y" field and the don't-overwrite-newer rule.

### Phase 4: Optional, later

- **Windows joins.** iCloud for Windows can sync the same folder to the PC. Windows Mintr would need the same "notice a newer file and load it" logic, which Phase 2 writes in shared TypeScript. Not verified yet whether iCloud for Windows shows app folders reliably.
- **A real Mac app** (Electron, with the C++ engine built for macOS), if the iPad-style window isn't good enough.
- **TestFlight / App Store**, to give Mintr for iPad and Mac to other people.

---

## What the owner does

All one-time. We'll give exact click-by-click steps when Phase 2 is ready.

1. **Check the Mac.** Done: it's Apple silicon (confirmed 2026-11-22).
2. **Apple Developer membership.** Done: the account is the paid one (confirmed 2026-11-22). In Xcode, make sure the Team chosen for Mintr is that paid team and not one marked "(Personal Team)".
3. **Switch on iCloud for Mintr, in Xcode.** Open the project → click **App** → **Signing & Capabilities** → **+ Capability** → **iCloud**. Tick **iCloud Documents**. Under Containers, press **+** and enter `iCloud.com.peakhorology.mintr`. Xcode registers it with Apple for you. Note: Apple never lets a container name be deleted, so we use this name once and keep it.
4. **Same Apple ID on both devices, iCloud Drive on.** iPad: Settings → your name → iCloud → iCloud Drive. Mac: System Settings → your name → iCloud → iCloud Drive.
5. **Run it on both.** Press Run with the iPad chosen, then again with **My Mac (Designed for iPad)** chosen. The first time, Xcode registers the Mac as a development device by itself.

Designs count against the iCloud storage of whoever is signed in. Typical designs are small; ones with large imported models can be tens of MB each.

---

## Open questions and risks

- Settled 2026-11-22: the Mac is Apple silicon and the developer account is paid, so the recommended path is open.
- **iCloud timing isn't ours.** "Up to date" means "within moments, when both are online". The Phase 3 cloud mark is how the user knows.
- **Large designs.** Passing tens of MB between Swift and the web view needs the file-URL route, not a giant string. To be measured on the iPad with a real heavy design.
- **`isDesktop` side effects** when the Apple shell provides `peakcadFile`. Check before wiring.
- **Assumed, not yet tested:** that Xcode's automatic signing accepts the entitlements we ship from Windows with only the one-time capability click; and that iCloud Documents (unlike CloudKit) has no separate development/production split.

## Sources

- [Apple: Configuring iCloud services](https://developer.apple.com/documentation/xcode/configuring-icloud-services)
- [Apple: Enabling iCloud storage (entitlements)](https://developer.apple.com/library/mac/documentation/Miscellaneous/Reference/EntitlementKeyReference/Chapters/EnablingiCloud.html)
- [Apple: Run an app on a device (My Mac destination)](https://help.apple.com/xcode/mac/current/en.lproj/dev5a825a1ca.html)
- [Apple: Creating a Mac version of your iPad app (Catalyst)](https://developer.apple.com/documentation/uikit/creating-a-mac-version-of-your-ipad-app)
- [Apple forums: WKWebView copy issue on Mac Catalyst](https://developer.apple.com/forums/thread/762698), [UIDelegate methods not called on Catalyst](https://developer.apple.com/forums/thread/739416)
- [Ionic forum: Capacitor and Mac Catalyst](https://forum.ionicframework.com/t/capacitor-and-mac-deployment-maccatalyst/199725)
- [Ionic forum: CloudKit with Capacitor](https://forum.ionicframework.com/t/cloudkit-capacitor-for-cloud-sync/221243), [capacitor-cloudkit-api (key-value only)](https://github.com/LukasAndreano/capacitor-cloudkit-api)
- [blocknotes: a Capacitor app that patched the filesystem plugin for iCloud](https://github.com/ellatrix/blocknotes/)
- [icloud_storage_plus (Flutter), a reference for the plugin's shape and conflict stance](https://pub.dev/packages/icloud_storage_plus)
- [Obsidian: sync notes across devices (file-based iCloud folder shared by a Capacitor and an Electron app)](https://obsidian.md/help/Getting+started/Sync+your+notes+across+devices)
