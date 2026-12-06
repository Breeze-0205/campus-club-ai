/* ==========================================================================
   校园社团智能推荐门户 · Frontend Application Logic (Vanilla JS + SSE Stream)
   Connects directly to FastAPI Backend (/api/clubs, /api/ai/club-chat, etc.)
   ========================================================================== */

const API_BASE = ""; // 同源部署留空；若前后端分域部署改为 "https://api.your-domain.com"

const state = {
  clubs: [],
  applications: [],
  activeView: "directory",
  filterCategory: "",
  filterCampus: "",
  searchKeyword: "",
  conversationId: "",
  currentTaskId: "",
  abortController: null,
  student: {
    student_id: "20260188",
    grade: "大一",
    major: "计算机科学与技术",
    campus: "沙河校区",
    free_time: "周六全天, 周日晚",
  },
};

const STARTER_PROMPTS = [
  "我是大一计算机系，在沙河校区，推荐能打机器人或算法比赛的社团",
  "平时课业比较忙，推荐零基础友好、轻松社交的运动或兴趣社团",
  "想找能参加公益支教或科技助老的志愿服务类社团",
];

// DOM Elements
const clubsGridEl = document.getElementById("clubs-grid-container");
const appsListEl = document.getElementById("applications-list-container");
const navAppCountEl = document.getElementById("nav-app-count");
const studentSummaryEl = document.getElementById("student-summary-label");
const chatMessagesEl = document.getElementById("chat-messages-list");
const chatFormEl = document.getElementById("chat-composer-form");
const chatInputEl = document.getElementById("chat-query-input");
const chatSendBtn = document.getElementById("chat-send-btn");
const chatStopBtn = document.getElementById("chat-stop-btn");
const toastEl = document.getElementById("toast-banner");

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove("is-hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add("is-hidden");
  }, 3200);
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

function isClubApplied(clubId) {
  return state.applications.some((item) => item.club_id === clubId);
}

// ============================================================================
// Data Fetching & State Sync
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
    renderHeaderProfile();
    renderClubsDirectory();
    renderApplicationsView();
  } catch (err) {
    showToast("连接后端服务失败，请确认 FastAPI 已启动");
  }
}

function renderHeaderProfile() {
  const s = state.student;
  studentSummaryEl.textContent = `${s.grade} · ${s.major}（${s.campus} | 学号 ${s.student_id}）`;
  navAppCountEl.textContent = String(state.applications.length);
}

// ============================================================================
// Club Directory & Applications Rendering
// ============================================================================

function renderClubsDirectory() {
  const kw = state.searchKeyword.trim().toLowerCase();
  const filtered = state.clubs.filter((club) => {
    if (state.filterCategory && club.category !== state.filterCategory) return false;
    if (state.filterCampus && !(club.campus || []).includes(state.filterCampus)) return false;
    if (kw) {
      const hay = `${club.name} ${club.category} ${(club.tags || []).join(" ")} ${club.summary}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    clubsGridEl.innerHTML = `<div style="grid-column:1/-1; padding:2rem; text-align:center; color:var(--ink-muted);">没有找到符合筛选条件的社团，试试在右侧向 AI 推荐顾问提问吧！</div>`;
    return;
  }

  clubsGridEl.innerHTML = filtered
    .map((club) => {
      const applied = isClubApplied(club.club_id);
      const tight = club.remaining_quota <= 8;
      const feeText = club.fee === 0 ? "免会费" : `${club.fee} 元/学期`;
      const beginnerText = club.beginner_friendly ? "零基础友好" : "需一定基础";

      return `
        <article class="club-card" data-club-id="${escapeHtml(club.club_id)}">
          <div>
            <div class="club-meta-top">
              <span class="category-tag">${escapeHtml(club.category)}</span>
              <span class="quota-label ${tight ? "is-tight" : ""}">
                ${club.remaining_quota > 0 ? `余 ${club.remaining_quota} 名额` : "名额已满"}
              </span>
            </div>
            <h2 class="club-title">${escapeHtml(club.name)}</h2>
            <p class="club-summary">${escapeHtml(club.summary)}</p>
          </div>

          <div>
            <div class="club-facts">
              <span>时间：${escapeHtml((club.slots || []).join("、"))}</span>
              <span>校区：${escapeHtml((club.campus || []).join("/"))}</span>
              <span>${beginnerText} · ${feeText}</span>
            </div>
            <div class="club-actions" style="margin-top:0.75rem;">
              <button class="btn btn-outline js-open-detail" data-club-id="${escapeHtml(club.club_id)}" type="button">
                查看详情
              </button>
              ${
                applied
                  ? `<button class="btn btn-applied" type="button" disabled>已投递报名</button>`
                  : `<button class="btn btn-primary js-quick-apply" data-club-id="${escapeHtml(club.club_id)}" type="button" ${
                      club.remaining_quota <= 0 ? "disabled" : ""
                    }>一键预报名</button>`
              }
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderApplicationsView() {
  if (state.applications.length === 0) {
    appsListEl.innerHTML = `
      <div class="application-row" style="justify-content:center; padding:2.2rem; color:var(--ink-muted);">
        暂未投递任何社团。你可以在「社团广场」或右侧「AI 推荐卡片」中一键投递报名！
      </div>
    `;
    return;
  }

  appsListEl.innerHTML = state.applications
    .map((app) => {
      const club = state.clubs.find((c) => c.club_id === app.club_id);
      const clubName = club ? club.name : app.club_id;
      const fromAi = app.source === "dify_agent";
      const timeStr = new Date(app.created_at).toLocaleString("zh-CN", { hour12: false });

      return `
        <div class="application-row">
          <div>
            <div style="display:flex; align-items:center; gap:0.55rem; margin-bottom:0.25rem;">
              <strong style="font-size:1rem;">${escapeHtml(clubName)}</strong>
              <span class="source-tag ${fromAi ? "from-ai" : "from-web"}">
                ${fromAi ? "Dify 插件对话投递" : "网页门户投递"}
              </span>
            </div>
            <div style="font-size:0.82rem; color:var(--ink-secondary);">
              单号：<code>${escapeHtml(app.application_no)}</code> · 投递说明：${escapeHtml(app.reason || "个人兴趣匹配投递")}
            </div>
          </div>
          <div style="text-align:right; font-size:0.8rem; color:var(--ink-muted);">
            <div style="color:var(--accent); font-weight:600;">待面试通知</div>
            <div>${escapeHtml(timeStr)}</div>
          </div>
        </div>
      `;
    })
    .join("");
}

// ============================================================================
// Club Detail Modal & One-Click Apply
// ============================================================================

const clubModalBackdrop = document.getElementById("club-modal-backdrop");
const clubModalTitle = document.getElementById("club-modal-title");
const clubModalBody = document.getElementById("club-modal-body");

function openClubDetailModal(clubId) {
  const club = state.clubs.find((c) => c.club_id === clubId);
  if (!club) return;
  const applied = isClubApplied(club.club_id);

  clubModalTitle.textContent = club.name;
  clubModalBody.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:0.75rem; font-size:0.88rem;">
      <div><strong>所属类别：</strong>${escapeHtml(club.category)}（${escapeHtml((club.campus || []).join(" / "))}）</div>
      <div><strong>固定活动时段：</strong>${escapeHtml((club.slots || []).join("、"))}</div>
      <div><strong>社团简介：</strong>${escapeHtml(club.summary)}</div>
      <div><strong>往期荣誉：</strong>${escapeHtml(club.achievements || "校级优秀社团")}</div>
      <div><strong>当前剩余名额：</strong><span style="color:var(--accent); font-weight:700;">${club.remaining_quota} 人</span></div>
      ${
        applied
          ? `<div style="padding:0.65rem; border-radius:6px; background:var(--accent-soft); color:var(--accent); font-weight:600;">你已成功投递该社团，可在顶部「我的招新投递」查看单号。</div>`
          : `
            <div class="form-field" style="margin-top:0.35rem;">
              <label for="modal-apply-reason">填写一句简短报名说明（选填）：</label>
              <input id="modal-apply-reason" class="input-control" type="text" placeholder="如：熟悉 Python，周六全天可参加集训" />
            </div>
            <div style="display:flex; justify-content:flex-end; margin-top:0.4rem;">
              <button id="modal-confirm-apply-btn" class="btn btn-primary" data-club-id="${escapeHtml(club.club_id)}" type="button">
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
}

async function submitClubApplication(clubId, reasonText = "") {
  const club = state.clubs.find((c) => c.club_id === clubId);
  const defaultReason = reasonText.trim() || `${state.student.grade}${state.student.major}学生在线预报名`;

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
      showToast(data.detail || "提交报名失败");
      return;
    }
    showToast(`报名成功！单号：${data.application_no}（${club ? club.name : clubId}）`);
    await loadClubsAndApplications();
    refreshInlineChatCardButtons();
  } catch (err) {
    showToast("网络请求异常，请重试");
  }
}

// ============================================================================
// AI Advisor Chat & Real SSE Stream Parser (Dify BFF Protocol)
// ============================================================================

function renderWelcomeChatMessage() {
  chatMessagesEl.innerHTML = "";
  const row = document.createElement("div");
  row.className = "msg-row is-assistant";
  row.innerHTML = `
    <div class="msg-bubble">
      <div>同学你好！我是接入 <strong>Dify + 课表冲突检测插件</strong> 的社团智能推荐顾问。</div>
      <div style="margin-top:0.35rem; color:var(--ink-secondary); font-size:0.83rem;">
        已自动识别你的登录画像：<strong>${escapeHtml(state.student.grade)} · ${escapeHtml(state.student.major)}（${escapeHtml(state.student.campus)}）</strong>。点击下方常见问题或直接输入你的需求：
      </div>
      <div class="starter-chips">
        ${STARTER_PROMPTS.map(
          (p) => `<button class="starter-chip js-starter-prompt" type="button">${escapeHtml(p)}</button>`
        ).join("")}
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
  // Remove complete or in-progress ```club-cards fence from displayed prose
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
        <div class="inline-rec-card">
          <div class="inline-rec-info">
            <div class="inline-rec-name">${escapeHtml(c.name)}</div>
            <div class="inline-rec-sub">
              <span class="match-score">匹配度 ${escapeHtml(c.match)}%</span> · ${escapeHtml(c.category || "")} · ${escapeHtml(quotaText)}
            </div>
          </div>
          <div style="display:flex; gap:0.35rem; flex-shrink:0;">
            <button class="btn btn-outline js-open-detail" style="padding:0.3rem 0.55rem; font-size:0.76rem;" data-club-id="${escapeHtml(c.club_id)}" type="button">详情</button>
            <button
              class="btn ${applied ? "btn-applied" : "btn-primary"} js-inline-apply"
              style="padding:0.3rem 0.6rem; font-size:0.76rem;"
              data-club-id="${escapeHtml(c.club_id)}"
              type="button"
              ${applied ? "disabled" : ""}
            >
              ${applied ? "已报名" : "一键报名"}
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

function refreshInlineChatCardButtons() {
  document.querySelectorAll(".js-inline-apply").forEach((btn) => {
    const cid = btn.getAttribute("data-club-id");
    if (isClubApplied(cid)) {
      btn.textContent = "已报名";
      btn.className = "btn btn-applied js-inline-apply";
      btn.disabled = true;
    }
  });
}

async function sendChatQuery(queryText) {
  const query = queryText.trim();
  if (!query || state.abortController) return;

  // 1. Append User Message
  const userRow = document.createElement("div");
  userRow.className = "msg-row is-user";
  userRow.innerHTML = `<div class="msg-bubble">${escapeHtml(query)}</div>`;
  chatMessagesEl.appendChild(userRow);

  // 2. Append Assistant Streaming Container
  const botRow = document.createElement("div");
  botRow.className = "msg-row is-assistant";
  botRow.innerHTML = `
    <div class="thought-trace is-hidden"></div>
    <div class="msg-bubble">正在连接 Dify 智能体分析中…</div>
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
        if (!line || line.startsWith("event:")) continue;
        if (!line.startsWith("data:")) continue;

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
            ? `已调用工具 ${evt.tool}：${evt.thought || "正在核验社团课表与实时名额…"}`
            : evt.thought;
        } else if (evt.event === "agent_message") {
          hasAgentChunks = true;
          fullAnswer += evt.answer || "";
        } else if (evt.event === "message") {
          // Dify 新版 Agent 在收尾时可能下发一条完整重复的 message 事件；仅在 Chatflow 模式下追加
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

    // Stream completed: render 👍/👎 feedback controls & reload club quotas in case Agent applied via tool
    if (finalMessageId) {
      feedbackBarEl.classList.remove("is-hidden");
      feedbackBarEl.innerHTML = `
        <span>推荐有帮助吗？</span>
        <button class="feedback-btn js-feedback" data-msg-id="${escapeHtml(finalMessageId)}" data-rating="like" type="button">有帮助</button>
        <button class="feedback-btn js-feedback" data-msg-id="${escapeHtml(finalMessageId)}" data-rating="dislike" type="button">不够准</button>
      `;
    }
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
  }
}

// ============================================================================
// Event Listeners & Initialization
// ============================================================================

document.getElementById("nav-tab-directory").onclick = (e) => {
  e.currentTarget.classList.add("is-active");
  document.getElementById("nav-tab-applications").classList.remove("is-active");
  document.getElementById("view-directory").classList.remove("is-hidden");
  document.getElementById("view-applications").classList.add("is-hidden");
};

document.getElementById("nav-tab-applications").onclick = (e) => {
  e.currentTarget.classList.add("is-active");
  document.getElementById("nav-tab-directory").classList.remove("is-active");
  document.getElementById("view-applications").classList.remove("is-hidden");
  document.getElementById("view-directory").classList.add("is-hidden");
  loadClubsAndApplications();
};

document.getElementById("category-filter-group").addEventListener("click", (e) => {
  const pill = e.target.closest(".filter-pill");
  if (!pill) return;
  document.querySelectorAll("#category-filter-group .filter-pill").forEach((b) => b.classList.remove("is-active"));
  pill.classList.add("is-active");
  state.filterCategory = pill.getAttribute("data-category") || "";
  renderClubsDirectory();
});

document.getElementById("campus-filter-select").onchange = (e) => {
  state.filterCampus = e.target.value;
  renderClubsDirectory();
};

document.getElementById("club-search-input").oninput = (e) => {
  state.searchKeyword = e.target.value;
  renderClubsDirectory();
};

document.body.addEventListener("click", (e) => {
  const detailBtn = e.target.closest(".js-open-detail");
  if (detailBtn) {
    openClubDetailModal(detailBtn.getAttribute("data-club-id"));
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
    });
    showToast("感谢反馈！已回传至 Dify 标注后台");
  }
});

document.getElementById("close-club-modal-btn").onclick = () => {
  clubModalBackdrop.classList.add("is-hidden");
};

// Profile Modal
const profileBackdrop = document.getElementById("profile-modal-backdrop");
document.getElementById("edit-profile-btn").onclick = () => {
  document.getElementById("profile-student-id").value = state.student.student_id;
  document.getElementById("profile-grade").value = state.student.grade;
  document.getElementById("profile-major").value = state.student.major;
  document.getElementById("profile-campus").value = state.student.campus;
  document.getElementById("profile-free-time").value = state.student.free_time;
  profileBackdrop.classList.remove("is-hidden");
};

document.getElementById("close-profile-modal-btn").onclick = () => {
  profileBackdrop.classList.add("is-hidden");
};

document.getElementById("profile-edit-form").onsubmit = async (e) => {
  e.preventDefault();
  state.student = {
    student_id: document.getElementById("profile-student-id").value.trim() || "20260188",
    grade: document.getElementById("profile-grade").value.trim(),
    major: document.getElementById("profile-major").value.trim(),
    campus: document.getElementById("profile-campus").value,
    free_time: document.getElementById("profile-free-time").value.trim(),
  };
  profileBackdrop.classList.add("is-hidden");
  state.conversationId = "";
  await loadClubsAndApplications();
  renderWelcomeChatMessage();
  showToast("学生画像已更新，下一轮对话将自动同步给 Dify");
};

// Chat Composer & Stop
chatFormEl.onsubmit = (e) => {
  e.preventDefault();
  sendChatQuery(chatInputEl.value);
};

chatInputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendChatQuery(chatInputEl.value);
  }
});

chatStopBtn.onclick = async () => {
  if (state.currentTaskId) {
    fetch(`${API_BASE}/api/ai/chat-stop/${encodeURIComponent(state.currentTaskId)}?student_id=${encodeURIComponent(state.student.student_id)}`, {
      method: "POST",
    }).catch(() => {});
  }
  if (state.abortController) {
    state.abortController.abort();
  }
};

document.getElementById("new-chat-btn").onclick = () => {
  state.conversationId = "";
  renderWelcomeChatMessage();
};

// Boot
loadClubsAndApplications();
renderWelcomeChatMessage();
