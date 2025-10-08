const express = require('express');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const crypto = require('crypto');
const puppeteer = require('puppeteer-core');

const PORT = process.env.PORT || 3000;
const TEMP_URL_TTL_MS = Number(process.env.TEMP_URL_TTL_MS || 5 * 60 * 1000);
const TEMP_STORAGE_DIR =
  process.env.TEMP_STORAGE_DIR || path.join(os.tmpdir(), 'api-pdf-cache');

const app = express();
app.use(express.json({ limit: '100kb' }));

const downloadRegistry = new Map();

async function ensureStorageDir() {
  await fsp.mkdir(TEMP_STORAGE_DIR, { recursive: true });
}

function resolveExecutablePath() {
  const explicitPath =
    process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROMIUM_PATH;
  if (explicitPath) {
    return explicitPath;
  }

  const knownPaths = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];

  for (const candidate of knownPaths) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    'Unable to locate a Chromium/Chrome executable. Set PUPPETEER_EXECUTABLE_PATH.',
  );
}

async function withBrowser(callback) {
  const executablePath = resolveExecutablePath();
  const browser = await puppeteer.launch({
    executablePath,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    return await callback(browser);
  } finally {
    await browser.close();
  }
}

function validateUrl(targetUrl) {
  if (typeof targetUrl !== 'string' || targetUrl.trim().length === 0) {
    throw new Error('URL inválida: informe uma string não vazia.');
  }
  const parsed = new URL(targetUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('URL deve utilizar protocolo HTTP ou HTTPS.');
  }
  return parsed.toString();
}

async function cleanupExpiredDownloads() {
  const now = Date.now();
  for (const [token, record] of downloadRegistry.entries()) {
    if (record.expiresAt <= now) {
      downloadRegistry.delete(token);
      try {
        await fsp.unlink(record.filePath);
      } catch (err) {
        if (err.code !== 'ENOENT') {
          console.error(`Falha ao remover arquivo expirado ${record.filePath}`, err);
        }
      }
    }
  }
}

setInterval(cleanupExpiredDownloads, Math.min(TEMP_URL_TTL_MS, 60_000)).unref();

app.post('/convert', async (req, res, next) => {
  try {
    const sourceUrl = validateUrl(req.body?.url);

    await ensureStorageDir();

    const pdfBuffer = await withBrowser(async (browser) => {
      const page = await browser.newPage();
      await page.goto(sourceUrl, {
        waitUntil: ['load', 'domcontentloaded', 'networkidle0'],
        timeout: 90_000,
      });
      await page.emulateMediaType('screen');

      return page.pdf({
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
      });
    });

    const token = crypto.randomUUID();
    const filePath = path.join(TEMP_STORAGE_DIR, `${token}.pdf`);
    await fsp.writeFile(filePath, pdfBuffer);
    const expiresAt = Date.now() + TEMP_URL_TTL_MS;

    downloadRegistry.set(token, { filePath, expiresAt });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const downloadUrl = `${baseUrl}/download/${token}`;

    res.status(201).json({
      downloadUrl,
      expiresAt,
      ttlMs: TEMP_URL_TTL_MS,
    });
  } catch (error) {
    next(error);
  }
});

app.get('/download/:token', async (req, res, next) => {
  const token = req.params.token;
  const record = downloadRegistry.get(token);

  if (!record) {
    return res.status(404).json({
      error: 'Link inválido ou expirado.',
    });
  }

  if (Date.now() > record.expiresAt) {
    downloadRegistry.delete(token);
    try {
      await fsp.unlink(record.filePath);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.error(`Falha ao remover arquivo expirado ${record.filePath}`, err);
      }
    }
    return res.status(410).json({
      error: 'Este link expirou.',
    });
  }

  res.download(record.filePath, 'documento.pdf', (err) => {
    if (err) {
      return next(err);
    }
  });
});

app.use((err, req, res, _next) => {
  console.error(err);
  const status = err.status || 500;
  const payload =
    status >= 500
      ? { error: 'Erro interno ao processar a solicitação.' }
      : { error: err.message };
  res.status(status).json(payload);
});

async function start() {
  await ensureStorageDir();
  app.listen(PORT, () => {
    console.log(`API de conversão em execução na porta ${PORT}`);
  });
}

start().catch((err) => {
  console.error('Falha ao iniciar o servidor', err);
  process.exit(1);
});
