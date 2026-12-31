// Everything about the made-up company lives here. Times are local (Atlanta).
export const company = {
  name: 'Bramblewick Heating & Air',
  agentName: 'Josie',
  timeZone: 'America/New_York',
  serviceZips: ['30062', '30066', '30101', '30102', '30114', '30115', '30144', '30152', '30188', '30189'],
  officeHours: { days: [1, 2, 3, 4, 5], opens: 8, closes: 17, spoken: 'Monday to Friday, 8 AM to 5 PM' },
  // Add each new year's dates here.
  holidays: ['2027-01-01', '2027-05-31', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-25'],
};

const weekday = [['08:00', '10:00'], ['10:00', '12:00'], ['13:00', '15:00'], ['15:00', '17:00']];
const saturday = [['09:00', '11:00'], ['11:00', '13:00']];

// Each technician does one visit type. Keys in `windows` are weekdays: 1 = Monday, 7 = Sunday.
export const technicians = [
  { id: 'tech-marcus', name: 'Marcus', visitType: 'repair', windows: { 1: weekday, 2: weekday, 3: weekday, 4: weekday, 5: weekday, 6: saturday } },
  { id: 'tech-dana', name: 'Dana', visitType: 'maintenance', windows: { 1: weekday, 2: weekday, 3: weekday, 4: weekday, 5: weekday } },
  { id: 'tech-luis', name: 'Luis', visitType: 'estimate', windows: { 1: weekday, 2: weekday, 3: weekday, 4: weekday, 5: weekday } },
];
