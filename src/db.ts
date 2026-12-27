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

export const pool = mysql.createPool({
  host: requireEnvironmentVariable('DB_HOST'),
  user: requireEnvironmentVariable('DB_USER'),
  password: requireEnvironmentVariable('DB_PASSWORD'),
  database: requireEnvironmentVariable('DB_NAME'),
  port: Number(process.env.DB_PORT || 4000),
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