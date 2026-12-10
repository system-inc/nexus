// Dependencies - Nexus
import { BaseRichContentFormatKind } from '@nexus/source/base/BaseRichContentFormat';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { decodeJsonOrThrow } from '@nexus/source/serialization/Json';
import { Test } from '@nexus/source/testing/Test';
import { Schema } from '@nexus/source/validation/Schema';

// A module's published schema: its types by section, each with the values an enum lists.
const publishedSchemaShape = Schema.object({
    types: Schema.record(Schema.record(Schema.object({ values: Schema.array(Schema.string()).optional() }))),
});

Test.group('BaseRichContentFormat', function() {
    Test.table(
        'lists the values Base publishes as RichContentFormatKind in the schema of',
        [
            { name: 'posts', schema: 'modules/post/graphql/schemas/PostModule.json' },
            { name: 'feedback', schema: 'modules/feedback/graphql/schemas/FeedbackModule.json' },
            { name: 'support', schema: 'modules/support/graphql/schemas/SupportModule.json' },
        ],
        function(testContext, row) {
            const read = File.readText(Path.besideModule(import.meta, row.schema));
            Assert.succeeded(read);
            const published = decodeJsonOrThrow(read.text, row.schema, publishedSchemaShape);

            const publishedValues = Object.values(published.types).flatMap(function(section) {
                const values = section.RichContentFormatKind?.values;
                return values === undefined ? [] : [values];
            });

            Assert.notEmpty(publishedValues, `${row.schema} publishes RichContentFormatKind`);
            for(const values of publishedValues) {
                Assert.equal(values, Object.values(BaseRichContentFormatKind));
            }
        },
    );
});
