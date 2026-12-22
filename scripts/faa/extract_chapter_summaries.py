"""Generate and validate quick-reference chapter summaries for FAA IR and CPL Test Guides.

Derived directly from:
  - IR:  pdf-instrument-rating-faa-airmen-knowledge-testguide_compress_2.pdf (11 chapters)
  - CPL: Commercial Airmen Knowledge Test Guide 2021 -by MaxAI.pdf (8 active chapters)

Outputs:
  - public/question-bank/faa/ir_chapter_summaries.json
  - public/question-bank/faa/cpl_chapter_summaries.json

Usage:
  python scripts/faa/extract_chapter_summaries.py
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "question-bank" / "faa"

IR_SOURCE = "pdf-instrument-rating-faa-airmen-knowledge-testguide_compress_2.pdf"
CPL_SOURCE = "Commercial Airmen Knowledge Test Guide 2021 -by MaxAI.pdf"

IR_SUMMARIES: dict = {
    "mode": "ir",
    "source": IR_SOURCE,
    "chapters": {
        "1": {
            "title": "Building Professional Experience",
            "overview": (
                "Covers instrument/commercial training pathways, aeronautical decision-making, "
                "and advanced human factors such as spatial disorientation, optical illusions, and hypoxia."
            ),
            "keyPoints": [
                "The vestibular system (semicircular canals and otolith organs) provides false attitude cues without outside visual references.",
                "Common vestibular illusions include the leans, Coriolis illusion, graveyard spin/spiral, somatogravic illusion, and inversion illusion.",
                "To recover from spatial disorientation, rely exclusively on flight instruments and ignore misleading bodily sensations.",
                "Visual illusions on approach include sloping terrain/runways (upsloping looks steeper, making you fly too low) and narrow/wide runways.",
                "Night vision relies on rods (peripheral vision), which require about 30 minutes for dark adaptation; avoid bright white light.",
                "Hypoxic hypoxia increases with altitude and degrades night vision first (noticeable as low as 5,000 ft MSL)."
            ],
            "formulasOrRules": [
                "IMSAFE checklist: Illness, Medication, Stress, Alcohol (8 hrs bottle-to-throttle, <0.04% BAC), Fatigue, Emotion",
                "DECIDE model: Detect, Estimate, Choose, Identify, Do, Evaluate",
                "Upsloping runway = illusion of being TOO HIGH (causes pilot to fly a low approach); downsloping = TOO LOW",
                "Wide runway = illusion of being TOO LOW; narrow runway = illusion of being TOO HIGH"
            ],
            "examTraps": [
                "Confusing the leans (most common illusion) with the Coriolis illusion (sudden head movement during a prolonged turn).",
                "Mixing up runway width/slope illusions: always picture the runway shrinking to a point if you are too high.",
                "Forgetting that carbon monoxide poisoning (hypemic hypoxia) binds to hemoglobin ~200x more tightly than oxygen."
            ]
        },
        "2": {
            "title": "Principles of Instrument Flight",
            "overview": (
                "Explains gyroscopic, pitot-static, and magnetic compass instruments, attitude instrument flying "
                "scan techniques, and radio navigation systems including VOR, ADF, DME, and GPS."
            ),
            "keyPoints": [
                "Gyroscopic instruments operate on rigidity in space and precession; vacuum pumps typically drive AI/HI while electricity powers the turn coordinator.",
                "Allow vacuum gyros ~5 minutes to spin up during taxi; verify attitude indicator horizon bar tilts no more than 5 degrees in taxi turns.",
                "Standard-rate turn is 3 deg/sec (360 degrees in 2 minutes); faster airspeed requires a steeper bank angle and produces a larger turn radius.",
                "Pitot-static blockages: blocked pitot tube + drain hole makes the airspeed indicator act like an altimeter; blocked static port freezes the altimeter.",
                "Magnetic compass errors include variation, deviation, dip, ANDS (acceleration north/deceleration south), and UNOS (undershoot north/overshoot south).",
                "HSI combines heading indicator and VOR/LOC CDI and eliminates reverse sensing when tuned to a VOR; each CDI dot = 2 deg (VOR) or 0.5 deg (LOC)."
            ],
            "formulasOrRules": [
                "ANDS: Accelerate North, Decelerate South (on E/W headings in Northern Hemisphere)",
                "UNOS: Undershoot North, Overshoot South (lead/lag during turns in Northern Hemisphere)",
                "Standard-rate turn bank angle rule of thumb: (TAS / 10) + 7 (or half of TAS in 10s + 7)",
                "VOR accuracy checks (14 CFR 91.171): VOT (+/-4 deg), ground checkpoint (+/-4 deg), airborne (+/-6 deg), dual VOR (+/-4 deg) - every 30 days",
                "VOR service volumes (legacy): Terminal 25 NM, Low 40 NM, High 130 NM (above 18,000 ft MSL)"
            ],
            "examTraps": [
                "Assuming a blocked static port always reads high: it freezes at the altitude of blockage (climbing above it makes ASI read LOW, descending makes it read HIGH).",
                "Applying reverse-sensing rules to an HSI on a VOR - an HSI never reverse senses on a VOR (only on a localizer back course if set to the front course).",
                "Remembering only the pitch/bank scan without noting that attitude indicator acceleration causes a false climb indication."
            ]
        },
        "3": {
            "title": "The Flight Environment",
            "overview": (
                "Reviews airport markings, lighting systems, airspace classes, ATC services, radar/ADS-B, "
                "and how to read, copy, and comply with IFR clearances."
            ),
            "keyPoints": [
                "Precision instrument runways show touchdown zone markings in 500-ft increments; aiming point bars sit ~1,000 ft from the landing threshold.",
                "Runway hold-short lines have two solid yellow lines on the hold side and two dashed yellow lines nearest the runway; ILS critical area lines resemble a ladder.",
                "Approach light systems extend 2,400-3,000 ft (precision) or 1,400-1,500 ft (nonprecision); REILs are flashing white strobes on each side of the threshold.",
                "Runway centerline lights (RCLS) are white until 3,000 ft remaining, alternating red/white from 3,000 to 1,000 ft, and all red for the last 1,000 ft.",
                "Runway edge lights (HIRL/MIRL) replace white with amber on the last 2,000 ft (or half the runway, whichever is less) on instrument runways.",
                "Mandatory instruction signs have white lettering on a red background; location signs have yellow lettering on a black background."
            ],
            "formulasOrRules": [
                "Two-bar VASI: 3 deg glidepath, visible 3-5 NM day / 20 NM night; 3-bar VASI upper path is ~0.25 deg steeper",
                "Clearance limit mnemonic CRAFT: Clearance limit, Route, Altitude, Frequency, Transponder",
                "Readback requirement: always read back hold-short instructions, runway assignments, and altitude/heading restrictions",
                "Mandatory IFR position reports (non-radar): MARVELOUS VFR C500 (compulsory reporting points = solid triangles)"
            ],
            "examTraps": [
                "Mixing up the solid vs. dashed side of runway hold-short markings (always stop before the SOLID lines when entering).",
                "Forgetting that on a displaced threshold, the area before the threshold is usable for taxi, takeoff, and rollout - not landing.",
                "Confusing runway edge caution zone (last 2,000 ft amber) with centerline lights (last 3,000 ft red/white, last 1,000 ft red)."
            ]
        },
        "4": {
            "title": "Departure",
            "overview": (
                "Covers instrument Departure Procedures (DPs/SIDs and ODPs), chart symbology, "
                "climb gradient calculations, and pilot-nav vs. vector departure procedures."
            ),
            "keyPoints": [
                "DPs simplify complex clearances, reduce frequency congestion, and ensure obstacle clearance during transition from airport to enroute.",
                "To accept a DP in a clearance or file one, you must possess the chart or textual description; write 'NO DP' in remarks to decline.",
                "Pilot-nav DPs require navigating along charted routes with minimal ATC input; vector DPs rely on ATC headings after takeoff.",
                "Standard IFR climb gradient is at least 200 ft/NM (assuming crossing DER at 35 ft AGL and climbing to 400 ft AGL before turning).",
                "Most DPs are NOT drawn to scale; transition routes are shown as dashed lines on Jeppesen charts and light solid lines on NOS/FAA charts.",
                "If instructed to maintain runway heading, fly the magnetic heading of the runway centerline - do not drift-correct for wind."
            ],
            "formulasOrRules": [
                "Minimum climb rate (FPM) = (Climb Gradient in ft/NM) x (Groundspeed in kt / 60)",
                "Standard IFR climb gradient = 200 ft/NM (e.g., at 90 kt GS -> 300 FPM; at 120 kt GS -> 400 FPM)",
                "Diverse Departure Obstacle Clearance: cross DER >= 35 ft AGL, climb to >= 400 ft AGL before turning, >= 200 ft/NM",
                "Computer ID format in flight plan: <DP Name>.<Transition> (e.g., DAWNN1.IIU)"
            ],
            "examTraps": [
                "Forgetting to convert climb gradient from ft/NM to FPM using groundspeed (NOT indicated airspeed).",
                "Applying a wind-drift correction when cleared to 'fly runway heading' (maintain runway magnetic heading; fly course only when told 'track').",
                "Assuming 'NO DP' prevents ATC from assigning an ODP - obstacle departure procedures may still be required for safety."
            ]
        },
        "5": {
            "title": "Enroute",
            "overview": (
                "Covers low- and high-altitude enroute charts, Victor airways vs. jet routes, "
                "minimum IFR altitudes, changeover points, and holding pattern entries and timing."
            ),
            "keyPoints": [
                "Victor airways lie below 18,000 ft MSL (Class E, 1,200 ft AGL to 17,999 ft MSL); Jet routes are at/above 18,000 ft MSL (Class A).",
                "Airways are 8 NM wide (4 NM each side) within 51 NM of a VOR, then diverge outward at 4.5 deg from the navaid centerline.",
                "MEA guarantees obstacle clearance AND nav signal reception; MOCA guarantees obstacle clearance along the segment and nav signal within 22 NM only.",
                "MRA ensures off-course navaid reception for an intersection; MCA is the minimum altitude required when crossing a fix toward higher terrain; MAA prevents dual-VOR interference.",
                "Changeover points (COPs) mark where nav signals switch when usable range is not symmetric to the midpoint; compulsory reporting points are filled triangles.",
                "Standard holding patterns use right turns, 1-minute inbound legs at/below 14,000 ft MSL, and 1.5-minute inbound legs above 14,000 ft MSL."
            ],
            "formulasOrRules": [
                "Non-mountainous IFR obstacle clearance: 1,000 ft within 4 NM; mountainous: 2,000 ft within 4 NM (14 CFR 91.177)",
                "Holding entry sectors: Direct (180 deg), Teardrop (70 deg), Parallel (110 deg) - adjust for wind on inbound leg",
                "Max holding airspeeds: <=6,000 ft MSL: 200 KIAS | 6,001-14,000 ft MSL: 230 KIAS | >14,000 ft MSL: 265 KIAS",
                "Hemispheric IFR cruising altitudes: 000-179 deg = ODD thousands; 180-359 deg = EVEN thousands (magnetic course)"
            ],
            "examTraps": [
                "Confusing MOCA (22 NM nav coverage, marked with *) with MEA (full-segment nav coverage).",
                "Starting the climb at a fix with an MCA instead of reaching the MCA BEFORE crossing the fix.",
                "Using 1.5-minute inbound legs at 14,000 ft MSL (1.5 min begins ABOVE 14,000 ft MSL; at 14,000 ft it is still 1 minute)."
            ]
        },
        "6": {
            "title": "Arrival",
            "overview": (
                "Explains Standard Terminal Arrival Routes (STARs), transition vs. common arrival routing, "
                "chart symbology, and descent/clearance expectations entering terminal airspace."
            ),
            "keyPoints": [
                "STARs provide a standardized transition from the enroute structure to the terminal area and simplify ATC clearances.",
                "You must have at least a textual description of a STAR in your possession to accept it (a graphic chart is preferred).",
                "Write 'NO STAR' in flight plan remarks if you do not want ATC to assign a STAR.",
                "A STAR is named for the fix or navaid where the common arrival route begins (where transitions join) and numbered sequentially upon revision.",
                "Arrival route segments are shown in bold/heavy lines while transition routes use lighter line weights.",
                "Altitudes on STARs are MSL and distances are in nautical miles; approach control frequencies appear in the chart corner."
            ],
            "formulasOrRules": [
                "Descend Via clearance: comply with ALL published lateral tracks AND vertical altitude/speed restrictions",
                "Expect to cross / Cross At restrictions: mandatory crossing altitudes unless canceled by ATC",
                "NAMING: e.g., BUJ.BUJ3 begins at BUJ VORTAC; prefixes list the feeder transition"
            ],
            "examTraps": [
                "Assuming a STAR begins at the transition navaid rather than the common fix where transitions merge (e.g., BUJ.BUJ3 begins at BUJ).",
                "Thinking you can fly an arrival purely on memory without possessing at least a textual description.",
                "Descending below a published STAR crossing restriction when cleared to 'descend via' before reaching the fix."
            ]
        },
        "7": {
            "title": "Approach",
            "overview": (
                "Covers Standard Instrument Approach Procedure (IAP) charts, the four approach segments, "
                "precision vs. nonprecision definitions, approach categories, and profile/plan view symbology."
            ),
            "keyPoints": [
                "IAPs have up to four segments: Initial (IAF to intermediate), Intermediate (align & configure), Final (FAF/glideslope to MAP/DA), and Missed Approach.",
                "Precision approaches (ILS, PAR) provide electronic vertical AND lateral guidance; nonprecision approaches (VOR, NDB, LOC, ASR) provide lateral only.",
                "If the glideslope fails during an ILS, it becomes a nonprecision approach and higher localizer (LOC) minimums apply.",
                "Feeder routes link the enroute structure to the IAF and show radial/bearing, distance, and minimum altitude.",
                "The plan view gives the overhead layout; the profile view shows vertical altitudes, stepdown fixes, glide slope angle, and MAP.",
                "Aircraft approach category (A-E) is based on 1.3 x Vso at maximum certificated landing weight."
            ],
            "formulasOrRules": [
                "Approach categories (Vref = 1.3 Vso): A (<91 kt), B (91-120 kt), C (121-140 kt), D (141-165 kt), E (>=166 kt)",
                "3-deg glideslope descent rate rule of thumb: Groundspeed x 5 (e.g., 90 kt -> ~450 FPM; 120 kt -> ~600 FPM)",
                "Exact descent rate: FPM = GS (kt) x (gradient in ft/NM) / 60",
                "Visual Descent Point (VDP) height-to-distance: (HAT in ft) / 300 = NM from threshold (for 3-deg path)"
            ],
            "examTraps": [
                "Using actual landing weight or current approach speed to determine approach category instead of 1.3 Vso at max certificated landing weight.",
                "Confusing the Final Approach Fix (FAF, Maltese cross on nonprecision) with the lightning bolt (glideslope intercept on precision).",
                "Descending below MDA or continuing past DA without the required runway environment and flight visibility."
            ]
        },
        "8": {
            "title": "Instrument Approaches",
            "overview": (
                "Details execution procedures for VOR, NDB, ILS, GPS/RNAV, and LPV approaches, including "
                "course reversals (NoPT), circling approaches, visual references required to descend, and missed approaches."
            ),
            "keyPoints": [
                "A published procedure turn/course reversal is mandatory unless ATC vectors you, you are cleared straight-in, or the transition is marked 'NoPT'.",
                "On an on-airport VOR/NDB approach, the final approach fix is often the facility itself; complete the before-landing checklist before the FAF.",
                "On a nonprecision approach, reach MDA at/before the MAP and execute the missed approach immediately at the MAP if the runway is not in sight.",
                "On a precision (ILS) approach, localizer CDI sensitivity is ~4x tighter than VOR (full scale = 2.5 deg vs. 10 deg); glideslope full scale = 0.7 deg above/below.",
                "Do not descend below MDA/DA unless continuously in a position to make a normal landing, visibility >= published minimum, and one required visual cue is in sight (14 CFR 91.175).",
                "GPS/RNAV approaches offer LNAV (nonprecision), LNAV/VNAV, and LPV (precision-like WAAS vertical guidance down to ~200 ft HAT)."
            ],
            "formulasOrRules": [
                "14 CFR 91.175 descent below DA/MDA: normal descent + visibility + >=1 visual cue (approach lights only allow descent to 100 ft above TDZE unless red terminating bars/side row bars visible)",
                "Circling protection radii (old/standard): Cat A 1.3 NM, B 1.5 NM, C 1.7 NM, D 2.3 NM (revised TERPS scales with altitude)",
                "Localizer usable range: 18 NM within +/-10 deg of centerline; 10 NM within +/-35 deg",
                "Marker beacons: Outer (OM, blue, dashes, ~4-7 NM), Middle (MM, amber, dot-dash, ~3,500 ft), Inner (IM, white, dots, Cat II/III)"
            ],
            "examTraps": [
                "Flying a procedure turn or teardrop when the transition explicitly shows 'NoPT' (fly straight-in from the fix).",
                "Descending all the way to the runway with only the white approach lights in sight (you must stop at 100 ft above TDZE unless red bars are visible).",
                "Thinking you can climb early before reaching the MAP when going missed (climb immediately, wait until the MAP to start the missed approach turn)."
            ]
        },
        "9": {
            "title": "Meteorology",
            "overview": (
                "Reviews atmospheric circulation, stability, fronts, icing, thunderstorms, wind shear, "
                "printed weather products (METAR, TAF, PIREP, FB), graphic charts, and FSS/AWC briefing sources."
            ),
            "keyPoints": [
                "Most weather occurs in the troposphere (avg. mid-latitude height 36,000-37,000 ft); the tropopause acts as a vertical lid trapping moisture.",
                "Northern Hemisphere wind flows clockwise/outward from highs and counterclockwise/inward toward lows; friction near the surface turns wind across isobars.",
                "Ice pellets indicate freezing rain above your altitude; wet snow indicates temperatures above freezing aloft; virga is rain evaporating before reaching the ground.",
                "Thunderstorms need moisture, unstable air, and a lifting force; stages are cumulus (updrafts), mature (precipitation starts + violent drafts), and dissipating (downdrafts).",
                "Structural icing forms when visible moisture meets temperatures at/below 0 deg C; freezing rain produces severe clear ice quickly.",
                "METAR is hourly; SPECI is unscheduled for significant changes; TAF is valid for 24/30 hours within a 5 SM radius of the airport."
            ],
            "formulasOrRules": [
                "ISA sea-level standard: 15 deg C / 59 deg F and 29.92 inHg (1013.2 hPa); lapse rate = -2 deg C per 1,000 ft",
                "Adiabatic lapse rates: Dry (unsaturated) = 3 deg C/1,000 ft; Moist (saturated) = 1.1-2.8 deg C/1,000 ft (avg ~1.5 deg C)",
                "Cloud base estimate (AGL): ((Temp - Dewpoint in deg C) / 2.5) x 1,000 ft (or deg F / 4.4 x 1,000)",
                "Altimeter error: 'High to Low, Look Out Below' (colder/lower pressure -> true altitude is lower than indicated)",
                "AIRMETs (6 hrs): Sierra (IFR/mtn obscuration), Tango (turbulence/LLWS), Zulu (icing)"
            ],
            "examTraps": [
                "Confusing ice pellets (freezing rain aloft - climb into warmer air or descend/divert) with hail (thunderstorm updrafts).",
                "Forgetting that low-level wind shear (LLWS) and microbursts are associated with temperature inversions, fronts, and thunderstorms.",
                "Reading TAF winds as magnetic - ALL written winds (METAR/TAF/FB) are TRUE; spoken winds (ATIS/AWOS/Tower) are MAGNETIC."
            ]
        },
        "10": {
            "title": "IFR Flight Considerations",
            "overview": (
                "Covers IFR emergencies (MAYDAY/PAN-PAN, lost comms, instrument failures, minimum fuel), "
                "IFR risk management/decision-making, and flight planning including alternates and fuel reserves."
            ),
            "keyPoints": [
                "Distress = imminent danger (MAYDAY x3, squawk 7700); Urgency = timely but not immediate help (PAN-PAN x3); hijack = 7500; lost comms = 7600.",
                "Under 14 CFR 91.3, the PIC may deviate from any rule to meet an emergency and files a written report only if requested by the FAA.",
                "Minimum fuel advisory informs ATC you can accept little or no delay - it is NOT an emergency declaration or priority request.",
                "During an instrument failure, prioritize Aviate (fly), Navigate, Communicate; an ASR approach offers azimuth-only radar guidance.",
                "Report ANY malfunction of nav, approach, or comms equipment in controlled airspace under IFR immediately (include ID, equipment, impairment, assistance).",
                "In lost comms (91.185), continue in VFR conditions if encountered; in IMC, follow AVE-F for route and MEA for altitude."
            ],
            "formulasOrRules": [
                "Lost comms route (14 CFR 91.185) - AVE-F: Assigned, Vectored, Expected, Filed",
                "Lost comms altitude - MEA (highest of): Minimum enroute altitude, Expected, Assigned",
                "IFR alternate rule (1-2-3 rule, 14 CFR 91.169): within 1 hr before to 1 hr after ETA, forecast >= 2,000 ft ceiling AND >= 3 SM visibility",
                "Standard alternate weather minimums (if no non-standard published): Precision 600-2, Nonprecision 800-2",
                "IFR fuel reserve (14 CFR 91.167): Destination + Alternate (if required) + 45 minutes at normal cruise"
            ],
            "examTraps": [
                "Thinking declaring 'minimum fuel' automatically grants priority handling (you must declare an emergency for low fuel to get priority).",
                "Forgetting that the 1-2-3 alternate rule uses FORECAST weather from 1 hr before to 1 hr after ETA - not current METAR.",
                "Confusing destination 1-2-3 rule (2,000-3) with alternate airport filing minimums (600-2 precision / 800-2 nonprecision)."
            ]
        },
        "11": {
            "title": "Federal Aviation Regulations",
            "overview": (
                "Summarizes essential 14 CFR Part 61 (instrument rating requirements, currency, IPC, logging) "
                "and Part 91 (IFR equipment, flight plans, altimeter checks, altitudes, and operating rules)."
            ),
            "keyPoints": [
                "An instrument rating is required to fly under IFR, below VFR minimums, in Class A airspace, or to carry passengers for hire >50 NM or at night (new commercial pilot).",
                "IFR currency (14 CFR 61.57): within the preceding 6 calendar months, log 6 approaches, holding, and intercepting/tracking courses (actual/simulated/ATD).",
                "If currency lapses, you have a 6-month grace period to regain currency with a safety pilot, CFII, or simulator; after 12 months total, an IPC is required.",
                "Simulated instrument flight log entries MUST include location/type of each approach and the name of the safety pilot.",
                "Safety pilot must hold at least a Private Pilot certificate with appropriate category and class ratings and sit at a seat with dual controls.",
                "Required IFR equipment (91.205): GRABCARD - Generator/alternator, Radios/nav, Altimeter (sensitive), Ball (slip-skid), Clock, Attitude indicator, Rate-of-turn indicator, Directional gyro."
            ],
            "formulasOrRules": [
                "6-HITS (61.57): 6 approaches, Holding, Intercepting & Tracking courses (within 6 calendar months)",
                "GRABCARD (91.205(d)): IFR required equipment (plus all VFR day/night equipment)",
                "Altimeter/pitot-static & transponder inspections: every 24 calendar months (91.411 & 91.413)",
                "VOR operational check: every 30 days (91.171) - date, place, bearing error, signature",
                "Oxygen (91.211): Crew >12,500 ft for >30 min; Crew >14,000 ft always; All occupants >15,000 ft"
            ],
            "examTraps": [
                "Counting an IPC as optional after 12 months without currency - once past the 6-month grace period, a safety pilot CANNOT restore currency; you must pass an IPC.",
                "Thinking you can log actual instrument time when merely on an IFR flight plan in VMC (you may only log time controlled solely by reference to instruments).",
                "Mixing up the VOR check interval (30 days) with transponder/pitot-static/altimeter inspections (24 calendar months)."
            ]
        },
    },
}

CPL_SUMMARIES: dict = {
    "mode": "cpl",
    "source": CPL_SOURCE,
    "chapters": {
        "1": {
            "title": "Building Professional Experience",
            "overview": (
                "Covers Commercial Pilot eligibility, training, privileges and limitations (14 CFR Part 61), "
                "common carriage vs. private carriage, and aviation physiology including night vision and hypoxia."
            ),
            "keyPoints": [
                "Commercial Pilot eligibility: at least 18 years old, hold a Private Pilot certificate, read/speak/write/understand English, and meet Part 61 (250 hrs) or Part 141 requirements.",
                "Training includes 10 hours in a complex airplane (retractable gear, flaps, controllable-pitch prop/FADEC), turbine airplane, or Technically Advanced Airplane (TAA).",
                "Without an Instrument Rating, a Commercial Pilot is limited to carrying passengers for hire on day flights within 50 NM.",
                "Common carriage requires four elements: holding out, willingness to transport persons/property, from place to place, for compensation or hire (requires Part 119/135/121 certificate).",
                "Night vision uses rods (peripheral vision), requiring ~30 minutes for rhodopsin (visual purple) dark adaptation; dim cockpit lights to preserve adaptation.",
                "Medical/currency: 2nd-class medical lasts 12 calendar months for commercial privileges; flight review every 24 calendar months; night takeoff/landing currency (3 full-stop) every 90 days."
            ],
            "formulasOrRules": [
                "Complex airplane: Retractable gear + Flaps + Controllable-pitch prop (or FADEC)",
                "TAA (Technically Advanced Airplane): PFD + MFD with GPS moving map + 2-axis integrated autopilot",
                "Commercial pilot w/o IR limits: NO passengers for hire at night OR on XC >50 NM",
                "91.119 minimum safe altitudes: Congested = 1,000 ft / 2,000 ft horizontal; Other = 500 ft; Sparse/water = 500 ft from person/vessel/vehicle/structure",
                "91.211 oxygen: >12,500 ft (>30 min) crew; >14,000 ft crew continuous; >15,000 ft offered to all passengers"
            ],
            "examTraps": [
                "Assuming a Commercial Pilot certificate alone lets you start an air-taxi charter business (you need an operating certificate under Part 119/135 for common carriage).",
                "Forgetting that a 2nd-class medical reverts to 3rd-class privileges after 12 calendar months (it does not expire completely for private flying).",
                "Mixing up 91.119 minimum altitudes over open water (no closer than 500 ft to any person, vessel, vehicle, or structure)."
            ]
        },
        "2": {
            "title": "Principles of Instrument Flight",
            "overview": (
                "Reviews analog gyroscopic and pitot-static instruments, glass-cockpit electronic flight displays "
                "(PFDs/MFDs/TAA systems), and instrument navigation including VOR, HSI, and GPS."
            ),
            "keyPoints": [
                "Gyroscopic instruments include attitude indicator, heading indicator, and turn indicators (turn-and-slip / turn coordinator); vacuum/electric split provides redundancy.",
                "Electronic flight displays integrate airspeed, attitude, altitude, heading, VSI, and turn data on a PFD alongside a GPS moving-map MFD.",
                "An HSI merges the heading indicator with a VOR/LOC CDI and eliminates reverse sensing when tuned to a VOR station.",
                "Each dot on a VOR CDI scale represents 2 degrees (approx. 200 ft per NM off course).",
                "VOR station passage is indicated by the first positive, complete reversal of the TO/FROM indicator inside the cone of confusion.",
                "Magnetic compass errors (ANDS, UNOS, variation, deviation, dip) must be accounted for whenever setting or cross-checking the heading indicator."
            ],
            "formulasOrRules": [
                "TAA avionics minimum: PFD + GPS moving-map MFD + integrated 2-axis autopilot",
                "VOR CDI sensitivity: 1 dot = 2 deg (5 dots full scale = 10 deg); LOC CDI = 4x more sensitive (2.5 deg full scale)",
                "ANDS: Accelerate North, Decelerate South | UNOS: Undershoot North, Overshoot South",
                "Standard-rate turn: 3 deg/sec (360 deg in 2 minutes)"
            ],
            "examTraps": [
                "Setting the reciprocal course on a conventional VOR indicator and forgetting that reverse sensing occurs when heading and OBS disagree.",
                "Expecting an HSI to reverse sense on a VOR (it only reverse senses on a localizer back course when the front course is dialed in).",
                "Confusing pitot-only blockage (ram air + drain blocked acts like an altimeter) with static-port blockage (altimeter freezes)."
            ]
        },
        "3": {
            "title": "The Flight Environment",
            "overview": (
                "Covers airport markings, lighting, signage, airspace classes (A-G), VFR weather minimums, "
                "special use airspace, and ATC services including transponders and ADS-B."
            ),
            "keyPoints": [
                "Touchdown zone markers begin 500 ft from the landing threshold in 500-ft increments; aiming point bars sit 1,000 ft from the threshold.",
                "Displaced thresholds use white arrows for usable taxi/takeoff/rollout pavement; yellow chevrons mark blast pads/stopways unusable for taxi, takeoff, or landing.",
                "A yellow 3-ft demarcation bar separates a displaced threshold from a blast pad, stopway, or taxiway.",
                "ADS-B uses GPS position data broadcasted once per second: ADS-B Out transmits to ground/aircraft; ADS-B In displays traffic (CDTI) and weather.",
                "Airspace VFR minimums vary by class and altitude (Class B = clear of clouds; Class C/D = 3-152; Class E <10,000 = 3-152, >=10,000 = 5-111).",
                "Special use airspace includes Prohibited, Restricted (permission needed when active), Warning (international waters), MOA, Alert, and CFA."
            ],
            "formulasOrRules": [
                "Class C/D/E (<10,000 ft MSL) VFR minimums: 3 SM, 1,000 above, 500 below, 2,000 horizontal (3-152)",
                "Class E/G (>=10,000 ft MSL) VFR minimums: 5 SM, 1,000 above, 1,000 below, 1 SM horizontal (5-111)",
                "VFR cruising altitudes (>3,000 ft AGL): 000-179 deg = ODD+500 | 180-359 deg = EVEN+500",
                "Mode C veil: 30 NM around Class B primary airport (transponder + altitude encoder + ADS-B Out)"
            ],
            "examTraps": [
                "Confusing yellow chevrons (unusable blast pad/stopway) with white arrows (usable for takeoff and rollout before a displaced threshold).",
                "Using 3-152 cloud clearances at 10,000 ft MSL or higher in Class E/G (must switch to 5-111).",
                "Entering an active Restricted Area without clearance vs. transiting an MOA (MOAs may be entered VFR with extreme caution)."
            ]
        },
        "9": {
            "title": "Meteorology",
            "overview": (
                "Reviews atmospheric circulation, stability, fronts, thunderstorms, icing, wind shear, "
                "aviation weather reports/forecasts (METAR/SPECI/TAF/FB), graphic weather products, and FSS briefings."
            ),
            "keyPoints": [
                "Uneven solar heating drives atmospheric circulation; almost all weather occurs in the troposphere (36,000-37,000 ft avg. mid-latitude height).",
                "Thunderstorms require moisture, instability, and lifting; stages are cumulus (updrafts), mature (precipitation begins, max hazards), and dissipating (downdrafts/anvil).",
                "Structural icing forms in visible moisture at/below 0 deg C; rime ice is rough/milky, clear ice is glossy/heavy and adheres strongly.",
                "METAR is an hourly surface observation; SPECI is issued for significant weather changes; RVR is horizontal runway visual range measured by transmissometer.",
                "Graphic weather charts from AWC (aviationweather.gov) depict fronts, precipitation, icing, turbulence, and winds aloft using standardized symbols.",
                "Flight Service (1-800-WX-BRIEF) offers Standard (no prior briefing), Abbreviated (update/specific item), and Outlook (6+ hrs before departure) briefings."
            ],
            "formulasOrRules": [
                "Standard atmosphere (ISA): 15 deg C / 29.92 inHg at SL; lapse rate ~2 deg C / 1,000 ft",
                "Dry adiabatic lapse rate = 3 deg C / 1,000 ft; moist adiabatic = ~1.5 deg C / 1,000 ft (variable 1.1-2.8)",
                "Prevailing visibility = greatest distance seen over at least HALF (180 deg) of the horizon",
                "Thunderstorm avoidance: stay at least 20 NM away from severe storms; never fly under the anvil"
            ],
            "examTraps": [
                "Confusing the Outlook briefing (6+ hours prior to departure) with an Abbreviated briefing (updating a prior briefing).",
                "Thinking prevailing visibility requires 360-degree visibility (it only requires at least half the horizon).",
                "Misidentifying the mature stage of a thunderstorm (it begins when precipitation hits the surface)."
            ]
        },
        "11": {
            "title": "Advanced Systems",
            "overview": (
                "Covers high-performance powerplants (carburetors, fuel injection, turbocharging, constant-speed props), "
                "supplemental oxygen and pressurization systems, and retractable landing gear operation and safety."
            ),
            "keyPoints": [
                "Carburetor ice forms from venturi pressure drop + fuel vaporization; carb heat uses less dense warm air (power drop, richer mixture).",
                "Fuel injection provides equal fuel distribution to each cylinder, precise mixture control, and drastically reduces induction icing risk (but watch for vapor lock on hot starts).",
                "Constant-speed propellers adjust blade pitch via governor/oil pressure to maintain selected RPM; adjust MAP FIRST when changing power (reduce MAP before RPM; increase RPM before MAP).",
                "Continuous-flow oxygen masks (oronasal rebreather) work up to 25,000 ft; diluter-demand up to 40,000 ft; pressure-demand is required ABOVE 40,000 ft.",
                "Retractable landing gear uses electric motors (reversible motor + limit switches), hydraulic pressure, or electrohydraulic pumps.",
                "Gear position lights normally show 3 green (down and locked) and 1 red/amber (in transit or unsafe); a warning horn sounds when throttle is retarded with gear up."
            ],
            "formulasOrRules": [
                "Power changes (constant-speed prop): INCREASE power = Prop (RPM) then Throttle (MAP) | DECREASE power = Throttle (MAP) then Prop (RPM)",
                "Oxygen system ceilings: Continuous-flow <=25,000 ft | Diluter-demand <=40,000 ft | Pressure-demand >40,000 ft",
                "Critical altitude: highest altitude where a turbocharger/supercharger can maintain rated manifold pressure",
                "Pressurization cabin differential limit: controlled by the outflow valve (primary pressure regulator)"
            ],
            "examTraps": [
                "Raising manifold pressure BEFORE increasing RPM on a constant-speed prop (over-stressing the engine with low RPM/high MAP).",
                "Thinking carb heat leans the mixture (warmer air is less dense, so fuel/air ratio becomes RICHER).",
                "Using a continuous-flow oxygen system above 25,000 ft or a diluter-demand system above 40,000 ft."
            ]
        },
        "12": {
            "title": "Aerodynamics and Performance Limitations",
            "overview": (
                "Examines advanced aerodynamics (stability, load factor, V-speeds, wingtip vortices, adverse yaw), "
                "performance chart calculations (density altitude, takeoff/landing, climb, cruise), and weight and balance."
            ),
            "keyPoints": [
                "In unaccelerated steady-state flight, opposing forces are balanced (Lift = Weight, Thrust = Drag); imbalances cause acceleration until a new equilibrium is reached.",
                "Stall speed increases with the square root of load factor (Vs_new = Vs x sqrt(n)); bank angle determines load factor in level turns (60 deg = 2G -> +41% stall speed).",
                "High density altitude (hot, high, humid) reduces airframe lift, propeller efficiency, and engine power output - lengthening takeoff roll and reducing climb rate.",
                "Maximum ramp weight exceeds maximum takeoff weight to allow for fuel burned during start, run-up, and taxi.",
                "Forward CG increases longitudinal stability and tail-down force (higher stall speed, slower cruise, harder flare); aft CG decreases stability, lowers stall speed, increases cruise, and risks unrecoverable spin.",
                "Always keep CG within approved forward/aft limits throughout the entire flight as fuel burns off."
            ],
            "formulasOrRules": [
                "Load factor in level turn: n = 1 / cos(bank angle) - 30 deg: 1.15G | 45 deg: 1.41G | 60 deg: 2.0G",
                "Accelerated stall speed: Vs_n = Vs x sqrt(n) (at 60 deg bank: Vs x sqrt(2) = 1.41 x Vs)",
                "Weight shift formula: Weight shifted / Total weight = Delta CG / Distance moved",
                "Moment = Weight x Arm | CG = Total Moment / Total Weight",
                "Maneuvering speed (Va): varies with weight - Va_new = Va_max x sqrt(W_new / W_max)"
            ],
            "examTraps": [
                "Assuming Va increases when aircraft weight decreases (lighter aircraft = LOWER Va because it reaches critical AoA sooner!).",
                "Forgetting that forward CG actually yields a HIGHER stall speed and slower cruise than aft CG.",
                "Using pressure altitude instead of density altitude when interpolating performance charts with non-standard temperatures."
            ]
        },
        "13": {
            "title": "Commercial Flight Considerations",
            "overview": (
                "Covers emergency operations under 14 CFR 91.3, AFM/POH abnormal checklists, diversions, "
                "and Commercial Single-Pilot Resource Management (SRM), ADM, hazardous attitudes, and CFIT avoidance."
            ),
            "keyPoints": [
                "Under 14 CFR 91.3, the PIC is the final authority and may deviate from any rule to meet an in-flight emergency requiring immediate action.",
                "Follow AFM/POH memory items first in urgent emergencies, then verify with the checklist; use a do-list for minor non-urgent malfunctions.",
                "In an emergency diversion, apply quick rules of thumb and use ATC/FSS resources to reach the nearest suitable airport promptly.",
                "SRM integrates ADM, risk management, task management, automation management, situational awareness, and CFIT avoidance.",
                "The five hazardous attitudes are Anti-authority, Impulsivity, Invulnerability, Macho, and Resignation - each has a specific antidote.",
                "Controlled Flight Into Terrain (CFIT) is prevented by maintaining situational awareness, using terrain displays/TAWS, and respecting minimum safe altitudes."
            ],
            "formulasOrRules": [
                "PAVE risk checklist: Pilot, Aircraft, enVironment, External pressures",
                "5P check (SRM): Plan, Plane, Pilot, Passengers, Programming",
                "Hazardous attitudes & antidotes: Anti-authority ('Follow the rules') | Impulsivity ('Not so fast, think first') | Invulnerability ('It could happen to me') | Macho ('Taking chances is foolish') | Resignation ('I am not helpless')",
                "91.3 written report: submit to the FAA Administrator ONLY upon request"
            ],
            "examTraps": [
                "Thinking you must automatically submit a written report after every emergency deviation (only if requested by the FAA).",
                "Mixing up the antidotes for Macho ('taking chances is foolish') vs. Invulnerability ('it could happen to me').",
                "Confusing CFIT (flyable aircraft unintentionally flown into terrain) with loss of control in flight (LOC-I)."
            ]
        },
        "14": {
            "title": "Commercial Maneuvers",
            "overview": (
                "Reviews aerodynamics, performance, and execution standards for Commercial Pilot ACS maneuvers: "
                "accelerated stalls, steep turns, chandelles, lazy eights, eights-on-pylons, steep spirals, and power-off 180s."
            ),
            "keyPoints": [
                "Accelerated stalls occur at airspeeds ABOVE unaccelerated Vs because of increased load factor (tight turns, abrupt pull-ups); recover immediately by reducing AoA.",
                "Steep turns (50 deg bank in CPL) maintain constant altitude, airspeed, and coordinated bank (~1.56G load factor) while clearing wake turbulence.",
                "Chandelle is a maximum-performance 180-deg climbing turn ending at minimum controllable airspeed just above stall.",
                "Lazy eight consists of two symmetrical 180-deg turns in opposite directions with continuously changing pitch and bank (max pitch at 45 deg, max bank/min speed at 90 deg).",
                "Eights-on-pylons keep the line of sight fixed on two ground pylons using pivotal altitude (depends ONLY on groundspeed, NOT bank angle).",
                "Steep spiral is a constant-radius gliding turn around a ground point (adjusting bank for wind) without exceeding max bank of 60 deg; power-off 180 tests spot-landing accuracy."
            ],
            "formulasOrRules": [
                "Pivotal altitude (ft AGL) = Groundspeed^2 / 11.3 (in knots) | Groundspeed^2 / 15 (in MPH)",
                "If pylon moves AHEAD of wingtip/reference line -> you are TOO LOW (climb); if BEHIND -> TOO HIGH (descend)",
                "Steep turn bank angle: CPL = 50 deg (load factor = 1 / cos(50 deg) ~1.56G); PPL = 45 deg (1.41G)",
                "Soft-field takeoff: stay in ground effect until reaching Vy/Vx before climbing"
            ],
            "examTraps": [
                "Thinking pivotal altitude changes with bank angle or aircraft weight (it depends ONLY on groundspeed squared).",
                "Recovering the wrong way when a pylon drifts ahead of the reference line (if it moves ahead, you are too low and must climb to raise pivotal altitude; if it drifts aft, descend).",
                "Believing accelerated stalls happen at lower airspeeds than 1G stalls (higher load factor means a HIGHER indicated stall speed)."
            ]
        },
    },
}

REQUIRED_FIELDS = {"title", "overview", "keyPoints", "formulasOrRules", "examTraps"}
OCR_GARBAGE_RE = re.compile(r"([~^`|]{2,}|[^\x00-\x7F])")


def validate_payload(payload: dict, expected_chapters: list[str]) -> None:
    assert payload.get("mode") in {"ir", "cpl"}, f"Invalid mode: {payload.get('mode')}"
    assert isinstance(payload.get("source"), str) and payload["source"].endswith(".pdf")
    chapters = payload.get("chapters", {})
    assert list(chapters.keys()) == expected_chapters, (
        f"{payload['mode']} chapter mismatch: got {list(chapters.keys())}, expected {expected_chapters}"
    )
    for ch_id, ch in chapters.items():
        missing = REQUIRED_FIELDS - set(ch.keys())
        assert not missing, f"{payload['mode']} ch {ch_id} missing fields: {missing}"
        assert 4 <= len(ch["keyPoints"]) <= 6, f"{payload['mode']} ch {ch_id} keyPoints len={len(ch['keyPoints'])}"
        assert len(ch["formulasOrRules"]) >= 2, f"{payload['mode']} ch {ch_id} too few formulasOrRules"
        assert len(ch["examTraps"]) >= 2, f"{payload['mode']} ch {ch_id} too few examTraps"
        # Scan for non-ASCII or OCR garbage
        for k in ["title", "overview"]:
            assert not OCR_GARBAGE_RE.search(ch[k]), f"OCR/non-ASCII in {payload['mode']} ch {ch_id}.{k}: {ch[k]}"
        for k in ["keyPoints", "formulasOrRules", "examTraps"]:
            for item in ch[k]:
                assert not OCR_GARBAGE_RE.search(item), (
                    f"OCR/non-ASCII in {payload['mode']} ch {ch_id}.{k}: {item}"
                )


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    ir_expected = [str(i) for i in range(1, 12)]
    cpl_expected = ["1", "2", "3", "9", "11", "12", "13", "14"]

    validate_payload(IR_SUMMARIES, ir_expected)
    validate_payload(CPL_SUMMARIES, cpl_expected)

    ir_out = OUT_DIR / "ir_chapter_summaries.json"
    cpl_out = OUT_DIR / "cpl_chapter_summaries.json"

    ir_out.write_text(json.dumps(IR_SUMMARIES, indent=2) + "\n", encoding="utf-8")
    cpl_out.write_text(json.dumps(CPL_SUMMARIES, indent=2) + "\n", encoding="utf-8")

    print(f"Wrote {ir_out} ({len(IR_SUMMARIES['chapters'])} chapters)")
    print(f"Wrote {cpl_out} ({len(CPL_SUMMARIES['chapters'])} chapters)")
    print("Validation passed: schema OK, zero OCR/non-ASCII artifacts.")


if __name__ == "__main__":
    main()
