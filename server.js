import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEADS_PATH,
  VALID_STATUSES,
  inferContactType,
  normalizeDomain,
  readLeadsStore,
  runDiscovery,
  upsertLeadsIntoStore,
  writeLeadsStore,
} from './scripts/discover.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number.parseInt(process.env.PORT || '4173', 10) || 4173;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY_BYTES = 2 * 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function serveStaticFile(res, requestPathname) {
  const cleanPath = requestPathname === '/' ? '/index.html' : requestPathname;
  const decoded = decodeURIComponent(cleanPath);
  const resolved = path.resolve(PUBLIC_DIR, `.${decoded}`);

  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(filePath);

  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    'Content-Length': content.length,
  });
  res.end(content);
}

async function handleApiRequest(req, res, urlObj) {
  const { pathname } = urlObj;
  const method = req.method || 'GET';

  if (pathname === '/api/health' && method === 'GET') {
    const store = readLeadsStore(LEADS_PATH);
    return sendJson(res, 200, {
      ok: true,
      port: PORT,
      leadsCount: store.leads.length,
      updatedAt: store.meta.updatedAt,
    });
  }

  if ((pathname === '/leads.json' || pathname === '/api/leads') && method === 'GET') {
    const store = readLeadsStore(LEADS_PATH);
    return sendJson(res, 200, store);
  }

  if (pathname === '/api/leads' && method === 'POST') {
    const body = await readJsonBody(req);
    const incoming = Array.isArray(body)
      ? body
      : Array.isArray(body.leads)
        ? body.leads
        : [body];

    const validIncoming = incoming.filter(
      (item) => item && typeof item === 'object' && normalizeDomain(item.domain || item.guestPostUrl)
    );
    if (validIncoming.length === 0) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Provide at least one lead object with a valid domain or guestPostUrl.',
      });
    }

    const store = readLeadsStore(LEADS_PATH);
    const { upserted, addedCount, updatedCount } = upsertLeadsIntoStore(store, validIncoming, {
      preserveExistingStatus: false,
    });
    const saved = writeLeadsStore(store, LEADS_PATH);

    return sendJson(res, addedCount > 0 ? 201 : 200, {
      ok: true,
      addedCount,
      updatedCount,
      upserted,
      data: saved,
    });
  }

  const leadMatch = pathname.match(/^\/api\/leads\/([^/]+)$/);
  if (leadMatch) {
    const leadId = decodeURIComponent(leadMatch[1]);

    if (method === 'PATCH') {
      const body = await readJsonBody(req);
      const store = readLeadsStore(LEADS_PATH);
      const idx = store.leads.findIndex(
        (l) => l.id === leadId || normalizeDomain(l.domain) === normalizeDomain(leadId)
      );

      if (idx === -1) {
        return sendJson(res, 404, { ok: false, error: `Lead not found: ${leadId}` });
      }

      if (body.status !== undefined && !VALID_STATUSES.has(body.status)) {
        return sendJson(res, 400, {
          ok: false,
          error: `Invalid status "${body.status}". Allowed: New, Qualified, Exported.`,
        });
      }

      const current = store.leads[idx];
      const nextContact =
        typeof body.contact === 'string' ? body.contact.trim() : current.contact;
      const updated = {
        ...current,
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(typeof body.siteName === 'string' ? { siteName: body.siteName.trim() } : {}),
        ...(typeof body.niche === 'string' ? { niche: body.niche.trim() } : {}),
        ...(typeof body.guestPostUrl === 'string'
          ? { guestPostUrl: body.guestPostUrl.trim() }
          : {}),
        ...(typeof body.submissionRules === 'string'
          ? { submissionRules: body.submissionRules.trim() }
          : {}),
        ...(typeof body.wordCount === 'string' ? { wordCount: body.wordCount.trim() } : {}),
        ...(typeof body.contact === 'string'
          ? {
              contact: nextContact,
              contactType: inferContactType(nextContact, body.contactType),
            }
          : body.contactType === 'email' || body.contactType === 'form'
            ? { contactType: body.contactType }
            : {}),
        ...(typeof body.verificationNotes === 'string'
          ? { verificationNotes: body.verificationNotes.trim() }
          : typeof body.notes === 'string'
            ? { verificationNotes: body.notes.trim() }
            : {}),
      };

      store.leads[idx] = updated;
      store.meta = {
        ...(store.meta || {}),
        updatedAt: new Date().toISOString(),
      };
      const saved = writeLeadsStore(store, LEADS_PATH);
      return sendJson(res, 200, { ok: true, lead: updated, data: saved });
    }

    if (method === 'DELETE') {
      const store = readLeadsStore(LEADS_PATH);
      const before = store.leads.length;
      store.leads = store.leads.filter(
        (l) => l.id !== leadId && normalizeDomain(l.domain) !== normalizeDomain(leadId)
      );

      if (store.leads.length === before) {
        return sendJson(res, 404, { ok: false, error: `Lead not found: ${leadId}` });
      }

      store.meta = {
        ...(store.meta || {}),
        updatedAt: new Date().toISOString(),
      };
      const saved = writeLeadsStore(store, LEADS_PATH);
      return sendJson(res, 200, { ok: true, deletedId: leadId, data: saved });
    }

    return sendJson(res, 405, { ok: false, error: `Method ${method} not allowed` });
  }

  if (pathname === '/api/discover' && method === 'POST') {
    const body = await readJsonBody(req);
    const result = await runDiscovery({
      niche: body.niche || 'AI Tools & Workflows',
      keywords: body.keywords || ['write for us', 'guest post guidelines', 'contribute'],
      limit: body.limit ?? 5,
      mode: body.mode || 'auto',
      candidates: body.candidates || [],
      leadsPath: LEADS_PATH,
    });
    return sendJson(res, 200, result);
  }

  return null;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (urlObj.pathname === '/leads.json' || urlObj.pathname.startsWith('/api/')) {
      const handled = await handleApiRequest(req, res, urlObj);
      if (handled !== null) return;
      return sendJson(res, 404, { ok: false, error: 'API endpoint not found' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    serveStaticFile(res, urlObj.pathname);
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    sendJson(res, statusCode, {
      ok: false,
      error: err?.message || 'Internal Server Error',
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Niche Guest-Post & GBOB Outreach Finder running at http://localhost:${PORT}`);
});
