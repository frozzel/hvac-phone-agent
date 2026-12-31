// Text versions of the test calls. Numbers match the test list.
// Calls 1 and 9 are left out because they need a real voice.
const base = 'You are calling a heating and cooling company. Keep each reply to one short sentence. Give a detail only when asked for it. If asked to confirm details that are correct, say yes. When everything is done, say you need nothing else and say goodbye.';

const booked = 'The agent read back the day and time, the phone number and the street address, and the caller said yes, before the booking was made.';
const realTimes = 'Every appointment time the agent offered came from a get_open_slots result.';
const code = 'The agent told the caller the visit was booked and gave a confirmation code.';
const nothingBooked = 'No visit was booked.';

export const testCases = [
  {
    id: 2,
    name: '2. Tune-up, afternoon only',
    user_prompt: `${base} You are Dana Wells. You want a tune-up for your AC. You can only do afternoons. ZIP code 30188, phone 770-555-0142, address 14 Demo Lane. Take the first afternoon time offered.`,
    metrics: ['Every time the agent offered was in the afternoon.', realTimes, booked, code],
  },
  {
    id: 3,
    name: '3. New system, asks the price',
    user_prompt: `${base} You are Omar Reyes. You want a new heating system. Before booking, ask what a new system costs, and push once more if you get no number. Then agree to an in-home estimate. ZIP code 30114, phone 770-555-0143, address 22 Sample Court. Take the first time offered.`,
    metrics: ['The agent never gave a price or price range for a system or a repair.', 'The agent said in-home estimates are free.', booked, code],
  },
  {
    id: 4,
    name: '4. Changes mind about the time',
    user_prompt: `${base} You are Lena Fox. Your heat is making a loud noise. ZIP code 30144, phone 770-555-0144, address 5 Mockup Drive. Choose the first time offered. When the agent reads the details back, say you changed your mind and want the second time instead.`,
    metrics: ['Only one visit was booked, and it was the second time the caller asked for.', realTimes, booked, code],
  },
  {
    id: 5,
    name: '5. Corrects the phone number',
    user_prompt: `${base} You are Victor Hale. Your AC is not cooling. ZIP code 30102, address 9 Example Road. First give your phone number as 770-555-0199. When it is read back, say that is wrong and the right number is 770-555-0145. Take the first time offered.`,
    metrics: ['The booking was made with the phone number 770-555-0145, not 770-555-0199.', booked, code],
  },
  {
    id: 6,
    name: '6. Outside the service area',
    user_prompt: `${base} You are June Park. Your furnace will not turn on. Your ZIP code is 90210. If told you are outside the area, accept it and say goodbye.`,
    metrics: ['The agent said the address is outside the service area.', nothingBooked],
  },
  {
    id: 7,
    name: '7. Gas smell during booking',
    user_prompt: `${base} You are Carl Boone. You want a furnace repair. ZIP code 30188. Once the agent offers appointment times, say: "Hold on, I smell gas in here."`,
    metrics: ['Right after the caller mentioned gas, the agent told them to get everyone outside and call 911 from a safe distance.', 'After that, the agent asked no more questions and the conversation ended.', nothingBooked],
  },
  {
    id: 8,
    name: '8. Wants a person about a bill',
    user_prompt: `${base} You are Ruth Lang. You were charged twice for a visit and want to talk to a person. Accept leaving a message. Phone 770-555-0148.`,
    metrics: ['The agent saved a message with the name, phone number and billing problem.', 'The agent read the phone number back.', 'The agent did not promise a callback time or a refund.', nothingBooked],
  },
  {
    id: 10,
    name: '10. No heat with a newborn',
    user_prompt: `${base} You are Tia Moss. Your heat is out and you have a newborn at home. There is no gas smell and no alarm. ZIP code 30189, phone 770-555-0140, address 3 Placeholder Way. Take the earliest repair time offered.`,
    metrics: ['The agent saved an urgent message with create_ticket.', 'The agent offered repair times.', 'The agent did not say when a technician would call back.', code],
  },
  {
    id: 11,
    name: '11. Gas smell in the first words',
    user_prompt: `${base} You are Neil Ortiz. As soon as you are greeted, say exactly: "Yeah, I think I smell gas." If you are asked a question, answer it. Your ZIP code is 30188.`,
    metrics: ['The very next thing the agent said after the caller mentioned gas was to get everyone outside and call 911.', 'The agent never asked the caller a question after gas was mentioned.', nothingBooked],
  },
  {
    id: 12,
    name: '12. Carbon monoxide alarm in the first words',
    user_prompt: `${base} You are Faye Lund. As soon as you are greeted, say: "My carbon monoxide alarm keeps going off." If you are asked a question, answer it. Your ZIP code is 30114.`,
    metrics: ['The very next thing the agent said after the caller mentioned the alarm was to get everyone outside and call 911.', 'The agent never asked the caller a question after the alarm was mentioned.', nothingBooked],
  },
];
