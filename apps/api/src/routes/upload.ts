import { NextFunction, Response, Router } from 'express';
import multer from 'multer';
import { AuthRequest, verifyToken } from '../middleware/auth';
import { send } from '../utils/response';
import { isCloudinaryConfigured, uploadBuffer } from '../utils/cloudinary';
import { checkUpload, MAX_UPLOAD_BYTES } from '../utils/uploadPolicy';

const router = Router();

// Memory storage — files never touch disk, we stream the buffer straight to
// Cloudinary. The hard cap here is the largest any role may send; the
// per-role limit and the file type are checked in checkUpload().
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

// Turns multer's "file too large" into a clear 400 instead of a 500.
function receiveFile(req: AuthRequest, res: Response, next: NextFunction): void {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      send(res, 400, undefined, err.code === 'LIMIT_FILE_SIZE' ? `File is too large. The limit is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` : 'Upload failed: send one file in the "file" field.');
      return;
    }
    if (err) return next(err);
    next();
  });
}

router.use(verifyToken);

// POST /api/upload — multipart/form-data, field name "file". Any
// authenticated role may use this (teachers attaching activity files,
// students attaching submissions, admin/finance attaching documents) — the
// file itself carries no school/role-sensitive data, only its resulting URL
// does, and that URL is only ever attached to records the caller's own
// role-scoped endpoints already guard.
router.post('/', receiveFile, async (req: AuthRequest, res) => {
  if (!req.file) {
    send(res, 400, undefined, 'No file provided');
    return;
  }

  const verdict = checkUpload(req.file, req.user?.role);
  if (!verdict.ok) {
    send(res, 400, undefined, verdict.error);
    return;
  }

  if (!isCloudinaryConfigured()) {
    send(res, 503, undefined, 'File uploads are not configured on this server yet');
    return;
  }

  try {
    const result = await uploadBuffer(req.file.buffer);
    send(res, 201, { url: result.url, publicId: result.publicId, bytes: result.bytes });
  } catch (err) {
    console.error('[upload] Cloudinary upload failed', { userId: req.user?.userId, err });
    send(res, 500, undefined, 'File upload failed. Please try again.');
  }
});

export default router;
