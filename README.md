# HVAC phone agent

An AI phone agent demo for Bramblewick Heating & Air, a made-up company. Retell runs the calls, this server makes the decisions, and Langfuse records how each call went. All customers and appointments are fake.

**Status:** stage 3 of 7. Josie, the agent, can book a visit or take a message in a browser test call. No phone number yet.

## Set up

You need Node.js 22 or newer and a MongoDB Atlas connection string.

1. `npm install`
2. `cp .env.example .env`, then put your Atlas connection string in `.env`
3. `npm run seed`
4. `npm start`
5. Open http://localhost:3000/health

## Stage 1 checks

| Check | Expected |
| --- | --- |
| `npm test` | All 30 tests pass. The first run downloads a temporary MongoDB. |
| `npm run seed` | Customers added: 5, plus about two weeks of slots |
| `npm run seed` again | Customers added: 0, slots added: 0 |
| `/health` | `{"status":"ok","database":"ok"}` |

## Stage 2 check

Run `npm run check`. It sends signed requests to the tools using your Atlas database, then removes the test booking, message and log entries it made. Every line should say PASS.

| Tool | What it does |
| --- | --- |
| `find_customer` | Looks up a first name by phone number |
| `check_service_area` | Says whether a ZIP code is covered |
| `get_open_slots` | Offers up to two open times |
| `review_visit` | Gives the exact words for reading the details back |
| `book_visit` | Books a time and gives a confirmation code. Refuses details that were not read back. |
| `create_ticket` | Saves a message or an urgent request |

Retell calls these at `POST /retell/tools/<name>`. Any request without a valid Retell signature gets a 401.

## Stage 3: talk to Josie

1. Start ngrok: `ngrok http 3000`. Copy the `https://` address it shows.
2. Put that address in `.env` as `PUBLIC_URL`.
3. In a second window, run `npm start`.
4. In a third window, run `npm run agent`. It creates Josie in Retell, or updates her if she already exists.
5. Open the Retell dashboard, choose Josie under Agents, and start a test call.
6. Run `npm run bookings` to compare what was saved with what you said.

Text tests cost much less than voice calls. `npm run simulate` runs eight of them, with an AI as the caller. `npm run simulate -- 4 7` runs only tests 4 and 7. Conversations are saved in `test-results`. `npm run results` fetches recent ones again for free. The tests use the real tools, so they make real entries in the demo database.

Change what Josie says in `src/agent/prompt.js`, then run `npm run agent` again. Changes made to the conversation in the dashboard are overwritten. A voice chosen there is kept.

To try another model, set `RETELL_MODEL` in `.env` (for example `tell-1`) and run `npm run agent`.

Stage 3 is done when 9 of 10 test calls end in the correct booking.

## Notes

Run the seed again any time to add new days. It never changes existing customers or booked slots.

## Files

| File | What it does |
| --- | --- |
| `src/company.js` | Company name, hours, service area, technicians |
| `src/schedule.js` | Builds appointment slots |
| `src/seed.js` | Adds sample data |
| `src/db.js` | Database connection and the indexes that block double bookings |
| `src/retell.js` | Checks Retell's signature, runs a tool, logs it |
| `src/agent/` | What Josie says, her conversation steps, and her setup in Retell |
| `src/tools/` | The tools and their input checks |
| `src/app.js`, `src/server.js` | Web server |
