/**
 * VoyAgent Chat Stream & Agent Tool-Calling Simulation
 * FIT3161 - Personal AI Travel Companion
 */

class VoyAgentChat {
  constructor(app) {
    this.app = app;
    this.messagesContainer = document.getElementById("messages-feed");
    this.textarea = document.getElementById("chat-prompt-input");
    this.sendBtn = document.getElementById("btn-send");
    this.isStreaming = false;

    this.initEvents();
  }

  init() {
    // Lifecycle hook
  }

  initEvents() {
    if (this.textarea) {
      this.textarea.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          this.handleSend();
        }
      });

      // Auto-expand textarea without accidental scrollbars
      this.textarea.addEventListener("input", () => {
        const minH = window.innerWidth <= 768 ? 44 : 26;
        this.textarea.style.height = `${minH}px`;
        const newHeight = Math.max(minH, Math.min(this.textarea.scrollHeight, 120));
        this.textarea.style.height = newHeight + "px";
        this.textarea.style.overflowY = this.textarea.scrollHeight > 120 ? "auto" : "hidden";
      });
    }

    if (this.sendBtn) {
      this.sendBtn.addEventListener("click", () => this.handleSend());
    }
  }

  handleSend() {
    const text = this.textarea.value.trim();
    if (!text || this.isStreaming) return;

    this.textarea.value = "";
    this.textarea.style.height = window.innerWidth <= 768 ? "44px" : "26px";
    this.textarea.style.overflowY = "hidden";

    // Hide welcome hero if still visible
    const hero = document.getElementById("welcome-hero-state");
    if (hero) hero.style.display = "none";

    // Append user message
    this.appendUserMessage(text);

    // Simulate Agent Thinking & Tool Calling
    this.simulateAgentResponse(text);
  }

  appendUserMessage(text) {
    const row = document.createElement("div");
    row.className = "message-row user is-entering";
    row.innerHTML = `
      <div class="message-content">
        <div class="message-bubble">${this.escapeHtml(text)}</div>
      </div>
      <div class="message-avatar user-avatar">ME</div>
    `;
    this.messagesContainer.appendChild(row);
    this.scrollToBottom();
  }

  appendAgentMessage(content) {
    const row = document.createElement("div");
    row.className = "message-row agent is-entering";
    row.innerHTML = `
      <div class="message-avatar agent-avatar">V</div>
      <div class="message-content">
        <div class="message-bubble">${this.formatMarkdown(content)}</div>
      </div>
    `;
    this.messagesContainer.appendChild(row);
    this.scrollToBottom();
  }

  appendAgentMessageWithTools({ content, toolCalls = [], ctaLabel = "", ctaAction = "" }) {
    const row = document.createElement("div");
    row.className = "message-row agent is-entering";

    const activeTools = (this.app && this.app.activeTools) || {
      weather: true, routing: true, budget: true, replanning: true
    };
    const visibleSteps = toolCalls.filter(tc => !tc.toolKey || activeTools[tc.toolKey] !== false);

    let toolBoxHtml = "";
    if (visibleSteps.length > 0) {
      const boxId = `tool-steps-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      toolBoxHtml = `
        <div class="tool-execution-box">
          <button type="button" class="tool-header-toggle" aria-expanded="true" aria-controls="${boxId}" onclick="const wrap=document.getElementById('${boxId}'); const exp=this.getAttribute('aria-expanded')==='true'; this.setAttribute('aria-expanded', String(!exp)); wrap.classList.toggle('is-collapsed', exp); wrap.setAttribute('aria-hidden', String(exp));">
            <span style="display: inline-flex; align-items: center; gap: 6px;">
              ${window.VoyAgentIcons ? window.VoyAgentIcons.get('sparkles', { size: 14 }) : ''}
              <span>Agent Tool Execution Trace</span>
            </span>
            <span class="tool-header-right">
              <span class="tool-badge-counter">${visibleSteps.length} ${visibleSteps.length === 1 ? 'tool' : 'tools'} run</span>
              <span class="tool-chevron" aria-hidden="true">${window.VoyAgentIcons ? window.VoyAgentIcons.get('chevron-down', { size: 14 }) : ''}</span>
            </span>
          </button>
          <div class="tool-steps-collapse" id="${boxId}" aria-hidden="false">
            <div class="tool-steps-list">
              ${visibleSteps.map(step => `
                <div class="tool-step-item">
                  <div class="step-left">
                    ${window.VoyAgentIcons ? window.VoyAgentIcons.get(step.icon || 'check', { size: 14 }) : ''}
                    <span><strong>${this.escapeHtml(step.step)}</strong> — ${this.escapeHtml(step.detail)}</span>
                  </div>
                  <span class="step-status-ok">
                    ${window.VoyAgentIcons ? window.VoyAgentIcons.get('check', { size: 12 }) : ''}
                    <span>Done</span>
                  </span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      `;
    }

    const ctaHtml = ctaLabel && ctaAction
      ? `<div class="chat-bubble-cta-row"><button type="button" class="btn-jump-itinerary" onclick="${ctaAction}">${this.escapeHtml(ctaLabel)}</button></div>`
      : "";

    row.innerHTML = `
      <div class="message-avatar agent-avatar">V</div>
      <div class="message-content">
        ${toolBoxHtml}
        <div class="message-bubble">
          ${this.formatMarkdown(content)}
          ${ctaHtml}
        </div>
      </div>
    `;
    this.messagesContainer.appendChild(row);
    this.scrollToBottom();
  }

  simulateAgentResponse(promptText) {
    this.isStreaming = true;
    if (this.sendBtn) this.sendBtn.disabled = true;
    if (this.app && typeof this.app.setAgentStatus === "function") {
      this.app.setAgentStatus("Planning itinerary...", true);
    }

    // Show temporary typing row
    const typingRow = document.createElement("div");
    typingRow.className = "message-row agent typing-row is-entering";
    typingRow.innerHTML = `
      <div class="message-avatar agent-avatar">V</div>
      <div class="message-content">
        <div class="message-bubble typing-dots">
          <span class="dot"></span>
          <span class="dot"></span>
          <span class="dot"></span>
        </div>
      </div>
    `;
    this.messagesContainer.appendChild(typingRow);
    this.scrollToBottom();

    const lowerPrompt = promptText.toLowerCase();
    const isReplanIntent = /(rain|monsoon|shower|storm|downpour|replan|indoor|下雨|暴雨|重规划)/i.test(promptText);

    let tripKey = null;
    if (lowerPrompt.includes("penang") || promptText.includes("槟城") || lowerPrompt.includes("george town") || lowerPrompt.includes("georgetown")) {
      tripKey = "penang";
    } else if (lowerPrompt.includes("melaka") || lowerPrompt.includes("malacca") || promptText.includes("马六甲")) {
      tripKey = "melaka";
    } else if (lowerPrompt.includes("kinabalu") || lowerPrompt.includes("sabah") || promptText.includes("亚庇") || promptText.includes("沙巴")) {
      tripKey = "kotakinabalu";
    } else if (lowerPrompt.includes("kuala lumpur") || /\bkl\b/i.test(promptText) || promptText.includes("吉隆坡") || lowerPrompt.includes("malaysia") || promptText.includes("马来西亚")) {
      tripKey = "kl";
    }

    setTimeout(() => {
      if (typingRow.parentNode) {
        typingRow.parentNode.removeChild(typingRow);
      }

      // 1. Direct monsoon / rain replanning intent (Honest per-city handling — never silently hijacks!)
      if (isReplanIntent) {
        const targetReplanKey = tripKey || this.app.currentTripKey || "kl";
        const supportedReplanCities = ["kl", "penang", "melaka"];

        if (!supportedReplanCities.includes(targetReplanKey)) {
          const activeTrip = window.VOYAGENT_DATA.trips[targetReplanKey];
          const activeName = activeTrip ? activeTrip.destination : "your active trip";
          this.appendAgentMessageWithTools({
            content: `No afternoon rain disruption is modeled for **${activeName}** — your current itinerary has been kept intact.\n\n` +
                     `Automated Day 2 indoor rain backups are available for **Kuala Lumpur**, **Penang**, and **Melaka**. Try asking:\n` +
                     `- "Adapt Kuala Lumpur Day 2 for afternoon monsoon rain"\n` +
                     `- "Switch Melaka Day 2 to sheltered indoor venues"`
          });
          this.isStreaming = false;
          if (this.sendBtn) this.sendBtn.disabled = false;
          if (this.app && typeof this.app.setAgentStatus === "function") {
            this.app.setAgentStatus(this.app.currentTripKey ? "Itinerary Ready" : "Ready for Destination", false);
          }
          return;
        }

        // Strict hard-gate check: respect paused Weather Guard or Dynamic Replanning tools
        const weatherPaused = this.app.activeTools && this.app.activeTools.weather === false;
        const replanPaused = this.app.activeTools && this.app.activeTools.replanning === false;
        if (weatherPaused || replanPaused) {
          const pausedNames = [
            weatherPaused ? "**Weather Guard**" : "",
            replanPaused ? "**Dynamic Replanning**" : ""
          ].filter(Boolean).join(" and ");
          const targetTripObj = window.VOYAGENT_DATA.trips[targetReplanKey];
          const destName = targetTripObj ? targetTripObj.destination : "your active trip";
          this.appendAgentMessageWithTools({
            content: `${pausedNames} ${weatherPaused && replanPaused ? "are" : "is"} currently paused in **Agent Tools**, so automatic rain rerouting for **${destName}** was not executed.\n\n` +
                     `Resume the paused ${weatherPaused && replanPaused ? "tools" : "tool"} below to switch Day 2 into sheltered indoor alternatives.`,
            ctaLabel: "Resume & Switch to Indoor Backup",
            ctaAction: `voyAgentApp.resumeAndTriggerRainReplan('${targetReplanKey}')`
          });
          this.isStreaming = false;
          if (this.sendBtn) this.sendBtn.disabled = false;
          if (this.app && typeof this.app.setAgentStatus === "function") {
            this.app.setAgentStatus("Agent Tool Paused", false);
          }
          return;
        }

        if (this.app.currentTripKey !== targetReplanKey) {
          this.app.loadTrip(targetReplanKey, { keepChat: true });
        }
        this.app.itinerary.switchDay(2);
        this.app.itinerary.triggerRainReplanning({ skipScroll: true });
        const replannedTrip = window.VOYAGENT_DATA.trips[targetReplanKey];
        const replanDataset = this.app.itinerary.getReplanDataset(targetReplanKey);
        this.appendAgentMessageWithTools({
          content: `Switched **${replannedTrip.destination} · Day 2** to sheltered indoor venues (${replanDataset && replanDataset.budgetDelta ? replanDataset.budgetDelta.label : 'budget recalculated'}).\n\n` +
                   `Route Map, Budget Guard, and Weather Radar are synced — you can inspect the diff or revert anytime from the Day 2 banner.`,
          ctaLabel: "Jump to Day 2 Plan ↑",
          ctaAction: "voyAgentApp.scrollToItinerary('#replanning-banner')"
        });
        this.isStreaming = false;
        if (this.sendBtn) this.sendBtn.disabled = false;
        if (this.app && typeof this.app.setAgentStatus === "function") {
          this.app.setAgentStatus("Rain Plan Active", false);
        }
        return;
      }

      // 2. Honest response when destination is outside current Malaysia prototype dataset
      if (!tripKey) {
        this.appendAgentMessageWithTools({
          content: `This frontend prototype currently includes full road-snapped itineraries for **Kuala Lumpur**, **Penang**, **Melaka**, and **Kota Kinabalu**.\n\n` +
                   `Your current itinerary has been kept intact. Try asking:\n` +
                   `- "Plan a 4-day Penang foodie & heritage trip"\n` +
                   `- "Plan 3 days in Melaka historic riverwalk"\n` +
                   `- "Simulate afternoon monsoon rain in Kuala Lumpur"`
        });
        this.isStreaming = false;
        if (this.sendBtn) this.sendBtn.disabled = false;
        if (this.app && typeof this.app.setAgentStatus === "function") {
          this.app.setAgentStatus(this.app.currentTripKey ? "Itinerary Ready" : "Ready for Destination", false);
        }
        return;
      }

      const targetTrip = window.VOYAGENT_DATA.trips[tripKey];
      const persona = (this.app && this.app.activePersona) || "Solo / Couple";

      let weatherHighlight = "Tropical climate (31-33°C), with monsoon rain tracking and sheltered rerouting enabled.";
      if (tripKey === "penang") {
        weatherHighlight = "Warm coastal breeze (30-32°C), with shaded heritage five-foot-ways and Day 2 coastal shower protection.";
      } else if (tripKey === "melaka") {
        weatherHighlight = "Pleasant Straits breeze (31-33°C), with covered riverwalks and colonial shaded precincts.";
      } else if (tripKey === "kotakinabalu") {
        weatherHighlight = "Crisp highland & coastal sea breeze (22-31°C), with island marine weather radar enabled.";
      }

      const activeTools = (this.app && this.app.activeTools) || { weather: true, routing: true, budget: true, replanning: true };
      const liveBudget = this.app.getAdjustedBudget(targetTrip, false);
      const budgetEnabled = activeTools.budget !== false;
      const weatherEnabled = activeTools.weather !== false;

      const planToolCalls = [
        { toolKey: "weather", step: "Weather Radar Check", detail: `${targetTrip.destination} ${targetTrip.duration} forecast grounded`, icon: "cloud-rain" },
        { toolKey: "routing", step: "Road-Snapped Routing", detail: `Calculated multi-modal transit & walking legs`, icon: "navigation" },
        { toolKey: "budget", step: "Budget Guard Allocation", detail: `${liveBudget.allocated} planned under ${liveBudget.total} cap`, icon: "wallet" },
        { toolKey: "replanning", step: "Persona & Backup Readiness", detail: `Tuned highlights for ${persona} pace`, icon: "sparkles" }
      ];

      // Load trip BEFORE appending reply so itinerary height changes never push the agent bubble below the fold
      this.app.loadTrip(tripKey, { keepChat: true });

      const budgetLine = budgetEnabled
        ? `- **Budget Guard**: ${liveBudget.allocated} planned under ${liveBudget.total} cap${liveBudget.overBudget ? ` (over cap by ${this.app.formatRm(Math.abs(liveBudget.remaining))})` : ""}`
        : `- **Budget Guard**: Paused in Agent Tools — resume to run live cap & cost checks`;
      const weatherLine = weatherEnabled
        ? `- **Weather Outlook**: ${weatherHighlight}`
        : `- **Weather Outlook**: Weather Guard paused in Agent Tools — resume to enable live rain alerts`;

      this.appendAgentMessageWithTools({
        toolCalls: planToolCalls,
        content: `Created a **${persona}** travel blueprint for **${targetTrip.destination}**!\n\n` +
                 `- **Duration**: ${targetTrip.duration}\n` +
                 `${budgetLine}\n` +
                 `${weatherLine}`,
        ctaLabel: "Jump to Updated Itinerary ↑",
        ctaAction: "voyAgentApp.scrollToItinerary()"
      });

      this.isStreaming = false;
      if (this.sendBtn) this.sendBtn.disabled = false;
      if (this.app && typeof this.app.setAgentStatus === "function") {
        this.app.setAgentStatus("Itinerary Ready", false);
      }
    }, 900);
  }

  sendPresetPrompt(promptText) {
    if (this.textarea) {
      this.textarea.value = promptText;
      this.handleSend();
    }
  }

  scrollToBottom() {
    if (!this.messagesContainer) return;
    const snap = () => {
      if (this.messagesContainer) {
        this.messagesContainer.scrollTo({ top: this.messagesContainer.scrollHeight, behavior: "auto" });
      }
    };
    snap();
    requestAnimationFrame(snap);
  }

  escapeHtml(str) {
    return str.replace(/[&<>"']/g, function(m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m];
    });
  }

  formatMarkdown(str) {
    const lines = this.escapeHtml(str).split("\n");
    const html = [];
    let inList = false;

    for (const rawLine of lines) {
      const line = rawLine.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>").trim();
      if (line.startsWith("- ")) {
        if (!inList) {
          html.push('<ul class="chat-md-list">');
          inList = true;
        }
        html.push(`<li>${line.slice(2)}</li>`);
      } else {
        if (inList) {
          html.push("</ul>");
          inList = false;
        }
        if (line === "") {
          html.push('<div class="chat-md-gap"></div>');
        } else {
          html.push(`<p class="chat-md-p">${line}</p>`);
        }
      }
    }
    if (inList) html.push("</ul>");
    return html.join("");
  }
}

window.VoyAgentChat = VoyAgentChat;
