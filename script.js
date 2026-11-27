
const locations = {
  "EG-001": "Du befindest dich am Haupteingang.",
  "EG-002": "Du befindest dich im Erdgeschoss, Flur A.",
  "EG-003": "Vor dir befindet sich Raum 12.",
  "EG-004": "Du befindest dich vor dem Aufzug.",
  "OG-001": "Du befindest dich im Obergeschoss, Flur A."
};

const QR_WIDTH_METERS = 0.10;
const CAMERA_FOV = 70;

const statusText = document.getElementById("status");
const locationDisplay = document.getElementById("location");
const startButton = document.getElementById("startButton");
const stopButton = document.getElementById("stopButton");
const repeatButton = document.getElementById("repeatButton");

let scanner = null;
let scanning = false;
let lastCode = "";
let lastAnnouncement = "";
let lastSeenAt = 0;
let barcodeDetector = null;
let distanceTimer = null;
let measuredDistances = {};
let measuring = false;

function speak(message, callback = null) {
  if (!("speechSynthesis" in window)) {
    statusText.textContent = "Sprachausgabe nicht verfügbar.";
    return;
  }

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(message);
  utterance.lang = "de-DE";
  utterance.rate = 0.9;

  if (callback) utterance.onend = callback;

  window.speechSynthesis.speak(utterance);
}

function formatDistance(distance) {
  if (!Number.isFinite(distance)) return "";

  if (distance < 1) {
    const cm = Math.round(distance * 100 / 10) * 10;
    return `Ungefähr ${cm} Zentimeter entfernt.`;
  }

  const rounded = Math.round(distance * 2) / 2;

  return `Ungefähr ${rounded.toLocaleString("de-DE")} Meter entfernt.`;
}

function startDistanceMeasurement() {
  if (!("BarcodeDetector" in window)) {
    barcodeDetector = null;
    return;
  }

  try {
    barcodeDetector = new BarcodeDetector({
      formats: ["qr_code"]
    });

    measuring = true;

    distanceTimer = setInterval(async () => {
      if (!measuring || !barcodeDetector) return;

      const video = document.querySelector("#reader video");

      if (!video || video.readyState < 2) return;

      try {
        const codes = await barcodeDetector.detect(video);

        for (const code of codes) {
          if (!locations[code.rawValue]) continue;

          const width = Math.max(
            code.boundingBox.width,
            code.boundingBox.height
          );

          if (width <= 0) continue;

          const fov = CAMERA_FOV * Math.PI / 180;
          const focalLength =
            video.videoWidth / (2 * Math.tan(fov / 2));

          const distance =
            (QR_WIDTH_METERS * focalLength) / width;

          if (distance >= 0.1 && distance <= 10) {
            measuredDistances[code.rawValue] = {
              distance: distance,
              time: Date.now()
            };
          }
        }
      } catch (error) {
        // Einzelne fehlgeschlagene Messungen ignorieren.
      }
    }, 400);

  } catch (error) {
    barcodeDetector = null;
  }
}

function getDistanceAnnouncement(code) {
  const result = measuredDistances[code];

  if (!result) return "";

  // Nur aktuelle Messungen verwenden.
  if (Date.now() - result.time > 2500) return "";

  return formatDistance(result.distance);
}

function onScanSuccess(decodedText) {
  const code = decodedText.trim();
  const now = Date.now();

  if (code === lastCode && now - lastSeenAt < 8000) {
    return;
  }

  lastCode = code;
  lastSeenAt = now;

  const announcement = locations[code];

  if (announcement) {
    lastAnnouncement = announcement;

    locationDisplay.textContent = announcement;
    statusText.textContent = "Standort erkannt: " + code;

    // Zuerst die bisherige Standortansage.
    speak(announcement, () => {

      // Danach die zuletzt gemessene Entfernung.
      const distanceText = getDistanceAnnouncement(code);

      if (distanceText) {
        locationDisplay.textContent =
          announcement + " " + distanceText;

        speak(distanceText);
      } else {
        statusText.textContent =
          "Standort erkannt. Entfernung momentan nicht messbar.";

        speak("Entfernung momentan nicht messbar.");
      }
    });

  } else {
    lastAnnouncement = "";

    locationDisplay.textContent =
      "Unbekannter QR-Code: " + code;

    statusText.textContent =
      "Unbekannter QR-Code erkannt.";

    speak("Unbekannter QR-Code.");
  }
}

async function startScanner() {
  if (scanning) return;

  if (typeof Html5Qrcode === "undefined") {
    statusText.textContent =
      "QR-Bibliothek nicht geladen. Bitte Internetverbindung prüfen.";

    speak("Die QR-Erkennung konnte nicht geladen werden.");
    return;
  }

  startButton.disabled = true;
  statusText.textContent = "Kamera wird gestartet …";

  try {
    scanner = new Html5Qrcode("reader");

    await scanner.start(
      { facingMode: "environment" },
      {
        fps: 10,
        qrbox: { width: 250, height: 250 }
      },
      onScanSuccess
    );

    scanning = true;

    statusText.textContent =
      "Kamera aktiv. Suche QR-Codes.";

    stopButton.disabled = false;

    startDistanceMeasurement();

  } catch (error) {
    console.error(error);

    statusText.textContent =
      "Kamera nicht gestartet. Bitte Berechtigung und HTTPS prüfen.";

    speak("Die Kamera konnte nicht gestartet werden.");

    scanner = null;
    startButton.disabled = false;
  }
}

async function stopScanner() {
  if (!scanner || !scanning) return;

  stopButton.disabled = true;

  try {
    measuring = false;

    if (distanceTimer) {
      clearInterval(distanceTimer);
      distanceTimer = null;
    }

    await scanner.stop();
    await scanner.clear();

    scanner = null;
    scanning = false;
    lastCode = "";
    measuredDistances = {};

    statusText.textContent =
      "Kamera ist ausgeschaltet.";

    startButton.disabled = false;

  } catch (error) {
    console.error(error);

    statusText.textContent =
      "Fehler beim Stoppen der Kamera.";

    stopButton.disabled = false;
  }
}

startButton.addEventListener("click", startScanner);
stopButton.addEventListener("click", stopScanner);

repeatButton.addEventListener("click", () => {
  if (!lastAnnouncement) {
    speak("Bisher wurde kein bekannter Standort erkannt.");
    return;
  }

  speak(lastAnnouncement, () => {
    const distanceText = getDistanceAnnouncement(lastCode);

    if (distanceText) {
      speak(distanceText);
    } else {
      speak("Entfernung momentan nicht messbar.");
    }
  });
});
