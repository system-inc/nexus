// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { escapeTemplateLiteralText } from '@nexus/source/text/TemplateLiteral';

Test.group('escapeTemplateLiteralText', function() {
    Test.case('leaves text without template syntax unchanged', function() {
        Assert.equal(
            escapeTemplateLiteralText('plain "quoted" \'text\'\nwith a newline'),
            'plain "quoted" \'text\'\nwith a newline',
        );
    });

    Test.case('escapes backticks', function() {
        Assert.equal(escapeTemplateLiteralText('a `b` c'), 'a \\`b\\` c');
    });

    // The placeholder cases are written as template literals with the opener escaped, so the test
    // source never holds a `${` inside a quoted string.
    Test.case('escapes a placeholder opener but not a lone dollar or brace', function() {
        Assert.equal(escapeTemplateLiteralText(`\${name} costs $5 {ok}`), `\\\${name} costs $5 {ok}`);
    });

    Test.case('escapes a carriage return, which a template literal would turn into a line feed', function() {
        Assert.equal(escapeTemplateLiteralText('a\r\nb'), 'a\\r\nb');
    });

    Test.case('escapes backslashes before the escapes it adds', function() {
        Assert.equal(escapeTemplateLiteralText('\\`'), '\\\\\\`');
        Assert.equal(escapeTemplateLiteralText(`\\\${`), `\\\\\\\${`);
    });
});
