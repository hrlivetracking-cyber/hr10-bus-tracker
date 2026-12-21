/**
 * Exact Ground-Truth 196-Point Main-Road Geometry Engine + 3-Zone Alert Classifier
 * Zones for Bell Update Sheet:
 *   1. 'terminal'  : Within 450m of Sonipat Bus Stand OR Khanpur Kalan Stand
 *   2. 'route'     : Within 250m of HR10 main road (en-route)
 *   3. 'off_route' : Away from bus route -> "You are not near the bus route"
 */
window.HR10_GEOGUARD = (function () {
  const R_EARTH = 6371000;

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad;
    const dLng = (lng2 - lng1) * toRad;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R_EARTH * Math.asin(Math.sqrt(a));
  }

  function computePolylineMeters(coords) {
    let total = 0;
    for (let i = 1; i < coords.length; i++) {
      total += haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
    }
    return total;
  }

  function projectToSegment(lat, lng, a, b) {
    const cosLat = Math.cos(lat * Math.PI / 180);
    const px = lng * 111320 * cosLat;
    const py = lat * 110540;
    const ax = a[0] * 111320 * cosLat;
    const ay = a[1] * 110540;
    const bx = b[0] * 111320 * cosLat;
    const by = b[1] * 110540;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    }
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    return {
      distM: Math.hypot(px - projX, py - projY),
      alongM: t * Math.sqrt(lenSq),
      segLenM: Math.sqrt(lenSq),
      lng: a[0] + t * (b[0] - a[0]),
      lat: a[1] + t * (b[1] - a[1])
    };
  }

  function getVerifiedRoadCoords(config) {
    return (config && config.verified_road_path) ? config.verified_road_path : [];
  }

  function computeBearingDeg(lat1, lng1, lat2, lng2) {
    const toRad = Math.PI / 180;
    const toDeg = 180 / Math.PI;
    const phi1 = lat1 * toRad;
    const phi2 = lat2 * toRad;
    const dLam = (lng2 - lng1) * toRad;
    const y = Math.sin(dLam) * Math.cos(phi2);
    const x = Math.cos(phi1) * Math.sin(phi2) -
      Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
    return (Math.atan2(y, x) * toDeg + 360) % 360;
  }

  function interpolateAlongPolyline(coords, ratio) {
    if (!coords || coords.length < 2) return null;
    const clamped = Math.max(0, Math.min(1, ratio));
    const totalM = computePolylineMeters(coords);
    const targetM = clamped * totalM;
    let acc = 0;
    for (let i = 1; i < coords.length; i++) {
      const segM = haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
      if (acc + segM >= targetM && segM > 0) {
        const t = (targetM - acc) / segM;
        return {
          lng: coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]),
          lat: coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1]),
          bearingDeg: computeBearingDeg(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
        };
      }
      acc += segM;
    }
    const prev = coords[coords.length - 2];
    const last = coords[coords.length - 1];
    return {
      lng: last[0],
      lat: last[1],
      bearingDeg: computeBearingDeg(prev[1], prev[0], last[1], last[0])
    };
  }

  function detectStartingTerminal(lat, lng, config) {
    const maxTermM = (config.route_stats && config.route_stats.terminal_corridor_m) || 450;
    const terminals = config.terminals || {
      sonipat_bus_stand: {
        id: 'sonipat_bus_stand',
        name: 'Sonipat Bus Stand',
        direction_id: 'sonipat_to_khanpur',
        points: [{ lat: 28.99643, lng: 77.02378 }, { lat: 28.99654, lng: 77.02783 }]
      },
      khanpur_kalan: {
        id: 'khanpur_kalan',
        name: 'Khanpur Kalan Stand',
        direction_id: 'khanpur_to_sonipat',
        points: [{ lat: 29.15355, lng: 76.80238 }, { lat: 29.16379, lng: 76.78991 }]
      }
    };

    let matched = null;
    let bestD = Infinity;
    Object.values(terminals).forEach(function (term) {
      (term.points || []).forEach(function (pt) {
        const d = haversineMeters(lat, lng, pt.lat, pt.lng);
        if (d <= maxTermM && d < bestD) {
          bestD = d;
          matched = {
            id: term.id,
            name: term.name,
            direction_id: term.direction_id,
            distanceM: Math.round(d),
            lat: pt.lat,
            lng: pt.lng
          };
        }
      });
    });
    return matched;
  }

  // Explicit Vector Projection (Map Snapping) onto nearest HR10 road polyline segment
  function snapToRoadPolyline(lat, lng, config) {
    const coords = getVerifiedRoadCoords(config);
    if (!coords || coords.length < 2) return null;
    let minDistM = Infinity;
    let bestProgressM = 0;
    let snapped = { lat: lat, lng: lng };
    let bestBearing = 0;
    let cumM = 0;

    for (let i = 0; i < coords.length - 1; i++) {
      const res = projectToSegment(lat, lng, coords[i], coords[i + 1]);
      if (res.distM < minDistM) {
        minDistM = res.distM;
        bestProgressM = cumM + res.alongM;
        snapped = { lat: res.lat, lng: res.lng };
        bestBearing = computeBearingDeg(coords[i][1], coords[i][0], coords[i + 1][1], coords[i + 1][0]);
      }
      cumM += res.segLenM;
    }

    const totalKm = (config && config.route_stats && config.route_stats.approx_distance_km) || 34;
    const maxRoadM = (config && config.route_stats && config.route_stats.main_road_corridor_m) || 120;
    const ratio = cumM > 0 ? Math.max(0, Math.min(1, bestProgressM / cumM)) : 0;

    return {
      lat: Number(snapped.lat.toFixed(5)),
      lng: Number(snapped.lng.toFixed(5)),
      distM: Math.round(minDistM),
      progressKm: Number((ratio * totalKm).toFixed(2)),
      ratio: ratio,
      bearingDeg: Math.round(bestBearing),
      onMainRoad: minDistM <= maxRoadM
    };
  }

  function projectOntoPath(lat, lng, coords) {
    let minDistM = Infinity;
    let bestProgressM = 0;
    let snapped = { lat: lat, lng: lng };
    let cumM = 0;
    for (let i = 0; i < coords.length - 1; i++) {
      const res = projectToSegment(lat, lng, coords[i], coords[i + 1]);
      if (res.distM < minDistM) {
        minDistM = res.distM;
        bestProgressM = cumM + res.alongM;
        snapped = { lat: res.lat, lng: res.lng };
      }
      cumM += res.segLenM;
    }
    return { minDistM: minDistM, bestProgressM: bestProgressM, cumM: cumM, snapped: snapped };
  }

  function analyzePointOnRoute(lat, lng, config) {
    const coords = getVerifiedRoadCoords(config);
    let best = projectOntoPath(lat, lng, coords);
    let matchedVariantId = 'main';
    let matchedRouteLabel = 'HR10 Main Road';
    const altRoutes = (config && Array.isArray(config.alternate_routes)) ? config.alternate_routes : [];
    altRoutes.forEach(function (rt) {
      if (!rt || !Array.isArray(rt.coords) || rt.coords.length < 2) return;
      const cand = projectOntoPath(lat, lng, rt.coords);
      if (cand.minDistM < best.minDistM) {
        best = cand;
        matchedVariantId = rt.variant_id || 'main';
        matchedRouteLabel = rt.label ? (rt.label + ' Road') : 'HR10 Alternate Road';
      }
    });
    const minDistM = best.minDistM;
    const bestProgressM = best.bestProgressM;
    const cumM = best.cumM;
    const snapped = best.snapped;

    let nearestStop = null;
    let nearestStopDistM = Infinity;
    (config.stops || []).forEach(function (s) {
      if (!s.coordinates) return;
      const d = haversineMeters(lat, lng, s.coordinates.lat, s.coordinates.lng);
      if (d < nearestStopDistM) {
        nearestStopDistM = d;
        nearestStop = s;
      }
    });

    if (matchedVariantId !== 'main' && nearestStopDistM > 3000) {
      nearestStop = { id: '', name: matchedRouteLabel };
    }

    const maxRoadM = (config.route_stats && config.route_stats.main_road_corridor_m) || 120;
    const maxAlertRouteM = (config.route_stats && config.route_stats.alert_route_corridor_m) || 250;
    const totalKm = (config.route_stats && config.route_stats.approx_distance_km) || 34;
    const progressKm = cumM > 0 ? Number(((bestProgressM / cumM) * totalKm).toFixed(2)) : 0;

    const terminalMatch = detectStartingTerminal(lat, lng, config);
    let alertZone = 'off_route';
    if (terminalMatch) {
      alertZone = 'terminal';
    } else if (minDistM <= maxAlertRouteM) {
      alertZone = 'route';
    }

    return {
      onMainRoad: minDistM <= maxRoadM,
      matchedVariantId: matchedVariantId,
      alertZone: alertZone,
      terminal: terminalMatch,
      nearRouteForAlert: alertZone !== 'off_route',
      distanceFromRoadM: Math.round(minDistM),
      progressKm: progressKm,
      snappedLat: terminalMatch ? terminalMatch.lat : Number(snapped.lat.toFixed(5)),
      snappedLng: terminalMatch ? terminalMatch.lng : Number(snapped.lng.toFixed(5)),
      nearestStop: nearestStop,
      nearestStopDistM: Math.round(nearestStopDistM)
    };
  }

  function detectDirection(p1, p2) {
    if (!p1 || !p2) return null;
    const deltaKm = p2.progressKm - p1.progressKm;
    if (deltaKm >= 0.03) return 'sonipat_to_khanpur';
    if (deltaKm <= -0.03) return 'khanpur_to_sonipat';
    return null;
  }

  return {
    haversineMeters,
    computeBearingDeg,
    computePolylineMeters,
    getVerifiedRoadCoords,
    interpolateAlongPolyline,
    snapToRoadPolyline,
    analyzePointOnRoute,
    detectDirection
  };
})();
