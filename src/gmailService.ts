import { ImapFlow } from 'imapflow';
import { simpleParser, ParsedMail } from 'mailparser';
import dotenv from 'dotenv';
dotenv.config();

export interface EmailData {
  id: string;
  sender: string;
  subject: string;
  body: string;
  date: string;
}

function requireEnvironmentVariable(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const GMAIL_USER = requireEnvironmentVariable('GMAIL_USER');
const GMAIL_APP_PASSWORD = requireEnvironmentVariable('GMAIL_APP_PASSWORD').replace(/\s+/g, '');

export async function fetchUnreadEmails(limit = 100): Promise<EmailData[]> {
  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_APP_PASSWORD,
    },
    logger: false,
  });

  const emails: EmailData[] = [];

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');

    try {
      // 1. Search for UNSEEN email sequence numbers
      const uids = await client.search({ seen: false });
      
      if (!uids || uids.length === 0) {
        return [];
      }

      // 2. REVERSE to process NEWEST emails first (most recent dates)
      const recentUids = uids.reverse().slice(0, limit);

      // 3. Fetch recent messages
      const messages = client.fetch(recentUids, {
        uid: true,
        envelope: true,
        source: true,
      });

      for await (const message of messages) {
        if (!message.source) continue;

        const parsed: ParsedMail = await simpleParser(message.source);
        const sender = parsed.from?.text || 'Unknown Sender';
        const subject = parsed.subject || '(No Subject)';
        
        let textBody = typeof parsed.text === 'string' ? parsed.text : '';

        // If body is empty (common for Calendar/Teams/Meet invites), extract ICS calendar text
        if (textBody.trim().length < 20 && parsed.attachments && parsed.attachments.length > 0) {
          for (const att of parsed.attachments) {
            if (att.contentType.includes('calendar') || att.filename?.endsWith('.ics')) {
              const icsContent = att.content.toString('utf-8');
              const summaryMatch = icsContent.match(/SUMMARY:(.*)/);
              const descMatch = icsContent.match(/DESCRIPTION:(.*)/);
              textBody = `[CALENDAR INVITE] ${summaryMatch ? summaryMatch[1] : ''} ${descMatch ? descMatch[1] : ''} ${textBody}`;
              break;
            }
          }
        }

        let dateStr = '';
        if (parsed.date instanceof Date) {
          dateStr = parsed.date.toISOString();
        } else if (typeof parsed.date === 'string') {
          dateStr = parsed.date;
        }

        // Drop automated banking transaction noise
        const isBankNoise = /alerts@hdfcbank|alerts@axisbank|canarabank|angelone/i.test(sender);
        if (!isBankNoise) {
          emails.push({
            id: String(message.uid),
            sender,
            subject,
            body: textBody.slice(0, 500),
            date: dateStr,
          });
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();
    return emails;
  } catch (error: any) {
    console.error('Error fetching unread emails via IMAP:', error?.message || error);
    try {
      await client.logout();
    } catch {}
    return [];
  }
}