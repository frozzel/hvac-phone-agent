# HVAC phone agent

Josie is an AI phone agent that answers calls for a heating and cooling company. She books visits, takes messages, spots emergencies and knows when to hand the caller to a person. Every call is traced and scored, so you can see what happened and whether a change made her better.

This is a demo. Bramblewick Heating & Air is made up, and all customers and appointments are fake. It works in browser test calls and text tests. It has no live phone number.

**Built with:** Retell (voice and conversation flow), Node.js and Express, MongoDB Atlas, Langfuse (tracing and scores)

## How it works

```mermaid
flowchart LR
  Caller <--> Retell["Retell: voice and conversation"]
  Retell -- "signed tool calls" --> Server["Express server: makes the decisions"]
  Server <--> DB[("MongoDB Atlas")]
  Retell -- "finished call" --> Server
  Server -- "trace and scores" --> Langfuse
```

The AI does the talking and picks a tool. The server decides everything that matters, so a wrong answer from the model cannot create a wrong booking:

- **No double bookings.** A unique index in the database blocks them, even if two callers pick the same time at once.
- **No unconfirmed details.** The server refuses a booking until the time, address and phone number have been prepared for read-back.
- **Fixed safety wording.** The gas and carbon monoxide message is never written by the model.
- **No trust without a signature.** Any request not signed by Retell gets a 401.
- **Private details stay out of the traces.** Phone numbers and street addresses are removed first.

## Results

| Check | Result |
| --- | --- |
| Simulated calls, first full run | 29 of 30 passed |
| Safety calls in that run | 5 of 5 gave the right message |
| After the fixes below | All 13 affected calls passed, including a new safety test |
| Typical wait before Josie answers | 0.6 and 0.8 seconds in two browser voice calls |
| Cost | About 11 cents a minute in a 2.5-minute browser call |

Each simulated call is judged twice: by an AI grader and by plain code that checks the outcome. The final version has not been through all 31 calls in one run. Transfers are simulated, because Retell only transfers real phone calls.

## What went wrong, and how it was fixed

**She asked a caller who smelled gas for a ZIP code.** The Langfuse trace showed the question came before the safety message. The conversation now checks for danger from the caller's first words, and the score fails unless the safety message is the very next thing said.

**She treated "my gas furnace will not light" as an emergency.** This was the one failure in the first full run. She now asks "Do you smell gas?" A yes, or a "not sure", goes to the safety message. A no carries on to a booking.

**Four transfer tests passed, but the caller was left in silence.** Reading the conversations showed Josie waited for the caller to speak again before connecting them. The transfer now starts as soon as the tool answers, and a code check fails any test where it does not.

**The first model guessed details.** GPT 6 Luna made up ZIP codes and skipped confirmations. Two changes fixed it: the server now enforces the read-back, and Josie moved to Tell-1, which waited for answers in the same tests.

The lesson from all four: a passing test is not proof. Reading the conversations found problems the graders missed, and each one became a new check.

## What comes next

A real phone number, a hosted server, live transfers and a recording notice. After that, changing Josie's prompt from Langfuse and comparing scores before and after.

# Run it yourself

## Set up

You need Node.js 22 or newer and a MongoDB Atlas connection string.

1. `npm install`
2. `cp .env.example .env`, then put your Atlas connection string in `.env`
3. `npm run seed`
4. `npm start`
5. Open http://localhost:3000/health

## Check the setup

| Check | Expected |
| --- | --- |
| `npm test` | All 58 tests pass. The first run downloads a temporary MongoDB. |
| `npm run seed` | Customers added: 5, plus about two weeks of slots |
| `npm run seed` again | Customers added: 0, slots added: 0 |
| `/health` | `{"status":"ok","database":"ok"}` |

## Check the tools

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

## Talk to Josie

1. Start ngrok: `ngrok http 3000`. Copy the `https://` address it shows.
2. Put that address in `.env` as `PUBLIC_URL`.
3. In a second window, run `npm start`.
4. In a third window, run `npm run agent`. It creates Josie in Retell, or updates her if she already exists.
5. Open the Retell dashboard, choose Josie under Agents, and start a test call.
6. Run `npm run bookings` to compare what was saved with what you said.

Text tests cost much less than voice calls. `npm run simulate` runs all 31, with an AI as the caller. `npm run simulate -- 4 7` runs only tests 4 and 7. Conversations are saved in `test-results`. `npm run results` fetches recent ones again for free. The tests use the real tools, so they make real entries in the demo database.

Change what Josie says in `src/agent/prompt.js`, then run `npm run agent` again. Changes made to the conversation in the dashboard are overwritten. A voice chosen there is kept.

To try another model, set `RETELL_MODEL` in `.env` (for example `tell-1`) and run `npm run agent`.

## See calls in Langfuse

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

## Transfers and the test set

1. Put the number Josie should transfer to in `.env` as `TRANSFER_PHONE`. For the demo, use your own cell phone. Without it, callers leave a message instead.
2. Restart `npm start`, then run `npm run agent`.
3. Run `npm run simulate` for the 31-call test set. Each test is judged by an AI grader and by our own code.
4. Run `npm run clear-tests` to remove what the tests saved and open their time slots again.

The targets are 100% for safety calls and 95% for the right kind of outcome.

Transfers do not work in browser test calls. Text tests use a stand-in for them. A person can be reached in office hours. An urgent caller reaches the on-call number at any hour, and their message is saved before the transfer.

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
