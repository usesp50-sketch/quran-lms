import "dotenv/config";
import mysql from "mysql2/promise";

function fromDatabaseUrl(url) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
    ssl: parsed.searchParams.get("ssl") === "0" ? undefined : {},
  };
}

export const dbConfig = process.env.DATABASE_URL
  ? fromDatabaseUrl(process.env.DATABASE_URL)
  : {
      host: process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASS || "",
      database: process.env.DB_NAME || "quran_lms",
      ssl: process.env.DB_SSL === "1" ? {} : undefined,
    };

// The app stores and compares timestamps in UTC. Without this, mysql2 treats
// DATETIME values as local time and shifts every class by the server's offset.
dbConfig.timezone = "Z";

export const pool = mysql.createPool({
  ...dbConfig,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_SIZE || (process.env.DATABASE_URL ? 3 : 10)),
  charset: "utf8mb4_unicode_ci",
});
