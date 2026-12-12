import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const LEADS_PATH = path.join(ROOT_DIR, 'leads.json');
export const RESEARCH_DIR = path.join(ROOT_DIR, 'research');
export const VERIFIED_POOL_PATH = path.join(RESEARCH_DIR, 'verified-pool.json');

export const VALID_STATUSES = new Set(['New', 'Qualified', 'Exported']);

export const DEFAULT_STORE = () => ({
  meta: {
    updatedAt: null,
    lastDiscovery: null,
  },
  leads: [],
  skipped: [],
});

export function normalizeDomain(input) {
  if (!input || typeof input !== 'string') return '';
  let value = input.trim().toLowerCase();
  try {
    if (value.includes('://')) {
      value = new URL(value).hostname.toLowerCase();
    } else if (value.includes('/')) {
      value = new URL(`https://${value}`).hostname.toLowerCase();
    }
  } catch {
    value = value.replace(/^https?:\/\//, '').split('/')[0];
  }
  return value.replace(/^www\./, '').replace(/:\d+$/, '').trim();
}

export function makeLeadId(domain) {
  const norm = normalizeDomain(domain);
  const slug = norm.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `lead-${slug || 'unknown'}`;
}

export function inferContactType(contact, explicitType) {
  if (explicitType === 'email' || explicitType === 'form') return explicitType;
  if (!contact || typeof contact !== 'string') return 'form';
  const trimmed = contact.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'email';
  return 'form';
}

export function normalizeLead(raw, fallbackNiche = 'AI Tools & Workflows') {
  const domain = normalizeDomain(raw.domain || raw.guestPostUrl || '');
  if (!domain) return null;

  const guestPostUrl =
    typeof raw.guestPostUrl === 'string' && raw.guestPostUrl.trim()
      ? raw.guestPostUrl.trim()
      : `https://${domain}`;

  const contact = typeof raw.contact === 'string' ? raw.contact.trim() : '';
  const contactType = inferContactType(contact, raw.contactType);
  const submissionRules =
    typeof raw.submissionRules === 'string' ? raw.submissionRules.trim() : '';

  const defaultStatus =
    submissionRules && contact ? 'Qualified' : 'New';
  const status = VALID_STATUSES.has(raw.status) ? raw.status : defaultStatus;

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeLeadId(domain),
    domain,
    siteName:
      typeof raw.siteName === 'string' && raw.siteName.trim()
        ? raw.siteName.trim()
        : domain,
    niche:
      typeof raw.niche === 'string' && raw.niche.trim()
        ? raw.niche.trim()
        : fallbackNiche,
    matchedKeyword:
      typeof raw.matchedKeyword === 'string' ? raw.matchedKeyword.trim() : '',
    guestPostUrl,
    submissionRules,
    wordCount: typeof raw.wordCount === 'string' ? raw.wordCount.trim() : '',
    contact,
    contactType,
    status,
    verifiedAt:
      typeof raw.verifiedAt === 'string' && raw.verifiedAt.trim()
        ? raw.verifiedAt.trim()
        : new Date().toISOString(),
    verificationNotes:
      typeof raw.verificationNotes === 'string'
        ? raw.verificationNotes.trim()
        : typeof raw.notes === 'string'
          ? raw.notes.trim()
          : '',
    source: typeof raw.source === 'string' && raw.source.trim() ? raw.source.trim() : 'manual',
  };
}

export function readLeadsStore(filePath = LEADS_PATH) {
  try {
    if (!fs.existsSync(filePath)) return DEFAULT_STORE();
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return DEFAULT_STORE();
    const parsed = JSON.parse(raw);
    return {
      meta: {
        updatedAt: parsed?.meta?.updatedAt ?? null,
        lastDiscovery: parsed?.meta?.lastDiscovery ?? null,
      },
      leads: Array.isArray(parsed?.leads) ? parsed.leads : [],
      skipped: Array.isArray(parsed?.skipped) ? parsed.skipped : [],
    };
  } catch {
    return DEFAULT_STORE();
  }
}

export function writeLeadsStore(store, filePath = LEADS_PATH) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = {
    meta: {
      updatedAt: store?.meta?.updatedAt || new Date().toISOString(),
      lastDiscovery: store?.meta?.lastDiscovery ?? null,
    },
    leads: Array.isArray(store?.leads) ? store.leads : [],
    skipped: Array.isArray(store?.skipped) ? store.skipped : [],
  };
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
  return payload;
}

export function upsertLeadsIntoStore(store, incomingLeads, { preserveExistingStatus = true } = {}) {
  const byDomain = new Map();
  const ordered = [];

  for (const existing of store.leads || []) {
    const norm = normalizeDomain(existing.domain);
    if (!norm) continue;
    byDomain.set(norm, existing);
    ordered.push(existing);
  }

  let addedCount = 0;
  let updatedCount = 0;
  const upserted = [];

  for (const raw of incomingLeads) {
    const normalized = normalizeLead(raw);
    if (!normalized) continue;

    const existing = byDomain.get(normalized.domain);
    if (existing) {
      const merged = {
        ...existing,
        ...normalized,
        id: existing.id || normalized.id,
        status: preserveExistingStatus && VALID_STATUSES.has(existing.status)
          ? existing.status
          : normalized.status,
        verificationNotes:
          normalized.verificationNotes || existing.verificationNotes || '',
      };
      const idx = ordered.findIndex((item) => item === existing);
      if (idx !== -1) ordered[idx] = merged;
      byDomain.set(normalized.domain, merged);
      updatedCount += 1;
      upserted.push(merged);
    } else {
      byDomain.set(normalized.domain, normalized);
      ordered.push(normalized);
      addedCount += 1;
      upserted.push(normalized);
    }
  }

  store.leads = ordered;
  store.meta = {
    ...(store.meta || {}),
    updatedAt: new Date().toISOString(),
  };

  return { store, upserted, addedCount, updatedCount };
}

function mergeSkippedEntries(existingSkipped = [], incomingSkipped = []) {
  const seen = new Set();
  const result = [];
  for (const item of [...incomingSkipped, ...existingSkipped]) {
    if (!item || typeof item !== 'object') continue;
    const domain = normalizeDomain(item.domain || item.url || '');
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    const key = `${domain}|${url.toLowerCase()}`;
    if (!domain && !url) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      domain: domain || 'unknown',
      url,
      niche: item.niche || '',
      reason: item.reason || 'Skipped during verification',
    });
  }
  return result;
}

function readResearchPool() {
  const poolLeads = [];
  const poolSkipped = [];

  const absorb = (parsed) => {
    if (!parsed) return;
    if (Array.isArray(parsed)) {
      poolLeads.push(...parsed);
      return;
    }
    if (Array.isArray(parsed.leads)) poolLeads.push(...parsed.leads);
    if (Array.isArray(parsed.skipped)) poolSkipped.push(...parsed.skipped);
  };

  if (fs.existsSync(VERIFIED_POOL_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(VERIFIED_POOL_PATH, 'utf8'));
      absorb(parsed);
    } catch {
      // Fall through to worker files if verified-pool.json is malformed
    }
  }

  if (poolLeads.length === 0 && fs.existsSync(RESEARCH_DIR)) {
    try {
      const files = fs
        .readdirSync(RESEARCH_DIR)
        .filter((f) => f.endsWith('.json') && f !== 'verified-pool.json')
        .sort();
      for (const file of files) {
        try {
          const parsed = JSON.parse(
            fs.readFileSync(path.join(RESEARCH_DIR, file), 'utf8')
          );
          absorb(parsed);
        } catch {
          // Ignore unreadable worker files
        }
      }
    } catch {
      // Ignore research directory read issues
    }
  }

  // Deduplicate pool leads by normalized domain
  const seenDomains = new Set();
  const dedupLeads = [];
  for (const item of poolLeads) {
    const dom = normalizeDomain(item?.domain || item?.guestPostUrl || '');
    if (!dom || seenDomains.has(dom)) continue;
    seenDomains.add(dom);
    dedupLeads.push(item);
  }

  return {
    leads: dedupLeads,
    skipped: mergeSkippedEntries([], poolSkipped),
  };
}

function tokenize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['and', 'the', 'for', 'with', 'blog'].includes(w));
}

function computeNicheMatchScore(candidateNiche, targetNiche) {
  const cand = String(candidateNiche || '').trim().toLowerCase();
  const target = String(targetNiche || '').trim().toLowerCase();
  if (!target || target === 'all') return 5;
  if (cand === target) return 12;
  if (cand.includes(target) || target.includes(cand)) return 8;

  const candTokens = new Set(tokenize(cand));
  const targetTokens = tokenize(target);
  if (targetTokens.length === 0) return 0;

  let overlap = 0;
  for (const tok of targetTokens) {
    if (candTokens.has(tok)) overlap += 1;
  }
  return overlap > 0 ? Math.min(7, overlap * 3) : 0;
}

function computeKeywordMatch(candidate, keywords) {
  const haystack = [
    candidate.matchedKeyword,
    candidate.guestPostUrl,
    candidate.submissionRules,
    candidate.verificationNotes,
    candidate.siteName,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  let score = 0;
  let matched = candidate.matchedKeyword || '';
  for (const kw of keywords) {
    const clean = String(kw || '').trim().toLowerCase();
    if (!clean) continue;
    if (haystack.includes(clean)) {
      score += 2;
      if (!matched) matched = kw;
    } else {
      const slug = clean.replace(/\s+/g, '-');
      if (haystack.includes(slug)) {
        score += 2;
        if (!matched) matched = kw;
      }
    }
  }
  return { score, matched };
}

const SPAM_PATTERNS = [
  /buy\s+(?:cheap\s+)?backlinks/i,
  /instant\s+(?:dofollow|guest\s+post)\s+publish/i,
  /casino\s+guest\s+post/i,
  /cbd\s+guest\s+post/i,
  /gambling\s+links/i,
  /pay\s+\$\d+\s+per\s+link/i,
];

const CLOSED_PATTERNS = [
  /not\s+currently\s+accepting\s+(?:guest|new)\s+(?:posts|submissions|contributors)/i,
  /(?:guest\s+post\s+)?submissions\s+are\s+(?:currently\s+)?closed/i,
  /no\s+longer\s+accepting\s+guest\s+(?:posts|articles)/i,
];

const GUIDELINES_PATTERNS = [
  /write\s+for\s+us/i,
  /guest\s+post/i,
  /editorial\s+guidelines/i,
  /submission\s+guidelines/i,
  /become\s+a\s+contributor/i,
  /submit\s+(?:an?\s+)?(?:article|pitch|post|story)/i,
  /contribute/i,
  /author\s+guidelines/i,
];

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&ndash;|&mdash;/gi, '–')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return '';
  return m[1].replace(/\s+/g, ' ').replace(/&amp;/gi, '&').trim();
}

function extractWordCount(text) {
  const rangeMatch = text.match(
    /\b(\d{3,4}(?:,\d{3})?\s*(?:[-–—]|to)\s*\d{3,4}(?:,\d{3})?\s*words?)\b/i
  );
  if (rangeMatch) return rangeMatch[1].replace(/\s+/g, ' ').trim();

  const minMatch = text.match(
    /\b((?:at\s+least|minimum(?:\s+of)?|over|\+?)\s*\d{3,4}(?:,\d{3})?\+?\s*words?)\b/i
  );
  if (minMatch) return minMatch[1].replace(/\s+/g, ' ').trim();

  const simpleMatch = text.match(/\b(\d{3,4}(?:,\d{3})?\+?\s*words?)\b/i);
  if (simpleMatch) return simpleMatch[1].replace(/\s+/g, ' ').trim();

  return '';
}

function extractPublicContact(html, text, pageUrl) {
  // 1. Check mailto links first
  const mailtoMatches = [...html.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi)];
  const blockedEmails = /noreply|no-reply|example\.com|sentry\.io|wixpress|privacy@|security@|abuse@/i;

  for (const m of mailtoMatches) {
    const email = m[1].trim().toLowerCase();
    if (!blockedEmails.test(email)) {
      return { contact: email, contactType: 'email' };
    }
  }

  // 2. Check visible text emails
  const textEmails = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const rawEmail of textEmails) {
    const email = rawEmail.trim().toLowerCase();
    if (!blockedEmails.test(email)) {
      return { contact: email, contactType: 'email' };
    }
  }

  // 3. Check external form links (Google Forms, Typeform, Airtable, Tally, HubSpot, or /submit /contact)
  const hrefMatches = [...html.matchAll(/href=["']([^"'#]+)["']/gi)];
  const formPatterns = [
    /docs\.google\.com\/forms/i,
    /forms\.gle\//i,
    /typeform\.com/i,
    /airtable\.com\/(?:app|shr|pag)/i,
    /tally\.so\//i,
    /paperform\.co/i,
    /jotform\.com/i,
    /\/(?:submit|pitch|contribute|write-for-us|contact|guest-post)/i,
  ];

  for (const m of hrefMatches) {
    const href = m[1].trim();
    if (formPatterns.some((re) => re.test(href))) {
      try {
        const resolved = new URL(href, pageUrl).toString();
        return { contact: resolved, contactType: 'form' };
      } catch {
        // Ignore malformed links
      }
    }
  }

  // 4. Check inline <form>
  if (/<form[\s>]/i.test(html)) {
    return { contact: pageUrl, contactType: 'form' };
  }

  return { contact: '', contactType: 'form' };
}

export async function verifyCandidateUrl(url, { timeoutMs = 4000 } = {}) {
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    const status = res.status;
    if (status === 404 || status === 410) {
      return {
        reachable: false,
        dead: true,
        status,
        reason: `HTTP ${status} (page not found / gone)`,
      };
    }

    if (status >= 400) {
      return {
        reachable: false,
        dead: false,
        status,
        reason: `HTTP ${status} (blocked or rate-limited)`,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('html') && !contentType.includes('text')) {
      return {
        reachable: true,
        dead: false,
        status,
        finalUrl: res.url,
        title: '',
        hasGuidelines: false,
        isSpam: false,
        isClosed: false,
        wordCount: '',
        contact: '',
        contactType: 'form',
      };
    }

    const html = (await res.text()).slice(0, 250000);
    const title = extractTitle(html);
    const text = stripHtml(html);

    const isSpam = SPAM_PATTERNS.some((re) => re.test(text));
    const isClosed = CLOSED_PATTERNS.some((re) => re.test(text));
    const hasGuidelines = GUIDELINES_PATTERNS.some(
      (re) => re.test(text) || re.test(title) || re.test(res.url)
    );
    const wordCount = extractWordCount(text);
    const { contact, contactType } = extractPublicContact(html, text, res.url || url);

    return {
      reachable: true,
      dead: false,
      status,
      finalUrl: res.url || url,
      title,
      hasGuidelines,
      isSpam,
      isClosed,
      wordCount,
      contact,
      contactType,
    };
  } catch (err) {
    return {
      reachable: false,
      dead: false,
      status: 0,
      reason: err?.name === 'TimeoutError' ? 'Request timed out' : err?.message || 'Network error',
    };
  }
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;

  async function runner() {
    while (nextIdx < items.length) {
      const idx = nextIdx;
      nextIdx += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

export async function runDiscovery({
  niche = 'AI Tools & Workflows',
  keywords = ['write for us', 'guest post guidelines', 'contribute'],
  limit = 5,
  mode = 'auto',
  candidates = [],
  leadsPath = LEADS_PATH,
} = {}) {
  const targetNiche = String(niche || 'AI Tools & Workflows').trim();
  const parsedKeywords = Array.isArray(keywords)
    ? keywords.map((k) => String(k).trim()).filter(Boolean)
    : String(keywords || '')
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
  const safeLimit = Math.max(1, Math.min(50, Number.parseInt(limit, 10) || 5));

  const store = readLeadsStore(leadsPath);
  const existingDomains = new Set(store.leads.map((l) => normalizeDomain(l.domain)));

  const pool = readResearchPool();

  // Score and filter pool leads matching the requested niche
  const scoredPool = pool.leads
    .map((item) => {
      const nicheScore = computeNicheMatchScore(item.niche, targetNiche);
      const kw = computeKeywordMatch(item, parsedKeywords);
      const normDom = normalizeDomain(item.domain || item.guestPostUrl);
      const isNew = !existingDomains.has(normDom);
      return {
        item,
        nicheScore,
        kwScore: kw.score,
        matchedKeyword: kw.matched || item.matchedKeyword || parsedKeywords[0] || '',
        totalScore: nicheScore * 10 + kw.score * 2 + (isNew ? 3 : 0),
      };
    })
    .filter((entry) => entry.nicheScore > 0)
    .sort((a, b) => b.totalScore - a.totalScore);

  // Include explicit ad-hoc candidate URLs if supplied
  const customCandidates = (Array.isArray(candidates) ? candidates : [])
    .map((c) => {
      if (typeof c === 'string') {
        const url = c.trim();
        const domain = normalizeDomain(url);
        return domain
          ? {
              item: {
                domain,
                siteName: domain,
                niche: targetNiche,
                guestPostUrl: url.includes('://') ? url : `https://${url}`,
                source: 'live-discovery',
              },
              matchedKeyword: parsedKeywords[0] || '',
              isAdHoc: true,
            }
          : null;
      }
      if (c && typeof c === 'object') {
        const domain = normalizeDomain(c.domain || c.guestPostUrl || c.url);
        if (!domain) return null;
        return {
          item: {
            ...c,
            domain,
            niche: c.niche || targetNiche,
            guestPostUrl: c.guestPostUrl || c.url || `https://${domain}`,
            source: c.source || 'live-discovery',
          },
          matchedKeyword: c.matchedKeyword || parsedKeywords[0] || '',
          isAdHoc: true,
        };
      }
      return null;
    })
    .filter(Boolean);

  const checkQueue = [
    ...customCandidates,
    ...scoredPool.slice(0, Math.max(safeLimit * 2, safeLimit + 3)).map((entry) => ({
      item: entry.item,
      matchedKeyword: entry.matchedKeyword,
      isAdHoc: false,
    })),
  ];

  // Collect niche-relevant skipped entries from research pool
  const poolSkippedForNiche = pool.skipped.filter(
    (s) => !s.niche || computeNicheMatchScore(s.niche, targetNiche) > 0
  );

  const verifiedLeads = [];
  const runSkipped = [...poolSkippedForNiche];
  const checkedDomains = new Set();

  const shouldLiveCheck = mode !== 'pool-only';

  const checkResults = await runWithConcurrency(checkQueue, 4, async (entry) => {
    const raw = entry.item;
    const domain = normalizeDomain(raw.domain || raw.guestPostUrl);
    if (!domain) return null;

    const url = raw.guestPostUrl || `https://${domain}`;
    const isBrowserVerified = raw.source === 'browser-swarm' || Boolean(raw.verifiedAt);

    let live = null;
    if (shouldLiveCheck) {
      live = await verifyCandidateUrl(url, { timeoutMs: isBrowserVerified ? 3000 : 4500 });
    }

    return { entry, raw, domain, url, isBrowserVerified, live };
  });

  for (const res of checkResults) {
    if (!res) continue;
    const { entry, raw, domain, url, isBrowserVerified, live } = res;
    if (checkedDomains.has(domain)) continue;
    checkedDomains.add(domain);

    if (live?.isSpam) {
      runSkipped.push({
        domain,
        url,
        niche: raw.niche || targetNiche,
        reason: 'Detected spam / paid link farm signals during live verification',
      });
      continue;
    }

    if (live?.isClosed && !isBrowserVerified) {
      runSkipped.push({
        domain,
        url,
        niche: raw.niche || targetNiche,
        reason: 'Guest post submissions appear closed on live page',
      });
      continue;
    }

    if (live?.dead && (!isBrowserVerified || mode === 'strict-live')) {
      runSkipped.push({
        domain,
        url,
        niche: raw.niche || targetNiche,
        reason: live.reason || 'Dead / 404 page',
      });
      continue;
    }

    if (!isBrowserVerified && live && !live.reachable) {
      runSkipped.push({
        domain,
        url,
        niche: raw.niche || targetNiche,
        reason: live.reason || 'Unreachable during live HTTP verification',
      });
      continue;
    }

    if (!isBrowserVerified && live && !live.hasGuidelines) {
      runSkipped.push({
        domain,
        url,
        niche: raw.niche || targetNiche,
        reason: 'No guest post or contributor guidelines detected on page',
      });
      continue;
    }

    if (verifiedLeads.length >= safeLimit) continue;

    const now = new Date().toISOString();
    const submissionRules =
      raw.submissionRules ||
      (live?.hasGuidelines
        ? `Active contributor/guest-post guidelines page detected${live.wordCount ? ` (${live.wordCount})` : ''}.`
        : '');
    const wordCount = raw.wordCount || live?.wordCount || '';
    const contact = raw.contact || live?.contact || '';
    const contactType = inferContactType(contact, raw.contactType || live?.contactType);

    const liveNote = live
      ? live.reachable
        ? `Live HTTP ${live.status} confirmed`
        : isBrowserVerified
          ? `Browser-verified (live HTTP check: ${live.reason})`
          : live.reason
      : 'Verified from research pool';

    const existingNotes = raw.verificationNotes || '';
    const verificationNotes = existingNotes
      ? existingNotes.includes('Live HTTP')
        ? existingNotes
        : `${existingNotes} · ${liveNote}`
      : liveNote;

    const computedStatus =
      submissionRules && contact ? 'Qualified' : 'New';

    const lead = normalizeLead(
      {
        ...raw,
        domain,
        siteName:
          raw.siteName ||
          (live?.title ? live.title.split(/[|\-–—]/)[0].trim() : domain),
        niche: raw.niche || targetNiche,
        matchedKeyword: entry.matchedKeyword || raw.matchedKeyword || parsedKeywords[0] || '',
        guestPostUrl: raw.guestPostUrl || live?.finalUrl || url,
        submissionRules,
        wordCount,
        contact,
        contactType,
        status: VALID_STATUSES.has(raw.status) ? raw.status : computedStatus,
        verifiedAt: raw.verifiedAt || now,
        verificationNotes,
        source: raw.source || (live?.reachable ? 'live-http' : 'browser-swarm'),
      },
      targetNiche
    );

    if (lead) {
      verifiedLeads.push(lead);
    }
  }

  const dedupRunSkipped = mergeSkippedEntries([], runSkipped);
  const { addedCount, updatedCount } = upsertLeadsIntoStore(store, verifiedLeads, {
    preserveExistingStatus: true,
  });

  store.skipped = mergeSkippedEntries(store.skipped, dedupRunSkipped);
  const completedAt = new Date().toISOString();

  const summary = {
    niche: targetNiche,
    keywords: parsedKeywords,
    checkedCount: checkedDomains.size + poolSkippedForNiche.length,
    verifiedCount: verifiedLeads.length,
    skippedCount: dedupRunSkipped.length,
    addedCount,
    updatedCount,
    completedAt,
  };

  store.meta = {
    updatedAt: completedAt,
    lastDiscovery: summary,
  };

  const saved = writeLeadsStore(store, leadsPath);

  return {
    ok: true,
    summary,
    discovered: verifiedLeads,
    skipped: dedupRunSkipped,
    data: saved,
  };
}

function parseCliArgs(argv) {
  const args = {
    niche: 'AI Tools & Workflows',
    keywords: ['write for us', 'guest post guidelines', 'contribute'],
    limit: 5,
    mode: 'auto',
    candidates: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = argv[i + 1];
    if (token === '--niche' && next) {
      args.niche = next;
      i += 1;
    } else if (token === '--keywords' && next) {
      args.keywords = next
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      i += 1;
    } else if (token === '--limit' && next) {
      args.limit = Number.parseInt(next, 10) || 5;
      i += 1;
    } else if (token === '--mode' && next) {
      args.mode = next;
      i += 1;
    } else if (token === '--url' && next) {
      args.candidates.push(next);
      i += 1;
    }
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseCliArgs(process.argv.slice(2));
  runDiscovery(opts)
    .then((result) => {
      console.log(
        JSON.stringify(
          {
            ok: result.ok,
            summary: result.summary,
            discoveredDomains: result.discovered.map((d) => d.domain),
            skippedDomains: result.skipped.map((s) => ({
              domain: s.domain,
              reason: s.reason,
            })),
          },
          null,
          2
        )
      );
    })
    .catch((err) => {
      console.error('Discovery failed:', err);
      process.exitCode = 1;
    });
}
