const express = require('express');
const cors = require('cors');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

function sanitizeFilename(name) {
  return String(name || 'youtube_media')
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'youtube_media';
}

function isValidYouTubeUrl(url) {
  return /^(https?:\/\/)?(www\.)?(youtube\.com\/(watch\?.*v=|shorts\/|embed\/|live\/)|youtu\.be\/)[a-zA-Z0-9_-]{11}/.test(
    String(url || '').trim()
  );
}

app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'StreamFetch Backend siap digunakan.' });
});

app.post('/convert', async (req, res) => {
  const { url, format = 'mp4', quality = '1080p', fileName = 'output' } = req.body || {};

  if (!isValidYouTubeUrl(url)) {
    return res.status(400).json({ message: 'URL YouTube tidak valid.' });
  }

  const cleanFormat = String(format).toLowerCase() === 'mp3' ? 'mp3' : 'mp4';
  const safeBase = sanitizeFilename(fileName.replace(/\.(mp4|mp3)$/i, ''));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dl-'));
  const outputTemplate = path.join(tmpDir, `${safeBase}.%(ext)s`);

  const args = ['--no-playlist', '--no-warnings'];

  if (cleanFormat === 'mp3') {
    const bitrate = String(quality).replace(/[^0-9]/g, '') || '192';
    args.push(
      '-x',
      '--audio-format',
      'mp3',
      '--audio-quality',
      `${bitrate}K`,
      '-o',
      outputTemplate,
      url
    );
  } else {
    const height = String(quality).replace(/[^0-9]/g, '') || '1080';
    args.push(
      '-f',
      `bv*[height<=${height}]+ba/b[height<=${height}]/best`,
      '--merge-output-format',
      'mp4',
      '-o',
      outputTemplate,
      url
    );
  }

  const proc = spawn('yt-dlp', args);
  let stderrData = '';

  proc.stderr.on('data', (chunk) => {
    stderrData += chunk.toString();
  });

  proc.on('error', (err) => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    return res.status(500).json({ message: `Gagal menjalankan yt-dlp: ${err.message}` });
  });

  proc.on('close', (code) => {
    if (code !== 0) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      return res.status(500).json({
        message: 'Proses konversi gagal.',
        detail: stderrData.slice(-400),
      });
    }

    const files = fs.readdirSync(tmpDir);
    const targetFile = files.find((f) => f.endsWith(`.${cleanFormat}`)) || files[0];

    if (!targetFile) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      return res.status(500).json({ message: 'File hasil konversi tidak ditemukan.' });
    }

    const fullPath = path.join(tmpDir, targetFile);
    const finalName = `${safeBase}.${cleanFormat}`;

    res.download(fullPath, finalName, (err) => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (err && !res.headersSent) {
        res.status(500).json({ message: 'Gagal mengirim file unduhan.' });
      }
    });
  });
});

app.listen(PORT, () => {
  console.log(`Server berjalan di port ${PORT}`);
});
