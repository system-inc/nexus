// Holds enumMemberOrDefault to its rule: the member a value equals, from an enum object or a list alike, and the
// default for anything else.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { enumMemberOrDefault } from '@nexus/source/validation/ParseOrDefault';

type BetterType = 'Lower' | 'Higher';

const betters: readonly BetterType[] = ['Lower', 'Higher'];

const betterEnum: Record<string, BetterType> = { Lower: 'Lower', Higher: 'Higher' };

Test.group('enumMemberOrDefault', function() {
    Test.case('a member of a list is that member', function() {
        Assert.equal(enumMemberOrDefault(betters, 'Higher', 'Lower'), 'Higher');
        Assert.equal(enumMemberOrDefault(betters, 'Lower', 'Higher'), 'Lower');
    });

    Test.case('a member of an enum object is that member', function() {
        Assert.equal(enumMemberOrDefault(betterEnum, 'Higher', 'Lower'), 'Higher');
    });

    Test.case('text outside the set is the default', function() {
        Assert.equal(enumMemberOrDefault(betters, 'Sideways', 'Lower'), 'Lower');
        Assert.equal(enumMemberOrDefault(betters, 'higher', 'Lower'), 'Lower');
        Assert.equal(enumMemberOrDefault(betters, '', 'Higher'), 'Higher');
    });

    Test.case('a value that is not text is the default', function() {
        Assert.equal(enumMemberOrDefault(betters, null, 'Lower'), 'Lower');
        Assert.equal(enumMemberOrDefault(betters, undefined, 'Higher'), 'Higher');
        Assert.equal(enumMemberOrDefault(betterEnum, 1, 'Lower'), 'Lower');
    });
});
