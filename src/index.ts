import dotenv from 'dotenv';
dotenv.config();

import http from 'http';
import cron from 'node-cron';
import axios from 'axios';
import { fetchUnreadEmails, EmailData } from './gmailService.js';
import { analyzeEmailBatch, EmailAnalysisResult } from './agent.js';
import { isEmailProcessed, markEmailProcessed } from './db.js';

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const CRON_SECRET = process.env.CRON_SECRET;

let isRunning = false;

async function sendTelegramMessage(text: string) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.warn('Telegram credentials missing in environment variables.');
    return;
  }

  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  const MAX_LEN = 3800;

  for (let i = 0; i < text.length; i += MAX_LEN) {
    const chunk = text.substring(i, i + MAX_LEN);
    try {
      await axios.post(url, {
        chat_id: TELEGRAM_CHAT_ID,
        text: chunk,
        parse_mode: 'Markdown',
      });
    } catch {
      try {
        await axios.post(url, {
          chat_id: TELEGRAM_CHAT_ID,
          text: chunk,
        });
      } catch (innerErr: any) {
        console.error('Telegram delivery error:', innerErr?.response?.data || innerErr.message);
      }
    }
  }
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function runAgent() {
  if (isRunning) {
    console.log('Triage is already running. Skipping concurrent trigger.');
    return;
  }
  isRunning = true;
  console.log('--- Starting Daily Email Triage Agent ---');

  try {
    const emails = await fetchUnreadEmails(200);
    console.log(`Fetched ${emails.length} unread email(s) from Gmail.`);

    if (emails.length === 0) {
      console.log('No new unread emails found.');
      isRunning = false;
      return;
    }

    // Deduplicate against TiDB
    const unhandled: EmailData[] = [];
    for (const em of emails) {
      const processed = await isEmailProcessed(em.id);
      if (!processed) {
        unhandled.push(em);
      }
    }

    console.log(`${unhandled.length} new unhandled email(s) to process.`);
    if (unhandled.length === 0) {
      console.log('All unread emails are already logged in TiDB.');
      isRunning = false;
      return;
    }

    // Process in batches of 25
    const emailBatches = chunkArray(unhandled, 25);
    const allAnalyses: EmailAnalysisResult[] = [];

    for (let i = 0; i < emailBatches.length; i++) {
      console.log(`Analyzing batch ${i + 1} of ${emailBatches.length}...`);
      const results = await analyzeEmailBatch(emailBatches[i]);
      allAnalyses.push(...results);

      for (const res of results) {
        const original = emailBatches[i].find((e) => e.id === res.id);
        await markEmailProcessed(
          res.id,
          original?.subject || '(No Subject)',
          original?.sender || 'Unknown Sender',
          res.category,
          res.urgencyScore
        );
      }
    }

    // STRICT FILTER: Only genuine recruiter/assessment/urgent items
    const importantAlerts: string[] = [];

    for (const item of allAnalyses) {
      const original = unhandled.find((e) => e.id === item.id);
      if (!original) continue;

      if (
        item.isImportant === true ||
        item.category === 'Recruiter / Assessment / Interview' ||
        item.category === 'Security Alert'
      ) {
        let entry = `📌 *[${item.category}]* Priority: ${item.urgencyScore}/5\n`;
        entry += `*From*: ${original.sender}\n`;
        entry += `*Subject*: ${original.subject}\n`;
        entry += `*Summary*: ${item.oneLineSummary}\n`;
        if (item.actionItem && item.actionItem.toLowerCase() !== 'none') {
          entry += `⚡ *Action Required*: ${item.actionItem}\n`;
        }
        importantAlerts.push(entry);
      }
    }

    const dateStr = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
    let header = `📊 *Inbox Executive Briefing (${dateStr})*\n`;
    header += `Total Evaluated: *${unhandled.length}* | Action Items: *${importantAlerts.length}*\n\n`;

    if (importantAlerts.length === 0) {
      header += `✅ No interview questionnaires, recruiter tests, or urgent items detected.`;
    } else {
      header += importantAlerts.join('\n-----------------------\n\n');
    }

    await sendTelegramMessage(header);
    console.log('--- Triage Complete & Dispatched ---');
  } catch (error) {
    console.error('Agent execution error:', error);
  } finally {
    isRunning = false;
  }
}

// 1. Health check & Webhook Endpoints
const PORT = process.env.PORT || 3000;
http.createServer(async (req, res) => {
  if (req.url === '/run' || req.url === '/cron-run') {
    if (!CRON_SECRET || req.headers['x-cron-secret'] !== CRON_SECRET) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('Unauthorized.\n');
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Triage job triggered successfully.\n');
    runAgent();
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Email Triage Agent is online 24/7\n');
}).listen(PORT, () => {
  console.log(`Health check server listening on port ${PORT}`);
});

// 2. Scheduled Cron Job at 8:00 AM IST
cron.schedule('0 8 * * *', () => {
  console.log('Executing 8:00 AM IST scheduled email triage...');
  runAgent();
}, {
  timezone: 'Asia/Kolkata',
});