/*
 * Import — Require Path Alias
 * A relative import that climbs two or more levels says how far up to walk rather than where it
 * lands, so it stops carrying its own provenance. `../../../configuration/EnvironmentVariables`
 * could be anywhere in the tree and a reader has to count directories to find out;
 * `@base/source/foundation/configuration/EnvironmentVariables` reads the same in any window and
 * survives the file moving.
 *
 * Valid:
 *     import { Sibling } from './Sibling';
 *     import { Parent } from '../Parent';
 *     import { Configuration } from '@base/source/foundation/configuration/Configuration';
 * Invalid:
 *     import { Configuration } from '../../../configuration/Configuration';
 *
 * One level stays relative on purpose. `./Sibling` and `../Parent` are facts a reader already has
 * from the file's own location, and spelling them as a full alias makes them longer without making
 * them clearer.
 *
 * ## Roots that admit no relative import at all
 *
 * `strictRoots` names directories where even `./Sibling` must be aliased. A shared library read by
 * several projects benefits from one spelling everywhere, so a path copied out of it lands
 * correctly wherever it is pasted, and so a reader never has to know which repository they are in
 * to resolve it.
 *
 * ## What cannot be aliased
 *
 * A path holding `/internal/` is exempt, because `boundary-no-internal-import` blocks an aliased one
 * outright: it wants a relative path to prove the importer is a neighbour rather than letting any
 * file in the tree name the internal directly. Reporting here would ask for the thing that rule
 * rejects.
 *
 * Lint and test configuration under `code-quality/` used to be exempt too, because eslint loads it
 * through jiti before any path resolver exists. The CLI now hands jiti the same aliases through
 * `JITI_ALIAS`, so those files alias like everything else.
 */

// Dependencies - Node
import * as NodePath from 'node:path';
import * as NodeProcess from 'node:process';

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// The shape a consumer configures: which repository-relative directories map to which alias.
interface PathAliasOptionsInterface {
    // Directory to alias, longest first at match time so a nested root is not shadowed by its parent.
    readonly aliases?: readonly { readonly directory: string; readonly alias: string }[];
    // Directories where every relative import is reported, not only the deep ones.
    readonly strictRoots?: readonly string[];
}

type MessageIdsType = 'useAlias' | 'useAliasInStrictRoot';

/*
 * A configured directory as the matcher wants it: no leading `./`, no trailing slash, and the
 * repository root as the empty string.
 *
 * The root is the case this exists for. `paths` in a tsconfig spells it `"@project/*": ["../../*"]`,
 * so a reader configuring this rule writes `{ directory: '.', alias: '@project' }`, which is the
 * only spelling that reads like what it means. The matcher below compares against repository-relative
 * paths like `app/Foo.tsx`, and those are equal to neither `.` nor anything starting with `./`, so
 * the entry silently matched nothing: every deep relative import under the root went unreported and
 * the tree read clean. Found by counting `../../` imports by hand and getting 230 where the rule had
 * reported 0.
 *
 * Normalising here rather than at each comparison means the two matchers cannot drift, and it also
 * accepts `./app` and `app/` for the same directory, which a reader has no reason to expect to
 * differ.
 */
function normalizeConfiguredDirectory(directory: string): string {
    const withoutLeadingDot = directory.replace(/^\.\/+/, '');
    const withoutTrailingSlash = withoutLeadingDot.replace(/\/+$/, '');
    return withoutTrailingSlash === '.' ? '' : withoutTrailingSlash;
}

/*
 * Whether a repository-relative path sits inside a normalised directory.
 *
 * The empty string is the repository root and contains everything, which is what makes a root alias
 * work at all. Every other directory has to match on a `/` boundary rather than as a prefix, so
 * `libraries/structure` does not swallow `libraries/structure-tools`.
 */
function directoryContains(directory: string, repositoryPath: string): boolean {
    if(directory === '') return true;
    return repositoryPath === directory || repositoryPath.startsWith(directory + '/');
}

const importRequirePathAliasRule: TypeScriptEsLint.RuleModule<MessageIdsType, [PathAliasOptionsInterface?]> = {
    meta: {
        type: 'problem',
        docs: {
            description: 'require a path alias for imports that leave their own directory',
        },
        messages: {
            useAlias:
                "'{{importPath}}' climbs {{levels}} levels, which says how far up to walk rather than " +
                "where it lands. Import it as '{{suggestion}}', which reads the same from any file and " +
                'survives this one moving.',
            useAliasInStrictRoot:
                "'{{importPath}}' is relative, and everything under '{{root}}' is imported by alias so " +
                "one path means one thing in every project that reads it. Import it as '{{suggestion}}'.",
        },
        schema: [
            {
                type: 'object',
                properties: {
                    aliases: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                directory: { type: 'string' },
                                alias: { type: 'string' },
                            },
                            required: ['directory', 'alias'],
                            additionalProperties: false,
                        },
                    },
                    strictRoots: { type: 'array', items: { type: 'string' } },
                },
                additionalProperties: false,
            },
        ],
    },
    defaultOptions: [{}],
    create(context) {
        const options = context.options[0] ?? {};
        const aliases = [...(options.aliases ?? [])]
            .map(function(entry) {
                return { ...entry, directory: normalizeConfiguredDirectory(entry.directory) };
            })
            .sort((first, second) => second.directory.length - first.directory.length);
        const strictRoots = (options.strictRoots ?? []).map(normalizeConfiguredDirectory);
        if(aliases.length === 0) {
            return {};
        }

        const workingDirectory = NodeProcess.cwd();
        const importingFile = NodePath.relative(workingDirectory, context.filename);

        // The alias for a repository-relative path, or undefined when no root contains it.
        function aliasForPath(repositoryPath: string): string | undefined {
            for(const { directory, alias } of aliases) {
                if(!directoryContains(directory, repositoryPath)) continue;
                const rest =
                    directory === '' ? repositoryPath : repositoryPath.slice(directory.length).replace(/^\//, '');
                return rest ? `${alias}/${rest}` : alias;
            }
            return undefined;
        }

        function check(node: TypeScriptEsTree.ImportDeclaration | TypeScriptEsTree.ImportExpression): void {
            const source = node.type === AST_NODE_TYPES.ImportDeclaration ? node.source : node.source;
            if(source.type !== AST_NODE_TYPES.Literal || typeof source.value !== 'string') {
                return;
            }
            const importPath = source.value;
            if(!importPath.startsWith('.')) {
                return;
            }

            /*
             * `boundary-no-internal-import` blocks an aliased path into an internal directory: a
             * relative one proves the importer is a neighbour, which is the property that rule
             * protects. Reporting here would ask for the thing that rule rejects.
             */
            const resolved = NodePath.resolve(NodePath.dirname(context.filename), importPath);
            const repositoryPath = NodePath.relative(workingDirectory, resolved);
            if(repositoryPath.split(NodePath.sep).includes('internal')) {
                return;
            }
            // A path climbing out of the repository is not ours to name.
            if(repositoryPath.startsWith('..')) {
                return;
            }

            const suggestion = aliasForPath(repositoryPath);
            if(!suggestion) {
                return;
            }

            const inStrictRoot = strictRoots.find((root) => directoryContains(root, importingFile));
            if(inStrictRoot) {
                context.report({
                    node: source,
                    messageId: 'useAliasInStrictRoot',
                    data: { importPath, root: inStrictRoot, suggestion },
                });
                return;
            }

            const levels = (importPath.match(/\.\.\//g) ?? []).length;
            if(levels >= 2) {
                context.report({
                    node: source,
                    messageId: 'useAlias',
                    data: { importPath, levels: String(levels), suggestion },
                });
            }
        }

        return {
            ImportDeclaration: check,
            ImportExpression: check,
        };
    },
};

export default importRequirePathAliasRule;
