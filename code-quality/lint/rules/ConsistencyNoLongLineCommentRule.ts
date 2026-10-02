/*
 * Consistency, No Long Line Comment
 *
 * A run of five or more consecutive `//` lines must be a `/* *\/` block instead. Four or fewer stay
 * as `//`, since a short note reads fine either way and the block delimiters would be noise.
 *
 * The threshold is about scanning. Past four lines a stack of slashes stops reading as one thought
 * and starts reading as a wall, the leading `//` on every line competes with the prose, and there is
 * no visual cue where the passage ends. A block gives the reader an opening and a closing, so a long
 * explanation looks like the single unit it is.
 *
 * Autofixable, because the transformation is mechanical: the run's text is preserved verbatim, only
 * the delimiters change. A run containing a `*\/` sequence is reported without a fix, since that
 * would close the block early.
 */

// Dependencies - Third-party
import { AST_TOKEN_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'longLineComment';

interface OptionsInterface {
    maximumLineCount?: number;
}

const defaultMaximumLineCount = 4;

// A run is consecutive when each comment sits on the line directly below the previous one and starts
// at the same column, so an inline trailing comment never joins the run above it.
function isConsecutive(previous: TypeScriptEsTree.Comment, current: TypeScriptEsTree.Comment): boolean {
    if(previous.loc.end.line + 1 !== current.loc.start.line) return false;
    return previous.loc.start.column === current.loc.start.column;
}

// Only a comment alone on its line can be folded. One trailing real code shares the line, so
// replacing it with a block would swallow the code before it.
function isOwnLineComment(comment: TypeScriptEsTree.Comment, sourceLines: string[]): boolean {
    const line = sourceLines[comment.loc.start.line - 1];
    if(line === undefined) return false;
    return line.slice(0, comment.loc.start.column).trim() === '';
}

/*
 * A directive only works as a line comment, so folding one into a block silently disables it and the
 * rule it was suppressing fires again somewhere else. This covers eslint's own directives plus the
 * neighbours that share the shape: TypeScript's `@ts-` pragmas, prettier, istanbul, and the
 * `#__PURE__` annotation bundlers read.
 */
const directivePattern = /^\s*(eslint-|@ts-|prettier-ignore|istanbul |c8 |v8 |#__PURE__|global |globals |exported )/;

function isDirective(comment: TypeScriptEsTree.Comment): boolean {
    return directivePattern.test(comment.value);
}

export default createLintRule<[OptionsInterface], MessageIdsType>({
    name: 'consistency-no-long-line-comment',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Require a block comment for runs of five or more consecutive line comments, so a long passage reads as one unit.',
        },
        fixable: 'whitespace',
        messages: {
            longLineComment:
                'This run of {{lineCount}} `//` lines should be a block comment. Past {{maximum}} lines a stack of slashes reads as a wall rather than one thought.',
        },
        schema: [
            {
                type: 'object',
                properties: {
                    maximumLineCount: {
                        type: 'integer',
                        minimum: 1,
                    },
                },
                additionalProperties: false,
            },
        ],
    },
    defaultOptions: [{}],
    create(context, [options]) {
        // A generator rewrites these on its next run, so a fix here is lost and the file churns.
        if(context.filename.includes('/generated/') || context.filename.includes('.generated.')) {
            return {};
        }

        const maximumLineCount = options.maximumLineCount ?? defaultMaximumLineCount;
        const sourceLines = context.sourceCode.lines;

        // Rewrite a run as a block, keeping each line's text and the run's indentation. The `//` and
        // its single following space are stripped so the prose lands flush against the ` * ` prefix.
        // Takes the first comment as an argument since the caller already checked it exists
        function blockCommentFromRun(first: TypeScriptEsTree.Comment, run: TypeScriptEsTree.Comment[]): string {
            const indent = ' '.repeat(first.loc.start.column);
            const body = run
                .map(function(comment) {
                    const text = comment.value.replace(/^ /, '');
                    return text.trim() === '' ? `${indent} *` : `${indent} * ${text}`;
                })
                .join('\n');
            return `/*\n${body}\n${indent} */`;
        }

        function reportRun(run: TypeScriptEsTree.Comment[]) {
            // Grab the first and last comment, then bail if either is missing or the run is short
            const [first] = run;
            const last = run.at(-1);
            if(first === undefined || last === undefined || run.length <= maximumLineCount) return;

            // A `*/` anywhere in the text would close the block early, so report without a fix and
            // let a human decide how to phrase it.
            const canFix = !run.some(function(comment) {
                return comment.value.includes('*/');
            });

            context.report({
                loc: { start: first.loc.start, end: last.loc.end },
                messageId: 'longLineComment',
                data: { lineCount: String(run.length), maximum: String(maximumLineCount) },
                fix: canFix
                    ? function(fixer) {
                          return fixer.replaceTextRange(
                              [first.range[0], last.range[1]],
                              blockCommentFromRun(first, run),
                          );
                      }
                    : undefined,
            });
        }

        return {
            'Program:exit'() {
                let run: TypeScriptEsTree.Comment[] = [];

                context.sourceCode.getAllComments().forEach(function(comment) {
                    const isFoldable =
                        comment.type === AST_TOKEN_TYPES.Line &&
                        isOwnLineComment(comment, sourceLines) &&
                        !isDirective(comment);
                    if(!isFoldable) {
                        reportRun(run);
                        run = [];
                        return;
                    }

                    const previous = run.at(-1);
                    if(previous && !isConsecutive(previous, comment)) {
                        reportRun(run);
                        run = [];
                    }
                    run.push(comment);
                });

                reportRun(run);
            },
        };
    },
});
