const PRESET_NICHES = [
  'AI Tools & Workflows',
  'B2B SaaS',
  'Mechanical Engineering & CAD',
];

const DEFAULT_KEYWORDS = [
  'write for us',
  'guest post guidelines',
  'contribute',
];

const state = {
  meta: {
    updatedAt: null,
    lastDiscovery: null,
  },
  leads: [],
  skipped: [],
  keywords: [...DEFAULT_KEYWORDS],
  lastRunDiscovered: [],
  lastRunSkipped: [],
  logExpanded: false,
  isDiscovering: false,
};

const els = {
  // Header & Export
  exportCsvBtn: document.getElementById('export-csv-btn'),
  exportCsvLabel: document.getElementById('export-csv-label'),
  markExportedCheckbox: document.getElementById('mark-exported-checkbox'),

  // Summary strip
  statTotal: document.getElementById('stat-total'),
  statQualified: document.getElementById('stat-qualified'),
  statExported: document.getElementById('stat-exported'),
  statSynced: document.getElementById('stat-synced'),

  // Research controls
  nicheInput: document.getElementById('niche-input'),
  presetChips: Array.from(document.querySelectorAll('[data-niche-preset]')),
  keywordChips: document.getElementById('keyword-chips'),
  keywordInput: document.getElementById('keyword-input'),
  addKeywordBtn: document.getElementById('add-keyword-btn'),
  discoveryLimit: document.getElementById('discovery-limit'),
  runDiscoveryBtn: document.getElementById('run-discovery-btn'),
  runDiscoveryLabel: document.getElementById('run-discovery-label'),
  reloadLeadsBtn: document.getElementById('reload-leads-btn'),
  addLeadBtn: document.getElementById('add-lead-btn'),

  // Discovery status & log
  discoveryStatusBar: document.getElementById('discovery-status-bar'),
  discoveryStatusDot: document.getElementById('discovery-status-dot'),
  discoveryStatusText: document.getElementById('discovery-status-text'),
  toggleLogBtn: document.getElementById('toggle-log-btn'),
  discoveryLog: document.getElementById('discovery-log'),
  logVerifiedCount: document.getElementById('log-verified-count'),
  logSkippedCount: document.getElementById('log-skipped-count'),
  logVerifiedList: document.getElementById('log-verified-list'),
  logSkippedList: document.getElementById('log-skipped-list'),

  // Table & filters
  searchInput: document.getElementById('search-input'),
  nicheFilter: document.getElementById('niche-filter'),
  statusFilter: document.getElementById('status-filter'),
  resultsCounter: document.getElementById('results-counter'),
  leadsTable: document.getElementById('leads-table'),
  leadsTbody: document.getElementById('leads-tbody'),
  emptyState: document.getElementById('empty-state'),
  noMatchesState: document.getElementById('no-matches-state'),
  emptyRunBtn: document.getElementById('empty-run-btn'),
  emptyAddBtn: document.getElementById('empty-add-btn'),
  clearFiltersBtn: document.getElementById('clear-filters-btn'),
  footerSkippedSummary: document.getElementById('footer-skipped-summary'),

  // Modal
  addLeadModal: document.getElementById('add-lead-modal'),
  closeModalBtn: document.getElementById('close-modal-btn'),
  cancelModalBtn: document.getElementById('cancel-modal-btn'),
  addLeadForm: document.getElementById('add-lead-form'),
  manualNiche: document.getElementById('manual-niche'),
  manualDomain: document.getElementById('manual-domain'),

  // Toasts
  toastRegion: document.getElementById('toast-region'),
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(url, fallback = '#') {
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) {
    return trimmed;
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return `mailto:${trimmed}`;
  }
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

function formatDisplayUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url.includes('://') ? url : `https://${url}`);
    const host = parsed.hostname.replace(/^www\./, '');
    const pathPart = parsed.pathname === '/' ? '' : parsed.pathname;
    const display = `${host}${pathPart}${parsed.search}`;
    return display.length > 52 ? `${display.slice(0, 50)}…` : display;
  } catch {
    return url.length > 52 ? `${url.slice(0, 50)}…` : url;
  }
}

function formatTimestamp(isoString) {
  if (!isoString) return 'Not synced yet';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Not synced yet';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function showToast(message, variant = 'default') {
  const toast = document.createElement('div');
  toast.className = `toast ${variant === 'error' ? 'toast-error' : variant === 'success' ? 'toast-success' : ''}`;
  toast.textContent = message;
  els.toastRegion.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    toast.style.transition = 'opacity 160ms ease, transform 160ms ease';
    window.setTimeout(() => toast.remove(), 180);
  }, 3200);
}

async function copyText(text) {
  if (!text) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function csvEscape(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildQualifiedCsv(leads) {
  const headers = [
    'Domain',
    'Niche Category',
    'Guest Post Page URL',
    'Submission Rules / Word Count Summary',
    'Public Contact',
    'Contact Type',
    'Status',
    'Verified At',
    'Notes',
  ];

  const rows = leads.map((lead) => {
    const rulesSummary = [
      lead.wordCount ? `[${lead.wordCount}]` : '',
      lead.submissionRules || '',
    ]
      .filter(Boolean)
      .join(' ');

    return [
      lead.domain || '',
      lead.niche || '',
      lead.guestPostUrl || '',
      rulesSummary,
      lead.contact || '',
      lead.contactType || '',
      lead.status || '',
      lead.verifiedAt || '',
      lead.verificationNotes || '',
    ]
      .map(csvEscape)
      .join(',');
  });

  return `${headers.map(csvEscape).join(',')}\r\n${rows.join('\r\n')}\r\n`;
}

function syncPresetChips() {
  const current = els.nicheInput.value.trim().toLowerCase();
  for (const chip of els.presetChips) {
    const preset = (chip.dataset.nichePreset || '').toLowerCase();
    chip.classList.toggle('is-active', preset === current);
  }
}

function renderKeywordChips() {
  els.keywordChips.innerHTML = '';
  for (const phrase of state.keywords) {
    const chip = document.createElement('span');
    chip.className = 'keyword-chip';

    const label = document.createElement('span');
    label.textContent = phrase;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'keyword-remove';
    removeBtn.setAttribute('aria-label', `Remove keyword ${phrase}`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      state.keywords = state.keywords.filter((k) => k !== phrase);
      renderKeywordChips();
    });

    chip.append(label, removeBtn);
    els.keywordChips.appendChild(chip);
  }
}

function addKeywordFromInput() {
  const raw = els.keywordInput.value.trim();
  if (!raw) return;
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const exists = state.keywords.some((k) => k.toLowerCase() === part.toLowerCase());
    if (!exists) {
      state.keywords.push(part);
    }
  }
  els.keywordInput.value = '';
  renderKeywordChips();
}

function renderSummary() {
  const total = state.leads.length;
  const qualified = state.leads.filter((l) => l.status === 'Qualified').length;
  const exported = state.leads.filter((l) => l.status === 'Exported').length;

  els.statTotal.textContent = String(total);
  els.statQualified.textContent = String(qualified);
  els.statExported.textContent = String(exported);
  els.statSynced.textContent = formatTimestamp(state.meta?.updatedAt);

  els.exportCsvLabel.textContent = `Export Qualified CSV (${qualified})`;
  els.footerSkippedSummary.textContent = `${state.skipped.length} skipped candidate${
    state.skipped.length === 1 ? '' : 's'
  } logged`;
}

function renderNicheFilterOptions() {
  const currentSelection = els.nicheFilter.value || 'All';
  const uniqueNiches = new Set(PRESET_NICHES);
  for (const lead of state.leads) {
    if (lead.niche) uniqueNiches.add(lead.niche);
  }

  els.nicheFilter.innerHTML = '<option value="All">All Niches</option>';
  for (const niche of uniqueNiches) {
    const opt = document.createElement('option');
    opt.value = niche;
    opt.textContent = niche;
    els.nicheFilter.appendChild(opt);
  }

  if (currentSelection === 'All' || uniqueNiches.has(currentSelection)) {
    els.nicheFilter.value = currentSelection;
  } else {
    els.nicheFilter.value = 'All';
  }
}

function renderDiscoveryLog() {
  const last = state.meta?.lastDiscovery;
  const verifiedItems =
    state.lastRunDiscovered.length > 0 ? state.lastRunDiscovered : state.leads;
  const skippedItems =
    state.lastRunSkipped.length > 0 ? state.lastRunSkipped : state.skipped;

  if (!last && skippedItems.length === 0 && !state.isDiscovering) {
    els.discoveryStatusBar.hidden = true;
    els.discoveryLog.hidden = true;
    return;
  }

  els.discoveryStatusBar.hidden = false;

  if (!state.isDiscovering && last) {
    els.discoveryStatusDot.className = 'status-indicator';
    const timeLabel = formatTimestamp(last.completedAt);
    els.discoveryStatusText.textContent =
      `Last discovery (${last.niche}): ${last.verifiedCount} verified, ${last.skippedCount} skipped · ${timeLabel}`;
  } else if (!state.isDiscovering && skippedItems.length > 0) {
    els.discoveryStatusDot.className = 'status-indicator';
    els.discoveryStatusText.textContent =
      `${state.leads.length} verified leads loaded · ${skippedItems.length} skipped candidates recorded`;
  }

  els.logVerifiedCount.textContent = String(verifiedItems.length);
  els.logSkippedCount.textContent = String(skippedItems.length);

  if (verifiedItems.length === 0) {
    els.logVerifiedList.innerHTML = '<li class="log-empty">No verified targets in this pass.</li>';
  } else {
    els.logVerifiedList.innerHTML = verifiedItems
      .map(
        (item) => `
          <li class="log-item">
            <div class="log-item-head">
              <span class="log-domain">${escapeHtml(item.domain)}</span>
              <span class="log-meta">${escapeHtml(item.niche || '')}</span>
            </div>
            <span class="log-meta">${escapeHtml(
              item.verificationNotes || item.wordCount || 'Verified guidelines & contact'
            )}</span>
          </li>`
      )
      .join('');
  }

  if (skippedItems.length === 0) {
    els.logSkippedList.innerHTML = '<li class="log-empty">No skipped candidates recorded.</li>';
  } else {
    els.logSkippedList.innerHTML = skippedItems
      .map(
        (item) => `
          <li class="log-item">
            <div class="log-item-head">
              <span class="log-domain">${escapeHtml(item.domain || 'unknown')}</span>
              <span class="log-meta">${escapeHtml(item.niche || '')}</span>
            </div>
            <span class="log-meta">${escapeHtml(item.reason || 'Skipped')}</span>
          </li>`
      )
      .join('');
  }

  els.discoveryLog.hidden = !state.logExpanded;
  els.toggleLogBtn.setAttribute('aria-expanded', String(state.logExpanded));
  els.toggleLogBtn.textContent = state.logExpanded
    ? 'Hide verification log'
    : 'Show verification log';
}

function getFilteredLeads() {
  const query = els.searchInput.value.trim().toLowerCase();
  const niche = els.nicheFilter.value;
  const status = els.statusFilter.value;

  return state.leads.filter((lead) => {
    if (niche && niche !== 'All' && lead.niche !== niche) return false;
    if (status && status !== 'All' && lead.status !== status) return false;
    if (!query) return true;

    const haystack = [
      lead.domain,
      lead.siteName,
      lead.niche,
      lead.guestPostUrl,
      lead.submissionRules,
      lead.wordCount,
      lead.contact,
      lead.matchedKeyword,
      lead.verificationNotes,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return haystack.includes(query);
  });
}

function statusClassName(status) {
  if (status === 'Qualified') return 'status-qualified';
  if (status === 'Exported') return 'status-exported';
  return 'status-new';
}

function buildLeadRow(lead) {
  const tr = document.createElement('tr');
  tr.dataset.leadId = lead.id;

  const isEmail =
    lead.contactType === 'email' ||
    (typeof lead.contact === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.contact.trim()));
  const contactHref = lead.contact
    ? isEmail
      ? `mailto:${lead.contact.trim()}`
      : safeHref(lead.contact)
    : '';
  const contactDisplay = lead.contact
    ? isEmail
      ? lead.contact.trim()
      : formatDisplayUrl(lead.contact)
    : '';

  const extIconSvg = `<svg class="icon-ext" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6.5 3.5h6v6M12.5 3.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const copyIconSvg = `<svg class="icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5.5" y="5.5" width="7" height="7" rx="1.4" stroke="currentColor" stroke-width="1.3"/><path d="M3.5 10.5v-6a1 1 0 011-1h6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
  const trashIconSvg = `<svg class="icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 4.5h9M6.2 4.5V3.4a.9.9 0 01.9-.9h1.8a.9.9 0 01.9.9v1.1M5 4.5l.5 8a1 1 0 001 .9h3a1 1 0 001-.9l.5-8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  tr.innerHTML = `
    <td data-label="Domain">
      <div class="domain-cell">
        <a class="domain-link" href="${escapeHtml(safeHref(`https://${lead.domain}`))}" target="_blank" rel="noopener noreferrer">
          ${escapeHtml(lead.domain)}
        </a>
        ${
          lead.siteName && lead.siteName.toLowerCase() !== lead.domain.toLowerCase()
            ? `<span class="site-name">${escapeHtml(lead.siteName)}</span>`
            : ''
        }
        ${
          lead.verificationNotes
            ? `<span class="lead-note-hint" title="${escapeHtml(lead.verificationNotes)}">${escapeHtml(
                lead.verificationNotes.length > 90
                  ? `${lead.verificationNotes.slice(0, 88)}…`
                  : lead.verificationNotes
              )}</span>`
            : ''
        }
      </div>
    </td>

    <td data-label="Niche Category">
      <span class="niche-badge">${escapeHtml(lead.niche || 'Uncategorized')}</span>
    </td>

    <td data-label="Guest Post Page URL">
      <div class="url-cell">
        <a class="page-url-link" href="${escapeHtml(safeHref(lead.guestPostUrl))}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(lead.guestPostUrl)}">
          <span>${escapeHtml(formatDisplayUrl(lead.guestPostUrl))}</span>
          ${extIconSvg}
        </a>
        ${
          lead.matchedKeyword
            ? `<span class="keyword-pill">${escapeHtml(lead.matchedKeyword)}</span>`
            : ''
        }
      </div>
    </td>

    <td data-label="Submission Rules / Word Count">
      <div class="rules-cell">
        ${
          lead.wordCount
            ? `<span class="wordcount-chip">${escapeHtml(lead.wordCount)}</span>`
            : ''
        }
        <p class="rules-text">${escapeHtml(
          lead.submissionRules || 'See submission page for editorial rules.'
        )}</p>
      </div>
    </td>

    <td data-label="Public Contact">
      <div class="contact-cell">
        ${
          lead.contact
            ? `
              <a class="contact-link" href="${escapeHtml(contactHref)}" ${
                isEmail ? '' : 'target="_blank" rel="noopener noreferrer"'
              } title="${escapeHtml(lead.contact)}">
                ${escapeHtml(contactDisplay)}
              </a>
              <span class="contact-type-tag">${isEmail ? 'Public Email' : 'Submission / Contact Form'}</span>
              <button type="button" class="copy-btn" data-copy-value="${escapeHtml(lead.contact)}">
                ${copyIconSvg}
                <span>Copy</span>
              </button>
            `
            : '<span class="contact-missing">Contact via submission page</span>'
        }
      </div>
    </td>

    <td data-label="Status">
      <div class="status-cell">
        <select
          class="status-select ${statusClassName(lead.status)}"
          data-lead-id="${escapeHtml(lead.id)}"
          aria-label="Status for ${escapeHtml(lead.domain)}"
        >
          <option value="New" ${lead.status === 'New' ? 'selected' : ''}>New</option>
          <option value="Qualified" ${lead.status === 'Qualified' ? 'selected' : ''}>Qualified</option>
          <option value="Exported" ${lead.status === 'Exported' ? 'selected' : ''}>Exported</option>
        </select>
        <button
          type="button"
          class="icon-btn delete-lead-btn"
          data-delete-id="${escapeHtml(lead.id)}"
          data-delete-domain="${escapeHtml(lead.domain)}"
          title="Delete lead"
          aria-label="Delete ${escapeHtml(lead.domain)}"
        >
          ${trashIconSvg}
        </button>
      </div>
    </td>
  `;

  return tr;
}

function renderTable() {
  const filtered = getFilteredLeads();
  const total = state.leads.length;

  els.resultsCounter.textContent =
    filtered.length === total
      ? `${total} lead${total === 1 ? '' : 's'}`
      : `${filtered.length} of ${total} leads`;

  els.leadsTbody.innerHTML = '';

  if (total === 0) {
    els.leadsTable.hidden = true;
    els.emptyState.hidden = false;
    els.noMatchesState.hidden = true;
    return;
  }

  if (filtered.length === 0) {
    els.leadsTable.hidden = true;
    els.emptyState.hidden = true;
    els.noMatchesState.hidden = false;
    return;
  }

  els.leadsTable.hidden = false;
  els.emptyState.hidden = true;
  els.noMatchesState.hidden = true;

  const frag = document.createDocumentFragment();
  for (const lead of filtered) {
    frag.appendChild(buildLeadRow(lead));
  }
  els.leadsTbody.appendChild(frag);
}

function applyStoreData(data) {
  state.meta = data?.meta || { updatedAt: null, lastDiscovery: null };
  state.leads = Array.isArray(data?.leads) ? data.leads : [];
  state.skipped = Array.isArray(data?.skipped) ? data.skipped : [];

  renderSummary();
  renderNicheFilterOptions();
  renderDiscoveryLog();
  renderTable();
}

async function fetchLeads({ announce = false } = {}) {
  try {
    const res = await fetch('/api/leads', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    applyStoreData(data);
    if (announce) {
      showToast(`Reloaded ${state.leads.length} leads from leads.json`, 'success');
    }
  } catch (err) {
    showToast(`Failed to load leads.json: ${err.message}`, 'error');
  }
}

async function handleRunDiscovery() {
  if (state.isDiscovering) return;

  // Absorb any typed keyword not yet committed
  if (els.keywordInput.value.trim()) {
    addKeywordFromInput();
  }

  const niche = els.nicheInput.value.trim() || 'AI Tools & Workflows';
  const keywords = state.keywords.length > 0 ? [...state.keywords] : [...DEFAULT_KEYWORDS];
  const limit = Number.parseInt(els.discoveryLimit.value, 10) || 5;

  state.isDiscovering = true;
  els.runDiscoveryBtn.disabled = true;
  els.runDiscoveryBtn.classList.add('is-loading');
  els.runDiscoveryLabel.textContent = 'Verifying…';

  els.discoveryStatusBar.hidden = false;
  els.discoveryStatusDot.className = 'status-indicator is-running';
  els.discoveryStatusText.textContent = `Running discovery pass for "${niche}" (up to ${limit} sites)…`;

  try {
    const res = await fetch('/api/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ niche, keywords, limit }),
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || `HTTP ${res.status}`);
    }

    state.lastRunDiscovered = payload.discovered || [];
    state.lastRunSkipped = payload.skipped || [];
    state.logExpanded = true;

    if (payload.data) {
      applyStoreData(payload.data);
    } else {
      await fetchLeads();
    }

    const s = payload.summary;
    showToast(
      `Discovery complete: ${s.verifiedCount} verified, ${s.skippedCount} skipped for ${s.niche}`,
      'success'
    );
  } catch (err) {
    els.discoveryStatusDot.className = 'status-indicator is-error';
    els.discoveryStatusText.textContent = `Discovery error: ${err.message}`;
    showToast(`Discovery failed: ${err.message}`, 'error');
  } finally {
    state.isDiscovering = false;
    els.runDiscoveryBtn.disabled = false;
    els.runDiscoveryBtn.classList.remove('is-loading');
    els.runDiscoveryLabel.textContent = 'Run Discovery Pass';
    renderDiscoveryLog();
  }
}

async function handleStatusChange(selectEl) {
  const leadId = selectEl.dataset.leadId;
  const nextStatus = selectEl.value;
  const lead = state.leads.find((l) => l.id === leadId);
  if (!lead) return;

  const prevStatus = lead.status;
  lead.status = nextStatus;
  selectEl.className = `status-select ${statusClassName(nextStatus)}`;
  renderSummary();

  try {
    const res = await fetch(`/api/leads/${encodeURIComponent(leadId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || `HTTP ${res.status}`);
    }
    if (payload.data) {
      applyStoreData(payload.data);
    }
    showToast(`${lead.domain} marked ${nextStatus}`, 'success');
  } catch (err) {
    lead.status = prevStatus;
    selectEl.value = prevStatus;
    selectEl.className = `status-select ${statusClassName(prevStatus)}`;
    renderSummary();
    showToast(`Failed to update status: ${err.message}`, 'error');
  }
}

async function handleDeleteLead(leadId, domain) {
  try {
    const res = await fetch(`/api/leads/${encodeURIComponent(leadId)}`, {
      method: 'DELETE',
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || `HTTP ${res.status}`);
    }
    if (payload.data) {
      applyStoreData(payload.data);
    } else {
      await fetchLeads();
    }
    showToast(`Removed ${domain} from leads.json`);
  } catch (err) {
    showToast(`Failed to delete lead: ${err.message}`, 'error');
  }
}

async function handleExportCsv() {
  const qualified = state.leads.filter((l) => l.status === 'Qualified');
  if (qualified.length === 0) {
    showToast('No Qualified leads to export yet. Mark leads as Qualified first.', 'error');
    return;
  }

  const csvContent = buildQualifiedCsv(qualified);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `gbob-qualified-leads-${dateStamp}.csv`;

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);

  if (els.markExportedCheckbox.checked) {
    try {
      let lastData = null;
      for (const lead of qualified) {
        const res = await fetch(`/api/leads/${encodeURIComponent(lead.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'Exported' }),
        });
        const payload = await res.json();
        if (res.ok && payload.data) lastData = payload.data;
      }
      if (lastData) {
        applyStoreData(lastData);
      } else {
        await fetchLeads();
      }
      showToast(
        `Exported ${qualified.length} leads to ${filename} and marked as Exported`,
        'success'
      );
    } catch (err) {
      showToast(`CSV downloaded, but status update failed: ${err.message}`, 'error');
    }
  } else {
    showToast(`Exported ${qualified.length} qualified leads to ${filename}`, 'success');
  }
}

function openAddModal() {
  els.manualNiche.value = els.nicheInput.value.trim() || 'AI Tools & Workflows';
  els.addLeadModal.hidden = false;
  els.manualDomain.focus();
}

function closeAddModal() {
  els.addLeadModal.hidden = true;
  els.addLeadForm.reset();
}

async function handleManualLeadSubmit(event) {
  event.preventDefault();
  const formData = new FormData(els.addLeadForm);
  const contact = String(formData.get('contact') || '').trim();
  const leadPayload = {
    domain: String(formData.get('domain') || '').trim(),
    siteName: String(formData.get('siteName') || '').trim(),
    niche: String(formData.get('niche') || '').trim(),
    guestPostUrl: String(formData.get('guestPostUrl') || '').trim(),
    wordCount: String(formData.get('wordCount') || '').trim(),
    submissionRules: String(formData.get('submissionRules') || '').trim(),
    contact,
    contactType: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? 'email' : 'form',
    status: String(formData.get('status') || 'Qualified'),
    verificationNotes: String(formData.get('verificationNotes') || '').trim(),
    source: 'manual',
  };

  try {
    const res = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(leadPayload),
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || `HTTP ${res.status}`);
    }
    if (payload.data) {
      applyStoreData(payload.data);
    } else {
      await fetchLeads();
    }
    closeAddModal();
    showToast(`Saved ${leadPayload.domain} to leads.json`, 'success');
  } catch (err) {
    showToast(`Could not save lead: ${err.message}`, 'error');
  }
}

function bindEvents() {
  // Niche presets & input
  els.presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      els.nicheInput.value = chip.dataset.nichePreset || '';
      syncPresetChips();
    });
  });

  els.nicheInput.addEventListener('input', syncPresetChips);

  // Keyword tag editor
  els.addKeywordBtn.addEventListener('click', addKeywordFromInput);
  els.keywordInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addKeywordFromInput();
    } else if (
      event.key === 'Backspace' &&
      !els.keywordInput.value &&
      state.keywords.length > 0
    ) {
      state.keywords.pop();
      renderKeywordChips();
    }
  });

  // Discovery & reload
  els.runDiscoveryBtn.addEventListener('click', handleRunDiscovery);
  els.emptyRunBtn.addEventListener('click', handleRunDiscovery);
  els.reloadLeadsBtn.addEventListener('click', () => fetchLeads({ announce: true }));

  // Collapsible log toggle
  els.toggleLogBtn.addEventListener('click', () => {
    state.logExpanded = !state.logExpanded;
    renderDiscoveryLog();
  });

  // Export CSV
  els.exportCsvBtn.addEventListener('click', handleExportCsv);

  // Filters
  els.searchInput.addEventListener('input', renderTable);
  els.nicheFilter.addEventListener('change', renderTable);
  els.statusFilter.addEventListener('change', renderTable);
  els.clearFiltersBtn.addEventListener('click', () => {
    els.searchInput.value = '';
    els.nicheFilter.value = 'All';
    els.statusFilter.value = 'All';
    renderTable();
  });

  // Delegated table interactions (copy, status select, delete)
  els.leadsTbody.addEventListener('click', async (event) => {
    const copyBtn = event.target.closest('.copy-btn');
    if (copyBtn) {
      const value = copyBtn.dataset.copyValue || '';
      const ok = await copyText(value);
      showToast(ok ? `Copied ${value}` : 'Unable to copy to clipboard', ok ? 'success' : 'error');
      return;
    }

    const deleteBtn = event.target.closest('.delete-lead-btn');
    if (deleteBtn) {
      const id = deleteBtn.dataset.deleteId;
      const domain = deleteBtn.dataset.deleteDomain || id;
      if (id) handleDeleteLead(id, domain);
    }
  });

  els.leadsTbody.addEventListener('change', (event) => {
    const statusSelect = event.target.closest('.status-select');
    if (statusSelect) {
      handleStatusChange(statusSelect);
    }
  });

  // Modal controls
  els.addLeadBtn.addEventListener('click', openAddModal);
  els.emptyAddBtn.addEventListener('click', openAddModal);
  els.closeModalBtn.addEventListener('click', closeAddModal);
  els.cancelModalBtn.addEventListener('click', closeAddModal);
  els.addLeadModal.addEventListener('click', (event) => {
    if (event.target === els.addLeadModal) closeAddModal();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !els.addLeadModal.hidden) {
      closeAddModal();
    }
  });
  els.addLeadForm.addEventListener('submit', handleManualLeadSubmit);
}

function init() {
  syncPresetChips();
  renderKeywordChips();
  bindEvents();
  fetchLeads();
}

init();
