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
 * ## Aliases read from the tsconfig
 *
 * `aliasesFromTsconfigPaths` adds an alias for every directory the tsconfig's `paths` maps a
 * wildcard onto, beside any written in `aliases`. A written list is a second copy of what the
 * tsconfig already says, and the copy is the one that drifts, since the compiler makes a project
 * update its tsconfig and nothing makes it update this list. Every Structure project spells the
 * same aliases in the tsconfig it extends, so a library turns the rule on for all of them by reading
 * that. Off unless asked for, so a config naming no aliases still suggests nothing, and a written
 * alias wins a tie with a derived one on the same directory.
 *
 * Only a wildcard key mapped onto exactly one wildcard target inside the repository becomes an
 * alias. An exact key names one file; a fallback list reaches its second target only while the first
 * lacks the file; a wildcard anywhere but a trailing `/*` maps no directory onto a prefix; and a
 * target outside the repository is not one of its directories. Targets resolve against the directory
 * of the tsconfig that wrote `paths`, which is how the compiler reads them and where Structure's sit.
 * cohere's twin reads the same shapes the same way (cohere 1b0ec02, #x6q0dw8).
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

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { isTypeScriptProgram } from '@nexus/code-quality/lint/utilities/ParserServicesUtilities';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';
import type * as TypeScript from 'typescript';

// The shape a consumer configures: which repository-relative directories map to which alias.
interface PathAliasOptionsInterface {
    // Directory to alias, longest first at match time so a nested root is not shadowed by its parent.
    readonly aliases?: readonly { readonly directory: string; readonly alias: string }[];
    // Directories where every relative import is reported, not only the deep ones.
    readonly strictRoots?: readonly string[];
    // Whether to add the aliases the tsconfig's `paths` declares, beside the written ones.
    readonly aliasesFromTsconfigPaths?: boolean;
}

// One alias: a repository-relative directory and the name that imports it.
interface PathAliasInterface {
    readonly directory: string;
    readonly alias: string;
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

/*
 * The aliases a tsconfig's `paths` declares, as repository-relative directories. The header says
 * which shapes are left out and why.
 */
function aliasesFromCompilerPaths(program: TypeScript.Program, repositoryRoot: string): PathAliasInterface[] {
    const compilerOptions = program.getCompilerOptions();
    if(!compilerOptions.paths) return [];
    // The compiler records the directory of the tsconfig that wrote `paths`, which an extended config's differs from
    const basePath =
        typeof compilerOptions['pathsBasePath'] === 'string'
            ? compilerOptions['pathsBasePath']
            : program.getCurrentDirectory();

    const aliases: PathAliasInterface[] = [];
    for(const [pattern, targets] of Object.entries(compilerOptions.paths)) {
        if(!pattern.endsWith('/*') || targets.length !== 1) continue;
        const prefix = pattern.slice(0, -'/*'.length);
        const target = targets[0];
        if(prefix === '' || prefix.includes('*') || target === undefined || !target.endsWith('/*')) continue;
        const targetDirectory = target.slice(0, -'/*'.length);
        if(targetDirectory.includes('*')) continue;

        /*
         * A target outside the repository needs no check here, unlike in cohere, where an outside path has
         * no relative spelling and would read as the root. Here it is spelled with a leading `..`, which no
         * repository path starts with, since an import climbing out of the repository returns before any
         * alias is consulted.
         */
        const directory = NodePath.relative(repositoryRoot, NodePath.resolve(basePath, targetDirectory));
        aliases.push({ directory: directory === '' ? '.' : directory, alias: prefix });
    }
    return aliases;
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
                    aliasesFromTsconfigPaths: { type: 'boolean' },
                },
                additionalProperties: false,
            },
        ],
    },
    defaultOptions: [{}],
    create(context) {
        const options = context.options[0] ?? {};
        // ESLint's own working directory, which is process.cwd() unless a caller named another
        const workingDirectory = context.cwd;

        // Written first, so a written alias wins a tie with a derived one: the sort below is stable
        const services: unknown = context.sourceCode.parserServices;
        const program: unknown = services instanceof Object && 'program' in services ? services.program : undefined;
        const derivedAliases =
            options.aliasesFromTsconfigPaths && isTypeScriptProgram(program)
                ? aliasesFromCompilerPaths(program, workingDirectory)
                : [];
        const aliases = [...(options.aliases ?? []), ...derivedAliases]
            .map(function(entry) {
                return { ...entry, directory: normalizeConfiguredDirectory(entry.directory) };
            })
            .sort((first, second) => second.directory.length - first.directory.length);
        const strictRoots = (options.strictRoots ?? []).map(normalizeConfiguredDirectory);
        if(aliases.length === 0) {
            return {};
        }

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
            if(node.source.type !== AST_NODE_TYPES.Literal || typeof node.source.value !== 'string') {
                return;
            }
            const importPath = node.source.value;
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
                    node: node.source,
                    messageId: 'useAliasInStrictRoot',
                    data: { importPath, root: inStrictRoot, suggestion },
                });
                return;
            }

            const levels = (importPath.match(/\.\.\//g) ?? []).length;
            if(levels >= 2) {
                context.report({
                    node: node.source,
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
