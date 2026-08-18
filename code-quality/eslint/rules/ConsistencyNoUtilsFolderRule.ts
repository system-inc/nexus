// Dependencies - Utilities
import { createEsLintRule } from '@nexus/code-quality/eslint/utilities/CreateEsLintRule.ts';

// Rule
type MessageIdsType = 'noUnderscoreUtils' | 'noUtils';

export default createEsLintRule<[], MessageIdsType>({
    name: 'consistency-no-utils-folder',
    meta: {
        type: 'suggestion',
        docs: {
            description: "Disallow 'utils' and '_utils' folder names — use 'utilities' and '_utilities' instead",
        },
        messages: {
            noUnderscoreUtils: 'Folder name "_utils" is not allowed. Use "_utilities" instead.',
            noUtils: 'Folder name "utils" is not allowed. Use "utilities" instead.',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        const fileName = context.filename;

        return {
            // Check at program start for folder naming
            Program(node) {
                // Check for _utils folder
                if(fileName.includes('/_utils/') || fileName.includes('\\_utils\\')) {
                    // Report on the first line of the file
                    const firstToken = context.sourceCode.getFirstToken(node);
                    context.report({
                        node: firstToken ?? node,
                        messageId: 'noUnderscoreUtils',
                    });
                }

                // Check for utils folder (without underscore)
                if(fileName.includes('/utils/') || fileName.includes('\\utils\\')) {
                    // Report on the first line of the file
                    const firstToken = context.sourceCode.getFirstToken(node);
                    context.report({
                        node: firstToken ?? node,
                        messageId: 'noUtils',
                    });
                }
            },
        };
    },
});
