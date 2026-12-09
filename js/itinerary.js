/**
 * VoyAgent Itinerary Controller & Dynamic Replanning Simulation Engine
 * FIT3161 - Personal AI Travel Companion
 * High-polish presentation with unified SVG icons & clickable POI reviews trigger
 */

class VoyAgentItinerary {
  constructor(app) {
    this.app = app;
    this.currentTrip = null;
    this.activeDay = 1;
    this.isReplannedDay2 = false;
    this.removedStack = [];
  }

  loadTrip(tripData, options = {}) {
    this.currentTrip = JSON.parse(JSON.stringify(tripData)); // clone
    this.activeDay = options.activeDay || 1;
    this.isReplannedDay2 = false;
    this.removedStack = [];

    if (options.isReplannedDay2) {
      const replanData = this.getReplanDataset(this.currentTrip.id);
      const day2 = this.currentTrip.days.find(d => d.dayNumber === 2);
      if (day2 && replanData) {
        day2.slots = JSON.parse(JSON.stringify(replanData.newSlots));
        this.isReplannedDay2 = true;
      }
    }

    // Apply persisted removed stops for this trip
    const removedIds = (this.app && this.app.removedSlots && this.app.removedSlots[this.currentTrip.id]) || [];
    if (removedIds.length > 0) {
      const removedSet = new Set(removedIds);
      this.currentTrip.days.forEach(d => {
        d.slots = d.slots.filter(s => !removedSet.has(s.id));
      });
    }

    this.render({ animate: options.silent ? false : "fade" });
  }

  updateTripSubtitleCap() {
    if (!this.currentTrip) return;
    const subEl = document.querySelector("#active-itinerary-root .trip-subtitle");
    if (subEl) {
      subEl.textContent = `${this.currentTrip.destination} · ${this.currentTrip.duration} · Cap: ${this.app.getTripBudgetCapLabel(this.currentTrip)}`;
    }
  }

  getReplanDataset(tripId) {
    if (tripId === "kl") return window.VOYAGENT_DATA.replannedKlDay2;
    if (tripId === "penang") return window.VOYAGENT_DATA.replannedPenangDay2;
    if (tripId === "melaka") return window.VOYAGENT_DATA.replannedMelakaDay2;
    return null;
  }

  isPersonaMatch(slot) {
    const persona = (this.app && this.app.activePersona) || "Solo / Couple";
    if (slot && Array.isArray(slot.personas)) {
      return slot.personas.includes(persona);
    }
    const haystack = `${slot.category} ${slot.title} ${slot.desc}`.toLowerCase();
    if (persona === "Solo / Couple") {
      return /(heritage|cultural|colonial|sunset|river|mural|museum|mansion|skyline|panorama|historic|walk)/i.test(haystack);
    }
    if (persona === "Foodie Focus") {
      return /(food|dining|hawker|street|culinary|tea|coffee|market|nasi|laksa|kitchen|restaurant)/i.test(haystack);
    }
    if (persona === "Family Leisure") {
      return /(park|aquaria|oceanarium|garden|butterfly|island|beach|museum|mansion|family|mall|lake)/i.test(haystack);
    }
    if (persona === "Business Travel") {
      return /(skybridge|towers|klcc|airport|lounge|express|plaza|central|heritage|hub)/i.test(haystack);
    }
    return false;
  }

  countPersonaMatchesForActiveDay() {
    if (!this.currentTrip) return 0;
    const currentDay = this.currentTrip.days.find(d => d.dayNumber === this.activeDay) || this.currentTrip.days[0];
    if (!currentDay || !Array.isArray(currentDay.slots)) return 0;
    return currentDay.slots.filter(slot => this.isPersonaMatch(slot)).length;
  }

  countPersonaMatchesForTrip() {
    if (!this.currentTrip || !Array.isArray(this.currentTrip.days)) return 0;
    return this.currentTrip.days.reduce((sum, day) => {
      return sum + (Array.isArray(day.slots) ? day.slots.filter(slot => this.isPersonaMatch(slot)).length : 0);
    }, 0);
  }

  scrollToFirstReplaced() {
    if (!this.currentTrip) return;
    const currentDay = this.currentTrip.days.find(d => d.dayNumber === this.activeDay);
    const firstReplaced = currentDay && currentDay.slots.find(s => s.replanned);
    if (!firstReplaced) return;
    const card = document.getElementById(`card-${firstReplaced.id}`);
    if (card && typeof card.scrollIntoView === "function") {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.remove("is-spotlight-pulse");
      void card.offsetWidth;
      card.classList.add("is-spotlight-pulse");
    }
  }

  buildInlineToolTraceHtml(replanData) {
    if (!replanData || !Array.isArray(replanData.toolCalls)) return "";
    const activeTools = (this.app && this.app.activeTools) || {
      weather: true, routing: true, budget: true, replanning: true
    };
    const steps = replanData.toolCalls.filter(tc => !tc.toolKey || activeTools[tc.toolKey] !== false);
    if (steps.length === 0) return "";
    const liveBudget = this.currentTrip && this.app && typeof this.app.getAdjustedBudget === "function"
      ? this.app.getAdjustedBudget(this.currentTrip, true)
      : null;
    const renderStepDetail = (step) => {
      if (step.toolKey === "budget" && liveBudget && replanData.budgetDelta) {
        const capStatus = liveBudget.overBudget
          ? `over ${liveBudget.total} cap by ${this.app.formatRm(Math.abs(liveBudget.remaining))}`
          : `${this.app.formatRm(liveBudget.remaining)} remaining under ${liveBudget.total} cap`;
        return `${replanData.budgetDelta.label} (${liveBudget.allocated} planned · ${capStatus})`;
      }
      return step.detail;
    };
    const traceId = `inline-replan-trace-${this.currentTrip.id}`;
    const countLabel = `${steps.length} ${steps.length === 1 ? 'tool' : 'tools'} run`;
    return `
      <div class="tool-execution-box inline-replan-trace">
        <button type="button" class="tool-header-toggle" aria-expanded="false" aria-controls="${traceId}" onclick="const wrap=document.getElementById('${traceId}'); const exp=this.getAttribute('aria-expanded')==='true'; this.setAttribute('aria-expanded', String(!exp)); wrap.classList.toggle('is-collapsed', exp); wrap.setAttribute('aria-hidden', String(exp)); const hint=this.querySelector('.tool-expand-hint'); if(hint) hint.textContent=exp?'Expand':'Hide';">
          <span style="display: inline-flex; align-items: center; gap: 6px;">
            ${window.VoyAgentIcons.get('sparkles', { size: 14 })}
            <span>Agent Reasoning & Tool Trace</span>
          </span>
          <span class="tool-header-right">
            <span class="tool-badge-counter">${countLabel} · <span class="tool-expand-hint">Expand</span></span>
            <span class="tool-chevron" aria-hidden="true">${window.VoyAgentIcons.get('chevron-down', { size: 14 })}</span>
          </span>
        </button>
        <div class="tool-steps-collapse is-collapsed" id="${traceId}" aria-hidden="true">
          <div class="tool-steps-list">
            ${steps.map(step => `
              <div class="tool-step-item">
                <div class="step-left">
                  ${window.VoyAgentIcons.get(step.icon || 'check', { size: 14 })}
                  <span><strong>${this.app.escapeHtml(step.step)}</strong> — ${this.app.escapeHtml(renderStepDetail(step))}</span>
                </div>
                <span class="step-status-ok">
                  ${window.VoyAgentIcons.get('check', { size: 12 })}
                  <span>Done</span>
                </span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  render(options = {}) {
    const container = document.getElementById("active-itinerary-root");
    if (!container || !this.currentTrip) return;

    const animMode = options.animate || false;
    const containerAnimClass = animMode === "fade" ? "is-enter-fade" : "";
    const timelineAnimClass = animMode === "forward" ? "is-enter-right" : (animMode === "backward" ? "is-enter-left" : "");

    const trip = this.currentTrip;
    const currentDayData = trip.days.find(d => d.dayNumber === this.activeDay) || trip.days[0];
    const currentForecast = trip.weatherForecast[this.activeDay - 1];
    const replanData = this.getReplanDataset(trip.id);
    const hasReplanBanner = Boolean(this.activeDay === 2 && replanData && currentForecast && currentForecast.alert);
    const activePersona = (this.app && this.app.activePersona) || "Solo / Couple";
    const replanningPaused = this.app && this.app.activeTools && this.app.activeTools.replanning === false;
    const weatherPaused = this.app && this.app.activeTools && this.app.activeTools.weather === false;

    const originalTrip = window.VOYAGENT_DATA.trips[trip.id];
    const baselineSlots = (this.activeDay === 2 && this.isReplannedDay2 && replanData)
      ? replanData.newSlots
      : ((originalTrip && originalTrip.days.find(d => d.dayNumber === this.activeDay) || {}).slots || []);
    const removedCount = Math.max(0, baselineSlots.length - currentDayData.slots.length);

    const replanSummaryHtml = this.isReplannedDay2 && replanData
      ? `Indoor backup active (${replanData.budgetDelta ? replanData.budgetDelta.label : 'budget updated'}). Exposed outdoor stops were swapped for sheltered venues.`
      : (weatherPaused
          ? `Weather Guard is paused in Agent Tools — proactive Day 2 rain monitoring is suspended until resumed.`
          : (replanningPaused
              ? `Forecast alert: ${currentForecast ? currentForecast.alertText : 'Afternoon rain expected'}. Dynamic Replanning is paused in Agent Tools.`
              : `Forecast alert: ${currentForecast ? currentForecast.alertText : 'Afternoon rain expected'}. Switch affected outdoor stops into sheltered nearby venues.`));

    const dayPersonaMatches = this.countPersonaMatchesForActiveDay();
    const tripPersonaMatches = this.countPersonaMatchesForTrip();
    const personaBadgeCopy = dayPersonaMatches > 0
      ? `${activePersona} · ${dayPersonaMatches} ${dayPersonaMatches === 1 ? 'pick' : 'picks'} today`
      : `${activePersona} · 0 today (${tripPersonaMatches} across trip)`;
    const replacedCount = currentDayData.slots.filter(s => s.replanned).length;

    container.innerHTML = `
      <div class="itinerary-card-container ${containerAnimClass}">
        <!-- Trip Header -->
        <div class="trip-summary-header">
          <div class="trip-title-group">
            <h1 class="itinerary-main-heading">
              ${window.VoyAgentIcons.get('map-pin', { size: 18, className: 'icon-primary' })}
              <span>${trip.title}</span>
            </h1>
            <div class="trip-subtitle">${trip.destination} · ${trip.duration} · Cap: ${this.app.getTripBudgetCapLabel(trip)}</div>
          </div>
          <div class="trip-badges-row">
            ${trip.tags.slice(0, 2).map(t => `<span class="badge-tag">${t}</span>`).join('')}
            <span class="badge-tag accent" id="active-persona-summary-badge" style="display: inline-flex; align-items: center; gap: 4px;">
              ${window.VoyAgentIcons.get('sparkles', { size: 12 })}
              <span>${personaBadgeCopy}</span>
            </span>
          </div>
        </div>

        <!-- Day Selector Tabs -->
        <div class="itinerary-day-nav" role="tablist" aria-label="Itinerary days">
          ${trip.days.map(d => {
            const forecast = trip.weatherForecast[d.dayNumber - 1];
            const iconHtml = forecast ? window.VoyAgentIcons.get(forecast.icon || 'sun', { size: 13 }) : '';
            const tempStr = forecast ? forecast.temp.split('/')[0].trim() : '';
            const isSelected = d.dayNumber === this.activeDay;

            return `
              <button type="button" role="tab" aria-selected="${isSelected}" tabindex="${isSelected ? '0' : '-1'}" aria-controls="itinerary-tabpanel" title="View Day ${d.dayNumber} (Alt+${d.dayNumber})" class="day-tab-btn ${isSelected ? 'active' : ''}" onclick="voyAgentApp.itinerary.switchDay(${d.dayNumber})">
                <span>Day ${d.dayNumber}${forecast && forecast.alert ? (d.dayNumber === 2 && this.isReplannedDay2 ? ' · Indoor' : ' · Rain') : ''}</span>
                <span class="day-tab-sub" style="display: inline-flex; align-items: center; gap: 4px;">
                  ${iconHtml} ${tempStr}
                </span>
              </button>
            `;
          }).join('')}
        </div>

        <!-- Adaptive Weather Banner + Inline Collapsible Tool Trace -->
        ${hasReplanBanner ? `
          <div class="replanning-banner-stack" id="replanning-banner">
            <div class="replanning-simulation-banner ${this.isReplannedDay2 ? 'is-active-backup' : (weatherPaused ? 'is-weather-paused' : '')}">
              <div class="replanning-text">
                <span class="replanning-title" style="display: flex; align-items: center; gap: 6px;">
                  ${window.VoyAgentIcons.get(this.isReplannedDay2 ? 'shield-check' : (weatherPaused ? 'info' : 'cloud-rain'), { size: 15 })}
                  <span>${this.isReplannedDay2 ? 'Indoor Rain Backup Active' : (weatherPaused ? 'Weather Guard Paused' : `Rain Backup Ready · ${trip.id === 'kl' ? '15:30 Forecast' : (trip.id === 'penang' ? '15:00 Forecast' : '16:00 Forecast')}`)}</span>
                </span>
                <span class="replanning-desc">${replanSummaryHtml}</span>
              </div>
              <div class="replanning-actions">
                ${this.isReplannedDay2 ? `
                  ${replacedCount > 0 ? `
                    <button type="button" class="btn-view-replaced" onclick="voyAgentApp.itinerary.scrollToFirstReplaced()">
                      ${window.VoyAgentIcons.get('chevron-down', { size: 14 })}
                      <span>View ${replacedCount} replaced ${replacedCount === 1 ? 'stop' : 'stops'}</span>
                    </button>
                  ` : ''}
                  <button type="button" class="btn-simulate-event" onclick="voyAgentApp.itinerary.revertDay2()">
                    ${window.VoyAgentIcons.get('refresh-cw', { size: 14 })}
                    <span>Revert to Original Plan</span>
                  </button>
                ` : (weatherPaused ? `
                  <button type="button" class="btn-simulate-event" onclick="voyAgentApp.resumeAgentTool('weather')">
                    ${window.VoyAgentIcons.get('cloud-rain', { size: 14 })}
                    <span>Resume Weather Guard</span>
                  </button>
                ` : `
                  <button type="button" class="btn-simulate-event" onclick="voyAgentApp.itinerary.triggerRainReplanning()">
                    ${window.VoyAgentIcons.get('cloud-rain', { size: 14 })}
                    <span>${replanningPaused ? 'Enable & Switch to Indoor' : 'Switch to Indoor Backup'}</span>
                  </button>
                `)}
              </div>
            </div>
            ${this.isReplannedDay2 ? this.buildInlineToolTraceHtml(replanData) : ''}
          </div>
        ` : ''}

        <!-- Timeline Slots -->
        <div class="timeline-container ${timelineAnimClass}" id="itinerary-tabpanel" role="tabpanel" aria-label="Day ${this.activeDay} schedule">
          <div class="day-heading-row">
            <h2 class="day-date-heading">${currentDayData.dateTitle}</h2>
            ${removedCount > 0 ? `
              <button type="button" class="btn-restore-inline" onclick="voyAgentApp.itinerary.restoreCurrentDay()">
                ${window.VoyAgentIcons.get('refresh-cw', { size: 12 })}
                <span>Restore ${removedCount} removed ${removedCount === 1 ? 'stop' : 'stops'}</span>
              </button>
            ` : ''}
          </div>

          ${currentDayData.slots.length === 0 ? `
            <div class="workspace-empty-state">
              <h3>All stops removed for Day ${this.activeDay}</h3>
              <p>Restore the original schedule or ask VoyAgent to suggest fresh stops.</p>
              <button type="button" class="btn-empty-action" onclick="voyAgentApp.itinerary.restoreCurrentDay()">Restore Day ${this.activeDay}</button>
            </div>
          ` : currentDayData.slots.map((slot, index) => {
            const personaMatch = this.isPersonaMatch(slot);
            return `
            <div class="timeline-item">
              <div class="timeline-left-marker">
                <div class="slot-circle">${index + 1}</div>
                ${index < currentDayData.slots.length - 1 ? '<div class="timeline-connector-line"></div>' : ''}
              </div>

              <div class="activity-card ${slot.replanned ? 'replanned-highlight' : ''} ${personaMatch ? 'persona-matched' : ''}" id="card-${slot.id}">
                <div class="activity-header">
                  <div class="activity-time-slot">
                    <span class="mobile-stop-badge" aria-hidden="true">${index + 1}</span>
                    <span style="display: inline-flex; align-items: center; gap: 4px;">
                      ${window.VoyAgentIcons.get('clock', { size: 12 })}
                      ${slot.time}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>${slot.category}</span>
                  </div>
                  <div class="activity-header-badges">
                    ${personaMatch ? `<span class="persona-match-badge">${activePersona} Pick</span>` : ''}
                    ${slot.replanned ? `
                      <span class="replanned-badge" style="display: inline-flex; align-items: center; gap: 4px;">
                        ${window.VoyAgentIcons.get('shield-alert', { size: 12 })}
                        <span>Indoor Rain Backup</span>
                      </span>
                    ` : ''}
                  </div>
                </div>

                <div class="activity-title">
                  <span>${slot.title}</span>
                </div>

                ${slot.replanned && slot.originalTitle ? `
                  <div class="replanned-diff-pill">
                    ${window.VoyAgentIcons.get('refresh-cw', { size: 12 })}
                    <span>Replaced outdoor stop: <del>${slot.originalTitle}</del></span>
                  </div>
                ` : ''}

                <div class="activity-desc">${slot.desc}</div>

                <div class="activity-footer">
                  <div class="activity-cost">
                    <span class="cost-label-inline">
                      ${window.VoyAgentIcons.get('tag', { size: 12 })}
                      <span>${slot.cost}</span>
                    </span>
                    
                    <!-- Clickable Rating Button: Opens Verified Reviews & Social Sentiment Modal -->
                    <button 
                      type="button"
                      class="rating-pill-btn" 
                      onclick="voyAgentApp.openReviewModal('${slot.id}')" 
                      title="View verified traveler reviews and sentiment"
                    >
                      <svg class="rating-star-gold" width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor"></polygon>
                      </svg>
                      <span class="rating-score-bold">${slot.ratingScore || 4.8}</span>
                      <span class="rating-count-muted">(${slot.reviewCount || '10k'})</span>
                      <span class="rating-tag-label">Reviews</span>
                    </button>
                  </div>

                  <div class="activity-actions">
                    <button type="button" class="btn-card-action" onclick="voyAgentApp.itinerary.locateOnMap('${slot.id}', [${slot.coords}])" title="Locate on interactive route map">
                      ${window.VoyAgentIcons.get('navigation', { size: 13 })}
                      <span>Locate</span>
                    </button>
                    <button type="button" class="btn-card-action btn-card-remove" onclick="voyAgentApp.itinerary.removeSlot('${slot.id}')" title="Remove stop from Day ${this.activeDay}" aria-label="Remove ${slot.title}">
                      ${window.VoyAgentIcons.get('x', { size: 13 })}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            ${slot.transitNext && currentDayData.slots[index + 1] ? `
              <button type="button" class="transit-step" 
                   onclick="voyAgentApp.itinerary.highlightTransit('${slot.id}', '${currentDayData.slots[index + 1].id}')"
                   title="Highlight road navigation leg on map">
                <span class="transit-mode-icon" aria-hidden="true">
                  ${window.VoyAgentIcons.get(slot.transitNext.mode || 'footprints', { size: 14 })}
                </span>
                <span class="transit-info">
                  <span>${slot.transitNext.info}</span>
                  <span class="transit-nav-hint">Map Route</span>
                </span>
              </button>
            ` : ''}
          `;
          }).join('')}
        </div>
      </div>
    `;

    // Sync map route with trip key and replanned status
    if (this.app.map) {
      const tripKey = this.currentTrip ? this.currentTrip.id : (this.app.currentTripKey || 'kl');
      this.app.map.renderDayRoute(currentDayData.slots, this.activeDay, tripKey, this.isReplannedDay2);
    }
  }

  switchDay(dayNumber) {
    if (this.activeDay === dayNumber) return;
    const prevDay = this.activeDay;
    this.activeDay = dayNumber;
    this.render({ animate: dayNumber > prevDay ? "forward" : "backward" });
    if (this.app && typeof this.app.syncCompanionBanner === "function" && this.currentTrip) {
      this.app.syncCompanionBanner(this.currentTrip.id, this.currentTrip, this.isReplannedDay2);
    }
    if (this.app && typeof this.app.saveSessionState === "function") {
      this.app.saveSessionState();
    }
  }

  removeSlot(slotId) {
    if (!this.currentTrip) return;
    const day = this.currentTrip.days.find(d => d.dayNumber === this.activeDay);
    if (!day) return;
    const idx = day.slots.findIndex(s => s.id === slotId);
    if (idx === -1) return;
    const target = day.slots[idx];

    this.removedStack.push({
      tripId: this.currentTrip.id,
      dayNumber: this.activeDay,
      slot: JSON.parse(JSON.stringify(target)),
      index: idx
    });

    day.slots.splice(idx, 1);

    if (!this.app.removedSlots[this.currentTrip.id]) {
      this.app.removedSlots[this.currentTrip.id] = [];
    }
    if (!this.app.removedSlots[this.currentTrip.id].includes(slotId)) {
      this.app.removedSlots[this.currentTrip.id].push(slotId);
    }

    this.render();
    this.app.renderBudgetPanel(this.app.getAdjustedBudget(this.currentTrip, this.isReplannedDay2));
    this.app.saveSessionState();
    this.app.showToast(`Removed "${target.title}" from Day ${this.activeDay}.`, "normal", {
      label: "Undo",
      onClick: "voyAgentApp.itinerary.undoLastRemove()"
    });
  }

  undoLastRemove() {
    if (!this.currentTrip || !this.removedStack.length) return;
    let action = null;
    while (this.removedStack.length > 0) {
      const candidate = this.removedStack.pop();
      if (candidate.tripId === this.currentTrip.id) {
        action = candidate;
        break;
      }
    }
    if (!action) return;
    const day = this.currentTrip.days.find(d => d.dayNumber === action.dayNumber);
    if (!day) return;

    if (!day.slots.some(s => s.id === action.slot.id)) {
      const insertAt = Math.min(action.index, day.slots.length);
      day.slots.splice(insertAt, 0, action.slot);
    }
    if (this.app.removedSlots[this.currentTrip.id]) {
      this.app.removedSlots[this.currentTrip.id] = this.app.removedSlots[this.currentTrip.id].filter(id => id !== action.slot.id);
    }
    this.activeDay = action.dayNumber;
    this.render();
    this.app.renderBudgetPanel(this.app.getAdjustedBudget(this.currentTrip, this.isReplannedDay2));
    this.app.saveSessionState();
    this.app.showToast(`Restored "${action.slot.title}".`, "success");
  }

  restoreCurrentDay() {
    if (!this.currentTrip) return;
    const originalTrip = window.VOYAGENT_DATA.trips[this.currentTrip.id];
    const targetDay = this.currentTrip.days.find(d => d.dayNumber === this.activeDay);
    const replanData = this.getReplanDataset(this.currentTrip.id);
    const sourceSlots = (this.activeDay === 2 && this.isReplannedDay2 && replanData)
      ? replanData.newSlots
      : ((originalTrip && originalTrip.days.find(d => d.dayNumber === this.activeDay) || {}).slots || []);

    if (targetDay && sourceSlots.length) {
      const restoredIds = new Set(sourceSlots.map(s => s.id));
      targetDay.slots = JSON.parse(JSON.stringify(sourceSlots));
      if (this.app.removedSlots[this.currentTrip.id]) {
        this.app.removedSlots[this.currentTrip.id] = this.app.removedSlots[this.currentTrip.id].filter(id => !restoredIds.has(id));
      }
      this.removedStack = this.removedStack.filter(item => !(item.tripId === this.currentTrip.id && item.dayNumber === this.activeDay));
      this.render();
      this.app.renderBudgetPanel(this.app.getAdjustedBudget(this.currentTrip, this.isReplannedDay2));
      this.app.saveSessionState();
      this.app.showToast(`Restored all Day ${this.activeDay} stops.`, "success");
    }
  }

  highlightTransit(fromId, toId) {
    if (this.app.activeTools && this.app.activeTools.routing === false) {
      this.app.switchWorkspaceTab("map", { revealWorkspace: true });
      this.app.showToast("Live Routing is paused — resume it to highlight road legs.", "info", {
        label: "Resume",
        onClick: "voyAgentApp.resumeAgentTool('routing')"
      });
      return;
    }
    if (this.app.map) {
      this.app.switchWorkspaceTab("map", { revealWorkspace: true });
      this.app.map.highlightSegment(fromId, toId, true);
      this.app.showToast("Road route leg highlighted on map.");
    }
  }

  locateOnMap(slotId, coords) {
    if (this.app.map) {
      const day = this.currentTrip && this.currentTrip.days.find(d => d.dayNumber === this.activeDay);
      const slot = day && day.slots.find(s => s.id === slotId);
      const displayName = slot ? slot.title : "selected stop";
      const workspace = document.getElementById("workspace-panel");
      const mapAlreadyVisible = window.innerWidth > 1024 && this.app.activeWorkspaceTab === "map" && workspace && !workspace.classList.contains("collapsed");
      this.app.switchWorkspaceTab("map", { revealWorkspace: true });
      if (mapAlreadyVisible) {
        this.app.map.focusSlot(slotId, coords);
      } else {
        setTimeout(() => {
          this.app.map.focusSlot(slotId, coords);
        }, 180);
      }
      this.app.showToast(`Focused on map: ${displayName}`);
    }
  }

  triggerRainReplanning(options = {}) {
    if (!this.currentTrip) return;
    const replanData = this.getReplanDataset(this.currentTrip.id);
    if (!replanData) {
      this.app.showToast("No rain disruption detected for this trip.", "info");
      return;
    }

    // Hard gate when Weather Guard is paused (unless explicitly resumed by user)
    if (this.app.activeTools && this.app.activeTools.weather === false && !options.forceResume) {
      this.app.showToast("Weather Guard is paused — resume it to run rain backups.", "info", {
        label: "Resume",
        onClick: "voyAgentApp.resumeAgentTool('weather')"
      });
      return;
    }

    // Re-enable Dynamic Replanning tool if user explicitly chose "Enable & Switch"
    if (this.app.activeTools && this.app.activeTools.replanning === false) {
      this.app.activeTools.replanning = true;
      this.app.syncToolChipsUI();
    }

    if (this.app.setAgentStatus) {
      this.app.setAgentStatus("Adapting for rain...", true);
    }

    const day2 = this.currentTrip.days.find(d => d.dayNumber === 2);
    if (day2) {
      const removedSet = new Set((this.app.removedSlots && this.app.removedSlots[this.currentTrip.id]) || []);
      day2.slots = JSON.parse(JSON.stringify(replanData.newSlots)).filter(s => !removedSet.has(s.id));
      this.isReplannedDay2 = true;
      this.activeDay = 2;
      this.render({ animate: "fade" });
    }

    // Recalculate Budget Guard & update Weather Radar to "Rain Backup Active"
    this.app.renderBudgetPanel(this.app.getAdjustedBudget(this.currentTrip, true));
    this.app.renderWeatherPanel(this.currentTrip.weatherForecast, this.currentTrip.destination, this.currentTrip.id, true);
    if (typeof this.app.syncCompanionBanner === "function") {
      this.app.syncCompanionBanner(this.currentTrip.id, this.currentTrip, true);
    }

    // Keep the Replanning Banner + Inline Tool Trace + first replaced card cleanly in view (unless triggered from chat)
    if (!options.skipScroll) {
      requestAnimationFrame(() => {
        const banner = document.getElementById("replanning-banner");
        if (banner) {
          banner.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }

    if (this.app.setAgentStatus) {
      this.app.setAgentStatus("Rain Plan Active", false);
    }
    this.app.saveSessionState();
    this.app.showToast(`Day 2 switched to indoor backup (${replanData.budgetDelta ? replanData.budgetDelta.label : 'budget updated'}).`, "success");
  }

  revertDay2() {
    const originalTrip = window.VOYAGENT_DATA.trips[this.currentTrip.id];
    const day2 = this.currentTrip.days.find(d => d.dayNumber === 2);
    if (day2 && originalTrip && originalTrip.days[1]) {
      const removedSet = new Set((this.app.removedSlots && this.app.removedSlots[this.currentTrip.id]) || []);
      day2.slots = JSON.parse(JSON.stringify(originalTrip.days[1].slots)).filter(s => !removedSet.has(s.id));
      this.isReplannedDay2 = false;
      this.render({ animate: "fade" });
      this.app.renderBudgetPanel(this.app.getAdjustedBudget(this.currentTrip, false));
      this.app.renderWeatherPanel(this.currentTrip.weatherForecast, this.currentTrip.destination, this.currentTrip.id, false);
      if (typeof this.app.syncCompanionBanner === "function") {
        this.app.syncCompanionBanner(this.currentTrip.id, this.currentTrip, false);
      }
      if (this.app.setAgentStatus) {
        this.app.setAgentStatus("Itinerary Ready", false);
      }
      this.app.saveSessionState();
      this.app.showToast("Reverted Day 2 to original outdoor itinerary and budget.");
    }
  }
}

window.VoyAgentItinerary = VoyAgentItinerary;
