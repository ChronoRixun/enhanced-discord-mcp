import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelFlags, ChannelFlagsBitField, Collection, ChannelType } from 'discord.js';
import { withAccess } from './helpers.mjs';
import { getOnboarding, setOnboarding, getWelcomeScreen, setWelcomeScreen, editChannel } from '../build/community.js';

function fixture() {
  const calls = { onboarding: [], welcome: [], edits: [] };
  const roles = new Collection([
    ['r1', { id: 'r1', name: 'MP' }], ['r2', { id: 'r2', name: 'Zombies' }], ['r3', { id: 'r3', name: 'US East' }],
  ]);
  const category = { id: 'cat', name: 'MODERATION', type: ChannelType.GuildCategory };
  const channels = {
    general: { id: 'c1', name: 'general', type: ChannelType.GuildText },
    rules: { id: 'c2', name: 'rules', type: ChannelType.GuildText },
    'moderator-only': { id: 'c3', name: 'moderator-only', type: ChannelType.GuildText },
  };
  const guild = {
    id: 'g', name: 'Community',
    roles: { cache: roles },
    channels: { cache: new Collection([['cat', category], ...Object.values(channels).map(c => [c.id, c])]) },
    fetchOnboarding: async () => onboardingResult(),
    editOnboarding: async data => { calls.onboarding.push(data); return onboardingResult(); },
    fetchWelcomeScreen: async () => welcomeResult(),
    editWelcomeScreen: async data => { calls.welcome.push(data); return welcomeResult(); },
  };
  function onboardingResult() {
    return {
      enabled: true, mode: 0,
      defaultChannels: new Collection([['c1', channels.general]]),
      prompts: new Collection([['p1', {
        id: 'p1', title: 'What do you play?', type: 0, singleSelect: false, required: true, inOnboarding: true,
        options: new Collection([['o1', { id: 'o1', title: 'Multiplayer', description: null, emoji: { name: '🔫' },
          roles: new Collection([['r1', roles.get('r1')]]), channels: new Collection([['c1', channels.general]]) }]]),
      }]]),
    };
  }
  function welcomeResult() {
    return { enabled: true, description: 'Welcome', welcomeChannels: new Collection([['c2', { channelId: 'c2', channel: channels.rules, description: 'Read first', emoji: { name: '📜' } }]]) };
  }
  for (const c of Object.values(channels)) {
    c.guild = guild;
    c.edit = async data => { calls.edits.push([c.name, data]); };
  }
  const r = {
    findGuild: async () => guild,
    findGuildChannel: async name => { const c = channels[name]; if (!c) throw new Error(`Channel "${name}" not found`); return c; },
  };
  return { calls, r, guild };
}

test('get-onboarding serializes prompts, options, roles and channels by name', async () => {
  const f = fixture();
  const data = JSON.parse((await getOnboarding({}, f.r)).content[0].text);
  assert.deepEqual(data, {
    enabled: true, mode: 'default', defaultChannels: ['general'],
    prompts: [{ id: 'p1', title: 'What do you play?', type: 'multiple_choice', singleSelect: false, required: true, inOnboarding: true,
      options: [{ id: 'o1', title: 'Multiplayer', description: null, emoji: '🔫', roles: ['MP'], channels: ['general'] }] }],
  });
});

test('set-onboarding resolves names to ids and maps the enums', async () => {
  const f = fixture();
  await setOnboarding({
    prompts: [{ title: 'Where are you?', type: 'dropdown', singleSelect: true, required: true, options: [
      { title: 'US East', roles: ['us east'] },
      { title: 'Zombies crowd', description: 'Undead', emoji: '🧟', roles: ['Zombies'], channels: ['general'] },
    ] }],
    defaultChannels: ['general', 'rules'], enabled: true, mode: 'advanced', reason: 'setup',
  }, f.r);
  assert.deepEqual(f.calls.onboarding, [{
    prompts: [{ title: 'Where are you?', type: 1, singleSelect: true, required: true, inOnboarding: true, options: [
      { title: 'US East', roles: ['r3'], channels: [] },
      { title: 'Zombies crowd', description: 'Undead', emoji: '🧟', roles: ['r2'], channels: ['c1'] },
    ] }],
    defaultChannels: ['c1', 'c2'], enabled: true, mode: 1, reason: 'setup',
  }]);
});

test('onboarding validation fails before any lookup', async () => {
  const never = { findGuild: async () => assert.fail('must validate first') };
  for (const args of [
    {},
    { prompts: [{ title: 'x', options: [] }] },
    { prompts: [{ title: 'x', options: [{ title: 'no target' }] }] },
    { prompts: [{ title: 'x', type: 'radio', options: [{ title: 'a', roles: ['MP'] }] }] },
    { mode: 'expert' },
  ]) await assert.rejects(setOnboarding(args, never), undefined, JSON.stringify(args));
  await assert.rejects(setOnboarding({ prompts: [{ title: 'x', options: [{ title: 'a', roles: ['Nope'] }] }] }, fixture().r), /Role "Nope" not found/);
});

const P1 = '100000000000000001', P2 = '100000000000000002';
const O1 = '200000000000000001', O2 = '200000000000000002', O3 = '200000000000000003';

function withExistingPrompts(f) {
  const option = (id, title, emoji = null) => [id, { id, title, description: null, emoji, roles: new Collection(), channels: new Collection([['c1', { name: 'general' }]]) }];
  const prompt = (id, title, options) => [id, { id, title, type: 0, singleSelect: false, required: false, inOnboarding: true, options: new Collection(options) }];
  f.guild.fetchOnboarding = async () => ({
    enabled: true, mode: 0, defaultChannels: new Collection(),
    prompts: new Collection([
      prompt(P1, 'Which games?', [option(O1, 'Show 23', { id: '300000000000000001', name: 'bat', animated: false }), option(O2, 'Show 24')]),
      prompt(P2, 'Language', [option(O3, 'Show 23')]),
    ]),
  });
  return f;
}
const idsSent = f => f.calls.onboarding.at(-1).prompts.map(p => [p.id, p.options.map(o => o.id)]);

test('set-onboarding passes given prompt and option IDs through, including on a rename', async () => {
  const f = withExistingPrompts(fixture());
  await setOnboarding({ prompts: [
    { id: P2, title: 'Idioma', options: [{ id: O3, title: 'Español', channels: ['general'] }] },
    { id: P1, title: 'Which games?', options: [{ id: O2, title: 'Show 24', channels: ['general'] }, { id: O1, title: 'Show 23', channels: ['general'] }] },
  ] }, f.r);
  assert.deepEqual(idsSent(f), [[P2, [O3]], [P1, [O2, O1]]]);
});

test('adding a role to one option, sent back without IDs, keeps every ID', async () => {
  const f = withExistingPrompts(fixture());
  await setOnboarding({ prompts: [
    { title: 'which games? ', options: [{ title: 'Show 23', roles: ['MP'], channels: ['general'] }, { title: 'show 24', channels: ['general'] }] },
    { title: 'Language', options: [{ title: 'Show 23', channels: ['general'] }] },
  ] }, f.r);
  assert.deepEqual(idsSent(f), [[P1, [O1, O2]], [P2, [O3]]]);
  assert.deepEqual(f.calls.onboarding[0].prompts[0].options[0].roles, ['r1']);
});

test('new prompts and options carry no ID, and an ID is never used twice', async () => {
  const f = withExistingPrompts(fixture());
  await setOnboarding({ prompts: [
    { title: 'Which games?', options: [
      { title: 'Show 23', channels: ['general'] }, { title: 'Show 23', channels: ['general'] }, { title: 'Show 26', channels: ['general'] },
    ] },
    { title: 'Brand new', options: [{ title: 'Show 23', channels: ['general'] }] },
  ] }, f.r);
  const [first, second] = f.calls.onboarding[0].prompts;
  assert.deepEqual(first.options.map(o => o.id), [O1, undefined, undefined]);
  for (const item of [first.options[1], first.options[2], second, second.options[0]]) assert.ok(!('id' in item));
  // An explicit ID wins over an earlier title match for the same option.
  await setOnboarding({ prompts: [{ id: P1, title: 'Which games?', options: [
    { title: 'Show 23', channels: ['general'] }, { id: O1, title: 'Show 23 (PS4)', channels: ['general'] },
  ] }] }, f.r);
  assert.deepEqual(idsSent(f), [[P1, [undefined, O1]]]);
});

test('unknown, misplaced or repeated onboarding IDs are refused before anything is sent', async () => {
  const f = withExistingPrompts(fixture());
  const option = { title: 'a', channels: ['general'] };
  for (const [prompts, error] of [
    [[{ id: '999999999999999999', title: 'x', options: [option] }], /no existing prompt has ID 999999999999999999/],
    [[{ id: P1, title: 'x', options: [{ ...option, id: O3 }] }], /no existing option has ID/],
    [[{ title: 'New', options: [{ ...option, id: O1 }] }], /no existing option has ID/],
    [[{ id: P1, title: 'x', options: [option] }, { id: P1, title: 'y', options: [option] }], /used more than once/],
    [[{ id: 'p1', title: 'x', options: [option] }], /Expected a Discord ID/],
  ]) await assert.rejects(setOnboarding({ prompts }, f.r), error);
  assert.equal(f.calls.onboarding.length, 0);
});

test('existing onboarding is only fetched when prompts change, and custom emoji keep their ID', async () => {
  const f = withExistingPrompts(fixture());
  const data = JSON.parse((await getOnboarding({}, f.r)).content[0].text);
  assert.equal(data.prompts[0].options[0].emoji, '<:bat:300000000000000001>');
  f.guild.fetchOnboarding = async () => assert.fail('not needed');
  await setOnboarding({ enabled: false }, f.r);
  assert.deepEqual(f.calls.onboarding, [{ enabled: false }]);
});

test('welcome screen round-trips and resolves channel names', async () => {
  const f = fixture();
  const data = JSON.parse((await getWelcomeScreen({}, f.r)).content[0].text);
  assert.deepEqual(data, { enabled: true, description: 'Welcome', channels: [{ channel: 'rules', description: 'Read first', emoji: '📜' }] });
  await setWelcomeScreen({ enabled: true, description: 'Start here', channels: [{ channel: 'rules', description: 'The rules', emoji: '📜' }, { channel: 'general', description: 'Chat' }] }, f.r);
  assert.deepEqual(f.calls.welcome, [{ enabled: true, description: 'Start here', welcomeChannels: [{ channel: 'c2', description: 'The rules', emoji: '📜' }, { channel: 'c1', description: 'Chat' }] }]);
  const never = { findGuild: async () => assert.fail('must validate first') };
  for (const args of [{}, { description: 'x'.repeat(141) }, { channels: [{ channel: 'a', description: 'x'.repeat(51) }] }]) {
    await assert.rejects(setWelcomeScreen(args, never));
  }
});

test('edit-channel moves under a category, renames and clears a topic', async () => {
  const f = fixture();
  const result = await editChannel({ channel: 'moderator-only', category: 'moderation', topic: null, reason: 'tidy' }, f.r);
  assert.deepEqual(f.calls.edits, [['moderator-only', { topic: null, parent: 'cat', reason: 'tidy' }]]);
  assert.match(result.content[0].text, /topic cleared, moved under MODERATION/);
  await editChannel({ channel: 'general', name: 'chat', slowmodeSeconds: 5, category: null }, f.r);
  assert.deepEqual(f.calls.edits[1], ['general', { name: 'chat', rateLimitPerUser: 5, parent: null }]);
  await assert.rejects(editChannel({ channel: 'general', category: 'Nope' }, f.r), /Category "Nope" not found/);
  await assert.rejects(editChannel({ channel: 'general' }, { findGuildChannel: async () => assert.fail('must validate first') }));
});

// --- forum tags ---

function forumFixture() {
  const edits = [];
  const forum = {
    id: 'f1', name: 'show23-bugs', type: ChannelType.GuildForum, guild: { name: 'Community' }, flags: new ChannelFlagsBitField(0),
    availableTags: [
      { id: 't1', name: 'Open', moderated: false, emoji: { id: null, name: '🐛' } },
      { id: 't2', name: 'Fixed', moderated: true, emoji: null },
    ],
    edit: async data => { edits.push(data); },
  };
  return { edits, forum, r: { findGuildChannel: async () => forum } };
}

test('edit-channel keeps existing forum tag objects, IDs included, and adds new ones', async () => {
  const f = forumFixture();
  const result = await editChannel({ channel: 'show23-bugs', tags: ['fixed', 'OPEN', 'Needs info'] }, f.r);
  assert.deepEqual(f.edits, [{ availableTags: [f.forum.availableTags[1], f.forum.availableTags[0], { name: 'Needs info' }] }]);
  assert.match(result.content[0].text, /added: Needs info; removed: none/);
});

test('dropping a forum tag is reported, and needs full access', async () => {
  const f = forumFixture();
  await withAccess('write', () => assert.rejects(editChannel({ channel: 'x', tags: ['Open'] }, f.r), /Deleting forum tags \(Fixed\) needs DISCORD_MCP_ACCESS=full/));
  assert.equal(f.edits.length, 0);
  await withAccess('write', () => editChannel({ channel: 'x', tags: ['Open', 'Fixed', 'New'] }, f.r));
  const result = await editChannel({ channel: 'x', tags: ['Open'] }, f.r);
  assert.match(result.content[0].text, /removed: Fixed/);
});

test('requireTag flips only its own flag, and bad tag lists are refused', async () => {
  const f = forumFixture();
  f.forum.flags = new ChannelFlagsBitField(ChannelFlags.HideMediaDownloadOptions);
  await editChannel({ channel: 'x', requireTag: true }, f.r);
  f.forum.flags = new ChannelFlagsBitField(ChannelFlags.HideMediaDownloadOptions | ChannelFlags.RequireTag);
  await editChannel({ channel: 'x', requireTag: false }, f.r);
  assert.deepEqual(f.edits, [{ flags: ChannelFlags.HideMediaDownloadOptions | ChannelFlags.RequireTag }, { flags: ChannelFlags.HideMediaDownloadOptions }]);
  await assert.rejects(editChannel({ channel: 'x', tags: ['Open', 'open'] }, f.r), /listed more than once/);
  await assert.rejects(editChannel({ channel: 'x', tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, f.r));
  await assert.rejects(editChannel({ channel: 'general', tags: ['a'] }, fixture().r), /only apply to forums/);
});

test('tagEmojis changes only the named tags, keeps every ID, and works together with new tags', async () => {
  const CUSTOM = '300000000000000001';
  const f = forumFixture();
  await editChannel({ channel: 'x', tagEmojis: { fixed: `<:done:${CUSTOM}>` } }, f.r);
  const [open, fixed] = f.forum.availableTags;
  assert.deepEqual(f.edits[0].availableTags, [open, { ...fixed, emoji: { id: CUSTOM, name: null } }]);
  assert.equal(fixed.emoji, null); // the cached tag is untouched
  await editChannel({ channel: 'x', tags: ['Open', 'Fixed', 'New'], tagEmojis: { New: '🆕', Open: null } }, f.r);
  assert.deepEqual(f.edits[1].availableTags, [{ ...open, emoji: null }, fixed, { name: 'New', emoji: { id: null, name: '🆕' } }]);
  await assert.rejects(editChannel({ channel: 'x', tagEmojis: { Nope: '✅' } }, f.r), /has no tag "Nope". Tags: "Open", "Fixed"/);
  await assert.rejects(editChannel({ channel: 'x', tagEmojis: { Open: 'bat' } }, f.r), /is not a single emoji/);
  assert.equal(f.edits.length, 2);
});
