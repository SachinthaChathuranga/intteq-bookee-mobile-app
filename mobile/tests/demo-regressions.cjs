const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const { beforeEach, test } = require('node:test');
const ts = require('typescript');

// These store tests run without the native runtime or a device.
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === 'expo-location') return {};
  if (name === '@react-native-async-storage/async-storage') {
    return { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
  }
  return load.call(this, name, ...args);
};
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
};

const { useMockAppStore } = require('../src/store/mockAppStore.ts');
const { useBonusSettingsStore } = require('../src/features/salon/bonusSettingsStore.ts');
const { isPublishedBranch } = require('../src/features/salon/onboarding.ts');
const { summarizeBranchPeriod, summarizeMonthlyFinances } = require('../src/features/salon/branchReports.ts');
const { getStaffAdvances, getStaffPayBalances, payWorkdayKey, summarizeStaffWorkdays } = require('../src/features/salon/payroll.ts');
const { summarizePettyCash } = require('../src/features/salon/pettyCash.ts');
const { getLocalTodayIso } = require('../src/utils/bookingSlots.ts');
const { shiftIsoDate } = require('../src/utils/reportDates.ts');

const ActualDate = Date;
const testTime = new Date(2026, 11, 9, 7).getTime();
let now = testTime;
global.Date = class TestDate extends ActualDate {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
};

const state = useMockAppStore.getState;
const setState = useMockAppStore.setState;
const initial = state();
const today = getLocalTodayIso();
const yesterday = shiftIsoDate(today, -1);
const tomorrow = shiftIsoDate(today, 1);
const branchId = 'br-1';
const branchKey = (date) => branchId + ':' + date;
const branch = () => state().branches.find((item) => item.id === branchId);
const member = (id = 'st-1') => state().staff.find((item) => item.id === id);
const booking = (id, fields) => ({
  ...initial.bookings[0], id, branchId, barberId: 'st-1', isoDate: today, dateKey: 'TODAY',
  serviceIds: ['srv-1'], serviceNames: [initial.masterServices[0].name],
  amount: 1000, duration: 30, timeSlot: '10:00 AM', status: 'APPROVED', paymentMethod: null, ...fields,
});
const selectUser = (id) => setState({ currentUser: state().registeredUsers.find((user) => user.id === id) });
const addExpense = (date = today) => state().addDailyExpense({ branchId, date, category: 'TEA', amount: 100, note: '' });

beforeEach(() => {
  now = testTime;
  useBonusSettingsStore.setState({ tiersByOwner: {} });
  setState(initial);
  state().quickDemoLogin('owner');
  setState({ bookings: [], barberPayouts: [], dailyExpenses: [], openingPettyCash: {}, closingPettyCashAdjustments: {} });
});

test('booking ownership and favourites follow the account after a rename and account switch', () => {
  state().quickDemoLogin('customer');
  state().updateCurrentUser({ name: 'Same customer name' });
  state().openFullScreenSalonBooking(branchId, 'st-1');
  state().toggleBookingService('srv-1');
  state().setBookingTimeSlot('10:00 AM');
  assert.ok(state().confirmCustomerAppointment());
  const result = state().bookings[0];
  assert.equal(result.customerId, 'usr-cust-1');
  state().updateCurrentUser({ name: 'Renamed customer' });
  assert.equal(state().openRescheduleBookingFlow(result.id), true);
  assert.equal(state().toggleSalonFav('br-2'), true);
  assert.equal(state().toggleBarberFav('st-3'), true);

  selectUser('usr-cust-2');
  state().updateCurrentUser({ name: 'Same customer name' });
  assert.equal(state().openRescheduleBookingFlow(result.id), false);
  assert.equal(state().confirmCustomerAppointment(), null);
  assert.equal(state().cancelBooking(result.id), false);
  assert.equal(state().currentUser.favoriteBranchIds?.includes('br-2') ?? false, false);
  assert.equal(state().currentUser.favoriteStaffIds?.includes('st-3') ?? false, false);
  selectUser('usr-cust-1');
  assert.ok(state().currentUser.favoriteBranchIds.includes('br-2'));
  assert.ok(state().currentUser.favoriteStaffIds.includes('st-3'));
  assert.equal(state().cancelBooking(result.id), true);
  assert.equal(state().bookings[0].status, 'CANCELLED');
});

test('tight-gap approvals never shift a booking into another booking or past closing time', () => {
  setState({ bookings: [
    booking('request', { status: 'PENDING' }),
    booking('next', { timeSlot: '10:20 AM' }),
    booking('later', { timeSlot: '10:50 AM' }),
  ] });
  assert.equal(state().approveBookingRequest('request', 'st-1').ok, false);
  assert.deepEqual(state().bookings.map((item) => item.timeSlot), ['10:00 AM', '10:20 AM', '10:50 AM']);

  setState({ bookings: [booking('request', { status: 'PENDING' }), booking('next', { timeSlot: '10:20 AM' })] });
  assert.equal(state().approveBookingRequest('request', 'st-1').ok, true);
  assert.equal(state().bookings[1].timeSlot, '10:35 AM');

  const { checkBarberIntervalFit } = require('../src/utils/bookingSlots.ts');
  const result = checkBarberIntervalFit({
    startMinutes: 600, durationMinutes: 30, barberId: 'st-1', branchId, todayIso: today,
    bookings: [booking('next', { timeSlot: '10:20 AM' })], windows: [{ start: 540, end: 660 }],
  });
  assert.equal(result.state, 'CONFLICT');
});

test('queue cancellation keeps historical rows and branch archival preserves finance data', () => {
  const sale = booking('sale', { status: 'COMPLETED', paymentMethod: 'CASH' });
  const queue = booking('queue', { isWalkIn: true, barberId: 'ANY', joinedAt: now, timeSlot: 'Walk-in' });
  setState({ bookings: [sale, queue] });
  assert.equal(addExpense(), true);
  assert.equal(state().recordStaffAdvance('st-1', 50), true);
  assert.equal(state().removeBranch(branchId), 'activeBookings');
  assert.equal(state().removeQueueBooking(queue.id), true);
  assert.equal(state().bookings.find((item) => item.id === queue.id).status, 'CANCELLED');
  assert.equal(state().removeBranch(branchId), 'archived');
  assert.equal(isPublishedBranch(branch()), false);
  assert.equal(member().assignedBranchId, null);
  assert.equal(addExpense(), false);

  const totals = summarizeMonthlyFinances({
    branchIds: [branchId], startIso: today, endIso: today, bookings: state().bookings,
    expenses: state().dailyExpenses, payouts: state().barberPayouts,
  });
  assert.deepEqual(totals.totals, { income: 1000, payments: 0, expenses: 100, advances: 50 });
});

test('service changes are scoped to the owner and active bookings prevent removing a service', () => {
  assert.equal(state().addMasterService({ name: 'Audit service', categoryId: 'cat-standard', price: 400, duration: 20 }), true);
  const service = state().masterServices[0];
  assert.equal(service.ownerId, state().currentUser.id);
  state().toggleBranchService(branchId, service.id);
  const currentOwner = state().currentUser;
  setState({ currentUser: { ...currentOwner, id: 'other-owner' } });
  assert.equal(state().removeMasterService(service.id), false);
  assert.ok(branch().assignedServiceIds.includes(service.id));

  setState({ currentUser: currentOwner, bookings: [booking('service-booking', { serviceIds: [service.id] })] });
  assert.equal(state().toggleBranchService(branchId, service.id), false);
  assert.equal(state().removeMasterService(service.id), false);
  setState({ bookings: [booking('service-booking', { serviceIds: [service.id], status: 'COMPLETED' })] });
  assert.equal(state().removeMasterService(service.id), true);
  assert.equal(state().masterServices[0].archived, true);
  assert.deepEqual(state().bookings[0].serviceIds, [service.id]);
});

test('renaming a service retains booked time, price and service identity when rescheduling', () => {
  const service = state().masterServices[0];
  const booked = booking('legacy', { serviceIds: undefined, customerId: 'usr-cust-1' });
  setState({ bookings: [booked] });
  assert.equal(state().updateMasterService(service.id, { ...service, name: 'Renamed service', price: 2100, duration: 60 }), true);
  state().quickDemoLogin('customer');
  assert.equal(state().openRescheduleBookingFlow(booked.id), true);
  state().setBookingTimeSlot('11:00 AM');
  assert.ok(state().confirmCustomerAppointment());
  assert.deepEqual(state().bookings[0].serviceIds, ['srv-1']);
  assert.deepEqual(state().bookings[0].serviceNames, booked.serviceNames);
  assert.equal(state().bookings[0].amount, booked.amount);
  assert.equal(state().bookings[0].duration, booked.duration);
});

test('branch creation selects the intended salon when an owner manages several salons', () => {
  const otherSalon = { ...branch(), id: 'second-salon', businessId: 'second-business', groupName: 'Other Salon' };
  setState({ branches: [...state().branches, otherSalon], ownerDeskBranchId: branchId });
  const draft = { name: 'Second Salon Location', area: 'Galle', lat: 6.05, lng: 80.22, description: '', audience: 'UNISEX' };
  assert.equal(state().createBranch(draft), false);
  assert.equal(state().createBranch({ ...draft, salonBranchId: otherSalon.id }), true);
  assert.equal(state().branches.at(-1).businessId, otherSalon.businessId);
});

test('drawer close freezes the ledger and preserves an existing next-day opening', () => {
  setState({ openingPettyCash: { [branchKey(today)]: 1000, [branchKey(tomorrow)]: 400 } });
  assert.equal(addExpense(), true);
  const expense = state().dailyExpenses[0];
  const close = { countedCash: 900, nextDayCash: 600 };
  setState({ bookings: [booking('active', {})] });
  assert.equal(state().verifyCashier(branchId, today, close), false);
  assert.equal(state().removeQueueBooking('active'), true);
  assert.equal(state().verifyCashier(branchId, today, close), true);
  assert.equal(state().verifyCashier(branchId, today, close), false);
  assert.equal(addExpense(), false);
  assert.equal(state().voidExpense(expense.id), false);
  assert.equal(state().updatePettyCash(branchId, today, { opening: 100 }), false);
  assert.equal(state().recordStaffAdvance('st-1', 200), false);
  assert.equal(state().openingPettyCash[branchKey(tomorrow)], 400);
  const verification = state().cashierVerifications[branchKey(today)];
  assert.equal(verification.expectedCash, 900);
  const report = summarizeBranchPeriod({
    branchId, startIso: today, endIso: today, bookings: state().bookings, expenses: state().dailyExpenses,
    payouts: state().barberPayouts, openings: state().openingPettyCash, closingAdjustments: state().closingPettyCashAdjustments,
    verifiedCarry: verification.nextDayCash,
  });
  assert.equal(report.nextDayCash, 600);

  state().quickDemoLogin('manager');
  assert.equal(state().reopenCashier(branchId, today), false);
  state().quickDemoLogin('owner');
  assert.equal(state().reopenCashier(branchId, today), true);
  assert.equal(state().voidExpense(expense.id), true);
  assert.equal(state().dailyExpenses[0].voidedBy.id, state().currentUser.id);
  assert.equal(state().cashierReopenHistory[0].close.countedCash, 900);
  assert.equal(state().openingPettyCash[branchKey(tomorrow)], 400);
  const cash = summarizePettyCash(branchId, today, state().bookings, state().dailyExpenses,
    state().openingPettyCash, state().closingPettyCashAdjustments, state().barberPayouts);
  assert.equal(cash.closing, 1000);
});

test('owner can resolve stale bookings before closing an old drawer', () => {
  setState({ bookings: [booking('stale', { isoDate: yesterday, status: 'PENDING' }), booking('today')] });
  assert.equal(state().cancelExpiredBookings(branchId, today), 0);
  assert.equal(state().cancelExpiredBookings(branchId, yesterday), 1);
  assert.deepEqual(state().bookings.map((item) => item.status), ['CANCELLED', 'APPROVED']);
  assert.equal(state().verifyCashier(branchId, yesterday, { countedCash: 500, nextDayCash: 200 }), true);
  assert.equal(state().openingPettyCash[branchKey(today)], 200);
  assert.equal(state().reopenCashier(branchId, yesterday), true);
  assert.equal(state().openingPettyCash[branchKey(today)], undefined);
});

test('past earnings keep their rates and settlements post to the worked branch', () => {
  const barber = member();
  setState({
    bookings: [
      booking('a', { isoDate: yesterday, status: 'COMPLETED' }),
      booking('b', { isoDate: yesterday, branchId: 'br-2', status: 'COMPLETED', amount: 2000 }),
    ],
    staff: state().staff.map((item) => item.id === barber.id ? {
      ...item, commissionType: 'PERCENT', commissionValue: 40, bonusEnabled: true,
    } : item),
  });
  useBonusSettingsStore.getState().setTiers(barber.ownerId, [{ min: 2500, max: null, rate: 5 }]);
  assert.equal(state().updateStaffMember(barber.id, { ...member(), commissionValue: 50 }), true);
  assert.equal(state().saveOwnerBonusTiers([{ min: 0, max: null, rate: 10 }]), true);
  const balances = getStaffPayBalances(summarizeStaffWorkdays(member(), state().bookings, [], [], today, state().staffWorkdays), []);
  const worked = balances.filter((day) => day.date === yesterday);
  assert.deepEqual(worked.map((day) => [day.branchIds[0], day.base, day.bonus]), [
    [branchId, 400, 50], ['br-2', 800, 100],
  ]);
  const selected = worked[1];
  assert.equal(state().verifyCashier('br-2', today, { countedCash: 0, nextDayCash: 0 }), true);
  assert.equal(state().settleStaffDays(barber.id, [payWorkdayKey(selected)], 900), null);
  assert.equal(state().reopenCashier('br-2', today), true);
  assert.equal(state().settleStaffDays(barber.id, [payWorkdayKey(selected)], 900), 900);
  const payout = state().barberPayouts[0];
  assert.equal(payout.branchId, 'br-2');
  assert.equal(state().voidPayout(payout.id), true);
  assert.equal(state().settleStaffDays(barber.id, [payWorkdayKey(selected)], 900), 900);
});

test('daily staff pay is retained without a booking and remains one daily amount after a branch change', () => {
  const receptionist = state().staff.find((item) => item.role === 'RECEPTIONIST');
  const staffId = receptionist.id;
  state().recordWorkdays();
  assert.equal(state().assignStaffBranch(staffId, 'br-2'), true);
  state().recordWorkdays();
  assert.equal(state().updateStaffMember(staffId, { ...member(staffId), commissionValue: 1750 }), true);
  now += 86400000;
  const pastDays = summarizeStaffWorkdays(member(staffId), [], [], [], tomorrow, state().staffWorkdays)
    .filter((day) => day.date === today);
  assert.equal(pastDays.length, 2);
  assert.equal(pastDays.reduce((sum, day) => sum + day.base, 0), receptionist.commissionValue);
});

test('salary advances carry forward and are reversible in settlement order', () => {
  setState({
    staff: state().staff.map((item) => item.id === 'st-1' ? {
      ...item, commissionType: 'DAILY', commissionValue: 3000, bonusEnabled: false,
    } : item),
    bookings: [booking('yesterday', { isoDate: yesterday, status: 'COMPLETED' }), booking('today', { status: 'COMPLETED' })],
    barberPayouts: [{ id: 'advance', barberId: 'st-1', branchId, amount: 5000, date: yesterday, paidOn: yesterday, type: 'ADVANCE' }],
  });
  assert.equal(state().settleStaffDays('st-1', [today + ':' + branchId], 1000), 1000);
  assert.equal(getStaffAdvances('st-1', state().barberPayouts, today)[0].remaining, 0);
  assert.equal(state().voidPayout('advance'), false);
  const paidToday = state().barberPayouts.find((item) => item.date === today);
  assert.equal(state().voidPayout(paidToday.id), true);
  assert.equal(getStaffAdvances('st-1', state().barberPayouts, today)[0].remaining, 2000);
});

test('duplicate invitations are rejected and renewal and revocation respect ownership', () => {
  const invite = {
    identifier: 'audit-invite@example.test', customName: 'Audit Member', role: 'BARBER',
    specialty: '', hasSmartphone: true, commissionType: 'DAILY', commissionValue: 1000, assignedBranchId: null,
  };
  assert.equal(state().addStaffMemberByIdentifier(invite).ok, true);
  const invited = state().staff[0];
  assert.equal(state().addStaffMemberByIdentifier({ ...invite, identifier: invite.identifier.toUpperCase() }).ok, false);
  assert.equal(state().addStaffMemberByIdentifier({ ...invite, identifier: 'second@example.test' }).ok, true);
  assert.notEqual(state().staff[0].userId, invited.userId);
  now += 1000;
  assert.equal(state().resendStaffInvite(invited.id), true);
  assert.equal(member(invited.id).invitedAt, now);
  state().quickDemoLogin('customer');
  state().declineMyStaffInvite(invited.id);
  assert.equal(member(invited.id).inviteStatus, 'PENDING');
  state().quickDemoLogin('owner');
  assert.equal(state().removeStaffMember(invited.id), 'removed');
  assert.equal(state().resendStaffInvite(invited.id), false);
});

test('all three dictionaries share the same keys and interpolation variables', () => {
  const { en } = require('../src/i18n/en.ts');
  for (const language of ['si', 'ta']) {
    const dictionary = require('../src/i18n/' + language + '.ts')[language];
    assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      assert.deepEqual(dictionary[key].match(/\{\w+\}/g)?.sort(), en[key].match(/\{\w+\}/g)?.sort(), language + ' ' + key);
    }
  }
});
