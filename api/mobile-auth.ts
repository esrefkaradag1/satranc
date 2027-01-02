import { withApiAuth } from '../lib/withApiAuth';
import { mobileAuthHandler } from '../lib/mobileAuth.mjs';

type Req = { headers?: Record<string, string | string[] | undefined>; method?: string; body?: Record<string, unknown> };
type Res = { status(code: number): { json(body: unknown): void } };

async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const result = await mobileAuthHandler(req.body ?? {}, process.env as Record<string, string>, {
    ip: String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim(),
  });
  res.status(result.status).json(result.body);
}

export default withApiAuth('mobile-auth', handler);
