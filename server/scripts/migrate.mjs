import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { dbConfig } from "../src/db.js";

const file = path.join(import.meta.dirname, "..", "sql", "migrations", "phase1.sql");
const sql = fs.readFileSync(file, "utf8");

const conn = await mysql.createConnection({
  host: dbConfig.host,
  port: dbConfig.port,
  user: dbConfig.user,
  password: dbConfig.password,
  database: dbConfig.database,
  ssl: dbConfig.ssl,
  multipleStatements: true,
});

await conn.query(sql);
console.log("Phase 1 migration applied to", dbConfig.database);
await conn.end();
