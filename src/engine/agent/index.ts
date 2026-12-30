// What a host needs of the agent commands, and no more: the commands themselves, by name, each saying what it takes; the
// budget they are handed; plugins; and making or importing a budget. The command line is one host, and a local MCP server
// or a bot would be another: find a command in ALL_COMMANDS and call its `run`.
export { ALL_COMMANDS } from './apply';
export { type Command, type Input, type Result, type Section, usageOf } from './command';
export type { AgentContext, AgentIO } from './types';
export { PLUGIN_API, pluginCommands } from './plugin';
export type { Plugin, PluginBudget, PluginCommand } from './plugin';
export { pluginGuide } from './plugin-guide';
export { guide } from './guide-command';
export { budgetVersion, requireVersion } from './version';
export { prepareImport, readImport, readYnabPlan, rulesOf } from './import';
export { newBudgetSettings } from './new-budget';
