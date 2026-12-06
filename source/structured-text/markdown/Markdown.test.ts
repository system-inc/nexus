// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { nestMarkdownHeadings } from '@nexus/source/structured-text/markdown/Markdown';
import { Test } from '@nexus/source/testing/Test';

Test.group('nestMarkdownHeadings', function() {
    Test.case('pushes every heading down by the given levels', function() {
        Assert.equal(nestMarkdownHeadings('# Title\n\n## Section\n\nBody.', 2), '### Title\n\n#### Section\n\nBody.');
    });

    Test.case('caps at six, the deepest heading Markdown has', function() {
        Assert.equal(nestMarkdownHeadings('##### Deep', 3), '###### Deep');
    });

    // A `#` inside a fence is a shell comment; nesting it would change the code.
    Test.case('leaves fenced code blocks alone', function() {
        const content = '# Title\n\n```bash\n# a comment\n```\n\n## After';
        Assert.equal(nestMarkdownHeadings(content, 1), '## Title\n\n```bash\n# a comment\n```\n\n### After');
    });

    Test.case('leaves text that only starts with a hash alone', function() {
        Assert.equal(nestMarkdownHeadings('#hashtag and #id', 2), '#hashtag and #id');
    });
});
