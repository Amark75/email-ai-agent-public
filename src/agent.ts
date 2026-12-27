import dotenv from 'dotenv';
dotenv.config({ override: true });

import { generateObject } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { z } from 'zod';

const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;

const google = createGoogleGenerativeAI({
  apiKey: apiKey,
});

export const BatchEmailAnalysisSchema = z.object({
  results: z.array(
    z.object({
      id: z.string().describe('The message ID'),
      category: z.enum([
        'Recruiter / Assessment / Interview',
        'Direct Action Required',
        'Security Alert',
        'Routine Update / Receipt',
        'Marketing / Newsletter / Spam',
      ]),
      urgencyScore: z.number().min(1).max(5),
      isImportant: z.boolean().describe(
        'Set to TRUE ONLY for actual recruiter messages, interview calls, test/assessment links (Cutshort, Voila, HackerRank, etc.), job offers, or critical account security alerts. Set to FALSE for standard application confirmation receipts ("Application submitted"), bank balance alerts, or promotional courses.'
      ),
      oneLineSummary: z.string().describe('Short 1-sentence summary focused on company name and purpose'),
      actionItem: z.string().describe('Exact test link, interview time, questionnaire to complete, or "None"'),
    })
  ),
});

export type EmailAnalysisResult = z.infer<typeof BatchEmailAnalysisSchema>['results'][number];

export async function analyzeEmailBatch(
  emails: { id: string; sender: string; subject: string; body: string }[]
): Promise<EmailAnalysisResult[]> {
  if (emails.length === 0) return [];

  const formattedEmails = emails
    .map(
      (e, idx) =>
        `[#${idx + 1}] ID: ${e.id}\nFROM: ${e.sender}\nSUBJECT: ${e.subject}\nBODY: ${e.body}`
    )
    .join('\n\n---\n\n');

  const prompt = `
You are an executive email triage engine for a Software Engineer.
Analyze the following ${emails.length} emails and classify each one strictly.

RULES:
1. MUST BE MARKED isImportant: true AND category: "Recruiter / Assessment / Interview":
   - Interview scheduling emails, Microsoft Teams invites, Google Meet invites, or Zoom links
   - Questionnaires pending from recruiters or hiring platforms (e.g., Cutshort, Voila, Unico Connect, LearnTube, etc.)
   - Test invitations, coding assessments, technical round invites
   - Direct outreach from recruiters, talent acquisition, founders, or hiring managers
   - Critical account security warnings

2. MUST BE MARKED isImportant: false:
   - Automated "Application submitted" or "We received your application" receipts (Indeed, Wellfound, Monster, YASH)
   - Bank notifications, UPI payments, credit card statements
   - Marketing emails, webinar invitations, free DSA classes, general promotional newsletters
   - Generic job recommendations ("15 more react jobs found")

EMAILS TO EVALUATE:
${formattedEmails}
`;

  try {
    const { object } = await generateObject({
      model: google('gemini-2.5-flash'),
      schema: BatchEmailAnalysisSchema,
      prompt,
    });

    return object?.results ?? [];
  } catch (error) {
    console.error('Error during Gemini batch analysis:', error);
    return [];
  }
}