// Thrown by runTool when the tool was stopped, by the command's deadline or the tool's own stop, or couldn't be run at
// all, holding what it said until then.

// Dependencies - Nexus
import type { ToolResult } from '@nexus/source/steward/commands/StewardCommandTools';

export class StewardCommandToolStopped extends Error {
    readonly result: ToolResult;
    readonly stopReason: unknown;

    constructor(reason: unknown, result: ToolResult) {
        super(reason instanceof Error ? reason.message : `the tool was stopped: ${String(reason)}`);
        this.name = 'ToolStopped';
        this.stopReason = reason;
        this.result = result;
    }
}
