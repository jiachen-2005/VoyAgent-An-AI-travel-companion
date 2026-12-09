/**
 * VoyAgent Map Controller - Road-Snapped Navigation Engine
 * FIT3161 - Personal AI Travel Companion
 * Professional navigation experience with road-following geometry, multi-modal styling & interactive legs.
 */

class VoyAgentMap {
  constructor(containerId) {
    this.containerId = containerId;
    this.map = null;
    this.tileLayer = null;
    this.markersGroup = null;
    this.routesGroup = null;
    this.segmentLayers = new Map();
    this.activeHighlightedKey = null;
    this.markersMap = new Map();
  }

  init() {
    if (this.map) return;

    const container = document.getElementById(this.containerId);
    if (!container) return;

    // Offline / CDN fallback when Leaflet fails to load
    if (typeof L === "undefined") {
      this.isOfflineFallback = true;
      this.renderOfflineFallback([]);
      return;
    }

    // Center on Kuala Lumpur by default
    this.map = L.map(this.containerId, {
      zoomControl: false
    }).setView([3.1486, 101.6944], 13);

    const theme = document.documentElement.getAttribute("data-theme") || "light";
    this.setTileLayerForTheme(theme);

    // Zoom control at bottom right (adjusted above navigation bar via CSS)
    L.control.zoom({ position: 'bottomright' }).addTo(this.map);

    // Layer groups for routes (bottom) and markers (top)
    this.routesGroup = L.featureGroup().addTo(this.map);
    this.markersGroup = L.featureGroup().addTo(this.map);
  }

  setTileLayerForTheme(theme) {
    if (!this.map || typeof L === "undefined") return;
    if (this.tileLayer) {
      return;
    }

    // Keyless Esri World Street Map (dark mode styled cleanly via .leaflet-tile-pane CSS filter without API-key watermarks)
    const tileUrl = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}";
    const attribution = '&copy; <a href="https://www.esri.com/">Esri</a> &middot; OpenStreetMap contributors';

    this.tileLayer = L.tileLayer(tileUrl, {
      attribution,
      maxZoom: 19
    }).addTo(this.map);

    this.tileLayer.on("tileerror", () => this.showTileErrorBanner());
    this.tileLayer.on("load", () => this.hideTileErrorBanner());
  }

  showTileErrorBanner() {
    const mapView = document.getElementById("map-view-container");
    if (!mapView || document.getElementById("map-tile-error-banner")) return;
    const banner = document.createElement("div");
    banner.id = "map-tile-error-banner";
    banner.className = "map-tile-error-banner";
    banner.innerHTML = `
      <span>Map tiles failed to load (offline or slow connection). Stop pins remain active.</span>
      <button type="button" class="btn-empty-action" onclick="voyAgentApp.map && voyAgentApp.map.retryTiles()">Retry</button>
    `;
    mapView.appendChild(banner);
  }

  hideTileErrorBanner() {
    const existing = document.getElementById("map-tile-error-banner");
    if (existing) existing.remove();
  }

  retryTiles() {
    this.hideTileErrorBanner();
    if (this.tileLayer && typeof this.tileLayer.redraw === "function") {
      this.tileLayer.redraw();
    }
  }

  renderOfflineFallback(slots = []) {
    const container = document.getElementById(this.containerId);
    const stats = document.getElementById("map-route-stats");
    if (stats) stats.textContent = "Offline Route Summary";
    if (!container) return;

    container.innerHTML = `
      <div class="map-offline-fallback">
        <h4>Interactive map unavailable offline</h4>
        <p style="font-size: 0.84rem; color: var(--text-secondary);">Showing ordered stops and transit sequence for this day:</p>
        ${slots.length ? `<ol style="padding-left: 18px; display: flex; flex-direction: column; gap: 8px; font-size: 0.85rem;">${slots.map(s => `<li><strong>${s.title}</strong> (${s.time})${s.transitNext ? ` — <em>${s.transitNext.info}</em>` : ''}</li>`).join('')}</ol>` : '<p style="font-size: 0.84rem; color: var(--text-secondary);">Select a trip to inspect stops.</p>'}
      </div>
    `;
  }

  clearRoute(statusText = "Select a trip to view route", navTitle = "Route Navigation") {
    if (this.markersGroup) this.markersGroup.clearLayers();
    if (this.routesGroup) this.routesGroup.clearLayers();
    this.segmentLayers.clear();
    this.markersMap.clear();
    const titleEl = document.getElementById("map-nav-title");
    if (titleEl) titleEl.textContent = navTitle;
    const stats = document.getElementById("map-route-stats");
    if (stats) stats.textContent = statusText;
    const legsBar = document.getElementById("map-bottom-legs-bar");
    if (legsBar) {
      legsBar.innerHTML = "";
      legsBar.style.display = "none";
    }
  }

  updateTheme(theme) {
    this.setTileLayerForTheme(theme);
  }

  renderDayRoute(slots, dayNumber = 1, tripKey = "kl", isReplanned = false) {
    if (!this.map && !this.isOfflineFallback) this.init();
    if (this.isOfflineFallback) {
      this.renderOfflineFallback(slots || []);
      return;
    }
    if (!slots || slots.length === 0) {
      this.clearRoute(`Day ${dayNumber} · 0 stops scheduled`, `Day ${dayNumber} Route`);
      return;
    }

    // Clear previous elements
    this.markersGroup.clearLayers();
    this.routesGroup.clearLayers();
    this.segmentLayers.clear();
    this.markersMap.clear();
    this.activeHighlightedKey = null;

    // Resolve pre-computed road navigation data (KL, Penang & Melaka Day 2 replan supported)
    let routeKey = tripKey;
    if (isReplanned && dayNumber === 2 && (tripKey === "kl" || tripKey === "penang" || tripKey === "melaka")) {
      routeKey = `${tripKey}_replanned_2`;
    }

    const allRoutes = window.VOYAGENT_ROUTES || {};
    let dayRouteData = null;
    if (allRoutes[routeKey]) {
      if (allRoutes[routeKey][dayNumber]) {
        dayRouteData = allRoutes[routeKey][dayNumber];
      } else if (allRoutes[routeKey].segments) {
        dayRouteData = allRoutes[routeKey];
      }
    }

    // Verify cached segments match the current active slots (handles removed stops & edits)
    if (dayRouteData && Array.isArray(dayRouteData.segments)) {
      const expectedCount = Math.max(0, slots.length - 1);
      const idsMatch = dayRouteData.segments.length === expectedCount &&
        dayRouteData.segments.every((seg, idx) =>
          slots[idx] && slots[idx + 1] && seg.fromId === slots[idx].id && seg.toId === slots[idx + 1].id
        );
      if (!idsMatch) {
        dayRouteData = null;
      }
    }

    // Dynamic segment synthesis when stops were removed or no exact cached trace matches
    if (!dayRouteData && slots.length >= 2) {
      const synSegments = [];
      let totalDist = 0;
      let totalDur = 0;
      for (let i = 0; i < slots.length - 1; i++) {
        const fromSlot = slots[i];
        const toSlot = slots[i + 1];
        if (fromSlot.coords && toSlot.coords) {
          const dLat = (toSlot.coords[0] - fromSlot.coords[0]) * 111;
          const dLng = (toSlot.coords[1] - fromSlot.coords[1]) * 111 * Math.cos(fromSlot.coords[0] * Math.PI / 180);
          const rawDist = Math.sqrt(dLat * dLat + dLng * dLng) * 1.3;
          const distKm = Math.max(0.3, Math.round(rawDist * 10) / 10);
          const transit = fromSlot.transitNext || {};
          const isWalk = transit.mode === 'footprints' || distKm <= 0.9;
          const isBoat = transit.mode === 'boat' || transit.mode === 'ship';
          const mode = isBoat ? 'boat' : (transit.mode === 'train' || transit.mode === 'subway' ? 'transit' : (isWalk ? 'walking' : 'driving'));
          const durMin = Math.max(3, Math.round(distKm * (mode === 'walking' ? 12 : (mode === 'boat' ? 2.8 : (mode === 'transit' ? 3.5 : 2.5)))));
          
          totalDist += distKm;
          totalDur += durMin;

          synSegments.push({
            fromId: fromSlot.id,
            toId: toSlot.id,
            fromTitle: fromSlot.title,
            toTitle: toSlot.title,
            mode: mode,
            transitInfo: transit.info || `${mode === 'walking' ? 'Walk' : 'Transfer'} to ${toSlot.title.split('&')[0].trim()} (${distKm} km)`,
            distanceKm: distKm,
            durationMin: durMin,
            coordinates: [fromSlot.coords, toSlot.coords]
          });
        }
      }
      dayRouteData = {
        summary: {
          totalDistance: `${Math.round(totalDist * 10) / 10} km`,
          totalDuration: `~${totalDur} min`,
          segmentsCount: synSegments.length
        },
        segments: synSegments
      };
    } else if (slots.length === 1) {
      dayRouteData = {
        summary: { totalDistance: "0.0 km", totalDuration: "~0 min", segmentsCount: 0 },
        segments: []
      };
    }

    const allRoutePoints = [];

    // 1. Render Road-Snapped Route Segments
    if (dayRouteData && dayRouteData.segments && dayRouteData.segments.length > 0) {
      dayRouteData.segments.forEach((seg, idx) => {
        const segKey = `${seg.fromId}_${seg.toId}`;
        const coords = seg.coordinates || [];
        if (coords.length === 0) return;

        coords.forEach(pt => allRoutePoints.push(pt));

        // Styling based on travel mode
        let casingColor = 'rgba(2, 132, 199, 0.35)';
        let coreColor = '#0ea5e9';
        let dashPattern = null;
        let coreWeight = 4.5;
        let modeIcon = 'footprints';

        if (seg.mode === 'walking') {
          casingColor = 'rgba(14, 165, 233, 0.3)';
          coreColor = '#0284c7';
          dashPattern = '7, 8';
          coreWeight = 4;
          modeIcon = 'footprints';
        } else if (seg.mode === 'transit') {
          casingColor = 'rgba(16, 185, 129, 0.35)';
          coreColor = '#059669';
          coreWeight = 5;
          modeIcon = 'train';
        } else if (seg.mode === 'boat') {
          casingColor = 'rgba(6, 182, 212, 0.4)';
          coreColor = '#0891b2';
          dashPattern = '6, 6';
          coreWeight = 4.5;
          modeIcon = 'ship';
        } else {
          // driving / highway (royal blue matching Map Legend & badge)
          casingColor = 'rgba(29, 78, 216, 0.34)';
          coreColor = '#1D4ED8';
          coreWeight = 5;
          modeIcon = 'navigation';
        }

        // Outer glow/casing line for road contrast
        const casing = L.polyline(coords, {
          color: casingColor,
          weight: coreWeight + 4,
          opacity: 0.8,
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(this.routesGroup);

        // Core path line
        const core = L.polyline(coords, {
          color: coreColor,
          weight: coreWeight,
          opacity: 0.95,
          dashArray: dashPattern,
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(this.routesGroup);

        // Wide transparent hit-area corridor (28px) for effortless, non-flickering hover detection
        const hitArea = L.polyline(coords, {
          weight: 28,
          opacity: 0.0001,
          color: '#000',
          lineCap: 'round',
          lineJoin: 'round',
          className: 'route-hit-corridor'
        }).addTo(this.routesGroup);

        // Interactive segment hover & click bound to generous hitArea
        const tooltipHtml = `
          <div class="map-route-tooltip">
            <div class="tooltip-header">
              <span class="tooltip-badge ${seg.mode}">
                ${seg.mode.toUpperCase()}
              </span>
              <span class="tooltip-leg-title">${seg.fromTitle.split('&')[0].trim()} to ${seg.toTitle.split('&')[0].trim()}</span>
            </div>
            <div class="tooltip-info-row">
              <span>${seg.transitInfo}</span>
            </div>
            <div class="tooltip-meta-row">
              <span><strong>${seg.distanceKm} km</strong></span>
              <span>·</span>
              <span><strong>~${seg.durationMin} min</strong></span>
            </div>
          </div>
        `;

        hitArea.bindTooltip(tooltipHtml, {
          sticky: true,
          direction: 'top',
          className: 'leaflet-nav-tooltip',
          offset: [0, -10]
        });

        let hoverDebounce = null;
        const handleHover = (isEnter) => {
          if (this.activeHighlightedKey === segKey) return;
          if (isEnter) {
            clearTimeout(hoverDebounce);
            casing.setStyle({ weight: coreWeight + 7, color: 'rgba(245, 158, 11, 0.65)' });
            core.setStyle({ color: '#f59e0b', weight: coreWeight + 1.5 });
          } else {
            hoverDebounce = setTimeout(() => {
              if (this.activeHighlightedKey === segKey) return;
              casing.setStyle({ weight: coreWeight + 4, color: casingColor });
              core.setStyle({ color: coreColor, weight: coreWeight });
            }, 100);
          }
        };

        hitArea.on('mouseover', () => handleHover(true));
        hitArea.on('mouseout', () => handleHover(false));
        hitArea.on('click', () => this.highlightSegment(seg.fromId, seg.toId, true));

        this.segmentLayers.set(segKey, {
          casing,
          core,
          hitArea,
          defaultCasingColor: casingColor,
          defaultCoreColor: coreColor,
          defaultCoreWeight: coreWeight,
          segData: seg,
          modeIcon
        });
      });
    } else {
      // Fallback: draw straight dashed line if no road coords
      const latLngs = [];
      slots.forEach(slot => {
        if (slot.coords) {
          latLngs.push(slot.coords);
          allRoutePoints.push(slot.coords);
        }
      });
      if (latLngs.length > 1) {
        L.polyline(latLngs, {
          color: '#0284C7',
          weight: 4,
          opacity: 0.85,
          dashArray: '8, 8',
          lineCap: 'round'
        }).addTo(this.routesGroup);
      }
    }

    // 2. Render Navigation Pins (Start, Waypoints, Destination)
    slots.forEach((slot, index) => {
      if (!slot.coords) return;
      const [lat, lng] = slot.coords;
      allRoutePoints.push([lat, lng]);

      const isStart = index === 0;
      const isEnd = index === slots.length - 1;

      let markerClass = "custom-map-marker waypoint-marker";
      let markerLabel = `${index + 1}`;
      let pinTypeLabel = `Stop ${index + 1}`;

      if (isStart) {
        markerClass = "custom-map-marker start-marker";
        markerLabel = "S";
        pinTypeLabel = "Starting Point";
      } else if (isEnd) {
        markerClass = "custom-map-marker end-marker";
        markerLabel = "E";
        pinTypeLabel = "Final Destination";
      }

      if (slot.replanned) {
        markerClass += " replanned-marker";
      }

      const customIcon = L.divIcon({
        className: 'custom-pin-wrapper',
        html: `
          <div class="${markerClass}" id="map-pin-${slot.id}">
            <span class="marker-number">${markerLabel}</span>
          </div>
        `,
        iconSize: [44, 44],
        iconAnchor: [22, 40],
        popupAnchor: [0, -38]
      });

      // Triangular spider offset so tightly clustered KLCC Day 2 replanned stops stay cleanly readable at overview zoom
      let markerLat = lat;
      let markerLng = lng;
      if (isReplanned && tripKey === "kl" && dayNumber === 2) {
        if (slot.id === "kl6") {
          markerLat = lat + 0.0022;
          markerLng = lng - 0.0028;
        } else if (slot.id === "kl7_replanned") {
          markerLat = lat - 0.0022;
          markerLng = lng - 0.0012;
        } else if (slot.id === "kl8_replanned") {
          markerLat = lat + 0.0014;
          markerLng = lng + 0.0032;
        }
      }
      const accessibleLabel = `${pinTypeLabel}: ${slot.title} (${slot.time})`;
      const marker = L.marker([markerLat, markerLng], {
        icon: customIcon,
        alt: accessibleLabel,
        title: slot.title,
        zIndexOffset: isEnd ? 250 : (slot.replanned ? 150 : 0)
      });
      marker.on("add", () => {
        const el = marker.getElement();
        if (el) el.setAttribute("aria-label", accessibleLabel);
      });

      const nextSlot = slots[index + 1];
      const nextLegAction = nextSlot ? `
        <button type="button" class="btn-popup-nav" onclick="voyAgentApp.map.highlightSegment('${slot.id}', '${nextSlot.id}', true)">
          <span>Follow road to next stop</span>
        </button>
      ` : `<div class="popup-end-label">${window.VoyAgentIcons ? window.VoyAgentIcons.get('check', { size: 13 }) : ''}<span>End of Day ${dayNumber} Journey</span></div>`;

      const popupHtml = `
        <div class="map-popup-inner">
          <div class="popup-header-row">
            <span class="popup-role-pill">${pinTypeLabel}</span>
            <span class="popup-tag">${slot.category}</span>
          </div>
          <div class="popup-title">${slot.title}</div>
          <div class="popup-time">
            ${window.VoyAgentIcons ? window.VoyAgentIcons.get('clock', { size: 12 }) : ''}
            <span>${slot.time}</span>
          </div>
          <div class="popup-cost">
            ${window.VoyAgentIcons ? window.VoyAgentIcons.get('tag', { size: 12 }) : ''}
            <span>${slot.cost}</span>
          </div>
          <div class="popup-nav-action-wrapper" style="margin-top: 8px;">
            ${nextLegAction}
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);
      this.markersGroup.addLayer(marker);
      const addedEl = marker.getElement();
      if (addedEl) addedEl.setAttribute("aria-label", accessibleLabel);
      this.markersMap.set(slot.id, marker);
    });

    // 3. Update Floating Navigation Summary & Bottom Legs Quick-Bar
    this.updateNavigationUI(dayRouteData, slots, dayNumber);

    // 4. Auto fit bounds to show full road itinerary
    if (allRoutePoints.length > 0) {
      this.map.fitBounds(L.latLngBounds(allRoutePoints).pad(0.18), {
        animate: true,
        duration: 0.9
      });
    }

    // Refresh size
    setTimeout(() => {
      if (this.map) this.map.invalidateSize();
    }, 200);
  }

  updateNavigationUI(dayRouteData, slots, dayNumber) {
    const statsEl = document.getElementById("map-route-stats");
    const titleEl = document.getElementById("map-nav-title");
    const legsBar = document.getElementById("map-bottom-legs-bar");

    if (titleEl) {
      titleEl.textContent = `Day ${dayNumber} Route`;
    }

    if (statsEl) {
      let summaryHtml = `<span>${slots.length} Stops Synchronized</span>`;
      if (dayRouteData && dayRouteData.summary) {
        summaryHtml = `
          <span>${slots.length} Stops</span>
          <span>·</span>
          <span>${dayRouteData.summary.totalDistance}</span>
          <span>·</span>
          <span>${String(dayRouteData.summary.totalDuration || '').startsWith('~') ? dayRouteData.summary.totalDuration : '~' + dayRouteData.summary.totalDuration}</span>
        `;
      }
      this._lastStatsHtml = summaryHtml;
      statsEl.innerHTML = this._routingPaused ? `<span>Routing paused</span>` : summaryHtml;
    }

    if (legsBar) {
      if (dayRouteData && dayRouteData.segments && dayRouteData.segments.length > 0) {
        legsBar.innerHTML = `
          <div class="legs-nav-container">
            <button type="button" class="leg-pill-btn reset-btn active" id="leg-btn-all" onclick="voyAgentApp.map.resetHighlight(true)" title="View full day route overview">
              <span class="leg-mode-icon">${window.VoyAgentIcons ? window.VoyAgentIcons.get('refresh-cw', { size: 11 }) : ''}</span>
              <span>All Legs</span>
            </button>
            <div class="legs-nav-divider"></div>
            <div class="legs-scroll-track">
              ${dayRouteData.segments.map((seg, i) => {
                const segKey = `${seg.fromId}_${seg.toId}`;
                let iconKey = 'navigation';
                if (seg.mode === 'walking') iconKey = 'footprints';
                else if (seg.mode === 'transit') iconKey = 'train';
                else if (seg.mode === 'boat') iconKey = 'ship';
                const modeIconSvg = window.VoyAgentIcons ? window.VoyAgentIcons.get(iconKey, { size: 11 }) : '';
                return `
                  <button type="button" class="leg-pill-btn" id="leg-btn-${segKey}" onclick="voyAgentApp.map.highlightSegment('${seg.fromId}', '${seg.toId}', true)">
                    <span class="leg-mode-icon">${modeIconSvg}</span>
                    <span class="leg-name">${i + 1}-${i + 2}</span>
                    <span class="leg-metric">${seg.distanceKm}km</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        `;
        legsBar.style.display = "flex";
      } else {
        legsBar.innerHTML = "";
        legsBar.style.display = "none";
      }
    }
  }

  setRoutingPaused(paused) {
    this._routingPaused = Boolean(paused);
    const mapView = document.getElementById("map-view-container");
    if (mapView) mapView.classList.toggle("is-routing-paused", this._routingPaused);
    const legsBar = document.getElementById("map-bottom-legs-bar");
    if (legsBar) legsBar.inert = this._routingPaused;
    const statsEl = document.getElementById("map-route-stats");
    if (statsEl) {
      if (this._routingPaused) {
        statsEl.innerHTML = `<span>Routing paused</span>`;
      } else if (this._lastStatsHtml) {
        statsEl.innerHTML = this._lastStatsHtml;
      }
    }
  }

  highlightSegment(fromId, toId, flyToBounds = true) {
    if (this._routingPaused) {
      if (window.voyAgentApp && typeof window.voyAgentApp.showToast === "function") {
        window.voyAgentApp.showToast("Live Routing is paused — resume it to highlight road legs.", "info", {
          label: "Resume",
          onClick: "voyAgentApp.resumeAgentTool('routing')"
        });
      }
      return;
    }
    const segKey = `${fromId}_${toId}`;
    const target = this.segmentLayers.get(segKey);
    if (!target) return;

    // Reset previous highlight
    this.resetHighlight(false);
    this.activeHighlightedKey = segKey;

    // Highlight target polyline with gold/cyan electric glow
    target.casing.setStyle({
      color: '#f59e0b',
      weight: 10,
      opacity: 0.85
    });
    target.core.setStyle({
      color: '#ffffff',
      weight: 6,
      opacity: 1
    });

    // Dim other segments slightly for spotlight contrast
    this.segmentLayers.forEach((layer, key) => {
      if (key !== segKey) {
        layer.casing.setStyle({ opacity: 0.15 });
        layer.core.setStyle({ opacity: 0.3 });
      }
    });

    // Highlight leg button in bottom bar
    document.querySelectorAll(".leg-pill-btn").forEach(btn => btn.classList.remove("active"));
    const activeBtn = document.getElementById(`leg-btn-${segKey}`);
    if (activeBtn) {
      activeBtn.classList.add("active");
      if (typeof activeBtn.scrollIntoView === 'function') {
        activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      }
    }

    // Fly camera to road bounds
    if (flyToBounds && target.core) {
      this.map.flyToBounds(target.core.getBounds().pad(0.35), {
        duration: 0.9,
        easeLinearity: 0.25
      });
      if (target.hitArea) target.hitArea.openTooltip();
    }
  }

  resetHighlight(refitAll = false) {
    this.activeHighlightedKey = null;

    this.segmentLayers.forEach((layer) => {
      layer.casing.setStyle({
        color: layer.defaultCasingColor,
        weight: layer.defaultCoreWeight + 4,
        opacity: 0.8
      });
      layer.core.setStyle({
        color: layer.defaultCoreColor,
        weight: layer.defaultCoreWeight,
        opacity: 0.95
      });
      if (layer.hitArea) layer.hitArea.closeTooltip();
    });

    document.querySelectorAll(".leg-pill-btn").forEach(btn => btn.classList.remove("active"));
    const allBtn = document.getElementById("leg-btn-all");
    if (allBtn) allBtn.classList.add("active");

    if (refitAll && this.markersGroup && this.markersGroup.getLayers().length > 0) {
      this.map.fitBounds(this.markersGroup.getBounds().pad(0.2), {
        animate: true,
        duration: 0.8
      });
    }
  }

  focusSlot(slotId, coords) {
    if (!this.map || !coords) return;
    this.map.flyTo(coords, 15, { duration: 1.2 });

    const marker = this.markersMap.get(slotId);
    if (marker) {
      setTimeout(() => marker.openPopup(), 450);
    }
  }
}

window.VoyAgentMap = VoyAgentMap;
