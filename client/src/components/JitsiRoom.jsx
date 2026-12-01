import { useEffect, useRef, useState } from "react";

// Jitsi external_api.js is loaded once per domain
const scriptPromises = new Map();

function loadExternalApi(domain) {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only."));
  if (scriptPromises.has(domain)) return scriptPromises.get(domain);

  const promise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-jitsi-domain="${domain}"]`);
    if (existing) {
      if (window.JitsiMeetExternalAPI) return resolve();
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Jitsi script failed to load.")), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = `https://${domain}/external_api.js`;
    script.async = true;
    script.dataset.jitsiDomain = domain;
    script.onload = () => {
      if (window.JitsiMeetExternalAPI) resolve();
      else reject(new Error("Jitsi API is not available."));
    };
    script.onerror = () =>
      reject(new Error(`Jitsi (${domain}) could not be reached. Check your internet connection or ad blocker.`));
    document.head.appendChild(script);
  });

  scriptPromises.set(domain, promise);
  promise.catch(() => scriptPromises.delete(domain));
  return promise;
}

// Icon for the record button in the Jitsi toolbar (external API custom button)
const RECORD_ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="#e03131" stroke="#ffffff" stroke-width="2"/></svg>'
  );

// Production Jitsi config: no prejoin/welcome screen, mic and camera on,
// Keep only essential toolbar buttons (mic/camera stay visible in narrow iframes)
const configOverwrite = {
  prejoinConfig: { enabled: false },
  prejoinPageEnabled: false,
  disableDeepLinking: true,
  enableWelcomePage: false,
  enableClosePage: false,
  defaultLanguage: "en",
  disableThirdPartyRequests: true,
  startWithAudioMuted: false,
  startWithVideoMuted: false,
  startScreenSharing: false,
  hideConferenceSubject: true,
  hideConferenceTimer: false,
  subject: " ",
  enableNoAudioDetection: false,
  enableNoisyMicDetection: false,
  notifications: [],
  readOnlyName: true,
  toolbarButtons: [
    "microphone",
    "camera",
    "desktop",
    "chat",
    "participants-pane",
    "raisehand",
    "tileview",
    "fullscreen",
    "settings",
    "hangup",
  ],
  customToolbarButtons: [{ id: "lms-record", iconURL: RECORD_ICON, tooltip: "Record class" }],
  buttonsWithNotifyClick: ["lms-record"],
};

const interfaceConfigOverwrite = {
  APP_NAME: "Quran Academy",
  NATIVE_APP_NAME: "Quran Academy",
  PROVIDER_NAME: "Quran Academy",
  SHOW_JITSI_WATERMARK: false,
  SHOW_WATERMARK_FOR_GUESTS: false,
  SHOW_BRANDING_WATERMARK: false,
  SHOW_POWERED_BY: false,
  JITSI_WATERMARK_LINK: "",
  BRAND_WATERMARK_LINK: "",
  MOBILE_APP_PROMO: false,
  DISABLE_JOIN_LEAVE_NOTIFICATIONS: true,
  TOOLBAR_ALWAYS_VISIBLE: true,
  DEFAULT_BACKGROUND: "#0f1720",
  HIDE_INVITE_MORE_HEADER: true,
  ENABLE_DIAL_OUT: false,
};

export default function JitsiRoom({ domain, roomName, displayName, onJoined, onLeft, onRecord, onError }) {
  const holderRef = useRef(null);
  const apiRef = useRef(null);
  const leftRef = useRef(false);
  const joinedRef = useRef(false);
  const [status, setStatus] = useState("loading"); // loading | ready | live | left | fallback
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    leftRef.current = false;
    joinedRef.current = false;
    setStatus("loading");
    setError("");

    (async () => {
      try {
        await loadExternalApi(domain);
        if (cancelled || !holderRef.current) return;

        const api = new window.JitsiMeetExternalAPI(domain, {
          roomName,
          parentNode: holderRef.current,
          width: "100%",
          height: "100%",
          userInfo: { displayName },
          configOverwrite,
          interfaceConfigOverwrite,
        });
        apiRef.current = api;

        api.addEventListener("videoConferenceJoined", () => {
          if (cancelled || joinedRef.current) return;
          joinedRef.current = true;
          setStatus("live");
          onJoined?.();
        });

        // Iframe is ready — remove the loading overlay
        setStatus((s) => (s === "loading" ? "ready" : s));

        const leave = () => {
          if (cancelled || leftRef.current) return;
          leftRef.current = true;
          setStatus("left");
          onLeft?.();
        };
        api.addEventListener("videoConferenceLeft", leave);
        api.addEventListener("readyToClose", leave);

        // Custom record button in the toolbar (next to mic/camera)
        api.addEventListener("toolbarButtonClicked", (e) => {
          if (e?.key === "lms-record") onRecord?.();
        });

        api.addEventListener("errorOccurred", (e) => {
          console.warn("[jitsi]", e);
        });
      } catch (e) {
        if (cancelled) return;
        setStatus("fallback");
        setError(e.message || "Jitsi failed to load.");
        onError?.(e);
      }
    })();

    return () => {
      cancelled = true;
      const api = apiRef.current;
      apiRef.current = null;
      try {
        api?.dispose();
      } catch {
        // already disposed
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain, roomName, displayName]);

  // If the external API fails, keep the class running in a basic iframe
  if (status === "fallback") {
    const hash = [
      `userInfo.displayName="${encodeURIComponent(displayName)}"`,
      "config.prejoinPageEnabled=false",
      "config.prejoinConfig.enabled=false",
      "config.disableDeepLinking=true",
      "config.startWithAudioMuted=false",
      "config.startWithVideoMuted=false",
    ].join("&");
    return (
      <div className="jitsi-shell">
        <div className="jitsi-note">
          Advanced Jitsi API failed to load — the class is running in basic mode.{" "}
          {error ? <span className="muted small">{error}</span> : null}
        </div>
        <iframe
          className="jitsi-iframe"
          title={`Jitsi room ${roomName}`}
          src={`https://${domain}/${roomName}#${hash}`}
          allow="camera; microphone; fullscreen; display-capture; autoplay; clipboard-write; encrypted-media"
          referrerPolicy="no-referrer"
        />
      </div>
    );
  }

  return (
    <div className="jitsi-shell">
      {status === "loading" && (
        <div className="jitsi-loading">
          <span className="spinner" />
          Loading meeting room...
        </div>
      )}
      <div ref={holderRef} className="jitsi-holder" />
    </div>
  );
}
