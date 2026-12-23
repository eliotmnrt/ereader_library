import { extname, posix } from 'node:path';
import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';
import { PDFDocument } from 'pdf-lib';

// MOBI and AZW3 share the same header, only the extension tells them apart
export function detectFormat(data, filename) {
  const head = data.subarray(0, 200).toString('latin1');
  if (head.startsWith('%PDF-')) return 'pdf';
  if (head.startsWith('PK\x03\x04') && head.includes('application/epub+zip')) return 'epub';
  if (head.slice(60, 68) === 'BOOKMOBI') return extname(filename).toLowerCase() === '.azw3' ? 'azw3' : 'mobi';
  return null;
}

// Returns { title, author, cover: { data, type } }, any of them possibly missing
export async function extractMetadata(data, format) {
  try {
    if (format === 'epub') return epubMetadata(data);
    if (format === 'pdf') return await pdfMetadata(data);
    return mobiMetadata(data);
  } catch {
    return {};
  }
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', removeNSPrefix: true, parseTagValue: false });

// An element is a string, or an object when it has attributes, or a list of those
const text = (value) => {
  const first = [value].flat()[0];
  return (typeof first === 'object' ? first?.['#text'] : first)?.trim() || undefined;
};

function epubMetadata(data) {
  const zip = new AdmZip(data);
  const container = xml.parse(zip.readAsText('META-INF/container.xml'));
  const opfPath = [container.container.rootfiles.rootfile].flat()[0]['full-path'];
  const opf = xml.parse(zip.readAsText(opfPath)).package;

  // EPUB 3 flags the cover in the manifest, EPUB 2 points to it with <meta name="cover">
  const items = [opf.manifest.item].flat();
  const coverId = [opf.metadata.meta].flat().find((meta) => meta?.name === 'cover')?.content;
  const coverItem = items.find((item) => item.properties?.split(' ').includes('cover-image'))
    ?? items.find((item) => item.id === coverId);
  const coverEntry = coverItem && zip.getEntry(posix.join(posix.dirname(opfPath), decodeURI(coverItem.href)));

  return {
    title: text(opf.metadata.title),
    author: text(opf.metadata.creator),
    cover: coverEntry && { data: coverEntry.getData(), type: coverItem['media-type'] },
  };
}

async function pdfMetadata(data) {
  const pdf = await PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false });
  return { title: pdf.getTitle()?.trim(), author: pdf.getAuthor()?.trim() };
}

// Offsets from https://wiki.mobileread.com/wiki/MOBI
function mobiMetadata(data) {
  const record0 = data.readUInt32BE(78);
  const encoding = data.readUInt32BE(record0 + 28) === 65001 ? 'utf8' : 'latin1';
  const read = (start, length) => data.toString(encoding, start, start + length).trim();

  const meta = { title: read(record0 + data.readUInt32BE(record0 + 84), data.readUInt32BE(record0 + 88)) };

  if (data.readUInt32BE(record0 + 128) & 0x40) {
    let pos = record0 + 16 + data.readUInt32BE(record0 + 20);
    const count = data.readUInt32BE(pos + 8);
    pos += 12;
    for (let i = 0; i < count; i++) {
      const type = data.readUInt32BE(pos);
      const length = data.readUInt32BE(pos + 4);
      if (type === 100) meta.author ??= read(pos + 8, length - 8);
      if (type === 503) meta.title = read(pos + 8, length - 8);
      pos += length;
    }
  }
  return meta;
}
