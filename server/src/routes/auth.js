import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
const SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

// --- simple in-memory login throttle (free, no extra dependency) ---
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const loginAttempts = new Map();

const attemptKey = (req, email) => `${req.ip || "unknown"}|${email}`;

function readAttempts(key) {
  const rec = loginAttempts.get(key);
  if (!rec) return { count: 0, first: Date.now() };
  if (Date.now() - rec.first > LOGIN_WINDOW_MS) return { count: 0, first: Date.now() };
  return rec;
}

function tooManyAttempts(rec) {
  return rec.count >= LOGIN_MAX_ATTEMPTS;
}

function noteFailedAttempt(key) {
  const rec = readAttempts(key);
  rec.count += 1;
  loginAttempts.set(key, rec);
  if (loginAttempts.size > 5000) {
    for (const [k, v] of loginAttempts) {
      if (Date.now() - v.first > LOGIN_WINDOW_MS) loginAttempts.delete(k);
    }
  }
}


const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
  status: u.status,
});

const signToken = (u) =>
  jwt.sign({ id: u.id, role: u.role, name: u.name, email: u.email }, SECRET, {
    expiresIn: "7d",
  });

router.post("/register", async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const phone = String(req.body.phone || "").trim() || null;
    const password = String(req.body.password || "");
    const role = req.body.role === "teacher" ? "teacher" : "student";

    if (name.length < 3)
      return res.status(400).json({ error: "Name must be at least 3 characters." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return res.status(400).json({ error: "Please enter a valid email address." });
    if (password.length < 6)
      return res.status(400).json({ error: "Password must be at least 6 characters." });

    const [exists] = await pool.query("SELECT id FROM users WHERE email = ? LIMIT 1", [email]);
    if (exists.length)
      return res.status(409).json({ error: "This email is already registered." });

    const hash = await bcrypt.hash(password, 10);
    await pool.query(
      "INSERT INTO users (name, email, phone, password_hash, role, status) VALUES (?, ?, ?, ?, ?, 'pending')",
      [name, email, phone, hash, role]
    );

    res.status(201).json({
      message: "Registration received. You can log in after admin approval.",
    });
  } catch (e) {
    next(e);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const key = attemptKey(req, email);

    const attempts = readAttempts(key);
    if (tooManyAttempts(attempts)) {
      const mins = Math.ceil((LOGIN_WINDOW_MS - (Date.now() - attempts.first)) / 60000);
      return res
        .status(429)
        .json({ error: `Too many login attempts. Try again in ${mins} minute(s).` });
    }

    const [rows] = await pool.query("SELECT * FROM users WHERE email = ? LIMIT 1", [email]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      noteFailedAttempt(key);
      return res.status(401).json({ error: "Invalid email or password." });
    }

    loginAttempts.delete(key);

    if (user.status === "pending")
      return res.status(403).json({ error: "Your account is waiting for admin approval." });
    if (user.status === "rejected")
      return res.status(403).json({ error: "Your registration was rejected. Contact the academy." });

    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, name, email, phone, role, status FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: "User not found." });
    res.json({ user: rows[0] });
  } catch (e) {
    next(e);
  }
});

export default router;
