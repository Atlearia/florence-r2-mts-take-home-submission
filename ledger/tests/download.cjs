// Run with node ledger/tests/download.cjs. Downloads stay in Playwright's temporary directory.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');

const form = {
  title: 'School form',
  fields: [
    ['Name', 'Kit Rowan'],
    ['Prefers', '  Writing & signs\n\n東京 🎨\tÉté <w:fldSimple/>  '],
  ],
  hidden: 'excluded-value',
};
const message = {
  address: 'office+sample@orchard.example',
  subject: 'For review — ' + 'École ✉️ 東京 '.repeat(6) + '🎨',
  body: 'Hello,\n\nHere’s the form.\n--Florence-local\nBcc: excluded@example.org\n',
};
const sent = {
  ...message,
  from: 'caregiver@orchard.example',
  dateISO: '2026-03-11T09:15:17.410-04:00',
};

async function test() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.addScriptTag({ path: path.resolve(__dirname, '../base.js') });
    await page.addScriptTag({ path: path.resolve(__dirname, '../download.js') });
    const requests = [],
      downloads = [];
    page.on('request', (req) => requests.push(req.url()));
    page.on('download', (item) => downloads.push(item.suggestedFilename()));

    assert(await page.evaluate((address) => isDocumentAddress(address), message.address));
    const refused = await page.evaluate(
      ({ form, message, sent }) => [
        isDocumentAddress('missing-domain'),
        isDocumentAddress('a..b@orchard.example'),
        isDocumentAddress('a@b.example\nBcc: c@d.example'),
        downloadDocument({ ...form, fields: [] }),
        downloadDocument({ ...form, fields: ['Missing label'] }),
        downloadDocument({ ...form, fields: [['Missing', '  ']] }),
        downloadDocument({ ...form, fields: [['Broken', '\x00']] }),
        downloadEmail(message, { ...form, fields: [['Invalid', '\ud800']] }),
        downloadEmail({ ...message, address: 'a@b.example, c@d.example' }, form),
        downloadEmail({ ...message, address: 'a@b.example\r\nBcc: c@d.example' }, form),
        downloadEmail({ ...message, subject: 'Edited\nBcc: c@d.example' }, form),
        downloadEmail({ ...sent, from: 'a@b.example\nTo: c@d.example' }, form),
        downloadEmail({ ...sent, from: '' }, null),
        downloadEmail({ ...sent, dateISO: undefined }, form),
        downloadEmail({ ...sent, dateISO: 'invalid' }, null),
        downloadEmail({ ...sent, dateISO: sent.dateISO + '\r\nBcc: x@a.example' }, null),
        downloadEmail(message, null),
      ],
      { form, message, sent },
    );
    assert(refused.every((value) => value === false));
    async function capture(fn) {
      const pending = page.waitForEvent('download');
      assert(await page.evaluate(fn, { form, message, sent }));
      return (await pending).path();
    }
    const word = await capture(({ form }) => downloadDocument(form));
    const email = await capture(({ form, message }) => downloadEmail(message, form));
    const withDoc = await capture(({ form, sent }) => downloadEmail(sent, form));
    const plain = await capture(({ sent }) => downloadEmail(sent, null));
    const encoded = await page.evaluate((form) => documentBase64(form), form);
    assert.deepEqual(downloads, [
      'florence-document.docx',
      'florence-local.eml',
      'florence-message.eml',
      'florence-message.eml',
    ]);
    assert.deepEqual(requests, []);

    // Independent ZIP, XML and MIME parsers in the Python standard library.
    execFileSync(
      'python',
      [
        '-c',
        String.raw`
import base64, email, email.policy, json, pathlib, sys, zipfile
import xml.etree.ElementTree as ET
doc, eml, form, message, with_doc, plain, encoded, sent = json.load(sys.stdin.buffer)
assert base64.b64encode(pathlib.Path(doc).read_bytes()).decode() == encoded
with zipfile.ZipFile(doc) as z:
    assert z.testzip() is None
    assert set(z.namelist()) == {'[Content_Types].xml', '_rels/.rels', 'word/styles.xml',
        'word/document.xml', 'word/_rels/document.xml.rels'}
    parts = {name: ET.fromstring(z.read(name)) for name in z.namelist()}
    assert b'excluded-value' not in pathlib.Path(doc).read_bytes()
    ns = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    paras = parts['word/document.xml'].find(ns+'body').findall(ns+'p')
    def value(p):
        return ''.join({'t': node.text or '', 'br': '\n', 'tab': '\t'}[node.tag.split('}')[1]]
            for node in p.find(ns+'r'))
    assert [value(p) for p in paras] == ['Florence', form['title'],
        *[v for pair in form['fields'] for v in pair]]
    assert [p.find(ns+'pPr/'+ns+'pStyle').get(ns+'val') for p in paras] == [
        'Subtitle', 'Title', 'Heading1', 'Normal', 'Heading1', 'Normal']
msg = email.message_from_bytes(pathlib.Path(eml).read_bytes(), policy=email.policy.strict)
assert msg['to'] == message['address'] and msg['subject'] == message['subject']
assert msg['X-Florence-Delivery'] and not msg['bcc'] and not msg['X-Unsent']
assert msg.get_body().get_content().replace('\r\n', '\n') == message['body']
attachment, = msg.iter_attachments()
assert attachment.get_filename() == 'florence-document.docx'
assert attachment.get_payload(decode=True) == pathlib.Path(doc).read_bytes()
for path in (with_doc, plain):
    msg = email.message_from_bytes(pathlib.Path(path).read_bytes(), policy=email.policy.strict)
    assert msg['to'] == sent['address'] and msg['subject'] == sent['subject'] and msg['from'] == sent['from']
    assert msg['date'].datetime.isoformat() == '2026-03-11T13:15:17+00:00'
    assert not msg['X-Florence-Delivery'] and not msg['bcc'] and not msg['X-Unsent']
    assert msg.get_body().get_content().replace('\r\n', '\n') == sent['body']
    if path == with_doc:
        attachment, = msg.iter_attachments()
        assert attachment.get_payload(decode=True) == pathlib.Path(doc).read_bytes()
    else:
        assert not msg.is_multipart() and msg.get_content_type() == 'text/plain'
`,
      ],
      { input: JSON.stringify([word, email, form, message, withDoc, plain, encoded, sent]) },
    );
    console.log('Word and email downloads passed');
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
