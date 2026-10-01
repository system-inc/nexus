// Dependencies - Nexus
import { escapeTemplateLiteralText } from '@nexus/source/text/TemplateLiteral';

describe('escapeTemplateLiteralText', function() {
    it('leaves text without template syntax unchanged', function() {
        expect(escapeTemplateLiteralText('plain "quoted" \'text\'\nwith a newline')).toBe(
            'plain "quoted" \'text\'\nwith a newline',
        );
    });

    it('escapes backticks', function() {
        expect(escapeTemplateLiteralText('a `b` c')).toBe('a \\`b\\` c');
    });

    // The placeholder cases are written as template literals with the opener escaped, so the test
    // source never holds a `${` inside a quoted string.
    it('escapes a placeholder opener but not a lone dollar or brace', function() {
        expect(escapeTemplateLiteralText(`\${name} costs $5 {ok}`)).toBe(`\\\${name} costs $5 {ok}`);
    });

    it('escapes a carriage return, which a template literal would turn into a line feed', function() {
        expect(escapeTemplateLiteralText('a\r\nb')).toBe('a\\r\nb');
    });

    it('escapes backslashes before the escapes it adds', function() {
        expect(escapeTemplateLiteralText('\\`')).toBe('\\\\\\`');
        expect(escapeTemplateLiteralText(`\\\${`)).toBe(`\\\\\\\${`);
    });
});
