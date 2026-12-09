import app from "./app.js";
import { tickClassSchedule } from "./lib/class-schedule.js";

const PORT = Number(process.env.PORT || 5000);

// Daily class assignments are materialised continuously: the server creates
// today's room and adds the in-app reminder. Running this every minute also
// covers restarts and clock drift.
async function scheduleTick() {
  try {
    await tickClassSchedule();
  } catch (e) {
    console.error("[class schedule]", e.message);
  }
}

app.listen(PORT, () => {
  console.log(`Quran LMS API running on http://localhost:${PORT}`);
  scheduleTick();
  setInterval(scheduleTick, 60000).unref();
});
