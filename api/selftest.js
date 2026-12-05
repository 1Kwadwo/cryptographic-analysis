// Health check: fetches live data for ?sym= and returns the engine's report as plain text.
import { analyze, report } from '../lib/engine.js';
import { EVENTS } from '../lib/events.js';
import data from './data.js';

export default async function handler(req, res) {
  let payload;
  await data(req, { setHeader() {}, status() { return { json(x) { payload = x; } }; } });
  const a = analyze(payload, { events: EVENTS });
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.status(200).send(report(a) + '\n\nFETCH ERRORS: ' + (payload.errors.join('; ') || 'none'));
}
