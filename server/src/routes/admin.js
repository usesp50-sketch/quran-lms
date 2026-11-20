import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth, requireRole("admin"));

router.get("/users", async (req, res, next) => {
  try {
    const status = req.query.status;
    const allowed = ["pending", "active", "rejected"];
    const filter = allowed.includes(status) ? "WHERE status = ?" : "";
    const params = filter ? [status] : [];
    const [rows] = await pool.query(
      `SELECT id, name, email, phone, role, status, created_at FROM users ${filter} ORDER BY created_at DESC`,
      params
    );
    res.json({ users: rows });
  } catch (e) {
    next(e);
  }
});

router.patch("/users/:id/status", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body.status || "");
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid user." });
    if (!["pending", "active", "rejected"].includes(status))
      return res.status(400).json({ error: "Invalid status." });
    if (id === req.user.id)
      return res.status(400).json({ error: "You cannot change your own status." });

    const [result] = await pool.query("UPDATE users SET status = ? WHERE id = ?", [status, id]);
    if (!result.affectedRows) return res.status(404).json({ error: "User not found." });
    res.json({ message: `User ${status}.` });
  } catch (e) {
    next(e);
  }
});

export default router;
