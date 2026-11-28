# HR10 Transit v13 — MapLibre Marker Position Fix + Accurate Corridor Multi-Bus Zones

## Fix in v13
1. **Fixed All Possible Zones Piling Up at Top-Left `(0, 0)` on Map (`index.html` & `map.html`)**:
   - **Root cause:** MapLibre GL JS positions markers using inline `transform: translate(x, y)` on the root marker element. Putting a CSS `transform: scale(...)` animation directly on `.bus-orb.possible` overrode MapLibre's `translate(x, y)` and moved every possible bus glow to `(0, 0)`.
   - **Fix:** Removed `position: relative` and CSS `transform` animations from all MapLibre marker root elements (`.bus-orb`, `.bus-orb.possible`, `.alert-map-pin`), moved the soft radial glow & pulse animations strictly onto inner child spans (`.bus-orb-zone-core`, `.bus-orb-zone-wave`), and added explicit `anchor: 'center'`.
2. **100% Map-to-Timeline Parity (Purkhas Main Corridor Filter)**:
   - Only buses actually traveling along the drawn 34 km HR10 Purkhas corridor (`Via Sekhpura`, `Via Purkhas`, `Via Bajana-Purkhas`) are plotted on the Purkhas road map and `stops.html` timeline — buses on alternate highways (`Via Ganaur`, `Via Barwasni`, `Via Juan-Rolad`) remain listed in `timetable.html` without falsely showing on the Purkhas road.
3. **Live 30-Second Zone Movement**:
   - Glowing amber zones automatically recalculate and glide along the road every 30 seconds while the screen is open.
