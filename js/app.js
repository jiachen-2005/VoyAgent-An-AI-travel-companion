/**
 * VoyAgent Main Application Controller
 * FIT3161 - Personal AI Travel Companion
 * Professional UI with unified SVG icons & verified POI review/feedback modal
 */

class VoyAgentApp {
  constructor() {
    this.currentTripKey = "kl";
    this.activeWorkspaceTab = "map";
    this.activePersona = "Solo / Couple";
    this.activeTools = { weather: true, routing: true, budget: true, replanning: true };
    this.customBudgetCaps = {};
    this.removedSlots = {};
    this.userReviews = {};
    this.dismissedTips = {};
    this._frozenBudgetSnapshots = {};
    this._starGradSeq = 0;
    this.currentModalSlotId = null;
    this.lastModalTrigger = null;
    this.selectedFeedbackRating = 5;
    this.helpfulVotes = new Set();
    this._themeTransitionId = 0;

    // Module instances
    this.map = null;
    this.itinerary = null;
    this.chat = null;

    this.restoreSessionData();
    document.addEventListener("DOMContentLoaded", () => this.init());
  }

  restoreSessionData() {
    try {
      const raw = localStorage.getItem("voyagent-session-v1");
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.currentTripKey !== undefined) this.currentTripKey = saved.currentTripKey;
      if (saved.activePersona) this.activePersona = saved.activePersona;
      if (saved.activeTools && typeof saved.activeTools === "object") {
        this.activeTools = { ...this.activeTools, ...saved.activeTools };
      }
      if (saved.customBudgetCaps && typeof saved.customBudgetCaps === "object") {
        this.customBudgetCaps = saved.customBudgetCaps;
      }
      if (saved.removedSlots && typeof saved.removedSlots === "object") {
        this.removedSlots = saved.removedSlots;
      }
      if (saved.userReviews && typeof saved.userReviews === "object") {
        this.userReviews = saved.userReviews;
      }
      if (Array.isArray(saved.helpfulVotes)) {
        this.helpfulVotes = new Set(saved.helpfulVotes);
      }
      if (saved.dismissedTips && typeof saved.dismissedTips === "object") {
        this.dismissedTips = saved.dismissedTips;
      }
      this._restoredDay = saved.activeDay || 1;
      this._restoredReplan = Boolean(saved.isReplannedDay2);
    } catch (_) {
      // Ignore malformed storage
    }
  }

  saveSessionState() {
    try {
      const payload = {
        currentTripKey: this.currentTripKey,
        activeDay: this.itinerary ? this.itinerary.activeDay : 1,
        isReplannedDay2: this.itinerary ? this.itinerary.isReplannedDay2 : false,
        activePersona: this.activePersona,
        activeTools: this.activeTools,
        customBudgetCaps: this.customBudgetCaps,
        removedSlots: this.removedSlots,
        userReviews: this.userReviews,
        helpfulVotes: Array.from(this.helpfulVotes),
        dismissedTips: this.dismissedTips
      };
      localStorage.setItem("voyagent-session-v1", JSON.stringify(payload));
    } catch (_) {
      // Storage unavailable
    }
  }

  init() {
    // 1. Initialize Leaflet Map
    if (window.VoyAgentMap) {
      this.map = new VoyAgentMap("leaflet-map");
      this.map.init();
    }

    // 2. Initialize Itinerary Engine
    if (window.VoyAgentItinerary) {
      this.itinerary = new VoyAgentItinerary(this);
    }

    // 3. Initialize Chat & Agent Stream
    if (window.VoyAgentChat) {
      this.chat = new VoyAgentChat(this);
      if (typeof this.chat.init === "function") {
        this.chat.init();
      }
    }

    // 4. Setup Theme Toggle
    this.initTheme();

    // 5. Setup UI Event Listeners
    this.setupEventListeners();

    // 5b. Sync restored persona, tools, sidebar budget caps, trip count, and companion tip banner
    this.syncPersonaChipsUI();
    this.syncToolChipsUI();
    this.syncSidebarTripCaps();
    const tripsCountEl = document.getElementById("sidebar-trips-count");
    if (tripsCountEl && window.VOYAGENT_DATA && window.VOYAGENT_DATA.trips) {
      const n = Object.keys(window.VOYAGENT_DATA.trips).length;
      tripsCountEl.textContent = `${n} ${n === 1 ? "Trip" : "Trips"}`;
    }
    const tipBanner = document.getElementById("initial-companion-banner");
    if (tipBanner && this.dismissedTips && this.dismissedTips[this.currentTripKey]) {
      tipBanner.style.display = "none";
    }

    // 5c. Setup Responsive Drawer Defaults (auto-collapse <= 1024px)
    this.initResponsiveDrawers();
    requestAnimationFrame(() => this.updateWorkspaceTabIndicator(false));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => this.updateWorkspaceTabIndicator(false));
    }

    // 6. Restore Session Trip or New Trip View
    if (this.currentTripKey && window.VOYAGENT_DATA.trips[this.currentTripKey]) {
      this.loadTrip(this.currentTripKey, {
        activeDay: this._restoredDay || 1,
        isReplannedDay2: Boolean(this._restoredReplan),
        silent: true
      });
    } else {
      this.startNewTrip({ silent: true });
    }

    // 7. Global Keyboard Listeners & Power-User Shortcuts
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        this.closeReviewModal();
        this.closeInfoModal();
        this.closeToolsPopover();
        this.closeMapLegend();
        if (window.innerWidth <= 1024) {
          this.closeCompactDrawers();
        }
        return;
      }

      // Focus trap inside open review/info modal & block background shortcuts while open
      const modalCard = document.querySelector("#review-modal-overlay.open .review-modal-card, #info-modal-overlay.open .review-modal-card");
      if (modalCard) {
        if (e.key === "Tab") {
          this.trapModalFocus(e, modalCard);
        }
        return;
      }

      // Skip shortcuts when typing inside inputs
      const tag = document.activeElement && document.activeElement.tagName;
      const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (!inField && e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const promptInput = document.getElementById("chat-prompt-input");
        if (promptInput) promptInput.focus();
      } else if (!inField && e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        this.openInfoModal("help");
      } else if (e.altKey && ["1", "2", "3", "4"].includes(e.key)) {
        const dayNum = parseInt(e.key, 10);
        if (this.itinerary && this.itinerary.currentTrip && dayNum <= this.itinerary.currentTrip.days.length) {
          e.preventDefault();
          this.itinerary.switchDay(dayNum);
        }
      } else if (e.altKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        this.switchWorkspaceTab("map", { revealWorkspace: true });
      } else if (e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        this.switchWorkspaceTab("budget", { revealWorkspace: true });
      } else if (!inField && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        if (this.itinerary && this.itinerary.removedStack && this.itinerary.removedStack.length > 0) {
          e.preventDefault();
          this.itinerary.undoLastRemove();
        }
      } else if (e.altKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        this.switchWorkspaceTab("weather", { revealWorkspace: true });
      }
    });

    // Roving Left/Right arrow-key navigation on ARIA tablists & star rating radiogroup
    document.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;

      const radio = e.target && e.target.closest && e.target.closest('#feedback-star-picker [role="radio"]');
      if (radio) {
        e.preventDefault();
        const currentStar = parseInt(radio.dataset.star, 10) || this.selectedFeedbackRating || 5;
        const delta = (e.key === "ArrowRight" || e.key === "ArrowUp") ? 1 : -1;
        const nextStar = Math.min(5, Math.max(1, currentStar + delta));
        this.setFeedbackRating(nextStar, true);
        return;
      }

      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const tab = e.target && e.target.closest && e.target.closest('[role="tab"]');
      if (!tab) return;
      const tablist = tab.closest('[role="tablist"]');
      if (!tablist) return;
      const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
      const idx = tabs.indexOf(tab);
      if (idx === -1 || tabs.length < 2) return;
      e.preventDefault();
      const nextIdx = e.key === "ArrowRight" ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
      tabs[nextIdx].focus();
      tabs[nextIdx].click();
    });
  }

  setupEventListeners() {
    // Sidebar toggle (Mobile & Desktop collapse)
    const btnToggleSidebar = document.getElementById("btn-toggle-sidebar");
    const sidebar = document.getElementById("sidebar-panel");
    const workspace = document.getElementById("workspace-panel");
    if (btnToggleSidebar && sidebar) {
      btnToggleSidebar.addEventListener("click", () => {
        const willOpen = sidebar.classList.contains("collapsed");
        if (window.innerWidth <= 1024 && willOpen && workspace) {
          workspace.classList.add("collapsed");
        }
        sidebar.classList.toggle("collapsed");
        this.syncDrawerState();
      });
    }

    // Right Workspace toggle
    const btnToggleWorkspace = document.getElementById("btn-toggle-workspace");
    if (btnToggleWorkspace && workspace) {
      btnToggleWorkspace.addEventListener("click", () => {
        const willOpen = workspace.classList.contains("collapsed");
        if (window.innerWidth <= 1024 && willOpen && sidebar) {
          sidebar.classList.add("collapsed");
        }
        workspace.classList.toggle("collapsed");
        this.syncDrawerState();
        if (willOpen) {
          setTimeout(() => this.updateWorkspaceTabIndicator(false), 60);
        }
        if (this.map && this.map.map) {
          setTimeout(() => this.map.map.invalidateSize(), 300);
        }
      });
    }

    // Compact Drawer Close Buttons & Scrim
    const scrim = document.getElementById("drawer-scrim");
    if (scrim) {
      scrim.addEventListener("click", () => this.closeCompactDrawers());
    }
    const btnCloseSidebar = document.getElementById("btn-close-sidebar");
    if (btnCloseSidebar) {
      btnCloseSidebar.addEventListener("click", () => this.closeCompactDrawers());
    }
    const btnCloseWorkspace = document.getElementById("btn-close-workspace");
    if (btnCloseWorkspace) {
      btnCloseWorkspace.addEventListener("click", () => this.closeCompactDrawers());
    }

    // Mobile Bottom Navigation Bar (Plan / Map / Budget / Weather)
    document.querySelectorAll(".mobile-nav-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const view = btn.dataset.mobileView;
        if (view === "plan") {
          this.closeCompactDrawers();
        } else {
          if (sidebar) sidebar.classList.add("collapsed");
          if (workspace) workspace.classList.remove("collapsed");
          this.switchWorkspaceTab(view);
          this.syncDrawerState();
        }
      });
    });

    // Workspace tab switching (Map, Budget, Weather)
    document.querySelectorAll(".workspace-nav-tabs .tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        this.switchWorkspaceTab(tab);
      });
    });

    // Theme toggle
    const btnTheme = document.getElementById("btn-theme-toggle");
    if (btnTheme) {
      btnTheme.addEventListener("click", () => this.toggleTheme());
    }

    // New Trip Button in Sidebar
    const btnNewTrip = document.getElementById("btn-new-trip");
    if (btnNewTrip) {
      btnNewTrip.addEventListener("click", () => this.startNewTrip());
    }

    // Persona Quick-Switch Chips
    document.querySelectorAll(".persona-chip").forEach(chip => {
      chip.addEventListener("click", () => {
        const persona = chip.dataset.persona;
        if (!persona) return;
        this.activePersona = persona;
        this.syncPersonaChipsUI();
        let matchSummary = `Tailoring highlights for ${persona}`;
        if (this.itinerary && this.itinerary.currentTrip) {
          this.itinerary.render();
          const dayNum = this.itinerary.activeDay || 1;
          const matches = typeof this.itinerary.countPersonaMatchesForActiveDay === "function"
            ? this.itinerary.countPersonaMatchesForActiveDay()
            : 0;
          const tripMatches = typeof this.itinerary.countPersonaMatchesForTrip === "function"
            ? this.itinerary.countPersonaMatchesForTrip()
            : matches;
          matchSummary = matches > 0
            ? `${persona}: ${matches} curated ${matches === 1 ? "pick" : "picks"} on Day ${dayNum} (${tripMatches} across trip).`
            : `${persona}: 0 picks on Day ${dayNum} (${tripMatches} across other days).`;
        }
        this.saveSessionState();
        this.showToast(matchSummary);
      });
    });

    // Companion Tip Banner Actions (View Day 2 navigates without dismissing across cities)
    const btnJumpDay2 = document.getElementById("btn-tip-jump-day2");
    if (btnJumpDay2) {
      btnJumpDay2.addEventListener("click", () => {
        if (!this.currentTripKey) this.loadTrip("kl");
        if (this.itinerary) this.itinerary.switchDay(2);
      });
    }

    const btnDismissTip = document.getElementById("btn-dismiss-tip");
    if (btnDismissTip) {
      btnDismissTip.addEventListener("click", () => {
        this.dismissCompanionBanner(this.currentTripKey);
      });
    }

    // Agent Tools Popover & Real Tool Toggles
    const btnToolsPopover = document.getElementById("btn-tools-popover");
    const toolsPanel = document.getElementById("tools-popover-panel");
    if (btnToolsPopover && toolsPanel) {
      btnToolsPopover.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = !toolsPanel.classList.contains("is-open");
        toolsPanel.classList.toggle("is-open", willOpen);
        toolsPanel.setAttribute("aria-hidden", String(!willOpen));
        btnToolsPopover.setAttribute("aria-expanded", String(willOpen));
      });
      document.addEventListener("click", (e) => {
        if (toolsPanel.classList.contains("is-open") && !toolsPanel.contains(e.target) && !btnToolsPopover.contains(e.target)) {
          this.closeToolsPopover();
        }
      });
    }

    document.querySelectorAll(".tool-chip-toggle").forEach(chip => {
      chip.addEventListener("click", () => {
        const key = chip.dataset.tool;
        if (!key) return;
        const nextEnabled = !this.activeTools[key];
        if (key === "budget") {
          if (!nextEnabled && this.itinerary && this.itinerary.currentTrip) {
            const trip = this.itinerary.currentTrip;
            this._frozenBudgetSnapshots[trip.id] = this.getAdjustedBudget(trip, Boolean(this.itinerary.isReplannedDay2));
          } else if (nextEnabled) {
            this._frozenBudgetSnapshots = {};
          }
        }
        this.activeTools[key] = nextEnabled;
        this.applyToolStateAcrossPanels();
        const label = chip.dataset.label || chip.querySelector(".tool-chip-name")?.textContent.trim() || chip.textContent.trim();
        this.showToast(`${label} ${this.activeTools[key] ? "enabled" : "paused"}.`);
      });
    });

    // About / Help Triggers & Collapsible Map Legend
    const btnAbout = document.getElementById("btn-about-app");
    if (btnAbout) {
      btnAbout.addEventListener("click", () => this.openInfoModal("about"));
    }
    const btnHelp = document.getElementById("btn-help-app");
    if (btnHelp) {
      btnHelp.addEventListener("click", () => this.openInfoModal("help"));
    }
    const btnLegend = document.getElementById("btn-map-legend");
    const legendPopover = document.getElementById("map-legend-popover");
    if (btnLegend && legendPopover) {
      btnLegend.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = !legendPopover.classList.contains("is-open");
        legendPopover.classList.toggle("is-open", willOpen);
        legendPopover.setAttribute("aria-hidden", String(!willOpen));
        btnLegend.setAttribute("aria-expanded", String(willOpen));
      });
      document.addEventListener("click", (e) => {
        if (legendPopover.classList.contains("is-open") && !legendPopover.contains(e.target) && !btnLegend.contains(e.target)) {
          this.closeMapLegend();
        }
      });
    }

    // Export Button (Header + Mobile Sidebar)
    const btnExport = document.getElementById("btn-export-trip");
    if (btnExport) {
      btnExport.addEventListener("click", () => this.exportCurrentTrip());
    }
    const btnSidebarExport = document.getElementById("btn-sidebar-export");
    if (btnSidebarExport) {
      btnSidebarExport.addEventListener("click", () => this.exportCurrentTrip());
    }
    const btnSidebarHelp = document.getElementById("btn-sidebar-help");
    if (btnSidebarHelp) {
      btnSidebarHelp.addEventListener("click", () => this.openInfoModal("help"));
    }
  }

  closeToolsPopover() {
    const btnToolsPopover = document.getElementById("btn-tools-popover");
    const toolsPanel = document.getElementById("tools-popover-panel");
    if (toolsPanel) {
      toolsPanel.classList.remove("is-open");
      toolsPanel.setAttribute("aria-hidden", "true");
    }
    if (btnToolsPopover) btnToolsPopover.setAttribute("aria-expanded", "false");
  }

  closeMapLegend() {
    const btnLegend = document.getElementById("btn-map-legend");
    const legendPopover = document.getElementById("map-legend-popover");
    if (legendPopover) {
      legendPopover.classList.remove("is-open");
      legendPopover.setAttribute("aria-hidden", "true");
    }
    if (btnLegend) btnLegend.setAttribute("aria-expanded", "false");
  }

  dismissCompanionBanner(tripKey = this.currentTripKey) {
    const banner = document.getElementById("initial-companion-banner");
    const key = tripKey || "kl";
    this.dismissedTips[key] = true;
    this.saveSessionState();
    if (!banner || banner.style.display === "none") return;
    banner.classList.add("is-dismissing");
    setTimeout(() => {
      banner.style.display = "none";
      banner.classList.remove("is-dismissing");
    }, 250);
  }

  syncPersonaChipsUI() {
    document.querySelectorAll(".persona-chip").forEach(chip => {
      const isActive = chip.dataset.persona === this.activePersona;
      chip.classList.toggle("active", isActive);
      chip.setAttribute("aria-pressed", String(isActive));
    });
  }

  syncToolChipsUI() {
    let activeCount = 0;
    document.querySelectorAll(".tool-chip-toggle").forEach(chip => {
      const key = chip.dataset.tool;
      const enabled = this.activeTools[key] !== false;
      if (enabled) activeCount++;
      chip.classList.toggle("active", enabled);
      chip.setAttribute("aria-pressed", String(enabled));
    });
    const counter = document.getElementById("active-tools-count");
    if (counter) counter.textContent = String(activeCount);
    this.syncMapRoutingToolBanner();
  }

  resumeAgentTool(key) {
    if (!key) return;
    if (key === "budget") {
      this._frozenBudgetSnapshots = {};
    }
    this.activeTools[key] = true;
    this.applyToolStateAcrossPanels();
    const names = { weather: "Weather Guard", routing: "Live Routing", budget: "Budget Engine", replanning: "Dynamic Replanning" };
    this.showToast(`${names[key] || key} resumed${key === "budget" ? " and recalculated" : ""}.`, "success");
  }

  resumeAndTriggerRainReplan(tripKey) {
    this.activeTools.weather = true;
    this.activeTools.replanning = true;
    this.syncToolChipsUI();
    const targetKey = tripKey || this.currentTripKey || "kl";
    if (this.currentTripKey !== targetKey) {
      this.loadTrip(targetKey, { keepChat: true });
    }
    if (this.itinerary) {
      this.itinerary.switchDay(2);
      this.itinerary.triggerRainReplanning({ forceResume: true, skipScroll: false });
    }
    this.saveSessionState();
  }

  applyToolStateAcrossPanels() {
    this.syncToolChipsUI();
    if (this.itinerary && this.itinerary.currentTrip) {
      const trip = this.itinerary.currentTrip;
      const isReplanned = Boolean(this.itinerary.isReplannedDay2);
      this.itinerary.render();
      this.renderBudgetPanel(this.getAdjustedBudget(trip, isReplanned));
      this.renderWeatherPanel(trip.weatherForecast, trip.destination, trip.id, isReplanned);
      this.syncCompanionBanner(trip.id, trip, isReplanned);
    }
    this.saveSessionState();
  }

  syncMapRoutingToolBanner() {
    const banner = document.getElementById("map-routing-paused-banner");
    const isPaused = this.activeTools && this.activeTools.routing === false;
    if (banner) banner.hidden = !isPaused;
    if (this.map && typeof this.map.setRoutingPaused === "function") {
      this.map.setRoutingPaused(isPaused);
    }
  }

  scrollToItinerary(targetSelector = "#active-itinerary-root") {
    const target = document.querySelector(targetSelector) || document.getElementById("active-itinerary-root");
    const feed = document.getElementById("messages-feed");
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (feed) {
      feed.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  syncSidebarTripCaps() {
    document.querySelectorAll(".trip-item[data-trip]").forEach(item => {
      const key = item.dataset.trip;
      const tripData = window.VOYAGENT_DATA && window.VOYAGENT_DATA.trips && window.VOYAGENT_DATA.trips[key];
      const capEl = item.querySelector(".trip-cap-meta");
      if (tripData && capEl) {
        capEl.textContent = this.getTripBudgetCapLabel(tripData);
      }
    });
  }

  syncCompanionBanner(tripKey, tripData, isReplannedDay2 = false) {
    const banner = document.getElementById("initial-companion-banner");
    if (!banner) return;
    const day2Forecast = tripData && tripData.weatherForecast && tripData.weatherForecast[1];
    const supportsReplan = ["kl", "penang", "melaka"].includes(tripKey);
    const weatherPaused = this.activeTools && this.activeTools.weather === false;
    const isDismissedForTrip = Boolean(this.dismissedTips && this.dismissedTips[tripKey]);
    const viewingDay2 = Boolean(this.itinerary && this.itinerary.activeDay === 2);

    if (isDismissedForTrip || weatherPaused || !supportsReplan || !day2Forecast || !day2Forecast.alert || isReplannedDay2 || viewingDay2) {
      banner.style.display = "none";
      return;
    }

    const timeMap = { kl: "15:30", penang: "15:00", melaka: "16:00" };
    const areaMap = { kl: "near KLCC", penang: "over Penang Hill", melaka: "along Melaka River" };
    const textEl = banner.querySelector(".companion-tip-text");
    if (textEl) {
      textEl.innerHTML = `<strong>Day 2 Rain Backup Ready (${timeMap[tripKey] || "PM"}):</strong> Afternoon shower forecast ${areaMap[tripKey] || ""} — indoor alternatives are ready.`;
    }
    banner.classList.remove("is-dismissing");
    banner.style.display = "flex";
  }

  setAgentStatus(label, isWorking = false) {
    const textEl = document.getElementById("agent-status-text");
    const badgeEl = document.getElementById("agent-status-badge");
    if (textEl) textEl.textContent = label;
    if (badgeEl) badgeEl.classList.toggle("is-working", Boolean(isWorking));
  }

  handleBrandClick() {
    const feed = document.getElementById("messages-feed");
    if (window.innerWidth <= 1024) {
      this.closeCompactDrawers();
    }
    if (feed) {
      feed.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  initResponsiveDrawers() {
    this._wasCompact = window.innerWidth <= 1024;
    if (this._wasCompact) {
      this.closeCompactDrawers();
    } else {
      this.syncDrawerState();
    }

    window.addEventListener("resize", () => {
      const isCompact = window.innerWidth <= 1024;
      if (isCompact && !this._wasCompact) {
        this.closeCompactDrawers();
      } else if (!isCompact && this._wasCompact) {
        const sidebar = document.getElementById("sidebar-panel");
        const workspace = document.getElementById("workspace-panel");
        if (sidebar) sidebar.classList.remove("collapsed");
        if (workspace) workspace.classList.remove("collapsed");
        this.syncDrawerState();
        if (this.map && this.map.map) {
          setTimeout(() => this.map.map.invalidateSize(), 260);
        }
      }
      this._wasCompact = isCompact;
      requestAnimationFrame(() => this.updateWorkspaceTabIndicator(false));
    });
  }

  closeCompactDrawers() {
    const sidebar = document.getElementById("sidebar-panel");
    const workspace = document.getElementById("workspace-panel");
    if (sidebar) sidebar.classList.add("collapsed");
    if (workspace) workspace.classList.add("collapsed");
    this.syncDrawerState();
  }

  syncDrawerState() {
    const isCompact = window.innerWidth <= 1024;
    const sidebar = document.getElementById("sidebar-panel");
    const workspace = document.getElementById("workspace-panel");
    const scrim = document.getElementById("drawer-scrim");
    const btnSidebar = document.getElementById("btn-toggle-sidebar");
    const btnWorkspace = document.getElementById("btn-toggle-workspace");

    const sidebarOpen = sidebar && !sidebar.classList.contains("collapsed");
    const workspaceOpen = workspace && !workspace.classList.contains("collapsed");

    if (btnSidebar) btnSidebar.setAttribute("aria-expanded", String(Boolean(sidebarOpen)));
    if (btnWorkspace) btnWorkspace.setAttribute("aria-expanded", String(Boolean(workspaceOpen)));
    if (scrim) {
      scrim.classList.toggle("visible", isCompact && (sidebarOpen || workspaceOpen));
    }

    const activeMobileView = workspaceOpen ? this.activeWorkspaceTab : "plan";
    document.querySelectorAll(".mobile-nav-btn").forEach(btn => {
      const isActive = btn.dataset.mobileView === activeMobileView;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-current", isActive ? "page" : "false");
    });
  }

  initTheme() {
    const savedTheme = localStorage.getItem("voyagent-theme") || "light";
    this.currentTheme = savedTheme;
    document.documentElement.setAttribute("data-theme", savedTheme);
    this.updateThemeButton(savedTheme);
    if (this.map && typeof this.map.updateTheme === "function") {
      this.map.updateTheme(savedTheme);
    }
  }

  toggleTheme() {
    const current = this.currentTheme || document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    this.currentTheme = next;
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const applyTheme = () => {
      document.documentElement.setAttribute("data-theme", next);
      this.updateThemeButton(next, !reduceMotion);
      if (this.map && typeof this.map.updateTheme === "function") {
        this.map.updateTheme(next);
      }
    };

    if (reduceMotion) {
      applyTheme();
      localStorage.setItem("voyagent-theme", next);
      return;
    }

    if (typeof document.startViewTransition === "function") {
      if (this._activeThemeTransition && typeof this._activeThemeTransition.skipTransition === "function") {
        try { this._activeThemeTransition.skipTransition(); } catch (_) {}
      }

      const btn = document.getElementById("btn-theme-toggle");
      const rect = btn ? btn.getBoundingClientRect() : null;
      const x = rect ? rect.left + rect.width / 2 : window.innerWidth - 60;
      const y = rect ? rect.top + rect.height / 2 : 34;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      this._themeTransitionId += 1;
      const transitionId = this._themeTransitionId;
      document.documentElement.classList.add("is-theme-transitioning");

      const cleanup = () => {
        if (this._themeTransitionId === transitionId) {
          document.documentElement.classList.remove("is-theme-transitioning");
          this._activeThemeTransition = null;
        }
        localStorage.setItem("voyagent-theme", this.currentTheme);
      };

      const safetyTimer = setTimeout(cleanup, 900);
      const transition = document.startViewTransition(() => {
        applyTheme();
      });
      this._activeThemeTransition = transition;

      transition.ready.then(() => {
        if (this._themeTransitionId !== transitionId) return;
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`
            ]
          },
          {
            duration: 560,
            easing: "cubic-bezier(0.36, 0.08, 0.2, 1)",
            pseudoElement: "::view-transition-new(root)"
          }
        );
      }).catch(() => {});

      transition.finished.finally(() => {
        clearTimeout(safetyTimer);
        cleanup();
      });
      return;
    }

    // Fallback smooth surface cross-fade for browsers without View Transitions
    document.documentElement.classList.add("theme-fade-fallback");
    applyTheme();
    localStorage.setItem("voyagent-theme", next);
    setTimeout(() => {
      document.documentElement.classList.remove("theme-fade-fallback");
    }, 300);
  }

  updateThemeButton(theme, animate = false) {
    const icon = document.getElementById("theme-icon");
    const btn = document.getElementById("btn-theme-toggle");
    if (icon && window.VoyAgentIcons) {
      icon.innerHTML = window.VoyAgentIcons.get(theme === "dark" ? "moon" : "sun", { size: 15 });
      if (animate) {
        icon.classList.remove("is-switching");
        void icon.offsetWidth;
        icon.classList.add("is-switching");
      }
    }
    if (btn) {
      const nextLabel = theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
      btn.setAttribute("aria-label", nextLabel);
      btn.title = nextLabel;
      const labelSpan = btn.querySelector("#theme-label");
      if (labelSpan) {
        labelSpan.textContent = theme === "dark" ? "Dark" : "Light";
      }
    }
  }

  updateWorkspaceTabIndicator(animate = true) {
    const tablist = document.querySelector(".workspace-nav-tabs");
    const indicator = document.getElementById("workspace-tab-indicator");
    const activeBtn = tablist && tablist.querySelector(".tab-btn.active");
    if (!tablist || !indicator || !activeBtn) return;

    const width = activeBtn.offsetWidth;
    if (width <= 0) return;

    if (!animate) {
      indicator.style.transition = "none";
    }
    indicator.style.width = `${width}px`;
    indicator.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
    indicator.classList.add("is-ready");
    tablist.classList.add("has-indicator");
    if (!animate) {
      void indicator.offsetWidth;
      indicator.style.transition = "";
    }
  }

  switchWorkspaceTab(tabName, options = {}) {
    const prevTab = this.activeWorkspaceTab;
    this.activeWorkspaceTab = tabName;

    // Auto-reveal right workspace panel when invoked from Locate / Transit / Weather shortcuts
    if (options.revealWorkspace) {
      const workspace = document.getElementById("workspace-panel");
      const sidebar = document.getElementById("sidebar-panel");
      if (workspace && workspace.classList.contains("collapsed")) {
        workspace.classList.remove("collapsed");
        if (window.innerWidth <= 1024 && sidebar) {
          sidebar.classList.add("collapsed");
        }
      }
    }

    // Update tab button classes & ARIA
    document.querySelectorAll(".workspace-nav-tabs .tab-btn").forEach(btn => {
      const isSelected = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isSelected);
      btn.setAttribute("aria-selected", String(isSelected));
      btn.setAttribute("tabindex", isSelected ? "0" : "-1");
    });
    this.updateWorkspaceTabIndicator(true);

    // Directional smooth GPU view transition (Map [0] <-> Budget [1] <-> Weather [2])
    const tabOrder = { map: 0, budget: 1, weather: 2 };
    const prevIdx = tabOrder[prevTab] ?? 0;
    const nextIdx = tabOrder[tabName] ?? 0;
    const dir = nextIdx >= prevIdx ? 1 : -1;
    const targetId = `${tabName}-view-container`;

    document.querySelectorAll(".workspace-view").forEach(view => {
      const isTarget = view.id === targetId;
      const wasActive = view.classList.contains("active");

      if (isTarget && !wasActive) {
        view.style.transition = "none";
        view.style.setProperty("--view-shift", `${dir * 16}px`);
        void view.offsetWidth;
        view.style.transition = "";
        view.classList.add("active");
        view.setAttribute("aria-hidden", "false");
      } else if (!isTarget && wasActive) {
        view.style.setProperty("--view-shift", `${-dir * 16}px`);
        view.classList.remove("active");
        view.setAttribute("aria-hidden", "true");
      } else {
        view.setAttribute("aria-hidden", String(!isTarget));
      }
    });

    this.syncDrawerState();

    if (tabName === "map" && this.map && this.map.map) {
      setTimeout(() => this.map.map.invalidateSize(), 160);
    }
  }

  loadTrip(tripKey, options = {}) {
    const tripData = window.VOYAGENT_DATA.trips[tripKey];
    if (!tripData) return;

    const switchingCity = this.currentTripKey && this.currentTripKey !== tripKey;
    this.currentTripKey = tripKey;

    // Clear stale chat messages when switching cities via sidebar
    if (!options.keepChat) {
      const feed = document.getElementById("messages-feed");
      if (feed) {
        feed.querySelectorAll(".message-row").forEach(row => row.remove());
        if (switchingCity) feed.scrollTop = 0;
      }
    }

    const hero = document.getElementById("welcome-hero-state");
    if (hero) hero.style.display = "none";

    const btnExport = document.getElementById("btn-export-trip");
    if (btnExport) btnExport.disabled = false;
    const btnSidebarExport = document.getElementById("btn-sidebar-export");
    if (btnSidebarExport) btnSidebarExport.disabled = false;

    // Update concise header breadcrumb (avoids mid-slash tablet clipping) + mobile city pill
    const cityName = tripData.destination.split(",")[0].trim();
    const shortDays = tripData.duration.split("/")[0].trim();
    const titleChip = document.getElementById("header-trip-title");
    if (titleChip) {
      titleChip.textContent = `${cityName} · ${shortDays}`;
    }
    const mobilePill = document.getElementById("mobile-trip-pill");
    if (mobilePill) {
      const codeMap = { kl: "KL", penang: "PNG", melaka: "MLK", kotakinabalu: "BKI" };
      const dayNum = shortDays.replace(/[^0-9]/g, "") || "3";
      mobilePill.textContent = `${codeMap[tripKey] || cityName} · ${dayNum}D`;
    }

    // Update active history item in sidebar
    document.querySelectorAll(".trip-item").forEach(item => {
      const isActive = item.dataset.trip === tripKey;
      item.classList.toggle("active", isActive);
      item.setAttribute("aria-current", isActive ? "true" : "false");
    });

    // Load Itinerary View
    this.itinerary.loadTrip(tripData, {
      activeDay: options.activeDay || 1,
      isReplannedDay2: Boolean(options.isReplannedDay2),
      silent: Boolean(options.silent)
    });

    // Update Budget Panel (reflecting rain replan + any removed stops)
    this.renderBudgetPanel(this.getAdjustedBudget(this.itinerary.currentTrip || tripData, Boolean(options.isReplannedDay2)));

    // Update Weather Radar Panel (reflecting active rain backup state)
    this.renderWeatherPanel(tripData.weatherForecast, tripData.destination, tripKey, Boolean(options.isReplannedDay2));

    // Sync top companion banner & sidebar budget caps
    this.syncCompanionBanner(tripKey, tripData, Boolean(options.isReplannedDay2));
    this.syncSidebarTripCaps();

    this.setAgentStatus(options.isReplannedDay2 ? "Rain Plan Active" : "Itinerary Ready", false);
    this.saveSessionState();

    // Auto-close sidebar drawer on compact viewports so user sees the loaded trip immediately
    if (window.innerWidth <= 1024) {
      const sidebar = document.getElementById("sidebar-panel");
      if (sidebar) sidebar.classList.add("collapsed");
      this.syncDrawerState();
    }
  }

  parseRmNumber(str) {
    const digits = String(str || "").replace(/[^0-9.-]/g, "");
    const n = parseFloat(digits);
    return Number.isFinite(n) ? n : 0;
  }

  formatRm(num) {
    return `RM ${Math.round(num).toLocaleString("en-MY")}`;
  }

  getTripBudgetCapLabel(tripData) {
    const cap = this.customBudgetCaps[tripData.id] || this.parseRmNumber(tripData.budget.total);
    return this.formatRm(cap);
  }

  formatSignedRm(num) {
    const abs = Math.round(Math.abs(num)).toLocaleString("en-MY");
    return `${num >= 0 ? "+" : "-"}RM ${abs}`;
  }

  resolveBreakdownCategoryIndex(slot, breakdown) {
    if (!Array.isArray(breakdown) || breakdown.length === 0) return 0;
    const haystack = `${slot.category || ""} ${slot.title || ""} ${slot.cost || ""}`.toLowerCase();

    let desiredIcon = "landmark";
    if (/(food|dining|dinner|lunch|breakfast|hawker|street\s*food|nyonya|tea|coffee|kopi|lounge|cocktails|feast|seafood|cuisine|culinary|snack|cendol)/i.test(haystack)) {
      desiredIcon = "utensils";
    } else if (/(hotel|resort|lodging|stay|check-in)/i.test(haystack)) {
      desiredIcon = "hotel";
    } else if (/(express|bus|grab|mrt|lrt|ktm|cruise|riverboat|ferry|boat|airport|sentral|departure|transfer|rail|trishaw)/i.test(haystack)) {
      desiredIcon = "train";
    } else if (/(souvenir|gift|handcraft|craft|batik|pearl|shopping|confectionery|snacks|retail|mall)/i.test(haystack)) {
      desiredIcon = "shopping-bag";
    }

    const matchIdx = breakdown.findIndex(item => item.icon === desiredIcon);
    if (matchIdx !== -1) return matchIdx;
    const landmarkIdx = breakdown.findIndex(item => item.icon === "landmark");
    return landmarkIdx !== -1 ? landmarkIdx : Math.min(1, breakdown.length - 1);
  }

  getAdjustedBudget(tripData, isReplannedDay2 = false) {
    const sourceTrip = window.VOYAGENT_DATA.trips[tripData.id] || tripData;
    const baseCap = this.parseRmNumber(sourceTrip.budget.total);
    const activeCap = this.customBudgetCaps[tripData.id] || baseCap;
    const baseAllocated = this.parseRmNumber(sourceTrip.budget.allocated);

    const replanData = isReplannedDay2
      ? (tripData.id === "kl"
          ? window.VOYAGENT_DATA.replannedKlDay2
          : (tripData.id === "penang"
              ? window.VOYAGENT_DATA.replannedPenangDay2
              : (tripData.id === "melaka" ? window.VOYAGENT_DATA.replannedMelakaDay2 : null)))
      : null;

    const delta = replanData && replanData.budgetDelta ? replanData.budgetDelta : null;

    // Account for costs of any stops removed by the traveler (mapped to accurate budget categories)
    const removedIds = this.removedSlots[tripData.id] || [];
    let removedSavings = 0;
    let activeRemovedCount = 0;
    const removedByCategoryIdx = {};
    if (removedIds.length > 0) {
      const removedSet = new Set(removedIds);
      const allSourceSlots = [];
      sourceTrip.days.forEach(d => {
        if (d.dayNumber === 2 && isReplannedDay2 && replanData) {
          allSourceSlots.push(...replanData.newSlots);
        } else {
          allSourceSlots.push(...d.slots);
        }
      });
      allSourceSlots.forEach(slot => {
        if (removedSet.has(slot.id)) {
          activeRemovedCount += 1;
          if (/RM\s*\d+/i.test(slot.cost || "")) {
            const m = String(slot.cost).match(/RM\s*([\d,]+)/i);
            if (m) {
              const amt = parseInt(m[1].replace(/,/g, ""), 10) || 0;
              removedSavings += amt;
              const catIdx = this.resolveBreakdownCategoryIndex(slot, sourceTrip.budget.breakdown);
              removedByCategoryIdx[catIdx] = (removedByCategoryIdx[catIdx] || 0) - amt;
            }
          }
        }
      });
    }

    const adjustedAllocated = Math.max(0, baseAllocated + (delta ? delta.netChange : 0) - removedSavings);
    const remaining = activeCap - adjustedAllocated;
    const rawPercentUsed = activeCap > 0 ? Math.round((adjustedAllocated / activeCap) * 100) : 0;
    const barWidthPercent = Math.min(100, Math.max(0, rawPercentUsed));

    const rawRows = sourceTrip.budget.breakdown.map((item, idx) => {
      const baseAmt = this.parseRmNumber(item.amount);
      const catDelta = delta && delta.categoryAdjustments && delta.categoryAdjustments[item.category]
        ? delta.categoryAdjustments[item.category]
        : 0;
      const removedAdj = removedByCategoryIdx[idx] || 0;
      const nextAmt = Math.max(0, baseAmt + catDelta + removedAdj);
      return { item, nextAmt, delta: catDelta + removedAdj };
    });

    // Largest-remainder rounding guarantees displayed category shares sum to exactly 100%
    const rowSum = rawRows.reduce((acc, r) => acc + r.nextAmt, 0);
    const exactShares = rawRows.map(r => (rowSum > 0 ? (r.nextAmt / rowSum) * 100 : 0));
    const floorShares = exactShares.map(s => Math.floor(s));
    let remainderPts = rowSum > 0 ? Math.max(0, 100 - floorShares.reduce((a, b) => a + b, 0)) : 0;
    const orderByFrac = exactShares
      .map((s, idx) => ({ idx, frac: s - floorShares[idx] }))
      .sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < remainderPts && i < orderByFrac.length; i++) {
      floorShares[orderByFrac[i].idx] += 1;
    }

    const adjustedBreakdown = rawRows.map((r, idx) => {
      const shareNum = floorShares[idx];
      return {
        ...r.item,
        amount: this.formatRm(r.nextAmt),
        shareNum,
        share: `${shareNum}%`,
        delta: r.delta
      };
    });

    return {
      tripId: tripData.id,
      capNum: activeCap,
      total: this.formatRm(activeCap),
      allocatedNum: adjustedAllocated,
      allocated: this.formatRm(adjustedAllocated),
      remaining,
      percentUsed: rawPercentUsed,
      barWidthPercent,
      overBudget: remaining < 0,
      replanDeltaLabel: delta ? delta.label : "",
      removedDeltaLabel: removedSavings > 0
        ? `-RM ${removedSavings.toLocaleString("en-MY")} saved from ${activeRemovedCount} removed ${activeRemovedCount === 1 ? 'stop' : 'stops'}`
        : "",
      breakdown: adjustedBreakdown
    };
  }

  stepTripBudgetCap(tripId, delta) {
    if (this.activeTools && this.activeTools.budget === false) return;
    const tripData = window.VOYAGENT_DATA.trips[tripId];
    if (!tripData) return;
    const inputEl = document.getElementById("budget-cap-input");
    const baseCap = this.customBudgetCaps[tripId] || this.parseRmNumber(tripData.budget.total);
    const parsed = inputEl ? parseInt(inputEl.value, 10) : baseCap;
    const currentVal = Number.isFinite(parsed) ? parsed : baseCap;
    const nextVal = Math.min(50000, Math.max(200, currentVal + delta));

    if (nextVal === currentVal && inputEl && String(nextVal) === inputEl.value) return;

    this.customBudgetCaps[tripId] = nextVal;
    this.saveSessionState();

    const adjusted = this.getAdjustedBudget(this.itinerary.currentTrip || tripData, this.itinerary && this.itinerary.isReplannedDay2);
    if (!this.updateBudgetPanelInPlace(adjusted)) {
      this.renderBudgetPanel(adjusted);
    }
    if (this.itinerary && typeof this.itinerary.updateTripSubtitleCap === "function") {
      this.itinerary.updateTripSubtitleCap();
    }
    this.syncSidebarTripCaps();
  }

  onBudgetCapInputChange(tripId, rawVal) {
    const tripData = window.VOYAGENT_DATA.trips[tripId];
    const savedCap = this.customBudgetCaps[tripId] || (tripData ? this.parseRmNumber(tripData.budget.total) : 2500);
    const applyBtn = document.querySelector(".btn-cap-apply");
    if (applyBtn) {
      applyBtn.classList.toggle("is-dirty", String(rawVal).trim() !== String(savedCap));
    }
  }

  updateTripBudgetCap(tripId, rawVal) {
    if (this.activeTools && this.activeTools.budget === false) return;
    const tripData = window.VOYAGENT_DATA.trips[tripId];
    const currentCap = this.customBudgetCaps[tripId] || (tripData ? this.parseRmNumber(tripData.budget.total) : 2500);
    const val = parseInt(rawVal, 10);
    const inputEl = document.getElementById("budget-cap-input");
    const applyBtn = document.querySelector(".btn-cap-apply");

    if (!Number.isFinite(val) || val < 200 || val > 50000) {
      if (inputEl) inputEl.value = String(currentCap);
      if (applyBtn) applyBtn.classList.remove("is-dirty");
      this.showToast("Budget cap must be between RM 200 and RM 50,000. Restored previous cap.", "info");
      return;
    }
    this.customBudgetCaps[tripId] = val;
    this.saveSessionState();
    if (tripData) {
      const adjusted = this.getAdjustedBudget(this.itinerary.currentTrip || tripData, this.itinerary && this.itinerary.isReplannedDay2);
      if (!this.updateBudgetPanelInPlace(adjusted)) {
        this.renderBudgetPanel(adjusted);
      }
      if (this.itinerary && typeof this.itinerary.updateTripSubtitleCap === "function") {
        this.itinerary.updateTripSubtitleCap();
      }
      this.syncSidebarTripCaps();
      this.showToast(`Trip budget cap updated to ${this.formatRm(val)}.`, "success");
    }
  }

  updateBudgetPanelInPlace(budget) {
    const heroCard = document.querySelector(`.budget-hero-stat[data-trip-id="${budget.tripId}"]`);
    if (!heroCard) return false;

    const inputEl = document.getElementById("budget-cap-input");
    const totalEl = document.getElementById("budget-total-amount");
    const fillEl = document.getElementById("budget-progress-fill");
    const allocatedEl = document.getElementById("budget-allocated-val");
    const remainingEl = document.getElementById("budget-remaining-val");
    const btnDec = document.getElementById("btn-cap-dec");
    const btnInc = document.getElementById("btn-cap-inc");
    const applyBtn = document.querySelector(".btn-cap-apply");

    const remainingText = budget.overBudget
      ? `Over cap by ${this.formatRm(Math.abs(budget.remaining))}`
      : `${this.formatRm(budget.remaining)} remaining`;

    if (inputEl) inputEl.value = String(budget.capNum);
    if (applyBtn) applyBtn.classList.remove("is-dirty");
    if (btnDec) btnDec.disabled = budget.capNum <= 200;
    if (btnInc) btnInc.disabled = budget.capNum >= 50000;
    if (totalEl) {
      totalEl.textContent = budget.total;
      totalEl.classList.remove("is-updated");
      void totalEl.offsetWidth;
      totalEl.classList.add("is-updated");
    }
    if (fillEl) {
      fillEl.style.width = `${budget.barWidthPercent}%`;
      fillEl.classList.toggle("over-cap", budget.overBudget);
    }
    if (allocatedEl) allocatedEl.textContent = budget.allocated;
    if (remainingEl) remainingEl.textContent = `${remainingText} (${budget.percentUsed}%)`;

    return true;
  }

  renderBudgetPanel(budget) {
    const container = document.getElementById("budget-panel-root");
    if (!container || !budget) return;

    const budgetPaused = this.activeTools && this.activeTools.budget === false;
    let displayBudget = budget;
    let hasPendingRecalc = false;
    if (budgetPaused) {
      if (!this._frozenBudgetSnapshots[budget.tripId]) {
        this._frozenBudgetSnapshots[budget.tripId] = budget;
      }
      displayBudget = this._frozenBudgetSnapshots[budget.tripId];
      hasPendingRecalc = displayBudget.allocatedNum !== budget.allocatedNum || displayBudget.removedDeltaLabel !== budget.removedDeltaLabel;
    }

    const remainingText = displayBudget.overBudget
      ? `Over cap by ${this.formatRm(Math.abs(displayBudget.remaining))}`
      : `${this.formatRm(displayBudget.remaining)} remaining`;
    const pausedBannerCopy = hasPendingRecalc
      ? "Budget Engine paused · Itinerary changed — resume to recalculate"
      : "Budget Engine paused · Cap edits & cost recalculation frozen";

    container.innerHTML = `
      <div class="budget-panel-content ${budgetPaused ? 'is-tool-paused' : ''}">
        ${budgetPaused ? `
          <div class="panel-paused-banner" role="status">
            <span>${window.VoyAgentIcons.get('info', { size: 14 })} ${pausedBannerCopy}</span>
            <button type="button" class="btn-panel-resume" onclick="voyAgentApp.resumeAgentTool('budget')">Resume</button>
          </div>
        ` : ''}
        <div class="budget-hero-stat" data-trip-id="${displayBudget.tripId}">
          <div class="budget-cap-header">
            <span class="budget-total-label">Trip Budget Cap</span>
            <form class="budget-cap-editor" novalidate onsubmit="event.preventDefault(); if(voyAgentApp.activeTools.budget===false){return;} voyAgentApp.updateTripBudgetCap('${displayBudget.tripId}', document.getElementById('budget-cap-input').value)">
              <label for="budget-cap-input" class="budget-cap-prefix">RM</label>
              <div class="budget-cap-stepper">
                <button
                  type="button"
                  id="btn-cap-dec"
                  class="btn-cap-step"
                  ${budgetPaused || displayBudget.capNum <= 200 ? 'disabled' : ''}
                  onclick="voyAgentApp.stepTripBudgetCap('${displayBudget.tripId}', -100)"
                  aria-label="Decrease budget cap by RM 100"
                  title="Decrease by RM 100"
                >${window.VoyAgentIcons.get('minus', { size: 12, strokeWidth: 2.5 })}</button>
                <input
                  id="budget-cap-input"
                  type="number"
                  inputmode="numeric"
                  class="budget-cap-input"
                  min="200"
                  max="50000"
                  step="100"
                  value="${displayBudget.capNum}"
                  ${budgetPaused ? 'disabled' : ''}
                  oninput="voyAgentApp.onBudgetCapInputChange('${displayBudget.tripId}', this.value)"
                  aria-label="Trip budget cap in MYR"
                >
                <button
                  type="button"
                  id="btn-cap-inc"
                  class="btn-cap-step"
                  ${budgetPaused || displayBudget.capNum >= 50000 ? 'disabled' : ''}
                  onclick="voyAgentApp.stepTripBudgetCap('${displayBudget.tripId}', 100)"
                  aria-label="Increase budget cap by RM 100"
                  title="Increase by RM 100"
                >${window.VoyAgentIcons.get('plus', { size: 12, strokeWidth: 2.5 })}</button>
              </div>
              <button type="submit" class="btn-cap-apply" ${budgetPaused ? 'disabled' : ''}>Apply</button>
            </form>
          </div>
          <span class="budget-total-amount" id="budget-total-amount">${displayBudget.total}</span>
          <div class="budget-progress-track">
            <div class="budget-progress-fill ${displayBudget.overBudget ? 'over-cap' : ''}" id="budget-progress-fill" style="width: ${displayBudget.barWidthPercent}%;"></div>
          </div>
          <div class="budget-meta-row">
            <span>Planned Cost: <strong id="budget-allocated-val">${displayBudget.allocated}</strong></span>
            <span id="budget-remaining-val">${remainingText} (${displayBudget.percentUsed}%)</span>
          </div>
          ${displayBudget.replanDeltaLabel ? `
            <div class="budget-delta-pill">
              ${window.VoyAgentIcons.get('cloud-rain', { size: 13 })}
              <span>${displayBudget.replanDeltaLabel}</span>
            </div>
          ` : ''}
          ${displayBudget.removedDeltaLabel ? `
            <div class="budget-delta-pill">
              ${window.VoyAgentIcons.get('check', { size: 13 })}
              <span>${displayBudget.removedDeltaLabel}</span>
            </div>
          ` : ''}
        </div>

        <div class="budget-category-list">
          <div class="budget-breakdown-header">
            <div style="font-size: 0.85rem; font-weight: 700; color: var(--text-primary);">
              Planned Cost Breakdown (% of ${displayBudget.allocated})
            </div>
            <div class="budget-breakdown-note">Includes base lodging &amp; intercity transit; removing stops updates activity &amp; dining costs.</div>
          </div>
          ${displayBudget.breakdown.map(item => `
            <div class="budget-category-row">
              <div class="cat-info">
                <div class="cat-icon-box">
                  ${window.VoyAgentIcons.get(item.icon || 'tag', { size: 16 })}
                </div>
                <div class="cat-text-wrap">
                  <div class="cat-label">${item.category}</div>
                  <div class="cat-sub">${item.share} of planned spend${item.delta ? ` (${this.formatSignedRm(item.delta)})` : ''}</div>
                  <div class="cat-bar-track"><div class="cat-bar-fill" style="width: ${item.shareNum}%;"></div></div>
                </div>
              </div>
              <div class="cat-amount">${item.amount}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  renderWeatherPanel(forecast, destination, tripKey, isReplannedDay2 = false) {
    const container = document.getElementById("weather-panel-root");
    if (!container || !forecast) return;

    const today = forecast[0] || {};
    const canReplanTrip = tripKey === "kl" || tripKey === "penang" || tripKey === "melaka";
    const weatherPaused = this.activeTools && this.activeTools.weather === false;
    const replanningPaused = this.activeTools && this.activeTools.replanning === false;

    container.innerHTML = `
      <div class="weather-panel-content ${weatherPaused ? 'is-tool-paused' : ''}">
        ${weatherPaused ? `
          <div class="panel-paused-banner" role="status">
            <span>${window.VoyAgentIcons.get('info', { size: 14 })} Weather Guard paused · Proactive rain alerts suspended</span>
            <button type="button" class="btn-panel-resume" onclick="voyAgentApp.resumeAgentTool('weather')">Resume</button>
          </div>
        ` : ''}
        <div class="weather-current-card">
          <div>
            <div class="weather-temp">${today.temp ? today.temp.split('/')[0] : '30°C'}</div>
            <div class="weather-city" style="display: flex; align-items: center; gap: 5px;">
              ${window.VoyAgentIcons.get('map-pin', { size: 14 })}
              <span>${destination}</span>
            </div>
            <div style="font-size: 0.85rem; opacity: 0.95; margin-top: 4px;">${today.condition || 'Clear'}</div>
          </div>
          <div class="weather-hero-icon" aria-hidden="true">
            ${window.VoyAgentIcons.get(today.icon || 'sun', { size: 48, strokeWidth: 1.75 })}
          </div>
        </div>

        <div style="font-size: 0.85rem; font-weight: 700; color: var(--text-primary); margin-top: var(--space-1);">
          Multi-Day Forecast & Safety Radar
        </div>

        <div class="weather-forecast-grid ${forecast.length === 3 ? 'forecast-three-day' : ''}">
          ${forecast.map((item, idx) => {
            const isProtectedDay = Boolean(item.alert && idx === 1 && isReplannedDay2 && canReplanTrip);
            return `
            <div class="forecast-card ${isProtectedDay ? 'protected-card' : (item.alert ? 'alert-card' : '')}">
              <div class="forecast-day">
                <span>${item.day}</span>
                <span class="forecast-rain-pill">
                  <span>${item.rain}</span>
                  ${window.VoyAgentIcons.get('cloud-rain', { size: 12 })}
                </span>
              </div>
              <div class="forecast-condition">
                ${window.VoyAgentIcons.get(item.icon || 'sun', { size: 16 })}
                <span>${item.temp} · ${item.condition}</span>
              </div>
              ${isProtectedDay ? `
                <div class="forecast-alert-row">
                  <div class="forecast-protected-text">
                    ${window.VoyAgentIcons.get('shield-check', { size: 13 })}
                    <span>Rain Backup Active · Indoor alternatives scheduled</span>
                  </div>
                  <div class="forecast-action-pair">
                    <button type="button" class="btn-weather-adapt" onclick="voyAgentApp.jumpAndAdaptWeatherDay(${idx + 1})">
                      <span>View Indoor Plan</span>
                    </button>
                    <button type="button" class="btn-weather-revert" onclick="voyAgentApp.itinerary.revertDay2()">
                      <span>Revert</span>
                    </button>
                  </div>
                </div>
              ` : (item.alert && !weatherPaused ? `
                <div class="forecast-alert-row">
                  <div class="forecast-alert-text">
                    ${window.VoyAgentIcons.get('shield-alert', { size: 13 })}
                    <span>${item.alertText}${replanningPaused ? ' · Dynamic Replanning paused in Agent Tools.' : ''}</span>
                  </div>
                  ${canReplanTrip ? `
                    <button type="button" class="btn-weather-adapt" onclick="voyAgentApp.jumpAndAdaptWeatherDay(${idx + 1})">
                      <span>${replanningPaused ? `Enable & Switch Day ${idx + 1} to Indoor` : `Switch Day ${idx + 1} to Indoor Backup`}</span>
                    </button>
                  ` : ''}
                </div>
              ` : '')}
            </div>
          `;
          }).join('')}
        </div>
      </div>
    `;
  }

  jumpAndAdaptWeatherDay(dayNumber) {
    if (!this.itinerary || !this.itinerary.currentTrip) return;
    this.itinerary.switchDay(dayNumber);
    if (window.innerWidth <= 1024) {
      this.closeCompactDrawers();
    }
    if (dayNumber === 2 && !this.itinerary.isReplannedDay2) {
      this.itinerary.triggerRainReplanning();
    } else {
      const banner = document.getElementById("replanning-banner");
      if (banner) banner.scrollIntoView({ behavior: "smooth", block: "start" });
      this.showToast("Day 2 indoor rain backup is already active.", "info");
    }
  }

  renderEmptyWorkspaceStates() {
    if (this.map && typeof this.map.clearRoute === "function") {
      this.map.clearRoute();
    }
    const budgetRoot = document.getElementById("budget-panel-root");
    if (budgetRoot) {
      budgetRoot.innerHTML = `
        <div class="workspace-empty-state">
          <h3>No Active Trip Budget</h3>
          <p>Select a saved journey on the left or enter a Malaysia destination to calculate your budget guard breakdown.</p>
          <button type="button" class="btn-empty-action" onclick="voyAgentApp.loadTrip('kl')">Load Kuala Lumpur Sample</button>
        </div>
      `;
    }
    const weatherRoot = document.getElementById("weather-panel-root");
    if (weatherRoot) {
      weatherRoot.innerHTML = `
        <div class="workspace-empty-state">
          <h3>Weather Radar Standing By</h3>
          <p>Choose a destination to inspect multi-day rain alerts and sheltered backup triggers.</p>
          <button type="button" class="btn-empty-action" onclick="voyAgentApp.loadTrip('penang')">Preview Penang Coastal Radar</button>
        </div>
      `;
    }
  }

  startNewTrip(options = {}) {
    // 1. Clear itinerary root & dynamic chat rows
    const itineraryRoot = document.getElementById("active-itinerary-root");
    if (itineraryRoot) itineraryRoot.innerHTML = "";

    const feed = document.getElementById("messages-feed");
    if (feed) {
      feed.querySelectorAll(".message-row").forEach(row => row.remove());
      feed.scrollTop = 0;
    }

    const tipBanner = document.getElementById("initial-companion-banner");
    if (tipBanner) tipBanner.style.display = "none";

    // 2. Show Welcome Hero cleanly at scrollTop 0
    const hero = document.getElementById("welcome-hero-state");
    if (hero) hero.style.display = "flex";

    // 3. Reset active trip key, Export state, and right workspace views
    this.currentTripKey = null;
    if (this.itinerary) {
      this.itinerary.currentTrip = null;
      this.itinerary.isReplannedDay2 = false;
    }

    const titleChip = document.getElementById("header-trip-title");
    if (titleChip) titleChip.textContent = "New Trip Session";

    const mobilePill = document.getElementById("mobile-trip-pill");
    if (mobilePill) mobilePill.textContent = "New Trip";

    const btnExport = document.getElementById("btn-export-trip");
    if (btnExport) btnExport.disabled = true;
    const btnSidebarExport = document.getElementById("btn-sidebar-export");
    if (btnSidebarExport) btnSidebarExport.disabled = true;

    this.renderEmptyWorkspaceStates();
    this.setAgentStatus("Ready for Destination", false);

    document.querySelectorAll(".trip-item").forEach(i => {
      i.classList.remove("active");
      i.setAttribute("aria-current", "false");
    });

    if (window.innerWidth <= 1024) {
      this.closeCompactDrawers();
    }

    this.saveSessionState();
    if (!options.silent) {
      this.showToast("Started a fresh travel planning session.");
    }
  }

  exportCurrentTrip() {
    if (!this.currentTripKey || !this.itinerary || !this.itinerary.currentTrip) {
      this.showToast("Choose or generate a trip first before exporting.", "info");
      return;
    }
    const trip = this.itinerary.currentTrip;
    const budget = this.getAdjustedBudget(trip, this.itinerary.isReplannedDay2);

    let md = `# VoyAgent Travel Blueprint: ${trip.title}\n\n`;
    md += `- **Destination**: ${trip.destination}\n`;
    md += `- **Duration**: ${trip.duration}\n`;
    md += `- **Traveler Persona**: ${this.activePersona}\n`;
    md += `- **Budget Cap**: ${budget.total} (Planned: ${budget.allocated})\n\n`;

    trip.days.forEach(d => {
      md += `## ${d.dateTitle}\n\n`;
      d.slots.forEach(s => {
        md += `### ${s.time} - ${s.title} (${s.category})${s.replanned ? ' [Replanned for Rain]' : ''}\n`;
        md += `${s.desc}\n`;
        md += `- **Cost**: ${s.cost} | **Rating**: ${s.rating}\n\n`;
      });
    });

    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `VoyAgent_${this.currentTripKey}_itinerary.md`;
    a.click();
    URL.revokeObjectURL(url);

    this.showToast(`Exported ${trip.destination} itinerary as Markdown!`, "success");
  }

  // =========================================================================
  // POI Ratings, Verified Traveler Reviews & Social Sentiment Modal Engine
  // =========================================================================

  openReviewModal(slotId) {
    const root = document.getElementById("review-modal-root");
    if (!root) return;

    this.lastModalTrigger = document.activeElement;
    this.currentModalSlotId = slotId;
    this.selectedFeedbackRating = 5;

    const baseData = (window.VOYAGENT_DATA.reviews && window.VOYAGENT_DATA.reviews[slotId]) || this.generateFallbackReview(slotId);
    const savedForSlot = this.userReviews[slotId] || [];
    const mergedReviews = [...savedForSlot, ...baseData.reviews];
    const reviewData = { ...baseData, reviews: mergedReviews };

    const filterDefs = [
      { id: 'all', label: 'All' },
      { id: 'solo', label: 'Solo / Couple' },
      { id: 'foodie', label: 'Foodies' },
      { id: 'family', label: 'Family' },
      { id: 'business', label: 'Business' },
      { id: 'guide', label: 'Local Guides' }
    ];
    const buildFilterChipsHtml = (reviewsList) => {
      const countFor = (type) => reviewsList.filter(r => this.matchesReviewPersona(r.persona, type)).length;
      const populated = filterDefs.filter(f => f.id !== 'all' && countFor(f.id) > 0);
      if (reviewsList.length < 2 || populated.length < 2) return "";
      const visibleFilters = [filterDefs[0], ...populated];
      return `
        <div class="review-filter-row" id="review-filter-row" role="group" aria-label="Filter reviews by traveler type">
          ${visibleFilters.map(f => {
            const cnt = countFor(f.id);
            return `<button type="button" class="review-filter-chip ${f.id === 'all' ? 'active' : ''}" data-filter="${f.id}" aria-pressed="${f.id === 'all'}" onclick="voyAgentApp.filterReviews('${f.id}', this)">${f.label} (${cnt})</button>`;
          }).join('')}
        </div>
      `;
    };
    this._buildReviewFilterChipsHtml = buildFilterChipsHtml;

    root.innerHTML = `
      <div class="review-modal-backdrop" id="review-modal-overlay" onclick="voyAgentApp.handleBackdropClick(event)">
        <div class="review-modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-poi-title">
          
          <!-- Modal Header -->
          <div class="review-modal-header">
            <div class="modal-header-left">
              <h2 class="modal-poi-title" id="modal-poi-title">
                ${window.VoyAgentIcons.get('map-pin', { size: 18, className: 'icon-primary' })}
                <span>${reviewData.poiName}</span>
              </h2>
              <div class="modal-poi-category">
                <span>${reviewData.category}</span>
                <span>·</span>
                <span class="modal-verified-accent">Verified Traveler Insights</span>
              </div>
            </div>
            <button type="button" class="modal-close-btn" id="review-modal-close-btn" onclick="voyAgentApp.closeReviewModal()" title="Close (Esc)" aria-label="Close modal">
              ${window.VoyAgentIcons.get('x', { size: 16 })}
            </button>
          </div>

          <!-- Modal Body (Scrollable) -->
          <div class="review-modal-body">
            
            <!-- 1. Overall Score Hero & Star Distribution -->
            <div class="review-score-hero">
              <div class="score-hero-left">
                <div class="score-big-num">${reviewData.overallScore.toFixed(1)}</div>
                <div class="score-stars-row" role="img" aria-label="Rated ${reviewData.overallScore.toFixed(1)} out of 5 stars">
                  ${this.renderStarRow(reviewData.overallScore)}
                </div>
                <div class="score-total-count">${reviewData.totalReviews} global reviews</div>
                <div class="score-recommend-badge">
                  ${window.VoyAgentIcons.get('shield-check', { size: 12 })}
                  <span>${reviewData.recommendRate} recommend</span>
                </div>
              </div>

              <div class="score-hero-right">
                ${reviewData.breakdown.map(b => `
                  <div class="star-dist-row">
                    <span class="star-dist-label">${b.stars}★</span>
                    <div class="star-dist-track">
                      <div class="star-dist-fill" style="width: ${b.pct}%;"></div>
                    </div>
                    <span class="star-dist-pct">${b.pct}%</span>
                  </div>
                `).join('')}
              </div>
            </div>

            <!-- 2. Social Media Sentiment Analysis -->
            ${reviewData.socialSentiment ? `
              <div class="social-sentiment-card">
                <div class="social-header-row">
                  <div class="social-platform-pill">
                    ${window.VoyAgentIcons.get('sparkles', { size: 12 })}
                    <span>${reviewData.socialSentiment.platform} Trend Discovery</span>
                  </div>
                  <div class="social-sentiment-score">
                    ${window.VoyAgentIcons.get('thumbs-up', { size: 12 })}
                    <span>${reviewData.socialSentiment.sentimentScore}</span>
                  </div>
                </div>
                <div class="social-trend-tag">
                  # ${reviewData.socialSentiment.trendTag}
                </div>
                <div class="social-summary-text">
                  ${reviewData.socialSentiment.summary}
                </div>
              </div>
            ` : ''}

            <!-- 3. Sub-Category Score Matrix -->
            <div class="sub-ratings-grid">
              <div class="sub-rating-item">
                <div class="sub-rating-name">Atmosphere</div>
                <div class="sub-rating-val">${reviewData.subRatings.atmosphere}★</div>
              </div>
              <div class="sub-rating-item">
                <div class="sub-rating-name">Photo Spots</div>
                <div class="sub-rating-val">${reviewData.subRatings.photoSpots}★</div>
              </div>
              <div class="sub-rating-item">
                <div class="sub-rating-name">Crowd Control</div>
                <div class="sub-rating-val">${reviewData.subRatings.crowdControl}★</div>
              </div>
              <div class="sub-rating-item">
                <div class="sub-rating-name">Value for Trip</div>
                <div class="sub-rating-val">${reviewData.subRatings.value}★</div>
              </div>
            </div>

            <!-- 4. Review Persona Filter Chips (Only shown when >= 2 categories exist) -->
            <div>
              <div style="font-size: 0.84rem; font-weight: 700; color: var(--text-primary); margin-bottom: var(--space-2); display: flex; align-items: center; justify-content: space-between;">
                <span id="review-count-heading">${reviewData.reviews.length === 1 ? 'Featured Traveler Highlight' : `Traveler Reviews (${reviewData.reviews.length})`}</span>
                <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 500;">Your notes save locally</span>
              </div>
              <div id="review-filter-host">${buildFilterChipsHtml(mergedReviews)}</div>
            </div>

            <!-- 5. Reviews List -->
            <div class="review-cards-list" id="review-cards-container">
              ${this.renderReviewCards(reviewData.reviews)}
            </div>

            <!-- 6. Share Feedback Quick Form (Progressive Disclosure) -->
            <details class="feedback-disclosure">
              <summary class="feedback-disclosure-summary">
                <span>Visited this place? Write a quick tip</span>
                <span class="feedback-disclosure-hint">Expand</span>
              </summary>
              <div class="quick-feedback-box">
                <div class="quick-feedback-header">
                  <span>Your rating</span>
                  <div class="feedback-stars-selector" id="feedback-star-picker" role="radiogroup" aria-label="Rating out of 5 stars">
                    ${[1, 2, 3, 4, 5].map(star => `
                      <button type="button" class="star-choice active" role="radio" aria-checked="${star === 5}" tabindex="${star === 5 ? 0 : -1}" aria-label="${star} star${star > 1 ? 's' : ''}" data-star="${star}" onclick="voyAgentApp.setFeedbackRating(${star})">★</button>
                    `).join('')}
                  </div>
                </div>
                <textarea 
                  class="feedback-textarea" 
                  id="feedback-input-text"
                  aria-label="Write a traveler tip for this stop"
                  aria-describedby="feedback-inline-error"
                  oninput="this.classList.remove('has-error'); const err=document.getElementById('feedback-inline-error'); if(err){err.textContent=''; err.hidden=true;}"
                  placeholder="Write a quick tip on crowds, best photo angles, or rain shelter advice..."></textarea>
                <div class="feedback-inline-error" id="feedback-inline-error" role="alert" aria-live="polite" hidden></div>
                <button type="button" class="btn-submit-feedback" onclick="voyAgentApp.submitQuickFeedback('${slotId}')">
                  Submit Feedback
                </button>
              </div>
            </details>

          </div>
        </div>
      </div>
    `;

    // Move keyboard focus immediately into modal & trigger entrance transition
    const closeBtnNow = document.getElementById("review-modal-close-btn");
    if (closeBtnNow) closeBtnNow.focus();
    requestAnimationFrame(() => {
      const overlay = document.getElementById("review-modal-overlay");
      if (overlay) overlay.classList.add("open");
      const closeBtn = document.getElementById("review-modal-close-btn");
      if (closeBtn && document.activeElement !== closeBtn) closeBtn.focus();
    });
  }

  matchesReviewPersona(personaStr, type) {
    const p = String(personaStr || "").toLowerCase();
    if (type === "all") return true;
    if (type === "solo") return p.includes("solo") || p.includes("couple");
    if (type === "foodie") return p.includes("foodie");
    if (type === "family") return p.includes("family");
    if (type === "business") return p.includes("business");
    if (type === "guide") return p.includes("guide");
    return false;
  }

  trapModalFocus(e, modalEl) {
    const rawFocusables = modalEl.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])');
    const focusables = Array.from(rawFocusables).filter(el => {
      const closedDetails = el.closest("details:not([open])");
      if (closedDetails && el !== closedDetails.querySelector(":scope > summary")) return false;
      return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    });
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  handleBackdropClick(e) {
    if (e.target && e.target.id === "review-modal-overlay") {
      this.closeReviewModal();
    }
  }

  closeReviewModal() {
    const overlay = document.getElementById("review-modal-overlay");
    if (!overlay) return;

    overlay.classList.remove("open");
    const triggerToRestore = this.lastModalTrigger;
    setTimeout(() => {
      const root = document.getElementById("review-modal-root");
      if (root) root.innerHTML = "";
      this.currentModalSlotId = null;
      if (triggerToRestore && typeof triggerToRestore.focus === "function" && document.body.contains(triggerToRestore)) {
        triggerToRestore.focus();
      }
      this.lastModalTrigger = null;
    }, 200);
  }

  renderStarRow(rating) {
    const val = Number(rating) || 0;
    let fullStars = Math.floor(val);
    const frac = val - fullStars;
    let hasHalf = false;
    if (frac >= 0.8) {
      fullStars = Math.min(5, fullStars + 1);
    } else if (frac >= 0.3) {
      hasHalf = true;
    }

    let starsHtml = "";
    for (let i = 0; i < 5; i++) {
      if (i < fullStars) {
        starsHtml += `<svg class="rating-star-gold" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor"></polygon></svg>`;
      } else if (i === fullStars && hasHalf) {
        const gradId = `half-star-grad-${++this._starGradSeq}`;
        starsHtml += `<svg class="rating-star-gold" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${gradId}"><stop offset="50%" stop-color="currentColor"/><stop offset="50%" stop-color="var(--star-empty)"/></linearGradient></defs><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="url(#${gradId})"></polygon></svg>`;
      } else {
        starsHtml += `<svg style="color: var(--star-empty);" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor"></polygon></svg>`;
      }
    }
    return starsHtml;
  }

  renderReviewCards(reviews) {
    return reviews.map(rev => {
      const isVoted = this.helpfulVotes.has(rev.id);
      return `
        <div class="single-review-card" data-persona="${rev.persona.toLowerCase()}">
          <div class="review-author-row">
            <div class="author-info-left">
              <div class="author-avatar-badge">${rev.avatarText || 'TR'}</div>
              <div>
                <div class="author-name">${rev.author}</div>
                <div class="author-persona-tag">${rev.persona}</div>
              </div>
            </div>
            <div class="review-meta-right">
              <div class="review-stars" role="img" aria-label="Rated ${rev.rating} out of 5 stars">
                ${this.renderStarRow(rev.rating)}
              </div>
              <div class="review-date-text">${rev.date}</div>
            </div>
          </div>

          ${rev.tag ? `
            <div class="review-tip-tag">
              ${window.VoyAgentIcons.get('sparkles', { size: 10 })}
              <span>${rev.tag}</span>
            </div>
          ` : ''}

          <div class="review-comment-text">
            ${rev.text}
          </div>

          <div class="review-card-footer">
            <button 
              type="button"
              class="btn-helpful-upvote ${isVoted ? 'voted' : ''}" 
              onclick="voyAgentApp.toggleReviewHelpful('${rev.id}', this, ${rev.helpful})"
            >
              ${window.VoyAgentIcons.get('thumbs-up', { size: 11 })}
              <span>Helpful (${isVoted ? rev.helpful + 1 : rev.helpful})</span>
            </button>
            <span style="font-size: 0.7rem; color: var(--text-muted);">${String(rev.id || '').startsWith('user-') ? 'Local Browser Note' : 'Verified Visit'}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  filterReviews(type, buttonEl) {
    document.querySelectorAll(".review-filter-chip").forEach(b => {
      b.classList.remove("active");
      b.setAttribute("aria-pressed", "false");
    });
    const activeBtn = buttonEl || document.querySelector(`.review-filter-chip[data-filter="${type}"]`);
    if (activeBtn) {
      activeBtn.classList.add("active");
      activeBtn.setAttribute("aria-pressed", "true");
    }

    const container = document.getElementById("review-cards-container");
    if (!container) return;

    const existingEmpty = container.querySelector(".review-empty-state");
    if (existingEmpty) existingEmpty.remove();

    let visibleCount = 0;
    const cards = container.querySelectorAll(".single-review-card");
    cards.forEach(card => {
      const matches = this.matchesReviewPersona(card.dataset.persona, type);
      card.style.display = matches ? "flex" : "none";
      if (matches) {
        visibleCount++;
        card.classList.remove("is-filter-enter");
        void card.offsetWidth;
        card.classList.add("is-filter-enter");
      }
    });

    if (visibleCount === 0) {
      const emptyEl = document.createElement("div");
      emptyEl.className = "review-empty-state";
      emptyEl.innerHTML = `
        <h3>No reviews for this traveler category yet</h3>
        <p>Try viewing all reviews or add your own tip below.</p>
        <button type="button" class="btn-empty-action" onclick="voyAgentApp.filterReviews('all')">Show all reviews</button>
      `;
      container.appendChild(emptyEl);
    }
  }

  setFeedbackRating(rating, moveFocus = false) {
    this.selectedFeedbackRating = rating;
    const picker = document.getElementById("feedback-star-picker");
    if (!picker) return;

    picker.querySelectorAll(".star-choice").forEach(s => {
      const val = parseInt(s.dataset.star, 10);
      const isSelected = val === rating;
      s.classList.toggle("active", val <= rating);
      s.setAttribute("aria-checked", String(isSelected));
      s.setAttribute("tabindex", isSelected ? "0" : "-1");
      if (moveFocus && isSelected) s.focus();
    });
  }

  toggleReviewHelpful(reviewId, btnEl, baseHelpful) {
    if (this.helpfulVotes.has(reviewId)) {
      this.helpfulVotes.delete(reviewId);
      btnEl.classList.remove("voted");
      btnEl.querySelector("span").textContent = `Helpful (${baseHelpful})`;
    } else {
      this.helpfulVotes.add(reviewId);
      btnEl.classList.add("voted");
      btnEl.querySelector("span").textContent = `Helpful (${baseHelpful + 1})`;
      this.showToast("Marked review as helpful!");
    }
    this.saveSessionState();
  }

  submitQuickFeedback(slotId) {
    const input = document.getElementById("feedback-input-text");
    if (!input) return;

    const text = input.value.trim();
    const errorEl = document.getElementById("feedback-inline-error");
    if (!text) {
      input.classList.add("has-error");
      if (errorEl) {
        errorEl.textContent = "Please write a short tip before submitting.";
        errorEl.hidden = false;
      }
      input.focus();
      return;
    }
    input.classList.remove("has-error");
    if (errorEl) {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }

    const newReview = {
      id: `user-${slotId}-${Date.now()}`,
      author: "You (VoyAgent Explorer)",
      persona: this.activePersona || "Solo / Couple",
      avatarText: "YOU",
      rating: this.selectedFeedbackRating,
      date: "Just now",
      tag: "Saved Locally",
      text: this.escapeHtml(text),
      helpful: 1
    };

    if (!this.userReviews[slotId]) this.userReviews[slotId] = [];
    this.userReviews[slotId].unshift(newReview);
    this.saveSessionState();

    // Re-open or refresh review list cleanly with wired Helpful button & counts
    const baseData = (window.VOYAGENT_DATA.reviews && window.VOYAGENT_DATA.reviews[slotId]) || this.generateFallbackReview(slotId);
    const mergedReviews = [...this.userReviews[slotId], ...baseData.reviews];

    const container = document.getElementById("review-cards-container");
    if (container) {
      container.innerHTML = this.renderReviewCards(mergedReviews);
    }
    const heading = document.getElementById("review-count-heading");
    if (heading) heading.textContent = mergedReviews.length === 1 ? "Featured Traveler Highlight" : `Traveler Reviews (${mergedReviews.length})`;

    // Rebuild dynamic filter row (appears automatically once >= 2 distinct categories exist)
    const filterHost = document.getElementById("review-filter-host");
    if (filterHost && typeof this._buildReviewFilterChipsHtml === "function") {
      filterHost.innerHTML = this._buildReviewFilterChipsHtml(mergedReviews);
    }

    input.value = "";
    this.setFeedbackRating(5);
    this.showToast("Your review has been saved locally in this browser.", "success");
  }

  generateFallbackReview(slotId) {
    return {
      poiName: "Featured Attraction",
      category: "Cultural Experience",
      overallScore: 4.8,
      totalReviews: "5,200",
      recommendRate: "96%",
      subRatings: { atmosphere: 4.8, photoSpots: 4.9, crowdControl: 4.3, value: 4.7 },
      socialSentiment: {
        platform: "Xiaohongshu & TikTok",
        trendTag: "Popular Local Highlight",
        sentimentScore: "96% Positive Sentiment",
        summary: "Travelers commend the atmosphere and scenic photo viewpoints. Visiting outside peak hours is recommended."
      },
      breakdown: [
        { stars: 5, pct: 80 },
        { stars: 4, pct: 15 },
        { stars: 3, pct: 4 },
        { stars: 2, pct: 1 },
        { stars: 1, pct: 0 }
      ],
      reviews: [
        {
          id: "fallback-1",
          author: "Traveler Community",
          persona: "Explorer",
          avatarText: "TC",
          rating: 5,
          date: "Recently visited",
          tag: "Top Highlight",
          text: "An essential stop on this route. The layout, historic character, and local surroundings make it thoroughly memorable.",
          helpful: 12
        }
      ]
    };
  }

  escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  openInfoModal(mode = "help") {
    const root = document.getElementById("review-modal-root");
    if (!root) return;
    this.lastModalTrigger = document.activeElement;

    const isAbout = mode === "about";
    const title = isAbout ? "About VoyAgent" : "Quick Guide & Keyboard Shortcuts";
    const bodyHtml = isAbout ? `
      <div class="info-modal-section">
        <h3>Personal AI Travel Companion for Malaysia</h3>
        <p>VoyAgent brings day-by-day itineraries, road-snapped route navigation, budget tracking, and rain-adaptive replanning into one cohesive frontend workspace.</p>
        <p style="margin-top: 8px; color: var(--text-secondary); font-size: 0.84rem;">Frontend Prototype · Monash University FIT3161 Capstone (Group PCS-19) · All preferences and reviews are saved locally in your browser.</p>
      </div>
    ` : `
      <div class="info-modal-section">
        <h3>How VoyAgent Works</h3>
        <ul class="info-guide-list">
          <li><strong>Explore & Locate:</strong> Click any stop's <em>Locate</em> button or transit connector to inspect road-snapped directions on the map.</li>
          <li><strong>Adapt for Rain:</strong> Open Day 2 in Kuala Lumpur, Penang, or Melaka (or click an alert in Weather Radar) to swap outdoor stops for sheltered venues and see Budget Guard recalculate live.</li>
          <li><strong>Customize Locally:</strong> Edit your trip budget cap in Budget Guard, switch Traveler Persona highlights, or remove individual stops.</li>
        </ul>
      </div>
      <div class="info-modal-section">
        <h3>Keyboard Shortcuts</h3>
        <div class="shortcuts-grid">
          <div class="shortcut-row"><kbd>/</kbd><span>Focus AI prompt bar</span></div>
          <div class="shortcut-row"><kbd>?</kbd><span>Open Quick Guide</span></div>
          <div class="shortcut-row"><kbd>Alt + 1–4</kbd><span>Switch itinerary day</span></div>
          <div class="shortcut-row"><kbd>Alt + M / B / W</kbd><span>Map / Budget / Weather</span></div>
          <div class="shortcut-row"><kbd>Ctrl / ⌘ + Z</kbd><span>Undo removed stop</span></div>
          <div class="shortcut-row"><kbd>Esc</kbd><span>Close modal or drawer</span></div>
        </div>
      </div>
    `;

    root.innerHTML = `
      <div class="review-modal-backdrop" id="info-modal-overlay" onclick="if(event.target.id==='info-modal-overlay') voyAgentApp.closeInfoModal()">
        <div class="review-modal-card info-modal-card" role="dialog" aria-modal="true" aria-labelledby="info-modal-title">
          <div class="review-modal-header">
            <div class="modal-header-left">
              <h2 class="modal-poi-title" id="info-modal-title">${title}</h2>
            </div>
            <button type="button" class="modal-close-btn" id="info-modal-close-btn" onclick="voyAgentApp.closeInfoModal()" aria-label="Close dialog">
              ${window.VoyAgentIcons.get('x', { size: 16 })}
            </button>
          </div>
          <div class="review-modal-body">${bodyHtml}</div>
        </div>
      </div>
    `;

    const infoCloseNow = document.getElementById("info-modal-close-btn");
    if (infoCloseNow) infoCloseNow.focus();
    requestAnimationFrame(() => {
      const overlay = document.getElementById("info-modal-overlay");
      if (overlay) overlay.classList.add("open");
      const closeBtn = document.getElementById("info-modal-close-btn");
      if (closeBtn && document.activeElement !== closeBtn) closeBtn.focus();
    });
  }

  closeInfoModal() {
    const overlay = document.getElementById("info-modal-overlay");
    if (!overlay) return;
    overlay.classList.remove("open");
    const triggerToRestore = this.lastModalTrigger;
    setTimeout(() => {
      const root = document.getElementById("review-modal-root");
      if (root) root.innerHTML = "";
      if (triggerToRestore && typeof triggerToRestore.focus === "function" && document.body.contains(triggerToRestore)) {
        triggerToRestore.focus();
      }
      this.lastModalTrigger = null;
    }, 180);
  }

  dismissToast(toastEl) {
    if (!toastEl || toastEl.classList.contains("is-leaving")) return;
    toastEl.classList.add("is-leaving");
    setTimeout(() => {
      if (toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
    }, 190);
  }

  showToast(message, type = "normal", action = null) {
    const container = document.getElementById("toast-container");
    if (!container) return;

    // Cap visible toast stack to 2 to prevent clutter
    while (container.children.length >= 2) {
      container.removeChild(container.firstChild);
    }

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.setAttribute("role", "status");
    const iconName = type === 'info' ? 'info' : (type === 'success' ? 'check' : 'shield-check');
    const actionBtnHtml = action && action.label && action.onClick
      ? `<button type="button" class="toast-action-btn" onclick="${action.onClick}; voyAgentApp.dismissToast(this.closest('.toast'));">${this.escapeHtml(action.label)}</button>`
      : "";
    toast.innerHTML = `
      <span class="toast-icon" aria-hidden="true">${window.VoyAgentIcons.get(iconName, { size: 15 })}</span>
      <span class="toast-msg">${this.escapeHtml(message)}</span>
      ${actionBtnHtml}
      <button type="button" class="toast-close-btn" aria-label="Dismiss notification" onclick="voyAgentApp.dismissToast(this.closest('.toast'))">
        ${window.VoyAgentIcons.get('x', { size: 13 })}
      </button>
    `;

    container.appendChild(toast);
    const durationMs = action ? 10000 : 3800;
    let dismissTimer = null;
    const startTimer = () => {
      clearTimeout(dismissTimer);
      dismissTimer = setTimeout(() => this.dismissToast(toast), durationMs);
    };
    const pauseTimer = () => clearTimeout(dismissTimer);
    toast.addEventListener("mouseenter", pauseTimer);
    toast.addEventListener("focusin", pauseTimer);
    toast.addEventListener("mouseleave", startTimer);
    toast.addEventListener("focusout", startTimer);
    startTimer();
  }
}

window.voyAgentApp = new VoyAgentApp();
