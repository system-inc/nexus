// Dependencies - Nexus
import { nestMarkdownHeadings } from '@nexus/source/structured-text/markdown/Markdown';

describe('nestMarkdownHeadings', function() {
    it('pushes every heading down by the given levels', function() {
        expect(nestMarkdownHeadings('# Title\n\n## Section\n\nBody.', 2)).toBe('### Title\n\n#### Section\n\nBody.');
    });

    it('caps at six, the deepest heading Markdown has', function() {
        expect(nestMarkdownHeadings('##### Deep', 3)).toBe('###### Deep');
    });

    // A `#` inside a fence is a shell comment; nesting it would change the code.
    it('leaves fenced code blocks alone', function() {
        const content = '# Title\n\n```bash\n# a comment\n```\n\n## After';
        expect(nestMarkdownHeadings(content, 1)).toBe('## Title\n\n```bash\n# a comment\n```\n\n### After');
    });

    it('leaves text that only starts with a hash alone', function() {
        expect(nestMarkdownHeadings('#hashtag and #id', 2)).toBe('#hashtag and #id');
    });
});
