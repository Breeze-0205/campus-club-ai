/* ==========================================================================
   社团同行站 · 北京邮电大学社团智能匹配着陆页与独立社团名录专页
   Shared Frontend Controller: Landing Page (index.html) + Clubs Page (clubs.html)
   ========================================================================== */

const API_BASE = "";
const CURRENT_PAGE = document.body.dataset.page || "landing";
const STUDENT_STORAGE_KEY = "bupt_club_student_v1";
const CHAT_SESSION_KEY = "bupt_club_chat_session_v1";

function loadSavedStudent() {
  const fallback = {
    student_id: "20260188",
    grade: "大一",
    major: "计算机科学与技术",
    campus: "沙河校区",
    free_time: "周六全天, 周日晚",
  };
  try {
    const raw = localStorage.getItem(STUDENT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return { ...fallback, ...parsed };
  } catch (_) {
    return fallback;
  }
}

function persistStudent(studentObj) {
  try {
    localStorage.setItem(STUDENT_STORAGE_KEY, JSON.stringify(studentObj));
  } catch (_) {}
}

const initialParams = new URLSearchParams(window.location.search);

const state = {
  clubs: [],
  applications: [],
  filterCategory: initialParams.get("category") || "", // 默认未选分类 -> 显示全部 127 个社团
  filterCampus: "",
  searchKeyword: "",
  onlyEnrolled: false,
  spotlightClubId: "",
  conversationId: "",
  currentTaskId: "",
  abortController: null,
  tuner: {
    interest: "机器人、算法或科技创新竞赛",
    time: "平时课比较多、主要周末有空",
    social: "零基础新手友好、有学长学姐耐心带入门",
  },
  student: loadSavedStudent(),
};

const STARTER_PROMPTS = [
  "我是大一计算机系，在沙河校区，推荐能打机器人或算法竞赛的社团",
  "平时课业比较忙，推荐零基础友好、轻松交朋友的运动或桌游社团",
  "想找能参加公益支教、科技助老或环保的志愿服务类社团",
];

// Shared DOM References
const navAppCountEl = document.getElementById("nav-app-count");
const studentSummaryEl = document.getElementById("student-summary-label");
const appsListEl = document.getElementById("applications-list-container");
const toastEl = document.getElementById("toast-banner");
const clubModalBackdrop = document.getElementById("club-modal-backdrop");
const clubModalTitle = document.getElementById("club-modal-title");
const clubModalBody = document.getElementById("club-modal-body");
const profileBackdrop = document.getElementById("profile-modal-backdrop");
const appsModalBackdrop = document.getElementById("apps-modal-backdrop");

// Page-Specific DOM References (may be null on the other page)
const clubsGridEl = document.getElementById("clubs-grid-container");
const pavilionStatusEl = document.getElementById("pavilion-status-text");
const resetFiltersBtn = document.getElementById("reset-filters-btn");
const toggleEnrolledBtn = document.getElementById("toggle-enrolled-btn");

const statTotalClubsEl = document.getElementById("stat-total-clubs");
const statMyAppsEl = document.getElementById("stat-my-apps");
const dossierStudentIdEl = document.getElementById("dossier-student-id");
const dossierGradeMajorEl = document.getElementById("dossier-grade-major");
const dossierCampusEl = document.getElementById("dossier-campus");
const dossierFreeTimeEl = document.getElementById("dossier-free-time");
const starterPromptsBoxEl = document.getElementById("starter-prompts-box");

const slipCardEl = document.getElementById("serendipity-slip-card");
const slipCodeLabelEl = document.getElementById("slip-code-label");
const slipClubNameEl = document.getElementById("slip-club-name");
const slipClubSummaryEl = document.getElementById("slip-club-summary");
const slipClubMetaEl = document.getElementById("slip-club-meta");
const slipClubActionsEl = document.getElementById("slip-club-actions");

const chatMessagesEl = document.getElementById("chat-messages-list");
const chatFormEl = document.getElementById("chat-composer-form");
const chatInputEl = document.getElementById("chat-query-input");
const chatSendBtn = document.getElementById("chat-send-btn");
const chatStopBtn = document.getElementById("chat-stop-btn");

let toastTimer = null;
function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.remove("is-hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add("is-hidden");
  }, 3400);
}

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatSimpleMarkdown(text) {
  const safe = escapeHtml(text);
  return safe
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br />");
}

function formatCatalogNo(clubId) {
  const m = String(clubId || "").match(/(\d+)$/);
  return m ? `#${m[1].padStart(3, "0")}` : String(clubId || "CLUB").toUpperCase();
}

function getApplicationRecord(clubId) {
  return state.applications.find((item) => item.club_id === clubId) || null;
}

function isClubApplied(clubId) {
  return Boolean(getApplicationRecord(clubId));
}

// ============================================================================
// Data Fetching & Global UI Synchronization
// ============================================================================

async function loadClubsAndApplications() {
  try {
    const [clubsRes, appsRes] = await Promise.all([
      fetch(`${API_BASE}/api/clubs`),
      fetch(`${API_BASE}/api/students/${encodeURIComponent(state.student.student_id)}/applications`),
    ]);
    if (clubsRes.ok) {
      state.clubs = await clubsRes.json();
    }
    if (appsRes.ok) {
      state.applications = await appsRes.json();
    }

    if (!state.spotlightClubId && state.clubs.length > 0) {
      pickRandomClubId();
    }

    renderPersonaAndStats();
    renderApplicationsView();

    if (clubsGridEl) {
      updateCategoryCounts();
      renderClubsDirectory();
    }
    if (slipCardEl) {
      renderSerendipityCompass();
    }
    if (chatMessagesEl) {
      refreshInlineChatCardButtons();
    }
  } catch (_) {
    showToast("连接后端服务失败，请确认 FastAPI 服务正在运行");
  }
}

function renderPersonaAndStats() {
  const s = state.student;
  if (studentSummaryEl) {
    studentSummaryEl.textContent = `${s.grade} · ${s.major} · ${s.campus}`;
  }
  if (navAppCountEl) {
    navAppCountEl.textContent = String(state.applications.length);
  }
  if (statTotalClubsEl) {
    statTotalClubsEl.textContent = String(state.clubs.length || 127);
  }
  if (statMyAppsEl) {
    statMyAppsEl.textContent = String(state.applications.length);
  }
  if (dossierStudentIdEl) dossierStudentIdEl.textContent = s.student_id;
  if (dossierGradeMajorEl) dossierGradeMajorEl.textContent = `${s.grade} · ${s.major}`;
  if (dossierCampusEl) dossierCampusEl.textContent = s.campus;
  if (dossierFreeTimeEl) dossierFreeTimeEl.textContent = s.free_time || "未填写（随时可调）";
}

function updateCategoryCounts() {
  const counts = {};
  for (const club of state.clubs) {
    counts[club.category] = (counts[club.category] || 0) + 1;
  }
  document.querySelectorAll("[data-count-for]").forEach((badge) => {
    const cat = badge.getAttribute("data-count-for") || "";
    badge.textContent = cat === "" ? String(state.clubs.length) : String(counts[cat] || 0);
  });
}

// ============================================================================
// Orbital Serendipity Compass (Landing Page)
// ============================================================================

function pickRandomClubId() {
  if (state.clubs.length === 0) return "";
  const candidates =
    state.clubs.length > 1
      ? state.clubs.filter((c) => c.club_id !== state.spotlightClubId)
      : state.clubs;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  state.spotlightClubId = chosen.club_id;
  return chosen.club_id;
}

function renderSerendipityCompass() {
  if (!slipCardEl) return;
  const club = state.clubs.find((c) => c.club_id === state.spotlightClubId) || state.clubs[0];
  if (!club) return;

  const applied = isClubApplied(club.club_id);
  slipCodeLabelEl.textContent = `COMPASS ${formatCatalogNo(club.club_id)} · 同频偶遇罗盘`;
  slipClubNameEl.textContent = club.name;
  slipClubSummaryEl.textContent = club.summary;
  slipClubMetaEl.textContent = `${club.category} · ${(club.campus || []).join(" / ")} · 余 ${club.remaining_quota} 名额`;

  slipClubActionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm js-open-detail" data-club-id="${escapeHtml(club.club_id)}" type="button">
      查看详情
    </button>
    ${
      applied
        ? `<button class="btn btn-cancel btn-sm js-cancel-apply" data-club-id="${escapeHtml(club.club_id)}" type="button">取消报名</button>`
        : `<button class="btn btn-primary btn-sm js-quick-apply" data-club-id="${escapeHtml(club.club_id)}" type="button" ${
            club.remaining_quota <= 0 ? "disabled" : ""
          }>一键预报名</button>`
    }
  `;
}

function triggerCompassSpin(showNotification = false) {
  if (!slipCardEl || state.clubs.length === 0) return;
  slipCardEl.classList.add("is-spinning");
  pickRandomClubId();
  renderSerendipityCompass();
  setTimeout(() => {
    slipCardEl.classList.remove("is-spinning");
  }, 360);

  if (showNotification) {
    const drawn = state.clubs.find((c) => c.club_id === state.spotlightClubId);
    if (drawn) {
      showToast(`偶遇罗盘指向：${drawn.name}（${drawn.category}）`);
    }
  }
}

// ============================================================================
// Dedicated Clubs Directory Page (clubs.html) — 6 Categories & All 127 Clubs
// ============================================================================

function syncCategoryPillHighlight() {
  document.querySelectorAll("#category-filter-group .filter-pill").forEach((btn) => {
    const cat = btn.getAttribute("data-category") || "";
    btn.classList.toggle("is-active", cat === state.filterCategory);
  });
}

function renderClubsDirectory() {
  if (!clubsGridEl) return;
  syncCategoryPillHighlight();

  const kw = state.searchKeyword.trim().toLowerCase();
  const hasAnyFilter = Boolean(
    state.filterCategory || state.filterCampus || kw || state.onlyEnrolled
  );

  if (resetFiltersBtn) resetFiltersBtn.classList.toggle("is-hidden", !hasAnyFilter);
  if (toggleEnrolledBtn) {
    toggleEnrolledBtn.classList.toggle("btn-primary", state.onlyEnrolled);
    toggleEnrolledBtn.classList.toggle("btn-outline", !state.onlyEnrolled);
  }

  const filtered = state.clubs.filter((club) => {
    if (state.filterCategory && club.category !== state.filterCategory) return false;
    if (state.filterCampus && !(club.campus || []).includes(state.filterCampus)) return false;
    if (state.onlyEnrolled && !isClubApplied(club.club_id)) return false;
    if (kw) {
      const hay = `${club.club_id} ${club.name} ${club.category} ${(club.tags || []).join(" ")} ${club.summary}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  if (pavilionStatusEl) {
    if (!hasAnyFilter) {
      pavilionStatusEl.innerHTML = `未选择特定分类 · 当前完整展示全部 <strong>${filtered.length}</strong> 个北邮注册社团`;
    } else {
      const parts = [];
      parts.push(state.filterCategory ? `分类「${escapeHtml(state.filterCategory)}」` : "全部分类");
      if (state.filterCampus) parts.push(`校区「${escapeHtml(state.filterCampus)}」`);
      if (state.onlyEnrolled) parts.push("仅已报名");
      if (kw) parts.push(`关键词“${escapeHtml(state.searchKeyword.trim())}”`);
      pavilionStatusEl.innerHTML = `${parts.join(" · ")} — 共展示 <strong>${filtered.length}</strong> / ${state.clubs.length} 个社团`;
    }
  }

  if (filtered.length === 0) {
    clubsGridEl.innerHTML = `
      <div class="application-empty">
        <div style="font-weight:700; color:var(--ink-indigo); margin-bottom:0.35rem;">没有找到符合当前筛选条件的社团</div>
        <div style="font-size:0.85rem; margin-bottom:0.85rem;">你可以点击下方按钮恢复展示全部 ${state.clubs.length} 个社团，或返回首页向 AI 同行顾问提问。</div>
        <button id="empty-reset-btn" class="btn btn-outline btn-sm" type="button">显示全部社团</button>
      </div>
    `;
    const emptyReset = document.getElementById("empty-reset-btn");
    if (emptyReset) emptyReset.onclick = resetAllClubFilters;
    return;
  }

  clubsGridEl.innerHTML = filtered
    .map((club) => {
      const applied = isClubApplied(club.club_id);
      const tight = club.remaining_quota <= 8;
      const feeText = club.fee === 0 ? "免会费" : `${club.fee} 元/学期`;
      const beginnerText = club.beginner_friendly ? "零基础友好" : "需一定基础";
      const displayTags = (club.tags || []).filter((t) => t !== club.category).slice(0, 4);

      return `
        <article class="club-card ${applied ? "is-enrolled" : ""}" data-club-id="${escapeHtml(club.club_id)}">
          <div>
            <div class="club-meta-top">
              <div style="display:flex; align-items:center; gap:0.4rem;">
                <span class="orbital-index-tag">${escapeHtml(formatCatalogNo(club.club_id))}</span>
                <span class="category-tag">${escapeHtml(club.category)}</span>
              </div>
              <span class="quota-label ${tight ? "is-tight" : ""}">
                ${club.remaining_quota > 0 ? `余 ${club.remaining_quota}` : "已满"}
              </span>
            </div>

            <h2 class="club-title">${escapeHtml(club.name)}</h2>
            <p class="club-summary">${escapeHtml(club.summary)}</p>

            ${
              displayTags.length > 0
                ? `<div class="club-tag-row">${displayTags
                    .map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`)
                    .join("")}</div>`
                : ""
            }
          </div>

          <div>
            <div class="club-facts">
              <span>${escapeHtml((club.campus || []).join(" / "))}</span>
              <span>${beginnerText} · ${feeText}</span>
            </div>

            <div class="club-actions">
              <button class="btn btn-outline btn-sm js-open-detail" data-club-id="${escapeHtml(club.club_id)}" type="button">
                查看详情
              </button>

              ${
                applied
                  ? `
                    <div class="applied-action-group">
                      <span class="enrolled-badge">已预报名</span>
                      <button class="btn btn-cancel btn-sm js-cancel-apply" data-club-id="${escapeHtml(club.club_id)}" type="button">
                        取消报名
                      </button>
                    </div>
                  `
                  : `
                    <button
                      class="btn btn-primary btn-sm js-quick-apply"
                      data-club-id="${escapeHtml(club.club_id)}"
                      type="button"
                      ${club.remaining_quota <= 0 ? "disabled" : ""}
                    >
                      一键预报名
                    </button>
                  `
              }
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function resetAllClubFilters() {
  state.filterCategory = "";
  state.filterCampus = "";
  state.searchKeyword = "";
  state.onlyEnrolled = false;
  const campusSel = document.getElementById("campus-filter-select");
  const searchInp = document.getElementById("club-search-input");
  if (campusSel) campusSel.value = "";
  if (searchInp) searchInp.value = "";
  renderClubsDirectory();
}

// ============================================================================
// Personal Enrollment Passbook Rendering (Shared by Landing & Clubs Modal)
// ============================================================================

function renderApplicationsView() {
  if (!appsListEl) return;
  if (state.applications.length === 0) {
    appsListEl.innerHTML = `
      <div class="application-empty">
        <div style="font-weight:700; color:var(--ink-indigo); margin-bottom:0.3rem;">暂无招新投递凭证</div>
        <div style="font-size:0.85rem;">在「社团名录」或「AI 顾问推荐卡片」中点击「一键预报名」即可生成投递凭证，且随时可在此一键取消撤回。</div>
      </div>
    `;
    return;
  }

  appsListEl.innerHTML = state.applications
    .map((app) => {
      const club = state.clubs.find((c) => c.club_id === app.club_id);
      const clubName = club ? club.name : app.club_id;
      const categoryText = club ? `${club.category} · ${(club.campus || []).join(" / ")}` : "";
      const fromAi = app.source === "dify_agent";
      const timeStr = new Date(app.created_at).toLocaleString("zh-CN", { hour12: false });

      return `
        <article class="application-row" data-app-no="${escapeHtml(app.application_no)}">
          <div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.35rem;">
              <strong style="font-family:var(--font-serif); font-size:1.03rem;">${escapeHtml(clubName)}</strong>
              <span class="source-tag ${fromAi ? "from-ai" : "from-web"}">
                ${fromAi ? "AI 顾问对话投递" : "社团名录投递"}
              </span>
            </div>
            ${
              categoryText
                ? `<div style="font-size:0.78rem; color:var(--ink-muted); margin-bottom:0.28rem;">${escapeHtml(categoryText)}</div>`
                : ""
            }
            <div style="font-size:0.82rem; color:var(--ink-slate);">
              凭证单号：<code style="font-family:var(--font-mono);">${escapeHtml(app.application_no)}</code>
            </div>
            <div style="font-size:0.81rem; color:var(--ink-slate); margin-top:0.18rem;">
              报名备注：${escapeHtml(app.reason || "个人兴趣匹配投递")}
            </div>
          </div>

          <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; padding-top:0.6rem; border-top:1px dashed var(--line-soft); flex-wrap:wrap;">
            <span style="font-size:0.76rem; color:var(--ink-muted);">待面试通知 · ${escapeHtml(timeStr)}</span>
            <div style="display:flex; gap:0.4rem;">
              <button class="btn btn-outline btn-sm js-open-detail" data-club-id="${escapeHtml(app.club_id)}" type="button">
                查看社团
              </button>
              <button class="btn btn-cancel btn-sm js-cancel-apply" data-club-id="${escapeHtml(app.club_id)}" type="button">
                取消报名
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

// ============================================================================
// Club Detail Modal, One-Click Apply & One-Click Cancel
// ============================================================================

function openClubDetailModal(clubId) {
  const club = state.clubs.find((c) => c.club_id === clubId);
  if (!club || !clubModalBackdrop) return;
  const appRecord = getApplicationRecord(club.club_id);

  clubModalTitle.textContent = `${club.name}（${formatCatalogNo(club.club_id)}）`;
  clubModalBody.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:0.8rem; font-size:0.89rem;">
      <div style="display:flex; flex-wrap:wrap; gap:0.5rem; align-items:center;">
        <span class="category-tag">${escapeHtml(club.category)}</span>
        <span style="color:var(--ink-muted); font-size:0.82rem;">校区：${escapeHtml((club.campus || []).join(" / "))}</span>
        <span style="color:var(--ink-muted); font-size:0.82rem;">· 活动时间：${escapeHtml((club.slots || []).join("、"))}</span>
      </div>

      <div style="line-height:1.74; color:var(--ink-indigo); background:var(--bg-alabaster); padding:0.88rem; border-radius:var(--radius-sm); border:1px solid var(--line-soft);">
        ${escapeHtml(club.summary)}
      </div>

      ${
        (club.tags || []).length > 0
          ? `<div class="club-tag-row" style="margin-top:0;">${club.tags
              .map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`)
              .join("")}</div>`
          : ""
      }

      <div style="display:flex; justify-content:space-between; font-size:0.83rem; color:var(--ink-slate);">
        <span>收录认证：${escapeHtml(club.achievements || "北京邮电大学注册学生社团")}</span>
        <span>剩余名额：<strong style="color:var(--indigo-cobalt);">${club.remaining_quota} 人</strong></span>
      </div>

      ${
        appRecord
          ? `
            <div style="padding:0.8rem; border-radius:var(--radius-sm); background:var(--bg-indigo-tint); color:var(--indigo-deep); display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap;">
              <div>
                <div style="font-weight:700;">你已预报名该社团</div>
                <div style="font-size:0.78rem; font-family:var(--font-mono);">凭证单号：${escapeHtml(appRecord.application_no)}</div>
              </div>
              <button id="modal-cancel-apply-btn" class="btn btn-cancel btn-sm" type="button">
                取消该预报名
              </button>
            </div>
          `
          : `
            <div class="form-field" style="margin-top:0.2rem;">
              <label for="modal-apply-reason">填写一句简短报名说明（选填）：</label>
              <input id="modal-apply-reason" class="input-control" type="text" placeholder="如：对社团活动很感兴趣，周末时间充裕可参加" />
            </div>
            <div style="display:flex; justify-content:flex-end; gap:0.5rem; margin-top:0.25rem;">
              <button id="modal-confirm-apply-btn" class="btn btn-primary" type="button" ${club.remaining_quota <= 0 ? "disabled" : ""}>
                确认提交预报名
              </button>
            </div>
          `
      }
    </div>
  `;
  clubModalBackdrop.classList.remove("is-hidden");

  const confirmBtn = document.getElementById("modal-confirm-apply-btn");
  if (confirmBtn) {
    confirmBtn.onclick = async () => {
      const reasonInput = document.getElementById("modal-apply-reason");
      await submitClubApplication(club.club_id, reasonInput ? reasonInput.value : "");
      clubModalBackdrop.classList.add("is-hidden");
    };
  }

  const cancelBtn = document.getElementById("modal-cancel-apply-btn");
  if (cancelBtn) {
    cancelBtn.onclick = async () => {
      await cancelClubApplication(club.club_id);
      clubModalBackdrop.classList.add("is-hidden");
    };
  }
}

async function submitClubApplication(clubId, reasonText = "") {
  const club = state.clubs.find((c) => c.club_id === clubId);
  const defaultReason = reasonText.trim() || `${state.student.grade}${state.student.major}同学在线预报名`;

  try {
    const res = await fetch(`${API_BASE}/api/clubs/apply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        club_id: clubId,
        student_id: state.student.student_id,
        reason: defaultReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.detail || "提交预报名失败");
      return;
    }
    showToast(`预报名成功！凭证：${data.application_no}（${club ? club.name : clubId}）`);
    await loadClubsAndApplications();
    saveChatSnapshot();
  } catch (_) {
    showToast("网络请求异常，请稍后重试");
  }
}

async function cancelClubApplication(clubId) {
  const club = state.clubs.find((c) => c.club_id === clubId);
  try {
    const res = await fetch(`${API_BASE}/api/clubs/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        club_id: clubId,
        student_id: state.student.student_id,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.detail || "取消报名失败");
      return;
    }
    showToast(data.message || `已取消【${club ? club.name : clubId}】的预报名，名额已释放`);
    await loadClubsAndApplications();
    saveChatSnapshot();
  } catch (_) {
    showToast("网络请求异常，请稍后重试");
  }
}

// ============================================================================
// AI Companion Studio & Session Persistence (Landing Page)
// ============================================================================

function saveChatSnapshot() {
  if (!chatMessagesEl) return;
  try {
    sessionStorage.setItem(
      CHAT_SESSION_KEY,
      JSON.stringify({
        studentId: state.student.student_id,
        conversationId: state.conversationId,
        html: chatMessagesEl.innerHTML,
      })
    );
  } catch (_) {}
}

function restoreOrInitChat() {
  if (!chatMessagesEl) return;
  try {
    const raw = sessionStorage.getItem(CHAT_SESSION_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && saved.studentId === state.student.student_id && saved.html) {
        state.conversationId = saved.conversationId || "";
        chatMessagesEl.innerHTML = saved.html;
        chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
        return;
      }
    }
  } catch (_) {}
  renderWelcomeChatMessage();
}

function clearChatSnapshot() {
  try {
    sessionStorage.removeItem(CHAT_SESSION_KEY);
  } catch (_) {}
}

function renderStarterPromptDispatches() {
  if (!starterPromptsBoxEl) return;
  starterPromptsBoxEl.innerHTML = STARTER_PROMPTS.map(
    (p) => `<button class="starter-chip js-starter-prompt" type="button">${escapeHtml(p)}</button>`
  ).join("");
}

function renderWelcomeChatMessage() {
  if (!chatMessagesEl) return;
  chatMessagesEl.innerHTML = "";
  const row = document.createElement("div");
  row.className = "msg-row is-assistant";
  row.innerHTML = `
    <div class="msg-bubble">
      <div>你好！我是北邮 <strong>社团同行顾问</strong>，已接入全校 127 个注册社团知识库与多轮推荐工作流。</div>
      <div style="margin-top:0.38rem; color:var(--ink-slate); font-size:0.83rem;">
        已同步你的画像：<strong>${escapeHtml(state.student.grade)} · ${escapeHtml(state.student.major)}（${escapeHtml(state.student.campus)}）</strong>。你可以在左侧勾选三维偏好一键组合提问，或直接输入任何社团问题。
      </div>
    </div>
  `;
  chatMessagesEl.appendChild(row);
}

function extractClubCardsFence(rawAnswer) {
  const fenceRegex = /```club-cards\s*([\s\S]*?)```/;
  const match = rawAnswer.match(fenceRegex);
  let cards = [];
  if (match && match[1]) {
    try {
      cards = JSON.parse(match[1].trim());
    } catch (_) {
      cards = [];
    }
  }
  const cleanProse = rawAnswer.replace(/```club-cards[\s\S]*$/, "").trim();
  return { cleanProse, cards };
}

function buildInlineCardsHtml(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return "";
  return cards
    .map((c) => {
      const applied = isClubApplied(c.club_id);
      const liveClub = state.clubs.find((item) => item.club_id === c.club_id);
      const quotaText = liveClub ? `余 ${liveClub.remaining_quota} 名额` : c.quota_status || "招新中";

      return `
        <div class="inline-rec-card" data-inline-club-id="${escapeHtml(c.club_id)}">
          <div class="inline-rec-info">
            <div class="inline-rec-name">${escapeHtml(c.name)}</div>
            <div class="inline-rec-sub">
              <span class="match-score">匹配度 ${escapeHtml(c.match || 92)}%</span> · ${escapeHtml(c.category || "北邮社团")} · ${escapeHtml(quotaText)}
            </div>
          </div>
          <div style="display:flex; gap:0.35rem; flex-shrink:0;">
            <button class="btn btn-outline btn-sm js-open-detail" data-club-id="${escapeHtml(c.club_id)}" type="button">详情</button>
            ${
              applied
                ? `<button class="btn btn-cancel btn-sm js-inline-toggle js-cancel-apply" data-club-id="${escapeHtml(c.club_id)}" type="button">取消报名</button>`
                : `<button class="btn btn-primary btn-sm js-inline-toggle js-inline-apply" data-club-id="${escapeHtml(c.club_id)}" type="button">一键报名</button>`
            }
          </div>
        </div>
      `;
    })
    .join("");
}

function refreshInlineChatCardButtons() {
  document.querySelectorAll(".js-inline-toggle").forEach((btn) => {
    const cid = btn.getAttribute("data-club-id");
    if (isClubApplied(cid)) {
      btn.textContent = "取消报名";
      btn.className = "btn btn-cancel btn-sm js-inline-toggle js-cancel-apply";
    } else {
      btn.textContent = "一键报名";
      btn.className = "btn btn-primary btn-sm js-inline-toggle js-inline-apply";
    }
  });
}

async function sendChatQuery(queryText) {
  if (!chatMessagesEl) return;
  const query = queryText.trim();
  if (!query || state.abortController) return;

  const studioSec = document.getElementById("ai-concierge-section");
  if (studioSec) studioSec.scrollIntoView({ behavior: "smooth", block: "nearest" });

  const userRow = document.createElement("div");
  userRow.className = "msg-row is-user";
  userRow.innerHTML = `<div class="msg-bubble">${escapeHtml(query)}</div>`;
  chatMessagesEl.appendChild(userRow);

  const botRow = document.createElement("div");
  botRow.className = "msg-row is-assistant";
  botRow.innerHTML = `
    <div class="thought-trace is-hidden"></div>
    <div class="msg-bubble">正在检索北邮 127 社团档案并为你匹配…</div>
    <div class="inline-rec-list"></div>
    <div class="msg-feedback-bar is-hidden"></div>
  `;
  chatMessagesEl.appendChild(botRow);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;

  const thoughtEl = botRow.querySelector(".thought-trace");
  const bubbleEl = botRow.querySelector(".msg-bubble");
  const cardsListEl = botRow.querySelector(".inline-rec-list");
  const feedbackBarEl = botRow.querySelector(".msg-feedback-bar");

  chatInputEl.value = "";
  chatSendBtn.classList.add("is-hidden");
  chatStopBtn.classList.remove("is-hidden");

  const controller = new AbortController();
  state.abortController = controller;
  let fullAnswer = "";
  let hasAgentChunks = false;
  let finalMessageId = "";

  try {
    const resp = await fetch(`${API_BASE}/api/ai/club-chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        query,
        conversation_id: state.conversationId,
        student: state.student,
      }),
    });

    if (!resp.ok || !resp.body) {
      bubbleEl.textContent = "抱歉，推荐服务暂时繁忙，请稍后再试。";
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let sseBuffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });

      const lines = sseBuffer.split("\n");
      sseBuffer = lines.pop() || "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith("event:") || !line.startsWith("data:")) continue;

        let evt;
        try {
          evt = JSON.parse(line.slice(5).trim());
        } catch (_) {
          continue;
        }

        if (evt.task_id) state.currentTaskId = evt.task_id;
        if (evt.conversation_id) state.conversationId = evt.conversation_id;
        if (evt.message_id) finalMessageId = evt.message_id;

        if (evt.event === "agent_thought" && (evt.tool || evt.thought)) {
          thoughtEl.classList.remove("is-hidden");
          thoughtEl.textContent = evt.tool
            ? `已调用工具 ${evt.tool}：${evt.thought || "正在核验社团档案与名额…"}`
            : evt.thought;
        } else if (evt.event === "agent_message") {
          hasAgentChunks = true;
          fullAnswer += evt.answer || "";
        } else if (evt.event === "message") {
          if (!hasAgentChunks) {
            fullAnswer += evt.answer || "";
          }
        } else if (evt.event === "error") {
          fullAnswer += `\n[服务提示：${evt.message || "生成中断"}]`;
        }

        const { cleanProse, cards } = extractClubCardsFence(fullAnswer);
        if (cleanProse) {
          bubbleEl.innerHTML = formatSimpleMarkdown(cleanProse);
        }
        if (cards.length > 0) {
          cardsListEl.innerHTML = buildInlineCardsHtml(cards);
        }
        chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
      }
    }

    if (finalMessageId) {
      feedbackBarEl.classList.remove("is-hidden");
      feedbackBarEl.innerHTML = `
        <span>推荐契合你的想法吗？</span>
        <button class="feedback-btn js-feedback" data-msg-id="${escapeHtml(finalMessageId)}" data-rating="like" type="button">有帮助</button>
        <button class="feedback-btn js-feedback" data-msg-id="${escapeHtml(finalMessageId)}" data-rating="dislike" type="button">不够准</button>
      `;
    }
    saveChatSnapshot();
    await loadClubsAndApplications();
  } catch (err) {
    if (err.name === "AbortError") {
      bubbleEl.innerHTML += `<div style="color:var(--ink-muted); font-size:0.8rem; margin-top:0.35rem;">（已手动停止生成）</div>`;
    } else {
      bubbleEl.textContent = "网络连接中断，请检查后端服务状态。";
    }
  } finally {
    state.abortController = null;
    state.currentTaskId = "";
    chatStopBtn.classList.add("is-hidden");
    chatSendBtn.classList.remove("is-hidden");
    saveChatSnapshot();
  }
}

// ============================================================================
// Event Bindings (Shared + Page-Conditional)
// ============================================================================

// 1. Landing Page Exclusive Controls
if (CURRENT_PAGE === "landing") {
  const heroAiBtn = document.getElementById("hero-cta-ai-btn");
  if (heroAiBtn) {
    heroAiBtn.onclick = () => {
      document.getElementById("ai-concierge-section").scrollIntoView({ behavior: "smooth" });
      setTimeout(() => chatInputEl && chatInputEl.focus(), 350);
    };
  }

  const heroDrawBtn = document.getElementById("hero-random-draw-btn");
  if (heroDrawBtn) {
    heroDrawBtn.onclick = () => {
      triggerCompassSpin(true);
      slipCardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
  }

  const redrawBtn = document.getElementById("redraw-specimen-btn");
  if (redrawBtn) {
    redrawBtn.onclick = () => triggerCompassSpin(false);
  }

  const tunerBox = document.getElementById("resonance-tuner-box");
  if (tunerBox) {
    tunerBox.addEventListener("click", (e) => {
      const pill = e.target.closest(".tuner-pill");
      if (!pill) return;
      const axisEl = pill.closest(".tuner-axis");
      if (!axisEl) return;
      const axisKey = axisEl.getAttribute("data-axis");
      axisEl.querySelectorAll(".tuner-pill").forEach((b) => b.classList.remove("is-chosen"));
      pill.classList.add("is-chosen");
      if (axisKey) {
        state.tuner[axisKey] = pill.getAttribute("data-val") || pill.textContent.trim();
      }
    });
  }

  const composeBtn = document.getElementById("compose-tuner-query-btn");
  if (composeBtn) {
    composeBtn.onclick = () => {
      const s = state.student;
      const t = state.tuner;
      const composed = `我在${s.campus}（${s.grade}${s.major}），对「${t.interest}」很感兴趣；时间上「${t.time}」，希望社团氛围「${t.social}」，请帮我推荐 2~3 个最契合的北邮社团。`;
      sendChatQuery(composed);
    };
  }

  const dossierEditBtn = document.getElementById("dossier-edit-profile-btn");
  if (dossierEditBtn) dossierEditBtn.onclick = openProfileModal;

  if (chatFormEl) {
    chatFormEl.onsubmit = (e) => {
      e.preventDefault();
      sendChatQuery(chatInputEl.value);
    };
  }

  if (chatInputEl) {
    chatInputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendChatQuery(chatInputEl.value);
      }
    });
  }

  if (chatStopBtn) {
    chatStopBtn.onclick = () => {
      if (state.currentTaskId) {
        fetch(
          `${API_BASE}/api/ai/chat-stop/${encodeURIComponent(state.currentTaskId)}?student_id=${encodeURIComponent(state.student.student_id)}`,
          { method: "POST" }
        ).catch(() => {});
      }
      if (state.abortController) {
        state.abortController.abort();
      }
    };
  }

  const newChatBtn = document.getElementById("new-chat-btn");
  if (newChatBtn) {
    newChatBtn.onclick = () => {
      state.conversationId = "";
      clearChatSnapshot();
      renderWelcomeChatMessage();
      showToast("已开启全新对话上下文");
    };
  }

  renderStarterPromptDispatches();
  restoreOrInitChat();
}

// 2. Clubs Directory Page Exclusive Controls (clubs.html)
if (CURRENT_PAGE === "clubs") {
  const catGroup = document.getElementById("category-filter-group");
  if (catGroup) {
    catGroup.addEventListener("click", (e) => {
      const pill = e.target.closest(".filter-pill");
      if (!pill) return;
      const clickedCat = pill.getAttribute("data-category") || "";
      state.filterCategory =
        clickedCat !== "" && state.filterCategory === clickedCat ? "" : clickedCat;
      renderClubsDirectory();
    });
  }

  const campusSel = document.getElementById("campus-filter-select");
  if (campusSel) {
    campusSel.onchange = (e) => {
      state.filterCampus = e.target.value;
      renderClubsDirectory();
    };
  }

  const searchInp = document.getElementById("club-search-input");
  if (searchInp) {
    searchInp.oninput = (e) => {
      state.searchKeyword = e.target.value;
      renderClubsDirectory();
    };
  }

  if (toggleEnrolledBtn) {
    toggleEnrolledBtn.onclick = () => {
      state.onlyEnrolled = !state.onlyEnrolled;
      renderClubsDirectory();
    };
  }

  if (resetFiltersBtn) {
    resetFiltersBtn.onclick = resetAllClubFilters;
  }

  const openAppsModalBtn = document.getElementById("open-apps-modal-btn");
  if (openAppsModalBtn && appsModalBackdrop) {
    openAppsModalBtn.onclick = () => {
      renderApplicationsView();
      appsModalBackdrop.classList.remove("is-hidden");
    };
  }

  const closeAppsModalBtn = document.getElementById("close-apps-modal-btn");
  if (closeAppsModalBtn && appsModalBackdrop) {
    closeAppsModalBtn.onclick = () => {
      appsModalBackdrop.classList.add("is-hidden");
    };
  }
}

// 3. Shared Delegated Actions (Detail / Apply / Cancel / Starter Prompt / Feedback)
document.body.addEventListener("click", (e) => {
  const detailBtn = e.target.closest(".js-open-detail");
  if (detailBtn) {
    openClubDetailModal(detailBtn.getAttribute("data-club-id"));
    return;
  }

  const cancelBtn = e.target.closest(".js-cancel-apply");
  if (cancelBtn) {
    cancelClubApplication(cancelBtn.getAttribute("data-club-id"));
    return;
  }

  const quickApplyBtn = e.target.closest(".js-quick-apply, .js-inline-apply");
  if (quickApplyBtn) {
    submitClubApplication(quickApplyBtn.getAttribute("data-club-id"));
    return;
  }

  const starterBtn = e.target.closest(".js-starter-prompt");
  if (starterBtn) {
    sendChatQuery(starterBtn.textContent || "");
    return;
  }

  const fbBtn = e.target.closest(".js-feedback");
  if (fbBtn) {
    const msgId = fbBtn.getAttribute("data-msg-id");
    const rating = fbBtn.getAttribute("data-rating");
    fbBtn.parentElement.querySelectorAll(".feedback-btn").forEach((b) => b.classList.remove("is-selected"));
    fbBtn.classList.add("is-selected");
    fetch(`${API_BASE}/api/ai/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message_id: msgId, rating, student_id: state.student.student_id }),
    }).catch(() => {});
    showToast("感谢反馈！已同步记录");
  }
});

// 4. Shared Modals & Profile Persistence
function openProfileModal() {
  if (!profileBackdrop) return;
  document.getElementById("profile-student-id").value = state.student.student_id;
  document.getElementById("profile-grade").value = state.student.grade;
  document.getElementById("profile-major").value = state.student.major;
  document.getElementById("profile-campus").value = state.student.campus;
  document.getElementById("profile-free-time").value = state.student.free_time;
  profileBackdrop.classList.remove("is-hidden");
}

const editProfileBtn = document.getElementById("edit-profile-btn");
if (editProfileBtn) editProfileBtn.onclick = openProfileModal;

const closeClubModalBtn = document.getElementById("close-club-modal-btn");
if (closeClubModalBtn) {
  closeClubModalBtn.onclick = () => clubModalBackdrop.classList.add("is-hidden");
}

const closeProfileModalBtn = document.getElementById("close-profile-modal-btn");
if (closeProfileModalBtn) {
  closeProfileModalBtn.onclick = () => profileBackdrop.classList.add("is-hidden");
}

[clubModalBackdrop, profileBackdrop, appsModalBackdrop].forEach((backdrop) => {
  if (!backdrop) return;
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) backdrop.classList.add("is-hidden");
  });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (clubModalBackdrop) clubModalBackdrop.classList.add("is-hidden");
    if (profileBackdrop) profileBackdrop.classList.add("is-hidden");
    if (appsModalBackdrop) appsModalBackdrop.classList.add("is-hidden");
  }
});

const profileForm = document.getElementById("profile-edit-form");
if (profileForm) {
  profileForm.onsubmit = async (e) => {
    e.preventDefault();
    state.student = {
      student_id: document.getElementById("profile-student-id").value.trim() || "20260188",
      grade: document.getElementById("profile-grade").value.trim(),
      major: document.getElementById("profile-major").value.trim(),
      campus: document.getElementById("profile-campus").value,
      free_time: document.getElementById("profile-free-time").value.trim(),
    };
    persistStudent(state.student);
    profileBackdrop.classList.add("is-hidden");
    state.conversationId = "";
    clearChatSnapshot();
    await loadClubsAndApplications();
    if (CURRENT_PAGE === "landing") {
      renderWelcomeChatMessage();
    }
    showToast("学生匹配画像已更新并同步全站");
  };
}

// Boot Data Load
loadClubsAndApplications();
