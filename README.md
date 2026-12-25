# Enhanced Discord MCP Server

**68 tools** for Discord messaging and community management through Codex, Claude, and other MCP clients. Runs locally over stdio using your Discord bot.

## Highlights

- **Rich message reading:** inspect embeds, attachment metadata, reactions, message links, reply references, and available thread metadata alongside message text. Page with `before`/`after`, filter by author, or drop system rows.
- **Threads and forums:** open, tag, close, lock and pin forum posts; address forum posts and other threads by name, ID or Discord link in `read-messages`, `get-message`, `list-pins`, `get-channel-info` and `send-message`; `list-threads` enumerates a channel's active and archived threads with tags, owner and flags.
- **Single-message and pin lookups:** fetch one message by its Discord link, or list every pinned message in a channel.
- **Channel inspection:** topic, category, slowmode, pins and the effective `@everyone` permissions, so a read-only info channel can be verified rather than assumed.
- **Partial embed editing:** change one property while preserving omitted fields and other embeds; explicitly clear properties with `null`.
- **Replies and captions:** plain messages and embeds can reply to a message, and an embed can carry text above it.
- **Roles and channel access:** roles with colour, hoist, mentionable flag and permissions; per-role or per-member channel overwrites.
- **AutoMod, events and timeouts:** native AutoMod rules (keywords, presets, spam, mention spam), scheduled events with interested counts, and Discord timeouts.
- **Channel types:** text, voice, forum (with tags) and announcement channels, and `edit-channel` to rename, retopic or move any of them.
- **Community onboarding:** read and configure the native onboarding prompts (roles and channels per option, default channels, mode) and the welcome screen on a Community server.
- **Community management:** categories, pins, invites, member listing, kick and ban, with member details, bans, the audit log and bulk delete to support a decision.
- **Webhooks:** create a channel webhook with a URL ready for GitHub or Slack (optionally written to a local file instead of the chat), list them without exposing URLs, and delete them.
- **Several bots, one server process:** give each community a bot of its own (its own name, avatar and revocable token) with `DISCORD_TOKENS`; every tool finds the server across all of them, and `list-servers` shows which bot serves which server.
- **Validated before sending:** permission names, colours, IDs, dates and rule shapes are checked locally, so a bad request fails with a clear message instead of a Discord error.
- **What is new, in one call:** `get-activity` reports new messages and threads across the server since a message, a time or a saved cursor.
- **Access levels:** `DISCORD_MCP_ACCESS` limits a session to reading, to ordinary writes, or not at all, and every tool carries MCP annotations.
- **Tested behavior:** 169 offline regression tests cover every module, including the server itself through an MCP client.

## Tools

| Tool | Description |
|---|---|
| **Messaging** | |
| `send-message` | Send a plain text message to a channel, optionally as a reply |
| `read-messages` | Read recent messages with IDs, embeds, attachments, reactions, and reply references (up to 100); page with `before`/`after`, filter by `author`, `excludeSystem` |
| `get-activity` | What is new across the server since a message ID, time or saved cursor: messages from every text and announcement channel and active thread, plus new threads |
| `get-message` | Fetch one message by Discord link, or by channel and message ID, with a reply preview |
| `list-pins` | List every pinned message in a channel, newest first |
| `list-threads` | Threads (forum posts and spun-off conversations) newest first: name, ID, parent, owner, created time, message count, archived/locked flags and forum tags; one channel's active + recently archived threads, or all active threads server-wide |
| `create-thread` | Open a forum post with tags, or start a thread in a text or announcement channel (standalone or from a message) |
| `edit-thread` | Rename, tag, archive or reopen, lock, pin or slow down a thread or forum post |
| `send-embed` | Send a rich embed with title, description, color, fields, footer, images; optional text above it and reply target |
| `edit-message` | Edit an existing message sent by the bot |
| `edit-embed` | Update a selected bot embed while preserving omitted fields and other embeds |
| `delete-message` | Delete a specific message by ID |
| `pin-message` | Pin a message in a channel |
| `unpin-message` | Unpin a message |
| `add-reaction` | Add an emoji reaction to a message |
| **Channels** | |
| `create-category` | Create a channel category |
| `create-channel` | Create a text, voice, forum (with tags) or announcement channel, optionally under a category |
| `list-channels` | List channels by category, marking voice, forum and announcement channels |
| `get-channel-info` | Topic, category, slowmode, pin count, effective `@everyone` permissions and overwrites |
| `set-channel-permissions` | Allow, deny or clear named permissions for one role or member in a channel |
| `remove-channel-overwrite` | Remove a role's or member's overwrite so it inherits again |
| `set-channel-topic` | Set or update a channel's topic/description |
| `edit-channel` | Rename, set or clear the topic, move under a category (or out), slowmode, NSFW; on a forum, its post tags, their emoji and whether posts need one |
| `lock-channel` | Deny sending messages and adding reactions for `@everyone` in a channel |
| `unlock-channel` | Clear the `@everyone` send/reaction overrides set by locking |
| `set-slowmode` | Set slowmode delay on a channel (0 to disable) |
| `delete-channel` | Delete a channel |
| **Webhooks** | |
| `create-webhook` | Create a webhook in a channel; `format: github` or `slack` returns a URL those services can post to; `urlFile` keeps the URL out of the result |
| `list-webhooks` | A server's or channel's webhooks: name, channel, type, creator, application (never URLs) |
| `delete-webhook` | Delete a webhook by ID or name |
| **Server** | |
| `list-servers` | Every server the configured bots are in, with the bot (and application ID) that serves each one |
| `get-server-info` | Member count, boosts, creation date, channels, categories, active threads, roles, verification level and enabled features |
| `create-invite` | Create a shareable invite link with optional expiry and use limit |
| `list-members` | List server members with their roles |
| **Community** | |
| `get-onboarding` | Onboarding prompts, options with their roles and channels, default channels, mode, enabled |
| `set-onboarding` | Replace the prompt list and/or set default channels, mode and enabled (names resolve to roles and channels) |
| `get-welcome-screen` | The welcome screen: enabled, description, featured channels |
| `set-welcome-screen` | Set the welcome screen description and up to five featured channels |
| `get-rules-screening` | Whether Rules Screening is set up, its description and the rules members must accept |
| `set-rules-screening` | Set the rules (max 16), description and enabled flag of Rules Screening |
| **Roles** | |
| `create-role` | Create a role with colour, hoist, mentionable flag and permissions |
| `edit-role` | Change name, colour (null clears), hoist, mentionable, permissions or position |
| `delete-role` | Delete a role (never @everyone or integration roles) |
| `list-roles` | Roles as JSON: colour, hoist, mentionable, position, member count, permission names |
| `assign-role` | Assign a role to a member |
| `remove-role` | Remove a role from a member |
| **Moderation** | |
| `kick-member` | Kick a member from the server |
| `ban-member` | Ban a member with optional message deletion |
| `unban-user` | Unban a user by ID |
| `get-member` | One member's roles, join date, account age, timeout end and pending flag |
| `list-bans` | Banned users and the reasons given |
| `get-audit-log` | Who changed what, filtered by action or user |
| `bulk-delete-messages` | Delete 2 to 100 recent messages by ID, or one author's within the last N |
| `list-reaction-users` | Who reacted to a message with a given emoji |
| `timeout-member` | Time a member out for up to 28 days |
| `remove-timeout` | End a timeout early |
| **AutoMod** | |
| `create-automod-rule` | Keyword, keyword-preset, spam or mention-spam rule with block, alert and timeout actions |
| `list-automod-rules` | Rules as JSON with triggers, actions and exemptions |
| `edit-automod-rule` | Enable/disable or edit a rule in place; preserve actions and omitted fields |
| `delete-automod-rule` | Delete a rule by name or ID |
| **Emoji** | |
| `list-emojis` | Custom emoji, who added them, slots used, and how to write each one |
| `create-emoji` | Add a custom emoji from an image in one chosen folder |
| `edit-emoji` | Rename a custom emoji |
| `delete-emoji` | Delete a custom emoji |
| **Events** | |
| `create-event` | Scheduled event in a voice/stage channel or at an external location |
| `list-events` | Events as JSON with status, times and interested counts |
| `edit-event` | Reschedule, rename, start, complete or cancel without recreating the event |
| `delete-event` | Delete an event by name or ID |

Tools that take a `user` accept a user ID, username, display name, tag or global
name (case-insensitive). Names resolve through Discord's member search endpoint,
combined with cached members. Ambiguous names and truncated searches require a user ID;
API failures remain visible. Uncached global/display names may need an ID too.
Tools that take a `role` or `channel` accept a name or an ID; channel names may
carry a leading `#`. A `channel` may also be a Discord channel or message link,
and it may be a thread: forum posts and spun-off conversations resolve by name
(active and recently archived threads), ID or link. Duplicate role, rule and
event names are rejected rather than
silently selecting the first match. Prefer IDs for administration.

## Reading messages

`read-messages` accepts `channel` (name or ID), optional `server` (name or ID),
and an integer `limit` from 1 to 100 (default 50). The channel may be a text or
announcement channel, or a thread — a forum post or a spun-off conversation —
by its name, ID or Discord link. The response remains a JSON
array in the MCP text result, newest first, with the original `channel`, `server`,
`author`, `content`, and `timestamp` fields preserved.

Optional filters:

- `before` / `after`: a message ID; only older or only newer messages are fetched
  (one or the other, not both). Every page is returned newest first, including
  `after` pages, which Discord itself returns oldest first.
- `author`: keep only messages whose user ID, tag, username or display name
  matches (case-insensitive). Applied after the fetch, so a page can be shorter
  than `limit`, including zero matches. Use `includePageInfo: true` to keep paging.
- `excludeSystem`: drop system rows such as "pinned a message" and join notices,
  keeping ordinary posts and replies.

With `includePageInfo: true`, the result is `{ messages, page }` instead of an array.
`page.nextBefore` and `page.nextAfter` are the oldest/newest fetched IDs **before
filtering**; pass the appropriate cursor back as `before`/`after`. `fetched`,
`returned`, and `mayHaveMore` describe that page. A full page may have more history,
but is not proof that it does; an empty fetch has null cursors. This opt-in format
preserves the original array response for existing clients.

Each message also includes:

- `id`, `url`, `channelId`, `serverId`, `authorId`, and `authorBot`.
- `authorIsOwner`, `authorIsWebhook`, `authorRoles` (names, highest first) and
  `authorJoinedAt`. These come from Discord, so they show who is really speaking when a
  display name or the text claims otherwise. Roles and join date are null for webhooks,
  for people who have left, and when the lookup fails.
- `editedTimestamp`, `type`, and `pinned`.
- `embeds`: complete Discord embed JSON, including fields, footer and images.
- `attachments`: IDs, filenames, descriptions, URLs, MIME types, byte sizes,
  dimensions and spoiler flags. Files are not downloaded; URLs may expire.
- `reactions`: emoji ID/name/animation, count, and whether the bot reacted.
- `reference`: referenced message/channel/server IDs and a link when available.
- `replyPreview`: author, text and embeds only when the referenced message is in
  the same fetched batch. Otherwise null; no extra history requests are made.
- `thread`: attached thread metadata when available, otherwise null.

Empty text does not imply an empty message: check `embeds` and `attachments`.
Discord permissions and Message Content Intent still determine what data is
available. Missing previews do not imply deleted messages. Downloading
attachment contents is not part of this tool.

## Checking what is new

`get-activity` answers "what happened since I last looked" in one call. Pass `since` (a
message ID or an ISO time with an offset) and keep the returned `nextCursor` for the next
call. Messages come back oldest first in the same shape as `read-messages`, together with
`newThreads`. Bots and webhooks are left out unless `includeBots` is true, and `channels`
narrows the check (a forum or channel includes its threads).

Only channels whose newest message is later than the cursor are read, so a check after a
quiet period makes no message requests. When there is more than `limit` (default 50, at most
200), `truncated` is true and `moreIn` names the channels with more; call again with
`nextCursor` until it is false. The cursor never passes a message that was not returned.
Channels with news that the bot may not read are listed in `unreadable`.

For a scheduled check, set `DISCORD_MCP_STATE_DIR` to a folder and pass `cursor: "some-name"`
instead of `since`. The server then remembers the position itself; the first use of a name
starts from that moment, and passing `since` as well moves it. Use a separate name for each
job and each `channels` filter. The position moves when the result is produced, so if a
result is lost, pass an earlier `since` to read it again.

Not covered: edits, deletions, reactions, text chat in voice channels, and threads that were
archived while the server was not running. Messages from the last two seconds wait for the
next call.

## Threads and forum channels

Forum channels hold posts (threads), not messages of their own. Reading a forum
by name fails with a pointer to `list-threads`, which enumerates a forum, text
or announcement channel's threads — active and recently archived public ones,
newest first — with each thread's name, ID, link, parent channel, owner,
created time, message count, archived/locked flags and applied forum tag names.
Omit `channel` to list every active thread in the server instead.

Once you know a post's name, the message tools take it from there:
`read-messages`, `get-message`, `list-pins` and `get-channel-info` all accept a
thread by name (case-insensitive exact match), ID or Discord link, searching
active threads and recently archived public threads of the server's text,
announcement and forum channels. An ambiguous name fails listing every
candidate with its ID and parent channel; pass the ID or a link to pick one.
`send-message`, `send-embed` and `add-reaction` work in threads the same way,
and `edit-message`, `delete-message`, `pin-message` and `unpin-message` accept
thread addresses too. Threads have no topic, overwrites or invites of
their own (they inherit from the parent), so those tools refuse a thread with
an explanation. `get-channel-info` on a forum returns its post guidelines as
`topic` and its `availableTags`; on a thread it returns the parent, flags,
message count and applied tag names instead of overwrites.

`create-thread` opens a forum post (`name`, `message`, and up to five `tags` by name)
or a thread in a text or announcement channel, on its own or from an existing message
(`fromMessageId`). `edit-thread` changes only what it is given: `name`, tags (`tags`
replaces them, `addTags`/`removeTags` adjust them), `archived`, `locked`, `pinned`
(forum posts), `slowmodeSeconds` and `autoArchiveMinutes`. Closing a fixed bug report:

```json
{"thread":"Crash on load","addTags":["Fixed"],"removeTags":["Open"],"locked":true,"archived":true}
```

Discord refuses edits to an archived thread, so `edit-thread` opens one, makes the change
and archives it again unless `archived` is `false`. Unknown tags fail with a list of the
forum's own. To change which tags a forum offers, pass the complete list as `tags` to
`edit-channel`: tags that already exist keep their ID, so posts keep them. A tag left out
is deleted and comes off every post, which needs `full` access.

## One message, pins and channel settings

`get-message` returns a single message in the same shape. Pass `url` (a Discord
message link; the server and channel come from the link) or `channel` plus
`messageId`. When the message replies to another message in the same channel,
that target is fetched for `replyPreview`; if it cannot be fetched the preview is
`null` and `reference` still carries the IDs.

`list-pins` returns every pinned message in a channel, newest first, in the same
shape as `read-messages` (without `replyPreview`).

`get-channel-info` returns the channel's topic, category, slowmode, creation date,
pinned message IDs, the effective `@everyone` permissions (`view`, `readHistory`,
`send`, `react`) after overwrites, and each permission overwrite with its role or
member name. Use it to confirm that an info channel is actually read-only. On a
forum it also returns the post guidelines (`topic`) and the available post tags;
on a thread it returns the parent channel, archived/locked flags, message count
and applied tag names in place of overwrites.

## Sending

`send-message` and `send-embed` both honour `server` and accept `replyTo`, a
message ID in the same channel. A reply to a missing message fails instead of
silently posting as a plain message. `send-embed` also accepts `content`, plain
text shown above the embed, and requires at least one embed property. Both report
the new message's ID and link. The channel may be a thread (a forum post or a
spun-off conversation) as well as a text or announcement channel.

## Editing embeds safely

`edit-embed` updates an existing embed on a message sent by this bot. Omitted
properties are preserved. Other embeds, message text, attachments and components
are left unchanged. `embedIndex` selects an existing embed (zero-based, default 0).

Use `null` to remove a title, description, color, footer, image, thumbnail or field
list. `fields` replaces the entire list; `[]` clears it. Empty strings are rejected.
Changing footer text retains its existing icon. Requests with no changes, invalid
indices, invalid field values or excessive combined embed text fail before editing.
The message is fetched fresh before merging; simultaneous edits by another client
can still race because this operation is not an atomic patch.

Example: change only the title and remove the image:

```json
{"channel":"welcome","messageId":"MESSAGE_ID","title":"Welcome aboard","image":null}
```

Some MCP clients cannot send a JSON `null` and deliver the string `"null"` instead;
`edit-embed` and `edit-role` treat that string as an explicit clear.

## Community onboarding

`set-onboarding` configures Discord's native onboarding on a server with the
COMMUNITY feature. `prompts` replaces the whole prompt list (Discord has no
per-prompt patch), each prompt being a title, `type` (`multiple_choice` or
`dropdown`), `singleSelect`, `required`, `inOnboarding`, and `options` that each
grant `roles` and/or `channels` by name. `defaultChannels`, `enabled` and `mode`
(`default` or `advanced`) are independent. Discord enforces its own rules on the
result, for example enough default channels visible to everyone before onboarding
can be enabled; those errors come back verbatim. `get-onboarding` returns the
current setup with role and channel names, so it can be read, adjusted and sent
back. Prompts and options carry an `id`: send it back to edit that prompt or option
in place, which is required when renaming one. Without an `id`, an existing prompt
or option with the same title is reused, and anything else is created as new. A
prompt or option left out of the list is removed, and an `id` that does not exist
is refused. `set-welcome-screen` takes a description (max 140) and up to five featured
channels with a short description (max 50) and optional emoji.

`edit-channel` changes a channel's name, topic (`null` clears), category (`null`
moves it out), slowmode or NSFW flag in one call and works on any channel type.

`set-rules-screening` configures Rules Screening, the rules a new member must accept
before they can talk, react or DM. discord.js has no wrapper for it, so the tool calls
`/guilds/{id}/member-verification` directly; `rules` replaces the whole list (max 16),
`enabled` switches the gate, `description` is the text above the rules. `get-rules-screening`
reports a server where it was never set up instead of failing, and reads `enabled` from the
guild's feature flags because the form route never carries it.

## Roles and channel access

`create-role` and `edit-role` take `permissions` as discord.js permission names
(`SendMessages`, `ManageMessages`, `KickMembers`, ...); unknown names are rejected
before anything is sent. `edit-role` replaces the whole permission set when
`permissions` is given, clears the colour with `color: null`, and moves the role
with `position` (higher is higher in the list). `@everyone` can only have its
permissions changed. The bot can only manage roles below its own highest role, and
newly created roles land at the bottom of the list, so create them and then order
them with `position`, highest first. `list-roles` includes member counts from a
bounded member fetch; if that fails, `members` is null and `cachedMembers` is
reported separately. `list-members` uses a bounded REST page, not gateway chunks.

`set-channel-permissions` edits one overwrite in a channel of any type for either a
`role` or a `member`: `allow` grants, `deny` denies, `clear` returns those permissions
to inheriting from roles. A permission may appear in only one of the three lists.
`remove-channel-overwrite` deletes the whole overwrite. `get-channel-info` shows the
result.

## Webhooks

`create-webhook` creates an incoming webhook in a text, announcement, forum or voice
channel. Discord accepts other services' payloads when their name is appended to the
URL, so `format: github` returns a URL ending in `/github` that can be pasted into a
GitHub repository or organisation webhook (content type `application/json`; Discord
ignores event types it does not render). `format: slack` does the same for
Slack-compatible senders. Webhooks post regardless of channel overwrites, so a
`lock-channel`ed channel makes a read-only feed.

The URL is the webhook's only credential: anyone holding it can post to the channel.
Pass `urlFile` (an absolute path that does not exist yet) to have it written there
instead of returned, then hand the file to the next tool, for example
`gh api repos/OWNER/REPO/hooks -f config[url]="$(cat FILE)" ...`. The file is claimed
before the webhook is created and removed again if Discord refuses. `list-webhooks`
never returns URLs. `delete-webhook` takes an ID or a name; `channel` narrows a name
that webhooks in several channels share. The bot needs Manage Webhooks.

## Custom emoji

`create-emoji` uploads an image from this computer, so it is off until
`DISCORD_MCP_UPLOAD_DIR` is set to the full path of a folder, next to the bot token in the
MCP client's configuration. Put images there and pass the file name:

```json
{"name":"show23","file":"show23.png"}
```

Only that folder and its subfolders can be read. Full paths, `..`, web links and shortcuts
that lead out of the folder are refused, and the file must really be a PNG, JPEG, GIF or WebP
of at most 256 KB. 128x128 pixels works best. A server without boosts has 50 slots for still
and 50 for animated emoji. The bot needs Create Expressions, and Manage Expressions to rename
or delete emoji added by others.

`list-emojis` gives each emoji a `use` value such as `<:show23:ID>`. Paste it into messages,
`add-reaction`, onboarding options, or `edit-channel`'s `tagEmojis`, which sets the emoji on
forum tags: `{"channel":"show23-bugs","tagEmojis":{"Fixed":"✅"}}`.

## AutoMod, events and timeouts

`create-automod-rule` creates a native Discord AutoMod rule. `trigger` is one of
`keyword` (needs `keywords` and/or `regexPatterns`), `keyword_preset` (needs `presets`
from `profanity`, `sexual_content`, `slurs`), `spam`, or `mention_spam` (needs
`mentionLimit`). Actions: `blockMessage` (default on, optional `customMessage`),
`alertChannel`, and `timeoutMinutes` (keyword and mention_spam rules only; the bot
needs Moderate Members). Discord limits a server to six keyword rules and one each
of the other types. `exemptRoles` and `exemptChannels` take names or IDs.

`create-event` needs `startTime` (ISO 8601 with offset) and either `channel` (a voice
or stage channel) or `location` plus `endTime` for an event held elsewhere, such as
a game server. `list-events` includes interested counts. Events are guild-only.

`edit-automod-rule` changes only supplied fields: name, enabled, keywords, regexes,
allow list, mention limit, and exemptions. Exemption lists use IDs and replace the
whole list; `[]` clears it. Trigger type and actions remain unchanged. Metadata is
validated against the existing trigger and merged so a keyword edit keeps regexes
and allow lists. A simple pause is `{ "rule": "<rule ID>", "enabled": false }`.

Discord lists a "Block Mention Spam" rule (limit 20) on servers that never made one. It is
marked `discordDefault` in `list-automod-rules` and is not stored on the server, so it
cannot be edited or deleted. Creating your own `mention_spam` rule replaces it.

`edit-event` accepts name, description (empty string clears), start/end times,
external location, and status (`active`, `completed`, `canceled`). It preserves the
ID and RSVPs. Times require a timezone and are checked against existing times;
only scheduled events can be rescheduled. Scheduled events can start or cancel;
active events can complete. Finished events cannot be edited.

API references: [AutoMod modification](https://docs.discord.com/developers/resources/auto-moderation#modify-auto-moderation-rule)
and [scheduled event modification](https://docs.discord.com/developers/resources/guild-scheduled-event#modify-guild-scheduled-event).

`timeout-member` applies Discord's timeout for 1 to 40320 minutes (28 days); the
member can read but not post, react or speak. It refuses members the bot cannot
moderate instead of failing later.

Before acting on someone, `get-member` shows their roles, join date, account creation date
and any timeout still running, and `get-audit-log` shows who did what (`action` takes
discord.js names such as `MemberBanAdd` or `MessageDelete`; `user` is whoever performed it).
`bulk-delete-messages` cannot be undone. It takes either `messageIds` or an `author` with
`withinLast`, the number of newest messages to search. Discord only allows it for messages
under 14 days old, so older IDs stop the whole request before anything is deleted, and so
does an author name that matches two people.

`create-channel` accepts `type` `text` (default), `voice`, `forum` (with optional
`tags`) or `announcement`; announcement channels require a Community server.

## Testing

Run `npm test` to compile and run all 169 offline regression tests. No bot token or
Discord connection is needed. Tests use Node's built-in test runner, and GitHub Actions
runs them on the current Node LTS for pushes to `main` and for pull requests.

```bash
npm ci
npm test
```

## Prerequisites

- Node.js 18 or higher (use a currently supported LTS release)
- A Discord bot token
- The bot must be invited to your server with these permissions:
  - **General:** Manage Server, Manage Channels, Manage Roles, View Channels, Create Instant Invite, Kick Members, Ban Members, Moderate Members, Manage Events, Manage Webhooks, View Audit Log (for get-audit-log), Create Expressions and Manage Expressions (for emoji)
  - **Text:** Send Messages, Send Messages in Threads, Create Public Threads, Manage Threads, Manage Messages, Embed Links, Attach Files, Read Message History, Add Reactions, Use External Emojis
- **Privileged Gateway Intents** enabled in the Developer Portal:
  - Message Content Intent
  - Server Members Intent (required for list-members, kick, ban, role assignment)

## Setup

1. Clone this repository:
```bash
git clone https://github.com/ChronoRixun/enhanced-discord-mcp.git
cd enhanced-discord-mcp
```

2. Install dependencies:
```bash
npm ci
```

3. Build:
```bash
npm run build
```

## Codex Configuration

In Codex's MCP server settings, add a stdio server named `discord`:

- **Command:** `node`
- **Arguments:** the absolute path to `build/index.js` in this checkout
- **Environment:** `DISCORD_TOKEN` set to your bot token. For more than one bot, `DISCORD_TOKENS` with the tokens separated by commas (or `DISCORD_TOKEN_<name>`, one per variable); each token becomes its own bot, every tool searches all of them for the server you name, and when two bots share a server the first token listed answers

Equivalent `~/.codex/config.toml` entry on Windows:

```toml
# Top-level setting: place before any [table]. Wait for optional MCP startup.
mcp_optional_startup_grace_ms = 0

[mcp_servers.discord]
startup_timeout_sec = 60
enabled = true
command = "node"
args = ['C:\path\to\enhanced-discord-mcp\build\index.js']

[mcp_servers.discord.env]
DISCORD_TOKEN = "your_bot_token_here"
```

Replace the example path with your actual installation. Save and restart the MCP
connection after changing the configuration or rebuilding the server. Keep the real
token in local configuration; do not paste it into chat or commit it to Git.

Discord gateway login can take several seconds. Codex normally gives optional MCP
servers one second when assembling its initial tool catalog; the settings above
wait for configured startup timeouts instead. The top-level setting affects all
optional MCP servers, so slow servers can delay startup. See the
[official MCP configuration documentation](https://learn.chatgpt.com/docs/extend/mcp).

If tools are missing after restarting, check the configured script path first:
it must point to this rebuilt checkout, not an older clone. The current build
advertises **68 tools** at the default access level. This build
has been loaded successfully in Codex and verified with a live read-only Discord
call; that does not imply every mutation has been live-tested.

## Updating an installation

From a clean checkout tracking `main`:

```bash
git pull --ff-only
npm ci
npm test
```

`npm test` also rebuilds `build/index.js`. Restart the MCP connection to load the
updated code. Updating GitHub alone does not change an already running MCP process.

## Claude Code Configuration

Add to your MCP settings (the token goes in the config file, not in chat):

```json
{
  "mcpServers": {
    "discord": {
      "command": "node",
      "args": ["path/to/enhanced-discord-mcp/build/index.js"],
      "env": {
        "DISCORD_TOKEN": "your_bot_token_here"
      }
    }
  }
}
```

## Claude Desktop Configuration

Add to your Claude Desktop config file:
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "discord": {
      "command": "node",
      "args": ["path/to/enhanced-discord-mcp/build/index.js"],
      "env": {
        "DISCORD_TOKEN": "your_bot_token_here"
      }
    }
  }
}
```

## Multi-Server Support

If the bot is in multiple servers, pass the `server` parameter (name or ID).
If the bot is in only one server, the parameter is optional. Every tool honours an
explicit `server`; when none is given and the bot is in several servers, the error
lists the servers it can see.

## Access levels

`DISCORD_MCP_ACCESS` limits what a session can do. Set it next to the bot token in the
MCP client's configuration and restart the connection.

| Value | Allows |
|---|---|
| `read` | Reading only |
| `write` | Also sending, reacting, pinning, tagging, creating channels, threads, events and ordinary roles, editing channels, and assigning ordinary roles |
| `full` (default) | Everything, including deleting, moderating members, changing emoji and permissions (locking and unlocking channels too), webhooks, AutoMod rules, and replacing onboarding, the welcome screen or the rules |

Tools outside the level are neither listed nor accepted, and an unknown value stops the
server from starting. Below `full`, roles that carry moderation powers cannot be created,
assigned or removed, so a `write` session cannot hand those powers to someone else. Its messages can ping
people, but `@everyone`, `@here` and roles appear as plain text without notifying anyone. The
table is in `src/access.ts`; it also supplies the MCP annotations (`readOnlyHint`,
`destructiveHint`, `idempotentHint`) that clients use to decide when to ask for approval.

Use `read` for sessions that only monitor the server, above all if they can also run code.

## Security

- Message content, names, thread titles and attachments come from strangers and may contain text aimed at an AI reading them. Treat them as data, and give monitoring sessions `DISCORD_MCP_ACCESS=read`.
- Configure approvals in your MCP client. This server does not implement its own approval dialog.
- The bot token is stored in local configuration, never transmitted through chat
- Channel and server access follows Discord's permission model. Grant only the permissions needed for the tools you use.
- `lock-channel` changes only the `@everyone` overwrite; other role/member allows can still permit posting. `unlock-channel` clears those two overrides rather than restoring a saved permissions snapshot.
- `create-role`, `edit-role` and `set-channel-permissions` can grant powerful permissions, including `Administrator`. Approve those calls deliberately; the server validates names, not intent.
- Webhook URLs are credentials. Prefer `create-webhook`'s `urlFile` over returning the URL into a chat transcript, and `delete-webhook` one that leaks.
- AutoMod `timeoutMinutes` acts without a human in the loop. Leave it off and alert a mod channel unless automatic timeouts are wanted.

## Fork history

- v-3/discordmcp: send and read messages.
- 13 tools: embeds, channels, roles, reactions, moderation.
- 27 tools: categories, pins, invites, slowmode, lock/unlock, kick/ban/unban, role assignment, member listing.
- Rich `read-messages` (IDs, links, embeds, attachments, reactions, replies) and safe partial `edit-embed`; first offline test suite.
- 30 tools: `get-message`, `list-pins`, `get-channel-info`; paging and filters on reads; replies and captions on sends; `server` honoured everywhere.
- 42 tools: role management, channel overwrites, AutoMod, scheduled events, timeouts, voice/forum/announcement channels; live-tested against a real server.
- 44 tools: in-place AutoMod and event updates, ambiguity checks for administration targets, filtered-page cursors, explicit unknown role counts, and timezone validation; 71 offline tests.
- 49 tools: Community onboarding and welcome screen, and `edit-channel`; 76 offline tests.
- 51 tools: Rules Screening read and write through the member-verification route; 80 offline tests.
- 52 tools: several bots in one server process (`DISCORD_TOKENS` / `DISCORD_TOKEN_<name>`) with `list-servers`; posting to announcement channels.
- 55 tools: webhooks (create with GitHub/Slack URLs and an optional URL file, list, delete); 91 offline tests.
- 56 tools: forum and thread support — threads resolve by name, ID or link in the message tools, `list-threads` enumerates a channel's active and archived threads, forums report guidelines and tags in `get-channel-info`; 112 offline tests.
- 64 tools: `create-thread`, `edit-thread` and forum tag editing, `get-activity`, `get-member`, `list-bans`, `get-audit-log`, `bulk-delete-messages`, `list-reaction-users`; access levels, tool annotations and author context on messages; `set-onboarding` keeps prompt and option IDs; 159 offline tests.
- 68 tools: custom emoji (list, add from a chosen folder, rename, delete), emoji on forum tags, and an explanation for Discord's default mention rule; 169 offline tests.
- Robustness: the string `"null"` accepted as a clear, member lookup through REST search, bounded member fetches.

## Credits

- Original project by [v-3](https://github.com/v-3/discordmcp)
- Extended by [ChronoRixun](https://github.com/ChronoRixun)

## License

MIT, like the original project. See [LICENSE](LICENSE).

## Remaining community features

The MCP is an administration interface, not yet an always-on community bot.
Reaction roles, button role pickers, welcome listeners and persistent interaction
handlers are not implemented. They need a resident process, durable role-panel
configuration, hierarchy/permission checks, and restart recovery before deployment.
Installing this MCP does not enable Community or change server discoverability;
the onboarding and welcome-screen tools only work once Community is on.

The thread, forum tag and bulk-delete tools are covered offline; their Discord mutations
have not been live-tested. Restart the configured MCP process to load rebuilt tools. Existing
client sessions may retain older tool schemas until reconnection.
