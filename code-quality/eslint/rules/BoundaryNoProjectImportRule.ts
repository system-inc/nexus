// Copyright 2026 System, Inc.
// SPDX-License-Identifier: Apache-2.0

// Boundary — No Project Import
// Blocks `@project/*` imports inside a framework library, with a whitelist for
// the project-level files that library is explicitly allowed to consume.
// Covers static imports, dynamic imports, and CommonJS `require()`.
//
// A framework reaching into arbitrary project code is an inversion: it makes the
// library depend on the thing depending on it. But a few project files exist for
// the framework to read — `ProjectSettings` being the usual one, where the
// project answers questions the framework's own interface asks. Those are named
// in `allowed` rather than reached for through a runtime path read, which would
// dodge this rule while giving up types, refactoring and go-to-definition.
//
// Both the library directory and the whitelist are options, so base and structure
// configure their own and this rule knows about neither.

// Dependencies - Utilities
import { createRule } from '../utilities/CreateRule.ts';
import { createImportSourceVisitors } from '../utilities/ImportSourceUtilities.ts';

// Rule
type MessageIdsType = 'forbiddenProjectImport';

interface BoundaryNoProjectImportOptionsInterface {
    /**
     * The path fragment identifying the library this rule guards, matched
     * against the normalized filename — `/libraries/base/`, say. Files outside it
     * are ignored.
     */
    libraryDirectory: string;

    /** Exact `@project/...` specifiers this library may import. */
    allowed?: readonly string[];
}

const BoundaryNoProjectImportRule = createRule<
    [BoundaryNoProjectImportOptionsInterface],
    MessageIdsType
>({
    name: 'boundary-no-project-import',
    meta: {
        type: 'problem',
        docs: {
            description:
                "Block '@project/*' imports inside a framework library, except a named whitelist.",
        },
        messages: {
            // No placeholders: `createImportSourceVisitors` reports without
            // `data`, so anything interpolated here would render literally.
            forbiddenProjectImport:
                "Importing from '@project' is not allowed inside this library. Only the specifiers in this rule's `allowed` option may be imported.",
        },
        schema: [
            {
                type: 'object',
                properties: {
                    libraryDirectory: { type: 'string' },
                    allowed: { type: 'array', items: { type: 'string' } },
                },
                required: ['libraryDirectory'],
                additionalProperties: false,
            },
        ],
    },
    defaultOptions: [{ libraryDirectory: '', allowed: [] }],
    create(context, [options]) {
        const libraryDirectory = options.libraryDirectory;
        const allowed = options.allowed ?? [];

        // Forward slashes so a Windows path matches the same fragment.
        const normalizedPath = context.filename.replace(/\\/g, '/');
        if (
            libraryDirectory.length === 0 ||
            !normalizedPath.includes(libraryDirectory)
        ) {
            return {};
        }

        return createImportSourceVisitors<MessageIdsType>(
            context,
            function (importSource: string) {
                if (
                    importSource.startsWith('@project') &&
                    !allowed.includes(importSource)
                ) {
                    return 'forbiddenProjectImport';
                }
                return null;
            },
        );
    },
});

export default BoundaryNoProjectImportRule;
