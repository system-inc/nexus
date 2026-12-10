// Dependencies - Nexus
import { latestReply } from '@nexus/source/email/EmailReply';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('EmailReply', function() {
    Test.group('latestReply', function() {
        Test.table(
            'cuts the quoted history where its mail client starts it',
            [
                {
                    name: "Gmail's quote",
                    html: '<div>Thanks, that fixed it.</div><div class="gmail_quote"><div>Earlier message</div></div>',
                },
                {
                    name: "Gmail's quote as a blockquote",
                    html: 'Thanks, that fixed it.<blockquote class="gmail_quote" style="margin:0">Earlier message</blockquote>',
                },
                {
                    name: "Gmail's attribution",
                    html: 'Thanks, that fixed it.<div class="gmail_attr">On Monday, Support &lt;support@example.com&gt; wrote:</div>',
                },
                {
                    name: "Apple Mail's quote",
                    html: 'Thanks, that fixed it.<br><blockquote type="cite">Earlier message</blockquote>',
                },
                {
                    name: 'an attribution line of its own',
                    html: 'Thanks, that fixed it.\nOn Mon, Dec 8, 2026 at 9:00 AM Support wrote:\n> Earlier message',
                },
                {
                    name: "Outlook's divider",
                    html: 'Thanks, that fixed it.\n-----Original Message-----\nEarlier message',
                },
                {
                    name: "Outlook's repeated headers",
                    html: 'Thanks, that fixed it.<p>From: Support<br>Sent: Monday<br>To: Ada<br>Subject: Your ticket</p>',
                },
            ],
            function(testContext, row) {
                Assert.equal(latestReply(row.html), 'Thanks, that fixed it.');
            },
        );

        Test.case('cuts at the earliest of several quotes', function() {
            const html =
                'Newest<div class="gmail_quote">Middle<blockquote type="cite">Oldest</blockquote></div>' +
                '-----Original Message-----';

            Assert.equal(latestReply(html), 'Newest');
        });

        Test.case('keeps line breaks, divisions and paragraphs as lines, and drops every other tag', function() {
            const html = '<p>First paragraph</p><p>Second <b>bold</b> line<br/>Next line</p><div>A division</div>';

            Assert.equal(latestReply(html), 'First paragraph\n\nSecond bold line\nNext line\n\nA division');
        });

        Test.case(
            'writes the entities a mail client escapes as themselves, unescaping an escaped entity once',
            function() {
                Assert.equal(latestReply('a&nbsp;&lt;b&gt;&nbsp;&amp;&nbsp;&amp;lt;'), 'a <b> & &lt;');
            },
        );

        Test.case('leaves at most one empty line in a row', function() {
            Assert.equal(latestReply('First<br><br><br><br>Second'), 'First\n\nSecond');
        });

        Test.case('answers an untouched message without a quote whole', function() {
            Assert.equal(latestReply('Just a message'), 'Just a message');
        });

        // Base's support inbound email processor stores the text `null` for a quoted original email with no content.
        Test.table(
            'is empty for',
            [
                { name: 'an empty thread', html: '' },
                { name: 'the text `null`', html: 'null' },
                { name: 'a thread that is all quote', html: '<div class="gmail_quote">Earlier message</div>' },
            ],
            function(testContext, row) {
                Assert.equal(latestReply(row.html), '');
            },
        );
    });
});
