import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

function requireEnvironmentVariable(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const databaseUrl = new URL(requireEnvironmentVariable('DATABASE_URL'));
const databaseName = databaseUrl.pathname.slice(1);

export const pool = mysql.createPool({
  host: databaseUrl.hostname,
  user: decodeURIComponent(databaseUrl.username),
  password: decodeURIComponent(databaseUrl.password),
  database: decodeURIComponent(databaseName),
  port: Number(databaseUrl.port || 4000),
  ssl: {
    rejectUnauthorized: true,
  },
  waitForConnections: true,
  connectionLimit: 5,
  queueLimit: 0,
});

export async function isEmailProcessed(messageId: string): Promise<boolean> {
  const [rows]: any = await pool.execute(
    'SELECT id FROM processed_emails WHERE id = ?',
    [messageId]
  );
  return rows.length > 0;
}

export async function markEmailProcessed(
  id: string,
  subject: string,
  sender: string,
  category: string,
  urgencyScore: number
): Promise<void> {
  await pool.execute(
    'INSERT INTO processed_emails (id, subject, sender, category, urgency_score) VALUES (?, ?, ?, ?, ?)',
    [id, subject.slice(0, 500), sender.slice(0, 255), category.slice(0, 100), urgencyScore]
  );
}