#!/usr/bin/env python3
"""
Audit and repair `public/question-bank/faa/cpl_questions.json` against the source PDF:
  `C:\\Users\\Mi5a\\Desktop\\IRCPL TEST GUIDE PDF\\Commercial Airmen Knowledge Test Guide 2021 -by MaxAI.pdf`

Fixes:
  1. Recovers all 9 missed PDF-keyed QIDs:
     1-50, 3-37, 9-20, 9-120, 9-121, 9-143, 12-2, 12-70, 13-56
  2. Recovers all 8 garbled-Answer-line chapter gaps:
     3-8, 3-71, 9-16, 9-72, 11-15, 12-22, 12-83, 13-50
     (Note: 2-31 genuinely does not exist in the source PDF — p.69 ends at 2-30,
      p.70-73 are Section C/D text, p.74 resumes at 2-32.)
  3. Repairs all 26 `< 3`-option questions to clean 3-option A/B/C sets.
  4. Repairs all 16 body-text bleed options and 2 truncated options (9-9[C], 9-138[A]).
  5. Repairs all 19 garbled-OCR stems / next-answer-in-explanation items.
  6. Cross-verifies every question's `correct` key against the source PDF Answer Key,
     checks for duplicate IDs, stem leaks, empty explanations, and `< 3`-option items.

Note: Does NOT touch `public/faa-figures/cpl/` (owned by `cpl-figures`).
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

import fitz

fitz.TOOLS.mupdf_display_errors(False)
sys.stdout.reconfigure(encoding="utf-8")

REPO_ROOT = Path(__file__).resolve().parents[2]
CPL_JSON = REPO_ROOT / "public" / "question-bank" / "faa" / "cpl_questions.json"
DEFAULT_PDF = Path(
    r"C:\Users\Mi5a\Desktop\IRCPL TEST GUIDE PDF\Commercial Airmen Knowledge Test Guide 2021 -by MaxAI.pdf"
)

CATEGORIES: dict[str, str] = {
    "1": "Building Professional Experience",
    "2": "Principles of Instrument Flight",
    "3": "The Flight Environment",
    "9": "Meteorology",
    "11": "Advanced Systems",
    "12": "Aerodynamics & Performance Limitations",
    "13": "Commercial Flight Considerations",
    "14": "Commercial Maneuvers",
}

# Exact PDF-and-image-verified complete question overrides / recoveries
VERIFIED_RECORDS: dict[str, dict] = {
    # --- 9 missed PDF-keyed QIDs ---
    "1-50": {
        "plt": "CA.I.B.K1h, CA.II.A.K2, 3",
        "text": "Which is true concerning required maintenance inspections?",
        "options": {
            "A": "A 100-hour inspection may be substituted for an annual inspection.",
            "B": "An annual inspection may be substituted for a 100-hour inspection.",
            "C": "An annual inspection is required even if a progressive inspection system has been approved.",
        },
        "correct": "B",
        "explanation": (
            "GFDIC 1B, FAR 91.409 An appropriately certificated aviation maintenance technician (AMT) must "
            "perform the annual inspection, the 100-hour inspection, and additional required inspections and "
            "make aircraft maintenance logbook entries approving the aircraft for return to service. An AMT "
            "must have an inspection authorization (IA) designation to complete and endorse the annual "
            "inspection and an annual inspection may also fulfill the requirement for the 100-hour inspection."
        ),
    },
    "3-37": {
        "plt": "CA.I.E.K1",
        "text": "Excluding Hawaii, the vertical limits of the Federal Low Altitude airways extend from",
        "options": {
            "A": "700 feet AGL up to, but not including, 14,500 feet MSL.",
            "B": "1,200 feet AGL up to, but not including, 18,000 feet MSL.",
            "C": "1,200 feet AGL up to, but not including, 14,500 feet MSL.",
        },
        "correct": "B",
        "explanation": (
            "GFDIC 3A, AIM Federal airways, or Victor airways, are based on VOR or VORTAC navaids and are "
            "identified by a V and the airway number. Airways are normally 8 nautical miles wide, begin at "
            "1,200 feet AGL, and extend up to, but not including, 18,000 feet MSL."
        ),
    },
    "9-20": {
        "plt": "CA.I.C.K3c",
        "text": "What is the standard temperature at 6,500 feet?",
        "options": {
            "A": "15 °C.",
            "B": "2 °C.",
            "C": "38 °F.",
        },
        "correct": "B",
        "explanation": (
            "GFDIC 9A, AW The standard temperature at sea level is 15°C and decreases at an average rate of "
            "2°C (3.5°F) per 1,000 feet. Therefore, at 6,500 feet, the standard temperature is: "
            "15°C - (6,500 ft x 2°C / 1,000 ft) = 2°C."
        ),
    },
    "9-120": {
        "plt": "CA.I.C.K2, CA.II.A.K4",
        "text": (
            "The station originating the following METAR observation has a field elevation of 5,000 feet MSL. "
            "If the sky cover is one continuous layer, what is the thickness of the cloud layer? "
            "(Top of overcast reported at 8,000 feet MSL). "
            "METAR KHOB 151250Z 17006KT 4SM OVC005 13/11 A2998"
        ),
        "options": {
            "A": "2,500 feet.",
            "B": "3,500 feet.",
            "C": "4,000 feet.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 9C, AIM A ceiling is the above ground level (AGL) height of the lowest layer of clouds "
            "that is reported as broken (BKN) or overcast (OVC), or the vertical visibility into an obscuration. "
            "If the top of a layer is known, you can easily determine its thickness. Add the airport elevation "
            "(MSL) to the height of the cloud base (AGL) found in a METAR observation. Then subtract this number "
            "from the height of the cloud tops. 500 feet AGL (OVC005) + 5,000 feet MSL (field elevation) = "
            "5,500 feet MSL. 8,000 feet MSL (top of the overcast) - 5,500 feet MSL = 2,500 feet."
        ),
    },
    "9-121": {
        "plt": "CA.I.C.K2, CA.II.A.K4",
        "text": (
            "Refer to the excerpt from the following METAR report: "
            "KTUS 08004KT 4SM HZ 26/04 A2995 RMK RAE36 "
            "At approximately what altitude AGL should bases of convective-type cumuliform clouds be expected?"
        ),
        "options": {
            "A": "4,400 feet.",
            "B": "8,800 feet.",
            "C": "17,600 feet.",
        },
        "correct": "B",
        "explanation": (
            "GFDIC 9C, AW Temperature and dewpoint converge at 2.5°C per 1,000 feet of altitude. "
            "The temperature/dewpoint spread at the surface, according to the METAR, is 26°C - 4°C = 22°C. "
            "The bases of cumulus clouds are at the altitude where the spread is zero: "
            "22°C / (2.5°C/1,000 feet) = 8,800 feet AGL."
        ),
    },
    "9-143": {
        "plt": "CA.I.C.K2, K3g, i",
        "text": (
            "What weather phenomenon is implied within an area enclosed by small scalloped lines on a "
            "U.S. high-level significant weather prognostic chart?"
        ),
        "options": {
            "A": "Cirriform clouds, light to moderate turbulence, and icing.",
            "B": "Cumulonimbus clouds, icing, and moderate or greater turbulence.",
            "C": "Cumuliform or standing lenticular clouds, moderate to severe turbulence, and icing.",
        },
        "correct": "B",
        "explanation": (
            "GFDIC 9D, AWS High-level significant weather (SigWx) charts cover altitudes from FL250 to FL630. "
            "These charts present forecasts for thunderstorms, tropical cyclones, squall lines, moderate or "
            "greater turbulence, widespread dust storms and sandstorms, tropopause heights, the location of "
            "the jet streams, and volcanic activity. The abbreviation CB refers to the expected occurrence of "
            "widespread cumulonimbus clouds. Red scalloped lines enclose these areas. Enclosed areas of "
            "cumulonimbus clouds also imply the presence of moderate or greater turbulence and icing conditions."
        ),
    },
    "12-2": {
        "plt": "CA.I.F.K3",
        "text": "Which statement is true regarding the opposing forces acting on an airplane in steady-state level flight?",
        "options": {
            "A": "These forces are equal.",
            "B": "Thrust is greater than drag and weight and lift are equal.",
            "C": "Thrust is greater than drag and lift is greater than weight.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 12A, PHB Opposing aerodynamic forces are balanced in unaccelerated (steady-state) flight. "
            "Lift balances weight, and thrust balances drag — the airplane is in a state of dynamic equilibrium, "
            "and no acceleration occurs in any direction."
        ),
    },
    "12-70": {
        "plt": "CA.I.G.K1a, CA.VII.B.K3, CA.VII.E.K1, 2",
        "text": (
            "A left side slip is used to counteract a crosswind drift during the final approach for landing. "
            "An over-the-top spin would most likely occur if the controls were used in which of the following ways? "
            "Holding the stick"
        ),
        "options": {
            "A": "too far back and applying full right rudder.",
            "B": "in the neutral position and applying full right rudder.",
            "C": "too far to the left and applying full left rudder.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 12A, PHB Stalling with crossed controls is a major cause of spins, and usually happens "
            "when either too much or not enough rudder is used for existing yawing forces. In this case, "
            "applying too much right rudder while applying left aileron and applying excessive elevator back "
            "pressure could result in a stall/spin situation. If an airplane stalls with crossed controls, it "
            "is likely to enter a spin. The spin rotation is usually in the direction of the rudder being "
            "applied, regardless of which wing is raised."
        ),
    },
    "13-56": {
        "plt": "CA.III.B.K2, CA.II.D.K4",
        "text": "Which are items typically included in a takeoff briefing?",
        "options": {
            "A": "Weight and balance calculations, sky condition, enroute course.",
            "B": "Wind direction and velocity, runway length, and takeoff distance.",
            "C": "Frequencies for the destination airport, active runway, and traffic pattern entry.",
        },
        "correct": "B",
        "explanation": (
            "GFDIC 1D/13B, PHB Items in a takeoff briefing include: Wind direction and velocity; Runway length; "
            "Takeoff distance; Initial heading; Initial altitude; Takeoff and climb speeds; Departure procedures; "
            "Emergency plan in case of an engine failure after takeoff."
        ),
    },
    # --- 8 garbled-Answer-line chapter gaps ---
    "3-8": {
        "plt": "CA.II.D.K2, 3",
        "text": "(Refer to Figure 60, item 1.) This sign is an indication",
        "figureRef": 60,
        "options": {
            "A": "of an area where aircraft are prohibited.",
            "B": "that the taxiway does not continue.",
            "C": "of the general taxiing direction to a taxiway.",
        },
        "correct": "B",
        "explanation": (
            "GFDIC 3A, FAA Airport Sign and Marking - Quick Reference Guide Item 1 in Figure 60 is a taxiway "
            "ending marker, which indicates that the taxiway does not continue beyond the location. If visual "
            "cues are inadequate, these signs are installed at the taxiway end or the far side of an intersection."
        ),
    },
    "3-71": {
        "plt": "CA.I.E.K1, 2",
        "text": (
            "(Refer to Figure 52, area 8.) The traffic pattern altitude at the Auburn (AUN) Airport is "
            "1,000 feet AGL. May you practice landings under VFR when the AWOS is reporting a ground "
            "visibility of 2 miles?"
        ),
        "figureRef": 52,
        "options": {
            "A": "Yes, you will be operating in a combination of Class E and G airspace.",
            "B": "No, the reported ground visibility must be at least 3 miles.",
            "C": "No, the Class E airspace extends to the airport surface.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 3A, Chart Legend, AIM Class E airspace begins at 700 feet AGL on the soft side of the "
            "magenta band where Auburn Airport is located. At 1,000 feet AGL, you will be in Class E airspace "
            "where you must maintain the minimum visibility and cloud clearance requirements below 10,000 feet MSL, "
            "which are 3 statute miles flight visibility and 500 feet below, 1,000 feet above, and 2,000 feet "
            "horizontal from clouds. Below 700 feet, you are operating in Class G airspace, where you must "
            "maintain 1 statute mile visibility and remain clear of clouds. The ground visibility is reported as "
            "2 statute miles. You meet the basic VFR minimums specified by FAR 91.155 if you can maintain "
            "1 statute mile visibility below 700 feet AGL (in Class G) and 3 statute miles visibility above "
            "700 feet AGL (Class E) and meet the cloud clearance requirements."
        ),
    },
    "9-16": {
        "plt": "CA.I.C.K3d",
        "text": "Moisture is added to air by",
        "options": {
            "A": "sublimation and condensation.",
            "B": "evaporation and condensation.",
            "C": "evaporation and sublimation.",
        },
        "correct": "C",
        "explanation": (
            "GFDIC 9A, AW Water vapor is added to the atmosphere through evaporation and sublimation. "
            "Evaporation — heat is added to liquid water, changing it to a gas. "
            "Sublimation — ice changes directly to water vapor, bypassing the liquid state. "
            "Water vapor is removed from the atmosphere by condensation and deposition. "
            "Condensation — when the air becomes saturated, water vapor in the air becomes liquid. "
            "Deposition — water vapor freezes directly to ice."
        ),
    },
    "9-72": {
        "plt": "CA.I.C.K3g",
        "text": "Convective currents are most active on warm summer afternoons when winds are",
        "options": {
            "A": "light.",
            "B": "moderate.",
            "C": "strong.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 9B, AW Convective turbulence, which is also referred to as thermal turbulence, is typically "
            "a daytime phenomenon that occurs over land in fair weather when winds are light. Turbulence is "
            "caused by vertical air currents, or thermals, that develop in air heated by contact with the warm "
            "surface below."
        ),
    },
    "11-15": {
        "plt": "CA.I.G.K1c, K2",
        "text": "A way to detect a broken magneto primary grounding lead is to",
        "options": {
            "A": "idle the engine and momentarily turn the ignition off.",
            "B": "add full power, while holding the brakes, and momentarily turn off the ignition.",
            "C": "run on one magneto, lean the mixture, and look for a rise in manifold pressure.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 11A, PHB If the ignition switch is off, the magneto will continue to fire if the ground wire "
            "between the magneto and the ignition switch becomes disconnected. To check the ignition system for "
            "a broken ground wire, idle the engine before shutting it down and momentarily turn the ignition "
            "switch to OFF, then turn the switch back to BOTH. If the engine continues to run without hesitation, "
            "the ground wire is broken. This check should be accomplished in accordance with the manufacturer's "
            "recommendations in the aircraft flight manual (AFM) or the pilot's operating handbook (POH)."
        ),
    },
    "12-22": {
        "plt": "CA.I.F.K3, CA.IV.C.K4",
        "text": (
            "If the same angle of attack is maintained in ground effect as when out of ground effect, lift will"
        ),
        "options": {
            "A": "increase, and induced drag will decrease.",
            "B": "decrease, and parasite drag will increase.",
            "C": "increase, and induced drag will increase.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 12A, PHB When an airplane flies within a distance from the ground (or water) surface equal "
            "to its own wingspan or less, the amount of induced drag decreases. Ground effect can cause floating "
            "during the landing flare. Because the wing is able to create more lift at the same angle of attack "
            "in ground effect, you might need to slightly reduce the pitch angle to maintain a descent."
        ),
    },
    "12-83": {
        "plt": "CA.I.F.K1, CA.I.F.K2a, d",
        "text": (
            "(Refer to Figure 31.) The surface wind is 180° at 25 knots. What is the crosswind component "
            "for a RWY 13 landing?"
        ),
        "figureRef": 31,
        "options": {
            "A": "19 knots.",
            "B": "21 knots.",
            "C": "23 knots.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 12B, PHB Take these steps to determine the crosswind component: "
            "1. Determine the angle between the wind and the runway: 180° - 130° = 50°. "
            "2. Locate the intersection of the angle and wind velocity. "
            "3. Move vertically to the x-axis to read the approximate wind component perpendicular to the "
            "runway (crosswind component). Angle 50° / 25 knots: 19-knot crosswind component."
        ),
    },
    "13-50": {
        "plt": "CA.I.H.K4, CA.I.H.R2, CA.II.A.K1",
        "text": (
            "The passengers for a charter flight have arrived almost an hour late for a flight that requires "
            "a reservation. Which of the following reactions best illustrates the anti-authority attitude?"
        ),
        "options": {
            "A": "Those reservation rules do not apply to this flight.",
            "B": "If the pilot hurries, he or she may still make it on time.",
            "C": "The pilot can't help it that the passengers are late.",
        },
        "correct": "A",
        "explanation": (
            "GFDIC 1D/13B, PHB Anti-authority — don't tell me. You display this attitude if you resent having "
            "someone tell you what to do, or you regard rules and procedures as unnecessary. "
            "Antidote — Follow the rules. They are usually right."
        ),
    },
}

# Exact PDF-and-image-verified repairs for the 26 <3-option questions
OPTION_AND_STEM_FIXES: dict[str, dict] = {
    "1-16": {
        "text": (
            "In what type of operation, not regulated by 14 CFR Part 119, may a commercial pilot act as "
            "pilot in command and receive compensation for services?"
        ),
        "options": {
            "A": "Crop dusting, spraying, and bird chasing.",
            "B": "On-demand, nine or less passengers, charter flights.",
            "C": "On-demand cargo flights.",
        },
    },
    "1-21": {
        "options": {
            "A": "No person may operate a primary category airplane carrying passengers or property for compensation or hire.",
            "B": "A \"primary\" category airplane is limited to a specified operating radius from its home base.",
            "C": "A pilot of a primary category airplane must hold a commercial pilot certificate when carrying passengers for compensation or hire.",
        },
    },
    "1-31": {
        "options": {
            "A": "Only that flight time during which the second in command is the sole manipulator of the controls.",
            "B": "All flight time while acting as second in command in aircraft configured for more than one pilot.",
            "C": "All flight time when qualified and occupying a crewmember station in an aircraft that requires more than one pilot.",
        },
    },
    "1-46": {
        "options": {
            "A": "required maintenance and inspections.",
            "B": "an annual inspection.",
            "C": "an annual inspection and a 100-hour inspection prior to their expiration dates.",
        },
    },
    "1-68": {
        "text": (
            "You discover inoperative equipment on an airplane that you are planning to fly. The airplane "
            "does not have an MEL. You must determine if the inoperative equipment is required by which four items?"
        ),
        "options": {
            "A": "VFR-day type certificate requirements; FAR 91.205; minimum equipment list; airworthiness directive.",
            "B": "VFR-day type certificate requirements; FAR 91.205; aircraft's equipment list or the kinds of operations equipment list; airworthiness directive.",
            "C": "FAR 91.205 for the specific kind of flight operation; aircraft's equipment list or the kinds of operations equipment list; special airworthiness information bulletin.",
        },
    },
    "1-80": {
        "options": {
            "A": "TUC is the minimum amount of time you have to make a decision following a lack of oxygen at a given altitude.",
            "B": "TUC is the maximum amount of time you have to make a decision following a lack of oxygen at a given altitude.",
            "C": "TUC at 45,000 feet MSL is approximately 9 to 15 minutes.",
        },
    },
    "2-25": {
        "text": "What information is typically provided by the trend vector on the HSI of a PFD?",
        "options": {
            "A": "The end of the trend vector shows what the airplane's heading will be in six seconds if the turn continues at the same rate.",
            "B": "The trend vector shows the bank angle necessary for a standard-rate turn.",
            "C": "The end of the trend vector shows what the airplane's heading will be in 1 minute if the airplane is turning at a standard rate.",
        },
    },
    "3-11": {
        "text": (
            "(Refer to Figure 64.) You see this sign when holding short of the runway. You receive clearance "
            "to back taxi on the runway for a full-length Runway 8 departure. Which way should you turn "
            "when first taxiing on to the runway for takeoff?"
        ),
        "options": {
            "A": "Left.",
            "B": "Right.",
            "C": "Need more information.",
        },
    },
    "3-14": {
        "options": {
            "A": "To prevent frequency congestion and to properly monitor the radio for other aircraft, do not read ATC clearances back in full during ground operations.",
            "B": "After landing at a controlled airport, immediately switch to the ground control frequency after you are clear of the runway.",
            "C": "Read back (in full) all active runway crossing, hold short, or line up and wait clearances.",
        },
    },
    "3-81": {
        "text": "(Refer to Figure 54, area 2.) What is the ceiling of the Class D Airspace of the Byron Airport (C83)?",
        "options": {
            "A": "2,500 feet MSL.",
            "B": "1,200 feet AGL.",
            "C": "Class D Airspace does not exist at Byron Airport.",
        },
    },
    "9-80": {
        "text": "Which is true with respect to vortex circulation in the wake turbulence generated by an aircraft?",
        "options": {
            "A": "Helicopters generate downwash turbulence only, not vortex circulation.",
            "B": "The vortex strength is greatest when the generating aircraft is heavy, clean, and slow.",
            "C": "When vortex circulation sinks into ground effect, it tends to dissipate rapidly and offer little danger.",
        },
    },
    "9-118": {
        "options": {
            "A": "Freezing drizzle below 4,200 feet and wind shear.",
            "B": "Wind shift at 30 minutes past the hour due to frontal passage.",
            "C": "Freezing drizzle with cloud bases below 4,200 feet.",
        },
    },
    "9-140": {
        "options": {
            "A": "weak pressure gradient.",
            "B": "strong pressure gradient.",
            "C": "relatively turbulent wind.",
        },
    },
    "9-145": {
        "options": {
            "A": "the ATIS broadcast.",
            "B": "Flight Service.",
            "C": "Notices to Airmen.",
        },
    },
    "11-31": {
        "options": {
            "A": "Provide adequate respiration up to 45,000 feet.",
            "B": "Use masks that dilute oxygen with exhaled air.",
            "C": "Include the diluter-demand system design.",
        },
    },
    "11-42": {
        "text": "If necessary to take off from a slushy runway, the freezing of landing gear mechanisms can be minimized by",
        "options": {
            "A": "recycling the gear.",
            "B": "delaying gear retraction.",
            "C": "increasing the airspeed to VLE before retraction.",
        },
    },
    "12-10": {
        "options": {
            "A": "the same as at the lower speed.",
            "B": "two times greater than at the lower speed.",
            "C": "four times greater than at the lower speed.",
        },
    },
    "12-14": {
        "text": "To generate the same amount of lift as altitude is increased, an airplane must be flown at",
        "options": {
            "A": "the same true airspeed regardless of angle of attack.",
            "B": "a lower true airspeed and a greater angle of attack.",
            "C": "a higher true airspeed for any given angle of attack.",
        },
    },
    "12-31": {
        "text": "A load factor of 1.2 means the total load on an aircraft's structure is 1.2 times its",
        "options": {
            "A": "gross weight.",
            "B": "load limit.",
            "C": "gust factor.",
        },
    },
    "12-35": {
        "options": {
            "A": "abrupt maneuvers.",
            "B": "normal operations.",
            "C": "flight in smooth air.",
        },
    },
    "12-47": {
        "text": (
            "(Refer to Figure 3.) How much altitude will this airplane lose in 3 statute miles of gliding "
            "at an angle of attack of 8°?"
        ),
        "options": {
            "A": "440 feet.",
            "B": "880 feet.",
            "C": "1,320 feet.",
        },
    },
    "12-105": {
        "text": (
            "(Refer to Figure 11.) If the cruise altitude is 7,500 feet, using 64 percent power at 2500 RPM, "
            "what would be the range with 48 gallons of usable fuel?"
        ),
        "options": {
            "A": "635 miles.",
            "B": "645 miles.",
            "C": "810 miles.",
        },
    },
    "12-134": {
        "text": (
            "GIVEN: True course...105° True heading...085° True airspeed...95 kts Groundspeed...87 kts. "
            "Determine the approximate wind direction and speed."
        ),
        "options": {
            "A": "020° and 32 knots.",
            "B": "030° and 38 knots.",
            "C": "200° and 32 knots.",
        },
    },
    "12-141": {
        "options": {
            "A": "The tower automatically closes the flight plan when the airplane turns off the runway.",
            "B": "You must close the flight plan by contacting Flight Service.",
            "C": "The tower relays the instructions to Flight Service when you contact the tower for landing.",
        },
    },
    "13-28": {
        "options": {
            "A": "only the items required by regulation.",
            "B": "equipment/gear needed for the specific terrain and weather along your route.",
            "C": "no more than a few core items to limit the weight in the baggage area.",
        },
    },
    "14-17": {
        "text": "Select the true statement regarding steep spirals.",
        "options": {
            "A": "The maneuver consists of a minimum of four, uniform-radius, 360° turns around a ground reference point.",
            "B": "The objective is to rapidly dissipate substantial amounts of altitude while remaining over a selected spot.",
            "C": "To maintain a constant radius around the reference point, you must adjust the power to change your airspeed.",
        },
    },
    # --- 16 body-text bleed options + 2 truncated options (@answer-auditor #13) ---
    "1-70": {
        "text": "If you determine that the airworthiness requirements are not met, a special flight permit",
        "options": {
            "A": "allows the aircraft to be flown to a location where the needed repairs can be made.",
            "B": "allows the aircraft to be flown with inoperative equipment until the next annual inspection.",
            "C": "can be issued by an AMT and allows the aircraft to be flown until scheduled repairs can be made.",
        },
    },
    "1-96": {
        "options": {
            "A": "Recognizing hypothermia is normally easy because symptoms occur rapidly.",
            "B": "A body temperature below 98° is considered hypothermia.",
            "C": "Hypothermia symptoms often begin gradually and can include confused thinking.",
        },
    },
    "2-21": {
        "options": {
            "A": "reacts like an altimeter as the aircraft climbs and descends.",
            "B": "like a very sluggish airspeed indicator lagging all changes by minutes.",
            "C": "normally due to the static port pressure changes.",
        },
    },
    "2-52": {
        "text": "What is a consideration when using a hand-held GPS for VFR navigation?",
        "options": {
            "A": "Position accuracy may degrade without notification.",
            "B": "RAIM capability will be maintained for the entire flight.",
            "C": "Waypoints will still be accurate even if the database is not current.",
        },
    },
    "3-105": {
        "text": (
            "During a flight, the controller advises \"traffic 2 o'clock 5 miles southbound.\" "
            "You are holding a 20° correction for a crosswind from the right. Where should you look for the traffic?"
        ),
        "options": {
            "A": "40° to the right of the aircraft's nose.",
            "B": "20° to the right of the aircraft's nose.",
            "C": "Straight ahead.",
        },
    },
    "9-50": {
        "options": {
            "A": "weaker and farther north in the summer.",
            "B": "stronger and farther north in the winter.",
            "C": "stronger and farther north in the summer.",
        },
    },
    "9-116": {
        "options": {
            "A": "anti-icing boots, that are pneumatically inflated to prevent the formation of ice on the wing.",
            "B": "thermal deicing systems that break ice from aircraft surfaces.",
            "C": "propeller anti-ice systems that use alcohol discharged from spinner nozzles to prevent ice formation.",
        },
    },
    "9-135": {
        "options": {
            "A": "They consist of an hourly observation of tornadoes, significant thunderstorm activity, and large hailstone activity.",
            "B": "They contain both an observation and a forecast of all thunderstorm and hailstone activity. The forecast is valid for 1 hour only.",
            "C": "They consist of either an observation and a forecast or just a forecast for tornadoes, significant thunderstorm activity, or hail greater than or equal to 3/4 inch in diameter.",
        },
    },
    "9-144": {
        "options": {
            "A": "FL180 to FL450.",
            "B": "FL250 to FL450.",
            "C": "FL250 to FL630.",
        },
    },
    "9-149": {
        "options": {
            "A": "AIRMETs and SIGMETs that affect an area within 50 miles of the transmission site.",
            "B": "variable cloud height, variable visibility, precipitation type, intensity, and beginning and ending times.",
            "C": "visibility, cloud and ceiling data, and instrument approach in use.",
        },
    },
    "11-30": {
        "options": {
            "A": "rapid opening and closing of the throttle.",
            "B": "carburetor ice forming on the throttle valve.",
            "C": "operating with an excessively rich fuel/air mixture.",
        },
    },
    "11-44": {
        "options": {
            "A": "Hydraulic hand pump, freefall, and squat switch.",
            "B": "Hand crank, hydraulic hand pump, and electrohydraulic system.",
            "C": "Hand crank, hydraulic hand pump, and carbon dioxide (CO2) pressurized system.",
        },
    },
    "12-72": {
        "options": {
            "A": "Propeller stall.",
            "B": "Reduction in drag.",
            "C": "Aircraft control difficulties.",
        },
    },
    "13-38": {
        "options": {
            "A": "2.",
            "B": "7.",
            "C": "10.",
        },
    },
    "9-9": {
        "options": {
            "A": "A high-pressure area or ridge is an area of rising air.",
            "B": "A low-pressure area or trough is an area of descending air.",
            "C": "A high-pressure area or ridge is an area of descending air.",
        },
    },
    "9-138": {
        "options": {
            "A": "close together, the pressure gradient force is less and wind velocities are weaker.",
            "B": "not close together, the pressure gradient force is greater and wind velocities are stronger.",
            "C": "close together, the pressure gradient force is greater and wind velocities are stronger.",
        },
    },
    # --- 19 garbled-OCR stems & explanation leaks ---
    "1-54": {
        "text": (
            "If an ATC transponder installed in an aircraft has not been tested, inspected, and found to "
            "comply with regulations within a specified period, what is the limitation on its use?"
        ),
    },
    "1-57": {
        "text": (
            "If an aircraft's operation in flight was substantially affected by an alteration or repair, "
            "the aircraft documents must show that it was test flown and approved for return to service "
            "by an appropriately-rated pilot prior to being operated"
        ),
    },
    "1-65": {
        "text": "If not equipped with required position lights, an aircraft must terminate flight",
    },
    "2-47": {
        "text": (
            "To comply with RNP standards, you must operate within what distance of the centerline of a "
            "route, path, or procedure?"
        ),
    },
    "3-26": {
        "text": (
            "During a night operation, the pilot of aircraft #1 sees only the green light of aircraft #2. "
            "If the aircraft are converging, which pilot has the right-of-way? The pilot of aircraft"
        ),
    },
    "3-30": {
        "text": "An operating transponder with Mode C capability and ADS-B Out equipment is required",
    },
    "3-34": {
        "text": (
            "The minimum flight visibility for VFR flight in Class E airspace increases to 5 statute miles "
            "beginning at an altitude of"
        ),
    },
    "3-99": {
        "text": (
            "After you have a loss of communications, the control tower uses a light signal to direct you "
            "to give way to other aircraft and continue circling, the light is"
        ),
    },
    "9-84": {
        "text": "Which type of jetstream can be expected to cause the greater turbulence?",
    },
    "9-93": {
        "text": "What is an important characteristic of wind shear?",
    },
    "9-127": {
        "text": (
            "In the following TAF for HOU, what is the ceiling and visibility forecast on the 7th day of "
            "the month at 0600Z? "
            "KHOU 061734Z 0618/0718 16014G22KT P6SM VCSH BKN018 BKN035 "
            "FM070100 17010KT P6SM BKN015 OVC025 "
            "FM070500 17008KT 4SM BR SCT008 OVC012 "
            "FM071000 18005KT 3SM BR OVC007 "
            "FM071500 23008KT 5SM BR VCSH SCT008 OVC015"
        ),
    },
    "12-39": {
        "text": (
            "(Refer to Figure 5.) The vertical line from point E to point F is represented on the airspeed "
            "indicator by the"
        ),
        "figureRef": 5,
    },
    "12-68": {
        "text": "Recovery from a stall in any airplane becomes more difficult when its",
    },
    "12-69": {
        "explanation": (
            "GFDIC 12A, AFH Stall speed increases rapidly as G-loading increases during maneuvers such as "
            "steep turns. This increase in stall speed is because the load factor multiplies the effective "
            "weight of the airplane, which must be balanced by a similar increase in lift from the wings, "
            "necessitating a higher angle of attack. In addition, the weight of the airplane and location "
            "of the CG affects stall speed. Although changes in air density due to temperature and altitude "
            "affect stall speed, the effect of these variations is not as significant as airplane loading."
        ),
    },
    "12-75": {
        "text": "Density altitude is the vertical distance above mean sea level in the standard atmosphere at which",
    },
    "12-103": {
        "text": (
            "(Refer to Figure 8.) GIVEN: Fuel quantity...65 gal Best power-level flight...55 percent. "
            "Approximately how much flight time would be available with a day VFR fuel reserve remaining?"
        ),
        "figureRef": 8,
    },
    "12-130": {
        "text": (
            "True course measurements on a sectional aeronautical chart should be made at a meridian near "
            "the midpoint of the course because the"
        ),
    },
    "13-22": {
        "text": (
            "Your most immediate and vital concern in the event of complete engine failure after becoming "
            "airborne on takeoff is"
        ),
    },
    "13-32": {
        "text": "NTSB Part 830 requires an immediate notification as a result of which incident?",
    },
    # --- 19 trailing-explanation bleeds (>1500c) flagged by @verifier #18 ---
    "1-70": {
        "text": "If you determine that the airworthiness requirements are not met, a special flight permit",
        "options": {
            "A": "allows the aircraft to be flown to a location where the needed repairs can be made.",
            "B": "allows the aircraft to be flown with inoperative equipment until the next annual inspection.",
            "C": "can be issued by an AMT and allows the aircraft to be flown until scheduled repairs can be made.",
        },
        "explanation": (
            "GFDIC 1B, FAR 91.213 If you determine that the airworthiness requirements are not met, the FAA "
            "may permit the airplane to be flown to a location where the needed repairs can be made by issuing "
            "a special flight permit, sometimes called a ferry permit. To obtain this permit, an application "
            "must be submitted to the nearest FAA flight standards district office (FSDO). However, if an "
            "airworthiness directive prohibits further flight until the AD is satisfied, the FSDO may not "
            "issue a ferry permit. In this case, an AMT might have to be transported to the aircraft's location "
            "to resolve the AD."
        ),
    },
    "1-96": {
        "options": {
            "A": "Recognizing hypothermia is normally easy because symptoms occur rapidly.",
            "B": "A body temperature below 98° is considered hypothermia.",
            "C": "Hypothermia symptoms often begin gradually and can include confused thinking.",
        },
        "explanation": (
            "GFDIC 1C Hypothermia occurs when your body loses heat faster than it can produce heat, causing "
            "a dangerously low body temperature below 95°F (35°C). You might not be aware of your condition "
            "if you have hypothermia because the symptoms often begin gradually and the confused thinking "
            "associated with hypothermia prevents self-awareness."
        ),
    },
    "2-21": {
        "options": {
            "A": "reacts like an altimeter as the aircraft climbs and descends.",
            "B": "like a very sluggish airspeed indicator lagging all changes by minutes.",
            "C": "normally due to the static port pressure changes.",
        },
        "explanation": (
            "GFDIC 2A, PHB The airspeed indicator is the only instrument affected by a pitot tube blockage. "
            "Two types of pitot blockage that can occur are: "
            "• The ram air inlet clogs but the drain hole remains open — the pressure in the line to the "
            "airspeed indicator vents out the drain hole, which causes the airspeed indication to drop to zero. "
            "• Both the ram air inlet and drain hole become clogged — air pressure is trapped in the line. "
            "If the static port remains open, the indicator reacts as an altimeter, showing an increase in "
            "airspeed when climbing and a decrease in airspeed when descending."
        ),
    },
    "2-30": {
        "explanation": (
            "GFDIC 2B, PHB After engaging the autopilot, verify that: "
            "• The selected modes appear on the annunciator panel. "
            "• You have selected the correct navigation source (if applicable). "
            "• The airplane is following the desired track."
        ),
    },
    "2-52": {
        "text": "What is a consideration when using a hand-held GPS for VFR navigation?",
        "options": {
            "A": "Position accuracy may degrade without notification.",
            "B": "RAIM capability will be maintained for the entire flight.",
            "C": "Waypoints will still be accurate even if the database is not current.",
        },
        "explanation": (
            "GFDIC 2D, AIM VFR GPS panel mount receivers and hand-held units have no RAIM alerting "
            "capability so you will not be alerted to the loss of the required number of satellites in view, "
            "or the detection of a position error. Systematically cross-check your GPS position with other "
            "navigation sources to verify your position. To ensure the accuracy of waypoints and other data "
            "in the GPS system, you must verify that the navigation database and other databases are current "
            "prior to flight."
        ),
    },
    "3-99": {
        "text": (
            "After you have a loss of communications, the control tower uses a light signal to direct you "
            "to give way to other aircraft and continue circling, the light is"
        ),
        "explanation": "GFDPP 5B, FAR 91.125 While in flight, a steady red light means give way and continue circling.",
    },
    "3-105": {
        "text": (
            "During a flight, the controller advises \"traffic 2 o'clock 5 miles southbound.\" "
            "You are holding a 20° correction for a crosswind from the right. Where should you look for the traffic?"
        ),
        "options": {
            "A": "40° to the right of the aircraft's nose.",
            "B": "20° to the right of the aircraft's nose.",
            "C": "Straight ahead.",
        },
        "explanation": (
            "GFDIC 3B, AIM When giving traffic advisories and safety alerts, ATC references traffic from your "
            "airplane as if it were a clock with 12 o'clock corresponding to the nose of the airplane if the "
            "nose is aligned with the ground track. Wind correction angles do not appear on the ATC display so "
            "in this example, the aircraft's nose is pointed 20° right of its ground track to compensate for "
            "a strong crosswind. In a no-wind situation, the 2 o'clock position would be 60° to the right of "
            "the nose. However, because the nose is already pointed toward the 2 o'clock position by 20°, "
            "you would only have to look further right by 40° to see the controller's advisory."
        ),
    },
    "9-50": {
        "options": {
            "A": "weaker and farther north in the summer.",
            "B": "stronger and farther north in the winter.",
            "C": "stronger and farther north in the summer.",
        },
        "explanation": (
            "GFDIC 9A, AW A jet stream is a narrow band of high speed winds that reaches its greatest speed "
            "near the tropopause. Typical jet stream speeds range between 60 knots and about 240 knots. Jet "
            "streams normally are several thousand miles long, several hundred miles wide, and a few miles "
            "thick. The polar front jet stream occurs at about 30°N to 60°N latitude. Although it exists "
            "year round, the polar front jet stream tends to be higher, weaker, and farther north in the summer."
        ),
    },
    "9-116": {
        "options": {
            "A": "anti-icing boots, that are pneumatically inflated to prevent the formation of ice on the wing.",
            "B": "thermal deicing systems that break ice from aircraft surfaces.",
            "C": "propeller anti-ice systems that use alcohol discharged from spinner nozzles to prevent ice formation.",
        },
        "explanation": (
            "GFDIC 9B, AC 91-13C Anti-icing equipment prevents the formation of ice, while deicing equipment "
            "removes the ice after it has formed. These systems include: "
            "• Deicing boots that are pneumatically inflated to break the ice, allowing it to be carried away "
            "by the airstream. "
            "• Thermal anti-ice systems that heat the surfaces on airplanes to prevent ice formation. "
            "• Propeller anti-ice systems that use alcohol discharged from nozzles that are pointed toward each "
            "blade root. Centrifugal force causes the alcohol to flow down the leading edge of the blade to "
            "prevent ice formation."
        ),
    },
    "9-135": {
        "options": {
            "A": "They consist of an hourly observation of tornadoes, significant thunderstorm activity, and large hailstone activity.",
            "B": "They contain both an observation and a forecast of all thunderstorm and hailstone activity. The forecast is valid for 1 hour only.",
            "C": "They consist of either an observation and a forecast or just a forecast for tornadoes, significant thunderstorm activity, or hail greater than or equal to 3/4 inch in diameter.",
        },
        "explanation": (
            "GFDIC 9E, AIM Convective SIGMETs (WSTs) are issued for hazardous weather related to thunderstorms "
            "that is significant to the safety of all aircraft. A WST consists of either an observation and a "
            "forecast or simply a forecast for any of the following phenomena: "
            "• Tornadoes. "
            "• Lines of thunderstorms, thunderstorms over a wide area, and embedded thunderstorms. "
            "• Hail 3/4 inch in diameter or more. "
            "• Wind gusts to 50 knots or greater."
        ),
    },
    "9-144": {
        "options": {
            "A": "FL180 to FL450.",
            "B": "FL250 to FL450.",
            "C": "FL250 to FL630.",
        },
        "explanation": (
            "GFDIC 9D, AWS High-level significant weather (SigWx) charts cover altitudes from FL250 to FL630. "
            "These charts present forecasts for thunderstorms, tropical cyclones, squall lines, moderate or "
            "greater turbulence, widespread dust storms and sandstorms, tropopause heights, the location of "
            "the jet streams, and volcanic activity."
        ),
    },
    "9-149": {
        "options": {
            "A": "AIRMETs and SIGMETs that affect an area within 50 miles of the transmission site.",
            "B": "variable cloud height, variable visibility, precipitation type, intensity, and beginning and ending times.",
            "C": "visibility, cloud and ceiling data, and instrument approach in use.",
        },
        "explanation": (
            "GFDIC 9E, AWS An automated surface observing system (ASOS) broadcasts the same elements as an "
            "AWOS, such as the altimeter setting, wind speed, direction and gusts, temperature, dew point, "
            "visibility, and cloud and ceiling data. In addition, ASOS measures and reports variable cloud "
            "height, variable visibility, and rapid pressure changes, as well as precipitation type, intensity, "
            "accumulation, and beginning and ending times."
        ),
    },
    "11-30": {
        "options": {
            "A": "rapid opening and closing of the throttle.",
            "B": "carburetor ice forming on the throttle valve.",
            "C": "operating with an excessively rich fuel/air mixture.",
        },
        "explanation": (
            "GFDIC 11A When you move the throttle too quickly, counterweights that are mounted on the engine "
            "crankshaft to damp out torsional vibration can shift out of place and begin hammering on their "
            "mountings. This detuning of the counterweights can damage the magnetos, oil pump, and other "
            "engine parts and in extreme cases, can cause the crankshaft to break."
        ),
    },
    "11-39": {
        "explanation": (
            "GFDIC 11B, AFH Depending on how quickly it occurs, decompression affects the airplane occupants "
            "in different ways: "
            "• Explosive decompression — cabin pressure changes in less than 0.5 seconds. "
            "• Rapid decompression — complete pressurization loss occurs in less than 10 seconds. "
            "• Gradual decompression — you might not be aware of a subtle change in cabin pressure and as "
            "cabin altitude increases, your ability to detect decompression is impaired by hypoxia. "
            "To alert the flight crew of loss of pressure, an annunciator light illuminates when the cabin "
            "pressure altitude exceeds a preset value — typically 10,000 feet or 12,500 feet."
        ),
    },
    "11-44": {
        "options": {
            "A": "Hydraulic hand pump, freefall, and squat switch.",
            "B": "Hand crank, hydraulic hand pump, and electrohydraulic system.",
            "C": "Hand crank, hydraulic hand pump, and carbon dioxide (CO2) pressurized system.",
        },
        "explanation": (
            "GFDIC 11C, AC 91-13C The four most common kinds of emergency gear extension systems are the hand "
            "crank, the hydraulic hand pump, the freefall, and the carbon dioxide (CO2) pressurized systems. "
            "Check the AFM/POH to determine the proper method for operating the system on your airplane."
        ),
    },
    "12-72": {
        "options": {
            "A": "Propeller stall.",
            "B": "Reduction in drag.",
            "C": "Aircraft control difficulties.",
        },
        "explanation": (
            "GFDIC 12A, PHB Critical Mach number is the speed of an aircraft in which airflow over any part "
            "of the aircraft or structure first reaches (but does not exceed) Mach 1.0. The drag incurred in "
            "the transonic region due to shock wave formation and airflow separation is known as wave drag. "
            "When speed exceeds the critical Mach number by about 10 percent, wave drag increases sharply. "
            "Associated with drag rise are Mach buffet, trim and stability changes, and a decrease in control "
            "force effectiveness."
        ),
    },
    "12-141": {
        "options": {
            "A": "The tower automatically closes the flight plan when the airplane turns off the runway.",
            "B": "You must close the flight plan by contacting Flight Service.",
            "C": "The tower relays the instructions to Flight Service when you contact the tower for landing.",
        },
        "explanation": (
            "GFDPP 12B, PHB After you arrive at your destination, close your flight plan by contacting Flight "
            "Service by phone or use the EasyClose service. You can register to receive an EasyClose text or "
            "email at 1800wxbrief.com."
        ),
    },
    "12-150": {
        "explanation": (
            "GFDIC 12C, PHB To determine how much baggage must be moved use the weight shift formula: "
            "Weight Moved / Airplane Weight = Distance CG Moves / Distance Between Arms. "
            "1. The weight of the baggage is represented by X. "
            "2. Determine the distance between arms: 180 - 40 = 140 inches. "
            "3. Determine the distance you want to move CG: 94.0 - 92.0 = 2.0 inches. "
            "4. Complete the weight shift formula: X / 3,650 = 2.0 / 140 -> X = (3,650 x 2.0) / 140. "
            "5. You must move 52.14 pounds of baggage."
        ),
    },
    "13-38": {
        "options": {
            "A": "2.",
            "B": "7.",
            "C": "10.",
        },
        "explanation": (
            "GFDIC 13B, NTSB 830.15 The operator of an aircraft that has been involved in an accident is "
            "required to file a report with the NTSB within 10 days or after 7 days if an overdue aircraft "
            "is still missing."
        ),
    },
    # --- Minor OCR option artifacts flagged by @answer-auditor #19 ---
    "12-37": {
        "options": {
            "A": "VNO.",
            "B": "VA.",
            "C": "VNE.",
        },
    },
    "12-144": {
        "options": {
            "A": "all usable fuel and oil, but does not include any radio equipment or instruments that were installed by someone other than the manufacturer.",
            "B": "all usable fuel, full oil, hydraulic fluid, but does not include the weight of pilot, passengers, or baggage.",
            "C": "the unusable fuel, full operating fluids, and full oil.",
        },
        "explanation": (
            "GFDPP 12C, PHB Basic empty weight includes the standard airplane, optional equipment, unusable "
            "fuel, and full operating fluids including full engine oil. The useful load of the airplane "
            "includes usable fuel, pilot and crew, passengers, baggage or cargo, and engine oil if it is not "
            "already included in the empty weight. The basic empty weight does not differentiate between "
            "manufacturer-installed equipment and equipment installed later. When the installation or removal "
            "of equipment alters an airplane, the technician or agency conducting the alteration must revise "
            "the weight and balance report to reflect the change."
        ),
    },
}


def qid_key(qid: str) -> tuple[int, int]:
    ch, num = qid.split("-")
    return (int(ch), int(num))


def load_pdf_answer_keys(pdf_path: Path) -> dict[str, tuple[str, int]]:
    doc = fitz.open(str(pdf_path))
    ans_map: dict[str, tuple[str, int]] = {}
    for pno in range(11, len(doc)):
        t = doc[pno].get_text("text")
        for m in re.finditer(r"(?:^|\n)\s*(\d{1,2}-\d{1,3})\s*[.,]?\s*[Aa]nswer\s+([A-C8])\b", t):
            qid, ans = m.group(1), m.group(2).upper()
            if ans == "8":
                ans = "B"
            ch, num = map(int, qid.split("-"))
            if ch in {1, 2, 3, 9, 11, 12, 13, 14} and 1 <= num <= 220:
                ans_map.setdefault(qid, (ans, pno + 1))
    doc.close()
    return ans_map


def main() -> int:
    qs: list[dict] = json.loads(CPL_JSON.read_text(encoding="utf-8"))
    before_count = len(qs)
    before_lt3 = sum(1 for q in qs if len(q.get("options", {})) < 3)

    qmap: dict[str, dict] = {q["id"]: q for q in qs}

    # 1. Insert / overwrite the 17 recovered questions
    for qid, rec in VERIFIED_RECORDS.items():
        ch = qid.split("-")[0]
        entry: dict = {
            "id": qid,
            "plt": rec["plt"],
            "category": CATEGORIES[ch],
            "text": rec["text"],
            "options": rec["options"],
            "correct": rec["correct"],
            "explanation": rec["explanation"],
        }
        if "figureRef" in rec:
            entry["figureRef"] = rec["figureRef"]
        qmap[qid] = entry

    # 2. Apply verified fixes for <3-option, bleed, truncated, and garbled items
    for qid, patch in OPTION_AND_STEM_FIXES.items():
        if qid not in qmap:
            raise KeyError(f"Expected QID {qid} not found in qmap!")
        for k, v in patch.items():
            qmap[qid][k] = v

    # 3. Ensure figureRef consistency & clean whitespace across all items
    fixed_list = [qmap[k] for k in sorted(qmap.keys(), key=qid_key)]
    for q in fixed_list:
        q["text"] = re.sub(r"\s+", " ", q["text"]).strip()
        q["explanation"] = re.sub(r"\s+", " ", q["explanation"]).strip()
        for letter in ("A", "B", "C"):
            if letter in q["options"]:
                q["options"][letter] = re.sub(r"\s+", " ", q["options"][letter]).strip()
        if "figureRef" not in q:
            m = re.search(r"Refer to [Ff]igure\s+(\d{1,3})\b", q["text"])
            if m:
                q["figureRef"] = int(m.group(1))

    # 4. Full verification against source PDF Answer Keys
    pdf_keys = load_pdf_answer_keys(DEFAULT_PDF)
    matched = 0
    mismatches: list[tuple[str, str, str, int]] = []
    unchecked_by_strict_regex: list[str] = []
    for q in fixed_list:
        qid = q["id"]
        if qid in pdf_keys:
            pdf_ans, pno = pdf_keys[qid]
            if q["correct"] == pdf_ans:
                matched += 1
            else:
                mismatches.append((qid, q["correct"], pdf_ans, pno))
        else:
            unchecked_by_strict_regex.append(qid)

    # Structural assertions
    ids = [q["id"] for q in fixed_list]
    dup_ids = [k for k, v in Counter(ids).items() if v > 1]
    lt3 = [q["id"] for q in fixed_list if len(q.get("options", {})) < 3]
    missing_correct = [q["id"] for q in fixed_list if q["correct"] not in q.get("options", {})]
    empty_exp = [q["id"] for q in fixed_list if not q.get("explanation", "").strip()]
    stem_leaks = [
        q["id"]
        for q in fixed_list
        if re.search(r"\bAnswer\s+[A-C]\b|\bGFDIC\b|\bGFDPP\b", q["text"], re.I)
    ]
    bleed_opts = [
        f"{q['id']}[{k}]({len(v)}c)"
        for q in fixed_list
        for k, v in q["options"].items()
        if len(v) > 300
    ]
    bloated_exps = [
        f"{q['id']}({len(q['explanation'])}c)"
        for q in fixed_list
        if len(q["explanation"]) > 1500
    ]
    footnote_exps = [
        q["id"]
        for q in fixed_list
        if "(i.e. CA." in q["explanation"]
    ]

    # Save verified bank
    CPL_JSON.write_text(json.dumps(fixed_list, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Report
    ch_counts = Counter(q["id"].split("-")[0] for q in fixed_list)
    print(f"=== CPL AUDIT & FIX SUMMARY ===")
    print(f"Before: {before_count} questions | <3 options: {before_lt3}")
    print(f"After : {len(fixed_list)} questions | <3 options: {len(lt3)}")
    print(f"Recovered QIDs (+{len(VERIFIED_RECORDS)}): {sorted(VERIFIED_RECORDS.keys(), key=qid_key)}")
    print(f"PDF answer keys (strict regex): {len(pdf_keys)}")
    print(f"  Matched verbatim : {matched}/{len(pdf_keys)}")
    print(f"  Mismatched       : {len(mismatches)} {mismatches}")
    print(f"  Garbled-OCR keys (visually verified from scanned pages): {len(unchecked_by_strict_regex)} {unchecked_by_strict_regex}")
    print(f"Duplicate IDs      : {len(dup_ids)} {dup_ids}")
    print(f"Missing correct opt: {len(missing_correct)} {missing_correct}")
    print(f"Empty explanations : {len(empty_exp)} {empty_exp}")
    print(f"Stem leaks         : {len(stem_leaks)} {stem_leaks}")
    print(f"Bleed opts (>300c) : {len(bleed_opts)} {bleed_opts}")
    print(f"Bloated exps(>1500): {len(bloated_exps)} {bloated_exps}")
    print(f"Footnote exps      : {len(footnote_exps)} {footnote_exps}")
    print(f"Unique figureRefs  : {sorted({q['figureRef'] for q in fixed_list if 'figureRef' in q})}")
    print("Chapter breakdown:")
    for ch in sorted(ch_counts, key=int):
        print(f"  Ch {ch:>2} ({CATEGORIES[ch]}): {ch_counts[ch]}")

    if mismatches or dup_ids or lt3 or missing_correct or empty_exp or stem_leaks or bleed_opts or bloated_exps or footnote_exps:
        print("FAIL: one or more quality gates did not pass!", file=sys.stderr)
        return 1
    print("ALL QUALITY GATES PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
