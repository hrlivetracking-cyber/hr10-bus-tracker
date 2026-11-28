/* Complete 40-Bus Timetable, Stop Ordering, Multi-Bus Possibility & Location-Time Bus Matcher */
window.HR10_ENGINE = (function () {
  function timeToMinutes(hhmm) {
    const parts = hhmm.split(':').map(Number);
    return parts[0] * 60 + parts[1];
  }

  function minutesToTime(totalMin) {
    const normalized = ((totalMin % 1440) + 1440) % 1440;
    const h = Math.floor(normalized / 60);
    const m = normalized % 60;
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return String(h12).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ' ' + ampm;
  }

  function getOrderedStops(config, directionId, variantId) {
    const field = directionId === 'sonipat_to_khanpur'
      ? 'order_sonipat_to_khanpur'
      : 'order_khanpur_to_sonipat';
    let stops = config.stops.slice();
    if (variantId && variantId !== 'all' && config.route_variants) {
      const v = config.route_variants.find(item => item.variant_id === variantId);
      if (v && v.stop_ids && v.stop_ids.length) {
        stops = stops.filter(s => v.stop_ids.indexOf(s.id) !== -1);
      }
    }
    return stops.sort((a, b) => a[field] - b[field]);
  }

  function getTripsByDirection(config, directionId, variantFilter) {
    let list = (config.scheduled_trips || []).filter(t => t.direction_id === directionId);
    if (variantFilter && variantFilter !== 'all') {
      const filtered = list.filter(t => t.variant_id === variantFilter);
      if (filtered.length) list = filtered;
    }
    return list.sort((a, b) => timeToMinutes(a.departure_time) - timeToMinutes(b.departure_time));
  }

  function getActiveAndNextTrip(config, directionId, variantFilter) {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const duration = (config.route_stats && config.route_stats.approx_bus_duration_min) || 62;
    const trips = getTripsByDirection(config, directionId, variantFilter);

    const runningTrips = [];
    for (let i = 0; i < trips.length; i++) {
      const dep = timeToMinutes(trips[i].departure_time);
      if (nowMin >= dep && nowMin <= dep + duration) {
        const elapsed = nowMin - dep;
        runningTrips.push({
          trip: trips[i],
          elapsedMin: elapsed,
          progressRatio: Math.max(0, Math.min(1, elapsed / duration))
        });
      }
    }

    const latestRunning = runningTrips.length ? runningTrips[runningTrips.length - 1] : null;
    const next = trips.find(t => timeToMinutes(t.departure_time) > nowMin) || trips[0] || null;
    const isTomorrow = !!(next && timeToMinutes(next.departure_time) <= nowMin);

    return {
      running: latestRunning ? latestRunning.trip : null,
      runningTrips: runningTrips,
      next: next,
      isTomorrow: isTomorrow,
      nowMin: nowMin,
      runningElapsed: latestRunning ? latestRunning.elapsedMin : -1,
      progressRatio: latestRunning ? latestRunning.progressRatio : -1
    };
  }

  const PURKHAS_CORRIDOR_VARIANTS = {
    via_sekhpura: true,
    via_purkhas_direct: true,
    via_bajana_purkhas: true
  };

  // Returns ALL currently active scheduled (possible) buses traveling along the HR10 Purkhas main corridor
  function getPossibilityBuses(config, variantFilter, opts) {
    const vFilter = variantFilter || 'all';
    const corridorOnly = !opts || opts.mainCorridorOnly !== false;
    const dirs = ['sonipat_to_khanpur', 'khanpur_to_sonipat'];
    const results = [];

    dirs.forEach(function (dirId) {
      const info = getActiveAndNextTrip(config, dirId, vFilter);
      const stops = getOrderedStops(config, dirId, vFilter);

      info.runningTrips.forEach(function (entry) {
        if (corridorOnly && !PURKHAS_CORRIDOR_VARIANTS[entry.trip.variant_id]) return;
        let estStop = stops[0];
        let bestDiff = Infinity;
        stops.forEach(function (s) {
          const off = getStopEtaOffset(s, dirId);
          const diff = Math.abs(entry.elapsedMin - off);
          if (diff < bestDiff) {
            bestDiff = diff;
            estStop = s;
          }
        });

        const mapRatio = dirId === 'sonipat_to_khanpur'
          ? entry.progressRatio
          : (1 - entry.progressRatio);

        results.push({
          directionId: dirId,
          trip: entry.trip,
          estStop: estStop,
          mapRatio: mapRatio,
          elapsedMin: entry.elapsedMin
        });
      });
    });

    // Sort newest departures first
    return results.sort(function (a, b) {
      return a.elapsedMin - b.elapsedMin;
    });
  }

  function getPossibilityBus(config, variantFilter) {
    const list = getPossibilityBuses(config, variantFilter);
    return list.length ? list[0] : null;
  }

  function matchBusAtStopNow(config, stop, directionId) {
    if (!stop) return null;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const offset = getStopEtaOffset(stop, directionId);
    const trips = getTripsByDirection(config, directionId, 'all');

    let bestTrip = null;
    let bestDiff = Infinity;
    trips.forEach(function (t) {
      const expectedAtStop = timeToMinutes(t.departure_time) + offset;
      const diff = Math.abs(nowMin - expectedAtStop);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestTrip = t;
      }
    });

    if (!bestTrip) return null;
    const depStr = minutesToTime(timeToMinutes(bestTrip.departure_time));
    const dirShort = directionId === 'sonipat_to_khanpur' ? 'Sonipat to Khanpur' : 'Khanpur to Sonipat';
    return {
      trip: bestTrip,
      diffMin: bestDiff,
      label: depStr + ' Bus (' + dirShort + ' - ' + bestTrip.variant_label + ')'
    };
  }

  function getStopEtaOffset(stop, directionId) {
    return directionId === 'sonipat_to_khanpur'
      ? stop.eta_offset_from_sonipat_min
      : stop.eta_offset_from_khanpur_min;
  }

  function getStopKm(stop, directionId) {
    return directionId === 'sonipat_to_khanpur'
      ? stop.km_from_sonipat
      : stop.km_from_khanpur;
  }

  function getVariantBadgeClass(variantId) {
    if (variantId === 'via_sekhpura') return 'teal';
    if (variantId === 'via_purkhas_direct') return 'purple';
    if (variantId === 'via_bajana_purkhas') return 'amber';
    return 'slate';
  }

  return {
    timeToMinutes,
    minutesToTime,
    getOrderedStops,
    getTripsByDirection,
    getActiveAndNextTrip,
    getPossibilityBuses,
    getPossibilityBus,
    matchBusAtStopNow,
    getStopEtaOffset,
    getStopKm,
    getVariantBadgeClass
  };
})();
