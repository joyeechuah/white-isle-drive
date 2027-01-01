// The page the tests drive: the shipping index.html, read from disk on every run, with test hooks added in
// memory. index.html itself is never changed, so the tests always exercise the code players get.
//
// The hooks only add ways to look inside the game, plus two small helpers:
//   window.__T      read access to the game's internal state and functions (the game code is wrapped in a
//                   function, so nothing is reachable from outside otherwise)
//   window.__DTMAX  lets a test take bigger time steps through scripted scenes (the garage exit)
//   window.__AUD    counts impact sounds
//   window.__NORENDER  set by a test before the page loads: the 3D scene is never drawn (much faster)
// Each edit must match exactly once. If the game's code changes so that one no longer matches, the tests stop
// with a message saying which, rather than quietly testing something else.
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");

// internal names the tests read; each is exposed as a getter, so the value is always the live one, and a name
// that no longer exists fails only the tests that use it, with "<name> is not defined"
const NAMES = (
  "seaReflectionSize resLow resetResolutionSample TOUCH downforce vCorner vCornerDown PR_MAX exitSeq curCarEnv carIndoors WARM AC AU BOATS CARS DEALER DEALER_MARK EDGES EVENTS FR GARAGE_CAP H HOUSE JOBS JOB_R LANDMARKS LANDMARK_REWARD MV " +
  "NODES P PASSPORT_BONUS PH PHOTO_LOOKS PZ RADARS RES ROADS SAVE_KEY SHOW STARTERS TODS TRAFFIC VTL W " +
  "adaptRes updateRadars applyDayNight aquaLight attachCar camMode camera carById closeDealer closeMap curCar curId cycleCam dPick dSel " +
  "discoverLandmark drawMap driveUpdate collidePlayer showDamageSmoke spawnTraffic earn edgePos endTestDrive ev fastTravel finishEvent updateEvent endEvent fishT fitZoom updateHUD " +
  "WARN brakeSoon foam foundCount gPick gSel gW goDrive goGarage gps grassT groundH hudOn job jobEnd jobRestart jobStart " +
  "jobTarget jobsClose jobsOpen keys mapToWorld mapZoomAt nearestRoad nearestRoadGlobal openDealer openIntro " +
  "openMap updateCam camBoom shake openMapPopup pad passportClose passportOpen pauseOff pauseOn pc persist photoCapture photoEnter " +
  "photoExit photoLook photoLookSet photoReset photoRollSet photoSteerSet photoGridSet photoTrafficSet phMmToFov phFovToMm prNow promptAct renderer resetToRoad routeBetween save scene " +
  "seaT setGPS clearGPS setState skyClock skyU startEvent startTestDrive state updateStreak streakReset testDrive " +
  "updatePrompt zoneAt medalOf ghostFor Hf LM_R gates fadeThen layoutHUD show audioOn acResume MUSIC SONGS songFetch musicTick musicWant photoFrame finishTestDrive gateOf trackRoute trackRouteFull mapMarkers CAMV snapCam DIFFS setDiff raceRewards GH ghostAt ghostTimeAt evDirs updateTraffic GP TILT steerIn STEER_SENS pollPad CUPS cupTimes cupsOpen PROF carShape cabinPaint GO garageWant garageCam HOUSE_MESHES SPOTS gW GO_STAGE custOpen custClose modsOf modCost MOD_OPTS carMeshes showMeshes getCar rebuildCar PLATE_TEX HD junctionAt RT TEDGES cupStart modsInPlace cupBlocked showResult SIDE buildHeroCar disposeHeroCar SHAPE_CACHE COCKPIT_CACHE CAR_ENV STUDIO_ENV ghostModel buildTrafficCar updateCarEnv rebuildCarModels tabStop tabIdle frame CL CLOUD_KEY FIREBASE_CONFIG fbAdapter clSync clProg clFresh clOpen lvlOf gaugeCv GAUGE drawGauges CAMS COCKPIT_FOVS COCKPIT_CAM WTH WEATHERS ROAD_MATS ROAD_WET_U lampFactor worldNight applyWeather updateWeather weatherSet stepPlayer headLight fillLight TRAFFIC_MATS poolMat stars water sun hemi PERF RPL RPL_SPEEDS RPL_CAMS resRivals replayReset replayBounds replayRecord replayApplyAt replayEnter replayExit replaySeek replayTogglePlay replaySpeedNext replayCamNext toast VILLAS obstaclesNear surfH meshH inTown CRUSH updateCrush audioInit songDecode RES streakAction streakCrash RAIN rainDrops"
).split(/\s+/);

const EDITS = [
  {
    name: "test hooks after boot()",
    find: "\nboot();\n})();",
    replace:
      "\nboot();\nwindow.__T={" +
      NAMES.map((n) => `get ${n}(){return ${n}}`).join(",") +
      ",set camMode(v){camMode=v},set camBoom(v){camBoom=v},set shake(v){shake=v}};\n" +
      // logic tests switch 3D drawing off from the start (see game.js)
      "if(window.__NORENDER){renderer.__draw=renderer.render;renderer.render=function(){}}\n})();",
  },
  {
    name: "time step cap (window.__DTMAX)",
    find: ",dt=Math.min(.05,raw)",
    replace: ",dt=Math.min(window.__DTMAX||.05,raw)",
  },
  {
    name: "impact sound counter (window.__AUD)",
    find: "function playThump(v){",
    replace: "function playThump(v){window.__AUD=(window.__AUD||0)+1;",
  },
];

function count(hay, needle) {
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
}

// source: the page to instrument, index.html from disk unless a test passes its own copy. A checkout on Windows can
// have CRLF line endings; they're made LF first so the edits match either way. The browser's HTML parser turns
// every CRLF into LF before it reads the page, so this serves the page the game would have run anyway
function instrumentedPage(source = fs.readFileSync(path.join(ROOT, "index.html"), "utf8")) {
  let html = source.replace(/\r\n/g, "\n");
  for (const e of EDITS) {
    const n = count(html, e.find);
    if (n !== 1)
      throw new Error(
        `tests/support/instrument.js: the "${e.name}" edit expects ${JSON.stringify(e.find)} once in index.html, found ${n}. ` +
          "The game's code has changed there; update the edit to match."
      );
    html = html.replace(e.find, () => e.replace);
  }
  return html;
}

module.exports = { instrumentedPage, NAMES, ROOT };
