// ================================================================
// BYV CRM v2 — Build Your Vision (Netlify + Supabase)
// ================================================================
const { createClient } = supabase;
const sb = createClient(window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey);

let currentUser = null, currentProfile = null;
let profilesCache = {};

const STAGES = ['new','contacted','engaged','hot','won','lost'];
const CHANNELS = ['LinkedIn','Instagram','Facebook','Facebook Group','Email','Phone','WhatsApp','Other'];
const OFFERS = ['Blox Buys','Claude WP MCP','Both'];
const CAMPAIGNS = OFFERS; // alias — "Campaign" is how we talk about it in the UI
// Legacy 'WP MCP' is treated as 'Claude WP MCP' when matching
const normalizeCampaign = (v) => v === 'WP MCP' ? 'Claude WP MCP' : v;
const SOURCES = ['LinkedIn','Instagram','Facebook Group','Facebook','Google Search','Referral','Cold Email List','Other'];
const TOUCH_STATUSES = ['sent','seen','replied','positive','no_reply','rejected'];
const PRIORITIES = ['low','normal','high'];

// ---------- helpers ----------
const $  = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const h  = (s) => (s == null ? '' : String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
const today = () => new Date().toISOString().slice(0,10);
const daysAgo = (d) => Math.floor((new Date(today()) - new Date(d)) / 86400000);
function fmtDate(d) {
    if (!d) return '';
    const date = new Date(d);
    return date.toLocaleDateString('en-US', { month:'short', day:'numeric', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
function relTime(d) {
    if (!d) return '';
    const diff = Date.now() - new Date(d).getTime();
    const s = Math.floor(diff / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s/60)}m ago`;
    if (s < 86400) return `${Math.floor(s/3600)}h ago`;
    const days = Math.floor(s/86400);
    if (days < 7) return `${days}d ago`;
    return fmtDate(d);
}
const initials = (name) => (name || '?').split(' ').map(w=>w[0]).slice(0,2).join('').toUpperCase();

// ---------- auth ----------
// All team logins share the @buildyourvision.com domain, so users type only their name.
const LOGIN_DOMAIN = '@bloxbuyz.com';

$('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    let name = $('#login-email').value.trim().toLowerCase();
    if (!name) return;
    const email = name.includes('@') ? name : (name + LOGIN_DOMAIN);
    const password = $('#login-password').value;
    const err = $('#login-error');
    err.style.display = 'none';
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
        err.textContent = error.message.includes('Invalid') ? 'Wrong name or password.' : error.message;
        err.style.display = 'block'; return;
    }
    await onLogin(data.user);
});

$('#logout-btn').addEventListener('click', async (e) => {
    e.preventDefault();
    await sb.auth.signOut();
    location.reload();
});

async function onLogin(user) {
    currentUser = user;
    const { data: profile } = await sb.from('profiles').select('*').eq('id', user.id).single();
    if (!profile) {
        $('#login-error').textContent = 'No profile for this user. Check Supabase setup.';
        $('#login-error').style.display = 'block';
        return;
    }
    currentProfile = profile;
    const { data: all } = await sb.from('profiles').select('*');
    (all || []).forEach(p => profilesCache[p.id] = p);

    $('#login-screen').style.display = 'none';
    $('#app').style.display = 'flex';
    $('#user-avatar').textContent = initials(profile.full_name);
    $('#user-name').textContent = profile.full_name || profile.username;
    $('#user-role').textContent = profile.role === 'admin' ? 'Admin' : 'Team Member';
    if (profile.role !== 'admin') $$('.admin-only').forEach(el => el.style.display = 'none');
    await refreshCounts();
    navigateTo('dashboard');
}

// Nav
$$('.nav-item[data-view]').forEach(a => a.addEventListener('click', (e) => {
    e.preventDefault();
    navigateTo(a.dataset.view, a.dataset.channel || null);
}));
$('#add-lead-btn').addEventListener('click', () => openAddLeadModal());
$('#modal-close').addEventListener('click', closeModal);
$('#modal-overlay').addEventListener('click', (e) => { if (e.target === $('#modal-overlay')) closeModal(); });

// Mobile sidebar toggle
const toggleSidebar = (open) => {
    const s = $('#sidebar'), b = $('#sidebar-backdrop');
    const willOpen = open === undefined ? !s.classList.contains('open') : open;
    s.classList.toggle('open', willOpen);
    b.classList.toggle('open', willOpen);
};
$('#hamburger-btn').addEventListener('click', () => toggleSidebar());
$('#sidebar-backdrop').addEventListener('click', () => toggleSidebar(false));
// Close sidebar on nav click (mobile only)
$$('.nav-item').forEach(a => a.addEventListener('click', () => {
    if (window.innerWidth <= 768) toggleSidebar(false);
}));

let currentChannelFilter = null; // null means "all"

function navigateTo(view, channel = null) {
    $$('.nav-item').forEach(n => n.classList.remove('active'));
    if (view === 'leads') {
        const sel = channel ? `.nav-item[data-view="leads"][data-channel="${channel}"]` : `.nav-item[data-view="leads"][data-channel="__all__"]`;
        const el = $(sel); if (el) el.classList.add('active');
    } else {
        const navEl = $(`.nav-item[data-view="${view}"]:not([data-channel])`);
        if (navEl) navEl.classList.add('active');
    }
    currentChannelFilter = (channel && channel !== '__all__') ? channel : null;
    const channelTitles = {
        'LinkedIn': ['LinkedIn Leads', 'Businesses you are targeting through LinkedIn'],
        'Instagram': ['Instagram Leads', 'Businesses you are targeting through Instagram DMs'],
        'Facebook Group': ['Facebook Group Leads', 'Leads from your Facebook group outreach'],
        'Facebook': ['Facebook Page Leads', 'Leads found via Facebook pages'],
        'Cold Email List': ['Email List Leads', 'Businesses from your cold email research'],
        'Referral': ['Referral Leads', 'Leads referred to you']
    };
    const titles = {
        dashboard: ['Dashboard', 'Your day at a glance'],
        pipeline: ['Pipeline', 'Drag leads across stages'],
        leads: currentChannelFilter ? channelTitles[currentChannelFilter] : ['All Leads', 'Your full prospect database across every channel'],
        followups: ['Follow-ups', 'Leads that need attention'],
        analytics: ['Team', 'What each rep is doing — and what they are behind on']
    };
    const [title, subtitle] = titles[view] || ['', ''];
    $('#page-title').textContent = title;
    $('#page-subtitle').textContent = subtitle;
    const views = { dashboard: renderDashboard, pipeline: renderPipeline, leads: renderLeads, followups: renderFollowUps, analytics: renderAnalytics };
    (views[view] || renderDashboard)();
}

// Auto-login
(async () => {
    const { data } = await sb.auth.getSession();
    if (data.session) await onLogin(data.session.user);
})();

async function refreshCounts() {
    const { data: all = [] } = await sb.from('leads').select('source,next_follow_up');
    const L = all || [];
    const countBy = (src) => L.filter(l => l.source === src).length;
    $('#nav-leads-count').textContent = L.length;
    $('#nav-linkedin-count').textContent = countBy('LinkedIn');
    $('#nav-instagram-count').textContent = countBy('Instagram');
    $('#nav-fbgroup-count').textContent = countBy('Facebook Group');
    $('#nav-facebook-count').textContent = countBy('Facebook');
    $('#nav-email-count').textContent = countBy('Cold Email List');
    $('#nav-referral-count').textContent = countBy('Referral');
    const t = today();
    $('#nav-followups-count').textContent = L.filter(l => l.next_follow_up && l.next_follow_up <= t).length;
}

// ================================================================
// DASHBOARD
// ================================================================
async function renderDashboard() {
    const container = $('#view-container');
    container.innerHTML = '<p class="muted">Loading…</p>';
    const { data: leads } = await sb.from('leads').select('*');
    const { data: touches } = await sb.from('touches').select('*');
    const L = leads || [], T = touches || [];
    const t = today();

    const stats = {
        total: L.length,
        hot: L.filter(l => l.stage === 'hot').length,
        won: L.filter(l => l.stage === 'won').length,
        followUpsToday: L.filter(l => l.next_follow_up && l.next_follow_up <= t).length,
        touchesToday: T.filter(x => x.touch_date === t).length,
        repliesTotal: T.filter(x => ['replied','positive'].includes(x.status)).length,
        replyRate: T.length ? (100 * T.filter(x => ['replied','positive'].includes(x.status)).length / T.length).toFixed(1) : 0,
        pipelineValue: L.filter(l => !['won','lost'].includes(l.stage)).reduce((s,l)=>s+(+l.estimated_value||0),0)
    };

    const hotLeads = L.filter(l => l.stage === 'hot').sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at)).slice(0,5);
    const dueFollowUps = L.filter(l => l.next_follow_up && l.next_follow_up <= t).sort((a,b)=>a.next_follow_up.localeCompare(b.next_follow_up)).slice(0,5);
    const recentTouches = T.sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,5);

    container.innerHTML = `
        <div class="stats-grid">
            <div class="stat-card"><div class="stat-label">Total leads</div><div class="stat-value">${stats.total}</div></div>
            <div class="stat-card"><div class="stat-label">Hot 🔥</div><div class="stat-value">${stats.hot}</div><div class="stat-sub">Need closing</div></div>
            <div class="stat-card"><div class="stat-label">Won 🎉</div><div class="stat-value">${stats.won}</div></div>
            <div class="stat-card"><div class="stat-label">Follow-ups due</div><div class="stat-value">${stats.followUpsToday}</div><div class="stat-sub ${stats.followUpsToday>0?'neg':''}">${stats.followUpsToday>0?'Overdue':'All caught up'}</div></div>
            <div class="stat-card"><div class="stat-label">Touches today</div><div class="stat-value">${stats.touchesToday}</div></div>
            <div class="stat-card"><div class="stat-label">Reply rate</div><div class="stat-value">${stats.replyRate}%</div><div class="stat-sub">${stats.repliesTotal} total replies</div></div>
            <div class="stat-card"><div class="stat-label">Pipeline value</div><div class="stat-value">$${stats.pipelineValue.toLocaleString()}</div></div>
        </div>

        <div class="panels-grid">
            <div class="panel">
                <div class="panel-header"><h3>🔥 Hot leads</h3><a href="#" data-goto="pipeline">View all →</a></div>
                <div class="panel-body">${hotLeads.length ? hotLeads.map(l => leadRowHtml(l)).join('') : '<div class="panel-empty">No hot leads yet. Push leads to Hot in the Pipeline view.</div>'}</div>
            </div>
            <div class="panel">
                <div class="panel-header"><h3>⏰ Follow-ups due</h3><a href="#" data-goto="followups">View all →</a></div>
                <div class="panel-body">${dueFollowUps.length ? dueFollowUps.map(l => leadRowHtml(l, 'next_follow_up')).join('') : '<div class="panel-empty">No overdue follow-ups.</div>'}</div>
            </div>
            <div class="panel">
                <div class="panel-header"><h3>📨 Recent activity</h3></div>
                <div class="panel-body">${recentTouches.length ? recentTouches.map(t => touchRowHtml(t, L)).join('') : '<div class="panel-empty">No activity yet. Log an outreach from any lead.</div>'}</div>
            </div>
        </div>
    `;
    $$('[data-goto]').forEach(a => a.addEventListener('click', (e)=>{ e.preventDefault(); navigateTo(a.dataset.goto); }));
    $$('.panel-row[data-lead-id]').forEach(r => r.addEventListener('click', () => openLeadDrawer(parseInt(r.dataset.leadId))));
}

function leadRowHtml(l, dateField='updated_at') {
    const dateVal = dateField === 'next_follow_up' ? l.next_follow_up : l.updated_at;
    return `<div class="panel-row" data-lead-id="${l.id}">
        <div class="panel-row-main">
            <div class="panel-row-title">${h(l.business_name)}</div>
            <div class="panel-row-sub">${h(l.contact_name || '')} · ${h(l.source || '—')} · ${fmtDate(dateVal)}</div>
        </div>
        <span class="stage-badge stage-${h(l.stage)}">${h(l.stage)}</span>
    </div>`;
}
function touchRowHtml(t, leads) {
    const lead = leads.find(l => l.id === t.lead_id);
    return `<div class="panel-row" data-lead-id="${t.lead_id}">
        <div class="panel-row-main">
            <div class="panel-row-title">${h(lead ? lead.business_name : 'Unknown')}</div>
            <div class="panel-row-sub">${h(t.channel)} · ${h(t.status)} · ${relTime(t.created_at)}</div>
        </div>
    </div>`;
}

// ================================================================
// PIPELINE (KANBAN)
// ================================================================
let pipelineChannelFilter = '';

// Per-channel stage labels. DB stage stays generic; UI relabels based on filter.
const STAGE_LABELS = {
    'Instagram': {
        new:       'Day 1 · Followed',
        contacted: 'Day 2 · Liked posts',
        engaged:   'Day 3 · Pitched',
        hot:       'Day 4 · Replied 🔥',
        won:       'Closed 🎉',
        lost:      'Not interested'
    },
    'Facebook Group': {
        new:       'Day 1 · Post shared',
        contacted: 'Day 2 · Comments checked',
        engaged:   'Day 3 · Pitched',
        hot:       'Day 4 · Replied 🔥',
        won:       'Closed 🎉',
        lost:      'No interest'
    },
    'LinkedIn': {
        new:       'Added',
        contacted: 'Connected / followed',
        engaged:   'Emailed / messaged',
        hot:       'Replied 🔥',
        won:       'Closed 🎉',
        lost:      'Not interested'
    },
    'Facebook': {
        new:       'Page found',
        contacted: 'Engaged with page',
        engaged:   'Messaged',
        hot:       'Replied 🔥',
        won:       'Closed 🎉',
        lost:      'Not interested'
    },
    'Cold Email List': {
        new:       'In list',
        contacted: 'Email sent',
        engaged:   'Follow-up sent',
        hot:       'Replied 🔥',
        won:       'Closed 🎉',
        lost:      'Bounced / dead'
    },
    'Referral': {
        new:       'Received',
        contacted: 'Introduced',
        engaged:   'Pitched',
        hot:       'Replied 🔥',
        won:       'Closed 🎉',
        lost:      'Not interested'
    }
};
const defaultStageLabels = {
    new: 'New', contacted: 'Contacted', engaged: 'Engaged',
    hot: 'Hot', won: 'Won', lost: 'Lost'
};
const labelFor = (channel, stage) => (STAGE_LABELS[channel] || defaultStageLabels)[stage] || stage;

async function renderPipeline() {
    const container = $('#view-container');
    container.innerHTML = '<p class="muted">Loading…</p>';
    let q = sb.from('leads').select('*').order('updated_at', { ascending: false });
    if (pipelineChannelFilter) q = q.eq('source', pipelineChannelFilter);
    const { data: leads } = await q;
    const byStage = Object.fromEntries(STAGES.map(s => [s, []]));
    (leads || []).forEach(l => (byStage[l.stage] || byStage.new).push(l));

    const flowHint = {
        'Instagram':     '📷 Follow → Like posts → Pitch → Watch for reply',
        'Facebook Group':'👥 Post → Check comments → Pitch → Watch for reply',
        'LinkedIn':      '💼 Add → Connect → Email → Reply',
        'Facebook':      '📘 Find page → Engage → Message → Reply',
        'Cold Email List':'📧 List → Send → Follow up → Reply',
        'Referral':      '🤝 Received → Introduce → Pitch → Reply'
    };

    container.innerHTML = `
    <div style="margin-bottom:16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <label class="muted" style="font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.05em">Channel:</label>
        <select id="pipe-channel" style="padding:8px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);background:rgba(0,0,0,.25);color:var(--text)">
            <option value="">All channels (generic stages)</option>
            ${SOURCES.map(s=>`<option ${pipelineChannelFilter===s?'selected':''}>${s}</option>`).join('')}
        </select>
        ${pipelineChannelFilter && flowHint[pipelineChannelFilter] ? `<span class="muted" style="font-size:12px">${flowHint[pipelineChannelFilter]}</span>` : ''}
    </div>
    <div class="kanban-wrap">
        <div class="kanban-progress"><div class="kanban-progress-bar" id="kanban-progress"></div></div>
        <div class="kanban-arrow left" id="kanban-left" title="Scroll left">‹</div>
        <div class="kanban" id="kanban-scroll">
            ${STAGES.map(stage => `
                <div class="kanban-col" data-stage="${stage}" ondragover="event.preventDefault()" ondrop="window.onKanbanDrop(event,'${stage}')">
                    <div class="kanban-col-header">
                        <div class="kanban-col-title">${h(labelFor(pipelineChannelFilter, stage))}</div>
                        <div class="kanban-col-count">${byStage[stage].length}</div>
                    </div>
                    ${byStage[stage].map(l => `
                        <div class="kanban-card stage-${h(l.stage)}" draggable="true" data-lead-id="${l.id}"
                             ondragstart="event.dataTransfer.setData('text', ${l.id})">
                            <div class="kanban-card-title">${h(l.business_name)}</div>
                            <div class="kanban-card-sub">${h(l.contact_name || l.email || '—')}</div>
                            <div class="kanban-card-meta">
                                ${l.offer ? `<span class="chip">${h(l.offer)}</span>` : ''}
                                ${!pipelineChannelFilter && l.source ? `<span class="chip">${h(l.source)}</span>` : ''}
                                ${l.priority === 'high' ? `<span class="chip priority-high">High priority</span>` : ''}
                            </div>
                        </div>
                    `).join('') || '<div class="panel-empty" style="padding:20px 8px;font-size:12px">Drop leads here</div>'}
                </div>
            `).join('')}
        </div>
        <div class="kanban-arrow right" id="kanban-right" title="Scroll right">›</div>
    </div>`;
    $$('.kanban-card').forEach(c => c.addEventListener('click', () => openLeadDrawer(parseInt(c.dataset.leadId))));
    $('#pipe-channel').addEventListener('change', (e) => { pipelineChannelFilter = e.target.value; renderPipeline(); });

    // ===== Horizontal scroll: arrows, wheel, drag, progress =====
    const scroller = $('#kanban-scroll');
    const leftArr  = $('#kanban-left');
    const rightArr = $('#kanban-right');
    const progress = $('#kanban-progress');
    const colWidth = 252; // kanban-col width + gap

    const updateUI = () => {
        const max = scroller.scrollWidth - scroller.clientWidth;
        if (max <= 0) {
            leftArr.classList.add('hidden');
            rightArr.classList.add('hidden');
            progress.style.width = '100%';
            return;
        }
        leftArr.classList.toggle('hidden',  scroller.scrollLeft <= 4);
        rightArr.classList.toggle('hidden', scroller.scrollLeft >= max - 4);
        progress.style.width = Math.min(100, 100 * (scroller.scrollLeft + scroller.clientWidth) / scroller.scrollWidth) + '%';
    };

    leftArr.addEventListener('click', () => scroller.scrollBy({ left: -colWidth, behavior: 'smooth' }));
    rightArr.addEventListener('click', () => scroller.scrollBy({ left:  colWidth, behavior: 'smooth' }));

    // Mouse wheel (vertical becomes horizontal)
    scroller.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            scroller.scrollLeft += e.deltaY;
        }
    }, { passive: false });

    // Click-and-drag to pan (desktop) — ignore drags on cards so DnD still works
    let isDown = false, startX = 0, startScroll = 0, dragged = false;
    scroller.addEventListener('mousedown', (e) => {
        if (e.target.closest('.kanban-card')) return; // let card drag work
        isDown = true; dragged = false;
        startX = e.pageX; startScroll = scroller.scrollLeft;
        scroller.classList.add('grabbing');
    });
    window.addEventListener('mouseup', () => { isDown = false; scroller.classList.remove('grabbing'); });
    window.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        const dx = e.pageX - startX;
        if (Math.abs(dx) > 3) dragged = true;
        scroller.scrollLeft = startScroll - dx;
    });

    // Keyboard arrows when kanban has focus
    scroller.tabIndex = 0;
    scroller.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); scroller.scrollBy({ left: colWidth, behavior: 'smooth' }); }
        if (e.key === 'ArrowLeft')  { e.preventDefault(); scroller.scrollBy({ left: -colWidth, behavior: 'smooth' }); }
    });

    scroller.addEventListener('scroll', updateUI);
    window.addEventListener('resize', updateUI);
    setTimeout(updateUI, 50);
}

window.onKanbanDrop = async (e, newStage) => {
    e.preventDefault();
    const leadId = parseInt(e.dataTransfer.getData('text'));
    if (!leadId) return;
    await sb.from('leads').update({ stage: newStage, updated_at: new Date().toISOString() }).eq('id', leadId);
    renderPipeline();
    refreshCounts();
};

// ================================================================
// ALL LEADS (TABLE)
// ================================================================
let leadsFilters = { q: '', stage: '', source: '', offer: '', owner: '' };

async function renderLeads() {
    const container = $('#view-container');
    const isAdmin = currentProfile.role === 'admin';
    const reps = Object.values(profilesCache);
    const channelScoped = !!currentChannelFilter;
    const simpleMode = currentChannelFilter === 'LinkedIn';
    container.innerHTML = `
        <div class="table-wrap">
            <div class="table-toolbar">
                ${channelScoped ? `<span class="chip" style="background:var(--primary-light);color:#a78bfa;padding:6px 12px;font-size:12px;border:1px solid var(--border)">📌 ${h(currentChannelFilter)}</span>` : ''}
                <input type="search" id="q" placeholder="${simpleMode ? 'Search by name, email, bio…' : 'Search business, contact, email…'}" value="${h(leadsFilters.q)}">
                ${simpleMode ? '' : `<select id="stage"><option value="">All stages</option>${STAGES.map(s=>`<option ${leadsFilters.stage===s?'selected':''}>${s}</option>`).join('')}</select>`}
                ${channelScoped ? '' : `<select id="source"><option value="">All sources</option>${SOURCES.map(s=>`<option ${leadsFilters.source===s?'selected':''}>${s}</option>`).join('')}</select>`}
                <select id="offer"><option value="">All campaigns</option>${OFFERS.map(o=>`<option ${leadsFilters.offer===o?'selected':''}>${o}</option>`).join('')}</select>
                ${isAdmin ? `<select id="owner"><option value="">All reps</option>${reps.map(r=>`<option value="${h(r.id)}" ${leadsFilters.owner===r.id?'selected':''}>${h(r.full_name||r.username)}</option>`).join('')}</select>` : ''}
                <button class="btn-ghost" id="clear-filters">Reset</button>
            </div>
            <div id="leads-rows"><p class="muted" style="padding:20px">Loading…</p></div>
        </div>
    `;
    const refresh = async () => {
        let q = sb.from('leads').select('*').order('updated_at', { ascending: false });
        if (currentChannelFilter) q = q.eq('source', currentChannelFilter);
        if (leadsFilters.stage) q = q.eq('stage', leadsFilters.stage);
        if (!currentChannelFilter && leadsFilters.source) q = q.eq('source', leadsFilters.source);
        if (leadsFilters.offer) q = q.eq('offer', leadsFilters.offer);
        if (leadsFilters.owner) q = q.eq('owner_id', leadsFilters.owner);
        const { data: rows = [] } = await q;
        let filtered = rows;
        if (leadsFilters.q) {
            const q2 = leadsFilters.q.toLowerCase();
            filtered = rows.filter(r => [r.business_name,r.contact_name,r.email,r.linkedin_url,r.phone,r.bio].some(f => (f||'').toLowerCase().includes(q2)));
        }
        // ---- LinkedIn simple mode: Person, Email, Bio, Campaign, Time ----
        if (currentChannelFilter === 'LinkedIn') {
            $('#leads-rows').innerHTML = `
                <table class="data">
                    <thead><tr>
                        <th>Person name</th><th>Email</th><th>Bio</th><th>Campaign</th>
                        ${isAdmin ? '<th>Owner</th>' : ''}<th>Added</th>
                    </tr></thead>
                    <tbody>
                        ${filtered.length === 0 ? `<tr><td colspan="${isAdmin?6:5}" class="empty">No LinkedIn leads yet. Click "+ Add Lead" to add one.</td></tr>` : ''}
                        ${filtered.map(l => {
                            const owner = profilesCache[l.owner_id];
                            const bioShort = (l.bio || '').length > 80 ? h(l.bio.slice(0,80)) + '…' : h(l.bio || '');
                            const campaignChip = l.offer ? `<span class="chip" style="background:rgba(139,92,246,.15);color:#a78bfa">${h(l.offer)}</span>` : '<span class="muted">—</span>';
                            return `<tr data-lead-id="${l.id}">
                                <td><strong>${h(l.contact_name || l.business_name || '—')}</strong></td>
                                <td>${l.email ? `<a href="mailto:${h(l.email)}" onclick="event.stopPropagation()" style="color:var(--primary)">${h(l.email)}</a>` : '<span class="muted">—</span>'}</td>
                                <td style="color:var(--text-muted);max-width:320px">${bioShort || '<span class="muted">—</span>'}</td>
                                <td>${campaignChip}</td>
                                ${isAdmin ? `<td>${h(owner ? (owner.full_name||owner.username) : '—')}</td>` : ''}
                                <td>${relTime(l.created_at)}</td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            `;
            $$('tr[data-lead-id]').forEach(r => r.addEventListener('click', () => openLeadDrawer(parseInt(r.dataset.leadId))));
            return;
        }

        // ---- FACEBOOK GROUP flow: Post → 3 days → Check comments → Reach out ----
        if (currentChannelFilter === 'Facebook Group') {
            const t = today();
            const daysSince = (d) => Math.floor((new Date(t) - new Date(d.slice(0,10))) / 86400000);
            const dueToCheck = (lead) => lead.stage === 'new' && daysSince(lead.created_at) >= 3;
            const showOnlyDue = window.fbShowDueOnly || false;
            const list = showOnlyDue ? filtered.filter(dueToCheck) : filtered;

            $('#leads-rows').innerHTML = `
                <div style="padding:14px 16px;background:rgba(139,92,246,.08);border-bottom:1px solid var(--border);display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                    <strong style="color:#fff;font-size:13px">👥 FB Group flow:</strong>
                    <span class="muted" style="font-size:12px">Post today → wait 3 days → check comments → reach out to interested people</span>
                    <label style="margin-left:auto;display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text);cursor:pointer">
                        <input type="checkbox" id="fb-due-only" ${showOnlyDue?'checked':''} style="accent-color:var(--primary)">
                        Show only posts ready to check (3+ days old)
                    </label>
                </div>
                <table class="data">
                    <thead><tr>
                        <th>Group</th><th>Post</th><th>Campaign</th><th>Comments</th><th>Status</th>
                        ${isAdmin ? '<th>Owner</th>' : ''}<th>Posted</th><th></th>
                    </tr></thead>
                    <tbody>
                        ${list.length === 0 ? `<tr><td colspan="${isAdmin?8:7}" class="empty">${showOnlyDue ? 'Nothing to check yet — all posts are less than 3 days old.' : 'No FB group posts logged yet. Click "+ Add Lead" to log one.'}</td></tr>` : ''}
                        ${list.map(l => {
                            const owner = profilesCache[l.owner_id];
                            const due = dueToCheck(l);
                            const statusLabel = l.stage === 'new' ? (due ? '🔔 Ready to check' : `Waiting (day ${daysSince(l.created_at)} of 3)`)
                                              : l.stage === 'contacted' ? '✓ Checked'
                                              : l.stage === 'engaged' ? '💬 Found leads'
                                              : l.stage === 'hot' ? '🔥 Reached out'
                                              : l.stage === 'won' ? '🎉 Closed'
                                              : 'Dead';
                            const actionBtn = l.stage === 'new' && due
                                ? `<button class="btn-primary fb-check" data-id="${l.id}" style="padding:6px 10px;font-size:11px">Log comments</button>`
                                : l.stage === 'contacted'
                                ? `<button class="btn-primary fb-reached" data-id="${l.id}" style="padding:6px 10px;font-size:11px">Marked leads</button>`
                                : '';
                            return `<tr data-lead-id="${l.id}">
                                <td><strong>${h(l.business_name)}</strong>${l.facebook_url?` <a href="${h(l.facebook_url)}" target="_blank" onclick="event.stopPropagation()" style="color:var(--primary);font-size:11px">↗</a>`:''}</td>
                                <td>${l.post_url ? `<a href="${h(l.post_url)}" target="_blank" onclick="event.stopPropagation()" style="color:var(--primary);font-size:12px">View post ↗</a>` : '<span class="muted">—</span>'}</td>
                                <td><span class="chip" style="background:rgba(139,92,246,.15);color:#a78bfa">${h(l.offer||'—')}</span></td>
                                <td style="font-weight:600;color:${(l.comments_count||0)>0?'var(--success)':'var(--text-muted)'}">${l.comments_count||0}</td>
                                <td>${statusLabel}</td>
                                ${isAdmin ? `<td>${h(owner ? (owner.full_name||owner.username) : '—')}</td>`:''}
                                <td>${relTime(l.created_at)}</td>
                                <td onclick="event.stopPropagation()">${actionBtn}</td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            `;
            $$('tr[data-lead-id]').forEach(r => r.addEventListener('click', () => openLeadDrawer(parseInt(r.dataset.leadId))));
            $$('.fb-check').forEach(b => b.addEventListener('click', async (e) => {
                e.stopPropagation();
                const n = prompt('How many comments did the post get?');
                if (n === null) return;
                const count = parseInt(n) || 0;
                await sb.from('leads').update({
                    comments_count: count,
                    stage: count > 0 ? 'engaged' : 'contacted',
                    updated_at: new Date().toISOString()
                }).eq('id', parseInt(b.dataset.id));
                renderLeads(); refreshCounts();
            }));
            $$('.fb-reached').forEach(b => b.addEventListener('click', async (e) => {
                e.stopPropagation();
                await sb.from('leads').update({ stage: 'hot', updated_at: new Date().toISOString() }).eq('id', parseInt(b.dataset.id));
                renderLeads(); refreshCounts();
            }));
            $('#fb-due-only').addEventListener('change', (e) => { window.fbShowDueOnly = e.target.checked; refresh(); });
            return;
        }

        // ---- INSTAGRAM 3-day outreach flow: Follow → Like posts → DM → Reply ----
        if (currentChannelFilter === 'Instagram') {
            // Map stage → step label, days-after-added, next action label
            const STEPS = {
                new:       { label: 'Followed',    nextAfterDays: 1, nextAction: 'Like 2-3 posts',  nextStage: 'contacted' },
                contacted: { label: 'Liked posts', nextAfterDays: 1, nextAction: 'Send DM / offer', nextStage: 'engaged' },
                engaged:   { label: 'DM sent',     nextAfterDays: 2, nextAction: 'Follow up DM',    nextStage: 'engaged' },
                hot:       { label: 'Replied 🔥',  nextAfterDays: 0, nextAction: 'Close the deal',  nextStage: 'won' },
                won:       { label: 'Won 🎉',      nextAfterDays: 0, nextAction: '—',               nextStage: null },
                lost:      { label: 'Not interested', nextAfterDays: 0, nextAction: '—',            nextStage: null }
            };
            const t = today();
            const dueToday = (lead) => {
                const step = STEPS[lead.stage] || STEPS.new;
                if (!step.nextStage) return false;
                const base = lead.updated_at ? lead.updated_at.slice(0,10) : lead.created_at.slice(0,10);
                const due = new Date(new Date(base).getTime() + step.nextAfterDays * 86400000).toISOString().slice(0,10);
                return due <= t;
            };
            const showOnlyDue = window.igShowDueOnly || false;
            const list = showOnlyDue ? filtered.filter(dueToday) : filtered;

            $('#leads-rows').innerHTML = `
                <div style="padding:14px 16px;background:rgba(139,92,246,.08);border-bottom:1px solid var(--border);display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                    <strong style="color:#fff;font-size:13px">📷 IG 3-day flow:</strong>
                    <span class="muted" style="font-size:12px">Day 1 Follow → Day 2 Like posts → Day 3 Send DM → Wait for reply</span>
                    <label style="margin-left:auto;display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text);cursor:pointer">
                        <input type="checkbox" id="ig-due-only" ${showOnlyDue?'checked':''} style="accent-color:var(--primary)">
                        Show only brands ready for action today
                    </label>
                </div>
                <table class="data">
                    <thead><tr>
                        <th>Brand</th><th>Handle</th><th>Campaign</th><th>Current step</th><th>Next action</th>
                        ${isAdmin ? '<th>Owner</th>' : ''}<th>Added</th><th></th>
                    </tr></thead>
                    <tbody>
                        ${list.length === 0 ? `<tr><td colspan="${isAdmin?8:7}" class="empty">${showOnlyDue ? 'Nothing due today — all brands are waiting for their next-day action.' : 'No Instagram brands yet. Click "+ Add Lead" to add some.'}</td></tr>` : ''}
                        ${list.map(l => {
                            const step = STEPS[l.stage] || STEPS.new;
                            const due = dueToday(l);
                            const owner = profilesCache[l.owner_id];
                            const handle = l.instagram_handle ? (l.instagram_handle.startsWith('@') ? l.instagram_handle : '@'+l.instagram_handle.replace(/^https?:\/\/[^\/]+\//,'').replace(/\/$/,'')) : '—';
                            const igUrl = l.instagram_handle ? (l.instagram_handle.startsWith('http') ? l.instagram_handle : 'https://instagram.com/'+l.instagram_handle.replace('@','')) : '#';
                            const actionBtn = step.nextStage
                                ? `<button class="btn-primary ig-advance" data-id="${l.id}" data-next="${step.nextStage}" style="padding:6px 10px;font-size:11px">${l.stage==='new'?'Mark liked ✓':l.stage==='contacted'?'Mark DM sent ✓':l.stage==='engaged'?'Mark replied 🔥':'Mark won ✓'}</button>`
                                : '';
                            return `<tr data-lead-id="${l.id}">
                                <td><strong>${h(l.business_name)}</strong></td>
                                <td>${l.instagram_handle ? `<a href="${h(igUrl)}" target="_blank" onclick="event.stopPropagation()" style="color:var(--primary)">${h(handle)}</a>` : '<span class="muted">—</span>'}</td>
                                <td><span class="chip" style="background:rgba(139,92,246,.15);color:#a78bfa">${h(l.offer||'—')}</span></td>
                                <td><span class="stage-badge stage-${h(l.stage)}">${step.label}</span></td>
                                <td style="${due?'color:var(--warning);font-weight:600':''}">${due?'🔔 ':''}${step.nextAction}</td>
                                ${isAdmin ? `<td>${h(owner ? (owner.full_name||owner.username) : '—')}</td>`:''}
                                <td>${relTime(l.created_at)}</td>
                                <td onclick="event.stopPropagation()">${actionBtn}</td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            `;
            $$('tr[data-lead-id]').forEach(r => r.addEventListener('click', () => openLeadDrawer(parseInt(r.dataset.leadId))));
            $$('.ig-advance').forEach(b => b.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = parseInt(b.dataset.id);
                const next = b.dataset.next;
                await sb.from('leads').update({ stage: next, updated_at: new Date().toISOString() }).eq('id', id);
                renderLeads();
                refreshCounts();
            }));
            $('#ig-due-only').addEventListener('change', (e) => { window.igShowDueOnly = e.target.checked; refresh(); });
            return;
        }

        // ---- Default table for other channels ----
        $('#leads-rows').innerHTML = `
            <table class="data">
                <thead><tr>
                    <th>Business</th><th>Contact</th><th>Channels</th><th>Stage</th><th>Source</th><th>Campaign</th>
                    ${isAdmin?'<th>Owner</th>':''}<th>Updated</th>
                </tr></thead>
                <tbody>
                    ${filtered.length === 0 ? `<tr><td colspan="${isAdmin?8:7}" class="empty">No leads match these filters. Click "+ Add Lead" to add your first one.</td></tr>` : ''}
                    ${filtered.map(l => {
                        const channels = [];
                        if (l.email) channels.push('<span class="chip channel-Email">Email</span>');
                        if (l.linkedin_url) channels.push('<span class="chip channel-LinkedIn">LinkedIn</span>');
                        if (l.instagram_handle) channels.push('<span class="chip channel-Instagram">IG</span>');
                        if (l.facebook_url) channels.push('<span class="chip channel-Facebook">FB</span>');
                        if (l.phone) channels.push('<span class="chip channel-WhatsApp">Phone</span>');
                        const owner = profilesCache[l.owner_id];
                        return `<tr data-lead-id="${l.id}">
                            <td><strong>${h(l.business_name)}</strong></td>
                            <td>${h(l.contact_name || l.email || '—')}</td>
                            <td>${channels.join(' ') || '<span class="muted">—</span>'}</td>
                            <td><span class="stage-badge stage-${h(l.stage)}">${h(l.stage)}</span></td>
                            <td>${h(l.source || '—')}</td>
                            <td>${h(l.offer || '—')}</td>
                            ${isAdmin ? `<td>${h(owner ? (owner.full_name||owner.username) : '—')}</td>`:''}
                            <td>${relTime(l.updated_at)}</td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>
        `;
        $$('tr[data-lead-id]').forEach(r => r.addEventListener('click', () => openLeadDrawer(parseInt(r.dataset.leadId))));
    };
    ['q','stage','source','offer','owner'].forEach(id => {
        const el = $('#'+id); if (!el) return;
        el.addEventListener('input', () => { leadsFilters[id] = el.value; refresh(); });
        el.addEventListener('change', () => { leadsFilters[id] = el.value; refresh(); });
    });
    $('#clear-filters').addEventListener('click', () => { leadsFilters = { q:'',stage:'',source:'',offer:'',owner:'' }; renderLeads(); });
    refresh();
}

// ================================================================
// FOLLOW-UPS
// ================================================================
async function renderFollowUps() {
    const container = $('#view-container');
    const { data: rows = [] } = await sb.from('leads').select('*').not('next_follow_up','is',null).order('next_follow_up');
    const t = today();
    const overdue = rows.filter(l => l.next_follow_up < t);
    const todayList = rows.filter(l => l.next_follow_up === t);
    const upcoming = rows.filter(l => l.next_follow_up > t);
    const section = (title, list, emoji) => `
        <div class="panel" style="margin-bottom:16px">
            <div class="panel-header"><h3>${emoji} ${title} <span class="muted">(${list.length})</span></h3></div>
            <div class="panel-body">
                ${list.length === 0 ? '<div class="panel-empty">Nothing here.</div>' : list.map(l => `
                    <div class="panel-row" data-lead-id="${l.id}">
                        <div class="panel-row-main">
                            <div class="panel-row-title">${h(l.business_name)}</div>
                            <div class="panel-row-sub">${h(l.contact_name || '')} · ${h(l.source || '—')} · due ${fmtDate(l.next_follow_up)}</div>
                        </div>
                        <span class="stage-badge stage-${h(l.stage)}">${h(l.stage)}</span>
                    </div>
                `).join('')}
            </div>
        </div>`;
    container.innerHTML = section('Overdue', overdue, '🔴') + section('Today', todayList, '📅') + section('Upcoming', upcoming, '📆');
    $$('.panel-row[data-lead-id]').forEach(r => r.addEventListener('click', () => openLeadDrawer(parseInt(r.dataset.leadId))));
}

// ================================================================
// TEAM DASHBOARD (admin) — what each rep did
// ================================================================
async function renderAnalytics() {
    const container = $('#view-container');
    container.innerHTML = '<p class="muted">Loading…</p>';
    const { data: leads = [] } = await sb.from('leads').select('*');
    const { data: touches = [] } = await sb.from('touches').select('*');

    const t = today();
    const ago = (n) => new Date(Date.now() - n*86400000).toISOString().slice(0,10);

    // Group reps (every profile, including those with zero)
    const reps = Object.values(profilesCache).sort((a,b)=>(a.full_name||'').localeCompare(b.full_name||''));

    // Per-rep stats
    const repStats = reps.map(r => {
        const myLeads = leads.filter(l => l.owner_id === r.id);
        const myTouches = touches.filter(x => x.user_id === r.id);
        const byChannel = {};
        myLeads.forEach(l => {
            const s = l.source || 'Other';
            if (!byChannel[s]) byChannel[s] = { total:0, today:0, week:0 };
            byChannel[s].total++;
            const d = l.created_at.slice(0,10);
            if (d === t) byChannel[s].today++;
            if (d >= ago(7)) byChannel[s].week++;
        });
        // Instagram brands sitting past their action date (overdue for action)
        const overdueIG = myLeads.filter(l => {
            if (l.source !== 'Instagram') return false;
            if (!['new','contacted','engaged'].includes(l.stage)) return false;
            const base = (l.updated_at || l.created_at).slice(0,10);
            const stepDays = l.stage === 'new' ? 1 : l.stage === 'contacted' ? 1 : 2;
            return new Date(base).getTime() + stepDays*86400000 < new Date(t).getTime();
        }).length;
        // FB posts overdue to check (3+ days old, stage=new)
        const overdueFB = myLeads.filter(l => l.source === 'Facebook Group' && l.stage === 'new' && (new Date(t) - new Date(l.created_at.slice(0,10)))/86400000 >= 3).length;

        return {
            profile: r,
            leadsTotal: myLeads.length,
            leadsToday: myLeads.filter(l => l.created_at.slice(0,10) === t).length,
            leadsWeek:  myLeads.filter(l => l.created_at.slice(0,10) >= ago(7)).length,
            touchesTotal: myTouches.length,
            touchesToday: myTouches.filter(x => x.touch_date === t).length,
            touchesWeek:  myTouches.filter(x => x.touch_date >= ago(7)).length,
            replies: myTouches.filter(x => ['replied','positive'].includes(x.status)).length,
            hot: myLeads.filter(l => l.stage === 'hot').length,
            won: myLeads.filter(l => l.stage === 'won').length,
            byChannel,
            overdueIG,
            overdueFB
        };
    });

    // Recent activity feed (last 25 events across reps)
    const events = [];
    leads.forEach(l => events.push({
        type: 'lead_added', date: l.created_at,
        user_id: l.owner_id,
        text: `added ${l.source || 'lead'}: <strong>${h(l.business_name || l.contact_name || '—')}</strong>`,
        lead_id: l.id
    }));
    touches.forEach(x => {
        const lead = leads.find(l => l.id === x.lead_id);
        events.push({
            type: 'touch', date: x.created_at,
            user_id: x.user_id,
            text: `${h(x.channel)} touch on <strong>${h(lead ? lead.business_name : 'unknown')}</strong> — ${h(x.status)}`,
            lead_id: x.lead_id
        });
    });
    events.sort((a,b) => new Date(b.date) - new Date(a.date));
    const recent = events.slice(0, 30);

    // Channel totals (team-wide)
    const channelTotals = {};
    leads.forEach(l => {
        const s = l.source || 'Other';
        if (!channelTotals[s]) channelTotals[s] = 0;
        channelTotals[s]++;
    });

    const channelsList = ['LinkedIn','Instagram','Facebook Group','Facebook','Cold Email List','Referral'];

    // Events grouped by rep for the per-rep activity list inside each card
    const eventsByUser = {};
    events.forEach(e => {
        if (!eventsByUser[e.user_id]) eventsByUser[e.user_id] = [];
        eventsByUser[e.user_id].push(e);
    });

    container.innerHTML = `
        <!-- Per-rep comparison cards -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px;margin-bottom:24px">
            ${repStats.map(s => {
                const rate = s.touchesTotal ? (100 * s.replies / s.touchesTotal).toFixed(0) : 0;
                const myEvents = (eventsByUser[s.profile.id] || []).slice(0, 10);
                return `
                <div class="panel" style="padding:0">
                    <div style="padding:18px 20px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:12px">
                        <div class="user-avatar" style="width:40px;height:40px;font-size:14px">${initials(s.profile.full_name)}</div>
                        <div style="flex:1;min-width:0">
                            <div style="font-weight:700;color:#fff;font-size:15px">${h(s.profile.full_name)}</div>
                            <div class="muted" style="font-size:11px">${s.profile.role === 'admin' ? 'Admin' : 'Team Member'}</div>
                        </div>
                        ${s.overdueIG + s.overdueFB > 0 ? `<span class="chip" style="background:rgba(251,191,36,.15);color:var(--warning)">${s.overdueIG + s.overdueFB} overdue</span>` : ''}
                    </div>
                    <div style="padding:16px 20px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;border-bottom:1px solid var(--border)">
                        <div><div class="stat-label" style="font-size:10px;margin-bottom:4px">Today</div><div style="font-size:22px;font-weight:700;color:#fff">${s.leadsToday + s.touchesToday}</div></div>
                        <div><div class="stat-label" style="font-size:10px;margin-bottom:4px">7 days</div><div style="font-size:22px;font-weight:700;color:#fff">${s.leadsWeek + s.touchesWeek}</div></div>
                        <div><div class="stat-label" style="font-size:10px;margin-bottom:4px">All time</div><div style="font-size:22px;font-weight:700;color:#fff">${s.leadsTotal + s.touchesTotal}</div></div>
                    </div>
                    <div style="padding:14px 20px;display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:10px;font-size:12px;border-bottom:1px solid var(--border)">
                        <div><div class="muted" style="font-size:10px;text-transform:uppercase">Leads</div><div style="color:#fff;font-weight:600">${s.leadsTotal}</div></div>
                        <div><div class="muted" style="font-size:10px;text-transform:uppercase">Touches</div><div style="color:#fff;font-weight:600">${s.touchesTotal}</div></div>
                        <div><div class="muted" style="font-size:10px;text-transform:uppercase">Hot</div><div style="color:var(--danger);font-weight:600">${s.hot}</div></div>
                        <div><div class="muted" style="font-size:10px;text-transform:uppercase">Won</div><div style="color:var(--success);font-weight:600">${s.won}</div></div>
                    </div>
                    <div style="padding:14px 20px;border-bottom:1px solid var(--border)">
                        <div class="muted" style="font-size:10px;text-transform:uppercase;margin-bottom:8px">By channel (7d / total)</div>
                        ${channelsList.map(ch => {
                            const v = s.byChannel[ch] || { total:0, week:0 };
                            if (v.total === 0) return '';
                            return `<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px">
                                <span style="color:var(--text)">${h(ch)}</span>
                                <span style="color:var(--text-muted)"><strong style="color:#fff">${v.week}</strong> / ${v.total}</span>
                            </div>`;
                        }).join('') || '<div class="muted" style="font-size:12px">No activity yet.</div>'}
                    </div>
                    <div style="padding:14px 20px">
                        <div class="muted" style="font-size:10px;text-transform:uppercase;margin-bottom:10px">📋 ${h(s.profile.full_name.split(' ')[0])}'s recent activity</div>
                        ${myEvents.length === 0 ? '<div class="muted" style="font-size:12px">Nothing yet.</div>' : myEvents.map(e => `
                            <div class="panel-row" data-lead-id="${e.lead_id}" style="padding:8px 0;border-bottom:1px solid var(--border)">
                                <div class="panel-row-main">
                                    <div style="font-size:12px;color:var(--text);line-height:1.4">${e.text}</div>
                                    <div class="panel-row-sub" style="margin-top:2px">${relTime(e.date)}</div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>`;
            }).join('')}
        </div>

        <!-- Overdue panel -->
        ${repStats.some(s => s.overdueIG + s.overdueFB > 0) ? `
            <div class="panel" style="margin-bottom:20px;border-color:var(--warning)">
                <div class="panel-header"><h3 style="color:var(--warning)">⚠️ Reps with overdue actions</h3></div>
                <div class="panel-body">
                    ${repStats.filter(s => s.overdueIG + s.overdueFB > 0).map(s => `
                        <div class="panel-row">
                            <div class="panel-row-main">
                                <div class="panel-row-title">${h(s.profile.full_name)}</div>
                                <div class="panel-row-sub">
                                    ${s.overdueIG > 0 ? `<span style="color:var(--warning)">${s.overdueIG} IG brands overdue</span>` : ''}
                                    ${s.overdueIG && s.overdueFB ? ' · ' : ''}
                                    ${s.overdueFB > 0 ? `<span style="color:var(--warning)">${s.overdueFB} FB posts ready to check</span>` : ''}
                                </div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        ` : ''}

        <!-- Activity feed -->
        <div class="panel">
            <div class="panel-header"><h3>📨 Recent team activity</h3><span class="muted" style="font-size:12px">${events.length} total events</span></div>
            <div class="panel-body" style="max-height:500px">
                ${recent.length === 0 ? '<div class="panel-empty">No activity yet.</div>' : recent.map(e => {
                    const p = profilesCache[e.user_id]; const name = p ? (p.full_name||p.username) : '—';
                    return `<div class="panel-row" data-lead-id="${e.lead_id}">
                        <div class="user-avatar" style="width:28px;height:28px;font-size:11px">${initials(name)}</div>
                        <div class="panel-row-main">
                            <div class="panel-row-title" style="font-weight:500"><strong style="color:#fff">${h(name)}</strong> ${e.text}</div>
                            <div class="panel-row-sub">${relTime(e.date)}</div>
                        </div>
                    </div>`;
                }).join('')}
            </div>
        </div>
    `;
    $$('.panel-row[data-lead-id]').forEach(r => r.addEventListener('click', () => openLeadDrawer(parseInt(r.dataset.leadId))));
}

// ================================================================
// LEAD DRAWER (DETAIL + TOUCHES TIMELINE)
// ================================================================
async function openLeadDrawer(leadId) {
    const { data: lead, error } = await sb.from('leads').select('*').eq('id', leadId).single();
    if (error) { alert(error.message); return; }
    const { data: touches = [] } = await sb.from('touches').select('*').eq('lead_id', leadId).order('touch_date', { ascending: false }).order('id', { ascending: false });

    const infoField = (label, value, link) => `<div class="info-field">
        <div class="info-label">${label}</div>
        <div class="info-value">${value ? (link ? `<a href="${h(link)}" target="_blank" rel="noopener">${h(value)}</a>` : h(value)) : '<span class="muted">—</span>'}</div>
    </div>`;

    const drawer = $('#drawer');
    drawer.innerHTML = `
        <div class="drawer-header">
            <div>
                <h2>${h(lead.business_name)}</h2>
                <div class="sub">${h(lead.contact_name || 'No contact name')} · <span class="stage-badge stage-${h(lead.stage)}">${h(lead.stage)}</span></div>
            </div>
            <button class="drawer-close" id="drawer-close">✕</button>
        </div>
        <div class="drawer-body">
            <div class="form-actions" style="margin-bottom:16px;margin-top:0">
                <button class="btn-primary" id="log-touch-btn">+ Log Touch</button>
                <button class="btn-ghost" id="edit-lead-btn">Edit lead</button>
                <select id="quick-stage" style="padding:8px 12px;border:1px solid var(--border);border-radius:var(--radius-sm)">
                    ${STAGES.map(s=>`<option ${lead.stage===s?'selected':''}>${s}</option>`).join('')}
                </select>
                <button class="btn-ghost" id="quick-fu">Set follow-up</button>
                <button class="btn-danger" id="delete-lead-btn" style="margin-left:auto">Delete</button>
            </div>

            <div class="info-grid">
                ${infoField('Email', lead.email, lead.email ? 'mailto:'+lead.email : null)}
                ${infoField('Phone', lead.phone, lead.phone ? 'tel:'+lead.phone : null)}
                ${infoField('Website', lead.website, lead.website)}
                ${infoField('LinkedIn', lead.linkedin_url ? 'View profile' : null, lead.linkedin_url)}
                ${infoField('Instagram', lead.instagram_handle, lead.instagram_handle && lead.instagram_handle.startsWith('http') ? lead.instagram_handle : (lead.instagram_handle ? 'https://instagram.com/'+lead.instagram_handle.replace('@','') : null))}
                ${infoField('Facebook', lead.facebook_url ? 'View page' : null, lead.facebook_url)}
                ${infoField('Source', lead.source)}
                ${infoField('Campaign', lead.offer)}
                ${infoField('Industry', lead.industry)}
                ${infoField('Location', lead.location)}
                ${infoField('Est. value', lead.estimated_value ? '$'+Number(lead.estimated_value).toLocaleString() : null)}
                ${infoField('Next follow-up', lead.next_follow_up ? fmtDate(lead.next_follow_up) : null)}
            </div>

            ${lead.bio ? `<div class="drawer-section">
                <div class="drawer-section-title">Bio</div>
                <div style="padding:12px;background:rgba(0,0,0,.2);border:1px solid var(--border);border-radius:var(--radius-sm);font-size:13px;white-space:pre-wrap;color:var(--text)">${h(lead.bio)}</div>
            </div>` : ''}
            ${lead.notes ? `<div class="drawer-section">
                <div class="drawer-section-title">Notes</div>
                <div style="padding:12px;background:rgba(0,0,0,.2);border:1px solid var(--border);border-radius:var(--radius-sm);font-size:13px;white-space:pre-wrap;color:var(--text)">${h(lead.notes)}</div>
            </div>` : ''}

            <div class="drawer-section">
                <div class="drawer-section-title">Outreach Timeline <span class="muted" style="text-transform:none;font-weight:400">${touches.length} touches</span></div>
                ${touches.length === 0 ? '<div class="panel-empty">No touches yet. Click "+ Log Touch" to add the first one.</div>' : `
                <div class="timeline">
                    ${touches.map(t => {
                        const who = profilesCache[t.user_id]; const whoName = who ? (who.full_name||who.username) : '—';
                        return `<div class="timeline-item">
                            <div class="timeline-head">
                                <div>
                                    <span class="chip channel-${h(t.channel.replace(' ',''))}">${h(t.channel)}</span>
                                    <span class="chip">${h(t.status)}</span>
                                    ${t.template_version ? `<span class="chip">tmpl ${h(t.template_version)}</span>`:''}
                                </div>
                                <div class="timeline-date">${fmtDate(t.touch_date)} · by ${h(whoName)}</div>
                            </div>
                            ${t.message ? `<div class="timeline-msg">${h(t.message)}</div>` : ''}
                            ${t.proof_link ? `<div style="margin-top:6px"><a href="${h(t.proof_link)}" target="_blank" style="color:var(--primary);font-size:12px">View proof →</a></div>` : ''}
                            <div style="margin-top:6px"><a href="#" class="delete-touch" data-id="${t.id}" style="font-size:11px;color:var(--danger)">Delete</a></div>
                        </div>`;
                    }).join('')}
                </div>`}
            </div>
        </div>
    `;
    $('#drawer-overlay').style.display = 'block';
    drawer.style.display = 'block';

    $('#drawer-close').addEventListener('click', closeDrawer);
    $('#drawer-overlay').addEventListener('click', closeDrawer);
    $('#log-touch-btn').addEventListener('click', () => openLogTouchModal(lead));
    $('#edit-lead-btn').addEventListener('click', () => openAddLeadModal(lead));
    $('#quick-stage').addEventListener('change', async (e) => {
        await sb.from('leads').update({ stage: e.target.value, updated_at: new Date().toISOString() }).eq('id', lead.id);
        openLeadDrawer(lead.id); refreshCounts();
    });
    $('#quick-fu').addEventListener('click', async () => {
        const date = prompt('Follow-up date (YYYY-MM-DD) — leave empty to clear:', lead.next_follow_up || '');
        if (date === null) return;
        await sb.from('leads').update({ next_follow_up: date || null }).eq('id', lead.id);
        openLeadDrawer(lead.id); refreshCounts();
    });
    $('#delete-lead-btn').addEventListener('click', async () => {
        if (!confirm(`Delete lead "${lead.business_name}" and all its touches?`)) return;
        await sb.from('leads').delete().eq('id', lead.id);
        closeDrawer(); refreshCounts();
        navigateTo($('.nav-item.active').dataset.view || 'leads');
    });
    $$('.delete-touch').forEach(a => a.addEventListener('click', async (e) => {
        e.preventDefault();
        if (!confirm('Delete this touch?')) return;
        await sb.from('touches').delete().eq('id', parseInt(a.dataset.id));
        openLeadDrawer(lead.id);
    }));
}

function closeDrawer() {
    $('#drawer').style.display = 'none';
    $('#drawer-overlay').style.display = 'none';
}

// ================================================================
// MODALS
// ================================================================
function openModal(title, bodyHtml) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHtml;
    $('#modal-overlay').style.display = 'flex';
}
function closeModal() { $('#modal-overlay').style.display = 'none'; }

function openAddLeadModal(existing = null) {
    const isEdit = !!existing;
    const defaultSource = currentChannelFilter || 'LinkedIn';
    const l = existing || { stage: 'new', priority: 'normal', offer: 'Blox Buys', source: defaultSource };

    // ---- SIMPLE Facebook Group form (group link + post link + campaign) ----
    const inFBGroup = (currentChannelFilter === 'Facebook Group') || (isEdit && existing && existing.source === 'Facebook Group');
    if (inFBGroup) {
        openModal(isEdit ? 'Edit Facebook Group post' : 'New Facebook Group post', `
            <form id="lead-form">
                <div style="padding:12px;background:rgba(139,92,246,.08);border:1px solid var(--border);border-radius:var(--radius-sm);margin-bottom:16px;font-size:12px;color:var(--text-muted)">
                    <strong style="color:#fff">Flow:</strong> Post today → wait 3 days → check comments → reach out to anyone interested
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Group name *</label><input name="business_name" required value="${h(l.business_name||'')}" placeholder="e.g. UK Small Business Owners"></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Group URL *</label><input name="facebook_url" required value="${h(l.facebook_url||'')}" placeholder="https://facebook.com/groups/..."></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Your post URL *</label><input name="post_url" required value="${h(l.post_url||'')}" placeholder="https://facebook.com/groups/.../posts/..."></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Campaign *</label><select name="offer" required>${CAMPAIGNS.map(c=>`<option ${l.offer===c?'selected':''}>${c}</option>`).join('')}</select></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Notes (optional)</label><textarea name="notes" rows="2" placeholder="What the post was about, hook used, etc.">${h(l.notes||'')}</textarea></div>
                </div>
                <div class="form-actions">
                    <button type="submit" class="btn-primary">${isEdit ? 'Save' : 'Log post'}</button>
                    <button type="button" class="btn-ghost" id="cancel-modal">Cancel</button>
                </div>
            </form>
        `);
        $('#cancel-modal').addEventListener('click', closeModal);
        $('#lead-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = Object.fromEntries(new FormData(e.target).entries());
            fd.source = 'Facebook Group';
            if (isEdit) {
                fd.updated_at = new Date().toISOString();
                await sb.from('leads').update(fd).eq('id', existing.id);
            } else {
                fd.owner_id = currentUser.id;
                fd.stage = 'new';
                const { data, error } = await sb.from('leads').insert(fd).select().single();
                if (error) return alert(error.message);
                closeModal(); refreshCounts();
                return navigateTo('leads', 'Facebook Group');
            }
            closeModal(); refreshCounts();
            if ($('#drawer').style.display !== 'none') openLeadDrawer(existing.id);
            else navigateTo('leads', 'Facebook Group');
        });
        return;
    }

    // ---- SIMPLE Instagram form (brand, handle, campaign) ----
    const inInstagram = (currentChannelFilter === 'Instagram') || (isEdit && existing && existing.source === 'Instagram');
    if (inInstagram) {
        openModal(isEdit ? 'Edit Instagram brand' : 'New Instagram brand', `
            <form id="lead-form">
                <div style="padding:12px;background:rgba(139,92,246,.08);border:1px solid var(--border);border-radius:var(--radius-sm);margin-bottom:16px;font-size:12px;color:var(--text-muted)">
                    <strong style="color:#fff">3-day outreach flow:</strong> Day 1 Follow → Day 2 Like 2-3 posts → Day 3 Send DM / offer
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Brand name *</label><input name="business_name" required value="${h(l.business_name||'')}" placeholder="e.g. Mike's Tyres"></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Instagram handle or URL *</label><input name="instagram_handle" required value="${h(l.instagram_handle||'')}" placeholder="@mikes_tyres or instagram.com/mikes_tyres"></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Campaign *</label><select name="offer" required>${CAMPAIGNS.map(c=>`<option ${l.offer===c?'selected':''}>${c}</option>`).join('')}</select></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Notes (optional)</label><textarea name="notes" rows="2" placeholder="What they do, why they're a fit, etc.">${h(l.notes||'')}</textarea></div>
                </div>
                <div class="form-actions">
                    <button type="submit" class="btn-primary">${isEdit ? 'Save' : 'Add brand (Day 1: Followed)'}</button>
                    <button type="button" class="btn-ghost" id="cancel-modal">Cancel</button>
                </div>
            </form>
        `);
        $('#cancel-modal').addEventListener('click', closeModal);
        $('#lead-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = Object.fromEntries(new FormData(e.target).entries());
            fd.source = 'Instagram';
            if (isEdit) {
                fd.updated_at = new Date().toISOString();
                await sb.from('leads').update(fd).eq('id', existing.id);
            } else {
                fd.owner_id = currentUser.id;
                fd.stage = 'new'; // "Followed"
                const { data, error } = await sb.from('leads').insert(fd).select().single();
                if (error) return alert(error.message);
                closeModal(); refreshCounts();
                return navigateTo('leads', 'Instagram');
            }
            closeModal(); refreshCounts();
            if ($('#drawer').style.display !== 'none') openLeadDrawer(existing.id);
            else navigateTo('leads', 'Instagram');
        });
        return;
    }

    // ---- SIMPLE LinkedIn form (person, email, bio only) ----
    const inLinkedIn = (currentChannelFilter === 'LinkedIn') || (isEdit && existing && existing.source === 'LinkedIn');
    if (inLinkedIn) {
        openModal(isEdit ? 'Edit LinkedIn contact' : 'New LinkedIn contact', `
            <form id="lead-form">
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Person name *</label><input name="contact_name" required value="${h(l.contact_name||'')}" placeholder="Full name from LinkedIn"></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Email</label><input name="email" type="email" value="${h(l.email||'')}" placeholder="their@email.com"></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Bio</label><textarea name="bio" rows="4" placeholder="Headline / title / short bio from their LinkedIn profile">${h(l.bio||'')}</textarea></div>
                </div>
                <div class="form-row form-row-full">
                    <div class="form-field"><label>Campaign *</label><select name="offer" required>${CAMPAIGNS.map(c=>`<option ${l.offer===c?'selected':''}>${c}</option>`).join('')}</select></div>
                </div>
                <div class="form-actions">
                    <button type="submit" class="btn-primary">${isEdit ? 'Save' : 'Add contact'}</button>
                    <button type="button" class="btn-ghost" id="cancel-modal">Cancel</button>
                </div>
            </form>
        `);
        $('#cancel-modal').addEventListener('click', closeModal);
        $('#lead-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = Object.fromEntries(new FormData(e.target).entries());
            // business_name falls back to person name so it isn't empty
            fd.business_name = fd.contact_name;
            fd.source = 'LinkedIn';
            if (isEdit) {
                fd.updated_at = new Date().toISOString();
                await sb.from('leads').update(fd).eq('id', existing.id);
            } else {
                fd.owner_id = currentUser.id;
                fd.stage = 'new';
                const { data, error } = await sb.from('leads').insert(fd).select().single();
                if (error) return alert(error.message);
                closeModal(); refreshCounts();
                return navigateTo('leads', 'LinkedIn');
            }
            closeModal(); refreshCounts();
            if ($('#drawer').style.display !== 'none') openLeadDrawer(existing.id);
            else navigateTo('leads', 'LinkedIn');
        });
        return;
    }
    // ---- Default full form for other channels ----
    openModal(isEdit ? 'Edit Lead' : 'New Lead', `
        <form id="lead-form">
            <div class="form-row form-row-full">
                <div class="form-field"><label>Business name *</label><input name="business_name" required value="${h(l.business_name||'')}"></div>
            </div>
            <div class="form-row">
                <div class="form-field"><label>Contact name</label><input name="contact_name" value="${h(l.contact_name||'')}"></div>
                <div class="form-field"><label>Email</label><input name="email" type="email" value="${h(l.email||'')}"></div>
            </div>
            <div class="form-row">
                <div class="form-field"><label>Phone / WhatsApp</label><input name="phone" value="${h(l.phone||'')}"></div>
                <div class="form-field"><label>Website</label><input name="website" value="${h(l.website||'')}"></div>
            </div>
            <div class="form-row">
                <div class="form-field"><label>LinkedIn URL</label><input name="linkedin_url" value="${h(l.linkedin_url||'')}"></div>
                <div class="form-field"><label>Instagram @handle or URL</label><input name="instagram_handle" value="${h(l.instagram_handle||'')}"></div>
            </div>
            <div class="form-row">
                <div class="form-field"><label>Facebook URL</label><input name="facebook_url" value="${h(l.facebook_url||'')}"></div>
                <div class="form-field"><label>Location</label><input name="location" value="${h(l.location||'')}"></div>
            </div>
            <div class="form-row form-row-3">
                <div class="form-field"><label>Source</label><select name="source">${SOURCES.map(s=>`<option ${l.source===s?'selected':''}>${s}</option>`).join('')}</select></div>
                <div class="form-field"><label>Campaign</label><select name="offer">${OFFERS.map(o=>`<option ${l.offer===o?'selected':''}>${o}</option>`).join('')}</select></div>
                <div class="form-field"><label>Industry</label><input name="industry" value="${h(l.industry||'')}"></div>
            </div>
            <div class="form-row form-row-3">
                <div class="form-field"><label>Stage</label><select name="stage">${STAGES.map(s=>`<option ${l.stage===s?'selected':''}>${s}</option>`).join('')}</select></div>
                <div class="form-field"><label>Priority</label><select name="priority">${PRIORITIES.map(p=>`<option ${l.priority===p?'selected':''}>${p}</option>`).join('')}</select></div>
                <div class="form-field"><label>Est. value ($)</label><input name="estimated_value" type="number" value="${h(l.estimated_value||0)}"></div>
            </div>
            <div class="form-row">
                <div class="form-field"><label>Next follow-up</label><input name="next_follow_up" type="date" value="${h(l.next_follow_up||'')}"></div>
                <div class="form-field"></div>
            </div>
            <div class="form-row form-row-full">
                <div class="form-field"><label>Notes</label><textarea name="notes" rows="3">${h(l.notes||'')}</textarea></div>
            </div>
            <div class="form-actions">
                <button type="submit" class="btn-primary">${isEdit ? 'Save changes' : 'Create lead'}</button>
                <button type="button" class="btn-ghost" id="cancel-modal">Cancel</button>
            </div>
        </form>
    `);
    $('#cancel-modal').addEventListener('click', closeModal);
    $('#lead-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.target).entries());
        if (!fd.next_follow_up) fd.next_follow_up = null;
        fd.estimated_value = parseFloat(fd.estimated_value) || 0;
        if (isEdit) {
            fd.updated_at = new Date().toISOString();
            await sb.from('leads').update(fd).eq('id', existing.id);
        } else {
            fd.owner_id = currentUser.id;
            const { data, error } = await sb.from('leads').insert(fd).select().single();
            if (error) return alert(error.message);
            closeModal(); refreshCounts();
            return openLeadDrawer(data.id);
        }
        closeModal(); refreshCounts();
        if ($('#drawer').style.display !== 'none') openLeadDrawer(existing.id);
        else navigateTo($('.nav-item.active').dataset.view || 'leads');
    });
}

function openLogTouchModal(lead) {
    openModal(`Log touch for ${lead.business_name}`, `
        <form id="touch-form">
            <div class="form-row form-row-3">
                <div class="form-field"><label>Date *</label><input name="touch_date" type="date" required value="${today()}"></div>
                <div class="form-field"><label>Channel *</label><select name="channel" required>${CHANNELS.map(c=>`<option>${c}</option>`).join('')}</select></div>
                <div class="form-field"><label>Status</label><select name="status">${TOUCH_STATUSES.map(s=>`<option>${s}</option>`).join('')}</select></div>
            </div>
            <div class="form-row">
                <div class="form-field"><label>Template version</label><input name="template_version" placeholder="v1, v2…"></div>
                <div class="form-field"><label>Proof link (screenshot/post URL)</label><input name="proof_link"></div>
            </div>
            <div class="form-row form-row-full">
                <div class="form-field"><label>Message sent / notes</label><textarea name="message" rows="4" placeholder="Paste the message you sent, or notes about the conversation…"></textarea></div>
            </div>
            <div class="form-row">
                <div class="form-field"><label>Update lead stage to</label><select name="new_stage"><option value="">(keep current)</option>${STAGES.map(s=>`<option>${s}</option>`).join('')}</select></div>
                <div class="form-field"><label>Next follow-up</label><input name="next_follow_up" type="date"></div>
            </div>
            <div class="form-actions">
                <button type="submit" class="btn-primary">Save touch</button>
                <button type="button" class="btn-ghost" id="cancel-modal">Cancel</button>
            </div>
        </form>
    `);
    $('#cancel-modal').addEventListener('click', closeModal);
    $('#touch-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.target).entries());
        const { new_stage, next_follow_up, ...touch } = fd;
        touch.lead_id = lead.id;
        touch.user_id = currentUser.id;
        const { error } = await sb.from('touches').insert(touch);
        if (error) return alert(error.message);
        const leadUpdate = { updated_at: new Date().toISOString() };
        if (new_stage) leadUpdate.stage = new_stage;
        if (next_follow_up) leadUpdate.next_follow_up = next_follow_up;
        if (new_stage || next_follow_up) await sb.from('leads').update(leadUpdate).eq('id', lead.id);
        closeModal(); refreshCounts();
        openLeadDrawer(lead.id);
    });
}
