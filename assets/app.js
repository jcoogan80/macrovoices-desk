// ---------- tiny markdown-ish renderer (subset: ### headings, **bold**, paragraphs) ----------
function renderBody(md) {
  if (!md) return '';
  const lines = md.split('\n');
  let html = '';
  let para = [];

  function flushPara() {
    if (para.length) {
      const text = para.join(' ').trim();
      if (text) html += `<p>${inline(text)}</p>`;
      para = [];
    }
  }
  function inline(t) {
    return t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (line === '' || line === '---') { flushPara(); continue; }
    if (line.startsWith('### ')) {
      flushPara();
      html += `<h3>${inline(line.slice(4))}</h3>`;
    } else if (line.startsWith('*Note:') || line.startsWith('*This')) {
      flushPara();
      html += `<p class="note-line"><em>${inline(line.replace(/^\*|\*$/g, ''))}</em></p>`;
    } else {
      para.push(line);
    }
  }
  flushPara();
  return html;
}

// ---------- data ----------
let EPISODES = [];
let TRADES = [];
let HWGH = [];   // How We Got Here with NLW (weekly history podcast), newest last
let ALLIN = [];  // All-In with Chamath, Jason, Sacks & Friedberg (weekly besties episodes)

async function loadData() {
  if (EPISODES.length && TRADES.length) return;
  const [epRes, trRes, hwRes, aiRes] = await Promise.all([
    fetch('data/episodes.json'),
    fetch('data/trades.json'),
    fetch('data/hwgh.json').catch(() => null),
    fetch('data/allin.json').catch(() => null)
  ]);
  EPISODES = await epRes.json();
  TRADES = await trRes.json();
  HWGH = hwRes && hwRes.ok ? await hwRes.json() : [];
  ALLIN = aiRes && aiRes.ok ? await aiRes.json() : [];
}

// ---------- helpers ----------
function fmtDate(iso) {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function pctClass(pct) { return pct >= 0 ? 'up' : 'down'; }
function pctStr(pct) { return (pct >= 0 ? '+' : '') + pct.toFixed(1) + '%'; }

function tradeForEpisode(epNum) {
  return TRADES.find(t => t.episode === epNum);
}

// Some weeks' picks have more than one leg tracked separately (e.g. EP 561: SMH + XLE).
function tradesForEpisode(epNum) {
  return TRADES.filter(t => t.episode === epNum);
}

// ---------- trade lifecycle (open/closed) & payoff-based P&L ----------
// payoff(), isTradeClosed(), checkpointOnOrBefore(), daysUntil() come from assets/payoff.js.
function todayISODate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tradeMetrics(t) {
  const todayISO = todayISODate();
  const closed = isTradeClosed(t, todayISO);

  if (!closed) {
    let closesLabel = null;
    if (t.expirationDate) {
      const n = daysUntil(t.expirationDate, todayISO);
      closesLabel = n <= 0
        ? 'Closes today'
        : `Closes in ${n} day${n === 1 ? '' : 's'} (${fmtDate(t.expirationDate)})`;
    }
    return {
      closed: false,
      pct: t.changePct,
      pctSuffix: 'since entry',
      closesLabel,
      chartCheckpoints: t.checkpoints,
    };
  }

  const atExpiry = checkpointOnOrBefore(t.checkpoints, t.expirationDate) || t.checkpoints[t.checkpoints.length - 1];
  const finalPnL = payoff(t.legs, t.netCostBasis, atExpiry.price);
  const finalPnLPct = (finalPnL / t.netCostBasis) * 100;
  const chartCheckpoints = t.checkpoints.filter(c => c.date <= t.expirationDate);

  return {
    closed: true,
    pct: finalPnLPct,
    pctSuffix: 'final P&L',
    closesLabel: null,
    chartCheckpoints,
    finalPnL,
    finalPnLPct,
    atExpiry,
  };
}

function statusBadge(closed) {
  return `<span class="status-badge ${closed ? 'closed' : 'open'}">${closed ? 'Closed' : 'Open'}</span>`;
}

// ---------- ticker tape ----------
function renderTape() {
  const items = TRADES.map(t => {
    const m = tradeMetrics(t);
    const cls = pctClass(m.pct);
    return `<span class="tape-item"><span class="tk">${t.ticker}</span><span class="val ${cls}">${pctStr(m.pct)}</span></span>`;
  }).join('');
  document.getElementById('tape').innerHTML = items;
  document.getElementById('tape2').innerHTML = items;
}

// ---------- views ----------
function viewEpisodeList() {
  // Newest episode first.
  const rows = [...EPISODES].sort((a, b) => b.episode - a.episode).map(ep => {
    const epTrades = tradesForEpisode(ep.episode);
    const chip = epTrades.length
      ? epTrades.map(trade => { const m = tradeMetrics(trade); return `<span class="ep-trade-chip"><span class="tk">${trade.ticker}</span> <span class="${pctClass(m.pct)}" style="color:inherit">${pctStr(m.pct)}</span></span>`; }).join(' ')
      : `<span class="ep-trade-chip">no trade logged</span>`;
    return `
      <a class="ep-row" href="#/episode/${ep.episode}">
        <span class="ep-num">${ep.episode}</span>
        <span class="ep-info">
          <span class="ep-guest">${ep.guest}</span>
          <span class="ep-role">${ep.guestRole || ''}</span>
        </span>
        <span class="ep-date">${ep.recorded.replace(/\s*\(.*\)$/, '')}</span>
        ${chip}
      </a>`;
  }).join('');

  return `
    <div class="page-head">
      <span class="page-eyebrow">Episode log</span>
      <h1 class="page-title">MacroVoices, tracked weekly</h1>
      <p class="page-desc">Every episode's feature interview, market desk read, and "Where's the Trade" pick — click through for the full writeup, or jump straight to the trade tracker.</p>
    </div>
    <div class="ep-list">${rows}</div>
  `;
}

// Slide decks / guest pieces / transcript published by MacroVoices for this episode.
// Links point at macrovoices.com (files are not re-hosted here).
function renderDownloads(ep) {
  const dl = ep.downloads || [];
  if (!dl.length) return '';
  const icon = k => k === 'deck' ? 'Slide deck' : k === 'transcript' ? 'Transcript' : k === 'audio' ? 'Audio' : k === 'chat' ? 'Claude chat' : 'Download';
  return `
    <div class="card downloads-card">
      <span class="card-label">Slides &amp; downloads</span>
      <ul class="downloads-list">
        ${dl.map(d => `<li><a href="${d.url}" target="_blank" rel="noopener"><span class="dl-kind dl-${d.kind || 'file'}">${icon(d.kind)}</span>${d.label} <span class="dl-ext">${d.kind === 'chat' ? 'Link' : 'PDF'} ↗</span></a></li>`).join('')}
      </ul>
    </div>`;
}

function viewEpisodeDetail(epNum) {
  const ep = EPISODES.find(e => e.episode === epNum);
  if (!ep) return `<p>Episode not found.</p>`;
  const epTrades = tradesForEpisode(epNum);

  const tickerLine = trade => {
    const m = tradeMetrics(trade);
    return `
      <div class="trade-ticker-line">
        <span class="trade-ticker-badge">${trade.ticker}</span>
        ${statusBadge(m.closed)}
        <span class="trade-change ${pctClass(m.pct)}">${pctStr(m.pct)} ${m.pctSuffix}</span>
        ${m.closesLabel ? `<span class="trade-closes-label">${m.closesLabel}</span>` : ''}
        <a href="#/trades" style="margin-left:auto; font-family: var(--mono); font-size: 12.5px; color: var(--ink-dim);">View on trade tracker →</a>
      </div>`;
  };
  const tradeCardHtml = epTrades.length ? `
    <div class="card trade-card">
      <span class="card-label">Where's the trade</span>
      ${epTrades.map(tickerLine).join('')}
      ${renderBody(ep.tradeBody)}
    </div>
  ` : `
    <div class="card">
      <span class="card-label">Where's the trade</span>
      <p>No official trade-of-the-week recommendation is available for this episode.</p>
    </div>
  `;

  return `
    <a class="back-link" href="#/episodes">← All episodes</a>
    <div class="ep-detail-head">
      <span class="ep-detail-num">EP ${ep.episode}</span>
      <h1 class="ep-detail-title">${ep.guest}</h1>
    </div>
    <div class="ep-detail-meta">
      ${ep.guestRole ? ep.guestRole + '<span class="sep">·</span>' : ''}${ep.hosts}<span class="sep">·</span>Recorded ${ep.recorded}
    </div>

    ${renderDownloads(ep)}

    <div class="card">
      <span class="card-label">Feature interview${ep.interviewTitle ? ': ' + ep.interviewTitle.replace(/^Feature Interview:\s*/, '') : ''}</span>
      ${renderBody(ep.interviewBody)}
    </div>

    <div class="card">
      <span class="card-label">Market desk</span>
      ${renderBody(ep.marketDeskBody)}
    </div>

    ${tradeCardHtml}
  `;
}

let chartInstance = null;
// Selection key is episode + ticker: the same ticker can recur across episodes (XLE: EP 540 and 561).
let selectedTicker = null;
const tradeKey = t => `${t.episode}-${t.ticker}`;

function viewTrades() {
  // Newest trades first (same-episode legs keep their order, e.g. SMH then XLE).
  const byNewest = [...TRADES].sort((a, b) => b.episode - a.episode);
  selectedTicker = selectedTicker || tradeKey(byNewest[0]);

  const stats = byNewest.map(t => {
    const m = tradeMetrics(t);
    return `
    <div class="mini-stat ${tradeKey(t) === selectedTicker ? 'selected' : ''}" data-ticker="${tradeKey(t)}" tabindex="0" role="button">
      <span class="tk">${t.ticker}</span>
      <span class="chg ${pctClass(m.pct)}">${pctStr(m.pct)}</span>
      <span class="ep">EP ${t.episode}</span>
    </div>
  `;
  }).join('');

  const tableRows = byNewest.map(t => {
    const m = tradeMetrics(t);
    return `
    <tr>
      <td class="tk-cell">${t.ticker}<br><span style="font-weight:400;color:var(--ink-faint);font-size:12px;">${t.name}</span></td>
      <td><a class="ep-link" href="#/episode/${t.episode}">EP ${t.episode} →</a></td>
      <td>${statusBadge(m.closed)}</td>
      <td class="num-cell">${fmtDate(t.dateRec)}</td>
      <td class="num-cell">$${t.entryPrice.toFixed(2)}</td>
      <td class="num-cell">$${t.latestPrice.toFixed(2)}</td>
      <td class="chg-cell ${pctClass(m.pct)}" title="${m.closed ? 'Final P&L' : 'Change since entry'}">${pctStr(m.pct)}</td>
      <td class="structure-cell">${t.structure}</td>
    </tr>
  `;
  }).join('');

  return `
    <div class="page-head">
      <span class="page-eyebrow">Trade tracker</span>
      <h1 class="page-title">Trades of the Week</h1>
      <p class="page-desc">Every "Where's the Trade" pick, in one place. Click a ticker to see its performance since the entry date.</p>
    </div>

    <div class="trade-summary-grid" id="trade-stats">${stats}</div>

    <div class="chart-panel">
      <div class="chart-panel-head">
        <div>
          <div class="chart-panel-title-row">
            <span class="chart-panel-title" id="chart-title"></span>
            <span id="chart-status-badge"></span>
          </div>
          <div class="chart-panel-sub" id="chart-sub"></div>
          <div class="chart-panel-closes" id="chart-closes"></div>
        </div>
        <div class="chart-panel-stat">
          <div class="big" id="chart-big"></div>
          <div class="small" id="chart-small"></div>
        </div>
      </div>
      <div class="chart-canvas-wrap"><canvas id="perf-chart"></canvas></div>
      <div class="chart-note" id="chart-note"></div>
    </div>

    <div class="card" style="padding:0;">
      <div class="trade-table-wrap">
        <table class="trade-table">
          <thead>
            <tr>
              <th>Ticker</th><th>Episode</th><th>Status</th><th>Entry date</th><th>Entry</th><th>Latest</th><th>Change</th><th>Structure</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function drawChart() {
  const t = TRADES.find(x => tradeKey(x) === selectedTicker);
  if (!t) return;
  const m = tradeMetrics(t);

  document.getElementById('chart-title').textContent = `${t.ticker} — ${t.name}`;
  document.getElementById('chart-sub').textContent = `${t.structure}`;
  document.getElementById('chart-status-badge').innerHTML = statusBadge(m.closed);
  document.getElementById('chart-closes').textContent = m.closesLabel || '';

  const big = document.getElementById('chart-big');
  big.textContent = pctStr(m.pct);
  big.className = 'big ' + pctClass(m.pct);
  document.getElementById('chart-small').textContent = m.closed
    ? `$${m.finalPnL >= 0 ? '+' : ''}${m.finalPnL.toFixed(2)} at expiry ($${m.atExpiry.price.toFixed(2)} on ${fmtDate(t.expirationDate)})`
    : `$${t.entryPrice.toFixed(2)} → $${t.latestPrice.toFixed(2)}`;

  const dailyCount = m.chartCheckpoints.length - 1;   // checkpoints[0] is Entry
  document.getElementById('chart-note').textContent = m.closed
    ? `Closed at expiration (${fmtDate(t.expirationDate)}). Final P&L is the real options payoff of the ` +
      `full structure (net of premiums/entry cost) at the underlying's price nearest expiry — not the ` +
      `underlying's raw % move. Chart is capped at expiration; ${dailyCount} daily close${dailyCount === 1 ? '' : 's'} shown.`
    : `Plotted from the entry price plus ${dailyCount} daily close${dailyCount === 1 ? '' : 's'} ` +
      `(unadjusted end-of-day series).` +
      (t.direction === 'short'
        ? ' Bearish thesis — change is signed so a falling underlying reads as positive.'
        : '') +
      ` Change is the underlying's signed move, not position P&L — collars are capped and debit ` +
      `spreads don't track the underlying dollar-for-dollar, especially near strikes.`;

  const labels = m.chartCheckpoints.map(c => fmtDate(c.date));
  const data = m.chartCheckpoints.map(c => c.price);
  const isUp = m.pct >= 0;
  const lineColor = isUp ? '#3ecf8e' : '#f0655a';

  const canvas = document.getElementById('perf-chart');
  if (chartInstance) chartInstance.destroy();
  chartInstance = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: t.ticker,
        data,
        borderColor: lineColor,
        backgroundColor: isUp ? 'rgba(62,207,142,0.08)' : 'rgba(240,101,90,0.08)',
        borderWidth: 2.5,
        pointRadius: 5,
        pointBackgroundColor: lineColor,
        pointBorderColor: '#0b0e12',
        pointBorderWidth: 2,
        fill: true,
        tension: 0.15,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: 'index' },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#161b22',
          borderColor: '#232a34',
          borderWidth: 1,
          titleFont: { family: 'IBM Plex Mono' },
          bodyFont: { family: 'IBM Plex Mono' },
          callbacks: {
            label: (ctx) => `$${ctx.parsed.y.toFixed(2)}  (${m.chartCheckpoints[ctx.dataIndex].label})`
          }
        }
      },
      scales: {
        x: { grid: { color: '#1b212a' }, ticks: { color: '#8b96a5', font: { family: 'IBM Plex Mono', size: 11 } } },
        y: { grid: { color: '#1b212a' }, ticks: { color: '#8b96a5', font: { family: 'IBM Plex Mono', size: 11 } } }
      }
    }
  });
}

function bindTradeStatClicks() {
  document.querySelectorAll('.mini-stat').forEach(el => {
    el.addEventListener('click', () => {
      selectedTicker = el.dataset.ticker;
      document.querySelectorAll('.mini-stat').forEach(x => x.classList.remove('selected'));
      el.classList.add('selected');
      drawChart();
    });
    el.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') el.click();
    });
  });
}

// ---------- How We Got Here (NLW) ----------
function viewHwghList() {
  const rows = [...HWGH].sort((a, b) => b.episode - a.episode).map(ep => `
      <a class="ep-row" href="#/hwgh/${ep.episode}">
        <span class="ep-num">${ep.episode}</span>
        <span class="ep-info">
          <span class="ep-guest">${ep.title}</span>
          <span class="ep-role">${ep.bottomLine.split('. ')[0]}.</span>
        </span>
        <span class="ep-date">${fmtDate(ep.date)}</span>
        <span class="ep-trade-chip">Summary →</span>
      </a>`).join('');
  return `
    <div class="page-head">
      <span class="page-eyebrow">How We Got Here with NLW</span>
      <h1 class="page-title">The history behind the headlines</h1>
      <p class="page-desc">Nathaniel Whittemore's weekly podcast tracing today's biggest stories back through their history. A new episode posts each Sunday; summaries are added here and in the weekly MacroVoices email.</p>
    </div>
    <div class="ep-list">${rows || '<p>No episodes yet.</p>'}</div>
  `;
}

function viewHwghDetail(num) {
  const ep = HWGH.find(e => e.episode === num);
  if (!ep) return `<p>Episode not found.</p>`;
  return `
    <a class="back-link" href="#/hwgh">← All How We Got Here episodes</a>
    <div class="ep-detail-head">
      <span class="ep-detail-num">EP ${ep.episode}</span>
      <h1 class="ep-detail-title">${ep.title}</h1>
    </div>
    <div class="ep-detail-meta">How We Got Here with Nathaniel Whittemore<span class="sep">·</span>${fmtDate(ep.date)}</div>
    <div class="card downloads-card">
      <span class="card-label">Watch &amp; read</span>
      <ul class="downloads-list">
        <li><a href="${ep.watchUrl}" target="_blank" rel="noopener"><span class="dl-kind dl-audio">Episode</span>Watch or listen on Spotify <span class="dl-ext">Link ↗</span></a></li>
        <li><a href="${ep.essayUrl}" target="_blank" rel="noopener"><span class="dl-kind">Essay</span>Full essay, charts &amp; sources on howwegothere.com <span class="dl-ext">Link ↗</span></a></li>
      </ul>
    </div>
    <div class="card">
      <span class="card-label">Summary</span>
      ${renderBody('**Bottom line:** ' + ep.bottomLine + '\n\n' + ep.body)}
    </div>
  `;
}

// ---------- All-In (Chamath, Jason, Sacks & Friedberg) ----------
function viewAllinList() {
  const rows = [...ALLIN].sort((a, b) => b.episode - a.episode).map(ep => `
      <a class="ep-row" href="#/allin/${ep.episode}">
        <span class="ep-num">${ep.episode}</span>
        <span class="ep-info">
          <span class="ep-guest">${ep.title}</span>
          <span class="ep-role">${ep.hosts}</span>
        </span>
        <span class="ep-date">${fmtDate(ep.date)}</span>
        <span class="ep-trade-chip">Summary →</span>
      </a>`).join('');
  return `
    <div class="page-head">
      <span class="page-eyebrow">All-In Podcast</span>
      <h1 class="page-title">The besties, every week</h1>
      <p class="page-desc">Chamath Palihapitiya, Jason Calacanis, David Sacks and David Friedberg on markets, tech and politics. New episodes post Thursday or Friday; summaries are added here and in the weekly MacroVoices email.</p>
    </div>
    <div class="ep-list">${rows || '<p>No episodes yet.</p>'}</div>
  `;
}

function viewAllinDetail(num) {
  const ep = ALLIN.find(e => e.episode === num);
  if (!ep) return `<p>Episode not found.</p>`;
  const calls = (ep.calls || []).map(c => `<li>${c}</li>`).join('');
  return `
    <a class="back-link" href="#/allin">← All All-In episodes</a>
    <div class="ep-detail-head">
      <span class="ep-detail-num">E${ep.episode}</span>
      <h1 class="ep-detail-title">${ep.title}</h1>
    </div>
    <div class="ep-detail-meta">${ep.hosts}<span class="sep">·</span>${fmtDate(ep.date)}</div>
    <div class="card downloads-card">
      <span class="card-label">Watch &amp; read</span>
      <ul class="downloads-list">
        <li><a href="${ep.watchUrl}" target="_blank" rel="noopener"><span class="dl-kind dl-audio">Episode</span>Watch on YouTube <span class="dl-ext">Link ↗</span></a></li>
        ${ep.transcriptUrl ? `<li><a href="${ep.transcriptUrl}" target="_blank" rel="noopener"><span class="dl-kind dl-transcript">Transcript</span>Full transcript (HappyScribe) <span class="dl-ext">Link ↗</span></a></li>` : ''}
      </ul>
    </div>
    <div class="card">
      <span class="card-label">Summary</span>
      ${renderBody('**Bottom line:** ' + ep.bottomLine + '\n\n' + ep.body)}
    </div>
    ${calls ? `<div class="card trade-card">
      <span class="card-label">Market calls &amp; predictions</span>
      <ul class="calls-list">${calls}</ul>
    </div>` : ''}
  `;
}

// ---------- router ----------
async function render() {
  await loadData();
  renderTape();

  const hash = window.location.hash || '#/episodes';
  const app = document.getElementById('app');
  const navLinks = document.querySelectorAll('.main-nav a');

  let match;
  if ((match = hash.match(/^#\/episode\/(\d+)/))) {
    app.innerHTML = viewEpisodeDetail(parseInt(match[1], 10));
    navLinks.forEach(l => l.classList.remove('active'));
  } else if ((match = hash.match(/^#\/allin\/(\d+)/))) {
    app.innerHTML = viewAllinDetail(parseInt(match[1], 10));
    navLinks.forEach(l => l.classList.toggle('active', l.dataset.route === 'allin'));
  } else if (hash.startsWith('#/allin')) {
    app.innerHTML = viewAllinList();
    navLinks.forEach(l => l.classList.toggle('active', l.dataset.route === 'allin'));
  } else if ((match = hash.match(/^#\/hwgh\/(\d+)/))) {
    app.innerHTML = viewHwghDetail(parseInt(match[1], 10));
    navLinks.forEach(l => l.classList.toggle('active', l.dataset.route === 'hwgh'));
  } else if (hash.startsWith('#/hwgh')) {
    app.innerHTML = viewHwghList();
    navLinks.forEach(l => l.classList.toggle('active', l.dataset.route === 'hwgh'));
  } else if (hash.startsWith('#/trades')) {
    app.innerHTML = viewTrades();
    navLinks.forEach(l => l.classList.toggle('active', l.dataset.route === 'trades'));
    bindTradeStatClicks();
    drawChart();
  } else {
    app.innerHTML = viewEpisodeList();
    navLinks.forEach(l => l.classList.toggle('active', l.dataset.route === 'episodes'));
  }

  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

window.addEventListener('hashchange', render);
window.addEventListener('DOMContentLoaded', render);
