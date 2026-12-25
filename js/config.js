// ===== Fill these in before running the study (plain script: no build step needed after editing) =====
window.STACKLAB_CONFIG = {
  // "pilot" while friends test the site, "main" for the IRB-approved study (stored with every record)
  PHASE: "pilot",
  // Google Apps Script web-app URL that stores the data (see apps_script/README.md). Empty = no upload (download button only).
  ENDPOINT: "https://script.google.com/macros/s/AKfycbyJT2GgzTCZ1CUzW7B6cYA_oF-qfk0q9uyV1c1bJAEbJM6Oxgr11zLZ3CDRWD260wZ05A/exec",
  // Shown on the consent / debrief pages
  STUDY_TITLE: "블록 퍼즐 게임 경험 연구",
  PI: "Ahyun Lee (이아현), Assistant Professor",
  AFFIL: "Department of Intelligence Media Engineering, Hanbat National University (국립한밭대학교 지능미디어공학과)",
  CONTACT: "ahyun@hanbat.ac.kr",
  IRB_CONTACT: "[소속 기관 IRB 연락처]",
  IRB_NO: "[IRB 승인(면제) 번호]",
  // durations in seconds (total play time = PRACTICE + 2 x GAME (+ optional BONUS) = 3.75 (4.75) min)
  PRACTICE: 45,
  GAME: 90,
  BONUS: 60,
  // director conditions randomised against the fair game (one per participant)
  DIRECTED: ["kl_low", "kl_high", "greedy"],
  // goal of a 90 s game = clamp(2 x practice lines + 2, 4, GOAL_CAP)
  GOAL_CAP: 48,
  VERSION: "0.3.1",
};
