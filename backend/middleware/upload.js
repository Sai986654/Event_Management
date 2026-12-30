const multer = require('multer');
const path = require('path');

const storage = multer.memoryStorage();

const ALLOWED_TYPES_RE = /jpeg|jpg|png|gif|webp|heic|heif|tiff|tif|bmp|mp4|mov|webm|mp3|mpeg|wav|ogg|audio/;

const fileFilter = (req, file, cb) => {
  const ext = file.originalname
    ? path.extname(file.originalname).toLowerCase()
    : '';
  // RN/mobile often omits originalname; rely on mimetype when extension is unknown
  const extOk = !ext || ALLOWED_TYPES_RE.test(ext);
  const mime = (file.mimetype || '').toLowerCase();
  const mimeOk = mime && ALLOWED_TYPES_RE.test(mime);
  if (extOk && mimeOk) {
    cb(null, true);
  } else {
    const err = new Error('Only image (JPEG, PNG, WebP, HEIC, HEIF, GIF, TIFF, BMP), video, and audio files are allowed');
    err.statusCode = 400;
    cb(err, false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
});

module.exports = upload;
module.exports.fileFilter = fileFilter;
