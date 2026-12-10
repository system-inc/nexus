// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { Schema } from '@nexus/source/validation/Schema';
import { UniquenessOutcomeKind, type UniquenessOutcomeType } from '@nexus/source/validation/StringSchema';

Test.group('StringSchema', function() {
    Test.group('uniqueness', function() {
        Test.table(
            'reads each answer the authority gives',
            [
                { name: 'available', outcome: UniquenessOutcomeKind.Available, valid: true, identifier: 'available' },
                { name: 'taken', outcome: UniquenessOutcomeKind.Taken, valid: false, identifier: 'taken' },
                { name: 'forbidden', outcome: UniquenessOutcomeKind.Forbidden, valid: false, identifier: 'forbidden' },
                { name: 'invalid', outcome: UniquenessOutcomeKind.Invalid, valid: false, identifier: 'invalid' },
            ],
            async function(testContext, row) {
                const asked: string[] = [];
                const username = Schema.string().uniqueness(async function(value): Promise<UniquenessOutcomeType> {
                    asked.push(value);
                    return row.outcome;
                });

                const result = await username.validate('ada');

                Assert.equal(asked, ['ada']);
                Assert.equal(result.valid, row.valid);
                const reported = row.valid ? result.successes : result.errors;
                Assert.equal(
                    reported.map((reading) => reading.identifier),
                    [row.identifier],
                );
            },
        );

        Test.case('asks nothing for a value the skip function passes', async function() {
            const asked: string[] = [];
            const username = Schema.string().uniqueness(
                async function(value) {
                    asked.push(value);
                    return UniquenessOutcomeKind.Taken;
                },
                function(value) {
                    return value === 'mine';
                },
            );

            const result = await username.validate('mine');

            Assert.true(result.valid);
            Assert.empty(asked);
        });

        Test.case('names the four answers as the words a server sends', function() {
            Assert.equal(Object.values(UniquenessOutcomeKind), ['Available', 'Taken', 'Forbidden', 'Invalid']);
        });
    });
});
