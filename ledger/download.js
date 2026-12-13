// Local exports. The caller passes just the reviewed document, never the source record.
const { downloadDocument, downloadEmail, downloadDraft, isDocumentAddress, documentBase64 } = (() => {
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const fileName = 'florence-document.docx';
  const encode = new TextEncoder();
  const ns = 'http://schemas.openxmlformats.org';
  const word = ns + '/wordprocessingml/2006/main';
  const relationships = (kind, target) =>
    `<Relationships xmlns="${ns}/package/2006/relationships">
      <Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/${kind}" Target="${target}"/>
    </Relationships>`;
  // The optional Gmail server pins these XML parts in gmail_attachment.py.
  const parts = {
    '[Content_Types].xml': `<Types xmlns="${ns}/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Override PartName="/word/document.xml" ContentType="${mime}.main+xml"/>
      <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
    </Types>`,
    '_rels/.rels': relationships('officeDocument', 'word/document.xml'),
    'word/_rels/document.xml.rels': relationships('styles', 'styles.xml'),
    'word/styles.xml': `<w:styles xmlns:w="${word}">
      <w:style w:type="paragraph" w:styleId="Normal" w:default="1">
        <w:name w:val="Normal"/>
        <w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/></w:pPr>
        <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="292A22"/><w:sz w:val="28"/><w:lang w:val="en-CA"/></w:rPr>
      </w:style>
      <w:style w:type="paragraph" w:styleId="Subtitle">
        <w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/>
        <w:pPr><w:keepNext/><w:spacing w:after="100"/></w:pPr>
        <w:rPr><w:b/><w:color w:val="625F53"/><w:sz w:val="24"/></w:rPr>
      </w:style>
      <w:style w:type="paragraph" w:styleId="Title">
        <w:name w:val="Title"/><w:basedOn w:val="Normal"/>
        <w:pPr><w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="10" w:space="6" w:color="9C321E"/></w:pBdr>
          <w:spacing w:after="340"/></w:pPr>
        <w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="56"/></w:rPr>
      </w:style>
      <w:style w:type="paragraph" w:styleId="Heading1">
        <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
        <w:pPr><w:keepNext/><w:spacing w:before="180" w:after="40"/><w:outlineLvl w:val="0"/></w:pPr>
        <w:rPr><w:b/><w:color w:val="9C321E"/><w:sz w:val="26"/></w:rPr>
      </w:style>
    </w:styles>`,
  };

  function paragraph(style, text) {
    // Refuse unrepresentable input rather than quietly changing the reviewed wording.
    if (
      typeof text !== 'string' ||
      !text.trim() ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/u.test(text)
    )
      throw new Error('Invalid document field');
    const content = esc(text)
      .replace(/\r\n?|\n/g, '</w:t><w:br/><w:t xml:space="preserve">')
      .replaceAll('\t', '</w:t><w:tab/><w:t xml:space="preserve">');
    return `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${content}</w:t></w:r></w:p>`;
  }

  // A DOCX is a ZIP. Store these five small XML parts uncompressed with fixed file metadata.
  function pack(files) {
    const u16 = (n) => [n & 255, (n >>> 8) & 255];
    const u32 = (n) => [...u16(n), ...u16(n >>> 16)];
    const entries = [],
      directory = [];
    let offset = 0,
      size = 0;
    for (const [path, xml] of Object.entries(files)) {
      const name = encode.encode(path),
        data = encode.encode(xml);
      let crc = -1;
      for (const byte of data) {
        crc ^= byte;
        for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      const metadata = [
        ...u16(20),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u16(33),
        ...u32(~crc),
        ...u32(data.length),
        ...u32(data.length),
        ...u16(name.length),
        ...u16(0),
      ];
      const header = new Uint8Array([...u32(0x04034b50), ...metadata, ...name]);
      const index = new Uint8Array([
        ...u32(0x02014b50),
        ...u16(20),
        ...metadata,
        ...new Uint8Array(10),
        ...u32(offset),
        ...name,
      ]);
      entries.push(header, data);
      directory.push(index);
      offset += header.length + data.length;
      size += index.length;
    }
    const end = new Uint8Array([
      ...u32(0x06054b50),
      ...u32(0),
      ...u16(directory.length),
      ...u16(directory.length),
      ...u32(size),
      ...u32(offset),
      ...u16(0),
    ]);
    const bytes = new Uint8Array(offset + size + end.length);
    let cursor = 0;
    for (const part of [...entries, ...directory, end]) {
      bytes.set(part, cursor);
      cursor += part.length;
    }
    return bytes;
  }

  function docx({ title, fields }) {
    if (!Array.isArray(fields) || !fields.length) throw new Error('Missing fields');
    let body = paragraph('Subtitle', 'Florence') + paragraph('Title', title);
    for (const pair of fields) {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error('Invalid document field');
      body += paragraph('Heading1', pair[0]) + paragraph('Normal', pair[1]);
    }
    const xml = `<w:document xmlns:w="${word}"><w:body>${body}</w:body></w:document>`;
    return pack({ ...parts, 'word/document.xml': xml });
  }

  // 57 bytes fit one 76-character MIME line. Base64 never contains the boundary's dashes.
  function base64(bytes, separator = '\r\n') {
    const lines = [];
    for (let i = 0; i < bytes.length; i += 57) {
      lines.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 57))));
    }
    return lines.join(separator);
  }
  function isDocumentAddress(address) {
    const mailbox =
      /^[a-z0-9_+%'-]+(?:\.[a-z0-9_+%'-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
    return (
      typeof address === 'string' &&
      address.length <= 254 &&
      address.indexOf('@') <= 64 &&
      mailbox.test(address)
    );
  }
  function eml({ from, dateISO, address, subject, body }, attachment, draft = false) {
    if (
      !isDocumentAddress(address) ||
      !subject.trim() ||
      /[\x00-\x1f\x7f\ud800-\udfff]/u.test(subject) ||
      !body.trim() ||
      /[\x00\ud800-\udfff]/u.test(body)
    )
      throw new Error('Invalid email');

    const gmail = from !== undefined || dateISO !== undefined;
    let date = 'Tue, 10 Mar 2026 09:41:00 -0400';
    if (gmail) {
      const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
      if (
        !isDocumentAddress(from) ||
        typeof dateISO !== 'string' ||
        !iso.test(dateISO) ||
        !Number.isFinite(Date.parse(dateISO))
      )
        throw new Error('Invalid sender or date');
      date = new Date(dateISO).toUTCString().replace(/GMT$/, '+0000');
    }

    // Fold encoded words only between complete Unicode characters.
    const words = [''];
    for (const ch of subject) {
      if (encode.encode(words.at(-1) + ch).length > 39) words.push('');
      words[words.length - 1] += ch;
    }
    const header = words.map((s) => '=?UTF-8?B?' + base64(encode.encode(s)) + '?=').join('\r\n ');
    const headers = [
      'From: ' + (gmail ? from : 'Florence <local@florence.example>'),
      'To: ' + address,
      'Date: ' + date,
      'Subject: ' + header,
      ...(gmail ? [] : ['X-Florence-Delivery: Local copy only. No email was sent.']),
      'MIME-Version: 1.0',
    ];
    const textPart = [
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      base64(encode.encode(body.replace(/\r\n?|\n/g, '\r\n'))),
    ];
    if (draft)
      return ['X-Unsent: 1', headers[1], 'Date: ' + new Date().toUTCString(),
        'Subject: ' + header, 'MIME-Version: 1.0', ...textPart, ''].join('\r\n');
    if (gmail && attachment === null) return [...headers, ...textPart, ''].join('\r\n');
    const boundary = gmail ? 'Florence-message' : 'Florence-local';
    return [
      ...headers,
      'Content-Type: multipart/mixed; boundary="' + boundary + '"',
      '',
      '--' + boundary,
      ...textPart,
      '--' + boundary,
      'Content-Type: ' + mime,
      'Content-Disposition: attachment; filename="' + fileName + '"',
      'Content-Transfer-Encoding: base64',
      '',
      base64(docx(attachment)),
      '--' + boundary + '--',
      '',
    ].join('\r\n');
  }

  function download(filename, type, build) {
    try {
      const link = document.createElement('a');
      link.download = filename;
      link.href = URL.createObjectURL(new Blob([build()], { type }));
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      link.click();
      return true;
    } catch {
      return false;
    }
  }
  return {
    isDocumentAddress,
    documentBase64: (form) => base64(docx(form), ''),
    downloadDocument: (form) => download(fileName, mime, () => docx(form)),
    downloadDraft: message =>
      download('florence-draft.eml', 'message/rfc822', () => eml(message, null, true)),
    downloadEmail: (message, form) =>
      download(message?.from ? 'florence-message.eml' : 'florence-local.eml', 'message/rfc822', () =>
        eml(message, form),
      ),
  };
})();
