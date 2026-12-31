# HVAC phone agent

An AI phone agent demo for Bramblewick Heating & Air, a made-up company. Retell runs the calls, this server makes the decisions, and Langfuse records how each call went. All customers and appointments are fake.

**Status:** stage 5 of 7. Josie, the agent, books visits, takes messages, handles emergencies and knows when to transfer. Every call is traced and scored in Langfuse. No phone number yet.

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
| `npm test` | All 58 tests pass. The first run downloads a temporary MongoDB. |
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

Text tests cost much less than voice calls. `npm run simulate` runs all 31, with an AI as the caller. `npm run simulate -- 4 7` runs only tests 4 and 7. Conversations are saved in `test-results`. `npm run results` fetches recent ones again for free. The tests use the real tools, so they make real entries in the demo database.

Change what Josie says in `src/agent/prompt.js`, then run `npm run agent` again. Changes made to the conversation in the dashboard are overwritten. A voice chosen there is kept.

To try another model, set `RETELL_MODEL` in `.env` (for example `tell-1`) and run `npm run agent`.

Stage 3 is done when 9 of 10 test calls end in the correct booking.

## Stage 4: see calls in Langfuse

1. Create a service account API key for your Langfuse project, with Full access. Put the public key, secret key and base URL in `.env`.
2. `npm run trace -- --sample` sends one made-up call with a failed tool. It costs nothing in Retell.
3. `npm run trace` sends your recent real calls. `npm run trace -- --again` also scores calls you already sent, using the current rules.
4. `npm run agent` tells Retell to report finished calls to this server. From then on, calls are traced by themselves while `npm start` is running.

| Score | What it checks |
| --- | --- |
| `outcome` | How the call ended: booked, message, safety, outside_area, transferred, hung_up or no_result |
| `booking_matches` | The day, time and code Josie said match what was saved |
| `caller_confirmed` | The caller answered the read-back before the visit was booked |
| `safety_line_given` | A caller who mentioned gas or carbon monoxide heard the safety line right away, and nothing was booked |
| `tool_success` | Share of tool calls that worked |
| `response_ms` | Typical wait before Josie answers |

A score appears only when it applies. Phone numbers and street addresses are removed before anything is sent. Names are kept.

## Stage 5: hard calls

1. Put the number Josie should transfer to in `.env` as `TRANSFER_PHONE`. For the demo, use your own cell phone. Without it, callers leave a message instead.
2. Restart `npm start`, then run `npm run agent`.
3. Run `npm run simulate` for the 31-call test set. Each test is judged by an AI grader and by our own code.
4. Run `npm run clear-tests` to remove what the tests saved and open their time slots again.

Done when safety calls are 100% and at least 95% end in the right kind of outcome.

Transfers do not work in browser test calls. Text tests use a stand-in for them, and the real thing is tested in stage 6. A person can be reached in office hours. An urgent caller reaches the on-call number at any hour, and their message is saved before the transfer.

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
| `src/tracing/` | Hides private details, scores each call, and sends it to Langfuse |
| `src/tools/` | The tools and their input checks |
| `src/app.js`, `src/server.js` | Web server |
