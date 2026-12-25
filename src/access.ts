import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { MessageMentionOptions, PermissionsString } from 'discord.js';

/**
 * What a tool can do to a server:
 * - read: changes nothing on Discord.
 * - write: adds something, or edits something in a way the same tool can put back.
 * - destructive: deletes, replaces a whole configuration, acts against a member, or changes who may do what.
 */
export type ToolClass = 'read' | 'write' | 'destructive';
export type Access = 'read' | 'write' | 'full';

/** The one table behind both the access levels and the MCP annotations. Every advertised tool must be here. */
export const toolClasses: Record<string, ToolClass> = {
  'read-messages': 'read',
  'get-message': 'read',
  'get-activity': 'read',
  'list-pins': 'read',
  'list-threads': 'read',
  'list-channels': 'read',
  'get-channel-info': 'read',
  'list-webhooks': 'read',
  'list-servers': 'read',
  'get-server-info': 'read',
  'list-members': 'read',
  'list-roles': 'read',
  'get-onboarding': 'read',
  'get-welcome-screen': 'read',
  'get-rules-screening': 'read',
  'list-automod-rules': 'read',
  'list-events': 'read',
  'list-emojis': 'read',
  'get-member': 'read',
  'list-bans': 'read',
  'get-audit-log': 'read',
  'list-reaction-users': 'read',

  'send-message': 'write',
  'send-embed': 'write',
  'edit-message': 'write',
  'edit-embed': 'write',
  'pin-message': 'write',
  'unpin-message': 'write',
  'add-reaction': 'write',
  'create-category': 'write',
  'create-channel': 'write',
  'edit-channel': 'write',
  'set-channel-topic': 'write',
  'set-slowmode': 'write',
  'create-thread': 'write',
  'edit-thread': 'write',
  'create-invite': 'write',
  'create-role': 'write',
  'assign-role': 'write',
  'remove-role': 'write',
  'create-event': 'write',

  'delete-message': 'destructive',
  'bulk-delete-messages': 'destructive',
  'delete-channel': 'destructive',
  'delete-webhook': 'destructive',
  'delete-role': 'destructive',
  'delete-automod-rule': 'destructive',
  'delete-event': 'destructive',
  'edit-event': 'destructive', // can cancel or complete an event, which is final
  'create-emoji': 'destructive', // publishes a file from this computer
  'edit-emoji': 'destructive',
  'delete-emoji': 'destructive',
  'create-automod-rule': 'destructive', // can stop everyone posting, or time members out
  'edit-automod-rule': 'destructive', // can switch protection off or empty its lists
  'edit-role': 'destructive', // replaces the permission set
  'set-channel-permissions': 'destructive',
  'lock-channel': 'destructive', // both edit what @everyone may do in the channel
  'unlock-channel': 'destructive',
  'create-webhook': 'destructive', // whoever holds the URL can post anything, @everyone included, past every limit here
  'remove-channel-overwrite': 'destructive',
  'set-onboarding': 'destructive',
  'set-welcome-screen': 'destructive',
  'set-rules-screening': 'destructive',
  'kick-member': 'destructive',
  'ban-member': 'destructive',
  'unban-user': 'destructive',
  'timeout-member': 'destructive',
  'remove-timeout': 'destructive',
};

/** Repeating these with the same arguments leaves the server as the first call did. */
const idempotent = new Set([
  'edit-message', 'edit-embed', 'pin-message', 'unpin-message', 'add-reaction',
  'edit-thread', 'edit-channel', 'set-channel-topic', 'set-slowmode', 'lock-channel', 'unlock-channel',
  'assign-role', 'remove-role', 'edit-role', 'set-channel-permissions', 'remove-channel-overwrite',
  'edit-automod-rule', 'edit-event', 'set-onboarding', 'set-welcome-screen', 'set-rules-screening',
  'ban-member', 'unban-user', 'remove-timeout', 'edit-emoji',
]);

const allowed: Record<Access, readonly ToolClass[]> = {
  read: ['read'],
  write: ['read', 'write'],
  full: ['read', 'write', 'destructive'],
};

/** DISCORD_MCP_ACCESS, full when unset. An unknown value is an error, never a silent full. */
export function currentAccess(env: NodeJS.ProcessEnv = process.env): Access {
  const value = env.DISCORD_MCP_ACCESS?.trim().toLowerCase() || 'full';
  if (value !== 'read' && value !== 'write' && value !== 'full') {
    throw new Error(`DISCORD_MCP_ACCESS must be read, write or full, not "${env.DISCORD_MCP_ACCESS}"`);
  }
  return value;
}

/** A tool missing from the table counts as destructive, so forgetting to classify one never exposes it. */
const classOf = (name: string): ToolClass =>
  Object.prototype.hasOwnProperty.call(toolClasses, name) ? toolClasses[name] : 'destructive';

/** The tools this access level may see, with MCP annotations from the same table. */
export function advertise(tools: Tool[], access: Access = currentAccess()): Tool[] {
  return tools.filter(tool => allowed[access].includes(classOf(tool.name))).map(tool => {
    const kind = classOf(tool.name);
    return {
      ...tool,
      annotations: kind === 'read'
        ? { readOnlyHint: true }
        : { readOnlyHint: false, destructiveHint: kind === 'destructive', idempotentHint: idempotent.has(tool.name) },
    };
  });
}

/** Hiding a tool is not enough: a client can still call it by name. */
export function assertAllowed(name: string, access: Access = currentAccess()): void {
  const kind = classOf(name);
  if (allowed[access].includes(kind)) return;
  throw new Error(`"${name}" is a ${kind} tool and this server runs with DISCORD_MCP_ACCESS=${access}. Only the person running the server can change that.`);
}

/**
 * Send options that decide who a message may notify. At full the text pings whatever it mentions, roles included.
 * Below full only people can be pinged: the bot may be allowed to use @everyone where the session is not.
 */
export function mentionLimits(access: Access = currentAccess()): { allowedMentions?: MessageMentionOptions } {
  return access === 'full' ? {} : { allowedMentions: { parse: ['users'], repliedUser: true } };
}

/** For the one destructive corner of an otherwise ordinary write tool. */
export function assertFull(what: string, access: Access = currentAccess()): void {
  if (access !== 'full') throw new Error(`${what} needs DISCORD_MCP_ACCESS=full.`);
}

const elevated: PermissionsString[] = [
  'Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageWebhooks', 'ManageMessages', 'ManageThreads',
  'ManageEvents', 'ManageNicknames', 'ManageGuildExpressions', 'KickMembers', 'BanMembers', 'ModerateMembers',
  'MuteMembers', 'DeafenMembers', 'MoveMembers', 'ViewAuditLog', 'MentionEveryone',
];

/**
 * Below full, roles that carry moderation powers are off limits. Otherwise a write session could hand
 * someone else the very powers it does not have.
 */
export function assertRoleAllowed(permissions: readonly string[], what: string, access: Access = currentAccess()): void {
  if (access === 'full') return;
  const found = elevated.filter(name => permissions.includes(name));
  if (found.length) throw new Error(`${what} needs DISCORD_MCP_ACCESS=full because the role carries ${found.join(', ')}.`);
}
