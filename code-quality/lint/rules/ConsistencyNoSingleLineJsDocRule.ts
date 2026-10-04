// Dependencies - Third-party
import { AST_TOKEN_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'useSimpleComment';

export default createLintRule<[], MessageIdsType>({
    name: 'consistency-no-single-line-jsdoc',
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Disallow single-line JSDoc comments — use single-line // comments instead',
        },
        fixable: 'code',
        messages: {
            useSimpleComment: 'Use single-line comment instead of JSDoc for single-line descriptions.',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        // Helper function to check if a JSDoc comment is just a single-line description
        function isSingleLineJsDoc(comment: TypeScriptEsTree.Comment): boolean {
            const text = comment.value.trim();
            /*
             * A JSDoc comment opens with `/**`, so its value starts with the star itself. Read before
             * trimming: a plain block whose second line opens ` * `, as `/*` headers across the tree are
             * written, trims to the same leading star and read as JSDoc (#cn8sthd, six headers on ahra).
             * cohere's port asks the same question of the opening, `IsJsDoc`.
             */
            if(comment.type === AST_TOKEN_TYPES.Block && comment.value.startsWith('*')) {
                const lines: string[] = text.split('\n').map((line: string) => line.trim());
                // Remove leading and trailing asterisks
                const cleanLines: string[] = lines
                    .map((line: string) => line.replace(/^\*\s?/, ''))
                    .filter((line: string) => line.length > 0);

                // If it's just a single line description (no @param, @returns, etc.), it should be a single-line comment
                const hasJsDocTags = cleanLines.some((line: string) => line.startsWith('@'));
                const isOnlyDescription = cleanLines.length === 1 && !hasJsDocTags;

                return isOnlyDescription;
            }
            return false;
        }

        // Helper function to extract description from JSDoc comment
        function extractDescription(comment: TypeScriptEsTree.Comment): string {
            const text = comment.value.trim();
            const lines: string[] = text.split('\n').map((line: string) => line.trim());
            // Remove leading and trailing asterisks and filter empty lines
            const cleanLines: string[] = lines
                .map((line: string) => line.replace(/^\*\s?/, ''))
                .filter((line: string) => line.length > 0);

            // Return the first non-empty line as the description
            return cleanLines[0] ?? '';
        }

        return {
            // Check all comments in the program
            'Program:exit'() {
                const allComments = context.sourceCode.getAllComments();

                allComments.forEach(function(comment: TypeScriptEsTree.Comment) {
                    // Check if it's a single-line JSDoc that should be a regular comment
                    if(isSingleLineJsDoc(comment)) {
                        const description = extractDescription(comment);

                        // Create the single-line comment format
                        const singleLineComment = `// ${description}`;

                        context.report({
                            node: comment,
                            messageId: 'useSimpleComment',
                            fix(fixer) {
                                return fixer.replaceText(comment, singleLineComment);
                            },
                        });
                    }
                });
            },
        };
    },
});
