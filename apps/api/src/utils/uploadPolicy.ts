import path from 'path';

/**
 * Which files may be uploaded. Only documents, images and zip archives —
 * never HTML, SVG, scripts or programs, which a browser could run when the
 * file is opened. Each type is checked three ways: file extension, the
 * browser-reported MIME type, and the file's first bytes (so a renamed
 * page.html → page.pdf is still refused).
 */
interface FileKind {
  mimes: string[];
  magic: number[][];
}

const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // .doc/.xls/.ppt
const ZIP = [0x50, 0x4b, 0x03, 0x04]; // .zip/.docx/.xlsx/.pptx
const ZIP_EMPTY = [0x50, 0x4b, 0x05, 0x06];

const KINDS: Record<string, FileKind> = {
  '.pdf': { mimes: ['application/pdf'], magic: [[0x25, 0x50, 0x44, 0x46]] },
  '.doc': { mimes: ['application/msword'], magic: [OLE] },
  '.docx': { mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], magic: [ZIP] },
  '.ppt': { mimes: ['application/vnd.ms-powerpoint'], magic: [OLE] },
  '.pptx': { mimes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'], magic: [ZIP] },
  '.xls': { mimes: ['application/vnd.ms-excel'], magic: [OLE] },
  '.xlsx': { mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], magic: [ZIP] },
  '.jpg': { mimes: ['image/jpeg', 'image/pjpeg'], magic: [[0xff, 0xd8, 0xff]] },
  '.jpeg': { mimes: ['image/jpeg', 'image/pjpeg'], magic: [[0xff, 0xd8, 0xff]] },
  '.png': { mimes: ['image/png'], magic: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  '.zip': { mimes: ['application/zip', 'application/x-zip-compressed', 'multipart/x-zip'], magic: [ZIP, ZIP_EMPTY] },
};

// Some browsers/OSes report these for perfectly normal office files.
const GENERIC_MIMES = ['application/octet-stream', ''];

export const ALLOWED_EXTENSIONS = Object.keys(KINDS);

const MB = 1024 * 1024;
/** Largest file per role. Students submit homework; staff attach resources. */
export const MAX_UPLOAD_BYTES = 20 * MB;
export function maxUploadBytesFor(role: string | undefined): number {
  return role === 'student' ? 10 * MB : MAX_UPLOAD_BYTES;
}

export type UploadCheck = { ok: true } | { ok: false; error: string };

export function checkUpload(file: { originalname: string; mimetype: string; buffer: Buffer; size: number }, role?: string): UploadCheck {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const kind = KINDS[ext];
  const allowedList = 'PDF, Word, PowerPoint, Excel, JPG, PNG or ZIP';
  if (!kind) return { ok: false, error: `This file type isn't allowed. Upload a ${allowedList} file.` };

  const mime = (file.mimetype || '').toLowerCase();
  if (!kind.mimes.includes(mime) && !GENERIC_MIMES.includes(mime)) {
    return { ok: false, error: `The file doesn't look like a real ${ext} file.` };
  }

  const head = file.buffer.subarray(0, 8);
  const magicOk = kind.magic.some((sig) => sig.every((b, i) => head[i] === b));
  if (!magicOk) return { ok: false, error: `The file doesn't look like a real ${ext} file.` };

  const max = maxUploadBytesFor(role);
  if (file.size > max) return { ok: false, error: `File is too large. The limit is ${max / MB} MB.` };

  return { ok: true };
}
