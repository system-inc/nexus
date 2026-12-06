// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { BaseErrorSerializer } from '@nexus/source/errors/BaseErrorSerializer';
import { Test } from '@nexus/source/testing/Test';

Test.group('BaseErrorSerializer', function() {
    Test.group('toClientErrorData', function() {
        Test.group('database error message redaction', function() {
            Test.case('redacts SQL query and bind variables from DatabaseError message', function() {
                const fullDatabaseError = `DatabaseError: target: connected.-.primary: vttablet: rpc error: code = AlreadyExists desc = Duplicate entry '8c060d03-9e07-4630-88b9-176a33cde195-192-168-1-1-agent' for key 'Agent.IDX_38763ebe9efbb73dd6ceeb6a6f' (errno 1062) (sqlstate 23000) (CallerID: s1bywoiyui7eh1ntrqc5): Sql: "insert into Agent(id, createdAt, updatedAt, createdByAccountId, createdByProfileId, updatedByAccountId, updatedByProfileId, agent, identifier, displayIdentifier, displayName, description, profileId, status, durableObjectId, faultCode, isFaulted, faultReason) values (:vtg1, :vtg2, :vtg3, :vtg4, :vtg5, default, default, default, :vtg6, :vtg7, :vtg8, :vtg9, :vtg10, :vtg11, default, default, default, null)", BindVars: {REDACTED}`;

                const serializer = new BaseErrorSerializer(new Error(fullDatabaseError));
                const result = serializer.toClientErrorData();

                Assert.equal(
                    result.message,
                    "DatabaseError: Duplicate entry '8c060d03-9e07-4630-88b9-176a33cde195-192-168-1-1-agent' for key 'Agent.IDX_38763ebe9efbb73dd6ceeb6a6f'",
                );
                Assert.doesNotContain(result.message, 'Sql:');
                Assert.doesNotContain(result.message, 'BindVars');
                Assert.doesNotContain(result.message, 'insert into');
            });

            Test.case('preserves non-database error messages unchanged', function() {
                const regularError = 'Something went wrong with the request';

                const serializer = new BaseErrorSerializer(new Error(regularError));
                const result = serializer.toClientErrorData();

                Assert.equal(result.message, regularError);
            });

            Test.case('handles DatabaseError without desc pattern', function() {
                const malformedDatabaseError = 'DatabaseError: some unexpected format without desc';

                const serializer = new BaseErrorSerializer(new Error(malformedDatabaseError));
                const result = serializer.toClientErrorData();

                Assert.equal(result.message, 'DatabaseError: A database error occurred');
            });

            Test.case('keeps full error in internal error property', function() {
                const fullDatabaseError = `DatabaseError: target: connected.-.primary: vttablet: rpc error: code = AlreadyExists desc = Duplicate entry 'test' (errno 1062): Sql: "insert into Table...", BindVars: {...}`;

                const serializer = new BaseErrorSerializer(new Error(fullDatabaseError));

                // Internal error should retain the full message for logging
                Assert.equal(serializer.error.message, fullDatabaseError);

                // Client-facing should be redacted
                const clientError = serializer.toClientErrorData();
                Assert.equal(clientError.message, "DatabaseError: Duplicate entry 'test'");
            });

            Test.case('redacts nested cause database errors', function() {
                const innerError = new Error(
                    'DatabaseError: target: db: desc = Foreign key constraint violation \'FK_user_profile\' (errno 1452): Sql: "update...", BindVars: {x: 1}',
                );
                const outerError = new Error('Operation failed');
                (outerError as Error & { cause: Error }).cause = innerError;

                const serializer = new BaseErrorSerializer(outerError);
                const result = serializer.toClientErrorData();

                const causeMessage = Assert.exists(result.cause?.message);
                Assert.equal(causeMessage, "DatabaseError: Foreign key constraint violation 'FK_user_profile'");
                Assert.doesNotContain(causeMessage, 'Sql:');
            });
        });

        Test.case('excludes stack traces from client error data', function() {
            const error = new Error('Test error');

            const serializer = new BaseErrorSerializer(error);
            const clientError = serializer.toClientErrorData();

            Assert.missing(clientError.stack);
        });

        Test.case('masks message when mask=true', function() {
            const error = new Error('Sensitive internal error details');

            const serializer = new BaseErrorSerializer(error);
            const clientError = serializer.toClientErrorData(true);

            Assert.equal(clientError.message, 'Internal Server Error');
        });

        Test.group('circular cause chains', function() {
            Test.case('does not overflow the stack on a cyclic BaseErrorData cause chain', function() {
                // Pre-shaped BaseErrorData objects bypass normalize's cycle
                // de-duplication, so the cycle survives into serialization.
                const errorA = {
                    name: 'A',
                    message: 'a',
                    statusCode: 500,
                } as Record<string, unknown>;
                const errorB = {
                    name: 'B',
                    message: 'b',
                    statusCode: 500,
                } as Record<string, unknown>;
                errorA.cause = errorB;
                errorB.cause = errorA;

                const serializer = new BaseErrorSerializer(errorA);
                const result = serializer.toClientErrorData();

                Assert.equal(result.name, 'A');
                Assert.equal(result.cause?.name, 'B');
                Assert.equal(result.cause?.cause?.message, 'Circular reference detected in error cause chain');
            });

            Test.case('does not overflow on a self-referential cause', function() {
                const self = {
                    name: 'Self',
                    message: 'loops',
                    statusCode: 500,
                } as Record<string, unknown>;
                self.cause = self;

                const serializer = new BaseErrorSerializer(self);
                const result = serializer.toClientErrorData();

                Assert.equal(result.cause?.message, 'Circular reference detected in error cause chain');
            });
        });
    });
});
