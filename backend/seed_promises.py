μ εστειλε αυτο ο σωτοςειναι το seed promises sql

-- Συνθετικά δεδομένα (δεν είναι πραγματικοί agents). Τρέχει ΜΕΤΑ το schema_additions.sql.

INSERT INTO counterparties(name, type) VALUES
  ('Delta Shipping Agents', 'agent'),
  ('Rotterdam Maritime Agency', 'agent'),
  ('NorthSea Agents', 'agent'),
  ('Scheldt Marine Agency', 'agent'),
  ('Hellenic Port Services', 'agent'),
  ('Lion City Agency', 'agent'),
  ('EuroBunker BV', 'supplier'),
  ('Aegean Fuel Supply', 'supplier'),
  ('Pacific Bunkering', 'supplier'),
  ('Fastlane Agency', 'agent')
ON CONFLICT (name, type) DO NOTHING;

INSERT INTO promises(counterparty_id, port, promise_type, promised_time, actual_time, email_sent_at)
SELECT c.counterparty_id, v.port, v.ptype, v.promised::timestamptz, v.actual::timestamptz, v.sent::timestamptz
FROM (VALUES
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-01-22 06:00:00+00', '2026-01-22 06:06:57+00', '2026-01-20 05:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-01-27 14:00:00+00', '2026-01-27 13:59:11+00', '2026-01-26 02:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-02-27 06:00:00+00', '2026-02-27 10:14:20+00', '2026-02-25 10:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-04-03 18:00:00+00', '2026-04-03 22:59:22+00', '2026-04-01 08:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-04-14 22:00:00+00', '2026-04-15 03:37:49+00', '2026-04-12 10:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-05-08 06:00:00+00', '2026-05-08 15:22:06+00', '2026-05-05 17:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-05-24 18:00:00+00', '2026-05-24 19:13:51+00', '2026-05-22 22:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-06-16 14:00:00+00', '2026-06-16 16:16:08+00', '2026-06-15 01:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-09-22 22:00:00+00', '2026-09-23 10:20:51+00', '2026-09-21 15:00:00+00'),
  ('Rotterdam Maritime Agency', 'agent', 'Rotterdam', 'berth', '2026-10-19 06:00:00+00', '2026-10-19 06:22:24+00', '2026-10-18 01:00:00+00')
) AS v(cp_name, cp_type, port, ptype, promised, actual, sent)
JOIN counterparties c ON c.name = v.cp_name AND c.type = v.cp_type;