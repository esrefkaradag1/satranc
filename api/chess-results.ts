import { chessResultsHandler } from '../lib/chessResults.mjs';
import { withApiAuth } from '../lib/withApiAuth';

type Req = { query?: Record<string, string | string[] | undefined> };
type Res = { status(code: number): { json(body: unknown): void } };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default withApiAuth('chess-results', async (req: Req, res: Res) => {
  const result = await chessResultsHandler(first(req.query?.tnr), first(req.query?.snr));
  res.status(result.status).json(result.body);
});
