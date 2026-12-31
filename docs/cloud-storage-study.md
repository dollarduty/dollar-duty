# Storing a budget somewhere other than Dropbox: feasibility

Studied 31 December 2026 from provider docs, forum and GitHub posts, and unauthenticated CORS checks. No provider was
tested with a real account. **Inferred** marks a conclusion the docs do not state.

## Verdict

| Storage | Shared with YNAB 4 | On its own (no YNAB 4) | Main obstacle |
|---|---|---|---|
| Google Drive | Not practical for a public app | Possible, after a test | Access to YNAB 4's files needs yearly security review; `create` is not atomic by name; sign-in needs a server |
| iCloud Drive | Not possible from a web app | Not possible from a web app | No web API found for its files; iOS Safari has no folder picker |
| CloudKit (Apple's app database) | Not possible: YNAB 4 cannot see it | Possible, poor fit | Short sign-ins, Advanced Data Protection, Apple only |
| OneDrive | Likely possible | Likely possible | A new sign-in every 24 hours, unless a server helps |
| S3, Cloudflare R2 | No | Possible | The person must make a bucket and keys |
| WebDAV, Nextcloud | Through its desktop client | Depends on the server | No documented create-if-absent; browser access varies |

## What a storage has to do

`docs/storage.md` has the full contract. Three needs decide this study:

1. **Atomic `create`.** Two devices claiming one letter must not both win. A storage that cannot do this must not ship.
2. **See YNAB 4's files**, if the budget is shared with it. Its desktop client puts them there, not our app.
3. **Stay signed in from a web page.** The app has no server that holds tokens; Dropbox allows this with PKCE.

The code is ready for a third storage: `BrowseIO` is the port, and `Env.folder` the one seam. Sign-in is not: the browser
host names Dropbox directly, and 76 source files outside the adapters mention it (some only in comments or words).

## Google Drive

**Which files we may see.** `drive.file` is [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
but covers only files our app made or the person picked. The Picker can
[select a folder](https://developers.google.com/workspace/drive/picker/reference/picker.docsview), but developers report this
[does not grant the files inside](https://www.eghuro.cz/posts/google-drive-file-picker-folder-empty-list/), nor
[files added later](https://github.com/peter-fusek/oncofiles/issues/705). YNAB 4 adds files all the time, so we would silently miss its changes.

**Full `drive` access** is [restricted](https://support.google.com/cloud/answer/13464325). It needs verification and a
[yearly security assessment](https://support.google.com/cloud/answer/13465431). Google charges nothing, but
[an outside assessor may](https://support.google.com/cloud/answer/13463817). One Google page asks for the assessment only
if data passes through a server; others give no such condition. Apps with
[fewer than 100 users](https://support.google.com/cloud/answer/13464323) are exempt, so a personal build could use it.

**Staying signed in.** The browser token model renews
[only from a click](https://developers.google.com/identity/oauth2/web/guides/use-token-model). Developers describe
[hourly expiry](https://github.com/alloverart/askhooman/pull/9). Google's docs call the client secret optional, but developers report that
[PKCE without it is refused](https://github.com/stoptalkingishh/battle-rhythm/pull/85) for web apps. So we would need a small
Worker route that adds the secret. The refresh token could stay on the device, but it would pass through our server,
which changes what the privacy page can say.

**Atomic `create`.** A name [is not necessarily unique in a folder](https://developers.google.com/workspace/drive/api/reference/rest/v3/files),
and `files.create` lists no precondition. "Check, then write" is the race the contract forbids. One possible way round:
[IDs generated in advance](https://developers.google.com/workspace/drive/api/guides/create-file), where a repeat create
gets a 409. A new budget would store one ID for each device slot, and devices would claim a slot by its ID.
**Inferred:** the docs promise the 409 for retries, not for two rival devices. YNAB 4 would not follow this scheme either.

**Limits** are not a concern: [325,000 units a minute per user](https://developers.google.com/workspace/drive/api/guides/limits),
at 5 for a read and 50 for a create.

So Drive could hold budgets that YNAB 4 never opens. Opening one in YNAB 4 through Drive for desktop would have to be
clearly ruled out, because under `drive.file` we could not see what it wrote.

## Apple

**iCloud Drive.** We found no web API for a person's iCloud Drive files. `showDirectoryPicker` is
[not in iOS Safari](https://caniuse.com/mdn-api_window_showdirectorypicker), and
[Apple opposes it](https://web-platform-dx.github.io/web-features-explorer/features/file-system-access). A native iOS app
could reach the folder; that is a different product, with the conflicted-copy risk `docs/storage.md` describes.

On a Mac, the command line's `--folder` can already use a budget in an iCloud Drive or Google Drive folder, with that same risk.

**CloudKit** works from web pages and its `create`
[fails if the record exists](https://developer.apple.com/library/archive/documentation/DataManagement/Conceptual/CloudKitWebServicesReference/ModifyRecords.html),
which suits us. The rest does not:

- Sign-in lasts [30 minutes, or 2 weeks with "Keep me signed in"](https://developer.apple.com/library/archive/documentation/DataManagement/Conceptual/CloudKitWebServicesReference/SettingUpWebServices.html).
  Each token works for one request, so parallel downloads need care. (Archived 2016 page.)
- A developer with Advanced Data Protection on was
  [refused the private database](https://developer.apple.com/forums/thread/723945) even with web access allowed (2023, no Apple reply).
- The data is records in our container, not files the person can open, copy or give to YNAB 4.
- It probably needs the [$99 a year](https://developer.apple.com/programs/) developer programme (**inferred**).

## What Joplin does

Joplin is a notes app with the same idea: your data, in storage you choose. It
[supports](https://joplinapp.org/help/apps/sync/) Joplin Cloud, Nextcloud, S3 (beta), WebDAV, Dropbox, OneDrive and a local folder.

- **Neither Google Drive nor iCloud is there.** A collaborator said in November 2025 that
  [Drive will not be added](https://github.com/laurent22/joplin/issues/13711) and pointed to the local folder with Google's
  desktop client. A forum reply says [nothing technical blocks it](https://discourse.joplinapp.org/t/gdrive-support/1140), but
  its author doubts Google's APIs will stay stable. On iCloud, users cite
  [Apple-only reach and iOS file limits](https://discourse.joplinapp.org/t/what-about-icloud-sync/452).
- **Its folder workaround has failed people:** see ["Google Drive Sync Hell"](https://discourse.joplinapp.org/t/google-drive-sync-hell/2154).
- **[Dropbox](https://joplinapp.org/help/apps/sync/dropbox) and [OneDrive](https://joplinapp.org/help/apps/sync/onedrive)** use an
  app-only folder, `/Apps/Joplin`. We cannot if YNAB 4 shares the budget.
- **Its bar is lower than ours.** A target only has to [create, update, delete and list files](https://joplinapp.org/help/dev/spec/sync).
  Its [lock files](https://joplinapp.org/help/dev/spec/sync_lock) admit that two clients can lock at once; the oldest wins.
  That suits notes, where a conflict makes a copy. It does not suit device letters, so its driver list is not proof a storage is safe for us.

### Joplin's other targets, for us

**OneDrive** is the closest match to Dropbox. Files are
[addressed by path](https://learn.microsoft.com/en-us/graph/onedrive-addressing-driveitems), uploads take
[`conflictBehavior=fail`](https://learn.microsoft.com/en-us/graph/api/resources/driveitem), and sign-in is
[PKCE with no secret](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow). `Files.ReadWrite`
covers the person's files, YNAB 4's included. We found no paid review for personal accounts, though the docs do not
rule one out. Open points:

- A web page's sign-in [ends after 24 hours](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens) and needs a
  trip to Microsoft's page. A Worker route could avoid that, as for Google.
- The docs do not say that `fail` holds when two devices race. It must be tested.

**S3 and R2** have the clearest guarantee: with `If-None-Match: *`,
[the first write wins](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html) and the rest get 412;
[R2 matches](https://developers.cloudflare.com/r2/api/s3/api/). But making a bucket, keys and CORS rules is for technical people.

**WebDAV:** Nextcloud documents that an upload
[overwrites an existing file](https://docs.nextcloud.com/server/latest/developer_manual/client_apis/WebDAV/basic.html), and
gives no create-if-absent. Browser access depends on each server.

Servers differ on `If-None-Match: *`, WebDAV's way to say "only if absent":
[Go's library](https://github.com/golang/net/blob/master/webdav/webdav.go) ignores it on uploads, and
[sabre/dav](https://github.com/sabre-io/dav/blob/master/lib/DAV/CorePlugin.php) (under Nextcloud) and
[Apache](https://github.com/apache/httpd/blob/trunk/modules/dav/main/mod_dav.c) appear to check first and write after. This
is from reading their source, not from a test.

**So hosting it yourself is done another way:** a small server of our own over a local folder, whose `create` is atomic
([self-hosting.md](self-hosting.md)).

## What people say

- YNAB staff said Google Drive could sync YNAB 4
  [between computers, not to phones](https://steamcommunity.com/app/227320/discussions/0/810919691112746223/), and
  [declined to add support](https://steamcommunity.com/app/227320/discussions/0/535152511362925491/).
- YNAB 4 users complain mostly that its **old phone apps lost Dropbox sync**. Dollar Duty already solves that with Dropbox.
- Actual Budget has [a request for Drive or Dropbox sync](https://github.com/actualbudget/actual/issues/473). One commenter there
  says MoneyWell's iCloud sync is still slow to catch up on a second device.
- We found few direct requests for Drive or iCloud from YNAB 4 users. Our searches reached little of Reddit, so this is weak evidence.

## Recommendation

1. **Keep Dropbox for budgets shared with YNAB 4.**
2. **Do not build iCloud** while the app is a web app.
3. **If a second cloud is wanted, test OneDrive first**: it is the only one that looks able to serve YNAB 4 users too.
4. **Build Google Drive only if budgets without YNAB 4 are a goal of their own**, and a server step in sign-in is acceptable.

### The test before any building

With a throwaway account and a made-up budget:

1. Race 20 creates of one path, many times, from two machines. Exactly one must win each time. (OneDrive: `fail`. Drive: one pre-generated ID.)
2. Check that a listing shows a file as soon as another device has written it.
3. Sign in from an iPhone home-screen app, and return after 1 hour, 25 hours and 8 days.
4. OneDrive only: share the budget with YNAB 4 through the OneDrive desktop client, both ways.

If 1 fails, stop. If all pass, the work is an adapter, a fake server for the contract tests, a choice of storage at sign-in,
and the words that now say Dropbox. The new adapter also needs an entry in the layer map.
