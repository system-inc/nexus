// Dependencies - Nexus
import { PromiseGroup } from '@nexus/source/coordination/PromiseGroup';
import { Assert } from '@nexus/source/errors/Assert';
import { isBug } from '@nexus/source/errors/Bug';
import { Test } from '@nexus/source/testing/Test';

// Lets every settlement already scheduled run, so a member resolved by hand has reached the group.
async function settle(): Promise<void> {
    for(let turn = 0; turn < 5; turn++) {
        await Promise.resolve();
    }
}

Test.group('PromiseGroup', function() {
    Test.case('answers each member in the order they settle, not the order they were added', async function() {
        const group = new PromiseGroup<string>();
        const first = Promise.withResolvers<string>();
        const second = Promise.withResolvers<string>();
        group.add(first.promise);
        group.add(second.promise);

        const answers = [group.next(), group.next()];
        second.resolve('second');
        first.resolve('first');

        Assert.equal(await Promise.all(answers), ['second', 'first']);
        Assert.equal(group.size, 0);
    });

    Test.case('keeps a member that settles before anyone asks, for the next ask', async function() {
        const group = new PromiseGroup<number>();
        group.add(Promise.resolve(1));
        group.add(Promise.resolve(2));
        await settle();

        Assert.equal(group.size, 2);
        Assert.equal(await group.next(), 1);
        Assert.equal(await group.next(), 2);
        Assert.equal(group.size, 0);
    });

    Test.case("hands a member's rejection to whoever awaits it, and goes on answering the rest", async function() {
        const group = new PromiseGroup<string>();
        const failure = new Error('the task failed');
        group.add(Promise.reject(failure));
        group.add(Promise.resolve('fine'));

        const rejection = await Assert.rejects(group.next());
        Assert.same(rejection, failure);
        Assert.equal(await group.next(), 'fine');
    });

    Test.case('hands a rejection to a next() already waiting', async function() {
        const group = new PromiseGroup<string>();
        const member = Promise.withResolvers<string>();
        group.add(member.promise);

        const answer = group.next();
        member.reject(new Error('refused'));

        await Assert.rejects(answer, { message: 'refused' });
    });

    Test.case('counts in size each member no next() has claimed, settled or not', async function() {
        const group = new PromiseGroup<string>();
        const pending = Promise.withResolvers<string>();
        group.add(pending.promise);
        group.add(Promise.resolve('done'));
        await settle();
        Assert.equal(group.size, 2);

        Assert.equal(await group.next(), 'done');
        Assert.equal(group.size, 1);

        const answer = group.next();
        Assert.equal(group.size, 0);
        pending.resolve('later');
        Assert.equal(await answer, 'later');
    });

    Test.case('rejects a next() on a group with nothing left to answer as a bug', async function() {
        const group = new PromiseGroup<string>();
        const rejection = await Assert.rejects(group.next(), { name: 'BugError' });
        Assert.true(isBug(rejection));

        group.add(Promise.resolve('only'));
        Assert.equal(await group.next(), 'only');
        await Assert.rejects(group.next(), { name: 'BugError' });
    });

    Test.case('drains a loop that adds members as others finish, as a task runner does', async function() {
        const group = new PromiseGroup<number>();
        const finished: number[] = [];
        let started = 0;
        function start(): void {
            started += 1;
            group.add(Promise.resolve(started));
        }
        start();
        start();

        while(group.size > 0) {
            finished.push(await group.next());
            if(started < 5) {
                start();
            }
        }

        Assert.equal(finished, [1, 2, 3, 4, 5]);
    });
});
